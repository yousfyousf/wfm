import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createWhatsAppImportStore,
  extractWhatsAppWebhookMessages,
} from './whatsappImportStore.js';
import {
  sanitizeWhatsAppSettings,
  sendWhatsAppAlert,
} from './whatsappAlerts.js';

test('extracts text messages with contact names from a Meta webhook payload', () => {
  const messages = extractWhatsAppWebhookMessages({
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: '966500000001', profile: { name: 'أحمد' } }],
              messages: [
                {
                  id: 'wamid.1',
                  from: '966500000001',
                  type: 'text',
                  text: { body: 'أمر العمل: WO-1\nالموقع: الروضة' },
                },
                { id: 'wamid.2', from: '966500000001', type: 'image' },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].senderName, 'أحمد');
  assert.equal(messages[0].messageId, 'wamid.1');
});

test('import store dedupes by message id and tracks health/status', () => {
  const store = createWhatsAppImportStore();
  const first = store.addMessages([
    { messageId: 'wamid.1', from: '9665', senderName: 'أحمد', text: 'بلاغ' },
  ]);
  assert.equal(first.added, 1);
  const again = store.addMessages([
    { messageId: 'wamid.1', from: '9665', senderName: 'أحمد', text: 'بلاغ' },
  ]);
  assert.equal(again.added, 0);
  assert.equal(again.duplicates, 1);

  store.recordFailure('تعذر فهم رسالة');
  const health = store.health(true);
  assert.equal(health.pending, 1);
  assert.equal(health.failed, 1);
  assert.ok(health.lastReceivedAt);

  const pending = store.list().find((i) => i.status === 'pending');
  assert.ok(pending);
  assert.equal(store.setStatus(pending.id, 'imported'), true);
  assert.equal(store.list().find((i) => i.id === pending.id)?.status, 'imported');
  assert.equal(store.health(true).imported, 1);
});

test('webhook retry after durable failure saves one message before acknowledging duplicate delivery', async () => {
  let saves = 0;
  let durableItems: unknown = null;
  const adapter = {
    loadCollection: async () => durableItems,
    save: async (_collection: string, value: unknown) => {
      saves += 1;
      if (saves <= 2) throw new Error('durable unavailable');
      durableItems = JSON.parse(JSON.stringify(value));
    },
  } as unknown as import('./socialStore.js').SocialDurableAdapter;
  const store = createWhatsAppImportStore({ durableAdapter: adapter });
  const message = {
    messageId: 'wamid.retry-1',
    from: '966500000001',
    senderName: 'أحمد',
    text: 'بلاغ واحد',
  };

  assert.equal(store.addMessages([message]).added, 1);
  await assert.rejects(store.flushPersistence(), /durable unavailable/);

  await store.refreshFromDurable(true);
  const retry = store.addMessages([message]);
  assert.equal(retry.added, 0);
  assert.equal(retry.duplicates, 1);
  await store.flushPersistence();
  assert.equal(saves, 3);

  const reloaded = createWhatsAppImportStore({ durableAdapter: adapter });
  await reloaded.refreshFromDurable(true);
  assert.equal(reloaded.list().filter((item) => item.messageId === message.messageId).length, 1);
});

test('settings sanitize keeps digit-only phone numbers', () => {
  const settings = sanitizeWhatsAppSettings({
    alertPhone: '+966 55-000 0001',
    receiverPhone: '966500000002',
    alertsEnabled: true,
  });
  assert.equal(settings.alertPhone, '966550000001');
  assert.equal(settings.receiverPhone, '966500000002');
});

test('supervisor alert uses template payload and reports API errors', async () => {
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> = {};
  const okFetch = (async (url: string, init: { body: string }) => {
    capturedUrl = String(url);
    capturedBody = JSON.parse(init.body) as Record<string, unknown>;
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
  const ok = await sendWhatsAppAlert({
    toPhone: '966550000001',
    text: 'فشل تسجيل بلاغ',
    env: { token: 'token', phoneNumberId: '123', templateName: 'wfm_alert', templateLanguage: 'ar' },
    fetchImpl: okFetch,
  });
  assert.equal(ok.ok, true);
  assert.match(capturedUrl, /graph\.facebook\.com\/v21\.0\/123\/messages/);
  assert.equal(capturedBody.type, 'template');

  const unconfigured = await sendWhatsAppAlert({
    toPhone: '966550000001',
    text: 'x',
    env: {},
  });
  assert.equal(unconfigured.ok, false);
  assert.match(unconfigured.error || '', /WHATSAPP_CLOUD_API_TOKEN/);
});
