import { sanitizePhoneField, sanitizeTextField } from './securityUtils.js';
import { atomicWriteJsonSync, readJsonWithBackupFallback } from './persistentJsonStore.js';
import type { SocialDurableAdapter } from './socialStore.js';

/**
 * Two-number WhatsApp setup (honest limits — see docs/whatsapp-import.md):
 *  - Receiver number: the official WhatsApp Business Platform number.
 *    People send/forward report messages TO it 1:1 and the webhook stores
 *    them for review. Cloud API numbers cannot join or read consumer
 *    WhatsApp groups, so a group cannot be read directly by any official
 *    means; the supervisor forwards or exports group messages instead.
 *  - Supervisor number: receives an alert message when registration/import
 *    fails. Sending uses the official Cloud API with an approved template
 *    (required outside the 24h customer-service window).
 */
export interface WhatsAppSettings {
  /** Supervisor number that receives failure alerts (digits, intl format). */
  alertPhone: string;
  /** Display-only receiver/business number shown in the dashboard. */
  receiverPhone: string;
  alertsEnabled: boolean;
  dailyExportEnabled: boolean;
  /** Asia/Riyadh hour: 2 or 3 (user choice). */
  dailyExportHour: number;
  dailyExportMinute: number;
  lastDailyExportAt?: string;
  lastDailyExportForDate?: string;
  lastDailyExportStatus?: 'success' | 'failed';
  lastDailyExportError?: string;
  lastDailyExportCount?: number;
  monthlyExportEnabled: boolean;
  /** Server-side auto-register confident webhook reports (always-on). */
  autoRegisterEnabled: boolean;
  /** WhatsApp confirmation to supervisor after each auto-registration. */
  confirmationsEnabled: boolean;
  lastMonthlyExportAt?: string;
  lastMonthlyExportForMonth?: string;
  lastMonthlyExportStatus?: 'success' | 'failed';
  lastMonthlyExportError?: string;
  lastMonthlyExportCount?: number;
  lastAlertAt?: string;
  lastAlertError?: string;
  /** Groups the owner selected in the dashboard for automatic capture. */
  companionGroupNames: string[];
  /** Daily/monthly Excel recipient entered in the dashboard (free email). */
  dailyExportEmail: string;
  /** Telegram chat that receives confirmations + daily Excel. */
  telegramChatId: string;
  /** AES-GCM ciphertext only; never returned to the client. */
  telegramBotTokenEnc?: string;
  telegramWebhookSecretEnc?: string;
  /** SHA-256 of the companion device key; the key itself is shown once. */
  companionDeviceKeyHash?: string;
  companionLastSeenAt?: string;
  updatedAt: string;
}

export function sanitizeWhatsAppSettings(raw: unknown): WhatsAppSettings {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    alertPhone: sanitizePhoneField(m.alertPhone, 30).replace(/\D/g, ''),
    receiverPhone: sanitizePhoneField(m.receiverPhone, 30).replace(/\D/g, ''),
    alertsEnabled: m.alertsEnabled !== false,
    dailyExportEnabled: m.dailyExportEnabled === true,
    dailyExportHour: m.dailyExportHour === 3 ? 3 : 2,
    dailyExportMinute: Math.min(59, Math.max(0, Math.floor(Number(m.dailyExportMinute) || 0))),
    ...(typeof m.lastDailyExportAt === 'string'
      ? { lastDailyExportAt: m.lastDailyExportAt }
      : {}),
    ...(typeof m.lastDailyExportForDate === 'string'
      ? { lastDailyExportForDate: m.lastDailyExportForDate }
      : {}),
    ...(m.lastDailyExportStatus === 'success' || m.lastDailyExportStatus === 'failed'
      ? { lastDailyExportStatus: m.lastDailyExportStatus }
      : {}),
    ...(sanitizeTextField(m.lastDailyExportError, 300)
      ? { lastDailyExportError: sanitizeTextField(m.lastDailyExportError, 300) }
      : {}),
    ...(Number.isFinite(Number(m.lastDailyExportCount))
      ? { lastDailyExportCount: Math.max(0, Math.floor(Number(m.lastDailyExportCount))) }
      : {}),
    monthlyExportEnabled: m.monthlyExportEnabled === true,
    autoRegisterEnabled: m.autoRegisterEnabled !== false,
    confirmationsEnabled: m.confirmationsEnabled !== false,
    ...(typeof m.lastMonthlyExportAt === 'string'
      ? { lastMonthlyExportAt: m.lastMonthlyExportAt }
      : {}),
    ...(typeof m.lastMonthlyExportForMonth === 'string'
      ? { lastMonthlyExportForMonth: m.lastMonthlyExportForMonth }
      : {}),
    ...(m.lastMonthlyExportStatus === 'success' || m.lastMonthlyExportStatus === 'failed'
      ? { lastMonthlyExportStatus: m.lastMonthlyExportStatus }
      : {}),
    ...(sanitizeTextField(m.lastMonthlyExportError, 300)
      ? { lastMonthlyExportError: sanitizeTextField(m.lastMonthlyExportError, 300) }
      : {}),
    ...(Number.isFinite(Number(m.lastMonthlyExportCount))
      ? { lastMonthlyExportCount: Math.max(0, Math.floor(Number(m.lastMonthlyExportCount))) }
      : {}),
    ...(typeof m.lastAlertAt === 'string' ? { lastAlertAt: m.lastAlertAt } : {}),
    companionGroupNames: Array.isArray(m.companionGroupNames)
      ? [...new Set(m.companionGroupNames.map((g) => sanitizeTextField(g, 120)).filter(Boolean))].slice(0, 20)
      : [],
    dailyExportEmail: (() => {
      const email = sanitizeTextField(m.dailyExportEmail, 160).trim().toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
    })(),
    telegramChatId: /^-?\d{1,20}$/.test(String(m.telegramChatId || '').trim())
      ? String(m.telegramChatId).trim()
      : '',
    ...(sanitizeTextField(m.telegramBotTokenEnc, 600)
      ? { telegramBotTokenEnc: sanitizeTextField(m.telegramBotTokenEnc, 600) }
      : {}),
    ...(sanitizeTextField(m.telegramWebhookSecretEnc, 600)
      ? { telegramWebhookSecretEnc: sanitizeTextField(m.telegramWebhookSecretEnc, 600) }
      : {}),
    ...(typeof m.companionDeviceKeyHash === 'string' && /^[a-f0-9]{64}$/.test(m.companionDeviceKeyHash)
      ? { companionDeviceKeyHash: m.companionDeviceKeyHash }
      : {}),
    ...(typeof m.companionLastSeenAt === 'string' && !Number.isNaN(Date.parse(m.companionLastSeenAt))
      ? { companionLastSeenAt: new Date(m.companionLastSeenAt).toISOString() }
      : {}),
    ...(sanitizeTextField(m.lastAlertError, 300)
      ? { lastAlertError: sanitizeTextField(m.lastAlertError, 300) }
      : {}),
    updatedAt:
      typeof m.updatedAt === 'string' && !Number.isNaN(Date.parse(m.updatedAt))
        ? new Date(m.updatedAt).toISOString()
        : new Date().toISOString(),
  };
}

export function createWhatsAppSettingsStore(options?: {
  filePath?: string;
  durableAdapter?: SocialDurableAdapter | null;
}) {
  const filePath = options?.filePath;
  const durableAdapter = options?.durableAdapter || null;
  let settings = sanitizeWhatsAppSettings(null);
  if (filePath) {
    const { data } = readJsonWithBackupFallback<unknown>(filePath);
    if (data) settings = sanitizeWhatsAppSettings(data);
  }
  let pending: Promise<void> = Promise.resolve();
  const persist = () => {
    if (filePath) {
      try {
        atomicWriteJsonSync(filePath, settings);
      } catch {
        // durable adapter remains authoritative when configured
      }
    }
    if (durableAdapter) {
      const snapshot = JSON.parse(JSON.stringify(settings)) as unknown;
      pending = pending
        .then(() => durableAdapter.save('whatsappSettings', snapshot))
        .catch(() => undefined);
    }
  };
  return {
    get: () => ({ ...settings }),
    update: (patch: Partial<WhatsAppSettings>) => {
      settings = sanitizeWhatsAppSettings({
        ...settings,
        ...patch,
        updatedAt: new Date().toISOString(),
      });
      persist();
      return { ...settings };
    },
    refreshFromDurable: async () => {
      if (!durableAdapter?.loadCollection) return;
      try {
        const raw = await durableAdapter.loadCollection('whatsappSettings');
        if (!raw) return;
        const remote = sanitizeWhatsAppSettings(raw);
        // Newest wins: a stale durable copy (another instance that had
        // not flushed yet) must never revert newer dashboard settings,
        // selected groups, or automation activation after an update.
        if (Date.parse(remote.updatedAt) > Date.parse(settings.updatedAt)) {
          settings = remote;
          if (filePath) {
            try { atomicWriteJsonSync(filePath, settings); } catch { /* durable stays authoritative */ }
          }
        } else if (Date.parse(settings.updatedAt) > Date.parse(remote.updatedAt)) {
          persist();
        }
      } catch {
        // local cache remains
      }
    },
    flushPersistence: async () => {
      await pending;
    },
  };
}

export interface WhatsAppAlertEnv {
  token?: string;
  phoneNumberId?: string;
  templateName?: string;
  templateLanguage?: string;
}

export function whatsAppAlertEnv(env: NodeJS.ProcessEnv = process.env): WhatsAppAlertEnv {
  return {
    token: env.WHATSAPP_CLOUD_API_TOKEN || undefined,
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || undefined,
    templateName: env.WHATSAPP_ALERT_TEMPLATE || undefined,
    templateLanguage: env.WHATSAPP_ALERT_TEMPLATE_LANG || 'ar',
  };
}

export function isWhatsAppAlertConfigured(env: WhatsAppAlertEnv): boolean {
  return Boolean(env.token && env.phoneNumberId);
}

/**
 * Send one alert to the supervisor via the official Cloud API.
 * Uses an approved template when configured (works outside the 24h
 * window); otherwise a plain text message (only delivered inside the
 * 24h window after the supervisor last messaged the business number).
 */
export async function sendWhatsAppAlert(params: {
  toPhone: string;
  text: string;
  env: WhatsAppAlertEnv;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const to = params.toPhone.replace(/\D/g, '');
  if (!to) return { ok: false, error: 'رقم تنبيه المشرف غير مضبوط.' };
  if (!isWhatsAppAlertConfigured(params.env)) {
    return {
      ok: false,
      error:
        'إرسال واتساب غير مُعدّ: اضبط WHATSAPP_CLOUD_API_TOKEN و WHATSAPP_PHONE_NUMBER_ID.',
    };
  }
  const fetchImpl = params.fetchImpl || fetch;
  const body = params.env.templateName
    ? {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: params.env.templateName,
          language: { code: params.env.templateLanguage || 'ar' },
          components: [
            {
              type: 'body',
              parameters: [{ type: 'text', text: params.text.slice(0, 900) }],
            },
          ],
        },
      }
    : {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: params.text.slice(0, 4000) },
      };
  try {
    const res = await fetchImpl(
      `https://graph.facebook.com/v21.0/${params.env.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.env.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return { ok: false, error: `WhatsApp API ${res.status}: ${detail.slice(0, 200)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network error' };
  }
}
