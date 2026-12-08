/**
 * src/utils/androidBackgroundSync.ts
 *
 * Manages Android / Capacitor / APK lifecycle & network-restoration background sync:
 * - Monitors Capacitor App ('appStateChange' / 'pause' / 'resume'), DOM 'visibilitychange' / 'pagehide' / 'focus',
 *   and network 'online' / 'offline' transitions.
 * - On pause/backgrounding: attempts a bounded best-effort outbox flush & local persistence so
 *   the UI never remains stuck on "جاري المزامنة" when WebView freezes sockets.
 * - On resume or network restoration: immediately resumes outbox delivery + pulls latest account-bound
 *   reports & embedded images strictly keyed by (operatorName + operatorPhone) using strict deduplication.
 * - Respects Auto Low-Spec Mode and applies exponential backoff on repeated failures to conserve battery & data.
 */

import { buildCanonicalAccountKey } from './syncIdentityAndDedupe.ts';

export type AndroidResumeTriggerReason =
  | 'app_resumed'
  | 'network_restored'
  | 'visibility_visible'
  | 'manual_resume';

export interface AndroidBackgroundSyncSettings {
  resumeSyncEnabled: boolean;
  backgroundFlushOnPause: boolean;
  pullDeltaOnResume: boolean;
  lowSpecMode: boolean;
}

export interface AndroidBackgroundRuntimeState {
  isActive: boolean;
  isOnline: boolean;
  isRunning: boolean;
  lastPausedAt: number;
  lastResumedAt: number;
  lastSyncSuccessAt: number;
  lastTriggerReason?: AndroidResumeTriggerReason;
  consecutiveFailures: number;
  nextAllowedSyncAt: number;
  status:
    | 'idle'
    | 'syncing_resume'
    | 'flushed_on_pause'
    | 'synced'
    | 'backoff_waiting'
    | 'paused_offline';
  statusMessage?: string;
  lastMergedAddedCount?: number;
  lastMergedUpdatedCount?: number;
}

export const STORAGE_ANDROID_BG_SYNC_KEY = 'balaghat_android_bg_sync_v1';
export const ANDROID_STANDARD_RESUME_COOLDOWN_MS = 15_000;
export const ANDROID_LOW_SPEC_RESUME_COOLDOWN_MS = 120_000;
export const ANDROID_MAX_FAILURE_BACKOFF_MS = 15 * 60 * 1000;
export const ANDROID_PAUSE_FLUSH_TIMEOUT_STANDARD_MS = 4_000;
export const ANDROID_PAUSE_FLUSH_TIMEOUT_LOW_SPEC_MS = 2_500;

export const DEFAULT_ANDROID_BACKGROUND_SETTINGS: AndroidBackgroundSyncSettings = {
  resumeSyncEnabled: true,
  backgroundFlushOnPause: true,
  pullDeltaOnResume: true,
  lowSpecMode: false,
};

interface CapacitorWindowLike {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      App?: {
        addListener?: (
          eventName: string,
          listenerFunc: (data: { isActive?: boolean }) => void
        ) => Promise<{ remove?: () => void }> | { remove?: () => void };
      };
    };
  };
}

export function isAndroidCapacitorRuntime(winOverride?: {
  location?: { protocol?: string };
  navigator?: { userAgent?: string };
  Capacitor?: CapacitorWindowLike['Capacitor'];
}): boolean {
  const w =
    winOverride ||
    (typeof window !== 'undefined'
      ? (window as unknown as {
          location?: { protocol?: string };
          navigator?: { userAgent?: string };
          Capacitor?: CapacitorWindowLike['Capacitor'];
        })
      : undefined);
  if (!w) return false;
  const proto = w.location?.protocol || '';
  if (proto === 'capacitor:' || proto === 'ionic:') return true;
  if (w.Capacitor?.getPlatform?.() === 'android') return true;
  if (w.Capacitor?.isNativePlatform?.() && proto !== 'file:') return true;
  const ua = w.navigator?.userAgent || '';
  return /Android/i.test(ua) && /\bwv\b/i.test(ua);
}

export function normalizeAndroidBackgroundSettings(
  raw: Partial<AndroidBackgroundSyncSettings> | null | undefined
): AndroidBackgroundSyncSettings {
  return {
    resumeSyncEnabled:
      typeof raw?.resumeSyncEnabled === 'boolean' ? raw.resumeSyncEnabled : true,
    backgroundFlushOnPause:
      typeof raw?.backgroundFlushOnPause === 'boolean' ? raw.backgroundFlushOnPause : true,
    pullDeltaOnResume:
      typeof raw?.pullDeltaOnResume === 'boolean' ? raw.pullDeltaOnResume : true,
    lowSpecMode: Boolean(raw?.lowSpecMode),
  };
}

export function loadAndroidBackgroundSettings(
  storageOverride?: Pick<Storage, 'getItem'>
): AndroidBackgroundSyncSettings {
  const store =
    storageOverride ||
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (!store) return { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS };
  try {
    const raw = store.getItem(STORAGE_ANDROID_BG_SYNC_KEY);
    if (!raw) return { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS };
    return normalizeAndroidBackgroundSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS };
  }
}

export function saveAndroidBackgroundSettings(
  settings: AndroidBackgroundSyncSettings,
  storageOverride?: Pick<Storage, 'setItem'>
): AndroidBackgroundSyncSettings {
  const clean = normalizeAndroidBackgroundSettings(settings);
  const store =
    storageOverride ||
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (store) {
    try {
      store.setItem(STORAGE_ANDROID_BG_SYNC_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage quota errors
    }
  }
  return clean;
}

export function createInitialAndroidBackgroundRuntimeState(): AndroidBackgroundRuntimeState {
  const isOnline =
    typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  return {
    isActive: true,
    isOnline,
    isRunning: false,
    lastPausedAt: 0,
    lastResumedAt: 0,
    lastSyncSuccessAt: 0,
    consecutiveFailures: 0,
    nextAllowedSyncAt: 0,
    status: isOnline ? 'idle' : 'paused_offline',
  };
}

export function computeAndroidResumeBackoffMs(consecutiveFailures: number): number {
  if (!Number.isFinite(consecutiveFailures) || consecutiveFailures <= 0) {
    return 0;
  }
  const exp = Math.min(5, Math.max(0, Math.floor(consecutiveFailures) - 1));
  return Math.min(ANDROID_MAX_FAILURE_BACKOFF_MS, 30_000 * Math.pow(2, exp));
}

export function resolveAndroidResumeCooldownMs(lowSpecMode: boolean): number {
  return lowSpecMode
    ? ANDROID_LOW_SPEC_RESUME_COOLDOWN_MS
    : ANDROID_STANDARD_RESUME_COOLDOWN_MS;
}

export function shouldTriggerAndroidResumeSync(params: {
  nowMs?: number;
  isOnline: boolean;
  hasPendingOutbox: boolean;
  reason: AndroidResumeTriggerReason;
  settings: AndroidBackgroundSyncSettings;
  state: AndroidBackgroundRuntimeState;
  force?: boolean;
}): { allowed: boolean; reason: string } {
  const nowMs = params.nowMs ?? Date.now();
  if (!params.force && !params.settings.resumeSyncEnabled) {
    return { allowed: false, reason: 'resume_sync_disabled' };
  }
  if (!params.isOnline) {
    return { allowed: false, reason: 'offline' };
  }
  if (params.state.isRunning) {
    return { allowed: false, reason: 'already_running' };
  }
  if (
    !params.force &&
    params.reason !== 'network_restored' &&
    params.state.nextAllowedSyncAt > nowMs
  ) {
    return { allowed: false, reason: 'failure_backoff_active' };
  }
  const cooldownMs = resolveAndroidResumeCooldownMs(params.settings.lowSpecMode);
  if (
    !params.force &&
    !params.hasPendingOutbox &&
    params.reason !== 'network_restored' &&
    params.state.lastResumedAt > 0 &&
    nowMs - params.state.lastResumedAt < cooldownMs
  ) {
    return { allowed: false, reason: 'cooldown_active' };
  }
  return { allowed: true, reason: 'ready' };
}

export function resolveAndroidPausePlan(params: {
  settings: AndroidBackgroundSyncSettings;
  isOnline: boolean;
  pendingCount: number;
}): {
  shouldPersistLocal: boolean;
  shouldAttemptBoundedFlush: boolean;
  timeoutMs: number;
  clearSyncingIndicatorAfterFlush: boolean;
} {
  const timeoutMs = params.settings.lowSpecMode
    ? ANDROID_PAUSE_FLUSH_TIMEOUT_LOW_SPEC_MS
    : ANDROID_PAUSE_FLUSH_TIMEOUT_STANDARD_MS;
  return {
    shouldPersistLocal: true,
    shouldAttemptBoundedFlush:
      Boolean(params.settings.backgroundFlushOnPause) &&
      params.isOnline &&
      Math.max(0, params.pendingCount) > 0,
    timeoutMs,
    clearSyncingIndicatorAfterFlush: true,
  };
}

export async function executeAndroidBoundedPauseFlush(params: {
  settings: AndroidBackgroundSyncSettings;
  isOnline: boolean;
  pendingCount: number;
  persistLocalSnapshot?: () => void | Promise<void>;
  flushOutbox: () => Promise<boolean>;
  onGuaranteeUiReset?: () => void;
  nowMs?: number;
}): Promise<{
  flushed: boolean;
  timedOut: boolean;
  uiResetApplied: boolean;
  pausedAt: number;
}> {
  const nowMs = params.nowMs ?? Date.now();
  try {
    await params.persistLocalSnapshot?.();
  } catch {
    // ignore storage fallback errors
  }

  const plan = resolveAndroidPausePlan({
    settings: params.settings,
    isOnline: params.isOnline,
    pendingCount: params.pendingCount,
  });

  if (!plan.shouldAttemptBoundedFlush) {
    params.onGuaranteeUiReset?.();
    return {
      flushed: false,
      timedOut: false,
      uiResetApplied: true,
      pausedAt: nowMs,
    };
  }

  let timedOut = false;
  let flushed = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  try {
    const result = await Promise.race([
      params.flushOutbox().then((ok) => ({ ok, timedOut: false })),
      new Promise<{ ok: boolean; timedOut: boolean }>((resolve) => {
        timerId = setTimeout(() => {
          resolve({ ok: false, timedOut: true });
        }, plan.timeoutMs);
      }),
    ]);
    timedOut = result.timedOut;
    flushed = result.ok;
  } catch {
    flushed = false;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    params.onGuaranteeUiReset?.();
  }

  return {
    flushed,
    timedOut,
    uiResetApplied: true,
    pausedAt: nowMs,
  };
}

export interface AndroidResumeSyncOutcome {
  executed: boolean;
  skippedReason?: string;
  outboxFlushedOk: boolean;
  deltaPulledOk: boolean;
  addedCount: number;
  updatedCount: number;
  accountKey: string;
  nextState: AndroidBackgroundRuntimeState;
}

export async function executeAndroidResumeSyncCycle(params: {
  reason: AndroidResumeTriggerReason;
  isOnline: boolean;
  hasPendingOutbox: boolean;
  settings: AndroidBackgroundSyncSettings;
  state: AndroidBackgroundRuntimeState;
  operatorName?: string;
  operatorPhone?: string;
  flushOutbox: () => Promise<boolean>;
  pullAccountDelta?: (accountCtx: {
    operatorName: string;
    operatorPhone: string;
    accountKey: string;
  }) => Promise<{ ok: boolean; addedCount: number; updatedCount: number }>;
  onGuaranteeUiReset?: () => void;
  nowMs?: number;
  force?: boolean;
}): Promise<AndroidResumeSyncOutcome> {
  const nowMs = params.nowMs ?? Date.now();
  const cleanName = (params.operatorName || '').trim();
  const cleanPhone = (params.operatorPhone || '').trim();
  const accountKey = buildCanonicalAccountKey(cleanName, cleanPhone);

  const check = shouldTriggerAndroidResumeSync({
    nowMs,
    isOnline: params.isOnline,
    hasPendingOutbox: params.hasPendingOutbox,
    reason: params.reason,
    settings: params.settings,
    state: params.state,
    force: params.force,
  });

  if (!check.allowed) {
    return {
      executed: false,
      skippedReason: check.reason,
      outboxFlushedOk: false,
      deltaPulledOk: false,
      addedCount: 0,
      updatedCount: 0,
      accountKey,
      nextState: {
        ...params.state,
        isOnline: params.isOnline,
        status: !params.isOnline ? 'paused_offline' : params.state.status,
      },
    };
  }

  let outboxFlushedOk = false;
  let deltaPulledOk = true;
  let addedCount = 0;
  let updatedCount = 0;

  try {
    outboxFlushedOk = await params.flushOutbox();
    if (
      params.settings.pullDeltaOnResume &&
      params.pullAccountDelta &&
      accountKey
    ) {
      const pullRes = await params.pullAccountDelta({
        operatorName: cleanName,
        operatorPhone: cleanPhone,
        accountKey,
      });
      deltaPulledOk = pullRes.ok;
      addedCount = pullRes.addedCount || 0;
      updatedCount = pullRes.updatedCount || 0;
    }

    const cycleSucceeded = outboxFlushedOk && deltaPulledOk;
    if (cycleSucceeded) {
      return {
        executed: true,
        outboxFlushedOk,
        deltaPulledOk,
        addedCount,
        updatedCount,
        accountKey,
        nextState: {
          ...params.state,
          isActive: true,
          isOnline: params.isOnline,
          isRunning: false,
          lastResumedAt: nowMs,
          lastSyncSuccessAt: nowMs,
          lastTriggerReason: params.reason,
          consecutiveFailures: 0,
          nextAllowedSyncAt: 0,
          status: 'synced',
          lastMergedAddedCount: addedCount,
          lastMergedUpdatedCount: updatedCount,
          statusMessage:
            addedCount > 0 || updatedCount > 0
              ? `تمت المزامنة والاستئناف (+${addedCount} جديد · ${updatedCount} محدث)`
              : 'تم استئناف المزامنة والتحقق بنجاح',
        },
      };
    }

    const nextFailures = params.state.consecutiveFailures + 1;
    const backoffMs = computeAndroidResumeBackoffMs(nextFailures);
    return {
      executed: true,
      outboxFlushedOk,
      deltaPulledOk,
      addedCount,
      updatedCount,
      accountKey,
      nextState: {
        ...params.state,
        isActive: true,
        isOnline: params.isOnline,
        isRunning: false,
        lastResumedAt: nowMs,
        lastTriggerReason: params.reason,
        consecutiveFailures: nextFailures,
        nextAllowedSyncAt: nowMs + backoffMs,
        status: 'backoff_waiting',
        statusMessage: `بانتظار استقرار الشبكة — محاولة قادمة بعد ${Math.round(backoffMs / 1000)} ثانية`,
      },
    };
  } catch {
    const nextFailures = params.state.consecutiveFailures + 1;
    const backoffMs = computeAndroidResumeBackoffMs(nextFailures);
    return {
      executed: true,
      outboxFlushedOk: false,
      deltaPulledOk: false,
      addedCount: 0,
      updatedCount: 0,
      accountKey,
      nextState: {
        ...params.state,
        isActive: true,
        isOnline: params.isOnline,
        isRunning: false,
        lastResumedAt: nowMs,
        lastTriggerReason: params.reason,
        consecutiveFailures: nextFailures,
        nextAllowedSyncAt: nowMs + backoffMs,
        status: 'backoff_waiting',
        statusMessage: 'تعذر استكمال المزامنة مؤقتاً وتم تأجيل المحاولة لحفظ البطارية.',
      },
    };
  } finally {
    params.onGuaranteeUiReset?.();
  }
}

export function subscribeAndroidLifecycleAndNetworkEvents(callbacks: {
  onOnline: () => void;
  onOffline: () => void;
  onPause: (source: 'capacitor_appStateChange' | 'capacitor_pause' | 'visibility_hidden' | 'pagehide') => void;
  onResume: (source: 'capacitor_appStateChange' | 'capacitor_resume' | 'visibility_visible' | 'window_focus') => void;
}): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const cleanups: Array<() => void> = [];

  const handleOnline = () => callbacks.onOnline();
  const handleOffline = () => callbacks.onOffline();
  const handlePageHide = () => callbacks.onPause('pagehide');
  const handleDomPause = () => callbacks.onPause('capacitor_pause');
  const handleDomResume = () => callbacks.onResume('capacitor_resume');
  const handleFocus = () => callbacks.onResume('window_focus');
  const handleVisibility = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      callbacks.onPause('visibility_hidden');
    } else if (document.visibilityState === 'visible') {
      callbacks.onResume('visibility_visible');
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('focus', handleFocus);
  cleanups.push(() => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('focus', handleFocus);
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('pause', handleDomPause);
    document.addEventListener('resume', handleDomResume);
    cleanups.push(() => {
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('pause', handleDomPause);
      document.removeEventListener('resume', handleDomResume);
    });
  }

  // Hook native Capacitor App plugin listener when available in Android APK shell
  const capWindow = window as unknown as CapacitorWindowLike;
  const appPlugin = capWindow.Capacitor?.Plugins?.App;
  if (appPlugin?.addListener) {
    let disposed = false;
    const attachCapListener = (
      eventName: string,
      handler: (data: { isActive?: boolean }) => void
    ) => {
      try {
        const handleOrPromise = appPlugin.addListener!(eventName, handler);
        if (handleOrPromise && typeof (handleOrPromise as Promise<{ remove?: () => void }>).then === 'function') {
          void (handleOrPromise as Promise<{ remove?: () => void }>).then((handle) => {
            if (disposed) {
              handle?.remove?.();
            } else if (handle?.remove) {
              cleanups.push(() => handle.remove?.());
            }
          }).catch(() => undefined);
        } else if ((handleOrPromise as { remove?: () => void })?.remove) {
          cleanups.push(() => (handleOrPromise as { remove?: () => void }).remove?.());
        }
      } catch {
        // ignore plugin unavailability
      }
    };

    attachCapListener('appStateChange', (state) => {
      if (state && state.isActive === false) {
        callbacks.onPause('capacitor_appStateChange');
      } else if (state && state.isActive === true) {
        callbacks.onResume('capacitor_appStateChange');
      }
    });
    attachCapListener('pause', () => callbacks.onPause('capacitor_pause'));
    attachCapListener('resume', () => callbacks.onResume('capacitor_resume'));

    cleanups.push(() => {
      disposed = true;
    });
  }

  return () => {
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // ignore cleanup errors
      }
    }
  };
}
