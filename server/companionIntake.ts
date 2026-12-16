import crypto from 'node:crypto';
import { sanitizeTextField } from './securityUtils.js';

/**
 * Companion-device intake (the free, ban-safe way to capture an existing
 * WhatsApp group):
 *
 * A small Android app on the SECOND number's device — a normal member of
 * the existing group — uses Android's NotificationListenerService with the
 * owner's explicit permission to read the WhatsApp notifications that
 * device already receives, and forwards report-shaped messages here over
 * HTTPS with a per-device key. This is not WhatsApp automation: no
 * unofficial library, no protocol emulation, no sending as the user, no
 * scraping — just the owner's own notifications on the owner's own
 * device. WhatsApp never sees anything unusual, so there is no ban risk
 * from this path.
 *
 * Honest limits (also in docs/free-group-capture.md): only messages that
 * produce a notification are seen (muted group / chat open on screen /
 * notifications off = missed), long messages may arrive truncated by
 * Android, media without a caption carries no text, edits/deletes are not
 * seen, and the device must stay on, online, and allowed to run in the
 * background. The companion queues offline and retries; the server
 * dedupes by message id and by work order.
 */

export const COMPANION_MIN_KEY_LENGTH = 24;
export const COMPANION_MAX_BATCH = 50;

export interface CompanionMessage {
  messageId: string;
  groupName: string;
  senderName: string;
  text: string;
  postedAt?: string;
}

/** Configured device keys: COMPANION_DEVICE_KEY and/or comma-separated COMPANION_DEVICE_KEYS. */
export function companionDeviceKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = [env.COMPANION_DEVICE_KEY || '', env.COMPANION_DEVICE_KEYS || '']
    .join(',')
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key.length >= COMPANION_MIN_KEY_LENGTH);
  return [...new Set(raw)];
}

export function isCompanionConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return companionDeviceKeys(env).length > 0;
}

/** Constant-time check of the X-Device-Key header against configured keys. */
export function verifyCompanionDeviceKey(
  provided: string | string[] | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const keys = companionDeviceKeys(env);
  if (keys.length === 0) return false;
  const candidate = (Array.isArray(provided) ? provided[0] || '' : provided || '').trim();
  if (!candidate) return false;
  const candidateHash = crypto.createHash('sha256').update(candidate).digest();
  return keys.some((key) =>
    crypto.timingSafeEqual(candidateHash, crypto.createHash('sha256').update(key).digest())
  );
}

export function normalizeGroupName(name: string): string {
  return (name || '')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Optional allowlist COMPANION_GROUP_NAMES (comma-separated). When set,
 * only those groups are accepted — everything else the device hears is
 * dropped server-side too (defense in depth; the app also filters).
 */
export function isCompanionGroupAllowed(
  groupName: string,
  env: NodeJS.ProcessEnv = process.env,
  selectedGroups?: string[]
): boolean {
  // Groups selected by the owner in the dashboard are authoritative;
  // the env allowlist is only a fallback for older deployments.
  const selected = (selectedGroups || []).map(normalizeGroupName).filter(Boolean);
  const allowed = selected.length > 0
    ? selected
    : (env.COMPANION_GROUP_NAMES || '')
        .split(',')
        .map(normalizeGroupName)
        .filter(Boolean);
  if (allowed.length === 0) return true;
  return allowed.includes(normalizeGroupName(groupName));
}

/**
 * Group chatter must not become pending imports or supervisor alerts.
 * A message is report-shaped when it carries a work-order marker, or a
 * location label together with a type/time marker, or an explicit
 * register command. Incomplete-but-report-shaped messages still flow
 * through and land in review with a failure alert, as intended.
 */
export function looksLikeReportMessage(rawText: string): boolean {
  const text = (rawText || '').trim();
  if (!text) return false;
  if (/(?:أمر العمل|امر العمل|رقم البلاغ|بلاغ رقم|work\s*order)/i.test(text)) return true;
  if (/\b(?:WO|CCB)[-\s]?\d{3,}\b/i.test(text)) return true;
  if (/^\s*(?:سجّ?ل\s+بلاغ|تسجيل\s+بلاغ)/.test(text)) return true;
  // Flowmeter commands from a group are never executed (unverified
  // sender) but must reach review + supervisor alert, not be dropped.
  if (/فلوميتر/.test(text) && /(?:قبل|بعد)\s*[:：-]?\s*\d/.test(text)) return true;
  const hasLocation = /(?:الموقع|المنطقة|الحي|القرية|المدينة|المكان)\s*[:：-]/.test(text);
  const hasTypeOrTime =
    /(?:نوع البلاغ|النوع|التصنيف|وقت الاستلام|وقت الإسناد|الاستلام|الإسناد)\s*[:：-]/.test(text) ||
    /(?:تسرب|تسريب|انسداد|طفح|ضعف مياه|ضعف المياه|انقطاع مياه|عداد|حفرية)/.test(text);
  return hasLocation && hasTypeOrTime;
}

export function sanitizeCompanionMessage(raw: unknown): CompanionMessage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  const text = sanitizeTextField(m.text, 4000);
  if (!text) return null;
  const groupName = sanitizeTextField(m.groupName, 120);
  const senderName = sanitizeTextField(m.senderName, 100);
  const postedAtRaw = typeof m.postedAt === 'string' ? m.postedAt : '';
  const postedAt =
    postedAtRaw && !Number.isNaN(Date.parse(postedAtRaw))
      ? new Date(postedAtRaw).toISOString()
      : undefined;
  const providedId = sanitizeTextField(m.messageId, 128);
  // Deterministic id when the app cannot supply one: identical
  // notification re-deliveries (Android re-posts summaries) dedupe here.
  const messageId =
    providedId ||
    `cmp_${crypto
      .createHash('sha256')
      .update(`${groupName}|${senderName}|${postedAt || ''}|${text}`)
      .digest('hex')
      .slice(0, 32)}`;
  return { messageId, groupName, senderName, text, ...(postedAt ? { postedAt } : {}) };
}

/** Accepts a single message object or { messages: [...] } (offline queue flush). */
export function parseCompanionPayload(body: unknown): CompanionMessage[] {
  const root = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const list = Array.isArray(root.messages) ? root.messages : [root];
  return list
    .slice(0, COMPANION_MAX_BATCH)
    .map(sanitizeCompanionMessage)
    .filter((message): message is CompanionMessage => Boolean(message));
}
