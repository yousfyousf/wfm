/**
 * src/utils/backgroundUpdateCoordinator.ts
 *
 * Smart background update checker with:
 * - Adaptive interval respecting Auto Low-Spec Mode (45m low-spec vs 20m standard)
 * - Exponential failure backoff (5m -> 10m -> 20m -> 40m -> 60m) to avoid network retry loops
 * - Non-blocking state tracking ('checking', 'updated', 'restart_required', 'update_available', etc.)
 * - Explicit verification that local data & identity session (name + phone) remain preserved
 */

import type { AppUpdateCheckResult } from './operatorProfile.ts';

export type BackgroundUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'updating'
  | 'updated'
  | 'restart_required'
  | 'backoff_waiting';

export interface BackgroundUpdateState {
  status: BackgroundUpdateStatus;
  lastCheckedAt: number;
  lastSuccessAt: number;
  consecutiveFailures: number;
  nextAllowedCheckAt: number;
  latestVersion?: string;
  currentVersion?: string;
  message?: string;
  requiresRestart: boolean;
  preservesLocalSession: boolean;
}

export const NORMAL_BG_UPDATE_INTERVAL_MS = 20 * 60 * 1000;
export const LOW_SPEC_BG_UPDATE_INTERVAL_MS = 45 * 60 * 1000;
export const MAX_BG_UPDATE_BACKOFF_MS = 60 * 60 * 1000;
export const STORAGE_BG_UPDATE_META_KEY = 'balaghat_bg_update_state_v1';

export const PRESERVED_LOCAL_SESSION_KEYS = [
  'balaghat_operator_profile_v1',
  'balaghat_reports_v2',
  'balaghat_sync_queue_v1',
  'balaghat_custom_columns_v2',
  'balaghat_activity_logs_v2',
] as const;

export function computeUpdateBackoffMs(consecutiveFailures: number): number {
  if (!Number.isFinite(consecutiveFailures) || consecutiveFailures <= 0) {
    return 0;
  }
  const exponent = Math.min(4, Math.max(0, Math.floor(consecutiveFailures) - 1));
  return Math.min(MAX_BG_UPDATE_BACKOFF_MS, 5 * 60 * 1000 * Math.pow(2, exponent));
}

export function resolveBackgroundUpdateIntervalMs(lowSpecMode: boolean): number {
  return lowSpecMode ? LOW_SPEC_BG_UPDATE_INTERVAL_MS : NORMAL_BG_UPDATE_INTERVAL_MS;
}

export function shouldRunBackgroundUpdateCheck(params: {
  nowMs?: number;
  isOnline: boolean;
  isVisible: boolean;
  autoCheckEnabled: boolean;
  lowSpecMode: boolean;
  state: Pick<
    BackgroundUpdateState,
    'status' | 'lastCheckedAt' | 'consecutiveFailures' | 'nextAllowedCheckAt'
  >;
  force?: boolean;
}): { allowed: boolean; reason: string } {
  const nowMs = params.nowMs ?? Date.now();
  if (!params.isOnline) {
    return { allowed: false, reason: 'offline' };
  }
  if (!params.force && !params.isVisible) {
    return { allowed: false, reason: 'hidden_tab' };
  }
  if (!params.force && !params.autoCheckEnabled) {
    return { allowed: false, reason: 'auto_check_disabled' };
  }
  if (params.state.status === 'checking' || params.state.status === 'updating') {
    return { allowed: false, reason: 'already_in_flight' };
  }
  if (!params.force && params.state.nextAllowedCheckAt > nowMs) {
    return { allowed: false, reason: 'backoff_cooldown' };
  }
  const minInterval = resolveBackgroundUpdateIntervalMs(params.lowSpecMode);
  if (
    !params.force &&
    params.state.lastCheckedAt > 0 &&
    nowMs - params.state.lastCheckedAt < minInterval
  ) {
    return { allowed: false, reason: 'interval_not_elapsed' };
  }
  return { allowed: true, reason: 'ready' };
}

export function loadPersistedBackgroundUpdateMeta(): Partial<BackgroundUpdateState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_BG_UPDATE_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<BackgroundUpdateState>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePersistedBackgroundUpdateMeta(state: BackgroundUpdateState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_BG_UPDATE_META_KEY,
      JSON.stringify({
        lastCheckedAt: state.lastCheckedAt,
        lastSuccessAt: state.lastSuccessAt,
        consecutiveFailures: state.consecutiveFailures,
        nextAllowedCheckAt: state.nextAllowedCheckAt,
        latestVersion: state.latestVersion,
        currentVersion: state.currentVersion,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function verifyLocalSessionIntegrityForUpdate(
  storageOverride?: Pick<Storage, 'getItem'>
): {
  preservesIdentity: boolean;
  operatorName: string;
  operatorPhone: string;
  preservedKeysCount: number;
} {
  const store =
    storageOverride ||
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (!store) {
    return {
      preservesIdentity: true,
      operatorName: '',
      operatorPhone: '',
      preservedKeysCount: 0,
    };
  }

  let operatorName = '';
  let operatorPhone = '';
  try {
    const rawProfile = store.getItem('balaghat_operator_profile_v1');
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile) as { name?: string; phone?: string };
      operatorName = (parsed.name || '').trim();
      operatorPhone = (parsed.phone || '').trim();
    }
  } catch {
    // ignore parse failure
  }

  let preservedKeysCount = 0;
  for (const k of PRESERVED_LOCAL_SESSION_KEYS) {
    try {
      if (store.getItem(k) !== null) preservedKeysCount += 1;
    } catch {
      // ignore
    }
  }

  return {
    preservesIdentity: Boolean(operatorName && operatorPhone),
    operatorName,
    operatorPhone,
    preservedKeysCount,
  };
}

export function evaluateUpdateResultToBackgroundState(
  prev: BackgroundUpdateState,
  result: AppUpdateCheckResult,
  options?: { nowMs?: number; lowSpecMode?: boolean }
): BackgroundUpdateState {
  const nowMs = options?.nowMs ?? Date.now();
  const isFailure = result.source === 'offline' || result.source === 'github_private_or_not_found';

  if (isFailure) {
    const nextFailures = prev.consecutiveFailures + 1;
    const backoffMs = computeUpdateBackoffMs(nextFailures);
    return {
      ...prev,
      status: 'backoff_waiting',
      lastCheckedAt: nowMs,
      consecutiveFailures: nextFailures,
      nextAllowedCheckAt: nowMs + backoffMs,
      currentVersion: result.currentVersion,
      latestVersion: result.latestVersion,
      requiresRestart: false,
      preservesLocalSession: true,
      message: `تعذر التحقق مؤقتاً — سيتم المحاولة لاحقاً بعد ${Math.round(backoffMs / 60000)} دقيقة`,
    };
  }

  const nextInterval = resolveBackgroundUpdateIntervalMs(Boolean(options?.lowSpecMode));
  if (result.hasUpdate) {
    return {
      ...prev,
      status: 'restart_required',
      lastCheckedAt: nowMs,
      lastSuccessAt: nowMs,
      consecutiveFailures: 0,
      nextAllowedCheckAt: nowMs + nextInterval,
      currentVersion: result.currentVersion,
      latestVersion: result.latestVersion,
      requiresRestart: true,
      preservesLocalSession: true,
      message: `يتوفر تحديث جديد v${result.latestVersion} (يحفظ بياناتك المحلية وهوية الدخول تلقائياً)`,
    };
  }

  return {
    ...prev,
    status: 'up_to_date',
    lastCheckedAt: nowMs,
    lastSuccessAt: nowMs,
    consecutiveFailures: 0,
    nextAllowedCheckAt: nowMs + nextInterval,
    currentVersion: result.currentVersion,
    latestVersion: result.latestVersion,
    requiresRestart: false,
    preservesLocalSession: true,
    message: `النظام محدث (v${result.currentVersion})`,
  };
}

export function createInitialBackgroundUpdateState(
  initialOverrides?: Partial<BackgroundUpdateState>
): BackgroundUpdateState {
  const persisted = loadPersistedBackgroundUpdateMeta();
  return {
    status: 'idle',
    lastCheckedAt: persisted.lastCheckedAt || 0,
    lastSuccessAt: persisted.lastSuccessAt || 0,
    consecutiveFailures: persisted.consecutiveFailures || 0,
    nextAllowedCheckAt: persisted.nextAllowedCheckAt || 0,
    latestVersion: persisted.latestVersion,
    currentVersion: persisted.currentVersion,
    requiresRestart: false,
    preservesLocalSession: true,
    ...initialOverrides,
  };
}
