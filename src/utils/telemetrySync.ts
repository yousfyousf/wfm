/**
 * src/utils/telemetrySync.ts
 *
 * Centralized telemetry and backend API client that reliably resolves cloud endpoints
 * and syncs user actions, device info, and report operations from all platforms
 * (Web, Electron Desktop, Capacitor Android APK) to the central owner dashboard.
 */

import { CURRENT_APP_VERSION } from './versionTracker.ts';
import { shouldKeepQueued } from './adaptiveSync.ts';
import { loadOperatorProfile } from './operatorProfile.ts';
import {
  IDB_TELEMETRY_QUEUE_KEY,
  notifyOutboxChanged,
  readStorageArrayWithFallbackResult,
  setMemoryPendingCount,
  setLastSyncError,
  upsertFifoQueueItem,
  writeStorageJsonResilient,
} from './outboxQueue.ts';
import {
  bindRecordToAccount,
  buildCanonicalAccountKey,
  computeAccountSnapshotDigest,
  deduplicateRecordsStrict,
  mergeAccountDeltaRecords,
} from './syncIdentityAndDedupe.ts';
import {
  deleteSecureToken,
  ensureSecureTokenHydrated,
  getSecureTokenSync,
  isElectronSecureVaultAvailable,
  isSecureTokenHydrated,
  resetSecureTokenCacheForTests,
  setSecureToken,
} from './secureTokenStorage.ts';

export const OPERATOR_SESSION_STORAGE_KEY = 'balaghat_operator_session_token_v2';
export const DEVICE_SECRET_STORAGE_KEY = 'balaghat_device_secret_v1';

export const PRIMARY_CLOUD_BACKEND =
  'https://service-99999999999999999-171805764837.asia-southeast1.run.app';
export const SHARED_CLOUD_BACKEND =
  'https://ais-dev-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app';
export const LEGACY_SHARED_CLOUD_BACKEND =
  'https://ais-pre-6fzr6u57hpponr4nvkrr3a-637089368129.europe-west3.run.app';
export const LEGACY_DEV_CLOUD_BACKEND =
  'https://ais-pre-xbsff7yjxcuwog4rpkttwp-893107686929.europe-west2.run.app';
export const DEV_CLOUD_BACKEND = PRIMARY_CLOUD_BACKEND;
const CUSTOM_BACKEND_STORAGE_KEY = 'balaghat_custom_backend_url';

const STORAGE_DEVICE_ID_KEY = 'balaghat_device_id_v2';
const STORAGE_OFFLINE_QUEUE_KEY = 'balaghat_telemetry_queue_v2';
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const MAX_DIAGNOSTIC_ENTRIES = 60;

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

export type OperatorPasswordGateRequestMode = 'login' | 'setup' | 'change';
type OperatorPasswordGateListener = (mode: OperatorPasswordGateRequestMode) => void;
const operatorPasswordGateListeners = new Set<OperatorPasswordGateListener>();
let lastOperatorPasswordGateRequest: OperatorPasswordGateRequestMode | null = null;

/**
 * A cached operator token can look valid locally yet be rejected by the
 * server (signing secret changed on republish, epoch bumped, expiry). The
 * silent refresh then answers password_required — previously that result
 * was swallowed and community/chat stayed on "تعذرت المزامنة" forever,
 * because the password gate only opened when NO token was cached. Now the
 * stale token is cleared and the app is asked to show the password gate:
 * one password entry on the already-approved bound device mints a fresh
 * signed token (safe migration; unverifiable old tokens are never trusted).
 */
export function subscribeOperatorPasswordGateRequest(
  listener: OperatorPasswordGateListener
): () => void {
  operatorPasswordGateListeners.add(listener);
  if (lastOperatorPasswordGateRequest) {
    try {
      listener(lastOperatorPasswordGateRequest);
    } catch {
      // ignore listener errors
    }
  }
  return () => {
    operatorPasswordGateListeners.delete(listener);
  };
}

export function clearOperatorPasswordGateRequest(): void {
  lastOperatorPasswordGateRequest = null;
}

function emitOperatorPasswordGateRequest(mode: OperatorPasswordGateRequestMode): void {
  lastOperatorPasswordGateRequest = mode;
  for (const listener of operatorPasswordGateListeners) {
    try {
      listener(mode);
    } catch {
      // ignore listener errors
    }
  }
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

export type ClientRuntimeKind = 'web' | 'electron' | 'capacitor' | 'node';

export interface SyncDiagnosticEntry {
  id: string;
  timestamp: string;
  runtime: ClientRuntimeKind;
  method: string;
  path: string;
  endpoint: string;
  ok: boolean;
  statusCode?: number;
  durationMs: number;
  reason: string;
}

const syncDiagnosticEntries: SyncDiagnosticEntry[] = [];
let rememberedWorkingOrigin: string | null = null;
const AUTH_BLOCKED_TTL_MS = 5 * 60 * 1000;
const authBlockedOriginsMap = new Map<string, number>();
const adaptiveBackoffMap = new Map<string, { failures: number; nextRetryAt: number }>();
const inFlightGetRequestsMap = new Map<string, Promise<BackendRequestOutcome<unknown>>>();

export interface NetworkQualitySnapshot {
  online: boolean;
  isWeakNetwork: boolean;
  effectiveType: string;
  saveData: boolean;
  rttMs: number;
  shouldDeferHeavyImages: boolean;
  recommendedTimeoutMs: number;
  recommendedPollIntervalMs: number;
}

export function getNetworkQualitySnapshot(): NetworkQualitySnapshot {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as {
          onLine?: boolean;
          connection?: {
            effectiveType?: string;
            saveData?: boolean;
            rtt?: number;
            downlink?: number;
          };
          mozConnection?: { effectiveType?: string; saveData?: boolean; rtt?: number; downlink?: number };
          webkitConnection?: { effectiveType?: string; saveData?: boolean; rtt?: number; downlink?: number };
        })
      : undefined;

  const online = nav?.onLine !== false;
  const conn = nav?.connection || nav?.mozConnection || nav?.webkitConnection;
  const effectiveType = String(conn?.effectiveType || '4g').toLowerCase();
  const saveData = Boolean(conn?.saveData);
  const rttMs = typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : 0;
  const downlink =
    typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : 10;

  const isWeakNetwork =
    !online ||
    saveData ||
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    effectiveType === '3g' ||
    rttMs >= 700 ||
    downlink < 1.2;

  return {
    online,
    isWeakNetwork,
    effectiveType,
    saveData,
    rttMs,
    shouldDeferHeavyImages: isWeakNetwork,
    recommendedTimeoutMs: isWeakNetwork ? 18_000 : DEFAULT_REQUEST_TIMEOUT_MS,
    recommendedPollIntervalMs: isWeakNetwork ? 24_000 : 8_000,
  };
}

function getEndpointOriginKey(endpoint: string): string {
  if (endpoint.startsWith('/')) return 'same-origin';
  try {
    return new URL(endpoint).origin;
  } catch {
    return endpoint;
  }
}

export function isWrapperGatewayHost(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase();
  if (!host) return false;
  return /(^|\.)(ai\.studio|aistudio\.google\.com|makersuite\.google\.com)$/i.test(host);
}

function isLocalDevHost(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function isOriginAuthBlocked(originKey: string): boolean {
  const blockedAt = authBlockedOriginsMap.get(originKey);
  if (!blockedAt) return false;
  if (Date.now() - blockedAt > AUTH_BLOCKED_TTL_MS) {
    authBlockedOriginsMap.delete(originKey);
    return false;
  }
  return true;
}

function markOriginAuthBlocked(endpoint: string): void {
  const originKey = getEndpointOriginKey(endpoint);
  authBlockedOriginsMap.set(originKey, Date.now());
  if (rememberedWorkingOrigin === originKey) {
    rememberedWorkingOrigin = null;
  }
}

function recordEndpointTransientFailure(endpoint: string): void {
  const originKey = getEndpointOriginKey(endpoint);
  const prev = adaptiveBackoffMap.get(originKey);
  const failures = (prev?.failures ?? 0) + 1;
  const delayMs = Math.min(60_000, 1_500 * Math.pow(2, Math.min(failures - 1, 5)));
  adaptiveBackoffMap.set(originKey, {
    failures,
    nextRetryAt: Date.now() + delayMs,
  });
}

export function getOriginBackoffState(originKey: string): {
  failures: number;
  nextRetryAt: number;
  inCooldown: boolean;
} {
  const entry = adaptiveBackoffMap.get(originKey);
  if (!entry) return { failures: 0, nextRetryAt: 0, inCooldown: false };
  const inCooldown = Date.now() < entry.nextRetryAt;
  return { ...entry, inCooldown };
}

export function resetAdaptiveNetworkBackoff(): void {
  adaptiveBackoffMap.clear();
  authBlockedOriginsMap.clear();
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('online', () => {
    resetAdaptiveNetworkBackoff();
  });
}

export function detectClientRuntimeKind(): ClientRuntimeKind {
  if (typeof window === 'undefined') return 'node';
  const win = window as unknown as {
    location?: { protocol?: string; hostname?: string; port?: string };
    electronPlatform?: { isElectron?: boolean };
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (win.electronPlatform?.isElectron || win.location?.protocol === 'file:') {
    return 'electron';
  }
  try {
    if (win.Capacitor?.isNativePlatform?.()) return 'capacitor';
  } catch {
    // ignore
  }
  const proto = (win.location?.protocol || '').toLowerCase();
  const host = (win.location?.hostname || '').toLowerCase();
  if (
    proto === 'capacitor:' ||
    proto === 'ionic:' ||
    (proto === 'https:' &&
      (host === 'localhost' || host === '127.0.0.1') &&
      !win.location?.port)
  ) {
    return 'capacitor';
  }
  return 'web';
}

function recordSyncDiagnostic(entry: Omit<SyncDiagnosticEntry, 'id' | 'timestamp' | 'runtime'>): void {
  const fullEntry: SyncDiagnosticEntry = {
    id: `diag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    runtime: detectClientRuntimeKind(),
    ...entry,
  };
  syncDiagnosticEntries.push(fullEntry);
  if (syncDiagnosticEntries.length > MAX_DIAGNOSTIC_ENTRIES) {
    syncDiagnosticEntries.splice(0, syncDiagnosticEntries.length - MAX_DIAGNOSTIC_ENTRIES);
  }
  if (!fullEntry.ok && typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(
      `[SyncDiag][${fullEntry.runtime}] ${fullEntry.method} ${fullEntry.endpoint} -> ${
        fullEntry.statusCode ?? 'ERR'
      } (${fullEntry.reason}) [${fullEntry.durationMs}ms]`
    );
  }
}

export function getSyncDiagnostics(): SyncDiagnosticEntry[] {
  return [...syncDiagnosticEntries];
}

export function getLastSyncDiagnostic(): SyncDiagnosticEntry | null {
  return syncDiagnosticEntries.length > 0
    ? syncDiagnosticEntries[syncDiagnosticEntries.length - 1]
    : null;
}

export function clearSyncDiagnostics(): void {
  syncDiagnosticEntries.length = 0;
}

export function formatSyncDiagnosticSummary(entry: SyncDiagnosticEntry | null = getLastSyncDiagnostic()): string {
  if (!entry) return '';
  const statusPart = entry.statusCode ? `HTTP ${entry.statusCode}` : 'NET_ERR';
  let targetLabel = entry.path;
  try {
    if (/^https?:\/\//i.test(entry.endpoint)) {
      const parsed = new URL(entry.endpoint);
      targetLabel = `${parsed.origin}${entry.path}`;
    }
  } catch {
    // keep entry.path
  }
  return `[${entry.runtime}] ${entry.method} ${targetLabel} (${statusPart}: ${entry.reason})`;
}

interface StoredOperatorTokenEnvelope {
  token: string;
  deviceId: string;
  phone: string;
  expiresAt?: string;
}

function normalizePhoneDigitsForToken(raw?: string): string {
  const digits = String(raw || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  if (digits.length < 7) return '';
  if (digits.startsWith('00966') && digits.length >= 14) return `966${digits.slice(5)}`;
  if (digits.startsWith('05') && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith('5') && digits.length === 9) return `966${digits}`;
  return digits;
}

function loadMatchingOperatorToken(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = getSecureTokenSync(OPERATOR_SESSION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredOperatorTokenEnvelope>;
    const token = typeof parsed?.token === 'string' ? parsed.token.trim() : '';
    if (!token) return null;
    if (parsed.expiresAt) {
      const expMs = Date.parse(parsed.expiresAt);
      if (Number.isFinite(expMs) && expMs <= Date.now()) {
        deleteSecureToken(OPERATOR_SESSION_STORAGE_KEY);
        return null;
      }
    }
    const currentDeviceId = getOrCreateDeviceId();
    const currentPhone = normalizePhoneDigitsForToken(loadOperatorProfile().phone);
    if (parsed.deviceId && currentDeviceId && parsed.deviceId !== currentDeviceId) {
      return null;
    }
    if ((parsed.phone || '') !== currentPhone) {
      return null;
    }
    return sanitizeHttpHeaderValue(token) || null;
  } catch {
    return null;
  }
}

export function getOrCreateDeviceSecret(): string {
  if (typeof window === 'undefined') return '';
  const existing = getSecureTokenSync(DEVICE_SECRET_STORAGE_KEY);
  if (existing && existing.trim().length >= 32) return existing.trim();
  // Electron vault not read yet: minting a fresh secret here would orphan the
  // owner-approved identity and force a new approval request. Wait for
  // hydration (async paths below) instead of generating a replacement.
  if (isElectronSecureVaultAvailable() && !isSecureTokenHydrated(DEVICE_SECRET_STORAGE_KEY)) {
    return '';
  }
  const bytes = new Uint8Array(32);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  const secret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  setSecureToken(DEVICE_SECRET_STORAGE_KEY, secret);
  return secret;
}

export async function getOrCreateDeviceSecretAsync(): Promise<string> {
  if (typeof window === 'undefined') return '';
  await ensureSecureTokenHydrated(DEVICE_SECRET_STORAGE_KEY);
  return getOrCreateDeviceSecret();
}

export async function getDeviceSecretHash(): Promise<string> {
  const secret = await getOrCreateDeviceSecretAsync();
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto unavailable');
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getDeviceSecretHeader(): Record<string, string> {
  const secret = getOrCreateDeviceSecret();
  return secret ? { 'X-Device-Secret': secret } : {};
}

export async function getDeviceSecretHeaderAsync(): Promise<Record<string, string>> {
  const secret = await getOrCreateDeviceSecretAsync();
  return secret ? { 'X-Device-Secret': secret } : {};
}

export function hasCachedOperatorToken(): boolean {
  return Boolean(loadMatchingOperatorToken());
}

export function saveOperatorSessionToken(params: {
  token: string;
  deviceId: string;
  operatorPhone?: string;
  expiresAt?: string;
}): void {
  const env: StoredOperatorTokenEnvelope = {
    token: params.token,
    deviceId: params.deviceId,
    phone: normalizePhoneDigitsForToken(params.operatorPhone),
    expiresAt: params.expiresAt,
  };
  setSecureToken(OPERATOR_SESSION_STORAGE_KEY, JSON.stringify(env));
  // An explicit login/refresh just produced a working session: lift the
  // silent-refresh cooldown and drop any pending password-gate prompt it
  // superseded, otherwise the next manual action would wait up to
  // OPERATOR_SESSION_COOLDOWN_MS even though the session is now valid.
  operatorSessionCooldownUntil = 0;
  clearOperatorPasswordGateRequest();
}

export function clearOperatorSessionToken(): void {
  deleteSecureToken(OPERATOR_SESSION_STORAGE_KEY);
}

export function getCachedOperatorTokenHeader(): Record<string, string> {
  const token = loadMatchingOperatorToken();
  return token ? { 'X-Operator-Token': token } : {};
}

let inFlightOperatorTokenPromise: Promise<string | null> | null = null;

/**
 * After a definitive 403 verdict (approval/password required) silent
 * session attempts cool down instead of hammering /api/operator/session
 * on every sync poll (2026-12-18: the app's own retries reached
 * 20/hour and banned its IP). Explicit password login always bypasses.
 */
export const OPERATOR_SESSION_COOLDOWN_MS = 5 * 60_000;
let operatorSessionCooldownUntil = 0;
export function operatorSessionCoolingDown(now = Date.now()): boolean {
  return now < operatorSessionCooldownUntil;
}

export async function ensureOperatorSessionToken(opts?: {
  forceRefresh?: boolean;
  deviceId?: string;
  operatorPhone?: string;
  operatorName?: string;
  /** Supplied only by an explicit login; silent refresh uses the valid token. */
  password?: string;
  /**
   * Manual user actions only («Sync now», profile refresh, right after a
   * login): try the session endpoint even while a definitive verdict is in
   * cooldown. Background polling loops must never set this — the cooldown
   * exists to keep silent refreshes from hammering /api/operator/session.
   */
  bypassCooldown?: boolean;
}): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (!opts?.forceRefresh) {
    const existing = loadMatchingOperatorToken();
    if (existing) return existing;
  }
  if (inFlightOperatorTokenPromise && !opts?.forceRefresh) {
    return inFlightOperatorTokenPromise;
  }
  if (!opts?.password && !opts?.bypassCooldown && operatorSessionCoolingDown()) return null;

  let run: Promise<string | null> | null = null;
  run = (async () => {
    try {
      const profile = loadOperatorProfile();
      const deviceId = (opts?.deviceId || getOrCreateDeviceId()).trim();
      const operatorPhone = (opts?.operatorPhone ?? profile.phone ?? '').trim();
      const operatorName = (opts?.operatorName ?? profile.name ?? '').trim();
      if (!deviceId || deviceId === 'server_node') return null;
      if (!opts?.password && !operatorPhone) return null;

      // Token this attempt is based on. An explicit credential login can
      // complete while this silent refresh is in flight and save a fresh
      // token; that newer token must win over this attempt's verdict —
      // previously the stale attempt's password_required response cleared
      // the just-saved login token, leaving community/chat on 401
      // "يلزم توثيق جلسة المستخدم" right after a successful login.
      const tokenAtStart = loadMatchingOperatorToken();

      const outcome = await sendJsonWithMethodToBackendEndpoints<{
        ok?: boolean;
        operatorToken?: string;
        expiresAt?: string;
        code?: string;
      }>(
        'POST',
        '/api/operator/session',
        {
          deviceId,
          operatorPhone,
          operatorName,
          ...(opts?.password ? { password: opts.password } : {}),
        },
        {
          timeoutMs: 8_000,
          skipOperatorTokenRetry: true,
          headers: {
            ...(await getDeviceSecretHeaderAsync()),
            // A still-valid token refreshes silently; a fresh login needs the
            // password (or legacy password setup) on the server side.
            ...getCachedOperatorTokenHeader(),
          },
        }
      );
      const token =
        outcome.ok && typeof outcome.data?.operatorToken === 'string'
          ? outcome.data.operatorToken.trim()
          : '';
      if (!token) {
        // Definitive server verdict that this approved device must prove
        // its password (stale/unverifiable cached token, legacy setup, or
        // forced change). Drop the stale token so it stops suppressing
        // the gate and stops being sent, then ask the app to prompt.
        // Network/5xx failures carry no such code and never prompt.
        const code = outcome.data?.code;
        if (
          !opts?.password &&
          (code === 'approval_required' ||
            code === 'approval_suspended' ||
            code === 'password_required' ||
            code === 'password_setup_required' ||
            code === 'password_change_required')
        ) {
          operatorSessionCooldownUntil = Date.now() + OPERATOR_SESSION_COOLDOWN_MS;
        }
        if (
          !opts?.password &&
          (code === 'password_required' ||
            code === 'password_setup_required' ||
            code === 'password_change_required')
        ) {
          const currentToken = loadMatchingOperatorToken();
          if (currentToken && currentToken !== tokenAtStart) {
            // A newer explicit login saved this token while we were in
            // flight; our verdict was about the pre-login state.
            clearOperatorPasswordGateRequest();
            return currentToken;
          }
          clearOperatorSessionToken();
          emitOperatorPasswordGateRequest(
            code === 'password_setup_required'
              ? 'setup'
              : code === 'password_change_required'
                ? 'change'
                : 'login'
          );
        }
        return null;
      }
      clearOperatorPasswordGateRequest();

      if (!opts?.password) {
        const currentToken = loadMatchingOperatorToken();
        if (currentToken && currentToken !== tokenAtStart && currentToken !== token) {
          // Newer explicit login won while this silent refresh was in
          // flight; never overwrite its token with ours.
          return currentToken;
        }
      }

      const env: StoredOperatorTokenEnvelope = {
        token,
        deviceId,
        phone: normalizePhoneDigitsForToken(operatorPhone),
        expiresAt: outcome.data?.expiresAt,
      };
      setSecureToken(OPERATOR_SESSION_STORAGE_KEY, JSON.stringify(env));
      return sanitizeHttpHeaderValue(token) || null;
    } catch {
      return null;
    } finally {
      if (inFlightOperatorTokenPromise === run) {
        inFlightOperatorTokenPromise = null;
      }
    }
  })();

  inFlightOperatorTokenPromise = run;
  return run;
}

export function resetBackendClientStateForTests(): void {
  rememberedWorkingOrigin = null;
  syncDiagnosticEntries.length = 0;
  lastSyncedAccountDigestMap.clear();
  inFlightOperatorTokenPromise = null;
  operatorSessionCooldownUntil = 0;
  authBlockedOriginsMap.clear();
  adaptiveBackoffMap.clear();
  inFlightGetRequestsMap.clear();
  resetSecureTokenCacheForTests();
}

const lastSyncedAccountDigestMap = new Map<string, string>();

function validateBackendOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.origin;
    }
    if (
      parsed.protocol === 'http:' &&
      isLocalDevHost(parsed.hostname)
    ) {
      const runtimeHost =
        typeof window !== 'undefined' ? window.location?.hostname || '' : '';
      const runtime = detectClientRuntimeKind();
      if (runtime === 'web' && isLocalDevHost(runtimeHost) && !isWrapperGatewayHost(runtimeHost)) {
        return parsed.origin;
      }
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

function getValidatedCustomBackendOrigin(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CUSTOM_BACKEND_STORAGE_KEY);
    const validated = validateBackendOrigin(raw);
    if (validated && validated.startsWith('http://') && typeof process !== 'undefined' && process.env?.NODE_ENV === 'test') {
      return null;
    }
    return validated;
  } catch {
    return null;
  }
}

function getConfiguredEnvBackends(): string[] {
  const candidates: unknown[] = [];
  if (typeof window !== 'undefined') {
    const winCfg = window as unknown as { __BALAGHAT_BACKEND_URL__?: unknown };
    if (winCfg.__BALAGHAT_BACKEND_URL__) {
      candidates.push(winCfg.__BALAGHAT_BACKEND_URL__);
    }
  }
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv) {
      candidates.push(
        metaEnv.VITE_API_BASE_URL,
        metaEnv.VITE_BACKEND_URL,
        metaEnv.VITE_SHARED_CLOUD_BACKEND
      );
    }
  } catch {
    // ignore in non-ESM/Node environments without import.meta.env
  }
  const out: string[] = [];
  for (const c of candidates) {
    const valid = validateBackendOrigin(c);
    if (valid && !out.includes(valid)) {
      out.push(valid);
    }
  }
  return out;
}

function sanitizeHttpHeaderValue(raw: string): string {
  return String(raw || '').replace(/[^\x20-\x7E]/g, '').trim();
}

function sanitizeHeadersRecord(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const clean = sanitizeHttpHeaderValue(v);
    if (clean) {
      out[k] = clean;
    }
  }
  return out;
}

export function resolvePrimaryCloudUrl(apiPath: string): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const customOrigin = getValidatedCustomBackendOrigin();
  if (customOrigin && customOrigin.startsWith('https://')) {
    return `${customOrigin}${normalizedPath}`;
  }
  for (const envOrigin of getConfiguredEnvBackends()) {
    if (envOrigin.startsWith('https://')) {
      return `${envOrigin}${normalizedPath}`;
    }
  }
  return `${PRIMARY_CLOUD_BACKEND}${normalizedPath}`;
}

function resolveOrderedApiEndpoints(apiPath: string): string[] {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const endpoints: string[] = [];
  const runtime = detectClientRuntimeKind();
  const isCapacitor = runtime === 'capacitor';
  const isElectron = runtime === 'electron';
  const currentHost =
    typeof window !== 'undefined' ? (window.location?.hostname || '').toLowerCase() : '';
  const allowSameOrigin =
    !isCapacitor &&
    !isElectron &&
    !isWrapperGatewayHost(currentHost) &&
    !isOriginAuthBlocked('same-origin');

  if (allowSameOrigin) {
    endpoints.push(normalizedPath);
  }

  const allowLoopbackFallback =
    runtime === 'web' && isLocalDevHost(currentHost) && !isWrapperGatewayHost(currentHost);

  const pushOriginIfAllowed = (origin: string | null) => {
    if (!origin) return;
    if (isCapacitor && !origin.startsWith('https://')) {
      return;
    }
    try {
      const parsed = new URL(origin);
      if (isLocalDevHost(parsed.hostname) && !allowLoopbackFallback) {
        return;
      }
    } catch {
      return;
    }
    endpoints.push(`${origin}${normalizedPath}`);
  };

  pushOriginIfAllowed(getValidatedCustomBackendOrigin());

  for (const envOrigin of getConfiguredEnvBackends()) {
    pushOriginIfAllowed(envOrigin);
  }

  endpoints.push(`${PRIMARY_CLOUD_BACKEND}${normalizedPath}`);
  endpoints.push(`${SHARED_CLOUD_BACKEND}${normalizedPath}`);
  endpoints.push(`${LEGACY_SHARED_CLOUD_BACKEND}${normalizedPath}`);
  endpoints.push(`${LEGACY_DEV_CLOUD_BACKEND}${normalizedPath}`);

  const unique = [...new Set(endpoints)].filter((ep) =>
    isCapacitor ? ep.startsWith('https://') : true
  );

  // Exclude origins currently marked authBlocked (unless all would be excluded)
  const unblocked = unique.filter((ep) => !isOriginAuthBlocked(getEndpointOriginKey(ep)));
  const pool = unblocked.length > 0 ? unblocked : unique;

  // Move remembered working origin to the front if not blocked
  let ordered = pool;
  if (rememberedWorkingOrigin && !isOriginAuthBlocked(rememberedWorkingOrigin)) {
    const canUseRemembered =
      rememberedWorkingOrigin === 'same-origin'
        ? allowSameOrigin
        : !isCapacitor || rememberedWorkingOrigin.startsWith('https://');
    const preferred =
      rememberedWorkingOrigin === 'same-origin'
        ? normalizedPath
        : `${rememberedWorkingOrigin}${normalizedPath}`;
    if (canUseRemembered && ordered.includes(preferred)) {
      ordered = [preferred, ...ordered.filter((item) => item !== preferred)];
    }
  }

  return ordered;
}

function endpointCooldownRetryAt(endpoint: string): number {
  return adaptiveBackoffMap.get(getEndpointOriginKey(endpoint))?.nextRetryAt ?? 0;
}

/**
 * Endpoints a request should actually try, honoring adaptive backoff.
 *
 * Previously cooling-down endpoints were merely deprioritized, so when every
 * backend was unreachable each logical request still fired one doomed fetch
 * per origin (same-origin + 4 cloud backends), and the 8–25s pollers /
 * 10s queue retry multiplied that into hundreds of failed requests.
 *
 * Now: cooling endpoints are skipped while any ready endpoint remains.
 * When all endpoints are cooling down, only the one whose cooldown expires
 * first is returned as a single probe. A failed probe re-arms that origin
 * with a longer delay (1.5s doubling, capped at 60s), so probes rotate
 * across origins; a success clears the origin's backoff, and the browser
 * 'online' event resets all backoff immediately. Worst case, recovery via
 * a cooling origin is delayed until its cooldown expires (<= 60s) — the
 * sync queues keep retrying meanwhile, and user-initiated actions still
 * probe one endpoint instead of becoming no-ops.
 */
export function resolveApiEndpoints(apiPath: string): string[] {
  const ordered = resolveOrderedApiEndpoints(apiPath);
  if (ordered.length <= 1) return ordered;
  const now = Date.now();
  const ready = ordered.filter((ep) => now >= endpointCooldownRetryAt(ep));
  if (ready.length > 0) return ready;
  let probe = ordered[0];
  let probeRetryAt = endpointCooldownRetryAt(probe);
  for (const ep of ordered.slice(1)) {
    const retryAt = endpointCooldownRetryAt(ep);
    if (retryAt < probeRetryAt) {
      probe = ep;
      probeRetryAt = retryAt;
    }
  }
  return [probe];
}

/**
 * True while every backend origin is in adaptive-backoff cooldown.
 * Background pollers/retry timers use this to skip a tick entirely instead
 * of issuing requests that are certain to fail; the next tick after the
 * earliest cooldown expires (<= 60s) probes again. User-initiated actions
 * are not gated by this.
 */
export function areAllBackendEndpointsCoolingDown(): boolean {
  const ordered = resolveOrderedApiEndpoints('/api/health-check');
  if (ordered.length === 0) return false;
  const now = Date.now();
  return ordered.every((ep) => now < endpointCooldownRetryAt(ep));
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
  }) => Promise<{
    ok: boolean;
    status: number;
    text: string;
    redirectedToAuth?: boolean;
    contentType?: string;
    error?: string;
  }>;
}

function isLikelyHtmlOrAuthPage(text: string, contentType = '', finalUrl = ''): boolean {
  const lowerUrl = finalUrl.toLowerCase();
  if (lowerUrl.includes('accounts.google.com') || lowerUrl.includes('__cookie_check.html')) {
    return true;
  }
  if (contentType.toLowerCase().includes('text/html')) return true;
  const trimmed = text.trimStart().slice(0, 128).toLowerCase();
  return trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html');
}

interface CapacitorHttpPluginLike {
  request?: (options: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    data?: unknown;
    connectTimeout?: number;
    readTimeout?: number;
    disableRedirects?: boolean;
    responseType?: string;
  }) => Promise<{
    status?: number;
    data?: unknown;
    headers?: Record<string, string>;
    url?: string;
  }>;
}

async function performEndpointHttpRequest(params: {
  endpoint: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers: Record<string, string>;
  bodyText?: string;
  timeoutMs: number;
}): Promise<{ ok: boolean; status: number; text: string; authBlocked?: boolean; proxyError?: string }> {
  const { endpoint, method, headers, bodyText, timeoutMs } = params;
  const cleanHeaders = sanitizeHeadersRecord(headers);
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
      headers: cleanHeaders,
      body: bodyText,
      timeoutMs,
    });
    if (proxied && typeof proxied.status === 'number') {
      const text = typeof proxied.text === 'string' ? proxied.text : '';
      const htmlAuth =
        Boolean(proxied.redirectedToAuth) ||
        isLikelyHtmlOrAuthPage(text, proxied.contentType || '');
      return {
        ok: Boolean(proxied.ok) && !htmlAuth,
        status: htmlAuth && proxied.status < 400 ? 401 : proxied.status,
        text,
        authBlocked: htmlAuth,
        proxyError: proxied.error,
      };
    }
  }

  // Inside native Android Capacitor APK, prefer CapacitorHttp native plugin so WebView CORS
  // and preflight never block requests to the HTTPS cloud backend.
  const capHttp =
    typeof window !== 'undefined'
      ? (
          window as unknown as {
            Capacitor?: { Plugins?: { CapacitorHttp?: CapacitorHttpPluginLike } };
          }
        ).Capacitor?.Plugins?.CapacitorHttp
      : undefined;

  if (
    capHttp?.request &&
    detectClientRuntimeKind() === 'capacitor' &&
    /^https:\/\//i.test(endpoint)
  ) {
    try {
      let parsedBody: unknown = undefined;
      if (bodyText !== undefined && method !== 'GET' && method !== 'DELETE') {
        try {
          parsedBody = JSON.parse(bodyText);
        } catch {
          parsedBody = bodyText;
        }
      }
      const capRes = await capHttp.request({
        url: endpoint,
        method,
        headers: cleanHeaders,
        ...(parsedBody !== undefined ? { data: parsedBody } : {}),
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        disableRedirects: true,
        responseType: 'text',
      });
      const status = typeof capRes?.status === 'number' ? capRes.status : 500;
      const respHeaders = capRes?.headers || {};
      const contentType = respHeaders['content-type'] || respHeaders['Content-Type'] || '';
      const locationHdr = respHeaders['location'] || respHeaders['Location'] || '';
      const rawData = capRes?.data;
      const text =
        typeof rawData === 'string'
          ? rawData
          : rawData !== undefined && rawData !== null
          ? JSON.stringify(rawData)
          : '';
      const isRedirect = status >= 300 && status < 400;
      const htmlAuth =
        isRedirect ||
        isLikelyHtmlOrAuthPage(text, contentType, locationHdr || capRes?.url || '');
      return {
        ok: status >= 200 && status < 300 && !htmlAuth,
        status: htmlAuth && status < 400 ? 401 : status,
        text,
        authBlocked: htmlAuth,
        proxyError: isRedirect ? 'auth_redirect_blocked' : undefined,
      };
    } catch {
      // Fall through cleanly to WebView fetch fallback if CapacitorHttp bridge throws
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
      headers: cleanHeaders,
      ...(bodyText !== undefined ? { body: bodyText } : {}),
      mode: 'cors',
      redirect: 'manual',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (timer) clearTimeout(timer);

    // 3xx redirects under redirect:'manual' produce opaqueredirect (status 0) or 300-399
    if (res.type === 'opaqueredirect' || res.status === 0 || (res.status >= 300 && res.status < 400)) {
      return {
        ok: false,
        status: 401,
        text: '',
        authBlocked: true,
        proxyError: 'auth_redirect_blocked',
      };
    }

    const text = await res.text();
    const contentType =
      typeof res.headers?.get === 'function' ? res.headers.get('content-type') || '' : '';
    const htmlAuth = isLikelyHtmlOrAuthPage(text, contentType, res.url || '');

    return {
      ok: res.ok && !htmlAuth,
      status: htmlAuth && res.status < 400 ? 401 : res.status,
      text,
      authBlocked: htmlAuth,
    };
  } catch (err) {
    if (timer) clearTimeout(timer);
    throw err;
  }
}

function rememberWorkingEndpointOrigin(endpoint: string): void {
  const key = getEndpointOriginKey(endpoint);
  rememberedWorkingOrigin = key;
  adaptiveBackoffMap.delete(key);
  authBlockedOriginsMap.delete(key);
}

function clearRememberedIfMatched(endpoint: string): void {
  if (!rememberedWorkingOrigin) return;
  if (endpoint.startsWith('/') && rememberedWorkingOrigin === 'same-origin') {
    rememberedWorkingOrigin = null;
    return;
  }
  try {
    if (new URL(endpoint).origin === rememberedWorkingOrigin) {
      rememberedWorkingOrigin = null;
    }
  } catch {
    // ignore
  }
}

function shouldAttachOperatorTokenHeader(apiPath: string): boolean {
  const clean = (apiPath || '').toLowerCase();
  return !clean.startsWith('/api/operator/session') && !clean.startsWith('/api/dashboard/');
}

async function sendJsonWithMethodToBackendEndpoints<T = Record<string, unknown>>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  apiPath: string,
  payload?: unknown,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
    skipOperatorTokenRetry?: boolean;
    endpointOverride?: string[];
  }
): Promise<BackendRequestOutcome<T>> {
  const endpoints = options?.endpointOverride ?? resolveApiEndpoints(apiPath);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  let lastStatusCode: number | undefined;
  let lastError = 'تعذر الاتصال بالخادم المركزي';
  let sawNonRetriableClientError = false;
  let sawReachableResponse = false;
  const cachedOpHeaders = shouldAttachOperatorTokenHeader(apiPath)
    ? getCachedOperatorTokenHeader()
    : {};

  for (const ep of endpoints) {
    const startedAt = Date.now();
    try {
      const hasBody = payload !== undefined && method !== 'DELETE';
      const bodyText = hasBody ? JSON.stringify(payload) : undefined;
      const res = await performEndpointHttpRequest({
        endpoint: ep,
        method,
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
          ...cachedOpHeaders,
          ...(options?.headers || {}),
        },
        bodyText,
        timeoutMs,
      });
      lastStatusCode = res.status;
      if (!res.authBlocked && res.status < 500 && res.status !== 429) {
        sawReachableResponse = true;
      }

      let parsed: Record<string, unknown> | null = null;
      if (res.text) {
        try {
          parsed = JSON.parse(res.text) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      if (res.ok && parsed && parsed.ok !== false) {
        rememberWorkingEndpointOrigin(ep);
        recordSyncDiagnostic({
          method,
          path: apiPath,
          endpoint: ep,
          ok: true,
          statusCode: res.status,
          durationMs: Date.now() - startedAt,
          reason: 'ok',
        });
        return {
          ok: true,
          statusCode: res.status,
          retriable: false,
          data: parsed as T,
        };
      }

      clearRememberedIfMatched(ep);

      if (
        !options?.skipOperatorTokenRetry &&
        shouldAttachOperatorTokenHeader(apiPath) &&
        ((res.status === 401 && parsed?.code === 'operator_token_required') ||
          (res.status === 403 &&
            (parsed?.code === 'operator_identity_mismatch' ||
              // Owner just approved this device: the stale pre-approval
              // token must refresh and retry, not fail forever (posts 0).
              parsed?.code === 'approval_required')))
      ) {
        const freshToken = await ensureOperatorSessionToken({ forceRefresh: true });
        if (freshToken) {
          return sendJsonWithMethodToBackendEndpoints<T>(method, apiPath, payload, {
            ...options,
            headers: {
              ...(options?.headers || {}),
              'X-Operator-Token': freshToken,
            },
            skipOperatorTokenRetry: true,
          });
        }
      }

      if (res.authBlocked) {
        markOriginAuthBlocked(ep);
        lastError = 'تم توجيه الطلب إلى بوابة تسجيل الدخول بدلاً من الخادم — جاري تجربة المسار البديل';
      } else if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        lastError = parsed.error.trim();
        if (res.status >= 500 || res.status === 429) recordEndpointTransientFailure(ep);
      } else if (parsed && typeof parsed.message === 'string' && parsed.message.trim()) {
        lastError = parsed.message.trim();
        if (res.status >= 500 || res.status === 429) recordEndpointTransientFailure(ep);
      } else if (res.proxyError) {
        lastError = `${res.proxyError} (HTTP ${res.status})`;
        recordEndpointTransientFailure(ep);
      } else {
        lastError = `HTTP ${res.status}`;
        if (res.status >= 500 || res.status === 429) recordEndpointTransientFailure(ep);
      }

      recordSyncDiagnostic({
        method,
        path: apiPath,
        endpoint: ep,
        ok: false,
        statusCode: res.status,
        durationMs: Date.now() - startedAt,
        reason: res.authBlocked ? 'auth_redirect_blocked' : parsed ? lastError : 'non_json_or_http_error',
      });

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

      // Structured 4xx rejection from any public API endpoint (e.g. profanity block, validation error)
      if (parsed && res.status >= 400 && res.status < 500 && res.status !== 404 && res.status !== 429) {
        return {
          ok: false,
          statusCode: res.status,
          retriable: false,
          error: lastError,
          data: parsed as T,
        };
      }
    } catch (err) {
      clearRememberedIfMatched(ep);
      recordEndpointTransientFailure(ep);
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بالخادم'
          : err instanceof Error
          ? err.message
          : 'خطأ في الشبكة';
      recordSyncDiagnostic({
        method,
        path: apiPath,
        endpoint: ep,
        ok: false,
        durationMs: Date.now() - startedAt,
        reason: lastError,
      });
    }
  }

  // Cooldown probing: if an attempted origin actually answered with a
  // non-5xx/non-429 HTTP response, connectivity exists, so origins that
  // were skipped only because of cooldown deserve one attempt too (e.g.
  // probe 404s because that deployment lacks the route, another has it).
  // When nothing answered (unreachable) or only 5xx/429 came back, do not
  // fall through — that is exactly the retry noise cooldown exists to stop.
  if (!options?.endpointOverride && sawReachableResponse) {
    const untried = resolveOrderedApiEndpoints(apiPath).filter(
      (ep) => !endpoints.includes(ep)
    );
    if (untried.length > 0) {
      return sendJsonWithMethodToBackendEndpoints<T>(method, apiPath, payload, {
        ...options,
        endpointOverride: untried,
      });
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

async function executeGetJsonFromBackendEndpoints<T = Record<string, unknown>>(
  apiPath: string,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
    skipOperatorTokenRetry?: boolean;
    endpointOverride?: string[];
  }
): Promise<BackendRequestOutcome<T>> {
  const endpoints = options?.endpointOverride ?? resolveApiEndpoints(apiPath);
  const netSnap = getNetworkQualitySnapshot();
  const timeoutMs = options?.timeoutMs ?? netSnap.recommendedTimeoutMs;
  let lastStatusCode: number | undefined;
  let lastError = 'تعذر الاتصال بالخادم المركزي';
  let sawReachableResponse = false;
  const cachedOpHeaders = shouldAttachOperatorTokenHeader(apiPath)
    ? getCachedOperatorTokenHeader()
    : {};

  for (const ep of endpoints) {
    const startedAt = Date.now();
    try {
      const res = await performEndpointHttpRequest({
        endpoint: ep,
        method: 'GET',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...cachedOpHeaders,
          ...(options?.headers || {}),
        },
        timeoutMs,
      });
      lastStatusCode = res.status;
      if (!res.authBlocked && res.status < 500 && res.status !== 429) {
        sawReachableResponse = true;
      }

      let parsed: Record<string, unknown> | null = null;
      if (res.text) {
        try {
          parsed = JSON.parse(res.text) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      if (res.ok && parsed && parsed.ok !== false) {
        rememberWorkingEndpointOrigin(ep);
        recordSyncDiagnostic({
          method: 'GET',
          path: apiPath,
          endpoint: ep,
          ok: true,
          statusCode: res.status,
          durationMs: Date.now() - startedAt,
          reason: 'ok',
        });
        return {
          ok: true,
          statusCode: res.status,
          retriable: false,
          data: parsed as T,
        };
      }

      clearRememberedIfMatched(ep);

      if (
        !options?.skipOperatorTokenRetry &&
        shouldAttachOperatorTokenHeader(apiPath) &&
        ((res.status === 401 && parsed?.code === 'operator_token_required') ||
          (res.status === 403 &&
            (parsed?.code === 'operator_identity_mismatch' ||
              // Owner just approved this device: the stale pre-approval
              // token must refresh and retry, not fail forever (posts 0).
              parsed?.code === 'approval_required')))
      ) {
        const freshToken = await ensureOperatorSessionToken({ forceRefresh: true });
        if (freshToken) {
          return executeGetJsonFromBackendEndpoints<T>(apiPath, {
            ...options,
            headers: {
              ...(options?.headers || {}),
              'X-Operator-Token': freshToken,
            },
            skipOperatorTokenRetry: true,
          });
        }
      }

      if (res.authBlocked) {
        markOriginAuthBlocked(ep);
        lastError = 'تم توجيه الطلب إلى بوابة تسجيل الدخول بدلاً من الخادم — جاري تجربة المسار البديل';
      } else if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        lastError = parsed.error.trim();
        if (res.status >= 500 || res.status === 429) recordEndpointTransientFailure(ep);
      } else if (res.proxyError) {
        lastError = `${res.proxyError} (HTTP ${res.status})`;
        recordEndpointTransientFailure(ep);
      } else {
        lastError = `HTTP ${res.status}`;
        if (res.status >= 500 || res.status === 429) recordEndpointTransientFailure(ep);
      }

      recordSyncDiagnostic({
        method: 'GET',
        path: apiPath,
        endpoint: ep,
        ok: false,
        statusCode: res.status,
        durationMs: Date.now() - startedAt,
        reason: res.authBlocked ? 'auth_redirect_blocked' : parsed ? lastError : 'non_json_or_http_error',
      });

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
      clearRememberedIfMatched(ep);
      recordEndpointTransientFailure(ep);
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بالخادم'
          : err instanceof Error
          ? err.message
          : 'خطأ في الشبكة';
      recordSyncDiagnostic({
        method: 'GET',
        path: apiPath,
        endpoint: ep,
        ok: false,
        durationMs: Date.now() - startedAt,
        reason: lastError,
      });
    }
  }

  // Same reachable-probe fallthrough as the write path above.
  if (!options?.endpointOverride && sawReachableResponse) {
    const untried = resolveOrderedApiEndpoints(apiPath).filter(
      (ep) => !endpoints.includes(ep)
    );
    if (untried.length > 0) {
      return executeGetJsonFromBackendEndpoints<T>(apiPath, {
        ...options,
        endpointOverride: untried,
      });
    }
  }

  return {
    ok: false,
    statusCode: lastStatusCode ?? 503,
    retriable: true,
    error: lastError,
  };
}

export function getJsonFromBackendEndpoints<T = Record<string, unknown>>(
  apiPath: string,
  options?: {
    timeoutMs?: number;
    headers?: Record<string, string>;
    skipOperatorTokenRetry?: boolean;
  }
): Promise<BackendRequestOutcome<T>> {
  const headerSig = options?.headers
    ? Object.entries(options.headers)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}:${v}`)
        .join('|')
    : '';
  const dedupeKey = `${apiPath}::${headerSig}`;
  const existing = inFlightGetRequestsMap.get(dedupeKey);
  if (existing) {
    return existing as Promise<BackendRequestOutcome<T>>;
  }
  const promise = executeGetJsonFromBackendEndpoints<T>(apiPath, options).finally(() => {
    if (inFlightGetRequestsMap.get(dedupeKey) === promise) {
      inFlightGetRequestsMap.delete(dedupeKey);
    }
  });
  inFlightGetRequestsMap.set(dedupeKey, promise as Promise<BackendRequestOutcome<unknown>>);
  return promise;
}

let telemetryMemoryQueue: TelemetryPayload[] = [];

function telemetryQueueItemId(item: TelemetryPayload): string {
  return item.eventId || `${item.deviceId}:${item.timestamp}:${item.actionType}`;
}

function saveQueue(queue: TelemetryPayload[]): Promise<boolean> {
  const bounded = queue.slice(-50);
  telemetryMemoryQueue = bounded;
  if (typeof window === 'undefined') return Promise.resolve(false);
  return writeStorageJsonResilient(STORAGE_OFFLINE_QUEUE_KEY, IDB_TELEMETRY_QUEUE_KEY, bounded, {
    trackArrayCount: true,
  }).then((saved) => {
    if (!saved) setLastSyncError('تعذر حفظ طابور الأحداث على هذا الجهاز.');
    else setLastSyncError(null);
    return saved;
  });
}

export async function hydrateTelemetryQueueFromIdb(): Promise<TelemetryPayload[]> {
  if (typeof window === 'undefined') return [];
  const result = await readStorageArrayWithFallbackResult<TelemetryPayload>(
    STORAGE_OFFLINE_QUEUE_KEY,
    IDB_TELEMETRY_QUEUE_KEY
  );
  if (!result.ok) return telemetryMemoryQueue;
  const hydrated = result.value;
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
  const queueResult = await readStorageArrayWithFallbackResult<TelemetryPayload>(
    STORAGE_OFFLINE_QUEUE_KEY,
    IDB_TELEMETRY_QUEUE_KEY
  );
  if (!queueResult.ok) {
    setLastSyncError('تعذر قراءة طابور الأحداث؛ ستبقى البيانات محفوظة كما هي حتى يمكن قراءتها.');
    return;
  }
  const queue = queueResult.value;
  if (queue.length === 0) {
    // Do not persist an empty list when the backing store was unavailable.
    await saveQueue([]);
    return;
  }

  const profile = loadOperatorProfile();
  const hasToken = Boolean(getCachedOperatorTokenHeader()['X-Operator-Token']);
  if (!hasToken && (!profile.hasCompletedOnboarding || !profile.name.trim() || !profile.phone.trim())) {
    return;
  }

  isFlushing = true;
  const acknowledgedIds = new Set<string>();

  try {
    for (let i = 0; i < queue.length; i += 1) {
      const item = queue[i];
      const enrichedItem: TelemetryPayload = {
        ...item,
        operatorName: (item.operatorName || profile.name || 'مستخدم_عام').trim(),
        operatorPhone: (item.operatorPhone || profile.phone || '').trim(),
      };
      const outcome = await postJsonToBackendEndpoints('/api/telemetry/report', enrichedItem);
      if (outcome.ok || !shouldKeepQueued(outcome)) {
        acknowledgedIds.add(telemetryQueueItemId(enrichedItem));
        continue;
      }
      // Preserve FIFO ordering on retriable errors (including auth/deploy issues).
      break;
    }
  } finally {
    isFlushing = false;
  }

  const latest = await readStorageArrayWithFallbackResult<TelemetryPayload>(
    STORAGE_OFFLINE_QUEUE_KEY,
    IDB_TELEMETRY_QUEUE_KEY
  );
  if (!latest.ok) {
    setLastSyncError('تعذر تحديث طابور الأحداث بعد الإرسال؛ ستبقى نسخة الإعادة محفوظة.');
    return;
  }
  const remaining = latest.value.filter((item) => !acknowledgedIds.has(telemetryQueueItemId(item)));
  await saveQueue(remaining);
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
    eventId: params.eventId || `evt_${deviceId}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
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

  const hasToken = Boolean(getCachedOperatorTokenHeader()['X-Operator-Token']);
  if (!hasToken && (!profile.hasCompletedOnboarding || !operatorName || !operatorPhone)) {
    return false;
  }
  await ensureOperatorSessionToken({ operatorName, operatorPhone }).catch(() => null);
  if (!getCachedOperatorTokenHeader()['X-Operator-Token']) {
    return false;
  }
  const outcome = await postJsonToBackendEndpoints('/api/telemetry/report', payload);

  if (!outcome.ok) {
    if (shouldKeepQueued(outcome)) {
      const queueResult = await readStorageArrayWithFallbackResult<TelemetryPayload>(
        STORAGE_OFFLINE_QUEUE_KEY,
        IDB_TELEMETRY_QUEUE_KEY
      );
      if (!queueResult.ok) {
        const payloadId = telemetryQueueItemId(payload);
        if (!telemetryMemoryQueue.some((queued) => telemetryQueueItemId(queued) === payloadId)) {
          telemetryMemoryQueue = [...telemetryMemoryQueue, payload].slice(-50);
        }
        setMemoryPendingCount(STORAGE_OFFLINE_QUEUE_KEY, telemetryMemoryQueue.length);
        setLastSyncError('تعذر قراءة الطابور الدائم؛ احتُفظ بالحدث مؤقتاً في الذاكرة.');
        return false;
      }
      const queue = queueResult.value;
      const next = upsertFifoQueueItem(
        queue.map((q) => ({ ...q, id: q.eventId || `${q.timestamp}_${q.actionType}` })),
        { ...payload, id: payload.eventId || `${payload.timestamp}_${payload.actionType}` },
        50
      ).map(({ id: _omit, ...rest }) => rest as TelemetryPayload);
      if (!(await saveQueue(next))) return false;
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

let lastImageSyncWarning: string | null = null;

export function getLastImageSyncWarning(): string | null {
  return lastImageSyncWarning;
}

async function compressSnapshotImageDataUrl(dataUrl: string): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return '';
  if (dataUrl.length <= MAX_SNAPSHOT_IMAGE_LEN) return dataUrl;
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode_failed'));
      el.src = dataUrl;
    });
    let width = img.naturalWidth || img.width || 900;
    let height = img.naturalHeight || img.height || 900;
    const maxSide = 900;
    if (width > maxSide || height > maxSide) {
      const ratio = Math.min(maxSide / width, maxSide / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, width, height);
    let quality = 0.76;
    let out = canvas.toDataURL('image/jpeg', quality);
    while (out.length > MAX_SNAPSHOT_IMAGE_LEN && quality > 0.32) {
      quality = Math.max(0.3, quality - 0.14);
      out = canvas.toDataURL('image/jpeg', quality);
    }
    return out;
  } catch {
    return dataUrl;
  }
}

const WEAK_NETWORK_DEFER_IMAGE_LEN = 24_000;

async function sanitizeLightReportItemAsync(
  raw: unknown,
  onOmittedImage?: () => void,
  deferHeavyImages = false
): Promise<unknown> {
  if (!raw || typeof raw !== 'object') return raw;
  const r = raw as Record<string, unknown>;
  const rawBefore = typeof r.beforeImageDataUrl === 'string' ? r.beforeImageDataUrl : '';
  const rawAfter = typeof r.afterImageDataUrl === 'string' ? r.afterImageDataUrl : '';
  const maxAllowed = deferHeavyImages ? WEAK_NETWORK_DEFER_IMAGE_LEN : MAX_SNAPSHOT_IMAGE_LEN;

  const beforeImg =
    rawBefore.startsWith('data:image/')
      ? deferHeavyImages && rawBefore.length > WEAK_NETWORK_DEFER_IMAGE_LEN
        ? ''
        : await compressSnapshotImageDataUrl(rawBefore)
      : '';
  const afterImg =
    rawAfter.startsWith('data:image/')
      ? deferHeavyImages && rawAfter.length > WEAK_NETWORK_DEFER_IMAGE_LEN
        ? ''
        : await compressSnapshotImageDataUrl(rawAfter)
      : '';

  if (
    (rawBefore.startsWith('data:image/') && !beforeImg) ||
    (beforeImg && beforeImg.length > maxAllowed)
  ) {
    onOmittedImage?.();
  }
  if (
    (rawAfter.startsWith('data:image/') && !afterImg) ||
    (afterImg && afterImg.length > maxAllowed)
  ) {
    onOmittedImage?.();
  }

  let lightCustomValues = r.customValues;
  if (r.customValues && typeof r.customValues === 'object' && !Array.isArray(r.customValues)) {
    const cvCopy: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r.customValues as Record<string, unknown>)) {
      if (typeof v === 'string' && v.startsWith('data:image/')) {
        if (deferHeavyImages && v.length > WEAK_NETWORK_DEFER_IMAGE_LEN) {
          cvCopy[k] = '';
          onOmittedImage?.();
        } else {
          const compressedCv = await compressSnapshotImageDataUrl(v);
          if (compressedCv.length > maxAllowed) {
            cvCopy[k] = '';
            onOmittedImage?.();
          } else {
            cvCopy[k] = compressedCv;
          }
        }
      } else {
        cvCopy[k] = v;
      }
    }
    lightCustomValues = cvCopy;
  }

  return {
    ...r,
    beforeImageDataUrl:
      beforeImg.startsWith('data:image/') && beforeImg.length <= maxAllowed ? beforeImg : '',
    afterImageDataUrl:
      afterImg.startsWith('data:image/') && afterImg.length <= maxAllowed ? afterImg : '',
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
  onImageSyncWarning?: (warning: string) => void;
  /**
   * Manual user action only («Sync now», owner-dashboard push, profile
   * save): attempt the session endpoint even inside a post-403 cooldown.
   * Background timers never set this.
   */
  bypassSessionCooldown?: boolean;
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setDirtyWorkspaceSnapshot(true);
    return false;
  }

  const netSnap = getNetworkQualitySnapshot();
  const deviceId = getOrCreateDeviceId();
  const profile = loadOperatorProfile();
  const operatorName =
    (params.operatorName || profile.name || 'مستخدم_عام').trim() || 'مستخدم_عام';
  const operatorPhone = (params.operatorPhone || profile.phone || '').trim();

  const identityCtx = {
    operatorName,
    operatorPhone,
  };
  const accountKey = buildCanonicalAccountKey(operatorName, operatorPhone);

  const boundSourceReports = deduplicateRecordsStrict(
    (Array.isArray(params.reports) ? params.reports : [])
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map((r) => bindRecordToAccount(r, identityCtx)),
    identityCtx
  ).deduped;

  let omittedImagesCount = 0;
  const markOmitted = () => {
    omittedImagesCount += 1;
  };

  const lightReports = await Promise.all(
    boundSourceReports
      .slice(0, 10_000)
      .map((item) => sanitizeLightReportItemAsync(item, markOmitted, netSnap.shouldDeferHeavyImages))
  );

  let lightTemplateReports: Record<string, unknown[]> | undefined;
  if (params.templateReports && typeof params.templateReports === 'object') {
    const mapOut: Record<string, unknown[]> = {};
    for (const [tabId, list] of Object.entries(params.templateReports)) {
      if (!Array.isArray(list)) continue;
      const boundTpl = deduplicateRecordsStrict(
        list
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
          .map((r) => bindRecordToAccount(r, identityCtx)),
        identityCtx
      ).deduped;
      mapOut[tabId] = await Promise.all(
        boundTpl
          .slice(0, 2000)
          .map((item) => sanitizeLightReportItemAsync(item, markOmitted, netSnap.shouldDeferHeavyImages))
      );
    }
    if (Object.keys(mapOut).length > 0) {
      lightTemplateReports = mapOut;
    }
  }

  if (omittedImagesCount > 0) {
    const warnMsg = netSnap.shouldDeferHeavyImages
      ? `تمت مزامنة السجلات والأرقام بنجاح وتأجيل رفع ${omittedImagesCount} صورة ثقيلة بسبب ضعف الشبكة، مع بقائها محفوظة محلياً على جهازك.`
      : `تمت مزامنة السجلات بنجاح مع استثناء ${omittedImagesCount} صورة كبيرة تتجاوز الحد المسموح (${Math.round(
          MAX_SNAPSHOT_IMAGE_LEN / 1024
        )}KB)، بينما تبقى الصور محفوظة محلياً على جهازك.`;
    lastImageSyncWarning = warnMsg;
    params.onImageSyncWarning?.(warnMsg);
  } else {
    lastImageSyncWarning = null;
  }

  const snapshotDigest = accountKey
    ? computeAccountSnapshotDigest({
        accountKey,
        reports: lightReports,
        customColumns: Array.isArray(params.customColumns) ? params.customColumns.slice(0, 60) : [],
        templateReports: lightTemplateReports,
        templateSchemas: params.templateSchemas,
        customTemplates: Array.isArray(params.customTemplates) ? params.customTemplates : [],
        activityLogs: Array.isArray(params.activityLogs) ? params.activityLogs.slice(0, 500) : [],
        notes: Array.isArray(params.notes) ? params.notes.slice(0, 100) : [],
        programName: params.programName,
        columnTitles: params.columnTitles,
      })
    : '';

  if (
    accountKey &&
    snapshotDigest &&
    !hasDirtyWorkspaceSnapshot() &&
    lastSyncedAccountDigestMap.get(accountKey) === snapshotDigest
  ) {
    return true;
  }

  const payload = {
    deviceId,
    operatorName,
    operatorPhone,
    ...(accountKey ? { accountKey } : {}),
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

  const maybeToken = await ensureOperatorSessionToken({
    operatorName,
    operatorPhone,
    ...(params.bypassSessionCooldown ? { bypassCooldown: true } : {}),
  }).catch(() => null);
  if (!maybeToken && !hasCachedOperatorToken()) {
    // No session is available (approval_required / password_required /
    // device_secret gate). Do NOT fire the snapshot request without an
    // X-Operator-Token: the server would answer 401 on every poll tick.
    // Keep the snapshot dirty and let the UI surface the real gate reason
    // (emitted by the session attempt) instead of a silent 401 loop.
    setDirtyWorkspaceSnapshot(true);
    return false;
  }
  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    pendingDualDeleteIds?: string[];
  }>('/api/telemetry/snapshot', payload, {
    timeoutMs: netSnap.isWeakNetwork ? 22_000 : 15_000,
  });

  if (outcome.ok && accountKey && snapshotDigest) {
    lastSyncedAccountDigestMap.set(accountKey, snapshotDigest);
  }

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
 * Merges restored records into existing local records using strict exact-match
 * deduplication (ID + workOrder + operationDate + full content/attachments),
 * updating only when a strictly newer updatedAt or missing attachment exists.
 */
export function mergeRestoredReportsSafely<T extends object>(
  localReports: T[],
  restoredReports: T[],
  blockedIds: string[] = [],
  identity?: { operatorName?: string; operatorPhone?: string }
): {
  merged: T[];
  addedCount: number;
  updatedCount: number;
  skippedDuplicatesCount: number;
  hasChanges: boolean;
} {
  return mergeAccountDeltaRecords<T>(
    localReports,
    restoredReports,
    blockedIds,
    identity
  );
}
