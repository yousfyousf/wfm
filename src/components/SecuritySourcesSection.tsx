import React from 'react';
import { ShieldAlert, Globe2, MapPin } from 'lucide-react';

export interface DashboardSecurityStatus {
  threatLevel: 'none' | 'low' | 'medium' | 'high';
  totalSuspicious: number;
  distinctIps: number;
  findings: Array<{ level: string; titleAr: string; titleEn: string; detailAr: string; detailEn: string; count: number }>;
  counts: Record<string, number>;
  sources?: Array<{
    ip: string;
    ipMasked: string;
    countryCode: string | null;
    countryName: string | null;
    city: string | null;
    count: number;
    kinds: Record<string, number>;
    attempts: string[];
    firstAt: string;
    lastAt: string;
  }>;
  countries?: Array<{
    countryCode: string | null;
    countryName: string | null;
    count: number;
    sources: number;
    lastAt: string;
  }>;
  recentEvents?: Array<{
    kind: string;
    attemptAr: string;
    attemptEn: string;
    path: string;
    method: string;
    status: number;
    ip: string;
    countryCode: string | null;
    countryName: string | null;
    city: string | null;
    at: string;
  }>;
  retainedEvents?: number;
  bannedIps?: Array<{
    ip: string; countryCode: string | null; countryName: string | null; city: string | null;
    attacks: number; bannedAt: string; expiresAt: string; reasonAr: string;
  }>;
}

const KIND_AR: Record<string, string> = {
  auth_failure: 'دخول فاشل',
  forbidden: 'وصول ممنوع',
  rate_limited: 'تجاوز حد الطلبات',
  not_found: 'مسح مسارات',
  payload_too_large: 'حمولة ضخمة',
  webhook_rejected: 'ويبهوك مرفوض',
  server_error: 'خطأ خادم',
};

function flagEmoji(code: string | null): string {
  if (!code || !/^[A-Z]{2}$/.test(code)) return '🌐';
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/**
 * Owner-only «الأمان ومصدر الهجوم» page (Youssef 2026-12-18 01:02):
 * where attacks come from — country, IP, time, attempt type and count,
 * grouped by source IP and by country. Country comes from platform geo
 * headers or a free lookup; when unknown it says «غير معروف» plainly.
 * No passwords/OTP are ever recorded or shown.
 */
export function SecuritySourcesSection({
  security,
  isEn,
  onUnbanIp,
  loadError,
  onRetry,
}: {
  security: DashboardSecurityStatus | null | undefined;
  isEn: boolean;
  onUnbanIp?: (ip: string) => void;
  loadError?: string | null;
  onRetry?: () => void;
}) {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(isEn ? 'en-GB' : 'ar-EG', { hour12: false });
  };
  const countryLabel = (name: string | null, code: string | null) =>
    name || code ? `${flagEmoji(code)} ${name || code}${code && name ? ` (${code})` : ''}` : isEn ? '🌐 Unknown' : '🌐 غير معروف';

  return (
    <section data-testid="dashboard-security-section" className="space-y-4">
      <div className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4">
        <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-red-500" />
          <span>{isEn ? 'Security — attack sources' : 'الأمان ومصدر الهجوم'}</span>
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {isEn
            ? 'Suspicious attempts seen by this server since it last started (in-memory, latest 500). Country comes from platform headers or a free IP lookup; unknown stays unknown. Passwords and OTP codes are never recorded.'
            : 'المحاولات المشبوهة التي رآها الخادم منذ آخر تشغيل (في الذاكرة، آخر 500 حدث). البلد من ترويسات المنصة أو بحث IP مجاني، وإن لم يُعرف يظهر «غير معروف». لا تُسجَّل كلمات سر أو أكواد OTP أبدًا.'}
        </p>

        {(security?.bannedIps?.length ?? 0) > 0 && (
          <div data-testid="dashboard-security-banned" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 space-y-2">
            <h3 className="text-xs font-extrabold text-red-700 dark:text-red-300">
              {isEn ? '🚫 Fully banned IPs (20 attacks/hour or 50/day → 7-day ban)' : '🚫 عناوين IP محظورة حظر وصول كامل (20 محاولة هجوم/ساعة أو 50/يوم ← حظر 7 أيام)'}
            </h3>
            {(security?.bannedIps ?? []).map((b) => (
              <div key={b.ip} className="flex flex-wrap items-center gap-2 text-xs text-slate-800 dark:text-slate-100">
                <span className="font-bold">{countryLabel(b.countryName, b.countryCode)}</span>
                <span className="font-mono tabular-nums" dir="ltr">{b.ip}</span>
                <span>{b.reasonAr} · {isEn ? 'until' : 'حتى'} {fmt(b.expiresAt)}</span>
                {onUnbanIp && (
                  <button type="button" onClick={() => onUnbanIp(b.ip)}
                    className="rounded-lg bg-emerald-600 text-white px-3 py-1 font-extrabold hover:bg-emerald-500">
                    {isEn ? 'Unban' : 'فك الحظر'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {!security && loadError ? (
          <div data-testid="dashboard-security-error" className="space-y-2">
            <p className="text-sm font-semibold text-red-600 dark:text-red-300">
              {isEn ? `Could not load security status (${loadError}).` : `تعذّر تحميل حالة الأمان (${loadError}).`}
            </p>
            {onRetry && (
              <button type="button" data-testid="dashboard-security-retry" onClick={onRetry}
                className="rounded-lg bg-sky-600 text-white px-3 py-1.5 text-xs font-extrabold hover:bg-sky-500">
                {isEn ? 'Retry' : 'إعادة المحاولة'}
              </button>
            )}
          </div>
        ) : !security ? (
          <p className="text-sm text-slate-500">{isEn ? 'Loading security status…' : 'جارٍ تحميل حالة الأمان…'}</p>
        ) : (security.sources?.length ?? 0) === 0 ? (
          <p data-testid="dashboard-security-empty" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            {isEn ? '✓ No attack attempts recorded since the server started.' : '✓ لا محاولات هجوم مسجلة منذ تشغيل الخادم.'}
          </p>
        ) : (
          <>
            {/* Grouped by country */}
            <div>
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2 flex items-center gap-1.5">
                <Globe2 className="w-4 h-4" /> {isEn ? 'By country' : 'حسب البلد'}
              </h3>
              <div className="flex flex-wrap gap-2" data-testid="dashboard-security-countries">
                {(security.countries ?? []).map((c) => (
                  <span
                    key={c.countryCode ?? 'unknown'}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-800/60 px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100"
                  >
                    {countryLabel(c.countryName, c.countryCode)}
                    <span className="font-mono tabular-nums text-red-600 dark:text-red-400">{c.count}</span>
                    <span className="opacity-60 font-semibold">
                      {isEn ? `(${c.sources} source${c.sources === 1 ? '' : 's'})` : `(${c.sources} مصدر)`}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            {/* Grouped by source IP */}
            <div className="overflow-x-auto">
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2 flex items-center gap-1.5">
                <MapPin className="w-4 h-4" /> {isEn ? 'By source (IP)' : 'حسب المصدر (IP)'}
              </h3>
              <table className="w-full text-xs" data-testid="dashboard-security-sources">
                <thead>
                  <tr className="text-start text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                    <th className="py-2 pe-3 font-bold text-start">{isEn ? 'Country' : 'البلد'}</th>
                    <th className="py-2 pe-3 font-bold text-start">IP</th>
                    <th className="py-2 pe-3 font-bold text-start">{isEn ? 'Attempts' : 'المحاولات'}</th>
                    <th className="py-2 pe-3 font-bold text-start">{isEn ? 'Type' : 'النوع'}</th>
                    <th className="py-2 font-bold text-start">{isEn ? 'Last seen' : 'آخر محاولة'}</th>
                  </tr>
                </thead>
                <tbody>
                  {(security.sources ?? []).map((s) => (
                    <tr key={s.ip} className="border-b border-slate-100 dark:border-slate-800 align-top">
                      <td className="py-2 pe-3 font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {countryLabel(s.countryName, s.countryCode)}
                        {s.city ? <span className="block text-[11px] font-semibold opacity-60">{s.city}</span> : null}
                      </td>
                      <td className="py-2 pe-3 font-mono tabular-nums text-slate-700 dark:text-slate-200" dir="ltr">{s.ip}</td>
                      <td className="py-2 pe-3 font-mono tabular-nums font-extrabold text-red-600 dark:text-red-400">{s.count}</td>
                      <td className="py-2 pe-3 text-slate-700 dark:text-slate-200">
                        {s.attempts.join('، ')}
                        <span className="block text-[11px] opacity-60">
                          {Object.entries(s.kinds).map(([k, n]) => `${KIND_AR[k] || k}: ${n}`).join(' · ')}
                        </span>
                      </td>
                      <td className="py-2 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">{fmt(s.lastAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Latest events */}
            <div>
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
                {isEn ? 'Latest attempts' : 'أحدث المحاولات'}
              </h3>
              <ul className="space-y-1.5" data-testid="dashboard-security-events">
                {(security.recentEvents ?? []).slice(0, 20).map((e, i) => (
                  <li
                    key={`${e.at}-${i}`}
                    className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5 text-[11.5px] text-slate-700 dark:text-slate-200"
                  >
                    <span className="font-mono tabular-nums opacity-70">{fmt(e.at)}</span>
                    <span className="font-bold">{countryLabel(e.countryName, e.countryCode)}</span>
                    <span className="font-mono tabular-nums" dir="ltr">{e.ip}</span>
                    <span className="font-semibold">{isEn ? e.attemptEn : e.attemptAr}</span>
                    <span className="font-mono opacity-60" dir="ltr">{e.method} {e.path} → {e.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
