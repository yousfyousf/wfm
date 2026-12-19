/**
 * برنامج حماية داخل الداشبورد: يراقب طلبات API ويكشف مؤشرات هجوم
 * (محاولات دخول فاشلة مكثفة، مسح مسارات، تجاوز حدود، حمولات ضخمة،
 * فشل توقيع ويبهوك) ويعرض للمالك مستوى تهديد ونتائج عربية واضحة.
 * ذاكرة محدودة فقط: لا يُحفظ أي سر أو جسم طلب، والعناوين مقنّعة.
 */
export type SecurityEventKind =
  | 'auth_failure'
  | 'forbidden'
  | 'rate_limited'
  | 'not_found'
  | 'payload_too_large'
  | 'webhook_rejected'
  | 'server_error';

export interface SecurityEvent {
  kind: SecurityEventKind;
  /** نوع المحاولة بالعربي/الإنجليزي مشتق من المسار (دخول، OTP، مزامنة…) */
  attemptAr: string;
  attemptEn: string;
  path: string;
  method: string;
  status: number;
  /** Full IP — exposed ONLY through the owner-authenticated dashboard endpoint. */
  ip: string;
  ipMasked: string;
  /** ISO country code from platform geo headers / free lookup; null = غير معروف. */
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  at: string;
}

export interface SecuritySource {
  ip: string;
  ipMasked: string;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  count: number;
  kinds: Partial<Record<SecurityEventKind, number>>;
  attempts: string[];
  firstAt: string;
  lastAt: string;
}

export interface SecurityCountry {
  countryCode: string | null;
  countryName: string | null;
  count: number;
  sources: number;
  lastAt: string;
}

export interface SecurityFinding {
  level: 'low' | 'medium' | 'high';
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  count: number;
}

export interface BannedIp {
  ip: string;
  ipMasked: string;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  attacks: number;
  bannedAt: string;
  expiresAt: string;
  reasonAr: string;
}

export interface SecurityStatus {
  bannedIps: BannedIp[];
  threatLevel: 'none' | 'low' | 'medium' | 'high';
  windowMinutes: number;
  counts: Record<SecurityEventKind, number>;
  totalSuspicious: number;
  distinctIps: number;
  findings: SecurityFinding[];
  recentEvents: SecurityEvent[];
  /** Grouped by source IP over all retained events (owner-only view). */
  sources: SecuritySource[];
  /** Grouped by country over all retained events; null country = غير معروف. */
  countries: SecurityCountry[];
  retainedEvents: number;
  checkedAt: string;
}

/** Human attempt type from the request path — never from body/credentials. */
export function attemptTypeForPath(path: string): { ar: string; en: string } {
  const p = (path || '').toLowerCase();
  if (p.includes('otp')) return { ar: 'رمز تحقق OTP', en: 'OTP code' };
  if (p.includes('dashboard/login') || p.includes('dashboard/session') || p.includes('/login'))
    return { ar: 'تسجيل دخول الداشبورد', en: 'Dashboard login' };
  if (p.includes('sync')) return { ar: 'مزامنة', en: 'Sync' };
  if (p.includes('webhook')) return { ar: 'ويبهوك', en: 'Webhook' };
  if (p.includes('dashboard')) return { ar: 'وصول للداشبورد', en: 'Dashboard access' };
  if (p.includes('auth') || p.includes('session') || p.includes('token'))
    return { ar: 'مصادقة/جلسة', en: 'Auth/session' };
  return { ar: 'طلب API مشبوه', en: 'Suspicious API request' };
}

const COUNTRY_HEADERS = [
  'cf-ipcountry',
  'x-vercel-ip-country',
  'x-appengine-country',
  'cloudfront-viewer-country',
  'x-country-code',
  'x-geo-country',
];
const CITY_HEADERS = ['x-vercel-ip-city', 'x-appengine-city', 'cloudfront-viewer-city', 'x-geo-city'];

/** Country/city from platform geo headers when present; never invented. */
export function geoFromHeaders(
  headers: Record<string, string | string[] | undefined> | undefined
): { countryCode: string | null; city: string | null } {
  if (!headers) return { countryCode: null, city: null };
  const get = (names: string[]) => {
    for (const n of names) {
      const v = headers[n];
      const val = (Array.isArray(v) ? v[0] : v || '').trim();
      if (val && val.toUpperCase() !== 'XX' && val.toUpperCase() !== 'T1') return val;
    }
    return null;
  };
  const cc = get(COUNTRY_HEADERS);
  let city = get(CITY_HEADERS);
  if (city) { try { city = decodeURIComponent(city); } catch { /* keep raw */ } }
  return {
    countryCode: cc && /^[A-Za-z]{2}$/.test(cc) ? cc.toUpperCase() : null,
    city: city ? city.slice(0, 80) : null,
  };
}

export function countryNameAr(code: string | null): string | null {
  if (!code) return null;
  try {
    return new Intl.DisplayNames(['ar'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

function isPublicIp(ip: string): boolean {
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false;
    if (a >= 224) return false;
    return true;
  }
  if (ip.includes(':')) {
    const low = ip.toLowerCase();
    return !(low === '::1' || low.startsWith('fe80') || low.startsWith('fc') || low.startsWith('fd'));
  }
  return false;
}

const MAX_EVENTS = 2000;
const WINDOW_MS = 15 * 60 * 1000;

export function maskIp(ip: string): string {
  const clean = String(ip || 'unknown').trim();
  const v4 = clean.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}.x.x`;
  if (clean.includes(':')) return `${clean.split(':').slice(0, 2).join(':')}:…`;
  return 'unknown';
}

export function classifySecurityEvent(
  method: string,
  path: string,
  status: number
): SecurityEventKind | null {
  const p = (path || '').toLowerCase();
  if (status === 429) return 'rate_limited';
  if (status === 413) return 'payload_too_large';
  if (status >= 500) return 'server_error';
  if ((status === 401 || status === 403) && p.includes('webhook')) return 'webhook_rejected';
  // Normal unauthenticated sessions (posts/feed/workspace probes before
  // approval, our own health checks) are NOT attacks and never counted
  // toward an IP ban. Only credential-guessing surfaces count.
  // Only true credential-guessing surfaces count. Ordinary dashboard
  // API polls answering 401/403 (expired/absent owner session) must
  // NEVER count: they banned Youssef's own IP from his dashboard
  // (2026-12-18). Dashboard login/OTP/password still count via
  // login/otp/password below.
  const credentialSurface =
    p.includes('login') || p.includes('otp') || p.includes('password') ||
    p.includes('sync-request');
  if (status === 401) return credentialSurface ? 'auth_failure' : null;
  if (status === 403) return credentialSurface ? 'forbidden' : null;
  // Workspace restore with no saved data yet is the client's normal
  // first-open probe — never count it as path scanning.
  if (p === '/api/workspace/restore') return null;
  if (status === 404 && p.startsWith('/api')) return 'not_found';
  void method;
  return null;
}

/**
 * Paths a banned IP may ALWAYS reach. The whole owner dashboard
 * (page + every /api/dashboard/* route, still behind owner auth and
 * rate limits) is exempt forever: Youssef bans attackers, never
 * himself (2026-12-18: /dashboard answered ip_banned to the owner).
 */
export function isBanExemptPath(path: string): boolean {
  const p = String(path || '');
  return (
    p === '/dashboard' ||
    p.startsWith('/dashboard/') ||
    p.startsWith('/api/dashboard/') ||
    p === '/api/version'
  );
}

export interface DailyWriteLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  dayKey: string;
}

/**
 * Per-device daily write cap (UTC day rollover). Protects free DB storage and
 * egress from spam loops on passwordless auto-sync accounts without blocking
 * normal field operators (default 1,500 writes/day/device).
 */
export function createDailyWriteLimiter(
  limit = 1500,
  now: () => number = Date.now
) {
  let activeDayKey = new Date(now()).toISOString().slice(0, 10);
  const counts = new Map<string, number>();

  const rollIfNeeded = () => {
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== activeDayKey) {
      activeDayKey = today;
      counts.clear();
    }
  };

  const consume = (deviceKey: string): DailyWriteLimitResult => {
    rollIfNeeded();
    const key = String(deviceKey || 'unknown').trim().slice(0, 128) || 'unknown';
    const current = counts.get(key) || 0;
    if (current >= limit) {
      return { allowed: false, count: current, limit, dayKey: activeDayKey };
    }
    const next = current + 1;
    counts.set(key, next);
    if (counts.size > 10_000) {
      const oldest = counts.keys().next().value;
      if (oldest !== undefined) counts.delete(oldest);
    }
    return { allowed: true, count: next, limit, dayKey: activeDayKey };
  };

  const getCount = (deviceKey: string): number => {
    rollIfNeeded();
    return counts.get(String(deviceKey || 'unknown').trim().slice(0, 128) || 'unknown') || 0;
  };

  return { consume, getCount, limit };
}

export function createSecurityMonitor(
  now: () => number = Date.now,
  options: {
    /** Injectable for tests; default: free no-key ipwho.is lookup, cached per IP. */
    lookupCountry?: (ip: string) => Promise<{ countryCode: string | null; city: string | null }>;
    /** Persisted bans loaded from durable storage or local disk on startup. */
    initialBans?: BannedIp[];
    /** Called whenever active bans change so callers can persist them. */
    onBansChanged?: (bans: BannedIp[]) => void;
  } = {}
) {
  const events: SecurityEvent[] = [];
  // Full-access IP ban (Youssef 2026-12-18): >=20 attack attempts in an
  // hour or >=50 in a day bans the IP for 7 days. Private/loopback and
  // unknown IPs are never banned, so Youssef/local checks stay safe;
  // the owner can unban manually from the dashboard at any time.
  const BAN_HOUR_LIMIT = 20;
  const BAN_DAY_LIMIT = 50;
  const BAN_MS = 7 * 24 * 60 * 60 * 1000;
  const ATTACK_KINDS = new Set<SecurityEventKind>([
    'auth_failure', 'forbidden', 'not_found', 'webhook_rejected',
    'payload_too_large', 'rate_limited',
  ]);
  const bans = new Map<string, BannedIp>();
  const exportBans = (): BannedIp[] =>
    [...bans.values()].filter((b) => Date.parse(b.expiresAt) > now());
  const notifyBansChanged = () => {
    if (!options.onBansChanged) return;
    try {
      options.onBansChanged(exportBans());
    } catch {
      // never break request flow on persistence error
    }
  };
  const importBans = (list: unknown): number => {
    if (!Array.isArray(list)) return 0;
    const t = now();
    let added = 0;
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const b = raw as Partial<BannedIp>;
      const ip = String(b.ip || '').trim().slice(0, 64);
      if (!ip || !isPublicIp(ip)) continue;
      if (!b.expiresAt || Date.parse(b.expiresAt) <= t) continue;
      const prev = bans.get(ip);
      if (prev && Date.parse(prev.expiresAt) >= Date.parse(b.expiresAt)) continue;
      bans.set(ip, {
        ip,
        ipMasked: String(b.ipMasked || maskIp(ip)),
        countryCode: typeof b.countryCode === 'string' ? b.countryCode : null,
        countryName: typeof b.countryName === 'string' ? b.countryName : null,
        city: typeof b.city === 'string' ? b.city : null,
        attacks: Number.isFinite(Number(b.attacks)) ? Number(b.attacks) : 0,
        bannedAt: typeof b.bannedAt === 'string' ? b.bannedAt : new Date(t).toISOString(),
        expiresAt: b.expiresAt,
        reasonAr: typeof b.reasonAr === 'string' ? b.reasonAr : 'حظر تلقائي',
      });
      added += 1;
    }
    return added;
  };
  if (options.initialBans?.length) {
    importBans(options.initialBans);
  }
  const isBannedIp = (ip: string): boolean => {
    const ban = bans.get(String(ip || '').trim());
    if (!ban) return false;
    if (Date.parse(ban.expiresAt) <= now()) {
      bans.delete(ban.ip);
      notifyBansChanged();
      return false;
    }
    return true;
  };
  const unbanIp = (ip: string): boolean => {
    const removed = bans.delete(String(ip || '').trim());
    if (removed) notifyBansChanged();
    return removed;
  };
  const maybeBan = (ev: SecurityEvent) => {
    if (!ATTACK_KINDS.has(ev.kind) || !isPublicIp(ev.ip) || isBannedIp(ev.ip)) return;
    const t = now();
    const mine = events.filter((e) => e.ip === ev.ip && ATTACK_KINDS.has(e.kind));
    const inHour = mine.filter((e) => Date.parse(e.at) >= t - 60 * 60 * 1000).length;
    const inDay = mine.filter((e) => Date.parse(e.at) >= t - 24 * 60 * 60 * 1000).length;
    if (inHour < BAN_HOUR_LIMIT && inDay < BAN_DAY_LIMIT) return;
    bans.set(ev.ip, {
      ip: ev.ip, ipMasked: ev.ipMasked,
      countryCode: ev.countryCode, countryName: ev.countryName, city: ev.city,
      attacks: Math.max(inHour, inDay),
      bannedAt: new Date(t).toISOString(),
      expiresAt: new Date(t + BAN_MS).toISOString(),
      reasonAr: inHour >= BAN_HOUR_LIMIT
        ? `${inHour} محاولة هجوم في ساعة`
        : `${inDay} محاولة هجوم في يوم`,
    });
    notifyBansChanged();
  };
  const geoCache = new Map<string, { countryCode: string | null; city: string | null }>();
  const geoPending = new Set<string>();

  const defaultLookup = async (ip: string) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      const r = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, { signal: ctrl.signal });
      if (!r.ok) return { countryCode: null, city: null };
      const d: any = await r.json();
      if (!d || d.success === false) return { countryCode: null, city: null };
      return {
        countryCode: typeof d.country_code === 'string' && /^[A-Za-z]{2}$/.test(d.country_code)
          ? d.country_code.toUpperCase() : null,
        city: typeof d.city === 'string' ? d.city.slice(0, 80) : null,
      };
    } catch {
      return { countryCode: null, city: null };
    } finally {
      clearTimeout(timer);
    }
  };
  const lookup = options.lookupCountry ?? defaultLookup;

  const enrichGeo = (ip: string) => {
    if (geoCache.has(ip) || geoPending.has(ip) || !isPublicIp(ip)) return;
    if (geoCache.size > 1000) geoCache.clear();
    geoPending.add(ip);
    lookup(ip)
      .then((g) => geoCache.set(ip, g))
      .catch(() => geoCache.set(ip, { countryCode: null, city: null }))
      .finally(() => geoPending.delete(ip));
  };

  const record = (input: {
    method: string;
    path: string;
    status: number;
    ip: string;
    headers?: Record<string, string | string[] | undefined>;
  }): SecurityEvent | null => {
    const kind = classifySecurityEvent(input.method, input.path, input.status);
    if (!kind) return null;
    const ip = String(input.ip || 'unknown').trim().slice(0, 64) || 'unknown';
    const headerGeo = geoFromHeaders(input.headers);
    if (headerGeo.countryCode && !geoCache.has(ip)) geoCache.set(ip, headerGeo);
    if (!headerGeo.countryCode) enrichGeo(ip);
    const attempt = attemptTypeForPath(input.path);
    const ev: SecurityEvent = {
      kind,
      attemptAr: attempt.ar,
      attemptEn: attempt.en,
      path: String(input.path || '').slice(0, 160),
      method: String(input.method || 'GET').slice(0, 10),
      status: input.status,
      ip,
      ipMasked: maskIp(ip),
      countryCode: headerGeo.countryCode,
      countryName: countryNameAr(headerGeo.countryCode),
      city: headerGeo.city,
      at: new Date(now()).toISOString(),
    };
    events.push(ev);
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
    maybeBan(ev);
    return ev;
  };

  /** Fill country/city from the lookup cache at read time (owner view). */
  const withGeo = (e: SecurityEvent): SecurityEvent => {
    if (e.countryCode) return e;
    const g = geoCache.get(e.ip);
    if (!g || !g.countryCode) return e;
    return { ...e, countryCode: g.countryCode, countryName: countryNameAr(g.countryCode), city: e.city ?? g.city };
  };

  const status = (): SecurityStatus => {
    const cutoff = now() - WINDOW_MS;
    const recent = events.filter((e) => Date.parse(e.at) >= cutoff);
    const counts: Record<SecurityEventKind, number> = {
      auth_failure: 0,
      forbidden: 0,
      rate_limited: 0,
      not_found: 0,
      payload_too_large: 0,
      webhook_rejected: 0,
      server_error: 0,
    };
    for (const e of recent) counts[e.kind] += 1;
    const distinctIps = new Set(recent.map((e) => e.ipMasked)).size;
    const distinct404Paths = new Set(
      recent.filter((e) => e.kind === 'not_found').map((e) => e.path)
    ).size;
    const findings: SecurityFinding[] = [];
    const add = (
      level: SecurityFinding['level'],
      count: number,
      titleAr: string,
      titleEn: string,
      detailAr: string,
      detailEn: string
    ) => findings.push({ level, count, titleAr, titleEn, detailAr, detailEn });

    if (counts.auth_failure >= 20)
      add('high', counts.auth_failure, 'محاولات دخول فاشلة مكثفة', 'Intense failed-login attempts',
        `${counts.auth_failure} محاولة دخول فاشلة في آخر 15 دقيقة — احتمال تخمين كلمة سر. الحدود والقفلات تعمل، راقب الحسابات.`,
        `${counts.auth_failure} failed logins in 15 minutes — possible password guessing. Rate limits/lockouts are active.`);
    else if (counts.auth_failure >= 8)
      add('medium', counts.auth_failure, 'محاولات دخول فاشلة متكررة', 'Repeated failed logins',
        `${counts.auth_failure} محاولة دخول فاشلة في آخر 15 دقيقة.`,
        `${counts.auth_failure} failed logins in the last 15 minutes.`);
    if (distinct404Paths >= 15)
      add('high', distinct404Paths, 'مسح مسارات (Scanning)', 'Path scanning',
        `طلبات على ${distinct404Paths} مساراً غير موجود — نمط مسح آلي بحثاً عن ثغرات.`,
        `Requests to ${distinct404Paths} unknown paths — automated vulnerability scanning pattern.`);
    else if (counts.not_found >= 20)
      add('medium', counts.not_found, 'طلبات مسارات غير موجودة كثيرة', 'Many unknown-path requests',
        `${counts.not_found} طلباً لمسارات غير موجودة في آخر 15 دقيقة.`,
        `${counts.not_found} unknown-path requests in the last 15 minutes.`);
    if (counts.rate_limited >= 10)
      add('medium', counts.rate_limited, 'تجاوز حدود الطلبات', 'Rate-limit hits',
        `${counts.rate_limited} طلباً أوقفته حدود المعدل — إغراق محتمل تم صدّه.`,
        `${counts.rate_limited} requests stopped by rate limits — possible flooding, blocked.`);
    if (counts.webhook_rejected >= 5)
      add('high', counts.webhook_rejected, 'ويبهوك مرفوض متكرر', 'Repeated rejected webhooks',
        `${counts.webhook_rejected} ويبهوك بتوقيع/سر غير صحيح — محاولة انتحال محتملة تم رفضها.`,
        `${counts.webhook_rejected} webhooks with invalid signature/secret — possible spoofing, rejected.`);
    if (counts.payload_too_large >= 5)
      add('medium', counts.payload_too_large, 'حمولات ضخمة مرفوضة', 'Oversized payloads rejected',
        `${counts.payload_too_large} طلباً تجاوز حد الحجم وتم رفضه.`,
        `${counts.payload_too_large} oversized requests were rejected.`);
    if (counts.forbidden >= 20)
      add('medium', counts.forbidden, 'محاولات وصول ممنوعة كثيرة', 'Many forbidden attempts',
        `${counts.forbidden} محاولة وصول لما لا يملكه الطالب.`,
        `${counts.forbidden} attempts to access what the caller does not own.`);
    if (counts.server_error >= 10)
      add('low', counts.server_error, 'أخطاء خادم متكررة', 'Repeated server errors',
        `${counts.server_error} خطأ خادم في آخر 15 دقيقة — راجع السجلات.`,
        `${counts.server_error} server errors in the last 15 minutes — check logs.`);

    const threatLevel: SecurityStatus['threatLevel'] = findings.some((f) => f.level === 'high')
      ? 'high'
      : findings.some((f) => f.level === 'medium')
        ? 'medium'
        : findings.length > 0 || recent.length >= 5
          ? 'low'
          : 'none';
    const enriched = events.map(withGeo);
    const bySource = new Map<string, SecuritySource>();
    for (const e of enriched) {
      let src = bySource.get(e.ip);
      if (!src) {
        src = {
          ip: e.ip, ipMasked: e.ipMasked,
          countryCode: e.countryCode, countryName: e.countryName, city: e.city,
          count: 0, kinds: {}, attempts: [], firstAt: e.at, lastAt: e.at,
        };
        bySource.set(e.ip, src);
      }
      src.count += 1;
      src.kinds[e.kind] = (src.kinds[e.kind] || 0) + 1;
      if (!src.attempts.includes(e.attemptAr)) src.attempts.push(e.attemptAr);
      if (e.at < src.firstAt) src.firstAt = e.at;
      if (e.at > src.lastAt) src.lastAt = e.at;
      if (!src.countryCode && e.countryCode) {
        src.countryCode = e.countryCode; src.countryName = e.countryName; src.city = e.city;
      }
    }
    const sources = [...bySource.values()].sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));
    const byCountry = new Map<string, SecurityCountry & { ips: Set<string> }>();
    for (const src of sources) {
      const key = src.countryCode || 'unknown';
      let c = byCountry.get(key);
      if (!c) {
        c = { countryCode: src.countryCode, countryName: src.countryName, count: 0, sources: 0, lastAt: src.lastAt, ips: new Set() };
        byCountry.set(key, c);
      }
      c.count += src.count;
      c.ips.add(src.ip);
      if (src.lastAt > c.lastAt) c.lastAt = src.lastAt;
    }
    const countries = [...byCountry.values()]
      .map(({ ips, ...c }) => ({ ...c, sources: ips.size }))
      .sort((a, b) => b.count - a.count);
    return {
      bannedIps: [...bans.values()].filter((b) => Date.parse(b.expiresAt) > now()),
      threatLevel,
      windowMinutes: 15,
      counts,
      totalSuspicious: recent.length,
      distinctIps,
      findings,
      recentEvents: enriched.slice(-50).reverse(),
      sources: sources.slice(0, 50),
      countries,
      retainedEvents: events.length,
      checkedAt: new Date(now()).toISOString(),
    };
  };

  return { record, status, isBannedIp, unbanIp, exportBans, importBans };
}

export type SecurityMonitor = ReturnType<typeof createSecurityMonitor>;
