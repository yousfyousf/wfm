/**
 * src/utils/telemetrySync.ts
 *
 * Centralized telemetry and backend API client that reliably resolves cloud endpoints
 * and syncs user actions, device info, and report operations from all platforms
 * (Web, Electron Desktop, Capacitor Android APK) to the central owner dashboard.
 */

import { CURRENT_APP_VERSION } from './versionTracker.ts';
import { loadOperatorProfile } from './operatorProfile.ts';
import {
  IDB_TELEMETRY_QUEUE_KEY,
  notifyOutboxChanged,
  readStorageArrayWithFallback,
  setMemoryPendingCount,
  upsertFifoQueueItem,
  writeStorageJsonResilient,
} from './outboxQueue.ts';

export const PRIMARY_CLOUD_BACKEND =
  'https://ais-dev-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app';
export const SHARED_CLOUD_BACKEND =
  'https://ais-pre-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app';
export const DEV_CLOUD_BACKEND =
  'https://ais-dev-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app';
export const LEGACY_DEV_CLOUD_BACKEND =
  'https://ais-pre-xbsff7yjxcuwog4rpkttwp-893107686929.europe-west2.run.app';
const CUSTOM_BACKEND_STORAGE_KEY = 'balaghat_custom_backend_url';

const STORAGE_DEVICE_ID_KEY = 'balaghat_device_id_v2';
const STORAGE_OFFLINE_QUEUE_KEY = 'balaghat_telemetry_queue_v2';
const DEFAULT_REQUEST_TIMEOUT_MS = 12_000;

export interface TelemetryPayload {
  eventId?: string;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  actionSummary: string;
  actionType: string;
  version: string;
  timestamp: string;
  workOrder?: string;
  reportId?: string;
  changes?: unknown;
  report?: {
    id?: string;
    workOrder?: string;
    contractor?: string;
    reportType?: string;
    location?: string;
    monthYear?: string;
  };
}

export interface BackendRequestOutcome<T = Record<string, unknown>> {
  ok: boolean;
  statusCode?: number;
  retriable: boolean;
  error?: string;
  data?: T;
}

export interface DeviceBanEventPayload {
  reason?: string;
  message: string;
}

type DeviceBanListener = (payload: DeviceBanEventPayload) => void;
const deviceBanListeners = new Set<DeviceBanListener>();
let lastDeviceBanState: DeviceBanEventPayload | null = null;

export function getLastDeviceBanState(): DeviceBanEventPayload | null {
  return lastDeviceBanState;
}

export function subscribeDeviceBanned(listener: DeviceBanListener): () => void {
  deviceBanListeners.add(listener);
  if (lastDeviceBanState) {
    try {
      listener(lastDeviceBanState);
    } catch {
      // ignore listener errors
    }
  }
  return () => {
    deviceBanListeners.delete(listener);
  };
}

function emitDeviceBanned(payload: DeviceBanEventPayload): void {
  lastDeviceBanState = payload;
  try {
    if (typeof window !== 'undefined') {
      localStorage.removeItem(STORAGE_OFFLINE_QUEUE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  for (const listener of deviceBanListeners) {
    try {
      listener(payload);
    } catch {
      // ignore listener errors
    }
  }
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server_node';
  try {
    let id = localStorage.getItem(STORAGE_DEVICE_ID_KEY);
    if (!id) {
      id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      localStorage.setItem(STORAGE_DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'volatile_dev_' + Math.random().toString(36).slice(2, 8);
  }
}

function getValidatedCustomBackendOrigin(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CUSTOM_BACKEND_STORAGE_KEY)?.trim();
    if (!raw) return null;
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return parsed.origin;
    }
    if (
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname.toLowerCase())
    ) {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveApiEndpoints(apiPath: string): string[] {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const endpoints: string[] = [];
  let packagedOrNative = false;

  if (typeof window !== 'undefined' && window.location) {
    const proto = (window.location.protocol || '').toLowerCase();
    const host = (window.location.host || '').toLowerCase();
    const hostname = (window.location.hostname || host.split(':')[0] || '').toLowerCase();
    const isLoopbackHost =
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]';
    const isPackagedScheme =
      proto === 'file:' || proto === 'capacitor:' || proto === 'ionic:';

    // Packaged Android APK (Capacitor defaults to https://localhost) & Electron (file://)
    // do NOT run a local Express API, so prioritize cloud backends immediately.
    const isCapacitorAndroidHttpsLocalhost = proto === 'https:' && isLoopbackHost && !window.location.port;
    packagedOrNative = isPackagedScheme || isCapacitorAndroidHttpsLocalhost;

    if ((proto === 'http:' || proto === 'https:') && !isPackagedScheme && !isCapacitorAndroidHttpsLocalhost) {
      endpoints.push(normalizedPath);
    }
  } else {
    endpoints.push(normalizedPath);
  }

  const customOrigin = getValidatedCustomBackendOrigin();
  if (customOrigin) {
    endpoints.push(`${customOrigin}${normalizedPath}`);
  }

  endpoints.push(`${PRIMARY_CLOUD_BACKEND}${normalizedPath}`);
  endpoints.push(`${SHARED_CLOUD_BACKEND}${normalizedPath}`);
  endpoints.push(`${DEV_CLOUD_BACKEND}${normalizedPath}`);
  endpoints.push(`${LEGACY_DEV_CLOUD_BACKEND}${normalizedPath}`);

  if (packagedOrNative) {
    endpoints.push(`http://127.0.0.1:3000${normalizedPath}`);
  }

  return [...new Set(endpoints)];
}

function resolveFetchCredentialsForEndpoint(endpoint: string): RequestCredentials {
  if (endpoint.startsWith('/')) return 'include';
  if (typeof window === 'undefined' || !window.location) return 'omit';
  try {
    const parsed = new URL(endpoint);
    if (parsed.origin === window.location.origin) {
      return 'include';
    }
  } catch {
    return 'omit';
  }
  return 'omit';
}

interface ElectronBackendProxyBridge {
  backendRequest?: (payload: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }) => Promise<{ ok: boolean; status: number; text: string; error?: string }>;
}

async function performEndpointHttpRequest(params: {
  endpoint: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers: Record<string, string>;
  bodyText?: string;
  timeoutMs: number;
}): Promise<{ ok: boolean; status: number; text: string }> {
  const { endpoint, method, headers, bodyText, timeoutMs } = params;
  const electronBridge =
    typeof window !== 'undefined'
      ? (window as unknown as { electronPlatform?: ElectronBackendProxyBridge }).electronPlatform
      : undefined;

  // Inside installed Electron desktop (file://), route absolute https/http requests through
  // main-process Node HTTP client so Chromium Origin:null / preflight CORS / edge blocks never trigger 403.
  if (
    electronBridge?.backendRequest &&
    typeof window !== 'undefined' &&
    window.location?.protocol === 'file:' &&
    /^https?:\/\//i.test(endpoint)
  ) {
    const proxied = await electronBridge.backendRequest({
      url: endpoint,
      method,
      headers,
      body: bodyText,
      timeoutMs,
    });
    if (proxied && typeof proxied.status === 'number') {
      return {
        ok: Boolean(proxied.ok),
        status: proxied.status,
        text: typeof proxied.text === 'string' ? proxied.text : '',
      };
    }
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : undefined;

  try {
    const res = await fetch(endpoint, {
      method,
      credentials: resolveFetchCredentialsForEndpoint(endpoint),
      headers,
      ...(bodyText !== undefined ? { body: bodyText } : {}),
      mode: 'cors',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (timer) clearTimeout(timer);
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      text,
    };
  } catch (err) {
    if (timer) clearTimeout(timer);
    throw err;
  }
}

async function sendJsonWithMethodToBackendEndpoints<T = Record<string, unknown>>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  apiPath: string,
  payload?: unknown,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
  }
): Promise<BackendRequestOutcome<T>> {
  const endpoints = resolveApiEndpoints(apiPath);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  let lastStatusCode: number | undefined;
  let lastError = 'تعذر الاتصال بالخادم المركزي';
  let sawNonRetriableClientError = false;

  for (const ep of endpoints) {
    try {
      const hasBody = payload !== undefined && method !== 'DELETE';
      const bodyText = hasBody ? JSON.stringify(payload) : undefined;
      const res = await performEndpointHttpRequest({
        endpoint: ep,
        method,
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
          ...(options?.headers || {}),
        },
        bodyText,
        timeoutMs,
      });
      lastStatusCode = res.status;

      let parsed: Record<string, unknown> | null = null;
      if (res.text) {
        try {
          parsed = JSON.parse(res.text) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      if (res.ok && parsed && parsed.ok !== false) {
        return {
          ok: true,
          statusCode: res.status,
          retriable: false,
          data: parsed as T,
        };
      }

      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        lastError = parsed.error.trim();
      } else if (parsed && typeof parsed.message === 'string' && parsed.message.trim()) {
        lastError = parsed.message.trim();
      } else {
        lastError = `HTTP ${res.status}`;
      }

      if (res.status === 401 && parsed) {
        return {
          ok: false,
          statusCode: 401,
          retriable: false,
          error: lastError,
          data: parsed as T,
        };
      }

      if (res.status === 403 && parsed?.banned === true) {
        emitDeviceBanned({
          reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
          message: lastError || 'تم حظر هذا الجهاز من المزامنة.',
        });
        return {
          ok: false,
          statusCode: 403,
          retriable: false,
          error: lastError,
          data: parsed as T,
        };
      }

      // If same-origin endpoint returned a structured API rejection, don't mask it
      if (
        ep.startsWith('/') &&
        parsed &&
        (res.status === 400 ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 404 ||
          res.status === 429 ||
          res.status === 503)
      ) {
        sawNonRetriableClientError = res.status < 500 && res.status !== 429;
        return {
          ok: false,
          statusCode: res.status,
          retriable: !sawNonRetriableClientError,
          error: lastError,
          data: parsed as T,
        };
      }

      // Non-JSON 401/403 from an intermediate proxy (like Cloud Run preview auth HTML) must keep retrying fallbacks
      if (parsed && res.status >= 400 && res.status < 500 && res.status !== 404 && res.status !== 429) {
        sawNonRetriableClientError = true;
      }
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بالخادم'
          : err instanceof Error
          ? err.message
          : 'خطأ في الشبكة';
    }
  }

  return {
    ok: false,
    statusCode: lastStatusCode ?? 503,
    retriable: !sawNonRetriableClientError,
    error: lastError,
  };
}

export function postJsonToBackendEndpoints<T = Record<string, unknown>>(
  apiPath: string,
  payload: unknown,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
  }
): Promise<BackendRequestOutcome<T>> {
  return sendJsonWithMethodToBackendEndpoints<T>('POST', apiPath, payload, options);
}

export function patchJsonToBackendEndpoints<T = Record<string, unknown>>(
  apiPath: string,
  payload: unknown,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
  }
): Promise<BackendRequestOutcome<T>> {
  return sendJsonWithMethodToBackendEndpoints<T>('PATCH', apiPath, payload, options);
}

export function putJsonToBackendEndpoints<T = Record<string, unknown>>(
  apiPath: string,
  payload: unknown,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
  }
): Promise<BackendRequestOutcome<T>> {
  return sendJsonWithMethodToBackendEndpoints<T>('PUT', apiPath, payload, options);
}

export function deleteJsonFromBackendEndpoints<T = Record<string, unknown>>(
  apiPath: string,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
  }
): Promise<BackendRequestOutcome<T>> {
  return sendJsonWithMethodToBackendEndpoints<T>('DELETE', apiPath, undefined, options);
}

export async function getJsonFromBackendEndpoints<T = Record<string, unknown>>(
  apiPath: string,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
  }
): Promise<BackendRequestOutcome<T>> {
  const endpoints = resolveApiEndpoints(apiPath);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  let lastStatusCode: number | undefined;
  let lastError = 'تعذر الاتصال بالخادم المركزي';

  for (const ep of endpoints) {
    try {
      const res = await performEndpointHttpRequest({
        endpoint: ep,
        method: 'GET',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(options?.headers || {}),
        },
        timeoutMs,
      });
      lastStatusCode = res.status;

      let parsed: Record<string, unknown> | null = null;
      if (res.text) {
        try {
          parsed = JSON.parse(res.text) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      if (res.ok && parsed && parsed.ok !== false) {
        return {
          ok: true,
          statusCode: res.status,
          retriable: false,
          data: parsed as T,
        };
      }

      if (res.status === 401 && parsed) {
        return {
          ok: false,
          statusCode: 401,
          retriable: false,
          error:
            (typeof parsed.error === 'string' && parsed.error) ||
            'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.',
          data: parsed as T,
        };
      }

      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        lastError = parsed.error.trim();
      } else {
        lastError = `HTTP ${res.status}`;
      }

      if (res.status === 403 && parsed?.banned === true) {
        emitDeviceBanned({
          reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
          message: lastError || 'تم حظر هذا الجهاز من الوصول.',
        });
        return {
          ok: false,
          statusCode: 403,
          retriable: false,
          error: lastError,
          data: parsed as T,
        };
      }

      if (
        ep.startsWith('/') &&
        parsed &&
        (res.status === 400 ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 404 ||
          res.status === 429 ||
          res.status === 503)
      ) {
        const isClientNonRetriable = res.status < 500 && res.status !== 429;
        return {
          ok: false,
          statusCode: res.status,
          retriable: !isClientNonRetriable,
          error: lastError,
          data: parsed as T,
        };
      }
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بالخادم'
          : err instanceof Error
          ? err.message
          : 'خطأ في الشبكة';
    }
  }

  return {
    ok: false,
    statusCode: lastStatusCode ?? 503,
    retriable: true,
    error: lastError,
  };
}

let telemetryMemoryQueue: TelemetryPayload[] = [];

function loadQueue(): TelemetryPayload[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_OFFLINE_QUEUE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.length >= telemetryMemoryQueue.length ? parsed : telemetryMemoryQueue;
      }
    }
  } catch {
    // ignore
  }
  return telemetryMemoryQueue;
}

function saveQueue(queue: TelemetryPayload[]): void {
  const bounded = queue.slice(-50);
  telemetryMemoryQueue = bounded;
  if (typeof window === 'undefined') return;
  writeStorageJsonResilient(STORAGE_OFFLINE_QUEUE_KEY, IDB_TELEMETRY_QUEUE_KEY, bounded, {
    trackArrayCount: true,
  });
}

export async function hydrateTelemetryQueueFromIdb(): Promise<TelemetryPayload[]> {
  if (typeof window === 'undefined') return [];
  const hydrated = await readStorageArrayWithFallback<TelemetryPayload>(
    STORAGE_OFFLINE_QUEUE_KEY,
    IDB_TELEMETRY_QUEUE_KEY
  );
  if (hydrated.length > 0) {
    telemetryMemoryQueue = hydrated;
    setMemoryPendingCount(STORAGE_OFFLINE_QUEUE_KEY, hydrated.length);
    notifyOutboxChanged();
  }
  return hydrated;
}

let isFlushing = false;

export async function flushTelemetryQueue(): Promise<void> {
  if (isFlushing || typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const queue = await readStorageArrayWithFallback<TelemetryPayload>(
    STORAGE_OFFLINE_QUEUE_KEY,
    IDB_TELEMETRY_QUEUE_KEY
  );
  if (queue.length === 0) {
    saveQueue([]);
    return;
  }

  isFlushing = true;
  const remaining: TelemetryPayload[] = [];
  const profile = loadOperatorProfile();

  try {
    for (let i = 0; i < queue.length; i += 1) {
      const item = queue[i];
      const enrichedItem: TelemetryPayload = {
        ...item,
        operatorName: (item.operatorName || profile.name || 'مستخدم_عام').trim(),
        operatorPhone: (item.operatorPhone || profile.phone || '').trim(),
      };
      const outcome = await postJsonToBackendEndpoints('/api/telemetry/report', enrichedItem);
      if (!outcome.ok) {
        if (outcome.statusCode === 403 && (outcome.data as { banned?: boolean } | undefined)?.banned) {
          remaining.length = 0;
          break;
        }
        if (outcome.retriable) {
          // Preserve strict FIFO ordering: pause and keep current + subsequent items
          remaining.push(enrichedItem, ...queue.slice(i + 1));
          break;
        }
      }
    }
    saveQueue(remaining);
  } finally {
    isFlushing = false;
  }
}

/**
 * Dispatches a telemetry event to the central owner dashboard.
 * Tries online endpoints immediately, falls back to offline queue.
 */
export async function sendTelemetryAction(params: {
  eventId?: string;
  actionSummary: string;
  actionType: string;
  operatorName?: string;
  operatorPhone?: string;
  timestamp?: string;
  workOrder?: string;
  reportId?: string;
  contractor?: string;
  location?: string;
  reportType?: string;
  monthYear?: string;
  changes?: unknown;
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const deviceId = getOrCreateDeviceId();
  const profile = loadOperatorProfile();
  const operatorName = (params.operatorName || profile.name || 'مستخدم_عام').trim();
  const operatorPhone = (params.operatorPhone || profile.phone || '').trim();

  const hasReportMeta = Boolean(
    params.workOrder || params.reportId || params.contractor || params.location || params.reportType || params.monthYear
  );

  const payload: TelemetryPayload = {
    ...(params.eventId ? { eventId: params.eventId } : {}),
    deviceId,
    operatorName: operatorName || 'مشغل_ميداني',
    operatorPhone,
    actionSummary: params.actionSummary.slice(0, 300),
    actionType: params.actionType.slice(0, 50),
    version: CURRENT_APP_VERSION,
    timestamp: params.timestamp || new Date().toISOString(),
    ...(params.workOrder && params.workOrder !== '—' ? { workOrder: params.workOrder } : {}),
    ...(params.reportId ? { reportId: params.reportId } : {}),
    ...(params.changes ? { changes: params.changes } : {}),
    ...(hasReportMeta
      ? {
          report: {
            ...(params.reportId ? { id: params.reportId } : {}),
            ...(params.workOrder && params.workOrder !== '—' ? { workOrder: params.workOrder } : {}),
            ...(params.contractor ? { contractor: params.contractor } : {}),
            ...(params.reportType ? { reportType: params.reportType } : {}),
            ...(params.location ? { location: params.location } : {}),
            ...(params.monthYear ? { monthYear: params.monthYear } : {}),
          },
        }
      : {}),
  };

  const outcome = await postJsonToBackendEndpoints('/api/telemetry/report', payload);

  if (!outcome.ok) {
    if (outcome.retriable) {
      const queue = loadQueue();
      const next = upsertFifoQueueItem(
        queue.map((q) => ({ ...q, id: q.eventId || `${q.timestamp}_${q.actionType}` })),
        { ...payload, id: payload.eventId || `${payload.timestamp}_${payload.actionType}` },
        50
      ).map(({ id: _omit, ...rest }) => rest as TelemetryPayload);
      saveQueue(next);
    }
  } else {
    void flushTelemetryQueue();
  }

  return outcome.ok;
}

export function neutralizeCsvCell(raw: unknown): string {
  const str = String(raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  const trimmed = str.replace(/^[\s\u00A0]+/, '');
  const safe = /^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(trimmed) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function sanitizeTelHref(rawPhone: unknown): string {
  const raw = String(rawPhone ?? '');
  if (/[*#;,]/.test(raw)) return '';
  return raw.replace(/[^+\d]/g, '');
}

const MAX_SNAPSHOT_IMAGE_LEN = 260_000;

export const STORAGE_WORKSPACE_SNAPSHOT_DIRTY_KEY =
  'balaghat_workspace_snapshot_dirty_v1';

export function hasDirtyWorkspaceSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(STORAGE_WORKSPACE_SNAPSHOT_DIRTY_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setDirtyWorkspaceSnapshot(dirty: boolean): void {
  if (typeof window === 'undefined') return;
  setMemoryPendingCount(STORAGE_WORKSPACE_SNAPSHOT_DIRTY_KEY, dirty ? 1 : 0);
  try {
    if (dirty) {
      window.localStorage.setItem(STORAGE_WORKSPACE_SNAPSHOT_DIRTY_KEY, 'true');
    } else {
      window.localStorage.removeItem(STORAGE_WORKSPACE_SNAPSHOT_DIRTY_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
  notifyOutboxChanged();
}

function sanitizeLightReportItem(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const r = raw as Record<string, unknown>;
  const beforeImg = typeof r.beforeImageDataUrl === 'string' ? r.beforeImageDataUrl : '';
  const afterImg = typeof r.afterImageDataUrl === 'string' ? r.afterImageDataUrl : '';
  let lightCustomValues = r.customValues;
  if (r.customValues && typeof r.customValues === 'object' && !Array.isArray(r.customValues)) {
    const cvCopy: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r.customValues as Record<string, unknown>)) {
      if (
        typeof v === 'string' &&
        v.startsWith('data:image/') &&
        v.length > MAX_SNAPSHOT_IMAGE_LEN
      ) {
        cvCopy[k] = '';
      } else {
        cvCopy[k] = v;
      }
    }
    lightCustomValues = cvCopy;
  }
  return {
    ...r,
    beforeImageDataUrl:
      beforeImg.startsWith('data:image/') && beforeImg.length <= MAX_SNAPSHOT_IMAGE_LEN
        ? beforeImg
        : '',
    afterImageDataUrl:
      afterImg.startsWith('data:image/') && afterImg.length <= MAX_SNAPSHOT_IMAGE_LEN
        ? afterImg
        : '',
    ...(lightCustomValues ? { customValues: lightCustomValues } : {}),
  };
}

export async function syncUserWorkspaceSnapshot(params: {
  operatorName?: string;
  operatorPhone?: string;
  programName?: string;
  columnTitles?: Record<string, string>;
  reports: unknown[];
  customColumns?: unknown[];
  activityLogs?: unknown[];
  templateSchemas?: Record<string, unknown> | unknown[];
  customTemplates?: unknown[];
  templateReports?: Record<string, unknown[]>;
  notes?: unknown[];
  version?: string;
  onPendingDualDeleteIds?: (ids: string[]) => void;
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setDirtyWorkspaceSnapshot(true);
    return false;
  }

  const deviceId = getOrCreateDeviceId();
  const profile = loadOperatorProfile();
  const operatorName =
    (params.operatorName || profile.name || 'مستخدم_عام').trim() || 'مستخدم_عام';
  const operatorPhone = (params.operatorPhone || profile.phone || '').trim();

  const lightReports = (Array.isArray(params.reports) ? params.reports : [])
    .slice(0, 10_000)
    .map(sanitizeLightReportItem);

  let lightTemplateReports: Record<string, unknown[]> | undefined;
  if (params.templateReports && typeof params.templateReports === 'object') {
    const mapOut: Record<string, unknown[]> = {};
    for (const [tabId, list] of Object.entries(params.templateReports)) {
      if (!Array.isArray(list)) continue;
      mapOut[tabId] = list.slice(0, 2000).map(sanitizeLightReportItem);
    }
    if (Object.keys(mapOut).length > 0) {
      lightTemplateReports = mapOut;
    }
  }

  const payload = {
    deviceId,
    operatorName,
    operatorPhone,
    version: params.version || CURRENT_APP_VERSION,
    ...(params.programName ? { programName: params.programName } : {}),
    ...(params.columnTitles ? { columnTitles: params.columnTitles } : {}),
    reports: lightReports,
    customColumns: Array.isArray(params.customColumns) ? params.customColumns.slice(0, 60) : [],
    activityLogs: Array.isArray(params.activityLogs) ? params.activityLogs.slice(0, 500) : [],
    ...(params.templateSchemas ? { templateSchemas: params.templateSchemas } : {}),
    ...(Array.isArray(params.customTemplates) ? { customTemplates: params.customTemplates } : {}),
    ...(lightTemplateReports ? { templateReports: lightTemplateReports } : {}),
    ...(Array.isArray(params.notes) ? { notes: params.notes.slice(0, 100) } : {}),
  };

  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    pendingDualDeleteIds?: string[];
  }>('/api/telemetry/snapshot', payload, {
    timeoutMs: 15_000,
  });

  setDirtyWorkspaceSnapshot(!outcome.ok);

  if (
    outcome.ok &&
    Array.isArray(outcome.data?.pendingDualDeleteIds) &&
    outcome.data.pendingDualDeleteIds.length > 0
  ) {
    params.onPendingDualDeleteIds?.(outcome.data.pendingDualDeleteIds);
  }
  return outcome.ok;
}

export async function ackPendingDualDeletes(ids: string[]): Promise<boolean> {
  if (typeof window === 'undefined' || !Array.isArray(ids) || ids.length === 0) {
    return false;
  }
  const deviceId = getOrCreateDeviceId();
  const outcome = await postJsonToBackendEndpoints('/api/workspace/ack-dual-deletes', {
    deviceId,
    ids,
  });
  return outcome.ok;
}

export interface WorkspaceRestoreResult {
  ok: boolean;
  matched: boolean;
  operatorName?: string;
  operatorPhone?: string;
  programName?: string;
  columnTitles?: Record<string, string>;
  reports: Array<Record<string, unknown> & { id: string }>;
  customColumns: Array<{ id: string; name: string; type?: string }>;
  templateSchemas?: Record<string, unknown>;
  customTemplates?: unknown[];
  templateReports?: Record<string, Array<Record<string, unknown> & { id: string }>>;
  notes?: unknown[];
  pendingDualDeleteIds: string[];
  matchedWorkspacesCount: number;
  error?: string;
}

export async function restoreUserWorkspaceFromDashboard(params: {
  operatorName: string;
  operatorPhone: string;
}): Promise<WorkspaceRestoreResult> {
  const deviceId = getOrCreateDeviceId();
  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    matched?: boolean;
    operatorName?: string;
    operatorPhone?: string;
    programName?: string;
    columnTitles?: Record<string, string>;
    reports?: Array<Record<string, unknown> & { id: string }>;
    customColumns?: Array<{ id: string; name: string; type?: string }>;
    templateSchemas?: Record<string, unknown>;
    customTemplates?: unknown[];
    templateReports?: Record<string, Array<Record<string, unknown> & { id: string }>>;
    notes?: unknown[];
    pendingDualDeleteIds?: string[];
    matchedWorkspacesCount?: number;
  }>('/api/workspace/restore', {
    deviceId,
    operatorName: params.operatorName,
    operatorPhone: params.operatorPhone,
  });

  if (!outcome.ok || !outcome.data?.matched) {
    return {
      ok: false,
      matched: false,
      reports: [],
      customColumns: [],
      pendingDualDeleteIds: [],
      matchedWorkspacesCount: 0,
      error: outcome.error || 'لم يتم العثور على بيانات مطابقة لهذا الاسم ورقم التليفون.',
    };
  }

  return {
    ok: true,
    matched: true,
    operatorName: outcome.data.operatorName,
    operatorPhone: outcome.data.operatorPhone,
    programName: outcome.data.programName,
    columnTitles: outcome.data.columnTitles,
    reports: Array.isArray(outcome.data.reports) ? outcome.data.reports : [],
    customColumns: Array.isArray(outcome.data.customColumns) ? outcome.data.customColumns : [],
    templateSchemas:
      outcome.data.templateSchemas &&
      typeof outcome.data.templateSchemas === 'object' &&
      !Array.isArray(outcome.data.templateSchemas)
        ? outcome.data.templateSchemas
        : undefined,
    customTemplates: Array.isArray(outcome.data.customTemplates)
      ? outcome.data.customTemplates
      : undefined,
    templateReports:
      outcome.data.templateReports &&
      typeof outcome.data.templateReports === 'object' &&
      !Array.isArray(outcome.data.templateReports)
        ? outcome.data.templateReports
        : undefined,
    notes: Array.isArray(outcome.data.notes) ? outcome.data.notes : undefined,
    pendingDualDeleteIds: Array.isArray(outcome.data.pendingDualDeleteIds)
      ? outcome.data.pendingDualDeleteIds
      : [],
    matchedWorkspacesCount: outcome.data.matchedWorkspacesCount || 1,
  };
}

/**
 * Merges restored records into existing local records without deleting any local record,
 * skipping any records flagged in owner pendingDualDeleteIds.
 */
export function mergeRestoredReportsSafely<T extends { id: string }>(
  localReports: T[],
  restoredReports: T[],
  blockedIds: string[] = []
): { merged: T[]; addedCount: number } {
  const blocked = new Set(blockedIds);
  const byId = new Map<string, T>();
  for (const item of localReports) {
    if (!blocked.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  let addedCount = 0;
  for (const remote of restoredReports) {
    if (blocked.has(remote.id)) continue;
    if (!byId.has(remote.id)) {
      byId.set(remote.id, remote);
      addedCount += 1;
    }
  }
  return {
    merged: Array.from(byId.values()),
    addedCount,
  };
}



