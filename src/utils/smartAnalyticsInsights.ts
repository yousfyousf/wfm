/**
 * تحليل شامل أذكى: رؤى إحصائية حقيقية من السجلات نفسها (بلا اختراع):
 * اتجاه وتوقع بانحدار خطي، مقارنة فترتين، أيام شاذة (متوسط + انحرافين)،
 * تركّز باريتو حسب الموقع/المقاول/النوع، نمط أيام الأسبوع، أسوأ تأخير
 * إسناد بعينة كافية، وجودة البيانات (نقص/تكرار/صور). كل رؤية برقمها
 * ودليلها وتوصية عملية، مرتبة بالأهمية.
 */
import { clampDelayForAverage, type ReportRecord } from './reportLogic';
import { parseReportDateValue as parseReportDate } from './indicators';

export interface SmartInsight {
  id: string;
  severity: 'high' | 'medium' | 'low' | 'positive';
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
}

export interface SmartAnalyticsSummary {
  total: number;
  datedCount: number;
  /** تغير آخر 30 يوماً مقابل الـ30 قبلها (%) أو null بلا بيانات كافية. */
  trendChangePercent: number | null;
  /** توقع عدد السجلات في الـ7 أيام القادمة بالانحدار الخطي. */
  forecastNext7Days: number | null;
  /** جودة ملاءمة خط الاتجاه 0..1 (R²). */
  trendFit: number | null;
  anomalyDays: Array<{ date: string; count: number }>;
  insights: SmartInsight[];
}

const DAY_MS = 86_400_000;
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const pct = (n: number) => `${n >= 0 ? '+' : ''}${fmt(n)}%`;

function recordDate(r: ReportRecord): Date | null {
  return (
    parseReportDate(r.operationDate) ||
    parseReportDate(r.assignmentDate) ||
    parseReportDate((r.createdAt || '').slice(0, 10))
  );
}

function topShare(
  records: ReportRecord[],
  pick: (r: ReportRecord) => string
): { name: string; count: number; sharePercent: number; distinct: number } | null {
  const counts = new Map<string, number>();
  for (const r of records) {
    const name = (pick(r) || '').trim();
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }
  if (counts.size === 0) return null;
  const [name, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    name,
    count,
    sharePercent: Math.round((count / records.length) * 1000) / 10,
    distinct: counts.size,
  };
}

export function buildSmartAnalyticsSummary(
  records: ReportRecord[],
  options: { thresholdMinutes?: number; now?: Date } = {}
): SmartAnalyticsSummary {
  const threshold = options.thresholdMinutes ?? 15;
  const insights: SmartInsight[] = [];
  const dated = records
    .map((r) => ({ r, date: recordDate(r) }))
    .filter((x): x is { r: ReportRecord; date: Date } => x.date !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  // ---- سلسلة يومية متصلة من أول لآخر تاريخ ----
  const dayKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const daily = new Map<string, number>();
  for (const { date } of dated) {
    const key = dayKey(date);
    daily.set(key, (daily.get(key) || 0) + 1);
  }
  const series: Array<{ date: string; count: number }> = [];
  if (dated.length > 0) {
    const first = dated[0].date;
    const last = dated[dated.length - 1].date;
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate()).getTime();
    const end = new Date(last.getFullYear(), last.getMonth(), last.getDate()).getTime();
    for (let t = start; t <= end; t += DAY_MS) {
      const key = dayKey(new Date(t));
      series.push({ date: key, count: daily.get(key) || 0 });
    }
  }

  // ---- مقارنة آخر 30 يوماً بالـ30 قبلها + انحدار خطي وتوقع ----
  let trendChangePercent: number | null = null;
  let forecastNext7Days: number | null = null;
  let trendFit: number | null = null;
  if (series.length >= 14) {
    const last30 = series.slice(-30).reduce((a, d) => a + d.count, 0);
    const prev30 = series.slice(-60, -30).reduce((a, d) => a + d.count, 0);
    if (prev30 > 0) {
      trendChangePercent = Math.round(((last30 - prev30) / prev30) * 1000) / 10;
      insights.push({
        id: 'trend-30d',
        severity: trendChangePercent >= 25 ? 'high' : trendChangePercent <= -25 ? 'medium' : 'low',
        titleAr: `الاتجاه: ${pct(trendChangePercent)} في آخر 30 يوماً`,
        titleEn: `Trend: ${pct(trendChangePercent)} in the last 30 days`,
        detailAr: `${last30} سجلاً في آخر 30 يوماً مقابل ${prev30} في الـ30 قبلها.${trendChangePercent >= 25 ? ' الزيادة حادة — راجع أسبابها وجهّز فرقاً إضافية.' : trendChangePercent <= -25 ? ' الانخفاض حاد — تأكد أنه تحسّن حقيقي لا نقص تسجيل.' : ''}`,
        detailEn: `${last30} records in the last 30 days vs ${prev30} in the previous 30.`,
      });
    }
    const window = series.slice(-60);
    const n = window.length;
    const meanX = (n - 1) / 2;
    const meanY = window.reduce((a, d) => a + d.count, 0) / n;
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    window.forEach((d, i) => {
      sxy += (i - meanX) * (d.count - meanY);
      sxx += (i - meanX) ** 2;
      syy += (d.count - meanY) ** 2;
    });
    const slope = sxx > 0 ? sxy / sxx : 0;
    const intercept = meanY - slope * meanX;
    trendFit = syy > 0 && sxx > 0 ? Math.round(((sxy ** 2) / (sxx * syy)) * 100) / 100 : 0;
    forecastNext7Days = Math.max(
      0,
      Math.round(
        Array.from({ length: 7 }, (_, i) =>
          Math.max(0, intercept + slope * (n + i))
        ).reduce((a, b) => a + b, 0)
      )
    );
    insights.push({
      id: 'forecast-7d',
      severity: 'low',
      titleAr: `توقع الأسبوع القادم: نحو ${forecastNext7Days} سجلاً`,
      titleEn: `Next 7 days forecast: about ${forecastNext7Days} records`,
      detailAr: `بانحدار خطي على آخر ${n} يوماً (ميل ${fmt(slope)} سجل/يوم، ملاءمة الاتجاه ${Math.round(trendFit * 100)}%). ${trendFit >= 0.5 ? 'الاتجاه واضح نسبياً فيصلح للتخطيط.' : 'الملاءمة ضعيفة فالتوقع تقريبي فقط.'}`,
      detailEn: `Linear regression over the last ${n} days (slope ${fmt(slope)}/day, fit ${Math.round(trendFit * 100)}%).`,
    });
  }

  // ---- أيام شاذة: فوق المتوسط + انحرافين معياريين ----
  const anomalyDays: Array<{ date: string; count: number }> = [];
  if (series.length >= 14) {
    const mean = series.reduce((a, d) => a + d.count, 0) / series.length;
    const sd = Math.sqrt(
      series.reduce((a, d) => a + (d.count - mean) ** 2, 0) / series.length
    );
    for (const d of series) {
      if (sd > 0 && d.count > mean + 2 * sd && d.count >= 5) anomalyDays.push(d);
    }
    if (anomalyDays.length > 0) {
      const worst = [...anomalyDays].sort((a, b) => b.count - a.count)[0];
      insights.push({
        id: 'anomaly-days',
        severity: 'medium',
        titleAr: `${anomalyDays.length} يوم شاذ فوق المعتاد`,
        titleEn: `${anomalyDays.length} anomaly day(s) above normal`,
        detailAr: `أعلىها ${worst.date} بـ${worst.count} سجلاً (المتوسط اليومي ${fmt(mean)}). راجع ما حدث في تلك الأيام: عطل كبير أم تسجيل متراكم؟`,
        detailEn: `Highest ${worst.date} with ${worst.count} records (daily average ${fmt(mean)}).`,
      });
    }
  }

  // ---- تركّز باريتو ----
  const concentration: Array<{
    id: string;
    labelAr: string;
    labelEn: string;
    top: ReturnType<typeof topShare>;
  }> = [
    { id: 'location', labelAr: 'الموقع', labelEn: 'location', top: topShare(records, (r) => r.location) },
    { id: 'contractor', labelAr: 'المقاول', labelEn: 'contractor', top: topShare(records, (r) => r.contractor) },
    { id: 'type', labelAr: 'النوع', labelEn: 'type', top: topShare(records, (r) => r.reportType) },
  ];
  for (const c of concentration) {
    if (c.top && c.top.sharePercent >= 30 && records.length >= 10) {
      insights.push({
        id: `concentration-${c.id}`,
        severity: c.top.sharePercent >= 50 ? 'high' : 'medium',
        titleAr: `تركّز حسب ${c.labelAr}: «${c.top.name}» ${fmt(c.top.sharePercent)}%`,
        titleEn: `Concentration by ${c.labelEn}: “${c.top.name}” ${fmt(c.top.sharePercent)}%`,
        detailAr: `${c.top.count} من ${records.length} سجلاً من ${c.top.distinct} ${c.labelAr}. معالجة هذا ${c.labelAr} وحده تخفض العبء الكلي بأكبر قدر.`,
        detailEn: `${c.top.count} of ${records.length} records across ${c.top.distinct} values.`,
      });
    }
  }

  // ---- نمط أيام الأسبوع ----
  if (dated.length >= 28) {
    const byWeekday = new Array(7).fill(0) as number[];
    for (const { date } of dated) byWeekday[date.getDay()] += 1;
    const peak = byWeekday.indexOf(Math.max(...byWeekday));
    const avg = dated.length / 7;
    if (byWeekday[peak] > avg * 1.4) {
      const namesAr = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
      const namesEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      insights.push({
        id: 'weekday-peak',
        severity: 'low',
        titleAr: `ذروة أسبوعية يوم ${namesAr[peak]}`,
        titleEn: `Weekly peak on ${namesEn[peak]}`,
        detailAr: `${byWeekday[peak]} سجلاً (${fmt((byWeekday[peak] / dated.length) * 100)}% من الكل) — جهّز تغطية أكبر في هذا اليوم.`,
        detailEn: `${byWeekday[peak]} records (${fmt((byWeekday[peak] / dated.length) * 100)}% of all).`,
      });
    }
  }

  // ---- تأخير الإسناد: الأسوأ بعينة كافية ----
  // Negative delays clamp to 0 (same rule as every average), not dropped.
  const delays = records
    .map((r) => r.assignmentDelayMinutes)
    .filter((d) => Number.isFinite(d))
    .map((d) => clampDelayForAverage(d));
  if (delays.length >= 10) {
    const sorted = [...delays].sort((a, b) => a - b);
    const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
    const breach = delays.filter((d) => d > threshold).length;
    const breachPct = Math.round((breach / delays.length) * 1000) / 10;
    const byContractor = new Map<string, { n: number; breach: number }>();
    for (const r of records) {
      const name = (r.contractor || '').trim();
      if (!name || !Number.isFinite(r.assignmentDelayMinutes)) continue;
      const cur = byContractor.get(name) || { n: 0, breach: 0 };
      cur.n += 1;
      if (r.assignmentDelayMinutes > threshold) cur.breach += 1;
      byContractor.set(name, cur);
    }
    const worst = [...byContractor.entries()]
      .filter(([, v]) => v.n >= 5)
      .sort((a, b) => b[1].breach / b[1].n - a[1].breach / a[1].n)[0];
    insights.push({
      id: 'delay-risk',
      severity: breachPct >= 30 ? 'high' : breachPct >= 15 ? 'medium' : 'positive',
      titleAr: `تجاوز حد الإسناد (${threshold} د): ${fmt(breachPct)}%`,
      titleEn: `Assignment breaches (${threshold}m): ${fmt(breachPct)}%`,
      detailAr: `${breach} من ${delays.length}، و90% من الإسنادات تتم خلال ${fmt(p90)} دقيقة.${worst ? ` الأسوأ «${worst[0]}»: ${worst[1].breach} تجاوزاً من ${worst[1].n}.` : ''}`,
      detailEn: `${breach} of ${delays.length}; 90% assigned within ${fmt(p90)} minutes.${worst ? ` Worst: “${worst[0]}” ${worst[1].breach}/${worst[1].n}.` : ''}`,
    });
  }

  // ---- كميات الفلوميتر إن وُجدت ----
  const consumptions = records
    .map((r) => r.consumption)
    .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
  if (consumptions.length >= 5) {
    const totalQty = consumptions.reduce((a, b) => a + b, 0);
    const negatives = consumptions.filter((c) => c < 0).length;
    insights.push({
      id: 'quantity',
      severity: negatives > 0 ? 'medium' : 'positive',
      titleAr: `إجمالي الكمية ${fmt(totalQty)} من ${consumptions.length} قراءة`,
      titleEn: `Total quantity ${fmt(totalQty)} from ${consumptions.length} readings`,
      detailAr: negatives
        ? `${negatives} قراءة سالبة (بعد < قبل) تحتاج مراجعة قبل اعتماد الكميات.`
        : 'لا قراءات سالبة؛ الكميات متسقة الاتجاه.',
      detailEn: negatives
        ? `${negatives} negative reading(s) need review.`
        : 'No negative readings.',
    });
  }

  // ---- جودة البيانات ----
  if (records.length >= 10) {
    const missingLocation = records.filter((r) => !(r.location || '').trim()).length;
    const missingType = records.filter((r) => !(r.reportType || '').trim()).length;
    const undated = records.length - dated.length;
    const workOrders = new Map<string, number>();
    for (const r of records) {
      const wo = (r.workOrder || '').trim();
      if (wo) workOrders.set(wo, (workOrders.get(wo) || 0) + 1);
    }
    const duplicateOrders = [...workOrders.values()].filter((n) => n > 1).length;
    const issues: string[] = [];
    const issuesEn: string[] = [];
    if (missingLocation) { issues.push(`${missingLocation} بلا موقع`); issuesEn.push(`${missingLocation} without location`); }
    if (missingType) { issues.push(`${missingType} بلا نوع`); issuesEn.push(`${missingType} without type`); }
    if (undated) { issues.push(`${undated} بتاريخ غير صالح`); issuesEn.push(`${undated} with invalid date`); }
    if (duplicateOrders) { issues.push(`${duplicateOrders} أمر عمل مكرر`); issuesEn.push(`${duplicateOrders} duplicated work order(s)`); }
    if (issues.length > 0) {
      insights.push({
        id: 'data-quality',
        severity: 'medium',
        titleAr: 'جودة البيانات تحتاج تنظيفاً',
        titleEn: 'Data quality needs cleanup',
        detailAr: `${issues.join(' · ')} — هذه السجلات تضعف دقة المؤشرات والتصدير.`,
        detailEn: issuesEn.join(' · '),
      });
    }
  }

  const order = { high: 0, medium: 1, low: 2, positive: 3 } as const;
  insights.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    total: records.length,
    datedCount: dated.length,
    trendChangePercent,
    forecastNext7Days,
    trendFit,
    anomalyDays,
    insights: insights.slice(0, 8),
  };
}
