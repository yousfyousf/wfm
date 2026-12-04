import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWebhookEnvelope,
  createWebhookSyncClient,
  isSafePublicHttpsUrl,
} from './webhookSync';

test('isSafePublicHttpsUrl allows public https endpoints and blocks unsafe targets', () => {
  assert.equal(isSafePublicHttpsUrl('https://hooks.example.com/webhook/sync'), true);
  assert.equal(isSafePublicHttpsUrl('https://prod-12.westus.logic.azure.com/workflows/abc'), true);

  assert.equal(isSafePublicHttpsUrl('http://hooks.example.com/webhook'), false);
  assert.equal(isSafePublicHttpsUrl('https://localhost:3000/hook'), false);
  assert.equal(isSafePublicHttpsUrl('https://127.0.0.1/hook'), false);
  assert.equal(isSafePublicHttpsUrl('https://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafePublicHttpsUrl('https://10.0.0.5/hook'), false);
  assert.equal(isSafePublicHttpsUrl('https://192.168.1.10/hook'), false);
  assert.equal(isSafePublicHttpsUrl('https://metadata.google.internal/'), false);
  assert.equal(isSafePublicHttpsUrl('https://[::1]/hook'), false);
  assert.equal(isSafePublicHttpsUrl('https://[::ffff:7f00:1]/hook'), false);
  assert.equal(isSafePublicHttpsUrl('https://[::ffff:a9fe:a9fe]/latest/meta-data/'), false);
  assert.equal(isSafePublicHttpsUrl('https://[64:ff9b::7f00:1]/hook'), false);
  assert.equal(isSafePublicHttpsUrl('https://[0:0:0:0:0:0:0:1]/hook'), false);
  assert.equal(isSafePublicHttpsUrl(''), false);
});

test('sendActionWebhook blocks SSRF redirects and strips prototype-polluting payload keys', async () => {
  let hopCount = 0;
  const blockedRedirectClient = createWebhookSyncClient({
    getEnv: () => ({ SYNC_WEBHOOK_URL: 'https://hooks.example.com/start' }),
    fetchImpl: (async () => {
      hopCount += 1;
      return new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      });
    }) as typeof fetch,
  });

  const redirectOutcome = await blockedRedirectClient.sendActionWebhook({
    username: 'أحمد',
    action: 'report_create',
    payload: { workOrder: '123' },
  });
  assert.equal(hopCount, 1);
  assert.equal(redirectOutcome.ok, false);
  assert.equal(redirectOutcome.statusCode, 400);

  const dangerousPayload = JSON.parse(
    '{"workOrder":"WO-1","__proto__":{"polluted":true},"nested":{"constructor":{"bad":1},"ok":"yes"}}'
  ) as Record<string, unknown>;
  const envelope = buildWebhookEnvelope({
    username: 'أحمد',
    action: 'report_create',
    payload: dangerousPayload,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(envelope.payload, '__proto__'), false);
  assert.equal(
    Object.prototype.hasOwnProperty.call(envelope.payload.nested as Record<string, unknown>, 'constructor'),
    false
  );
  assert.equal((envelope.payload.nested as Record<string, unknown>).ok, 'yes');
});

test('buildWebhookEnvelope formats { appName, username, action, timestamp, payload } cleanly', () => {
  const envelope = buildWebhookEnvelope(
    {
      appName: 'ClientApp',
      username: 'م. يوسف أحمد',
      action: 'report_create',
      timestamp: '2026-11-30T10:15:30.000Z',
      payload: {
        workOrder: '15027062015550',
        summary: 'إضافة بلاغ جديد',
      },
    },
    'BalaghatTracker'
  );

  assert.deepEqual(Object.keys(envelope).sort(), [
    'action',
    'appName',
    'payload',
    'timestamp',
    'username',
  ]);
  assert.equal(envelope.appName, 'BalaghatTracker');
  assert.equal(envelope.username, 'م. يوسف أحمد');
  assert.equal(envelope.action, 'report_create');
  assert.equal(envelope.timestamp, '2026-11-30T10:15:30.000Z');
  assert.deepEqual(envelope.payload, {
    workOrder: '15027062015550',
    summary: 'إضافة بلاغ جديد',
  });
});

test('returns ok silently when SYNC_WEBHOOK_URL is not configured', async () => {
  let called = false;
  const client = createWebhookSyncClient({
    getEnv: () => ({ SYNC_WEBHOOK_URL: '' }),
    fetchImpl: (async () => {
      called = true;
      return new Response(null, { status: 200 });
    }) as typeof fetch,
  });

  const result = await client.sendActionWebhook({
    appName: 'BalaghatTracker',
    username: 'أحمد',
    action: 'user_login',
    timestamp: '2026-11-30T10:00:00.000Z',
    payload: { summary: 'دخول' },
  });

  assert.equal(result.ok, true);
  assert.equal(result.configured, false);
  assert.equal(result.statusCode, 200);
  assert.equal(called, false);
});

test('forwards JSON payload via POST to SYNC_WEBHOOK_URL and propagates upstream errors', async () => {
  const calls: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
  let failNext = false;

  const client = createWebhookSyncClient({
    getEnv: () => ({
      SYNC_WEBHOOK_URL: 'https://webhook.example.org/api/events',
      SYNC_APP_NAME: 'BalaghatTracker',
    }),
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method || 'GET',
        body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>,
      });
      if (failNext) {
        return new Response('Upstream error', { status: 500 });
      }
      return new Response(JSON.stringify({ received: true }), { status: 200 });
    }) as typeof fetch,
  });

  const okRes = await client.sendActionWebhook({
    username: 'طارق الحربي',
    action: 'assignment_change',
    timestamp: '2026-11-30T11:20:00.000Z',
    payload: {
      workOrder: '15027062015550',
      summary: 'تعديل الإسناد',
    },
  });

  assert.equal(okRes.ok, true);
  assert.equal(okRes.statusCode, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://webhook.example.org/api/events');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].body.appName, 'BalaghatTracker');
  assert.equal(calls[0].body.username, 'طارق الحربي');
  assert.equal(calls[0].body.action, 'assignment_change');
  assert.equal(calls[0].body.timestamp, '2026-11-30T11:20:00.000Z');
  assert.deepEqual(calls[0].body.payload, {
    workOrder: '15027062015550',
    summary: 'تعديل الإسناد',
  });

  failNext = true;
  const errRes = await client.sendActionWebhook({
    username: 'طارق الحربي',
    action: 'status_change',
    timestamp: '2026-11-30T11:21:00.000Z',
    payload: { summary: 'تحديث الحالة' },
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.configured, true);
  assert.equal(errRes.statusCode, 500);
});

test('forwards Authorization header when SYNC_WEBHOOK_TOKEN is configured and passes 401 status', async () => {
  let authHeader = '';
  const client = createWebhookSyncClient({
    getEnv: () => ({
      SYNC_WEBHOOK_URL: 'https://webhook.example.org/secure',
      SYNC_WEBHOOK_TOKEN: 'secret-token-123',
    }),
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      authHeader = headers['Authorization'] || '';
      return new Response('Unauthorized', { status: 401 });
    }) as typeof fetch,
  });

  const res = await client.sendActionWebhook({
    username: 'مشرف',
    action: 'user_login',
    timestamp: '2026-11-30T12:00:00.000Z',
    payload: { summary: 'دخول' },
  });

  assert.equal(authHeader, 'Bearer secret-token-123');
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 401);
});
