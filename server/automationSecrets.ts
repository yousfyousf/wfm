import crypto from 'node:crypto';

/**
 * Owner-entered automation secrets (Telegram bot token / webhook secret)
 * are stored only as AES-256-GCM ciphertext in the durable settings
 * collection. The encryption key is derived from the server signing
 * secret, which is itself derived from a stable publish secret
 * (DATABASE_URL / GEMINI_API_KEY / DASHBOARD_SECRET_KEY), so ciphertext
 * survives republishes. If that source secret is rotated, decryption
 * fails closed and the owner simply re-enters the token in the dashboard.
 * The companion device key is never stored at all: only its SHA-256.
 */
const PREFIX = 'enc1.';

function keyFor(signingSecret: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(`wfm-automation-secrets.v1.${signingSecret}`)
    .digest();
}

export function encryptAutomationSecret(plain: string, signingSecret: string): string {
  const value = (plain || '').trim();
  if (!value) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFor(signingSecret), iv);
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${body.toString('base64url')}`;
}

export function decryptAutomationSecret(
  stored: string | undefined,
  signingSecret: string
): string | undefined {
  if (!stored || !stored.startsWith(PREFIX)) return undefined;
  const parts = stored.slice(PREFIX.length).split('.');
  if (parts.length !== 3) return undefined;
  try {
    const [iv, tag, body] = parts.map((p) => Buffer.from(p, 'base64url'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyFor(signingSecret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}

export function hashCompanionDeviceKey(key: string): string {
  return crypto.createHash('sha256').update((key || '').trim()).digest('hex');
}

export function verifyCompanionDeviceKeyHash(
  provided: string | string[] | undefined,
  storedHash: string | undefined
): boolean {
  if (!storedHash || !/^[a-f0-9]{64}$/.test(storedHash)) return false;
  const candidate = (Array.isArray(provided) ? provided[0] || '' : provided || '').trim();
  if (candidate.length < 24) return false;
  const a = Buffer.from(hashCompanionDeviceKey(candidate), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function generateCompanionDeviceKey(): string {
  return `wfm_${crypto.randomBytes(32).toString('base64url')}`;
}

export function generateWebhookSecret(): string {
  return crypto.randomBytes(32).toString('base64url');
}
