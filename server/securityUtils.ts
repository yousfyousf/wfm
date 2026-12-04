import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizeTextField(raw: unknown, maxLen: number = 300): string {
  if (typeof raw !== 'string') {
    if (raw === undefined || raw === null) return '';
    if (typeof raw === 'number' || typeof raw === 'boolean') {
      return String(raw).slice(0, maxLen);
    }
    return '';
  }
  return raw.replace(CONTROL_CHARS_RE, '').trim().slice(0, maxLen);
}

export function sanitizePhoneField(raw: unknown, maxLen: number = 30): string {
  const text = sanitizeTextField(raw, maxLen);
  if (!text) return '';
  // Strip MMI / USSD characters (*, #, ;) and non-phone symbols to prevent dialer URI injection
  return text.replace(/[^+\d\s()-]/g, '').trim().slice(0, maxLen);
}

export function sanitizeAttachmentFilename(
  raw: string,
  fallback: string = 'download.bin'
): string {
  const base = path.basename(String(raw || '')).replace(/["'\r\n\\/:*?<>|\u0000-\u001F\u007F]/g, '_');
  const trimmed = base.replace(/^\.+/, '').trim();
  return trimmed || fallback;
}

export function isLoopbackSocketRequest(params: {
  remoteAddress?: string | null;
  xForwardedFor?: unknown;
  xForwardedHost?: unknown;
  forwarded?: unknown;
}): boolean {
  // Never treat proxy-forwarded requests as local loopback even if Host/X-Forwarded-Host claims localhost
  if (params.xForwardedFor || params.xForwardedHost || params.forwarded) {
    return false;
  }
  const addr = String(params.remoteAddress || '')
    .trim()
    .toLowerCase();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function isStrictSixDigitOtp(code: unknown): code is string {
  return typeof code === 'string' && /^\d{6}$/.test(code.trim());
}

export function extractBearerToken(authHeader: unknown): string {
  if (typeof authHeader !== 'string') return '';
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

export interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(maxKeys: number = 10_000) {
  const buckets = new Map<string, RateLimitBucket>();

  const takeSlot = (
    key: string,
    maxAttempts: number,
    windowMs: number,
    now: number = Date.now()
  ): boolean => {
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (buckets.size >= maxKeys) {
        for (const [k, v] of buckets) {
          if (v.resetAt <= now) buckets.delete(k);
        }
        if (buckets.size >= maxKeys) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) buckets.delete(oldestKey);
        }
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= maxAttempts;
  };

  return {
    takeSlot,
    size: () => buckets.size,
  };
}

interface StoredOwnerSessionHash {
  hash: string;
  email: string;
  createdAt: string;
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createOwnerSessionStore(options?: {
  persistFilePath?: string;
  maxSessions?: number;
}) {
  const persistFilePath = options?.persistFilePath;
  const maxSessions = options?.maxSessions ?? 50;
  let sessions: StoredOwnerSessionHash[] = [];

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      if (!fs.existsSync(persistFilePath)) return;
      const raw = fs.readFileSync(persistFilePath, 'utf-8');
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        sessions = parsed
          .filter(
            (item): item is StoredOwnerSessionHash =>
              Boolean(
                item &&
                  typeof item === 'object' &&
                  typeof (item as StoredOwnerSessionHash).hash === 'string' &&
                  /^[0-9a-f]{64}$/i.test((item as StoredOwnerSessionHash).hash) &&
                  typeof (item as StoredOwnerSessionHash).email === 'string'
              )
          )
          .slice(-maxSessions);
      }
    } catch {
      // ignore read failures
    }
  };

  const saveToDisk = () => {
    if (!persistFilePath) return;
    try {
      fs.mkdirSync(path.dirname(persistFilePath), { recursive: true });
      fs.writeFileSync(
        persistFilePath,
        JSON.stringify(sessions.slice(-maxSessions), null, 2),
        'utf-8'
      );
    } catch {
      // ignore persistence failures
    }
  };

  loadFromDisk();

  const createSession = (email: string): string => {
    const token = `sess_${crypto.randomBytes(32).toString('hex')}`;
    const hash = hashSessionToken(token);
    sessions.push({
      hash,
      email: email.trim().toLowerCase(),
      createdAt: new Date().toISOString(),
    });
    if (sessions.length > maxSessions) {
      sessions = sessions.slice(-maxSessions);
    }
    saveToDisk();
    return token;
  };

  const getSession = (token: string): { email: string; createdAt: string } | null => {
    if (!token || token.length < 16) return null;
    const candidateBuf = Buffer.from(hashSessionToken(token), 'utf8');
    for (const entry of sessions) {
      const storedBuf = Buffer.from(entry.hash, 'utf8');
      if (
        storedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(storedBuf, candidateBuf)
      ) {
        return { email: entry.email, createdAt: entry.createdAt };
      }
    }
    return null;
  };

  const revokeSession = (token: string): boolean => {
    if (!token) return false;
    const candidateBuf = Buffer.from(hashSessionToken(token), 'utf8');
    const prevLen = sessions.length;
    sessions = sessions.filter((entry) => {
      const storedBuf = Buffer.from(entry.hash, 'utf8');
      return !(
        storedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(storedBuf, candidateBuf)
      );
    });
    if (sessions.length !== prevLen) {
      saveToDisk();
      return true;
    }
    return false;
  };

  return {
    createSession,
    getSession,
    revokeSession,
    size: () => sessions.length,
  };
}

