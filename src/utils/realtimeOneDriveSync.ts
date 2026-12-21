import type { ActivityLogEntry, FieldChange } from './activityLog';
import { saveIdbValue } from './appStorage';
import { loadOperatorProfile } from './operatorProfile';
import type { CustomColumn, ReportRecord } from './reportLogic';
import {
  ensureOperatorSessionToken,
  getCachedOperatorTokenHeader,
  getOrCreateDeviceId,
  postJsonToBackendEndpoints,
} from './telemetrySync';
import { CURRENT_APP_VERSION } from './versionTracker';
import {
  notifyOutboxChanged,
  readStorageArrayWithFallbackResult,
  setMemoryPendingCount,
} from './outboxQueue';
import { isDefinitiveRejection } from './adaptiveSync';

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
export const MAX_SYNC_RETRIES = 15;
export const SYNC_REQUEST_TIMEOUT_MS = 12_000;
const MAX_SYNC_IMAGE_DATA_URL_LENGTH = 250_000;
const MAX_APPS_SCRIPT_CELL_IMAGE_LEN = 38_000;

let idbQueueWriteChain: Promise<unknown> = Promise.resolve();
let syncQueueMutationChain: Promise<void> = Promise.resolve();
let memorySyncQueue: RealtimeSyncEvent[] = [];

function sanitizeReportForSync(
  report?: ReportRecord,
  maxImageLen = MAX_SYNC_IMAGE_DATA_URL_LENGTH
): { report?: ReportRecord; omittedImages: number } {
  if (!report) return { report: undefined, omittedImages: 0 };
  let omittedImages = 0;
  const beforeTooLarge =
    typeof report.beforeImageDataUrl === 'string' &&
    report.beforeImageDataUrl.length > maxImageLen;
  if (beforeTooLarge) omittedImages += 1;

  const afterTooLarge =
    typeof report.afterImageDataUrl === 'string' &&
    report.afterImageDataUrl.length > maxImageLen;
  if (afterTooLarge) omittedImages += 1;

  let customValuesChanged = false;
  let nextCustomValues = report.customValues;
  if (report.customValues && typeof report.customValues === 'object') {
    const cloned: Record<string, string> = {};
    for (const [k, v] of Object.entries(report.customValues)) {
      if (typeof v === 'string' && v.length > maxImageLen && v.startsWith('data:image/')) {
        cloned[k] = '[omitted_large_image]';
        customValuesChanged = true;
        omittedImages += 1;
      } else {
        cloned[k] = v;
      }
    }
    if (customValuesChanged) {
      nextCustomValues = cloned;
    }
  }

  if (!beforeTooLarge && !afterTooLarge && !customValuesChanged) {
    return { report, omittedImages: 0 };
  }
  return {
    report: {
      ...report,
      beforeImageDataUrl: beforeTooLarge
        ? '[omitted_large_image]'
        : report.beforeImageDataUrl,
      afterImageDataUrl: afterTooLarge
        ? '[omitted_large_image]'
        : report.afterImageDataUrl,
      customValues: nextCustomValues,
    },
    omittedImages,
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

  const sanitized = sanitizeReportForSync(params.report, MAX_SYNC_IMAGE_DATA_URL_LENGTH);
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
    report: sanitized.report,
    changes: params.changes,
    activityLog: params.activityLog,
    metadata:
      sanitized.omittedImages > 0
        ? { ...(params.metadata || {}), omittedLargeImages: sanitized.omittedImages }
        : params.metadata,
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
  _event: RealtimeSyncEvent,
  outcome: { ok: boolean; retriable?: boolean; statusCode?: number },
  _maxRetries: number = MAX_SYNC_RETRIES
): boolean {
  // v2.0.36 principle: a queued report action is never dropped for weak
  // network, 401/403 (approvals wiped by a redeploy), 404 (old deployment),
  // or retry count — backoff keeps retries gentle. Only a definitive
  // content rejection (400/422) drops it.
  if (outcome.ok) return false;
  return isDefinitiveRejection(outcome.statusCode);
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
): Promise<boolean> {
  const bounded = queue.slice(-MAX_SYNC_QUEUE_LENGTH);
  memorySyncQueue = bounded;
  setMemoryPendingCount(storageKey, bounded.length);
  let localStorageSaved = false;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(bounded));
      localStorageSaved = true;
    } catch {
      // IndexedDB below is the durable fallback when quota is reached.
    }
  }
  idbQueueWriteChain = idbQueueWriteChain
    .catch(() => false)
    .then(() =>
      saveIdbValue(IDB_SYNC_QUEUE_KEY, bounded, {
        allowEmptyOverwrite: true,
        allowSharpDrop: true,
      })
    )
    .then((idbSaved) => {
      if (idbSaved && !localStorageSaved && typeof localStorage !== 'undefined') {
        try {
          localStorage.removeItem(storageKey);
        } catch {
          return false;
        }
      }
      return idbSaved;
    });
  notifyOutboxChanged();
  return idbQueueWriteChain.then((idbSaved) => localStorageSaved || Boolean(idbSaved));
}

export function addToSyncQueue(params: {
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
}): string {
  const event = createRealtimeSyncEvent(params);
  syncQueueMutationChain = syncQueueMutationChain
    .catch(() => undefined)
    .then(async () => {
      const current = await readSyncQueueWithStatus();
      if (!current.ok) {
        memorySyncQueue = enqueueSyncEvent(memorySyncQueue, event);
        setMemoryPendingCount(STORAGE_SYNC_QUEUE_KEY, memorySyncQueue.length);
        notifyOutboxChanged();
        return;
      }
      await saveSyncQueue(enqueueSyncEvent(current.queue, event));
    });
  return event.id;
}

export async function loadSyncQueueWithIdbFallback(): Promise<RealtimeSyncEvent[]> {
  const result = await readStorageArrayWithFallbackResult<RealtimeSyncEvent>(
    STORAGE_SYNC_QUEUE_KEY,
    IDB_SYNC_QUEUE_KEY
  );
  if (!result.ok) return memorySyncQueue;
  memorySyncQueue = result.value;
  return result.value;
}

async function readSyncQueueWithStatus(): Promise<{
  ok: boolean;
  queue: RealtimeSyncEvent[];
}> {
  const result = await readStorageArrayWithFallbackResult<RealtimeSyncEvent>(
    STORAGE_SYNC_QUEUE_KEY,
    IDB_SYNC_QUEUE_KEY
  );
  if (result.ok) memorySyncQueue = result.value;
  return { ok: result.ok, queue: result.ok ? result.value : memorySyncQueue };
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

export function buildWebhookSyncBody(
  event: RealtimeSyncEvent,
  options?: { forAppsScriptCellLimit?: boolean }
): WebhookSyncBody {
  const maxImgLen = options?.forAppsScriptCellLimit
    ? MAX_APPS_SCRIPT_CELL_IMAGE_LEN
    : MAX_SYNC_IMAGE_DATA_URL_LENGTH;
  const sanitized = sanitizeReportForSync(event.report, maxImgLen);
  const safeReport = sanitized.report;
  const arabicDesc = event.description || event.summary;
  const metadata =
    sanitized.omittedImages > 0
      ? {
          ...(event.metadata || {}),
          omittedLargeImagesForDriveCell: sanitized.omittedImages,
          imageAttachmentNote:
            'تم حفظ الصور محلياً وفي الداشبورد السحابي؛ تم اختصار الصور الكبيرة في Google Apps Script لتفادي حد حجم الخلية دون فقدان أي سجل.',
        }
      : event.metadata;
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
      ...(metadata ? { metadata } : {}),
    },
  };
}

export interface DispatchSyncOutcome {
  ok: boolean;
  statusCode?: number;
  retriable?: boolean;
  error?: string;
  imageWarning?: string;
}

const NON_RETRIABLE_HTTP_STATUSES = new Set([400, 404, 405, 413, 415, 422]);

function isPackagedStaticOrigin(): boolean {
  if (typeof window === 'undefined' || !window.location?.protocol) return false;
  const proto = window.location.protocol.toLowerCase();
  if (proto === 'file:' || proto === 'capacitor:' || proto === 'ionic:') {
    return true;
  }
  const hostname = (window.location.hostname || '').toLowerCase();
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1';
  if (proto === 'https:' && isLoopback && !window.location.port) {
    return true;
  }
  try {
    const winCap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (winCap?.isNativePlatform?.()) return true;
  } catch {
    // ignore
  }
  return false;
}

export function resolveEffectiveDriveWebhookUrl(customUrl?: string): string {
  if (typeof customUrl !== 'string') return '';
  const trimmed = customUrl.trim();
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return '';
  return trimmed;
}

function sanitizeSettingsForSync(
  settings?: Record<string, unknown>
): Record<string, unknown> {
  if (!settings || typeof settings !== 'object') return {};
  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(settings)) {
    if (!/(token|secret|password|apikey|webhook)/i.test(key)) {
      sanitized[key] = val;
    }
  }
  return sanitized;
}

export async function dispatchRealtimeSyncEvent(
  event: RealtimeSyncEvent,
  options?: { timeoutMs?: number; googleDriveWebhookUrl?: string }
): Promise<DispatchSyncOutcome> {
  const webhookBody = buildWebhookSyncBody(event, { forAppsScriptCellLimit: true });
  const targetWebhookUrl = resolveEffectiveDriveWebhookUrl(options?.googleDriveWebhookUrl);
  if (!targetWebhookUrl) {
    return {
      ok: false,
      statusCode: 400,
      retriable: false,
      error: 'لم يتم تحديد رابط Google Apps Script للمزامنة (يمكنك ربط حسابك من نافذة التكامل السحابي).',
    };
  }
  const timeoutMs = options?.timeoutMs || SYNC_REQUEST_TIMEOUT_MS;

  const isPackaged = isPackagedStaticOrigin();
  if (!isPackaged) await ensureOperatorSessionToken().catch(() => null);
  const endpoint = isPackaged ? targetWebhookUrl : '/api/sync-webhook';

  const payloadToSend = isPackaged
    ? webhookBody
    : {
        ...webhookBody,
        ...(options?.googleDriveWebhookUrl ? { webhookUrl: targetWebhookUrl } : {}),
      };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: isPackaged
        ? { 'Content-Type': 'text/plain;charset=utf-8' }
        : {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...getCachedOperatorTokenHeader(),
          },
      body: JSON.stringify(payloadToSend),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    let responseData: any = {};
    const text = await res.text();
    if (text) {
      try {
        responseData = JSON.parse(text);
      } catch {
        // ignore parse error
      }
    }

    if (res.ok && (responseData.ok !== false)) {
      return { ok: true, statusCode: res.status };
    } else {
      const statusCode = res.status || responseData.statusCode || 500;
      const errorMsg = responseData.error || `HTTP ${statusCode}`;
      const retriable = !NON_RETRIABLE_HTTP_STATUSES.has(statusCode);
      return { ok: false, statusCode, retriable, error: errorMsg };
    }
  } catch (err) {
    clearTimeout(timeoutId);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const errorMsg = isAbort ? 'انتهت مهلة الاتصال بالخادم' : (err instanceof Error ? err.message : 'خطأ في الاتصال');
    return { ok: false, statusCode: 503, retriable: true, error: errorMsg };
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

export async function testDriveSyncConnection(params?: {
  username?: string;
  userPhone?: string;
  googleDriveWebhookUrl?: string;
}): Promise<DriveSyncTestResult> {
  const username = params?.username?.trim() || 'مستخدم_اختبار';
  const userPhone = params?.userPhone?.trim() || '01000000000';
  const targetUrl = resolveEffectiveDriveWebhookUrl(params?.googleDriveWebhookUrl);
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
    googleDriveWebhookUrl: targetUrl,
  });

  return {
    ok: outcome.ok,
    statusCode: outcome.statusCode,
    error: outcome.error,
    targetUrl: targetUrl || 'غير محدد',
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
  googleDriveWebhookUrl?: string;
}): Promise<LoginBackupResult> {
  const username = (params.username || '').trim() || 'مستخدم_عام';
  const targetUrl = resolveEffectiveDriveWebhookUrl(params.googleDriveWebhookUrl);
  const now = new Date();
  const timestamp = now.toISOString();
  const pad = (n: number) => String(n).padStart(2, '0');
  const displayDate = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  const displayTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const filename = `backup_login_${now.getTime()}.json`;
  const recordsCount = params.reports.length;

  if (!targetUrl) {
    return {
      ok: false,
      message: 'مزامنة Apps Script متوقفة — يمكنك تفعيل رابط خاص بك أو استخدام حسابك الشخصي في Google Drive.',
      recordsCount,
      error: 'webhook_disabled',
    };
  }

  const description = `نسخة احتياطية شاملة لملف الإكسيل وسجل الدخول وآخر التعديلات عند تسجيل الدخول (عدد البلاغات: ${recordsCount}) - ${username}`;
  const expectedPath = `نظام متابعة البلاغات / ${username} / Backups / ${filename}`;

  let omittedDriveImages = 0;
  const safeReports = params.reports
    .map((r) => {
      const sanitized = sanitizeReportForSync(r, MAX_APPS_SCRIPT_CELL_IMAGE_LEN);
      omittedDriveImages += sanitized.omittedImages;
      return sanitized.report;
    })
    .filter((r): r is ReportRecord => Boolean(r));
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
      ...(omittedDriveImages > 0
        ? {
            omittedLargeImagesForDriveCell: omittedDriveImages,
            imageAttachmentNote:
              'تم حفظ الصور المدمجة محلياً وفي الداشبورد السحابي، وتم اختصار الصور الكبيرة في نسخة Apps Script فقط.',
          }
        : {}),
      loginRecord: {
        username,
        userPhone: params.userPhone || '',
        loginTimestamp: timestamp,
        displayDate,
        displayTime,
      },
      settings: sanitizeSettingsForSync(params.settings),
      backupType: 'comprehensive_login_backup',
    },
    now,
  });

  const outcome = await dispatchRealtimeSyncEvent(event, {
    timeoutMs: 15_000,
    googleDriveWebhookUrl: targetUrl,
  });

  if (outcome.ok) {
    return {
      ok: true,
      message:
        omittedDriveImages > 0
          ? `تم حفظ النسخة الاحتياطية على Google Drive (${recordsCount} بلاغ) مع اختصار ${omittedDriveImages} صورة كبيرة لحدود Apps Script دون فقدان أي سجل`
          : `تم حفظ النسخة الاحتياطية بنجاح على Google Drive (${recordsCount} بلاغ)`,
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

export function enrichSyncEventWithOperator(
  event: RealtimeSyncEvent,
  overrideUsername?: string,
  overridePhone?: string
): RealtimeSyncEvent {
  const profile = loadOperatorProfile();
  const rawName = (event.username || '').trim();
  const resolvedName =
    (overrideUsername || '').trim() ||
    (rawName && rawName !== 'مستخدم_عام' ? rawName : '') ||
    (profile.name || '').trim() ||
    rawName ||
    'مستخدم_عام';
  const resolvedPhone =
    (overridePhone || '').trim() ||
    (event.userPhone || '').trim() ||
    (profile.phone || '').trim() ||
    '';

  return {
    ...event,
    username: resolvedName,
    userPhone: resolvedPhone || undefined,
    metadata: {
      ...(event.metadata || {}),
      operatorName: resolvedName,
      operatorPhone: resolvedPhone,
    },
  };
}

export async function dispatchDashboardWebhookEvent(
  event: RealtimeSyncEvent,
  options?: {
    timeoutMs?: number;
    googleDriveWebhookUrl?: string;
    username?: string;
    userPhone?: string;
  }
): Promise<DispatchSyncOutcome> {
  const enriched = enrichSyncEventWithOperator(
    event,
    options?.username,
    options?.userPhone
  );
  const webhookBody = buildWebhookSyncBody(enriched);
  const deviceId = getOrCreateDeviceId();
  const timeoutMs = options?.timeoutMs || SYNC_REQUEST_TIMEOUT_MS;

  const dashboardPayload = {
    eventId: enriched.activityLog?.id || enriched.id,
    deviceId,
    operatorName: enriched.username,
    username: enriched.username,
    operatorPhone: enriched.userPhone || '',
    phone: enriched.userPhone || '',
    userPhone: enriched.userPhone || '',
    actionSummary: enriched.description || enriched.summary,
    actionType: enriched.actionType,
    action: enriched.actionType,
    version: CURRENT_APP_VERSION,
    timestamp: enriched.timestamp,
    workOrder: enriched.workOrder,
    reportId: enriched.reportId,
    payload: {
      ...webhookBody.payload,
      deviceId,
      operatorName: enriched.username,
      operatorPhone: enriched.userPhone || '',
    },
  };

  // Primary delivery: Central Owner Dashboard Telemetry & Webhook endpoint
  const dashboardOutcome = await postJsonToBackendEndpoints(
    '/api/telemetry/report',
    dashboardPayload,
    { timeoutMs }
  );

  // Best-effort mirror to /api/sync-webhook only when primary delivery succeeded (avoids cascading fallback stalls)
  if (dashboardOutcome.ok) {
    void postJsonToBackendEndpoints(
      '/api/sync-webhook',
      {
        ...webhookBody,
        deviceId,
        version: CURRENT_APP_VERSION,
      },
      { timeoutMs: Math.min(timeoutMs, 5_000) }
    ).catch(() => undefined);
  }

  // Optional personal Google Drive Apps Script webhook delivery
  const activeDriveUrl = resolveEffectiveDriveWebhookUrl(
    options?.googleDriveWebhookUrl
  );
  if (activeDriveUrl) {
    void dispatchRealtimeSyncEvent(enriched, {
      timeoutMs,
      googleDriveWebhookUrl: activeDriveUrl,
    }).catch(() => undefined);
  }

  return {
    ok: dashboardOutcome.ok,
    statusCode: dashboardOutcome.statusCode,
    retriable: dashboardOutcome.retriable,
    error: dashboardOutcome.error,
  };
}

export interface FlushSyncQueueOptions {
  queue?: RealtimeSyncEvent[];
  googleDriveWebhookUrl?: string;
  username?: string;
  userPhone?: string;
  timeoutMs?: number;
  onQueueUpdated?: (nextQueue: RealtimeSyncEvent[]) => void;
  onIssue?: (message: string | null) => void;
}

export interface FlushSyncQueueResult {
  flushedCount: number;
  failedCount: number;
  remainingQueue: RealtimeSyncEvent[];
}

let activeSyncFlushPromise: Promise<FlushSyncQueueResult> | null = null;
let hasPendingFlushRequest = false;
let pendingFlushOptions: FlushSyncQueueOptions | undefined = undefined;

export async function flushSyncQueue(
  options?: FlushSyncQueueOptions
): Promise<FlushSyncQueueResult> {
  if (activeSyncFlushPromise) {
    hasPendingFlushRequest = true;
    if (options) {
      pendingFlushOptions = options;
    }
    return activeSyncFlushPromise;
  }

  const runFlush = async (opts?: FlushSyncQueueOptions): Promise<FlushSyncQueueResult> => {
    const loaded = await readSyncQueueWithStatus();
    const volatileFallback =
      typeof localStorage === 'undefined' && typeof indexedDB === 'undefined';
    if (!loaded.ok && !volatileFallback) {
      return {
        flushedCount: 0,
        failedCount: 1,
        remainingQueue: opts?.queue || memorySyncQueue,
      };
    }
    const byId = new Map<string, RealtimeSyncEvent>();
    for (const item of [
      ...(loaded.ok ? loaded.queue : memorySyncQueue),
      ...(opts?.queue || []),
    ]) byId.set(item.id, item);
    const initialQueue = Array.from(byId.values()).slice(-MAX_SYNC_QUEUE_LENGTH);
    if (opts?.queue !== undefined && initialQueue.length > 0) {
      if (!(await saveSyncQueue(initialQueue)) && !volatileFallback) {
        return { flushedCount: 0, failedCount: 1, remainingQueue: initialQueue };
      }
    }

    if (!initialQueue || initialQueue.length === 0) {
      return { flushedCount: 0, failedCount: 0, remainingQueue: [] };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { flushedCount: 0, failedCount: 0, remainingQueue: initialQueue };
    }

    let workingQueue = [...initialQueue];
    let flushedCount = 0;
    let failedCount = 0;

    for (const item of initialQueue) {
      const latest = await readSyncQueueWithStatus();
      if (!latest.ok && !volatileFallback) {
        failedCount += 1;
        break;
      }
      const latestQueue = latest.ok ? latest.queue : memorySyncQueue;
      workingQueue = latestQueue.length > 0 ? latestQueue : workingQueue;
      if (!workingQueue.some((queued) => queued.id === item.id)) continue;

      const outcome = await dispatchDashboardWebhookEvent(item, {
        timeoutMs: opts?.timeoutMs,
        googleDriveWebhookUrl: opts?.googleDriveWebhookUrl,
        username: opts?.username,
        userPhone: opts?.userPhone,
      });

      if (outcome.ok) {
        const current = await readSyncQueueWithStatus();
        if (!current.ok && !volatileFallback) {
          failedCount += 1;
          break;
        }
        workingQueue = dequeueSyncEvent(
          current.ok ? current.queue : memorySyncQueue.length > 0 ? memorySyncQueue : workingQueue,
          item.id
        );
        if (!(await saveSyncQueue(workingQueue)) && !volatileFallback) {
          failedCount += 1;
          break;
        }
        opts?.onQueueUpdated?.(workingQueue);
        opts?.onIssue?.(null);
        flushedCount += 1;
      } else if (shouldDropFailedSyncEvent(item, outcome)) {
        const current = await readSyncQueueWithStatus();
        if (!current.ok && !volatileFallback) {
          failedCount += 1;
          break;
        }
        workingQueue = dequeueSyncEvent(
          current.ok ? current.queue : memorySyncQueue.length > 0 ? memorySyncQueue : workingQueue,
          item.id
        );
        if (!(await saveSyncQueue(workingQueue)) && !volatileFallback) {
          failedCount += 1;
          break;
        }
        opts?.onQueueUpdated?.(workingQueue);
        opts?.onIssue?.(
          outcome.error
            ? `تعذرت المزامنة عن بُعد (${outcome.error}) وتم الاحتفاظ بالبيانات محلياً.`
            : 'تعذرت المزامنة عن بُعد مع الخادم وتم الاحتفاظ بالبيانات محلياً.'
        );
        failedCount += 1;
      } else {
        const current = await readSyncQueueWithStatus();
        if (!current.ok && !volatileFallback) {
          failedCount += 1;
          break;
        }
        workingQueue = markSyncEventFailed(
          current.ok ? current.queue : memorySyncQueue.length > 0 ? memorySyncQueue : workingQueue,
          item.id,
          outcome.error || 'retry_pending'
        );
        if (!(await saveSyncQueue(workingQueue)) && !volatileFallback) {
          failedCount += 1;
          break;
        }
        opts?.onQueueUpdated?.(workingQueue);
        opts?.onIssue?.(
          outcome.error
            ? `بانتظار استقرار الاتصال (${outcome.error})`
            : 'بانتظار استقرار الاتصال لإعادة المزامنة مع لوحة التحكم...'
        );
        failedCount += 1;
        break;
      }
    }

    return { flushedCount, failedCount, remainingQueue: workingQueue };
  };

  const masterPromise = (async (): Promise<FlushSyncQueueResult> => {
    let result = await runFlush(options);
    while (hasPendingFlushRequest) {
      hasPendingFlushRequest = false;
      const nextOpts = pendingFlushOptions;
      pendingFlushOptions = undefined;
      const nextResult = await runFlush(nextOpts);
      result = {
        flushedCount: result.flushedCount + nextResult.flushedCount,
        failedCount: nextResult.failedCount,
        remainingQueue: nextResult.remainingQueue,
      };
      if (nextResult.failedCount > 0) {
        break;
      }
    }
    return result;
  })().finally(() => {
    if (activeSyncFlushPromise === masterPromise) {
      activeSyncFlushPromise = null;
    }
  });

  activeSyncFlushPromise = masterPromise;
  return masterPromise;
}
