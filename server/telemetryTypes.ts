import { sanitizePhoneField, sanitizeTextField } from './securityUtils.js';

/** Telemetry event types + sanitizers — extracted from telemetryStore (stability split). */
export interface TelemetryFieldChange {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface TelemetryReportSnapshot {
  id?: string;
  contractor?: string;
  reportType?: string;
  location?: string;
  workOrder?: string;
  operationDate?: string;
  operationStartTime?: string;
  whatsappReceivedTime?: string;
  assignmentDate?: string;
  assignmentTime?: string;
  assignmentDelayMinutes?: number;
  reportIssue?: string;
  assignmentIssue?: string;
  monthYear?: string;
}

export interface StoredTelemetryEvent {
  id: string;
  eventId?: string;
  sqlRowId?: number;
  /** Process-local monotonic cursor used only when SQL is unavailable. */
  localSeq?: number;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  actionSummary: string;
  actionType: string;
  version: string;
  timestamp: string;
  ip?: string;
  workOrder?: string;
  reportId?: string;
  changes?: TelemetryFieldChange[];
  report?: TelemetryReportSnapshot;
  metadata?: Record<string, string | number | boolean>;
  ownerNotes?: string;
  editedAt?: string;
}

export type PublicTelemetryEvent = Omit<StoredTelemetryEvent, 'ip' | 'localSeq'>;

export interface TelemetryPatchInput {
  operatorName?: unknown;
  operatorPhone?: unknown;
  actionSummary?: unknown;
  actionType?: unknown;
  workOrder?: unknown;
  ownerNotes?: unknown;
  report?: {
    contractor?: unknown;
    reportType?: unknown;
    location?: unknown;
    workOrder?: unknown;
    operationDate?: unknown;
    operationStartTime?: unknown;
    whatsappReceivedTime?: unknown;
    assignmentDate?: unknown;
    assignmentTime?: unknown;
    assignmentDelayMinutes?: unknown;
    reportIssue?: unknown;
    assignmentIssue?: unknown;
    monthYear?: unknown;
  } | null;
}

export const DISALLOWED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const MAX_STORED_EVENTS = 300;
export const MAX_DELETED_TOMBSTONES = 500;

export function sanitizeChangesList(raw: unknown): TelemetryFieldChange[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const cleaned: TelemetryFieldChange[] = [];
  for (const item of raw.slice(0, 50)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const field = sanitizeTextField(rec.field, 64);
    const label = sanitizeTextField(rec.label || rec.field, 100);
    const oldValue = sanitizeTextField(rec.oldValue ?? '—', 240);
    const newValue = sanitizeTextField(rec.newValue ?? '—', 240);
    if (field || label) {
      cleaned.push({
        field: field || label,
        label: label || field,
        oldValue: oldValue || '—',
        newValue: newValue || '—',
      });
    }
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

export function sanitizeReportSnapshot(raw: unknown): TelemetryReportSnapshot | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const snap: TelemetryReportSnapshot = {};

  const assignStr = (key: keyof Omit<TelemetryReportSnapshot, 'assignmentDelayMinutes'>, maxLen: number) => {
    const val = sanitizeTextField(r[key], maxLen);
    if (val) snap[key] = val;
  };

  assignStr('id', 80);
  assignStr('contractor', 120);
  assignStr('reportType', 120);
  assignStr('location', 180);
  assignStr('workOrder', 100);
  assignStr('operationDate', 32);
  assignStr('operationStartTime', 20);
  assignStr('whatsappReceivedTime', 20);
  assignStr('assignmentDate', 32);
  assignStr('assignmentTime', 20);
  assignStr('reportIssue', 260);
  assignStr('assignmentIssue', 260);
  assignStr('monthYear', 24);

  if (typeof r.assignmentDelayMinutes === 'number' && Number.isFinite(r.assignmentDelayMinutes)) {
    snap.assignmentDelayMinutes = Math.max(0, Math.min(100_000, Math.round(r.assignmentDelayMinutes)));
  }

  return Object.keys(snap).length > 0 ? snap : undefined;
}

export function sanitizeTelemetryMetadata(
  raw: unknown
): Record<string, string | number | boolean> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 20) break;
    if (DISALLOWED_OBJECT_KEYS.has(k)) continue;
    if (/(token|secret|password|apikey|webhook|authorization)/i.test(k)) continue;
    const safeKey = sanitizeTextField(k, 64);
    if (!safeKey) continue;
    if (typeof v === 'string') {
      if (v.startsWith('data:image/')) continue;
      const safeVal = sanitizeTextField(v, 240);
      if (safeVal) {
        out[safeKey] = safeVal;
        count += 1;
      }
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[safeKey] = v;
      count += 1;
    } else if (typeof v === 'boolean') {
      out[safeKey] = v;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

export function toPublicTelemetryEvent(ev: StoredTelemetryEvent): PublicTelemetryEvent {
  const { ip: _omitIp, localSeq: _omitLocalSeq, ...safeEv } = ev;
  return safeEv;
}

export interface SqlTelemetryRow {
  id: number;
  deviceId: string;
  operatorName: string;
  operatorPhone?: string | null;
  actionSummary: string;
  actionType: string;
  version?: string | null;
  timestamp?: Date | string | null;
}
