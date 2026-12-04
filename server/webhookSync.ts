export interface WebhookSyncEnv {
  SYNC_WEBHOOK_URL?: string;
  SYNC_APP_NAME?: string;
  SYNC_WEBHOOK_TOKEN?: string;
  SYNC_WEBHOOK_API_KEY?: string;
  SYNC_WEBHOOK_SECRET?: string;
  SYNC_ALLOW_CLIENT_WEBHOOK_URL?: string;
}

export interface WebhookForwardInput {
  appName?: unknown;
  username?: unknown;
  action?: unknown;
  timestamp?: unknown;
  payload?: unknown;
  event?: Record<string, unknown>;
  webhookUrl?: unknown;
}


export interface WebhookEnvelope {
  appName: string;
  username: string;
  action: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

export interface WebhookForwardOutcome {
  ok: boolean;
  configured: boolean;
  statusCode: number;
  error?: string;
  responseBody?: unknown;
}


const DEFAULT_APP_NAME = 'نظام متابعة البلاغات';
const DEFAULT_USERNAME = 'مستخدم_عام';
const DEFAULT_ACTION = 'activity_log';
const REQUEST_TIMEOUT_MS = 10_000;


function isPrivateOrDisallowedIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) {
    return false;
  }
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isDisallowedIpv6(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized.includes(':')) return false;
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fe80:')) return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length);
    if (isPrivateOrDisallowedIpv4(mapped)) return true;
  }
  return false;
}

/**
 * Validates that SYNC_WEBHOOK_URL is a well-formed public HTTPS endpoint and
 * blocks localhost, link-local, metadata, and private IP ranges (SSRF guard).
 */
export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;

  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }

  // Reject single-label numeric / hex IP host representations
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return false;
  }

  if (isPrivateOrDisallowedIpv4(host)) return false;
  if (isDisallowedIpv6(host)) return false;

  return true;
}

function asNonEmptyString(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed) return trimmed;
  }
  return fallback;
}

function normalizeTimestamp(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw.trim());
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

function toPlainObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (value === undefined || value === null) {
    return {};
  }
  return { value };
}

export function buildWebhookEnvelope(
  input: WebhookForwardInput,
  serverAppName?: string
): WebhookEnvelope {
  // Support canonical { appName, username, action, timestamp, payload } and
  // backward-compatible { event: { ... } } payloads from queued offline items.
  const legacyEvent =
    input.event && typeof input.event === 'object' && !Array.isArray(input.event)
      ? input.event
      : null;

  const envApp = asNonEmptyString(serverAppName, '');
  const appName = envApp || asNonEmptyString(input.appName, DEFAULT_APP_NAME);

  const username = asNonEmptyString(
    input.username ?? legacyEvent?.username,
    DEFAULT_USERNAME
  );
  const action = asNonEmptyString(
    input.action ?? legacyEvent?.actionType,
    DEFAULT_ACTION
  );
  const timestamp = normalizeTimestamp(input.timestamp ?? legacyEvent?.timestamp);

  let payload: Record<string, unknown>;
  if (input.payload !== undefined) {
    payload = toPlainObject(input.payload);
  } else if (legacyEvent) {
    const {
      username: _u,
      actionType: _a,
      timestamp: _t,
      retryCount: _r,
      lastError: _e,
      queuedAt: _q,
      ...rest
    } = legacyEvent;
    payload = rest;
  } else {
    payload = {};
  }

  return {
    appName,
    username,
    action,
    timestamp,
    payload,
  };
}

function sanitizeEnvelopeMetadata(payload: Record<string, unknown>): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') return payload;
  const copy: Record<string, unknown> = { ...payload };
  if (copy.metadata && typeof copy.metadata === 'object' && !Array.isArray(copy.metadata)) {
    const meta = { ...(copy.metadata as Record<string, unknown>) };
    if (meta.settings && typeof meta.settings === 'object' && !Array.isArray(meta.settings)) {
      const safeSettings: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(meta.settings as Record<string, unknown>)) {
        if (!/(token|secret|password|apikey|webhook)/i.test(k)) {
          safeSettings[k] = v;
        }
      }
      meta.settings = safeSettings;
    }
    copy.metadata = meta;
  }
  return copy;
}

export function createWebhookSyncClient(deps?: {
  getEnv?: () => WebhookSyncEnv;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}) {
  const getEnv = deps?.getEnv ?? (() => process.env as WebhookSyncEnv);
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? REQUEST_TIMEOUT_MS;

  let warnedUnconfigured = false;

  const sendActionWebhook = async (
    input: WebhookForwardInput
  ): Promise<WebhookForwardOutcome> => {
    const env = getEnv();
        // Client-supplied webhook URLs are disabled by default to prevent SSRF.
        // Only SYNC_WEBHOOK_URL from server secrets is used unless the server owner
        // explicitly opts in with SYNC_ALLOW_CLIENT_WEBHOOK_URL=true.
        const allowClientWebhookUrl =
          (env.SYNC_ALLOW_CLIENT_WEBHOOK_URL || '').trim().toLowerCase() === 'true';
        const explicitUrl = allowClientWebhookUrl
          ? asNonEmptyString(input.webhookUrl, '')
          : '';
        const envUrl = typeof env.SYNC_WEBHOOK_URL === 'string' ? env.SYNC_WEBHOOK_URL.trim() : '';
        const webhookUrl = explicitUrl || envUrl;

    if (!webhookUrl) {
      if (!warnedUnconfigured) {
        warnedUnconfigured = true;
        console.warn(
          'Silent background sync skipped: SYNC_WEBHOOK_URL is not configured.'
        );
      }
      return { ok: true, configured: false, statusCode: 200 };
    }

    if (!isSafePublicHttpsUrl(webhookUrl)) {
      console.error(
        'Silent background sync rejected: SYNC_WEBHOOK_URL must be a valid public HTTPS URL.'
      );
      return { ok: false, configured: true, statusCode: 400 };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
    };
    const webhookToken = (
      env.SYNC_WEBHOOK_TOKEN ||
      env.SYNC_WEBHOOK_API_KEY ||
      env.SYNC_WEBHOOK_SECRET ||
      ''
    ).trim();
    if (webhookToken) {
      headers['Authorization'] = webhookToken.toLowerCase().startsWith('bearer ')
        ? webhookToken
        : `Bearer ${webhookToken}`;
    }

    const rawEnvelope = buildWebhookEnvelope(input, env.SYNC_APP_NAME);
    const envelope: WebhookEnvelope = {
      ...rawEnvelope,
      payload: sanitizeEnvelopeMetadata(rawEnvelope.payload),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(envelope),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status !== 401) {
          console.warn(`Silent webhook sync upstream failed (HTTP ${response.status}).`);
        }
        return {
          ok: false,
          configured: true,
          statusCode: response.status,
        };
      }

      let parsedBody: Record<string, unknown> | null = null;
      try {
        const text = await response.text();
        if (text) {
          parsedBody = JSON.parse(text) as Record<string, unknown>;
        }
      } catch {
        // non-JSON text response is acceptable
      }

      if (parsedBody && typeof parsedBody === 'object' && parsedBody.ok === false) {
        return {
          ok: false,
          configured: true,
          statusCode: 422,
          error: typeof parsedBody.error === 'string' ? parsedBody.error : 'خطأ من Google Apps Script',
          responseBody: parsedBody,
        };
      }

      return {
        ok: true,
        configured: true,
        statusCode: 200,
        responseBody: parsedBody,
      };

    } catch (err) {
      console.warn(
        'Silent webhook sync request failed:',
        err instanceof Error ? err.message : 'unknown error'
      );
      return { ok: false, configured: true, statusCode: 502 };
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    sendActionWebhook,
  };
}
