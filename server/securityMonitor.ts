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
  path: string;
  method: string;
  status: number;
  ipMasked: string;
  at: string;
}

export interface SecurityFinding {
  level: 'low' | 'medium' | 'high';
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  count: number;
}

export interface SecurityStatus {
  threatLevel: 'none' | 'low' | 'medium' | 'high';
  windowMinutes: number;
  counts: Record<SecurityEventKind, number>;
  totalSuspicious: number;
  distinctIps: number;
  findings: SecurityFinding[];
  recentEvents: SecurityEvent[];
  checkedAt: string;
}

const MAX_EVENTS = 500;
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
  if (status === 401) return 'auth_failure';
  if (status === 403) return 'forbidden';
  if (status === 404 && p.startsWith('/api')) return 'not_found';
  void method;
  return null;
}

export function createSecurityMonitor(now: () => number = Date.now) {
  const events: SecurityEvent[] = [];

  const record = (input: {
    method: string;
    path: string;
    status: number;
    ip: string;
  }): SecurityEvent | null => {
    const kind = classifySecurityEvent(input.method, input.path, input.status);
    if (!kind) return null;
    const ev: SecurityEvent = {
      kind,
      path: String(input.path || '').slice(0, 160),
      method: String(input.method || 'GET').slice(0, 10),
      status: input.status,
      ipMasked: maskIp(input.ip),
      at: new Date(now()).toISOString(),
    };
    events.push(ev);
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
    return ev;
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
    return {
      threatLevel,
      windowMinutes: 15,
      counts,
      totalSuspicious: recent.length,
      distinctIps,
      findings,
      recentEvents: recent.slice(-20).reverse(),
      checkedAt: new Date(now()).toISOString(),
    };
  };

  return { record, status };
}

export type SecurityMonitor = ReturnType<typeof createSecurityMonitor>;
