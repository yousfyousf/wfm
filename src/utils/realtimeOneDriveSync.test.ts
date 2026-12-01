import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWebhookSyncBody,
  createRealtimeSyncEvent,
  dequeueSyncEvent,
  dispatchRealtimeSyncEvent,
  enqueueSyncEvent,
  markSyncEventFailed,
  shouldDropFailedSyncEvent,
  testDriveSyncConnection,
} from './realtimeOneDriveSync';


test('creates opaque client sync event without exposing OneDrive folder paths or webhooks', () => {
  const ev = createRealtimeSyncEvent({
    actionType: 'report_create',
    username: 'م. يوسف أحمد',
    userPhone: '0501234567',
    workOrder: '15027062015550',
    summary: 'إضافة بلاغ جديد',
    now: new Date('2026-11-30T10:15:30.000Z'),
  });

  assert.equal(ev.actionType, 'report_create');
  assert.equal(ev.username, 'م. يوسف أحمد');
  assert.equal(ev.workOrder, '15027062015550');
  assert.equal((ev as unknown as Record<string, unknown>).targetFolder, undefined);
  assert.equal((ev as unknown as Record<string, unknown>).targetPath, undefined);
  assert.equal((ev as unknown as Record<string, unknown>).appName, undefined);
});

test('manages background offline queue enqueue, failure retry counter, and dequeue cleanly', () => {
  const ev1 = createRealtimeSyncEvent({
    actionType: 'user_login',
    username: 'طارق الحربي',
    userPhone: '0509876543',
    summary: 'تسجيل دخول المستخدم طارق الحربي',
    now: new Date('2026-11-30T08:00:00Z'),
  });
  const ev2 = createRealtimeSyncEvent({
    actionType: 'report_create',
    username: 'طارق الحربي',
    workOrder: '15027062015550',
    summary: 'إضافة بلاغ جديد',
    now: new Date('2026-11-30T08:05:00Z'),
  });

  let queue = enqueueSyncEvent([], ev1);
  queue = enqueueSyncEvent(queue, ev2);
  assert.equal(queue.length, 2);

  queue = markSyncEventFailed(queue, ev1.id, 'retry');
  assert.equal(queue[0].retryCount, 1);

  queue = dequeueSyncEvent(queue, ev1.id);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].id, ev2.id);
});

test('dispatches silent background POST to /api/sync-webhook with { appName, username, action, timestamp, payload }', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody = '';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedBody = typeof init?.body === 'string' ? init.body : '';
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const ev = createRealtimeSyncEvent({
      actionType: 'assignment_change',
      username: 'سارة',
      userPhone: '0501234567',
      workOrder: '15027062015550',
      summary: 'تغيير الإسناد',
      now: new Date('2026-11-30T12:00:00.000Z'),
    });
    const res = await dispatchRealtimeSyncEvent(ev);
    assert.equal(res.ok, true);
    assert.equal(capturedUrl, '/api/sync-webhook');
    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    assert.equal(parsed.appName, 'نظام متابعة البلاغات');
    assert.equal(parsed.username, 'سارة');

    assert.equal(parsed.phone, '0501234567');
    assert.equal(parsed.action, 'assignment_change');
    assert.equal(parsed.timestamp, '2026-11-30T12:00:00.000Z');
    assert.ok(parsed.payload && typeof parsed.payload === 'object');
    assert.equal((parsed.payload as Record<string, unknown>).direction, 'upload_only');
    assert.equal((parsed.payload as Record<string, unknown>).workOrder, '15027062015550');
    assert.equal((parsed.payload as Record<string, unknown>).userPhone, '0501234567');
    assert.ok(!capturedBody.includes('webhookUrl'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('omits oversized base64 images from sync queue payloads and drops permanently failing events', async () => {
  const hugeImg = 'data:image/jpeg;base64,' + 'A'.repeat(40_000);
  const ev = createRealtimeSyncEvent({
    actionType: 'report_create',
    username: 'أحمد',
    workOrder: '15027062015550',
    summary: 'بلاغ مع صور كبيرة',
    report: {
      id: 'rep-1',
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      location: 'الخبر',
      workOrder: '15027062015550',
      operationDate: '01-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '01-12-2026',
      assignmentTime: '08:10',
      reportIssue: '',
      assignmentDelayMinutes: 10,
      assignmentIssue: '',
      beforeImageDataUrl: hugeImg,
      beforeImageName: 'before.jpg',
      afterImageDataUrl: '',
      afterImageName: '',
      customValues: {},
      monthYear: '12-2026',
      createdAt: '2026-12-01T08:00:00.000Z',
    },
  });

  assert.equal(ev.report?.beforeImageDataUrl, '[omitted_large_image]');
  assert.equal(ev.report?.beforeImageName, 'before.jpg');
  const body = buildWebhookSyncBody(ev);
  assert.equal(body.payload.report?.beforeImageDataUrl, '[omitted_large_image]');

  assert.equal(shouldDropFailedSyncEvent(ev, { ok: false, retriable: false }), true);
  assert.equal(shouldDropFailedSyncEvent(ev, { ok: false, retriable: true }, 4), false);
  const retriedEv = { ...ev, retryCount: 3 };
  assert.equal(shouldDropFailedSyncEvent(retriedEv, { ok: false, retriable: true }, 4), true);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('Not found', { status: 404 })) as typeof fetch;
  try {
    const res404 = await dispatchRealtimeSyncEvent(ev);
    assert.equal(res404.ok, false);
    assert.equal(res404.statusCode, 404);
    assert.equal(res404.retriable, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('testDriveSyncConnection dispatches exact TEST_SYNC payload with appName, action, metadata.filename and details', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = '';

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    capturedBody = typeof init?.body === 'string' ? init.body : '';
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const res = await testDriveSyncConnection({
      username: 'يوسف_أحمد',
      userPhone: '0501234567',
    });

    assert.equal(res.ok, true);
    assert.equal(res.httpMethod, 'POST');
    assert.ok(res.filename.startsWith('TEST_SYNC_'));

    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    assert.equal(parsed.appName, 'نظام متابعة البلاغات');
    assert.equal(parsed.username, 'يوسف_أحمد');
    assert.equal(parsed.action, 'TEST_SYNC');
    assert.ok(typeof parsed.timestamp === 'string');

    const payload = parsed.payload as Record<string, unknown>;
    assert.ok(payload);
    assert.ok(typeof payload.details === 'string');
    assert.ok((payload.details as string).includes('TEST_SYNC'));

    const metadata = payload.metadata as Record<string, unknown>;
    assert.ok(metadata);
    assert.equal(metadata.filename, res.filename);
    assert.equal(metadata.tag, 'TEST_SYNC');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

