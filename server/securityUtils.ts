import path from 'node:path';
import crypto from 'node:crypto';
import {
  atomicWriteJsonSync,
  readJsonWithBackupFallback,
} from './persistentJsonStore.js';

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
          // Fail closed for new keys rather than evicting an active bucket,
          // which would let an attacker reset another identity's limit.
          return false;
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
  ttlMs?: number;
  isOwner?: boolean;
}

export interface OwnerSessionInfo {
  email: string;
  createdAt: string;
  expiresAt: string;
  ttlMs: number;
  isContinuous: boolean;
  isOwner: boolean;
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
  const defaultTtlMs =
    typeof options?.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs > 0
      ? Math.trunc(options.ttlMs)
      : 0;
  const signingSecret = options?.signingSecret?.trim() || '';
  let sessions: StoredOwnerSessionHash[] = [];
  // Signed (sess_v2) tokens are self-verifying so a continuous dashboard
  // session survives a container restart that loses sessions.json, as long
  // as the signing secret is stable. Revocations are persisted separately
  // (hashes only) so a revoked signed token stays revoked after restarts.
  const revokedFilePath = persistFilePath
    ? persistFilePath.endsWith('.json')
      ? `${persistFilePath.slice(0, -'.json'.length)}.revoked.json`
      : `${persistFilePath}.revoked.json`
    : undefined;
  let revokedHashes = new Set<string>();
  const loadRevoked = () => {
    if (!revokedFilePath) return;
    try {
      const { data } = readJsonWithBackupFallback<unknown>(revokedFilePath);
      if (Array.isArray(data)) {
        revokedHashes = new Set(
          data.filter((x): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/i.test(x))
        );
      }
    } catch { /* ignore */ }
  };
  const saveRevoked = () => {
    if (!revokedFilePath) return;
    try {
      atomicWriteJsonSync(revokedFilePath, [...revokedHashes].slice(-5000), { mode: 0o600 });
    } catch { /* ignore */ }
  };
  interface SignedClaims { v: 2; email: string; iat: number; exp: number; ttlMs: number; isOwner: boolean; jti: string }
  const signClaims = (claims: SignedClaims): string => {
    const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', signingSecret).update(`sess_v2.${payload}`, 'utf8').digest('base64url');
    return `sess_v2.${payload}.${sig}`;
  };
  const verifySignedToken = (token: string): SignedClaims | null => {
    if (!signingSecret || !token.startsWith('sess_v2.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
    const expected = crypto.createHmac('sha256', signingSecret).update(`sess_v2.${parts[1]}`, 'utf8').digest('base64url');
    const a = Buffer.from(parts[2], 'utf8'); const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Partial<SignedClaims>;
      if (c.v !== 2 || typeof c.email !== 'string' || !c.email.includes('@') ||
          typeof c.iat !== 'number' || typeof c.exp !== 'number' ||
          typeof c.ttlMs !== 'number' || typeof c.jti !== 'string' || !c.jti) return null;
      return { v: 2, email: c.email.trim().toLowerCase(), iat: c.iat, exp: c.exp,
               ttlMs: Math.max(0, Math.trunc(c.ttlMs)), isOwner: c.isOwner === true, jti: c.jti };
    } catch { return null; }
  };
  const isRevoked = (token: string): boolean =>
    revokedHashes.has(hashSessionToken(token, signingSecret)) ||
    revokedHashes.has(hashSessionToken(token));

  const isEntryContinuous = (entry: StoredOwnerSessionHash): boolean =>
    entry.ttlMs === 0 || (entry.ttlMs === undefined && entry.expiresAt === NON_EXPIRING_SESSION_ISO);

  const pruneExpired = (nowMs: number = Date.now()): boolean => {
    const prevLen = sessions.length;
    sessions = sessions.filter((entry) => {
      if (isEntryContinuous(entry)) return true;
      const expMs = Date.parse(entry.expiresAt);
      return Number.isFinite(expMs) && expMs > nowMs;
    });
    return sessions.length !== prevLen;
  };

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      const { data: parsed } = readJsonWithBackupFallback<unknown>(persistFilePath);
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
            const explicitEntryTtl =
              typeof item.ttlMs === 'number' && Number.isFinite(item.ttlMs) && item.ttlMs >= 0
                ? Math.trunc(item.ttlMs)
                : item.expiresAt === NON_EXPIRING_SESSION_ISO
                ? 0
                : defaultTtlMs;
            const expiresIso =
              explicitEntryTtl === 0
                ? NON_EXPIRING_SESSION_ISO
                : Number.isFinite(parsedExp)
                ? new Date(parsedExp).toISOString()
                : new Date(Date.parse(createdIso) + explicitEntryTtl).toISOString();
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
              ttlMs: explicitEntryTtl,
              isOwner: item.isOwner === true,
            };
          })
          .filter((entry) => isEntryContinuous(entry) || Date.parse(entry.expiresAt) > nowMs);
      }
    } catch {
      // ignore read failures
    }
  };

  // Per-email quotas protect the owner's continuous dashboard session from
  // being evicted by other accounts' logins. Continuous (stayDays=0)
  // sessions are never given a TTL here.
  const enforceSessionCaps = (protectedHash?: string) => {
    const quotaFor = (entry: StoredOwnerSessionHash) => (entry.isOwner ? 10 : 3);
    const byEmail = new Map<string, StoredOwnerSessionHash[]>();
    for (const entry of sessions) {
      const list = byEmail.get(entry.email) || [];
      list.push(entry);
      byEmail.set(entry.email, list);
    }
    const drop = new Set<string>();
    for (const list of byEmail.values()) {
      const quota = Math.max(...list.map(quotaFor));
      const excess = list.length - quota;
      if (excess > 0) {
        const sorted = [...list].sort(
          (a, b) =>
            Date.parse(a.lastSeenAt || a.createdAt) - Date.parse(b.lastSeenAt || b.createdAt)
        );
        for (const entry of sorted.slice(0, excess)) {
          if (entry.hash !== protectedHash) drop.add(entry.hash);
        }
      }
    }
    if (drop.size > 0) sessions = sessions.filter((e) => !drop.has(e.hash));
    while (sessions.length > maxSessions) {
      const idx = sessions.findIndex((e) => !e.isOwner && e.hash !== protectedHash);
      if (idx === -1) break;
      sessions.splice(idx, 1);
    }
  };

  const saveToDisk = () => {
    if (!persistFilePath) return;
    try {
      enforceSessionCaps();
      atomicWriteJsonSync(persistFilePath, sessions, { mode: 0o600 });
    } catch {
      // ignore persistence failures
    }
  };

  loadFromDisk();
  loadRevoked();
  enforceSessionCaps();

  const createSession = (email: string, createOpts?: { ttlMs?: number; isOwner?: boolean }): string => {
    const nowMs = Date.now();
    pruneExpired(nowMs);
    const effectiveTtl =
      typeof createOpts?.ttlMs === 'number' && Number.isFinite(createOpts.ttlMs) && createOpts.ttlMs >= 0
        ? Math.trunc(createOpts.ttlMs)
        : defaultTtlMs;
    const isOwner = email === 'youssef.i.ahmed.dev@gmail.com' || createOpts?.isOwner === true;
    const token = signingSecret
      ? signClaims({
          v: 2,
          email: email.trim().toLowerCase(),
          iat: nowMs,
          exp: effectiveTtl === 0 ? 0 : nowMs + effectiveTtl,
          ttlMs: effectiveTtl,
          isOwner,
          jti: crypto.randomBytes(16).toString('hex'),
        })
      : `sess_${crypto.randomBytes(32).toString('hex')}`;
    const hash = hashSessionToken(token, signingSecret);
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt =
      effectiveTtl === 0
        ? NON_EXPIRING_SESSION_ISO
        : new Date(nowMs + effectiveTtl).toISOString();
    sessions.push({
      hash,
      email: email.trim().toLowerCase(),
      createdAt: nowIso,
      expiresAt,
      lastSeenAt: nowIso,
      ttlMs: effectiveTtl,
      isOwner,
    });
    enforceSessionCaps(hash);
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

  const findSessionEntry = (token: string): StoredOwnerSessionHash | null => {
    if (!token || token.length < 16) return null;
    const candidates = getTokenCandidateHashes(token);
    for (const entry of sessions) {
      const storedBuf = Buffer.from(entry.hash, 'utf8');
      const matches = candidates.some(
        (cand) => storedBuf.length === cand.length && crypto.timingSafeEqual(storedBuf, cand)
      );
      if (matches) return entry;
    }
    return null;
  };

  const toSessionInfo = (entry: StoredOwnerSessionHash): OwnerSessionInfo => {
    const continuous = isEntryContinuous(entry);
    const effectiveTtl = continuous
      ? 0
      : typeof entry.ttlMs === 'number' && entry.ttlMs > 0
      ? entry.ttlMs
      : defaultTtlMs;
    return {
      email: entry.email,
      createdAt: entry.createdAt,
      expiresAt: continuous ? NON_EXPIRING_SESSION_ISO : entry.expiresAt,
      ttlMs: effectiveTtl,
      isContinuous: continuous,
      isOwner: entry.isOwner === true,
    };
  };

  const getSession = (token: string, opts?: { touch?: boolean; nowMs?: number }): OwnerSessionInfo | null => {
    if (!token || token.length < 16) return null;
    const nowMs = opts?.nowMs ?? Date.now();
    if (pruneExpired(nowMs)) {
      saveToDisk();
    }
    if (isRevoked(token)) return null;
    const entry = findSessionEntry(token);
    if (!entry) {
      const claims = verifySignedToken(token);
      if (!claims) return null;
      if (claims.ttlMs > 0 && claims.exp <= nowMs) return null;
      return {
        email: claims.email,
        createdAt: new Date(claims.iat).toISOString(),
        expiresAt: claims.ttlMs === 0 ? NON_EXPIRING_SESSION_ISO : new Date(claims.exp).toISOString(),
        ttlMs: claims.ttlMs,
        isContinuous: claims.ttlMs === 0,
        isOwner: claims.isOwner,
      };
    }

    if (!isEntryContinuous(entry)) {
      const expMs = Date.parse(entry.expiresAt);
      if (!Number.isFinite(expMs) || expMs <= nowMs) {
        pruneExpired(nowMs);
        saveToDisk();
        return null;
      }
      const entryTtl = entry.ttlMs && entry.ttlMs > 0 ? entry.ttlMs : defaultTtlMs;
      if (opts?.touch) {
        entry.lastSeenAt = new Date(nowMs).toISOString();
        if (entryTtl > 0 && expMs - nowMs < entryTtl * 0.75) {
          entry.expiresAt = new Date(nowMs + entryTtl).toISOString();
        }
        saveToDisk();
      }
    } else if (opts?.touch) {
      entry.lastSeenAt = new Date(nowMs).toISOString();
      entry.expiresAt = NON_EXPIRING_SESSION_ISO;
      entry.ttlMs = 0;
      saveToDisk();
    }

    return toSessionInfo(entry);
  };

  const updateSessionTtl = (token: string, nextTtlMs: number): OwnerSessionInfo | null => {
    const nowMs = Date.now();
    if (isRevoked(token)) return null;
    let entry = findSessionEntry(token);
    if (!entry) {
      const claims = verifySignedToken(token);
      if (!claims || (claims.ttlMs > 0 && claims.exp <= nowMs)) return null;
      entry = {
        hash: hashSessionToken(token, signingSecret),
        email: claims.email,
        createdAt: new Date(claims.iat).toISOString(),
        expiresAt: claims.ttlMs === 0 ? NON_EXPIRING_SESSION_ISO : new Date(claims.exp).toISOString(),
        lastSeenAt: new Date(nowMs).toISOString(),
        ttlMs: claims.ttlMs,
        isOwner: claims.isOwner,
      };
      sessions.push(entry);
    }
    if (!isEntryContinuous(entry)) {
      const expMs = Date.parse(entry.expiresAt);
      if (!Number.isFinite(expMs) || expMs <= nowMs) {
        pruneExpired(nowMs);
        saveToDisk();
        return null;
      }
    }
    const normalizedTtl =
      Number.isFinite(nextTtlMs) && nextTtlMs > 0 ? Math.trunc(nextTtlMs) : 0;
    entry.ttlMs = normalizedTtl;
    entry.lastSeenAt = new Date(nowMs).toISOString();
    entry.expiresAt =
      normalizedTtl === 0
        ? NON_EXPIRING_SESSION_ISO
        : new Date(nowMs + normalizedTtl).toISOString();
    saveToDisk();
    return toSessionInfo(entry);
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
    const wasSigned = Boolean(verifySignedToken(token));
    if (wasSigned) {
      revokedHashes.add(hashSessionToken(token, signingSecret));
      saveRevoked();
    }
    if (sessions.length !== prevLen) {
      saveToDisk();
      return true;
    }
    return wasSigned;
  };

  const rotateSession = (
    oldToken: string
  ): (OwnerSessionInfo & { token: string }) | null => {
    const current = getSession(oldToken);
    if (!current) return null;
    revokeSession(oldToken);
    const nextToken = createSession(current.email, { ttlMs: current.ttlMs });
    const nextInfo = getSession(nextToken);
    if (!nextInfo) return null;
    return {
      token: nextToken,
      ...nextInfo,
    };
  };

  return {
    createSession,
    getSession,
    updateSessionTtl,
    revokeSession,
    rotateSession,
    size: () => {
      pruneExpired();
      return sessions.length;
    },
  };
}

export interface OperatorSessionClaims {
  v: 2;
  sub: string;
  dev: string;
  /** Approval epoch at issuance; suspension/rebind bumps it and revokes. */
  av: number;
  iat: number;
  exp: number;
}

const DEFAULT_OPERATOR_TOKEN_TTL_MS = 30 * 86_400_000;

export function issueOperatorSessionToken(params: {
  canonicalKey: string;
  deviceId: string;
  approvalEpoch?: number;
  signingSecret: string;
  ttlMs?: number;
  nowMs?: number;
}): { token: string; expiresAt: string; claims: OperatorSessionClaims } {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs =
    typeof params.ttlMs === 'number' && Number.isFinite(params.ttlMs) && params.ttlMs > 0
      ? Math.trunc(params.ttlMs)
      : DEFAULT_OPERATOR_TOKEN_TTL_MS;
  const claims: OperatorSessionClaims = {
    v: 2,
    sub: sanitizeTextField(params.canonicalKey, 80) || 'unknown_user',
    dev: sanitizeTextField(params.deviceId, 64) || 'unknown_device',
    av:
      typeof params.approvalEpoch === 'number' && Number.isFinite(params.approvalEpoch)
        ? Math.max(0, Math.trunc(params.approvalEpoch))
        : 0,
    iat: nowMs,
    exp: nowMs + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', params.signingSecret)
    .update(`op1.${payloadB64}`, 'utf8')
    .digest('base64url');
  return {
    token: `op1.${payloadB64}.${sigB64}`,
    expiresAt: new Date(claims.exp).toISOString(),
    claims,
  };
}

export function verifyOperatorSessionToken(
  token: unknown,
  signingSecret: string,
  nowMs: number = Date.now()
): OperatorSessionClaims | null {
  if (typeof token !== 'string' || !signingSecret) return null;
  const trimmed = token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'op1' || !parts[1] || !parts[2]) return null;

  const expectedSigB64 = crypto
    .createHmac('sha256', signingSecret)
    .update(`op1.${parts[1]}`, 'utf8')
    .digest('base64url');

  const actualBuf = Buffer.from(parts[2], 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const rawJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const parsed = JSON.parse(rawJson) as Partial<OperatorSessionClaims>;
    if (
      !parsed ||
      parsed.v !== 2 ||
      typeof parsed.sub !== 'string' ||
      !parsed.sub ||
      parsed.sub === 'unknown_user' ||
      typeof parsed.dev !== 'string' ||
      !parsed.dev ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= nowMs
    ) {
      return null;
    }
    return {
      v: 2,
      sub: sanitizeTextField(parsed.sub, 80),
      dev: sanitizeTextField(parsed.dev, 64),
      av:
        typeof parsed.av === 'number' && Number.isFinite(parsed.av)
          ? Math.max(0, Math.trunc(parsed.av))
          : -1,
      iat: typeof parsed.iat === 'number' && Number.isFinite(parsed.iat) ? parsed.iat : 0,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function buildContentSecurityPolicy(options?: { isProduction?: boolean }): string {
  const isProd = Boolean(options?.isProduction);
  // 'wasm-unsafe-eval' is REQUIRED for on-device OCR (PaddleOCR/ONNX
  // Runtime Web + Tesseract core compile WebAssembly in the browser).
  // Without it production CSP silently blocked both engines and no
  // meter number could be read at all (Youssef 2026-12-18). It does
  // not allow JS eval. jsdelivr/tessdata are the free Tesseract CDN
  // fallback when self-hosted OCR assets are unreachable.
  const scriptSrc = isProd
    ? "script-src 'self' 'wasm-unsafe-eval' https://apis.google.com https://www.gstatic.com https://cdn.jsdelivr.net"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://apis.google.com https://www.gstatic.com https://cdn.jsdelivr.net";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://*.run.app https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.github.com https://raw.githubusercontent.com https://backend.composio.dev https://cdn.jsdelivr.net https://tessdata.projectnaptha.com https://huggingface.co https://*.hf.co https://nominatim.openstreetmap.org ws: wss:",
    "frame-ancestors 'self' https://aistudio.google.com",
    "worker-src 'self' blob: https://cdn.jsdelivr.net",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

