import test from 'node:test';
import assert from 'node:assert/strict';
import {
  upsertFifoQueueItem,
  setMemoryPendingCount,
  computeOutboxCounts,
  getOutboxStatusSnapshot,
  runOrderedOutboxFlush,
  resetOutboxCoordinatorStateForTests,
  readStorageArrayWithFallbackResult,
} from './outboxQueue';

const globals = globalThis as unknown as Record<string, unknown>;

function restoreGlobal(name: string, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete globals[name];
}

test('upsertFifoQueueItem adds items in strict FIFO order and deduplicates by id/clientTempId', () => {
  const q: Array<{ id?: string; clientTempId?: string; val: string }> = [];
  const q1 = upsertFifoQueueItem(q, { id: '1', val: 'first' });
  const q2 = upsertFifoQueueItem(q1, { clientTempId: 'tmp-2', val: 'second' });
  
  assert.equal(q2.length, 2);
  assert.equal(q2[0].val, 'first');
  assert.equal(q2[1].val, 'second');

  // Duplicate id should not add
  const q3 = upsertFifoQueueItem(q2, { id: '1', val: 'duplicate' });
  assert.equal(q3.length, 2);

  // Duplicate clientTempId should not add
  const q4 = upsertFifoQueueItem(q3, { clientTempId: 'tmp-2', val: 'duplicate-tmp' });
  assert.equal(q4.length, 2);
});

test('upsertFifoQueueItem respects maxItems limit by trimming oldest', () => {
  let q: Array<{ id: string }> = [];
  for (let i = 1; i <= 5; i++) {
    q = upsertFifoQueueItem(q, { id: `item-${i}` }, 3);
  }
  assert.equal(q.length, 3);
  assert.equal(q[0].id, 'item-3');
  assert.equal(q[1].id, 'item-4');
  assert.equal(q[2].id, 'item-5');
});

test('computeOutboxCounts and getOutboxStatusSnapshot incorporate memory overrides', () => {
  resetOutboxCoordinatorStateForTests();
  setMemoryPendingCount('balaghat_telemetry_queue_v2', 4);
  setMemoryPendingCount('balaghat_posts_offline_outbox_v1', 2);

  const counts = computeOutboxCounts();
  assert.equal(counts.telemetry, 4);
  assert.equal(counts.posts, 2);
  // Background telemetry is excluded from user-facing totalPending.
  assert.equal(counts.totalPending, 2);

  const snapshot = getOutboxStatusSnapshot({ isOnline: true });
  assert.equal(snapshot.status, 'pending');
  assert.equal(snapshot.pendingCount, 2);
  assert.equal(snapshot.isOnline, true);

  const offlineSnap = getOutboxStatusSnapshot({ isOnline: false });
  assert.equal(offlineSnap.status, 'offline');

  setMemoryPendingCount('balaghat_telemetry_queue_v2', 0);
  setMemoryPendingCount('balaghat_posts_offline_outbox_v1', 0);
  resetOutboxCoordinatorStateForTests();
});

test('runOrderedOutboxFlush executes steps in strict sequential order and respects online state', async () => {
  resetOutboxCoordinatorStateForTests();
  const executed: string[] = [];

  const steps = [
    {
      name: 'telemetry' as const,
      run: async () => {
        executed.push('telemetry');
        return true;
      },
    },
    {
      name: 'posts' as const,
      run: async () => {
        executed.push('posts');
        return true;
      },
    },
  ];

  const result = await runOrderedOutboxFlush(steps, { isOnline: () => true });
  assert.deepEqual(executed, ['telemetry', 'posts']);
  assert.equal(result.failedSteps.length, 0);
  assert.equal(result.skippedOffline, false);

  // When offline, steps should be skipped
  executed.length = 0;
  const offlineResult = await runOrderedOutboxFlush(steps, { isOnline: () => false });
  assert.deepEqual(executed, []);
  assert.equal(offlineResult.skippedOffline, true);
  assert.equal(offlineResult.finalStatus, 'offline');

  // Step failure or return(false) MUST reset isCoordinatorSyncing=false and finish in 'error' (never stuck 'syncing')
  const errorResult = await runOrderedOutboxFlush(
    [
      {
        name: 'telemetry',
        run: async () => true,
      },
      {
        name: 'posts',
        run: async () => {
          throw new Error('network_reset_502');
        },
      },
    ],
    { isOnline: () => true }
  );
  assert.deepEqual(errorResult.failedSteps, ['posts']);
  assert.equal(errorResult.finalStatus, 'error');

  const postErrorSnap = getOutboxStatusSnapshot({ isOnline: true });
  assert.equal(postErrorSnap.isSyncing, false);
  assert.equal(postErrorSnap.status, 'error');
  assert.equal(postErrorSnap.lastError, 'network_reset_502');

  resetOutboxCoordinatorStateForTests();
});

test('reports an unavailable read instead of treating missing storage as an empty queue', async () => {
  const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const indexedDBDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

  try {
    delete globals.localStorage;
    delete globals.indexedDB;

    const result = await readStorageArrayWithFallbackResult<{ id: string }>(
      'test-outbox',
      'test-outbox-idb'
    );

    assert.deepEqual(result, { ok: false, value: [] });
  } finally {
    restoreGlobal('localStorage', localStorageDescriptor);
    restoreGlobal('indexedDB', indexedDBDescriptor);
  }
});

test('uses a valid localStorage queue when IndexedDB is not supported', async () => {
  const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const indexedDBDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const queue = [{ id: 'pending-event' }];

  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => JSON.stringify(queue) },
    });
    delete globals.indexedDB;

    const result = await readStorageArrayWithFallbackResult<{ id: string }>(
      'test-outbox',
      'test-outbox-idb'
    );

    assert.deepEqual(result, { ok: true, value: queue });
  } finally {
    restoreGlobal('localStorage', localStorageDescriptor);
    restoreGlobal('indexedDB', indexedDBDescriptor);
  }
});

test('does not resurrect acknowledged events from a stale IndexedDB mirror', async () => {
  const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const indexedDBDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => '[]' },
    });
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {} });

    const result = await readStorageArrayWithFallbackResult<{ id: string }>(
      'test-outbox',
      'test-outbox-idb'
    );

    assert.deepEqual(result, { ok: true, value: [] });
  } finally {
    restoreGlobal('localStorage', localStorageDescriptor);
    restoreGlobal('indexedDB', indexedDBDescriptor);
  }
});
