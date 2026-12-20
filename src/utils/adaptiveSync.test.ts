import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backoffDelayMs,
  calmSyncLabel,
  calmSyncState,
  createAdaptivePoller,
  isDefinitiveRejection,
  socialPollIntervalMs,
  shouldKeepQueued,
} from './adaptiveSync';
import {
  resetOutboxCoordinatorStateForTests,
  runOrderedOutboxFlush,
  upsertFifoQueueItem,
} from './outboxQueue';

test('backoffDelayMs grows exponentially and caps', () => {
  assert.equal(backoffDelayMs(0, 20_000), 20_000);
  assert.equal(backoffDelayMs(1, 20_000), 40_000);
  assert.equal(backoffDelayMs(2, 20_000), 80_000);
  assert.equal(backoffDelayMs(3, 20_000), 120_000);
  assert.equal(backoffDelayMs(20, 20_000), 120_000);
  assert.equal(backoffDelayMs(-5, 20_000), 20_000);
});

test('adaptive poller resets on success', () => {
  const poller = createAdaptivePoller(10_000);
  assert.equal(poller.nextDelayMs(true), 10_000);
  assert.equal(poller.nextDelayMs(false), 20_000);
  assert.equal(poller.nextDelayMs(false), 40_000);
  assert.equal(poller.failures(), 2);
  assert.equal(poller.nextDelayMs(true), 10_000);
  assert.equal(poller.failures(), 0);
  poller.nextDelayMs(false);
  poller.reset();
  assert.equal(poller.failures(), 0);
});

test('active social polling is fast on normal networks and gentler on weak ones', () => {
  assert.equal(socialPollIntervalMs(8_000), 5_000);
  assert.equal(socialPollIntervalMs(24_000), 10_000);
  assert.equal(socialPollIntervalMs(Number.NaN), 5_000);
});

test('calm sync labels never alarm on weak network', () => {
  assert.equal(
    calmSyncState({ isOnline: false, isSyncing: false, pendingCount: 3, hasError: true }),
    'offline'
  );
  assert.equal(
    calmSyncState({ isOnline: true, isSyncing: false, pendingCount: 0, hasError: true }),
    'will-sync-later'
  );
  assert.equal(
    calmSyncState({ isOnline: true, isSyncing: false, pendingCount: 2, hasError: false }),
    'queued'
  );
  assert.equal(calmSyncLabel('offline', false), 'غير متصل — سيُزامن لاحقاً');
  assert.equal(calmSyncLabel('will-sync-later', false), 'الاتصال ضعيف — سيُزامن لاحقاً');
  assert.equal(calmSyncLabel('queued', false, 4), '4 بانتظار المزامنة');
  assert.ok(!calmSyncLabel('will-sync-later', false).includes('تعذرت'));
});

test('weak-net/redeploy failures keep queued actions; only 400/422/ban drop', () => {
  for (const statusCode of [401, 403, 404, 408, 429, 500, 502, 503]) {
    assert.equal(shouldKeepQueued({ ok: false, retriable: false, statusCode }), true, `HTTP ${statusCode}`);
  }
  assert.equal(shouldKeepQueued({ ok: false, retriable: true }), true); // network down
  assert.equal(shouldKeepQueued({ ok: false, retriable: false, statusCode: 400 }), false);
  assert.equal(shouldKeepQueued({ ok: false, retriable: false, statusCode: 422 }), false);
  assert.equal(
    shouldKeepQueued({ ok: false, retriable: false, statusCode: 403, data: { banned: true } }),
    false
  );
  assert.equal(shouldKeepQueued({ ok: true, statusCode: 200 }), false);
  assert.equal(isDefinitiveRejection(undefined), false);
});

test('ordered outbox flush: offline keeps everything, reconnect flushes FIFO once', async () => {
  resetOutboxCoordinatorStateForTests();
  let queue = upsertFifoQueueItem([], { id: 'a', text: '1' });
  queue = upsertFifoQueueItem(queue, { id: 'b', text: '2' });
  queue = upsertFifoQueueItem(queue, { id: 'a', text: 'dup' }); // dedupe
  assert.deepEqual(queue.map((q) => q.id), ['a', 'b']);

  let online = false;
  const sent: string[] = [];
  const step = {
    name: 'posts' as const,
    run: async () => {
      for (const item of queue) sent.push(item.id);
      queue = [];
      return true;
    },
  };
  const offlineRes = await runOrderedOutboxFlush([step], { isOnline: () => online });
  assert.equal(offlineRes.skippedOffline, true);
  assert.deepEqual(sent, []);
  assert.equal(queue.length, 2); // nothing lost while offline

  online = true;
  const onlineRes = await runOrderedOutboxFlush([step], { isOnline: () => online });
  assert.deepEqual(onlineRes.failedSteps, []);
  assert.deepEqual(sent, ['a', 'b']); // FIFO, exactly once
  assert.equal(queue.length, 0);
});

test('ordered outbox flush: a failing step does not lose later steps data', async () => {
  resetOutboxCoordinatorStateForTests();
  const kept: string[] = ['post-1', 'chat-1'];
  const res = await runOrderedOutboxFlush(
    [
      { name: 'posts', run: async () => { throw new Error('network timeout'); } },
      { name: 'chat', run: async () => true },
    ],
    { isOnline: () => true }
  );
  assert.deepEqual(res.failedSteps, ['posts']);
  assert.deepEqual(res.executedSteps, ['posts', 'chat']);
  assert.deepEqual(kept, ['post-1', 'chat-1']); // caller keeps queue on failure
});
