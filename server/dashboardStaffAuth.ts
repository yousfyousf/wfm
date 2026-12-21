import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJsonSync, readJsonWithBackupFallback } from './persistentJsonStore.js';
import {
  isValidOperatorPasswordHash,
  OPERATOR_PASSWORD_MAX_LENGTH,
} from './telemetryStore.js';
import { normalizeDashboardEmail } from './dashboardRbac.js';

export type DashboardStaffPasswordChallengePurpose = 'initial-setup' | 'password-recovery';

interface StaffCredential {
  email: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

interface PasswordChallenge {
  tokenHash: string;
  email: string;
  purpose: DashboardStaffPasswordChallengePurpose;
  createdAt: string;
  expiresAt: number;
}

export interface DashboardStaffAuthState {
  schemaVersion: 1;
  credentials: StaffCredential[];
  challenges: PasswordChallenge[];
}

export interface DashboardStaffAuthAdapter {
  loadCollection(collection: 'dashboardStaffAuth'): Promise<unknown>;
  loadCollectionIfChanged?(collection: 'dashboardStaffAuth', knownVersion: string | null): Promise<{
    changed: boolean;
    version: string | null;
    payload?: unknown;
  }>;
  saveIfVersion(collection: 'dashboardStaffAuth', data: DashboardStaffAuthState, expectedVersion: string | null): Promise<{
    saved: boolean;
    version: string | null;
  }>;
}

const EMPTY: DashboardStaffAuthState = { schemaVersion: 1, credentials: [], challenges: [] };
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const MAX_CREDENTIALS = 10_000;
const MAX_CHALLENGES = 20_000;

export function isValidDashboardStaffPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 12 && value.length <= OPERATOR_PASSWORD_MAX_LENGTH;
}

export function isDashboardOtpExpired(expiresAt: unknown, now = Date.now()): boolean {
  return typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= now;
}

function normalizeState(value: unknown): DashboardStaffAuthState | null {
  if (value === null || value === undefined) return { ...EMPTY, credentials: [], challenges: [] };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion !== 1 || !Array.isArray(raw.credentials) || !Array.isArray(raw.challenges)) return null;
  if (raw.credentials.length > MAX_CREDENTIALS || raw.challenges.length > MAX_CHALLENGES) return null;
  const emails = new Set<string>();
  const credentials: StaffCredential[] = [];
  for (const item of raw.credentials) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    const email = normalizeDashboardEmail(row.email);
    if (!email || emails.has(email) || !isValidOperatorPasswordHash(row.passwordHash) || typeof row.createdAt !== 'string' || typeof row.updatedAt !== 'string') return null;
    emails.add(email);
    credentials.push({ email, passwordHash: row.passwordHash, createdAt: row.createdAt, updatedAt: row.updatedAt });
  }
  const challenges: PasswordChallenge[] = [];
  const tokens = new Set<string>();
  for (const item of raw.challenges) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    const email = normalizeDashboardEmail(row.email);
    if (!email || typeof row.tokenHash !== 'string' || !/^[0-9a-f]{64}$/.test(row.tokenHash) || tokens.has(row.tokenHash) || (row.purpose !== 'initial-setup' && row.purpose !== 'password-recovery') || typeof row.createdAt !== 'string' || typeof row.expiresAt !== 'number' || !Number.isFinite(row.expiresAt)) return null;
    tokens.add(row.tokenHash);
    challenges.push({ tokenHash: row.tokenHash, email, purpose: row.purpose, createdAt: row.createdAt, expiresAt: row.expiresAt });
  }
  return { schemaVersion: 1, credentials, challenges };
}

function hashChallengeToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createDashboardStaffAuthStore(options: {
  adapter?: DashboardStaffAuthAdapter | null;
  filePath?: string;
  disabled?: boolean;
  now?: () => number;
}) {
  let version: string | null = null;
  let currentState: DashboardStaffAuthState = { ...EMPTY, credentials: [], challenges: [] };
  let initialized = false;
  let queue = Promise.resolve();
  const now = options.now ?? Date.now;

  const readFile = (): DashboardStaffAuthState | null => {
    if (!options.filePath) return null;
    try {
      if (!fs.existsSync(options.filePath)) return { ...EMPTY, credentials: [], challenges: [] };
      const { data } = readJsonWithBackupFallback<unknown>(options.filePath);
      return normalizeState(data);
    } catch { return null; }
  };

  const read = async (): Promise<{ ok: boolean; state?: DashboardStaffAuthState }> => {
    if (options.disabled) return { ok: false };
    try {
      if (options.adapter) {
        if (options.adapter.loadCollectionIfChanged) {
          const result = await options.adapter.loadCollectionIfChanged('dashboardStaffAuth', initialized ? version : null);
          if (result.changed) {
            const normalized = normalizeState(result.payload);
            if (!normalized) return { ok: false };
            currentState = normalized;
          }
          version = result.version;
          initialized = true;
          return { ok: true, state: currentState };
        }
        const normalized = normalizeState(await options.adapter.loadCollection('dashboardStaffAuth'));
        if (!normalized) return { ok: false };
        currentState = normalized;
        initialized = true;
        return { ok: true, state: normalized };
      }
      const state = readFile();
      if (!state) return { ok: false };
      currentState = state;
      initialized = true;
      return { ok: true, state };
    } catch { return { ok: false }; }
  };

  const persist = async (state: DashboardStaffAuthState): Promise<boolean> => {
    if (options.disabled) return false;
    try {
      if (options.adapter) {
        const saved = await options.adapter.saveIfVersion('dashboardStaffAuth', state, version);
        if (!saved.saved) {
          version = null;
          initialized = false;
          return false;
        }
        version = saved.version;
        currentState = state;
        initialized = true;
        return true;
      }
      if (!options.filePath) return false;
      fs.mkdirSync(path.dirname(options.filePath), { recursive: true });
      atomicWriteJsonSync(options.filePath, state);
      try { fs.chmodSync(options.filePath, 0o600); } catch { /* Windows does not expose POSIX file modes. */ }
      currentState = state;
      initialized = true;
      return true;
    } catch { return false; }
  };

  const serialize = async <T>(operation: () => Promise<T>): Promise<T> => {
    const previous = queue;
    let release!: () => void;
    queue = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try { return await operation(); } finally { release(); }
  };

  const readPasswordHash = async (emailValue: unknown): Promise<{ ok: boolean; passwordHash: string | null }> => {
    const email = normalizeDashboardEmail(emailValue);
    if (!email) return { ok: true, passwordHash: null };
    const loaded = await read();
    if (!loaded.ok || !loaded.state) return { ok: false, passwordHash: null };
    return { ok: true, passwordHash: loaded.state.credentials.find((row) => row.email === email)?.passwordHash ?? null };
  };

  const issueChallenge = async (emailValue: unknown, purpose: DashboardStaffPasswordChallengePurpose): Promise<{ ok: boolean; token?: string; expiresAt?: number }> => serialize(async () => {
    const email = normalizeDashboardEmail(emailValue);
    if (!email) return { ok: false };
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const loaded = await read();
      if (!loaded.ok || !loaded.state) return { ok: false };
      const token = crypto.randomBytes(32).toString('base64url');
      const timestamp = now();
      const state: DashboardStaffAuthState = {
        ...loaded.state,
        challenges: [
          ...loaded.state.challenges.filter((item) => item.expiresAt > timestamp && item.email !== email),
          { tokenHash: hashChallengeToken(token), email, purpose, createdAt: new Date(timestamp).toISOString(), expiresAt: timestamp + CHALLENGE_TTL_MS },
        ],
      };
      if (await persist(state)) return { ok: true, token, expiresAt: timestamp + CHALLENGE_TTL_MS };
      if (!options.adapter) return { ok: false };
    }
    return { ok: false };
  });

  const completePasswordChallenge = async (emailValue: unknown, tokenValue: unknown, passwordHash: unknown): Promise<{ ok: boolean; reason?: 'invalid' | 'expired' | 'unavailable' }> => serialize(async () => {
    const email = normalizeDashboardEmail(emailValue);
    const token = typeof tokenValue === 'string' ? tokenValue : '';
    if (!email || token.length < 32 || !isValidOperatorPasswordHash(passwordHash)) return { ok: false, reason: 'invalid' };
    const tokenHash = hashChallengeToken(token);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const loaded = await read();
      if (!loaded.ok || !loaded.state) return { ok: false, reason: 'unavailable' };
      const challenge = loaded.state.challenges.find((item) => {
        const a = Buffer.from(item.tokenHash, 'hex');
        const b = Buffer.from(tokenHash, 'hex');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
      });
      if (!challenge || challenge.email !== email) return { ok: false, reason: 'invalid' };
      if (challenge.expiresAt <= now()) return { ok: false, reason: 'expired' };
      const existing = loaded.state.credentials.find((item) => item.email === email);
      if (challenge.purpose === 'initial-setup' && existing) return { ok: false, reason: 'invalid' };
      const timestamp = new Date(now()).toISOString();
      const state: DashboardStaffAuthState = {
        schemaVersion: 1,
        credentials: existing
          ? loaded.state.credentials.map((item) => item.email === email ? { ...item, passwordHash: passwordHash as string, updatedAt: timestamp } : item)
          : [...loaded.state.credentials, { email, passwordHash: passwordHash as string, createdAt: timestamp, updatedAt: timestamp }],
        challenges: loaded.state.challenges.filter((item) => item.tokenHash !== challenge.tokenHash),
      };
      if (await persist(state)) return { ok: true };
      if (!options.adapter) return { ok: false, reason: 'unavailable' };
    }
    return { ok: false, reason: 'unavailable' };
  });

  return { read, readPasswordHash, issueChallenge, completePasswordChallenge };
}
