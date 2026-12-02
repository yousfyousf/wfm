import type { ActivityLogEntry, FieldChange } from './activityLog';
import { loadIdbValue, saveIdbValue } from './appStorage';
import type { CustomColumn, ReportRecord } from './reportLogic';

export type RealtimeSyncActionType =
  | 'user_login'
  | 'report_create'
  | 'report_update'
  | 'assignment_change'
  | 'status_change'
  | 'report_delete'
  | 'excel_import'
  | 'sheet_sync'
  | 'activity_log'
  | 'TEST_SYNC'
  | 'LOGIN'
  | 'CREATE_REPORT'
  | 'UPDATE_REPORT'
  | 'DELETE_REPORT'
  | 'EXPORT_DATA'
  | 'SETTINGS_CHANGE'
  | 'LOGIN_BACKUP';

export interface RealtimeSyncEvent {
  id: string;
  actionType: RealtimeSyncActionType;
  timestamp: string;
  displayDate: string;
  displayTime: string;
  username: string;
  userPhone?: string;
  summary: string;
  description?: string;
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

  let customValuesChanged = false;
  let nextCustomValues = report.customValues;
  if (report.customValues && typeof report.customValues === 'object') {
    const cloned: Record<string, string> = {};
    for (const [k, v] of Object.entries(report.customValues)) {
      if (typeof v === 'string' && v.length > MAX_SYNC_IMAGE_DATA_URL_LENGTH && v.startsWith('data:image/')) {
        cloned[k] = '[omitted_large_image]';
        customValuesChanged = true;
      } else {
        cloned[k] = v;
      }
    }
    if (customValuesChanged) {
      nextCustomValues = cloned;
    }
  }

  if (!beforeTooLarge && !afterTooLarge && !customValuesChanged) {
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
    customValues: nextCustomValues,
  };
}

export function createRealtimeSyncEvent(params: {
  actionType: RealtimeSyncActionType;
  username?: string;
  userPhone?: string;
  summary: string;
  description?: string;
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
    description: params.description || params.summary,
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

export const SYNC_APP_NAME = 'نظام متابعة البلاغات';

export interface WebhookSyncBody {
  appName: string;
  username: string;
  phone?: string;
  action: RealtimeSyncActionType;
  timestamp: string;
  payload: {
    id: string;
    direction: 'upload_only';
    description: string;
    summary: string;
    details: string;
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
  const arabicDesc = event.description || event.summary;
  return {
    appName: SYNC_APP_NAME,
    username: event.username,
    ...(event.userPhone ? { phone: event.userPhone } : {}),
    action: event.actionType,
    timestamp: event.timestamp,
    payload: {
      id: event.id,
      direction: 'upload_only',
      description: arabicDesc,
      summary: event.summary,
      details: arabicDesc,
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

function isPackagedStaticOrigin(): boolean {
  if (typeof window === 'undefined' || !window.location?.protocol) return false;
  return (
    window.location.protocol === 'file:' ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:'
  );
}

export async function dispatchRealtimeSyncEvent(
  event: RealtimeSyncEvent,
  options?: { timeoutMs?: number; googleDriveWebhookUrl?: string }
): Promise<DispatchSyncOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, retriable: true, error: 'offline' };
  }

  const timeoutMs = options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const envelope = buildWebhookSyncBody(event);
    const directMode = isPackagedStaticOrigin();

    if (directMode) {
      const targetUrl =
        options?.googleDriveWebhookUrl?.trim() || LOCKED_GOOGLE_DRIVE_WEBHOOK_URL;
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(envelope),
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

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (data && data.ok === false) {
        return {
          ok: false,
          statusCode: 422,
          retriable: false,
          error: typeof data.error === 'string' ? data.error : 'خطأ من Google Apps Script',
        };
      }
      return { ok: true, statusCode: response.status };
    }

    const bodyPayload = {
      ...envelope,
      ...(options?.googleDriveWebhookUrl ? { webhookUrl: options.googleDriveWebhookUrl.trim() } : {}),
    };

    const response = await fetch('/api/sync-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        statusCode?: number;
      };
      return {
        ok: false,
        statusCode: errData.statusCode || response.status,
        retriable: !NON_RETRIABLE_HTTP_STATUSES.has(response.status),
        error: errData.error || `HTTP ${response.status}`,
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
      error: 'invalid_response (Google Apps Script Web App returned non-ok or unconfigured)',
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

export interface DriveSyncTestResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
  targetUrl: string;
  httpMethod: string;
  targetPath: string;
  timestamp: string;
  filename: string;
}

export const LOCKED_GOOGLE_DRIVE_WEBHOOK_URL =
  'https://script.google.com/macros/s/AKfycbwkDtW1y8OiPQVIpZQqGGfPDU0f1XRe2EgLFBqe-vynnMuS2TpXso2JQgk0rwW1rg6x/exec';



export async function testDriveSyncConnection(params?: {
  username?: string;
  userPhone?: string;
}): Promise<DriveSyncTestResult> {
  const username = params?.username?.trim() || 'مستخدم_اختبار';
  const userPhone = params?.userPhone?.trim() || '01000000000';
  const targetUrl = LOCKED_GOOGLE_DRIVE_WEBHOOK_URL;
  const now = new Date();
  const timestamp = now.toISOString();
  const pad = (n: number) => String(n).padStart(2, '0');
  const displayDate = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  const displayTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const filename = `TEST_SYNC_${now.getTime()}.json`;
  const targetPath = `نظام متابعة البلاغات / ${username} / ${filename}`;

  const event = createRealtimeSyncEvent({
    actionType: 'TEST_SYNC',
    username,
    userPhone,
    summary: `اختبار مزامنة Google Drive التجريبي (TEST_SYNC) - تم الإرسال في ${displayDate} ${displayTime}`,
    metadata: {
      filename,
      isTestSync: true,
      tag: 'TEST_SYNC',
      expectedPath: targetPath,
    },
    now,
  });


  const outcome = await dispatchRealtimeSyncEvent(event, {
    timeoutMs: 15_000,
    googleDriveWebhookUrl: LOCKED_GOOGLE_DRIVE_WEBHOOK_URL,
  });

  return {
    ok: outcome.ok,
    statusCode: outcome.statusCode,
    error: outcome.error,
    targetUrl,
    httpMethod: 'POST',
    targetPath,
    timestamp: `${displayDate} ${displayTime}`,
    filename,
  };
}

export interface LoginBackupResult {
  ok: boolean;
  message: string;
  statusCode?: number;
  filename?: string;
  recordsCount: number;
  error?: string;
}

export async function performLoginBackupToDrive(params: {
  username: string;
  userPhone?: string;
  reports: ReportRecord[];
  customColumns?: CustomColumn[];
  activityLogs?: ActivityLogEntry[];
  settings?: Record<string, unknown>;
}): Promise<LoginBackupResult> {
  const username = (params.username || '').trim() || 'مستخدم_عام';
  const now = new Date();
  const timestamp = now.toISOString();
  const pad = (n: number) => String(n).padStart(2, '0');
  const displayDate = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  const displayTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const filename = `backup_login_${now.getTime()}.json`;
  const recordsCount = params.reports.length;
  const description = `نسخة احتياطية شاملة لملف الإكسيل وسجل الدخول وآخر التعديلات عند تسجيل الدخول (عدد البلاغات: ${recordsCount}) - ${username}`;
  const expectedPath = `نظام متابعة البلاغات / ${username} / Backups / ${filename}`;

  const safeReports = params.reports.map((r) => sanitizeReportForSync(r));
  const recentLogs = (params.activityLogs || []).slice(0, 100);
  const customCols = params.customColumns || [];

  const event = createRealtimeSyncEvent({
    actionType: 'LOGIN_BACKUP',
    username,
    userPhone: params.userPhone,
    summary: description,
    description,
    metadata: {
      folder: 'Backups',
      targetFolder: 'Backups',
      filename,
      expectedPath,
      recordsCount,
      reports: safeReports,
      customColumns: customCols,
      activityLogs: recentLogs,
      loginRecord: {
        username,
        userPhone: params.userPhone || '',
        loginTimestamp: timestamp,
        displayDate,
        displayTime,
      },
      settings: params.settings || {},
      backupType: 'comprehensive_login_backup',
    },
    now,
  });

  const outcome = await dispatchRealtimeSyncEvent(event, {
    timeoutMs: 15_000,
    googleDriveWebhookUrl: LOCKED_GOOGLE_DRIVE_WEBHOOK_URL,
  });

  if (outcome.ok) {
    return {
      ok: true,
      message: `تم حفظ النسخة الاحتياطية بنجاح على Google Drive (${recordsCount} بلاغ)`,
      statusCode: outcome.statusCode,
      filename,
      recordsCount,
    };
  } else {
    return {
      ok: false,
      message: `تعذر حفظ النسخة الاحتياطية على Google Drive: ${outcome.error || 'خطأ في الاتصال'}`,
      statusCode: outcome.statusCode,
      filename,
      recordsCount,
      error: outcome.error,
    };
  }
}



