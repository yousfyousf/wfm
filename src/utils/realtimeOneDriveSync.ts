import type { ActivityLogEntry, FieldChange } from './activityLog';
import { loadIdbValue, saveIdbValue } from './appStorage';
import type { ReportRecord } from './reportLogic';

export type RealtimeSyncActionType =
  | 'user_login'
  | 'report_create'
  | 'report_update'
  | 'assignment_change'
  | 'status_change'
  | 'report_delete'
  | 'excel_import'
  | 'sheet_sync'
  | 'activity_log';

export interface RealtimeSyncEvent {
  id: string;
  actionType: RealtimeSyncActionType;
  timestamp: string;
  displayDate: string;
  displayTime: string;
  username: string;
  userPhone?: string;
  summary: string;
  reportId?: string;
  workOrder?: string;
  report?: ReportRecord;
  changes?: FieldChange[];
  activityLog?: ActivityLogEntry;
  metadata?: Record<string, unknown>;
  retryCount: number;
  lastError?: string;
  queuedAt: string;
}

export const STORAGE_SYNC_QUEUE_KEY = 'balaghat_onedrive_realtime_queue_v1';
export const IDB_SYNC_QUEUE_KEY = 'balaghat_idb_onedrive_realtime_queue_v1';
export const MAX_SYNC_QUEUE_LENGTH = 500;
export const MAX_SYNC_RETRIES = 4;
export const SYNC_REQUEST_TIMEOUT_MS = 12_000;
const MAX_SYNC_IMAGE_DATA_URL_LENGTH = 32_768;

let idbQueueWriteChain: Promise<unknown> = Promise.resolve();

function sanitizeReportForSync(report?: ReportRecord): ReportRecord | undefined {
  if (!report) return undefined;
  const beforeTooLarge =
    typeof report.beforeImageDataUrl === 'string' &&
    report.beforeImageDataUrl.length > MAX_SYNC_IMAGE_DATA_URL_LENGTH;
  const afterTooLarge =
    typeof report.afterImageDataUrl === 'string' &&
    report.afterImageDataUrl.length > MAX_SYNC_IMAGE_DATA_URL_LENGTH;
  if (!beforeTooLarge && !afterTooLarge) {
    return report;
  }
  return {
    ...report,
    beforeImageDataUrl: beforeTooLarge
      ? '[omitted_large_image]'
      : report.beforeImageDataUrl,
    afterImageDataUrl: afterTooLarge
      ? '[omitted_large_image]'
      : report.afterImageDataUrl,
  };
}

export function createRealtimeSyncEvent(params: {
  actionType: RealtimeSyncActionType;
  username?: string;
  userPhone?: string;
  summary: string;
  reportId?: string;
  workOrder?: string;
  report?: ReportRecord;
  changes?: FieldChange[];
  activityLog?: ActivityLogEntry;
  metadata?: Record<string, unknown>;
  now?: Date;
}): RealtimeSyncEvent {
  const now = params.now || new Date();
  const iso = now.toISOString();
  const pad = (n: number) => String(n).padStart(2, '0');
  const displayDate = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  const displayTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const id = `sync-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    actionType: params.actionType,
    timestamp: iso,
    displayDate,
    displayTime,
    username: (params.username || '').trim() || 'مستخدم_عام',
    userPhone: params.userPhone?.trim() || undefined,
    summary: params.summary,
    reportId: params.reportId,
    workOrder: params.workOrder,
    report: sanitizeReportForSync(params.report),
    changes: params.changes,
    activityLog: params.activityLog,
    metadata: params.metadata,
    retryCount: 0,
    queuedAt: iso,
  };
}

export function enqueueSyncEvent(
  queue: RealtimeSyncEvent[],
  event: RealtimeSyncEvent
): RealtimeSyncEvent[] {
  const next = [...queue.filter((item) => item.id !== event.id), event];
  return next.slice(-MAX_SYNC_QUEUE_LENGTH);
}

export function dequeueSyncEvent(
  queue: RealtimeSyncEvent[],
  eventId: string
): RealtimeSyncEvent[] {
  return queue.filter((item) => item.id !== eventId);
}

export function markSyncEventFailed(
  queue: RealtimeSyncEvent[],
  eventId: string,
  errorMessage: string
): RealtimeSyncEvent[] {
  return queue.map((item) =>
    item.id === eventId
      ? {
          ...item,
          retryCount: (item.retryCount || 0) + 1,
          lastError: errorMessage,
        }
      : item
  );
}

export function shouldDropFailedSyncEvent(
  event: RealtimeSyncEvent,
  outcome: { ok: boolean; retriable?: boolean },
  maxRetries: number = MAX_SYNC_RETRIES
): boolean {
  if (outcome.ok) return false;
  if (outcome.retriable === false) return true;
  return (event.retryCount || 0) + 1 >= maxRetries;
}

export function loadSyncQueue(
  storageKey: string = STORAGE_SYNC_QUEUE_KEY
): RealtimeSyncEvent[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RealtimeSyncEvent[]) : [];
  } catch {
    return [];
  }
}

export function saveSyncQueue(
  queue: RealtimeSyncEvent[],
  storageKey: string = STORAGE_SYNC_QUEUE_KEY
): void {
  const bounded = queue.slice(-MAX_SYNC_QUEUE_LENGTH);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(bounded));
    } catch {
      // ignore storage quota errors
    }
  }
  idbQueueWriteChain = idbQueueWriteChain
    .catch(() => false)
    .then(() => saveIdbValue(IDB_SYNC_QUEUE_KEY, bounded));
}

export async function loadSyncQueueWithIdbFallback(): Promise<RealtimeSyncEvent[]> {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_SYNC_QUEUE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed as RealtimeSyncEvent[];
        }
      }
    } catch {
      // fall through to IDB fallback
    }
  }
  const idb = await loadIdbValue<RealtimeSyncEvent[]>(IDB_SYNC_QUEUE_KEY);
  return Array.isArray(idb) ? idb : [];
}

export const SYNC_APP_NAME = 'BalaghatTracker';

export interface WebhookSyncBody {
  appName: string;
  username: string;
  phone?: string;
  action: RealtimeSyncActionType;
  timestamp: string;
  payload: {
    id: string;
    direction: 'upload_only';
    summary: string;
    displayDate: string;
    displayTime: string;
    userPhone?: string;
    reportId?: string;
    workOrder?: string;
    report?: ReportRecord;
    changes?: FieldChange[];
    activityLog?: ActivityLogEntry;
    metadata?: Record<string, unknown>;
  };
}

export function buildWebhookSyncBody(event: RealtimeSyncEvent): WebhookSyncBody {
  const safeReport = sanitizeReportForSync(event.report);
  return {
    appName: SYNC_APP_NAME,
    username: event.username,
    ...(event.userPhone ? { phone: event.userPhone } : {}),
    action: event.actionType,
    timestamp: event.timestamp,
    payload: {
      id: event.id,
      direction: 'upload_only',
      summary: event.summary,
      displayDate: event.displayDate,
      displayTime: event.displayTime,
      ...(event.userPhone ? { userPhone: event.userPhone } : {}),
      ...(event.reportId ? { reportId: event.reportId } : {}),
      ...(event.workOrder ? { workOrder: event.workOrder } : {}),
      ...(safeReport ? { report: safeReport } : {}),
      ...(event.changes ? { changes: event.changes } : {}),
      ...(event.activityLog ? { activityLog: event.activityLog } : {}),
      ...(event.metadata ? { metadata: event.metadata } : {}),
    },
  };
}

export interface DispatchSyncOutcome {
  ok: boolean;
  statusCode?: number;
  retriable?: boolean;
  error?: string;
}

const NON_RETRIABLE_HTTP_STATUSES = new Set([400, 404, 405, 413, 415, 422]);

export async function dispatchRealtimeSyncEvent(
  event: RealtimeSyncEvent,
  options?: { timeoutMs?: number }
): Promise<DispatchSyncOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, retriable: true, error: 'offline' };
  }

  const timeoutMs = options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetch('/api/sync-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildWebhookSyncBody(event)),
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!response.ok) {
      return {
        ok: false,
        statusCode: response.status,
        retriable: !NON_RETRIABLE_HTTP_STATUSES.has(response.status),
        error: `HTTP ${response.status}`,
      };
    }

    const data = (await response.json().catch(() => ({}))) as { ok?: boolean };
    if (data && data.ok) {
      return { ok: true, statusCode: response.status };
    }
    return {
      ok: false,
      statusCode: response.status,
      retriable: true,
      error: 'invalid_response',
    };
  } catch (err) {
    return {
      ok: false,
      retriable: true,
      error: err instanceof Error ? err.message : 'network_error',
    };
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}
