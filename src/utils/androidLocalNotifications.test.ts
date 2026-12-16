import test from 'node:test';
import assert from 'node:assert/strict';
import {
  coalesceNotifications,
  ensureAndroidNotificationPermission,
  getLocalNotificationsPlugin,
  hashNotificationId,
  notifyAndroidLocal,
  shouldNotifyAndroid,
} from './androidLocalNotifications';

function fakeWindow(display: string, scheduled: unknown[] = []) {
  return {
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        LocalNotifications: {
          checkPermissions: async () => ({ display }),
          requestPermissions: async () => ({ display: 'granted' }),
          createChannel: async () => undefined,
          schedule: async (opts: unknown) => {
            scheduled.push(opts);
            return {};
          },
        },
      },
    },
  };
}

test('plugin is only resolved on native Android', () => {
  assert.ok(getLocalNotificationsPlugin(fakeWindow('granted') as never));
  assert.equal(getLocalNotificationsPlugin({} as never), null);
  assert.equal(
    getLocalNotificationsPlugin({
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'ios',
        Plugins: { LocalNotifications: {} },
      },
    } as never),
    null
  );
  assert.equal(
    getLocalNotificationsPlugin({
      Capacitor: { isNativePlatform: () => false, Plugins: {} },
    } as never),
    null
  );
});

test('hashNotificationId is stable, positive and key-sensitive', () => {
  assert.equal(hashNotificationId('post_1'), hashNotificationId('post_1'));
  assert.notEqual(hashNotificationId('post_1'), hashNotificationId('post_2'));
  assert.ok(hashNotificationId('x') > 0);
  assert.ok(hashNotificationId('x') < 2_000_000_000);
});

test('coalesceNotifications folds bursts into one summary', () => {
  assert.equal(coalesceNotifications([]), null);
  const single = coalesceNotifications([
    { id: 'a', title: 'منشور جديد', body: 'نص' },
  ]);
  assert.deepEqual(single, { title: 'منشور جديد', body: 'نص', key: 'a' });

  const burst = coalesceNotifications(
    [
      { id: 'b', title: 'رسالة من أحمد', body: '' },
      { id: 'a', title: 'منشور جديد', body: '' },
      { id: 'c', title: 'رسالة من سارة', body: '' },
      { id: 'd', title: 'منشور آخر', body: '' },
    ],
    'ar'
  );
  assert.ok(burst);
  assert.equal(burst.title, '4 تحديثات جديدة');
  assert.ok(burst.body.includes('و1 أخرى'));
  // Key is order-independent so the same backlog never re-notifies.
  assert.equal(burst.key, 'a|b|c|d');
});

test('shouldNotifyAndroid dedupes and throttles', () => {
  const seen = new Set(['k1']);
  assert.deepEqual(
    shouldNotifyAndroid({ key: 'k1', seenKeys: seen, lastNotifiedAtMs: 0, nowMs: 100_000 }),
    { allowed: false, reason: 'duplicate' }
  );
  assert.deepEqual(
    shouldNotifyAndroid({ key: 'k2', seenKeys: seen, lastNotifiedAtMs: 90_000, nowMs: 100_000 }),
    { allowed: false, reason: 'throttled' }
  );
  assert.deepEqual(
    shouldNotifyAndroid({ key: 'k2', seenKeys: seen, lastNotifiedAtMs: 0, nowMs: 100_000 }),
    { allowed: true, reason: 'ok' }
  );
});

test('notifyAndroidLocal schedules once, then dedupes; no permission = quiet no-op', async () => {
  const scheduled: unknown[] = [];
  const win = fakeWindow('granted', scheduled);
  const first = await notifyAndroidLocal({
    title: 'بلاغ/منشور جديد',
    body: 'تفاصيل',
    key: 'test_post_unique_1',
    winOverride: win as never,
    nowMs: 1_000_000,
  });
  assert.deepEqual(first, { sent: true, reason: 'sent' });
  assert.equal(scheduled.length, 1);

  const again = await notifyAndroidLocal({
    title: 'بلاغ/منشور جديد',
    body: 'تفاصيل',
    key: 'test_post_unique_1',
    winOverride: win as never,
    nowMs: 2_000_000,
  });
  assert.deepEqual(again, { sent: false, reason: 'duplicate' });
  assert.equal(scheduled.length, 1);

  const denied = await notifyAndroidLocal({
    title: 'x',
    body: 'y',
    key: 'test_post_unique_2',
    winOverride: fakeWindow('denied') as never,
    nowMs: 3_000_000,
  });
  assert.deepEqual(denied, { sent: false, reason: 'no-permission' });

  const unsupported = await notifyAndroidLocal({
    title: 'x',
    body: 'y',
    key: 'test_post_unique_3',
    winOverride: {} as never,
  });
  assert.deepEqual(unsupported, { sent: false, reason: 'unsupported' });
});

test('ensureAndroidNotificationPermission reports state without forcing', async () => {
  assert.equal(
    await ensureAndroidNotificationPermission({
      winOverride: fakeWindow('granted') as never,
    }),
    'granted'
  );
  assert.equal(
    await ensureAndroidNotificationPermission({
      winOverride: fakeWindow('denied') as never,
      request: true,
      force: true,
    }),
    'denied'
  );
  assert.equal(
    await ensureAndroidNotificationPermission({ winOverride: {} as never }),
    'unsupported'
  );
});
