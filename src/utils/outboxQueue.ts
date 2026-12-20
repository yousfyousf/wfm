import { loadIdbValue, loadIdbValueResult, saveIdbValue, shouldDropLocalStorageCopy } from './appStorage';

export const STORAGE_SYNC_QUEUE_KEY = 'balaghat_onedrive_realtime_queue_v1';
export const STORAGE_TELEMETRY_QUEUE_KEY = 'balaghat_telemetry_queue_v2';
export const STORAGE_POSTS_OUTBOX_KEY = 'balaghat_posts_offline_outbox_v1';
export const STORAGE_CHAT_OUTBOX_KEY = 'balaghat_chat_offline_outbox_v1';
export const STORAGE_COMMENTS_OUTBOX_KEY = 'balaghat_comments_offline_outbox_v1';
export const STORAGE_NOTES_KEY = 'balaghat_samsung_notes_v1';
export const STORAGE_NOTES_PENDING_KEY = 'balaghat_samsung_notes_pending_sync_v1';
export const STORAGE_WORKSPACE_DIRTY_KEY = 'balaghat_workspace_snapshot_dirty_v1';

export const IDB_TELEMETRY_QUEUE_KEY = 'balaghat_idb_offline_telemetry_queue_v1';
export const IDB_POSTS_OUTBOX_KEY = 'balaghat_idb_posts_offline_outbox_v1';
export const IDB_CHAT_OUTBOX_KEY = 'balaghat_idb_chat_offline_outbox_v1';
export const IDB_COMMENTS_OUTBOX_KEY = 'balaghat_idb_comments_offline_outbox_v1';
export const IDB_NOTES_KEY = 'balaghat_idb_samsung_notes_v1';
export const IDB_NOTES_PENDING_KEY = 'balaghat_idb_samsung_notes_pending_v1';
export const IDB_CUSTOM_TEMPLATES_KEY = 'balaghat_idb_applied_template_tabs_v1';
export const IDB_TEMPLATE_SCHEMAS_KEY = 'balaghat_idb_template_schemas_v1';

export function getTemplateReportsStorageKey(tabId: string): string {
  return `balaghat_tpl_workspace_${tabId}_reports`;
}

export function getTemplateReportsIdbKey(tabId: string): string {
  return `balaghat_idb_tpl_workspace_${tabId}_reports`;
}

export const OUTBOX_STATUS_EVENT = 'balaghat:outbox-status-changed';

export type OutboxSyncState = 'synced' | 'syncing' | 'pending' | 'offline' | 'error';

export interface OutboxCounts {
  syncQueue: number;
  telemetry: number;
  posts: number;
  chat: number;
  comments: number;
  notesPending: number;
  snapshotDirty: number;
  totalPending: number;
}

export interface OutboxStatusSnapshot {
  status: OutboxSyncState;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  counts: OutboxCounts;
}

let isCoordinatorSyncing = false;
let lastSyncedTimestamp: string | null = null;
let lastSyncErrorMessage: string | null = null;
let idbMirrorChain: Promise<unknown> = Promise.resolve();

export function setLastSyncError(message: string | null, notify = false): void {
  const normalized = typeof message === 'string' && message.trim() ? message.trim() : null;
  lastSyncErrorMessage = normalized;
  if (notify) {
    notifyOutboxChanged();
  }
}

export function getLastSyncError(): string | null {
  return lastSyncErrorMessage;
}

// In-memory counts mirror so even if localStorage hits quota, IDB-backed items stay counted
const memoryPendingOverrides = new Map<string, number>();

export function setMemoryPendingCount(channelKey: string, count: number): void {
  if (count > 0) {
    memoryPendingOverrides.set(channelKey, count);
  } else {
    memoryPendingOverrides.delete(channelKey);
  }
}

function readLocalStorageArrayLength(lsKey: string): number {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return memoryPendingOverrides.get(lsKey) || 0;
  }
  try {
    const raw = localStorage.getItem(lsKey);
    const parsed = raw ? JSON.parse(raw) : null;
    const lsCount = Array.isArray(parsed) ? parsed.length : 0;
    return Math.max(lsCount, memoryPendingOverrides.get(lsKey) || 0);
  } catch {
    return memoryPendingOverrides.get(lsKey) || 0;
  }
}

function readLocalStorageBooleanFlag(lsKey: string): number {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return memoryPendingOverrides.get(lsKey) ? 1 : 0;
  }
  try {
    const raw = localStorage.getItem(lsKey) === 'true' ? 1 : 0;
    return Math.max(raw, memoryPendingOverrides.get(lsKey) || 0);
  } catch {
    return memoryPendingOverrides.get(lsKey) ? 1 : 0;
  }
}

export function computeOutboxCounts(): OutboxCounts {
  const syncQueue = readLocalStorageArrayLength(STORAGE_SYNC_QUEUE_KEY);
  const telemetry = readLocalStorageArrayLength(STORAGE_TELEMETRY_QUEUE_KEY);
  const posts = readLocalStorageArrayLength(STORAGE_POSTS_OUTBOX_KEY);
  const chat = readLocalStorageArrayLength(STORAGE_CHAT_OUTBOX_KEY);
  const comments = readLocalStorageArrayLength(STORAGE_COMMENTS_OUTBOX_KEY);
  const notesPending = readLocalStorageBooleanFlag(STORAGE_NOTES_PENDING_KEY);
  const snapshotDirty = readLocalStorageBooleanFlag(STORAGE_WORKSPACE_DIRTY_KEY);
  // Background telemetry is tracked separately so automatic diagnostic events
  // never inflate the user-facing pending sync count.
  const totalPending = syncQueue + posts + chat + comments + notesPending + snapshotDirty;
  return {
    syncQueue,
    telemetry,
    posts,
    chat,
    comments,
    notesPending,
    snapshotDirty,
    totalPending,
  };
}

export function getOutboxStatusSnapshot(options?: { isOnline?: boolean }): OutboxStatusSnapshot {
  const isOnline =
    options?.isOnline !== undefined
      ? options.isOnline
      : typeof navigator !== 'undefined'
      ? navigator.onLine !== false
      : true;
  const counts = computeOutboxCounts();
  let status: OutboxSyncState = 'synced';
  if (!isOnline) {
    status = 'offline';
  } else if (isCoordinatorSyncing) {
    status = 'syncing';
  } else if (counts.totalPending > 0) {
    status = 'pending';
  } else if (lastSyncErrorMessage) {
    status = 'error';
  }
  return {
    status,
    isOnline,
    isSyncing: isCoordinatorSyncing,
    pendingCount: counts.totalPending,
    lastSyncedAt: lastSyncedTimestamp,
    lastError: lastSyncErrorMessage,
    counts,
  };
}

const outboxListeners = new Set<(snapshot: OutboxStatusSnapshot) => void>();

let outboxNotifyScheduled = false;

export function notifyOutboxChanged(): void {
  // Storage writes can happen while a component is rendering (e.g. a
  // useState initializer persisting a starter note). Notifying subscribers
  // synchronously then setStates a different component mid-render, which
  // React warns about. Coalesce bursts and deliver on a microtask instead;
  // the snapshot is captured at delivery time so it is never stale.
  if (outboxNotifyScheduled) return;
  outboxNotifyScheduled = true;
  const deliver = () => {
    outboxNotifyScheduled = false;
    const snapshot = getOutboxStatusSnapshot();
    for (const listener of outboxListeners) {
      try {
        listener(snapshot);
      } catch {
        // isolate subscriber errors
      }
    }
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent(OUTBOX_STATUS_EVENT, { detail: snapshot }));
    }
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(deliver);
  else void Promise.resolve().then(deliver);
}

export function subscribeOutboxStatus(
  listener: (snapshot: OutboxStatusSnapshot) => void
): () => void {
  outboxListeners.add(listener);
  listener(getOutboxStatusSnapshot());
  if (typeof window !== 'undefined') {
    const onOnline = () => listener(getOutboxStatusSnapshot({ isOnline: true }));
    const onOffline = () => listener(getOutboxStatusSnapshot({ isOnline: false }));
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      outboxListeners.delete(listener);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }
  return () => {
    outboxListeners.delete(listener);
  };
}

/**
 * Inserts an item into a queue strictly in chronological FIFO insertion order.
 * If an item with the same `id` or `clientTempId` already exists, its entry stays in place cleanly.
 */
export function upsertFifoQueueItem<
  T extends { id?: string; clientTempId?: string; createdAt?: string; queuedAt?: string }
>(queue: T[], item: T, maxItems = 100): T[] {
  const itemKey = (item.clientTempId || item.id || '').trim();
  if (itemKey) {
    const existingIdx = queue.findIndex(
      (q) => (q.clientTempId || q.id || '').trim() === itemKey
    );
    if (existingIdx !== -1) {
      return queue;
    }
  }
  const next = [...queue, item];
  if (next.length <= maxItems) return next;
  return next.slice(next.length - maxItems);
}

export function writeStorageJsonResilient(
  lsKey: string,
  idbKey: string,
  value: unknown,
  options?: { trackArrayCount?: boolean; trackBooleanFlag?: boolean }
): Promise<boolean> {
  if (options?.trackArrayCount && Array.isArray(value)) {
    setMemoryPendingCount(lsKey, value.length);
  } else if (options?.trackBooleanFlag) {
    setMemoryPendingCount(lsKey, value === true || value === 'true' ? 1 : 0);
  }

  let localStorageSaved = false;
  if (typeof localStorage !== 'undefined') {
    try {
      if (value === null || value === undefined || value === false) {
        if (options?.trackBooleanFlag) {
          localStorage.removeItem(lsKey);
        } else {
          localStorage.setItem(lsKey, JSON.stringify(value));
        }
        localStorageSaved = true;
      } else if (options?.trackBooleanFlag && value === true) {
        localStorage.setItem(lsKey, 'true');
        localStorageSaved = true;
      } else {
        localStorage.setItem(lsKey, JSON.stringify(value));
        localStorageSaved = true;
      }
    } catch {
      // localStorage quota exceeded — IDB holds full copy including attachments
    }
  }

  const serialized = (() => {
    try { return JSON.stringify(value) || ''; } catch { return ''; }
  })();
  const isTransientQueue = Boolean(options?.trackArrayCount || options?.trackBooleanFlag);
  const idbWrite = idbMirrorChain
    .catch(() => false)
    .then(() =>
      saveIdbValue(
        idbKey,
        value,
        isTransientQueue ? { allowEmptyOverwrite: true, allowSharpDrop: true } : undefined
      )
    )
    .then((saved) => {
      if (saved && !localStorageSaved && typeof localStorage !== 'undefined') {
        try {
          // If quota blocked the new local copy, remove the stale one so the
          // next read can fall back to the freshly written IndexedDB value.
          localStorage.removeItem(lsKey);
        } catch {
          return false;
        }
      }
      // Big payload (notes/outboxes/template reports with images): once
      // IndexedDB holds it, drop the localStorage copy to free the quota.
      // Counts stay correct via the in-memory pending overrides.
      if (saved && shouldDropLocalStorageCopy(serialized) && typeof localStorage !== 'undefined') {
        try { localStorage.removeItem(lsKey); } catch { /* ignore */ }
      }
      return saved;
    });

  notifyOutboxChanged();
  idbMirrorChain = idbWrite;
  return idbWrite.then((idbSaved) => localStorageSaved || idbSaved);
}

export interface ReadStorageArrayResult<T> {
  ok: boolean;
  value: T[];
}

/** Read both mirrors without mistaking an IndexedDB failure for an empty queue. */
export async function readStorageArrayWithFallbackResult<T>(
  lsKey: string,
  idbKey: string
): Promise<ReadStorageArrayResult<T>> {
  let lsItems: T[] = [];
  let localOk = false;
  let localKeyPresent = false;
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(lsKey);
      if (raw === null) {
        localOk = true;
      } else {
        localKeyPresent = true;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return { ok: false, value: [] };
        lsItems = parsed as T[];
        localOk = true;
      }
    } catch {
      localOk = false;
    }
  }

  // A present local queue is authoritative: unioning it with a stale IDB
  // mirror can resurrect events that were already acknowledged and removed.
  if (localOk && localKeyPresent) return { ok: true, value: lsItems };

  let idbItems: T[] = [];
  const indexedDbAvailable = typeof indexedDB !== 'undefined';
  let idbOk = false;
  if (indexedDbAvailable) {
    const result = await loadIdbValueResult<T[]>(idbKey);
    idbOk = result.ok;
    if (Array.isArray(result.value)) idbItems = result.value;
  }

  if (!localOk && !idbOk) return { ok: false, value: [] };
  if (!localOk) return { ok: idbOk, value: idbItems };
  if (!idbOk) return { ok: !indexedDbAvailable, value: lsItems };
  return { ok: true, value: idbItems };
}

export async function readStorageArrayWithFallback<T>(
  lsKey: string,
  idbKey: string
): Promise<T[]> {
  let lsItems: T[] = [];
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(lsKey);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as T[];
      }
    } catch {
      lsItems = [];
    }
  }

  const idbItems = await loadIdbValue<T[]>(idbKey);
  return Array.isArray(idbItems) ? idbItems : lsItems;
}

export function writeTemplateReportsResilient<T>(tabId: string, reports: T[]): void {
  const lsKey = getTemplateReportsStorageKey(tabId);
  const idbKey = getTemplateReportsIdbKey(tabId);
  writeStorageJsonResilient(lsKey, idbKey, reports);
}

export async function readTemplateReportsResilient<T>(tabId: string): Promise<T[]> {
  return readStorageArrayWithFallback<T>(
    getTemplateReportsStorageKey(tabId),
    getTemplateReportsIdbKey(tabId)
  );
}

export interface OrderedFlushStep {
  name:
    | 'telemetry'
    | 'realtimeSync'
    | 'workspaceSnapshot'
    | 'posts'
    | 'chat'
    | 'comments'
    | 'notes';
  run: () => Promise<boolean | number | void>;
}

export interface OrderedFlushResult {
  executedSteps: string[];
  failedSteps: string[];
  skippedOffline: boolean;
  finalStatus: OutboxSyncState;
}

let activeOrderedFlushPromise: Promise<OrderedFlushResult> | null = null;
let queuedOrderedFlushAfterCurrent: OrderedFlushStep[] | null = null;

async function runStepWithTimeout(
  step: OrderedFlushStep,
  timeoutMs: number
): Promise<boolean | number | void> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return step.run();
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      step.run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`انتهت مهلة المزامنة للخطوة (${step.name})`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

/**
 * Coordinates all offline outbox flushes strictly in sequential FIFO order
 * under an async mutex guard so reconnecting never creates racing writes.
 */
export async function runOrderedOutboxFlush(
  steps: OrderedFlushStep[],
  options?: { isOnline?: () => boolean; stepTimeoutMs?: number }
): Promise<OrderedFlushResult> {
  if (activeOrderedFlushPromise) {
    queuedOrderedFlushAfterCurrent = steps;
    return activeOrderedFlushPromise;
  }

  const stepTimeoutMs = options?.stepTimeoutMs ?? 25_000;

  const executeBatch = async (batch: OrderedFlushStep[]): Promise<OrderedFlushResult> => {
    const onlineCheck =
      options?.isOnline ||
      (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));

    if (!onlineCheck()) {
      isCoordinatorSyncing = false;
      notifyOutboxChanged();
      return {
        executedSteps: [],
        failedSteps: [],
        skippedOffline: true,
        finalStatus: 'offline',
      };
    }

    isCoordinatorSyncing = true;
    lastSyncErrorMessage = null;
    notifyOutboxChanged();

    const executedSteps: string[] = [];
    const failedSteps: string[] = [];

    try {
      for (const step of batch) {
        if (!onlineCheck()) {
          failedSteps.push(step.name);
          break;
        }
        executedSteps.push(step.name);
        try {
          const res = await runStepWithTimeout(step, stepTimeoutMs);
          if (res === false) {
            failedSteps.push(step.name);
            if (!lastSyncErrorMessage) {
              lastSyncErrorMessage = `تعذرت مزامنة (${step.name})`;
            }
          }
        } catch (err) {
          failedSteps.push(step.name);
          lastSyncErrorMessage = err instanceof Error ? err.message : 'sync_step_failed';
        }
      }
    } finally {
      isCoordinatorSyncing = false;
    }

    const isNowOnline = onlineCheck();
    if (isNowOnline && failedSteps.length === 0) {
      lastSyncedTimestamp = new Date().toISOString();
      lastSyncErrorMessage = null;
    }
    const snap = getOutboxStatusSnapshot({ isOnline: isNowOnline });
    notifyOutboxChanged();

    return {
      executedSteps,
      failedSteps,
      skippedOffline: !isNowOnline,
      finalStatus: snap.status,
    };
  };

  const runner = (async (): Promise<OrderedFlushResult> => {
    let result = await executeBatch(steps);
    let followUpPasses = 0;
    while (
      queuedOrderedFlushAfterCurrent &&
      followUpPasses < 1 &&
      !result.skippedOffline &&
      result.failedSteps.length === 0
    ) {
      followUpPasses += 1;
      const nextSteps = queuedOrderedFlushAfterCurrent;
      queuedOrderedFlushAfterCurrent = null;
      result = await executeBatch(nextSteps);
    }
    queuedOrderedFlushAfterCurrent = null;
    return result;
  })().finally(() => {
    isCoordinatorSyncing = false;
    if (activeOrderedFlushPromise === runner) {
      activeOrderedFlushPromise = null;
    }
    notifyOutboxChanged();
  });

  activeOrderedFlushPromise = runner;
  return runner;
}

export function releaseSyncingIndicatorSafe(): void {
  isCoordinatorSyncing = false;
  notifyOutboxChanged();
}

export function resetOutboxCoordinatorStateForTests(): void {
  isCoordinatorSyncing = false;
  lastSyncedTimestamp = null;
  lastSyncErrorMessage = null;
  activeOrderedFlushPromise = null;
  queuedOrderedFlushAfterCurrent = null;
  memoryPendingOverrides.clear();
}
