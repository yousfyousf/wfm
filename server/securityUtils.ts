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

export function parseCookieValue(cookieHeader: unknown, name: string): string {
  if (typeof cookieHeader !== 'string' || !cookieHeader || !name) return '';
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const rawVal = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return '';
}

export function hasValidCsrfGuard(params: {
  method: string;
  authSource: 'bearer' | 'cookie' | 'none';
  xRequestedWith?: unknown;
  origin?: unknown;
  isAllowedOrigin?: (origin: string) => boolean;
}): boolean {
  const m = String(params.method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return true;
  if (params.authSource !== 'cookie') return true;
  const xrw = typeof params.xRequestedWith === 'string' ? params.xRequestedWith.trim().toLowerCase() : '';
  if (xrw === 'xmlhttprequest') {
    if (typeof params.origin === 'string' && params.origin && params.isAllowedOrigin) {
      return params.isAllowedOrigin(params.origin);
    }
    return true;
  }
  return false;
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
  expiresAt: string;
  lastSeenAt?: string;
}

const NON_EXPIRING_SESSION_ISO = '2099-12-31T23:59:59.000Z';

function hashSessionToken(token: string, signingSecret?: string): string {
  if (signingSecret && signingSecret.trim()) {
    return crypto.createHmac('sha256', signingSecret).update(token, 'utf8').digest('hex');
  }
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createOwnerSessionStore(options?: {
  persistFilePath?: string;
  maxSessions?: number;
  ttlMs?: number;
  signingSecret?: string;
}) {
  const persistFilePath = options?.persistFilePath;
  const maxSessions = options?.maxSessions ?? 50;
  const hasExplicitTtl = typeof options?.ttlMs === 'number' && options.ttlMs > 0;
  const ttlMs = hasExplicitTtl ? (options!.ttlMs as number) : 0;
  const signingSecret = options?.signingSecret?.trim() || '';
  let sessions: StoredOwnerSessionHash[] = [];

  const pruneExpired = (nowMs: number = Date.now()): boolean => {
    if (!hasExplicitTtl) return false;
    const prevLen = sessions.length;
    sessions = sessions.filter((entry) => {
      const expMs = Date.parse(entry.expiresAt);
      return Number.isFinite(expMs) && expMs > nowMs;
    });
    return sessions.length !== prevLen;
  };

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      if (!fs.existsSync(persistFilePath)) return;
      const raw = fs.readFileSync(persistFilePath, 'utf-8');
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const nowMs = Date.now();
        sessions = parsed
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(
                item &&
                  typeof item === 'object' &&
                  typeof (item as Record<string, unknown>).hash === 'string' &&
                  /^[0-9a-f]{64}$/i.test(String((item as Record<string, unknown>).hash)) &&
                  typeof (item as Record<string, unknown>).email === 'string'
              )
          )
          .map((item) => {
            const createdIso =
              typeof item.createdAt === 'string' && !Number.isNaN(Date.parse(item.createdAt))
                ? new Date(item.createdAt).toISOString()
                : new Date(nowMs).toISOString();
            const parsedExp =
              typeof item.expiresAt === 'string' ? Date.parse(item.expiresAt) : NaN;
            const expiresIso = hasExplicitTtl
              ? Number.isFinite(parsedExp)
                ? new Date(parsedExp).toISOString()
                : new Date(Date.parse(createdIso) + ttlMs).toISOString()
              : NON_EXPIRING_SESSION_ISO;
            const lastSeenIso =
              typeof item.lastSeenAt === 'string' && !Number.isNaN(Date.parse(item.lastSeenAt))
                ? new Date(item.lastSeenAt).toISOString()
                : createdIso;
            return {
              hash: String(item.hash),
              email: String(item.email).trim().toLowerCase(),
              createdAt: createdIso,
              expiresAt: expiresIso,
              lastSeenAt: lastSeenIso,
            };
          })
          .filter((entry) => !hasExplicitTtl || Date.parse(entry.expiresAt) > nowMs)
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
    const nowMs = Date.now();
    pruneExpired(nowMs);
    const token = `sess_${crypto.randomBytes(32).toString('hex')}`;
    const hash = hashSessionToken(token, signingSecret);
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = hasExplicitTtl
      ? new Date(nowMs + ttlMs).toISOString()
      : NON_EXPIRING_SESSION_ISO;
    sessions.push({
      hash,
      email: email.trim().toLowerCase(),
      createdAt: nowIso,
      expiresAt,
      lastSeenAt: nowIso,
    });
    if (sessions.length > maxSessions) {
      sessions = sessions.slice(-maxSessions);
    }
    saveToDisk();
    return token;
  };

  const getTokenCandidateHashes = (token: string): Buffer[] => {
    const out = [Buffer.from(hashSessionToken(token, signingSecret), 'utf8')];
    if (signingSecret) {
      out.push(Buffer.from(hashSessionToken(token), 'utf8'));
    }
    return out;
  };

  const getSession = (
    token: string,
    opts?: { touch?: boolean }
  ): { email: string; createdAt: string; expiresAt: string } | null => {
    if (!token || token.length < 16) return null;
    const nowMs = Date.now();
    if (pruneExpired(nowMs)) {
      saveToDisk();
    }
    const candidates = getTokenCandidateHashes(token);
    for (const entry of sessions) {
      const storedBuf = Buffer.from(entry.hash, 'utf8');
      const matches = candidates.some(
        (cand) => storedBuf.length === cand.length && crypto.timingSafeEqual(storedBuf, cand)
      );
      if (matches) {
        if (hasExplicitTtl) {
          const expMs = Date.parse(entry.expiresAt);
          if (!Number.isFinite(expMs) || expMs <= nowMs) {
            pruneExpired(nowMs);
            saveToDisk();
            return null;
          }
          if (opts?.touch) {
            entry.lastSeenAt = new Date(nowMs).toISOString();
            if (expMs - nowMs < ttlMs / 2) {
              entry.expiresAt = new Date(nowMs + ttlMs).toISOString();
            }
            saveToDisk();
          }
        } else if (opts?.touch) {
          entry.lastSeenAt = new Date(nowMs).toISOString();
          entry.expiresAt = NON_EXPIRING_SESSION_ISO;
          saveToDisk();
        }
        return { email: entry.email, createdAt: entry.createdAt, expiresAt: entry.expiresAt };
      }
    }
    return null;
  };

  const revokeSession = (token: string): boolean => {
    if (!token) return false;
    const candidates = getTokenCandidateHashes(token);
    const prevLen = sessions.length;
    sessions = sessions.filter((entry) => {
      const storedBuf = Buffer.from(entry.hash, 'utf8');
      return !candidates.some(
        (cand) => storedBuf.length === cand.length && crypto.timingSafeEqual(storedBuf, cand)
      );
    });
    if (sessions.length !== prevLen) {
      saveToDisk();
      return true;
    }
    return false;
  };

  const rotateSession = (
    oldToken: string
  ): { token: string; email: string; createdAt: string; expiresAt: string } | null => {
    const current = getSession(oldToken);
    if (!current) return null;
    revokeSession(oldToken);
    const nextToken = createSession(current.email);
    const nextInfo = getSession(nextToken);
    if (!nextInfo) return null;
    return {
      token: nextToken,
      email: nextInfo.email,
      createdAt: nextInfo.createdAt,
      expiresAt: nextInfo.expiresAt,
    };
  };

  return {
    createSession,
    getSession,
    revokeSession,
    rotateSession,
    size: () => {
      pruneExpired();
      return sessions.length;
    },
  };
}
