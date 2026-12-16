import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTelegramUpdate,
  sendTelegramDocument,
  sendTelegramMessage,
  verifyTelegramWebhookSecret,
} from './telegramChannel';

const env = { botToken: '123:abc', chatId: '-100999', webhookSecret: 's3cret-value' };

test('webhook secret must match exactly and be configured', () => {
  assert.equal(verifyTelegramWebhookSecret('s3cret-value', env), true);
  assert.equal(verifyTelegramWebhookSecret('nope', env), false);
  assert.equal(verifyTelegramWebhookSecret(undefined, env), false);
  assert.equal(verifyTelegramWebhookSecret('s3cret-value', { botToken: 'x' }), false);
});

test('parses group text updates and ignores non-text', () => {
  const inbound = parseTelegramUpdate({
    update_id: 7,
    message: {
      message_id: 42,
      date: 1765861200,
      text: 'أمر العمل: WO-1\nالموقع: الروضة',
      chat: { id: -100999, type: 'supergroup', title: 'بلاغات' },
      from: { id: 55, first_name: 'أحمد', last_name: 'علي' },
    },
  });
  assert.equal(inbound?.chatId, '-100999');
  assert.equal(inbound?.messageId, 'tg_-100999_42');
  assert.equal(inbound?.senderName, 'أحمد علي');
  assert.equal(parseTelegramUpdate({ message: { chat: { id: 1 }, photo: [] } }), null);
  assert.equal(parseTelegramUpdate(null), null);
});

test('sendMessage posts to Bot API with configured chat', async () => {
  let url = '';
  let body: Record<string, unknown> = {};
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    url = String(input);
    body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  const outcome = await sendTelegramMessage({ text: 'تم التسجيل', env, fetchImpl });
  assert.equal(outcome.ok, true);
  assert.match(url, /api\.telegram\.org\/bot123:abc\/sendMessage$/);
  assert.equal(body.chat_id, '-100999');
});

test('sendDocument uploads the Excel as multipart document', async () => {
  const captured: { form: FormData | null } = { form: null };
  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    captured.form = init?.body as FormData;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  const outcome = await sendTelegramDocument({
    buffer: Buffer.from('xlsx-bytes'),
    filename: 'متابعة البلاغات اليومية - 2026-12-15.xlsx',
    caption: 'تقرير اليوم',
    env,
    fetchImpl,
  });
  assert.equal(outcome.ok, true);
  assert.equal(captured.form?.get('chat_id'), '-100999');
  const doc = captured.form?.get('document') as File;
  assert.equal(doc.name, 'متابعة البلاغات اليومية - 2026-12-15.xlsx');
});

test('unconfigured telegram fails honestly without calling the API', async () => {
  let called = false;
  const fetchImpl = (async () => {
    called = true;
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  const outcome = await sendTelegramMessage({ text: 'x', env: {}, fetchImpl });
  assert.equal(outcome.ok, false);
  assert.equal(called, false);
});
