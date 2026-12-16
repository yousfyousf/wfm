import crypto from 'node:crypto';

/**
 * Free, official Telegram Bot API channel (no paid service, no unofficial
 * automation):
 *  - Delivery: daily/monthly Excel via sendDocument to the supervisor's
 *    private chat or a group the bot was added to. Bot API is free.
 *  - Alerts/confirmations: sendMessage.
 *  - Optional intake: if the team ever moves the reports group to
 *    Telegram, the bot (privacy mode OFF via BotFather /setprivacy) sees
 *    group messages and the webhook feeds the same registration pipeline
 *    as WhatsApp. Nothing here touches WhatsApp.
 *
 * Setup (once, free): @BotFather -> /newbot -> TELEGRAM_BOT_TOKEN.
 * Message the bot (or add it to a group), then set TELEGRAM_CHAT_ID to
 * that chat's id (the webhook replies with the id to /start or /id).
 * Webhook: setWebhook to https://<server>/api/telegram/webhook with
 * secret_token = TELEGRAM_WEBHOOK_SECRET.
 */
export interface TelegramEnv {
  botToken?: string;
  chatId?: string;
  webhookSecret?: string;
}

export function telegramEnv(env: NodeJS.ProcessEnv = process.env): TelegramEnv {
  return {
    botToken: (env.TELEGRAM_BOT_TOKEN || '').trim() || undefined,
    chatId: (env.TELEGRAM_CHAT_ID || '').trim() || undefined,
    webhookSecret: (env.TELEGRAM_WEBHOOK_SECRET || '').trim() || undefined,
  };
}

export function isTelegramConfigured(env: TelegramEnv): boolean {
  return Boolean(env.botToken && env.chatId);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** Webhook is accepted only with the exact secret Telegram echoes back. */
export function verifyTelegramWebhookSecret(
  headerValue: string | string[] | undefined,
  env: TelegramEnv
): boolean {
  const secret = env.webhookSecret || '';
  if (!secret) return false;
  const provided = Array.isArray(headerValue) ? headerValue[0] || '' : headerValue || '';
  return Boolean(provided) && timingSafeStringEqual(provided, secret);
}

const TELEGRAM_TIMEOUT_MS = 20_000;

async function telegramCall(
  env: TelegramEnv,
  method: string,
  init: RequestInit,
  fetchImpl: typeof fetch
): Promise<{ ok: boolean; error?: string }> {
  if (!env.botToken) {
    return { ok: false, error: 'تيليجرام غير مُعدّ: اضبط TELEGRAM_BOT_TOKEN.' };
  }
  // Bounded wait: a hung Telegram connection must not hang the daily
  // export, the test-alert button, or accumulate fire-and-forget alerts.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TELEGRAM_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${env.botToken}/${method}`, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      // Never echo the token; Telegram error bodies do not contain it.
      return { ok: false, error: `Telegram API ${res.status}: ${detail.slice(0, 200)}` };
    }
    const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (payload.ok === false) {
      return { ok: false, error: `Telegram: ${(payload.description || 'رفض الطلب').slice(0, 200)}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بتيليجرام (20 ثانية).'
          : err instanceof Error
            ? err.message
            : 'network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendTelegramMessage(params: {
  text: string;
  chatId?: string;
  env: TelegramEnv;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const chatId = (params.chatId || params.env.chatId || '').trim();
  if (!chatId) return { ok: false, error: 'تيليجرام غير مُعدّ: اضبط TELEGRAM_CHAT_ID.' };
  return telegramCall(
    params.env,
    'sendMessage',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: params.text.slice(0, 4000) }),
    },
    params.fetchImpl || fetch
  );
}

export async function sendTelegramDocument(params: {
  buffer: Buffer;
  filename: string;
  caption: string;
  chatId?: string;
  env: TelegramEnv;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const chatId = (params.chatId || params.env.chatId || '').trim();
  if (!chatId) return { ok: false, error: 'تيليجرام غير مُعدّ: اضبط TELEGRAM_CHAT_ID.' };
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', params.caption.slice(0, 1000));
  form.append(
    'document',
    new Blob([new Uint8Array(params.buffer)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    params.filename
  );
  return telegramCall(
    params.env,
    'sendDocument',
    { method: 'POST', body: form },
    params.fetchImpl || fetch
  );
}

export interface TelegramInboundMessage {
  updateId: number;
  messageId: string;
  chatId: string;
  chatType: string;
  chatTitle: string;
  senderId: string;
  senderName: string;
  text: string;
  /** ISO timestamp of the message, when Telegram provides it. */
  sentAt?: string;
}

/** Extract a plain text message from a Telegram webhook update, if any. */
export function parseTelegramUpdate(payload: unknown): TelegramInboundMessage | null {
  const root = (payload && typeof payload === 'object' ? payload : {}) as {
    update_id?: number;
    message?: Record<string, unknown>;
    channel_post?: Record<string, unknown>;
  };
  const message = root.message || root.channel_post;
  if (!message || typeof message !== 'object') return null;
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  if (!text) return null;
  const chat = (message.chat || {}) as Record<string, unknown>;
  const from = (message.from || {}) as Record<string, unknown>;
  const chatId = chat.id !== undefined && chat.id !== null ? String(chat.id) : '';
  if (!chatId) return null;
  const senderName = [from.first_name, from.last_name]
    .filter((part): part is string => typeof part === 'string' && Boolean(part.trim()))
    .join(' ')
    .trim();
  const dateSeconds = typeof message.date === 'number' ? message.date : 0;
  return {
    updateId: typeof root.update_id === 'number' ? root.update_id : 0,
    messageId: `tg_${chatId}_${String(message.message_id ?? '')}`,
    chatId,
    chatType: typeof chat.type === 'string' ? chat.type : '',
    chatTitle: typeof chat.title === 'string' ? chat.title : '',
    senderId: from.id !== undefined && from.id !== null ? String(from.id) : '',
    senderName: senderName || (typeof from.username === 'string' ? from.username : ''),
    text: text.slice(0, 4000),
    ...(dateSeconds > 0 ? { sentAt: new Date(dateSeconds * 1000).toISOString() } : {}),
  };
}
