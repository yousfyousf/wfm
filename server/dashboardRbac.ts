import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWriteJsonSync, readJsonWithBackupFallback } from './persistentJsonStore.js';

export const DASHBOARD_PERMISSION_KEYS = [
  'community.posts.view',
  'community.posts.create',
  'community.posts.edit',
  'community.posts.delete',
  'community.comments.delete',
  'users.view',
  'users.export',
] as const;

export type DashboardPermission = (typeof DASHBOARD_PERMISSION_KEYS)[number];

export interface DashboardRole {
  id: string;
  nameAr: string;
  nameEn: string;
  permissions: DashboardPermission[];
  createdAt: string;
  updatedAt: string;
}

export interface DashboardRoleAssignment {
  email: string;
  roleId: string;
  assignedAt: string;
}

export interface DashboardRbacState {
  schemaVersion: 1;
  roles: DashboardRole[];
  assignments: DashboardRoleAssignment[];
}

export interface DashboardRbacAdapter {
  loadCollection(collection: 'dashboardRbac'): Promise<unknown>;
  loadCollectionIfChanged?(collection: 'dashboardRbac', knownVersion: string | null): Promise<{
    changed: boolean;
    version: string | null;
    payload?: unknown;
  }>;
  saveIfVersion(collection: 'dashboardRbac', data: DashboardRbacState, expectedVersion: string | null): Promise<{
    saved: boolean;
    version: string | null;
  }>;
}

export type DashboardRbacLoadResult =
  | { ok: true; state: DashboardRbacState; version: string | null }
  | { ok: false; error: 'unavailable' | 'invalid' };

export type DashboardRbacSaveResult =
  | { ok: true; state: DashboardRbacState; version: string | null }
  | { ok: false; error: 'unavailable' | 'invalid' | 'conflict' };

const EMPTY_STATE: DashboardRbacState = { schemaVersion: 1, roles: [], assignments: [] };
const permissionSet = new Set<string>(DASHBOARD_PERMISSION_KEYS);
const MAX_ROLES = 100;
const MAX_ASSIGNMENTS = 10_000;

export function normalizeDashboardEmail(value: unknown): string {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  return email;
}

export function normalizeDashboardRbacState(value: unknown): DashboardRbacState | null {
  if (value === null || value === undefined) return { ...EMPTY_STATE, roles: [], assignments: [] };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion !== 1 || !Array.isArray(raw.roles) || !Array.isArray(raw.assignments)) return null;
  if (raw.roles.length > MAX_ROLES || raw.assignments.length > MAX_ASSIGNMENTS) return null;

  const roleIds = new Set<string>();
  const roles: DashboardRole[] = [];
  for (const candidate of raw.roles) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
    const role = candidate as Record<string, unknown>;
    const id = typeof role.id === 'string' ? role.id : '';
    const nameAr = typeof role.nameAr === 'string' ? role.nameAr.trim() : '';
    const nameEn = typeof role.nameEn === 'string' ? role.nameEn.trim() : '';
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(id) || roleIds.has(id) || !nameAr || !nameEn || nameAr.length > 80 || nameEn.length > 80) return null;
    if (!Array.isArray(role.permissions) || role.permissions.some((item) => typeof item !== 'string' || !permissionSet.has(item))) return null;
    if (typeof role.createdAt !== 'string' || typeof role.updatedAt !== 'string') return null;
    roleIds.add(id);
    roles.push({
      id,
      nameAr,
      nameEn,
      permissions: [...new Set(role.permissions as DashboardPermission[])].sort(),
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    });
  }

  const assignmentEmails = new Set<string>();
  const assignments: DashboardRoleAssignment[] = [];
  for (const candidate of raw.assignments) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
    const assignment = candidate as Record<string, unknown>;
    const email = normalizeDashboardEmail(assignment.email);
    const roleId = typeof assignment.roleId === 'string' ? assignment.roleId : '';
    if (!email || !roleIds.has(roleId) || assignmentEmails.has(email) || typeof assignment.assignedAt !== 'string') return null;
    assignmentEmails.add(email);
    assignments.push({ email, roleId, assignedAt: assignment.assignedAt });
  }
  return { schemaVersion: 1, roles, assignments };
}

export function getDashboardPermissions(state: DashboardRbacState, email: unknown): DashboardPermission[] {
  const normalizedEmail = normalizeDashboardEmail(email);
  if (!normalizedEmail) return [];
  const assignment = state.assignments.find((item) => item.email === normalizedEmail);
  if (!assignment) return [];
  const role = state.roles.find((item) => item.id === assignment.roleId);
  return role ? [...role.permissions] : [];
}

export function createDashboardRole(input: {
  nameAr: unknown;
  nameEn: unknown;
  permissions: unknown;
  now?: Date;
  id?: string;
}): DashboardRole | null {
  const nameAr = typeof input.nameAr === 'string' ? input.nameAr.trim() : '';
  const nameEn = typeof input.nameEn === 'string' ? input.nameEn.trim() : '';
  if (!nameAr || !nameEn || nameAr.length > 80 || nameEn.length > 80 || !Array.isArray(input.permissions)) return null;
  if (input.permissions.some((item) => typeof item !== 'string' || !permissionSet.has(item))) return null;
  const now = (input.now ?? new Date()).toISOString();
  const id = input.id ?? crypto.randomUUID().replaceAll('-', '');
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(id)) return null;
  return {
    id,
    nameAr,
    nameEn,
    permissions: [...new Set(input.permissions as DashboardPermission[])].sort(),
    createdAt: now,
    updatedAt: now,
  };
}

export function assignDashboardRole(state: DashboardRbacState, emailValue: unknown, roleId: unknown, ownerEmail: unknown, now = new Date()): DashboardRbacState | null {
  const email = normalizeDashboardEmail(emailValue);
  const owner = normalizeDashboardEmail(ownerEmail);
  if (!email || email === owner || typeof roleId !== 'string' || !state.roles.some((role) => role.id === roleId)) return null;
  const assignment: DashboardRoleAssignment = { email, roleId, assignedAt: now.toISOString() };
  return {
    ...state,
    assignments: [...state.assignments.filter((item) => item.email !== email), assignment],
  };
}

export function removeDashboardRoleAssignment(state: DashboardRbacState, emailValue: unknown, ownerEmail: unknown): DashboardRbacState | null {
  const email = normalizeDashboardEmail(emailValue);
  const owner = normalizeDashboardEmail(ownerEmail);
  if (!email || email === owner || !state.assignments.some((item) => item.email === email)) return null;
  return { ...state, assignments: state.assignments.filter((item) => item.email !== email) };
}

export function updateDashboardRole(state: DashboardRbacState, roleId: unknown, input: {
  nameAr?: unknown;
  nameEn?: unknown;
  permissions?: unknown;
}, now = new Date()): DashboardRbacState | null {
  if (typeof roleId !== 'string') return null;
  const current = state.roles.find((role) => role.id === roleId);
  if (!current) return null;
  const nameAr = input.nameAr === undefined ? current.nameAr : typeof input.nameAr === 'string' ? input.nameAr.trim() : '';
  const nameEn = input.nameEn === undefined ? current.nameEn : typeof input.nameEn === 'string' ? input.nameEn.trim() : '';
  const permissions = input.permissions === undefined ? current.permissions : input.permissions;
  if (!nameAr || !nameEn || nameAr.length > 80 || nameEn.length > 80 || !Array.isArray(permissions)) return null;
  if (permissions.some((item) => typeof item !== 'string' || !permissionSet.has(item))) return null;
  return {
    ...state,
    roles: state.roles.map((role) => role.id === roleId ? {
      ...role,
      nameAr,
      nameEn,
      permissions: [...new Set(permissions as DashboardPermission[])].sort(),
      updatedAt: now.toISOString(),
    } : role),
  };
}

export function deleteDashboardRole(state: DashboardRbacState, roleId: unknown): DashboardRbacState | null {
  if (typeof roleId !== 'string' || !state.roles.some((role) => role.id === roleId)) return null;
  return {
    ...state,
    roles: state.roles.filter((role) => role.id !== roleId),
    assignments: state.assignments.filter((assignment) => assignment.roleId !== roleId),
  };
}

export function createDashboardRbacStore(options: {
  adapter?: DashboardRbacAdapter | null;
  filePath?: string;
  disabled?: boolean;
}) {
  let version: string | null = null;
  let currentState: DashboardRbacState = { ...EMPTY_STATE, roles: [], assignments: [] };

  const readFile = (): DashboardRbacLoadResult => {
    if (!options.filePath) return { ok: false, error: 'unavailable' };
    try {
      if (!fs.existsSync(options.filePath)) return { ok: true, state: { ...EMPTY_STATE, roles: [], assignments: [] }, version: null };
      const { data } = readJsonWithBackupFallback<unknown>(options.filePath);
      const normalized = normalizeDashboardRbacState(data);
      if (!normalized) return { ok: false, error: 'invalid' };
      return { ok: true, state: normalized, version: null };
    } catch {
      return { ok: false, error: 'invalid' };
    }
  };

  const read = async (): Promise<DashboardRbacLoadResult> => {
    if (options.disabled) return { ok: false, error: 'unavailable' };
    try {
      if (options.adapter) {
        let payload: unknown;
        if (options.adapter.loadCollectionIfChanged) {
          const result = await options.adapter.loadCollectionIfChanged('dashboardRbac', version);
          if (!result.changed) return { ok: true, state: currentState, version };
          payload = result.payload;
          version = result.version;
        } else {
          payload = await options.adapter.loadCollection('dashboardRbac');
        }
        const normalized = normalizeDashboardRbacState(payload);
        if (!normalized) return { ok: false, error: 'invalid' };
        currentState = normalized;
        return { ok: true, state: normalized, version };
      }
      const result = readFile();
      if (result.ok) currentState = result.state;
      return result;
    } catch {
      return { ok: false, error: 'unavailable' };
    }
  };

  const replace = async (candidate: unknown): Promise<DashboardRbacSaveResult> => {
    if (options.disabled) return { ok: false, error: 'unavailable' };
    const normalized = normalizeDashboardRbacState(candidate);
    if (!normalized) return { ok: false, error: 'invalid' };
    try {
      if (options.adapter) {
        const result = await options.adapter.saveIfVersion('dashboardRbac', normalized, version);
        if (!result.saved) {
          version = null;
          await read();
          return { ok: false, error: 'conflict' };
        }
        version = result.version;
      } else {
        if (!options.filePath) return { ok: false, error: 'unavailable' };
        fs.mkdirSync(path.dirname(options.filePath), { recursive: true });
        atomicWriteJsonSync(options.filePath, normalized);
      }
      currentState = normalized;
      return { ok: true, state: normalized, version };
    } catch {
      return { ok: false, error: 'unavailable' };
    }
  };

  return { read, replace };
}
