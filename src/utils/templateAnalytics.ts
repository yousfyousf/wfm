import { normalizeMonthKey, recordMonthKey, type ReportRecord } from './reportLogic';
import type { CustomerRecord } from './customerInfoTemplate';
import type { MeterRegistryEntry } from './meterBarcode';
import { METER_SOURCE_LABELS } from './meterBarcode';
import type { AnalyticsNouns } from './analyticsLabels';

/**
 * Comprehensive analytics for EVERY template (Youssef 2026-12-18):
 * each template kind adapts its records into the shared analytics row
 * shape, so a newly added template works with the analytics board and
 * its presentation/PDF export automatically, per template separately.
 */

const blankRow = (id: string): ReportRecord => ({
  id,
  contractor: '',
  reportType: '',
  location: '',
  workOrder: '',
  operationDate: '',
  operationStartTime: '',
  whatsappReceivedTime: '',
  assignmentDate: '',
  assignmentTime: '',
  reportIssue: '',
  assignmentDelayMinutes: 0,
  assignmentIssue: '',
  beforeImageDataUrl: '',
  beforeImageName: '',
  afterImageDataUrl: '',
  afterImageName: '',
  monthYear: '',
  createdAt: '',
  customValues: {},
});

/** Customer-info records as analytics rows (status/district/meter). */
export function customerAnalyticsRecords(records: CustomerRecord[]): ReportRecord[] {
  return records.map((r) => ({
    ...blankRow(`customer_${r.key}`),
    contractor: r.branch || r.district,
    reportType: r.waterSaStatus || 'بدون حالة مياه',
    location: r.district || r.street,
    workOrder: r.meterId || r.accountId,
    operationDate: (r.lastMeterReadDate || '').slice(0, 10),
    assignmentDate: (r.lastMeterReadDate || '').slice(0, 10),
    reportIssue: r.customerName,
    monthYear: (r.lastMeterReadDate || '').slice(0, 7),
    customValues: {
      'حالة العداد': r.meterStatus,
      'حالة الصرف': r.sewerSaStatus,
      'تصنيف العميل': r.customerClass,
      'نوع المبنى': r.premiseType,
      'عداد ذكي': r.smartMeter,
      'الشارع': r.street,
    },
  }));
}

/** Meter-registry entries as analytics rows (source/match). */
export function meterRegistryAnalyticsRecords(entries: MeterRegistryEntry[]): ReportRecord[] {
  return entries.map((e) => ({
    ...blankRow(`meter_${e.meterNumber}`),
    contractor: METER_SOURCE_LABELS[e.source],
    reportType: e.matchedCustomerKey ? 'مطابق عميل' : 'غير مطابق بعد',
    location: e.fileName,
    workOrder: e.meterNumber,
    operationDate: e.registeredAt.slice(0, 10),
    assignmentDate: e.registeredAt.slice(0, 10),
    monthYear: e.registeredAt.slice(0, 7),
    customValues: { 'مصدر الرقم': METER_SOURCE_LABELS[e.source] },
  }));
}

export interface AnalyticsBreakdownItem { label: string; count: number; pct: number }
export interface TemplateAnalyticsSummary {
  templateName: string;
  nouns?: AnalyticsNouns;
  total: number;
  periodLabel: string;
  byType: AnalyticsBreakdownItem[];
  byContractor: AnalyticsBreakdownItem[];
  byLocation: AnalyticsBreakdownItem[];
  /** True distinct counts (breakdowns are capped at 8 + «أخرى»). */
  typeCount: number;
  contractorCount: number;
  locationCount: number;
  byMonth: Array<{ month: string; count: number }>;
  topType: string;
  summaryLines: string[];
}

function breakdown(values: string[], limit = 8): AnalyticsBreakdownItem[] {
  const counts = new Map<string, number>();
  for (const v of values) {
    const label = (v || '').trim() || 'غير محدد';
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const total = values.length || 1;
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar'));
  const shown = sorted.slice(0, limit);
  const rest = sorted.slice(limit);
  // Truncated tail stays visible as «أخرى» so percentages sum honestly.
  if (rest.length > 0) {
    shown.push(['أخرى', rest.reduce((sum, [, count]) => sum + count, 0)]);
  }
  return shown.map(([label, count]) => ({
    label,
    count,
    pct: Math.round((count / total) * 1000) / 10,
  }));
}

function distinctCount(values: string[]): number {
  return new Set(values.map((v) => (v || '').trim() || 'غير محدد')).size;
}

/** Generic per-template summary: KPIs, breakdowns, monthly trend. */
export function summarizeTemplateAnalytics(
  templateName: string,
  reports: ReportRecord[],
  nouns?: AnalyticsNouns
): TemplateAnalyticsSummary {
  const plural = nouns?.pluralAr || 'السجلات';
  const singular = nouns?.singularAr || 'سجل';
  const byType = breakdown(reports.map((r) => r.reportType));
  const byContractor = breakdown(reports.map((r) => r.contractor));
  const byLocation = breakdown(reports.map((r) => r.location));
  const monthCounts = new Map<string, number>();
  for (const r of reports) {
    // Reports store MM-YYYY, templates YYYY-MM — normalize both.
    const m = recordMonthKey(r);
    if (m) monthCounts.set(m, (monthCounts.get(m) || 0) + 1);
  }
  const byMonth = [...monthCounts.entries()].sort().map(([month, count]) => ({ month, count }));
  const periodLabel = byMonth.length
    ? `${byMonth[0].month} ← ${byMonth[byMonth.length - 1].month}`
    : 'بدون فترة مؤرخة';
  const topType = byType[0]?.label || '—';
  const summaryLines = [
    `إجمالي ${plural} في «${templateName}»: ${reports.length.toLocaleString('en-US')} ${singular} خلال ${periodLabel}.`,
    byType[0] ? `الأكثر تكرارًا: ${byType[0].label} بعدد ${byType[0].count.toLocaleString('en-US')} (${byType[0].pct}%).` : '',
    byLocation[0] ? `أعلى موقع/حي: ${byLocation[0].label} بعدد ${byLocation[0].count.toLocaleString('en-US')}.` : '',
    byMonth.length > 1
      ? `الاتجاه الشهري: ${byMonth[0].month} (${byMonth[0].count}) ← ${byMonth[byMonth.length - 1].month} (${byMonth[byMonth.length - 1].count}).`
      : '',
  ].filter(Boolean);
  return {
    templateName, nouns, total: reports.length, periodLabel, byType, byContractor, byLocation,
    typeCount: distinctCount(reports.map((r) => r.reportType)),
    contractorCount: distinctCount(reports.map((r) => r.contractor)),
    locationCount: distinctCount(reports.map((r) => r.location)),
    byMonth, topType, summaryLines,
  };
}

export { normalizeMonthKey };

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function bars(items: AnalyticsBreakdownItem[]): string {
  const max = Math.max(1, ...items.map((i) => i.count));
  return items.map((i) => `
    <div class="bar-row"><span class="bar-label">${esc(i.label)}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${Math.round((i.count / max) * 100)}%"></span></span>
      <span class="bar-val">${i.count.toLocaleString('en-US')} · ${i.pct}%</span></div>`).join('');
}

/**
 * Power BI-style presentation export for ONE template: KPI cards,
 * breakdown bar charts, monthly trend and a period summary — as
 * self-contained HTML slides (download = PowerPoint-style deck,
 * print = PDF). No external assets, no API key.
 */
export function buildAnalyticsPresentationHtml(summary: TemplateAnalyticsSummary): string {
  const maxMonth = Math.max(1, ...summary.byMonth.map((m) => m.count));
  const trend = summary.byMonth.map((m) => `
    <div class="col"><div class="col-bar" style="height:${Math.max(4, Math.round((m.count / maxMonth) * 160))}px"></div>
    <div class="col-val">${m.count.toLocaleString('en-US')}</div><div class="col-label">${esc(m.month)}</div></div>`).join('');
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>تحليلات ${esc(summary.templateName)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,'Segoe UI',Tahoma,sans-serif;background:#0b1220;color:#e2e8f0}
.slide{min-height:100vh;padding:6vh 7vw;display:flex;flex-direction:column;justify-content:center;gap:20px;border-bottom:6px solid #0ea5e9}
.cover{background:linear-gradient(135deg,#082f49,#0b1220)}
.eyebrow{color:#38bdf8;font-weight:800}h1{font-size:50px;margin:0}h2{font-size:38px;margin:0}
.sub{color:#94a3b8;font-size:18px;margin:0}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px}
.kpi{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:18px}
.kpi-v{font-size:34px;font-weight:900;color:#fff}.kpi-l{color:#7dd3fc;font-weight:700}
.bar-row{display:grid;grid-template-columns:220px 1fr 140px;gap:14px;align-items:center;margin:10px 0;font-size:18px}
.bar-track{background:rgba(255,255,255,.08);border-radius:999px;height:22px;overflow:hidden}
.bar-fill{display:block;height:100%;background:linear-gradient(90deg,#0ea5e9,#2dd4bf);border-radius:999px}
.bar-val{color:#7dd3fc;font-weight:800}
.trend{display:flex;gap:10px;align-items:flex-end;min-height:220px}
.col{flex:1;text-align:center}.col-bar{background:linear-gradient(180deg,#38bdf8,#0369a1);border-radius:10px 10px 0 0;margin:0 auto;max-width:64px}
.col-val{font-weight:800;margin-top:6px}.col-label{color:#94a3b8;font-size:13px}
.points{font-size:22px;line-height:2.1;margin:0;padding-inline-start:24px}
@media print{.slide{min-height:auto;page-break-after:always}}
</style></head><body>
<section class="slide cover">
  <div class="eyebrow">نظام المتابعة · التحليلات الشاملة</div>
  <h1>${esc(summary.templateName)}</h1>
  <p class="sub">الفترة: ${esc(summary.periodLabel)}</p>
  <div class="kpis">
    <div class="kpi"><div class="kpi-v">${summary.total.toLocaleString('en-US')}</div><div class="kpi-l">إجمالي ${summary.nouns?.pluralAr || 'السجلات'}</div></div>
    <div class="kpi"><div class="kpi-v">${esc(summary.topType)}</div><div class="kpi-l">الأكثر تكرارًا</div></div>
    <div class="kpi"><div class="kpi-v">${summary.locationCount}</div><div class="kpi-l">مواقع/أحياء</div></div>
    <div class="kpi"><div class="kpi-v">${summary.byMonth.length}</div><div class="kpi-l">شهور في الفترة</div></div>
  </div>
</section>
<section class="slide"><div class="eyebrow">التوزيع</div><h2>حسب ${summary.nouns?.categoryAr || 'النوع/الحالة'}</h2>${bars(summary.byType) || '<p class="sub">لا بيانات</p>'}</section>
<section class="slide"><div class="eyebrow">التوزيع</div><h2>حسب الموقع/الحي</h2>${bars(summary.byLocation) || '<p class="sub">لا بيانات</p>'}</section>
<section class="slide"><div class="eyebrow">التوزيع</div><h2>حسب ${summary.nouns?.entityAr || 'المقاول/الفرع'}</h2>${bars(summary.byContractor) || '<p class="sub">لا بيانات</p>'}</section>
<section class="slide"><div class="eyebrow">الاتجاه</div><h2>شهريًا خلال الفترة</h2><div class="trend">${trend || '<p class="sub">لا بيانات مؤرخة</p>'}</div></section>
<section class="slide"><div class="eyebrow">ملخص الفترة</div><h2>ما حدث في الفترة</h2>
  <ul class="points">${summary.summaryLines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
</section>
<script>let i=0;const s=[...document.querySelectorAll('.slide')];addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key===' '){i=Math.min(s.length-1,i+1)}if(e.key==='ArrowRight'){i=Math.max(0,i-1)}s[i].scrollIntoView({behavior:'smooth'})});</script>
</body></html>`;
}
