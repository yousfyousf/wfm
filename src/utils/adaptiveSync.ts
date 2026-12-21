/**
 * Gentle sync scheduling for weak networks (v2.0.36).
 *
 * Background pollers used fixed short intervals, so on a weak connection the
 * app fired constant doomed requests and flashed «تعذرت المزامنة». Now:
 * - consecutive failures back off exponentially (base × 2^n, capped),
 * - a success resets the backoff immediately,
 * - the user-facing state is calm («غير متصل / سيُزامن لاحقاً») instead of an
 *   error, because queued actions are kept in the outbox and flush on
 *   reconnect — nothing is lost, it is only delayed.
 */

export function backoffDelayMs(
  consecutiveFailures: number,
  baseMs: number,
  capMs = 120_000
): number {
  const failures = Math.max(0, Math.floor(consecutiveFailures));
  const base = Math.max(1_000, baseMs);
  return Math.min(capMs, base * 2 ** failures);
}

export interface AdaptivePoller {
  /** Delay to wait before the next poll, given the last outcome. */
  nextDelayMs(lastOk: boolean): number;
  failures(): number;
  reset(): void;
}

export function createAdaptivePoller(baseMs: number, capMs = 120_000): AdaptivePoller {
  let failures = 0;
  return {
    nextDelayMs(lastOk: boolean) {
      failures = lastOk ? 0 : failures + 1;
      return backoffDelayMs(failures, baseMs, capMs);
    },
    failures: () => failures,
    reset: () => {
      failures = 0;
    },
  };
}

/**
 * Active community screens should feel responsive without polling at the
 * normal-network rate on a weak connection. Failed requests still back off.
 */
export function socialPollIntervalMs(recommendedMs: number): number {
  return Number.isFinite(recommendedMs) && recommendedMs >= 20_000 ? 10_000 : 5_000;
}

export type CalmSyncState = 'synced' | 'syncing' | 'queued' | 'offline' | 'will-sync-later';

/**
 * Map raw sync facts to the calm label the UI should show. A background
 * failure with everything safely queued is "will sync later", never an
 * alarming error.
 */
export function calmSyncState(params: {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  hasError: boolean;
}): CalmSyncState {
  if (!params.isOnline) return 'offline';
  if (params.isSyncing) return 'syncing';
  if (params.pendingCount > 0) return 'queued';
  if (params.hasError) return 'will-sync-later';
  return 'synced';
}

export function calmSyncLabel(state: CalmSyncState, isEn: boolean, pendingCount = 0): string {
  switch (state) {
    case 'offline':
      return isEn ? 'Offline — will sync later' : 'غير متصل — سيُزامن لاحقاً';
    case 'syncing':
      return isEn ? 'Syncing…' : 'جاري المزامنة…';
    case 'queued':
      return isEn
        ? `${pendingCount} queued — will sync`
        : `${pendingCount} بانتظار المزامنة`;
    case 'will-sync-later':
      return isEn ? 'Weak connection — will sync later' : 'الاتصال ضعيف — سيُزامن لاحقاً';
    default:
      return isEn ? 'Synced' : 'متزامن';
  }
}

/**
 * A queued action may only be dropped on a definitive content rejection
 * (validation / profanity: 400/422) or a ban. Everything else — weak
 * network, 5xx, 429, and especially 401/403 when a redeploy wiped server
 * approvals and the user must be re-approved — keeps the action queued so
 * it flushes later instead of being silently lost (v2.0.36 principle:
 * anything the user did is saved immediately and survives updates).
 */
export function isDefinitiveRejection(
  statusCode: number | undefined,
  data?: Record<string, unknown> | null
): boolean {
  if (data?.banned === true) return true;
  return statusCode === 400 || statusCode === 422;
}

export function shouldKeepQueued(params: {
  ok: boolean;
  retriable?: boolean;
  statusCode?: number;
  data?: Record<string, unknown> | null;
}): boolean {
  if (params.ok) return false;
  if (params.retriable) return true;
  return !isDefinitiveRejection(params.statusCode, params.data);
}
