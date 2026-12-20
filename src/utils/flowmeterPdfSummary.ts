/**
 * ملخص PDF جميل لقالب قراءة الفلوميتر + الكمية، يصلح للعرض/التقديم:
 * صفحة طباعة مستقلة (RTL) بمؤشرات الشهر، رسم الاتجاه اليومي (SVG)،
 * ترتيب المناطق بأشرطة، جدول مؤشرات كل منطقة، والتحليل التلقائي.
 * تُفتح في نافذة طباعة فيحفظها المستخدم PDF، أو تُنزَّل HTML عند تعذر ذلك.
 */
import {
  computeRegionIndicators,
  type FlowmeterMonthData,
  type FlowmeterRegion,
} from './flowmeterMonthlyTemplate';
import {
  buildFlowmeterInsights,
  computeFlowmeterAnalysis,
  previousMonthKey,
} from './flowmeterAnalysis';
import { monthDayDates } from './flowmeterMonthlyTemplate';
import {
  buildPdfPageCss,
  normalizePdfExportConfig,
  type PdfExportConfig,
} from './pdfExportConfig';

export function escapeFlowmeterPdfHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2 });

const MONTH_NAMES_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export interface FlowmeterPdfSummaryParams {
  year: number;
  month: number;
  regions: readonly FlowmeterRegion[];
  data: FlowmeterMonthData;
  previousData?: FlowmeterMonthData;
  generatedAt?: Date;
  programName?: string;
  pdfConfig?: Partial<PdfExportConfig>;
}

/** رسم أعمدة الاتجاه اليومي كـSVG مستقل (بلا مكتبات) داخل صفحة الطباعة. */
function dailyTrendSvg(
  dailyTotals: Array<{ day: number; total: number }>
): string {
  const width = 760;
  const height = 220;
  const pad = 34;
  const max = Math.max(0, ...dailyTotals.map((d) => d.total));
  const min = Math.min(0, ...dailyTotals.map((d) => d.total));
  const span = max - min || 1;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const step = dailyTotals.length > 0 ? innerW / dailyTotals.length : innerW;
  const barW = Math.max(4, step * 0.62);
  const y = (v: number) => pad + ((max - v) / span) * innerH;
  const zeroY = y(0);
  const bars = dailyTotals
    .map((d, i) => {
      const x = pad + i * step + (step - barW) / 2;
      const top = Math.min(y(d.total), zeroY);
      const h = Math.max(1, Math.abs(y(d.total) - zeroY));
      const color = d.total < 0 ? '#e11d48' : '#0284c7';
      const label =
        d.day === 1 || d.day % 5 === 0 || d.day === dailyTotals.length
          ? `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="10" fill="#64748b">${d.day}</text>`
          : '';
      return `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${color}"><title>يوم ${d.day}: ${fmt(d.total)}</title></rect>${label}`;
    })
    .join('');
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="اتجاه إجمالي الكمية اليومي">
    <line x1="${pad}" y1="${zeroY.toFixed(1)}" x2="${width - pad}" y2="${zeroY.toFixed(1)}" stroke="#cbd5e1" stroke-width="1"/>
    <text x="${width - pad}" y="${pad - 12}" text-anchor="end" font-size="11" fill="#64748b">الأعلى: ${fmt(max)}</text>
    ${bars}
  </svg>`;
}

export function buildFlowmeterPdfSummaryHtml(
  params: FlowmeterPdfSummaryParams
): string {
  const { year, month, regions, data } = params;
  const dates = monthDayDates(year, month);
  const prev = previousMonthKey(year, month);
  const analysis = computeFlowmeterAnalysis({
    data,
    dates,
    regions,
    previousData: params.previousData,
    previousDates: monthDayDates(prev.year, prev.month),
  });
  const insights = buildFlowmeterInsights(analysis);
  const monthLabel = `${MONTH_NAMES_AR[month - 1] || month} ${year}`;
  const generatedAt = params.generatedAt ?? new Date();
  const programName = escapeFlowmeterPdfHtml(params.programName || 'نظام المتابعة');
  const pdfCfg = params.pdfConfig ? normalizePdfExportConfig(params.pdfConfig) : null;
  const pageCss = pdfCfg
    ? buildPdfPageCss(pdfCfg)
    : '@page { size: A4; margin: 14mm; }';
  const coverTitle = pdfCfg?.headerTitle
    ? escapeFlowmeterPdfHtml(pdfCfg.headerTitle)
    : 'ملخص قراءة الفلوميتر + الكمية';
  const coverSubtitle = pdfCfg?.headerSubtitle
    ? `${escapeFlowmeterPdfHtml(pdfCfg.headerSubtitle)} — ${escapeFlowmeterPdfHtml(monthLabel)}`
    : `تقرير شهري للعرض والتقديم — ${escapeFlowmeterPdfHtml(monthLabel)}`;
  const showProgramName = pdfCfg ? pdfCfg.showProgramName : true;
  const showExportDate = pdfCfg ? pdfCfg.showExportDate : true;
  const footerLeft = pdfCfg?.footerText
    ? escapeFlowmeterPdfHtml(pdfCfg.footerText)
    : `${programName} — قراءة الفلوميتر + الكمية`;
  const change = analysis.previous.changePercent;
  const maxRegionTotal = Math.max(0, ...analysis.ranking.map((r) => r.total));

  const kpis: Array<{ label: string; value: string; hint: string }> = [
    {
      label: 'إجمالي كمية الشهر',
      value: fmt(analysis.total),
      hint: `${analysis.readingsCount} قراءة كاملة${analysis.partialReadingsCount ? ` + ${analysis.partialReadingsCount} ناقصة` : ''}`,
    },
    {
      label: 'المتوسط اليومي',
      value: fmt(analysis.dailyAverage),
      hint: `على ${analysis.filledDaysCount} يوم معبأ`,
    },
    {
      label: 'أعلى منطقة',
      value: analysis.topRegion ? analysis.topRegion.name : '—',
      hint: analysis.topRegion
        ? `${fmt(analysis.topRegion.total)} (${fmt(analysis.topRegion.sharePercent)}% من الإجمالي)`
        : 'لا توجد قراءات بعد',
    },
    {
      label: 'نسبة اكتمال التعبئة',
      value: `${analysis.completionPercent}%`,
      hint: `${analysis.filledRegions}/${analysis.regionsCount} منطقة معبأة`,
    },
    {
      label: 'التغير عن الشهر السابق',
      value:
        analysis.previous.hasData && change !== null
          ? `${change >= 0 ? '+' : ''}${fmt(change)}%`
          : '—',
      hint: analysis.previous.hasData
        ? `مقارنة بـ${prev.key} (${fmt(analysis.previous.total)})`
        : `لا بيانات للشهر السابق (${prev.key})`,
    },
    {
      label: 'قراءات سالبة / شاذة',
      value: `${analysis.negatives.length} / ${analysis.spikes.length}`,
      hint: 'سالبة (بعد < قبل) / قفزات فوق متوسط المنطقة',
    },
  ];

  const rankingRows = analysis.ranking
    .map((r, i) => {
      const widthPct =
        maxRegionTotal > 0 ? Math.max(0, (r.total / maxRegionTotal) * 100) : 0;
      return `<tr>
        <td class="num">${i + 1}</td>
        <td class="name">${escapeFlowmeterPdfHtml(r.name)}</td>
        <td class="bar-cell"><div class="bar-track"><div class="bar-fill${r.total < 0 ? ' neg' : ''}" style="width:${widthPct.toFixed(1)}%"></div></div></td>
        <td class="num strong">${fmt(r.total)}</td>
        <td class="num">${fmt(r.sharePercent)}%</td>
        <td class="num">${r.filledDays}/${dates.length}</td>
        <td class="num">${r.completionPercent}%</td>
        <td class="num">${r.changePercent === null ? '—' : `${r.changePercent >= 0 ? '+' : ''}${fmt(r.changePercent)}%`}</td>
      </tr>`;
    })
    .join('');

  const indicatorRows = regions
    .map((region) => {
      const ind = computeRegionIndicators(data[region.name], dates);
      return `<tr>
        <td class="name">${escapeFlowmeterPdfHtml(region.name)}</td>
        <td dir="ltr" class="city">${escapeFlowmeterPdfHtml(region.city || '—')}</td>
        <td class="num strong">${fmt(ind.total)}</td>
        <td class="num">${fmt(ind.dailyAverage)}</td>
        <td class="num">${ind.maxDay ? `${fmt(ind.maxDay.quantity)} (${ind.maxDay.date})` : '—'}</td>
        <td class="num">${ind.filledDays}/${dates.length}</td>
        <td class="num">${ind.completionPercent}%</td>
        <td class="num">${ind.lastReading ? `${fmt(ind.lastReading.value)} (${ind.lastReading.date})` : '—'}</td>
        <td class="num${ind.negativeDays ? ' bad' : ''}">${ind.negativeDays}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"/>
<title>ملخص قراءة الفلوميتر + الكمية — ${escapeFlowmeterPdfHtml(monthLabel)}</title>
<style>
  ${pageCss}
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #0f172a; margin: 0; background: #fff; }
  .cover { background: linear-gradient(135deg, #082f49, #0c4a6e 55%, #0369a1); color: #fff; border-radius: 18px; padding: 26px 28px; margin-bottom: 18px; }
  .cover .program { font-size: 12px; font-weight: 700; color: #7dd3fc; letter-spacing: .02em; }
  .cover h1 { margin: 6px 0 4px; font-size: 26px; }
  .cover .sub { font-size: 13px; color: #e0f2fe; }
  .cover .meta { margin-top: 14px; display: flex; gap: 10px; flex-wrap: wrap; font-size: 12px; }
  .cover .meta span { background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.25); padding: 5px 12px; border-radius: 999px; }
  .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 18px; }
  .kpi { border: 1px solid #e2e8f0; border-top: 4px solid #0284c7; border-radius: 14px; padding: 14px; background: #f8fafc; page-break-inside: avoid; }
  .kpi .label { font-size: 11px; font-weight: 700; color: #64748b; }
  .kpi .value { font-size: 22px; font-weight: 800; margin: 4px 0 2px; overflow-wrap: anywhere; }
  .kpi .hint { font-size: 11px; color: #64748b; }
  section { margin-bottom: 20px; page-break-inside: avoid; }
  section.long { page-break-inside: auto; }
  h2 { font-size: 16px; color: #0c4a6e; border-bottom: 2px solid #bae6fd; padding-bottom: 6px; margin: 0 0 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { background: #0c4a6e; color: #fff; padding: 8px; text-align: start; }
  td { padding: 7px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: middle; }
  tr:nth-child(even) td { background: #f8fafc; }
  td.num, th.num { text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
  td.strong { font-weight: 800; color: #0369a1; }
  td.bad { color: #e11d48; font-weight: 800; }
  td.name { font-weight: 700; }
  td.city { color: #64748b; text-align: left; }
  .bar-cell { width: 26%; }
  .bar-track { height: 12px; background: #e2e8f0; border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; background: linear-gradient(90deg, #38bdf8, #0284c7); border-radius: 999px; }
  .bar-fill.neg { background: #f43f5e; }
  .insights { background: #fffbeb; border: 1px solid #fcd34d; border-radius: 14px; padding: 16px 20px; }
  .insights li { margin: 6px 0; font-size: 13px; line-height: 1.7; }
  .empty { color: #64748b; font-size: 13px; }
  footer { margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 10px; font-size: 11px; color: #94a3b8; display: flex; justify-content: space-between; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
</head>
<body>
  <div class="cover">
    ${showProgramName ? `<div class="program">${programName}</div>` : ''}
    <h1>${coverTitle}</h1>
    <div class="sub">${coverSubtitle}</div>
    <div class="meta">
      <span>${regions.length} منطقة / مدينة</span>
      <span>${dates.length} يوم</span>
      <span>إجمالي الكمية: ${fmt(analysis.total)}</span>
      ${showExportDate ? `<span>أُنشئ في ${generatedAt.toLocaleDateString('en-GB')}</span>` : ''}
    </div>
  </div>

  <div class="kpis">
    ${kpis
      .map(
        (k) => `<div class="kpi"><div class="label">${escapeFlowmeterPdfHtml(k.label)}</div><div class="value">${escapeFlowmeterPdfHtml(k.value)}</div><div class="hint">${escapeFlowmeterPdfHtml(k.hint)}</div></div>`
      )
      .join('')}
  </div>

  <section>
    <h2>اتجاه إجمالي الكمية اليومي عبر الشهر</h2>
    ${
      analysis.readingsCount > 0
        ? dailyTrendSvg(analysis.dailyTotals)
        : '<p class="empty">لا توجد قراءات كاملة في هذا الشهر بعد لعرض الاتجاه اليومي.</p>'
    }
    ${
      analysis.peakDay
        ? `<p class="empty">يوم الذروة ${analysis.peakDay.date} بإجمالي ${fmt(analysis.peakDay.total)}${analysis.lowDay && analysis.lowDay.date !== analysis.peakDay.date ? ` · أقل يوم معبأ ${analysis.lowDay.date} بإجمالي ${fmt(analysis.lowDay.total)}` : ''}</p>`
        : ''
    }
  </section>

  <section class="long">
    <h2>ترتيب المناطق حسب إجمالي كمية الشهر</h2>
    <table>
      <thead><tr><th class="num">#</th><th>المنطقة / المدينة</th><th></th><th class="num">الإجمالي</th><th class="num">النسبة</th><th class="num">الأيام المعبأة</th><th class="num">الاكتمال</th><th class="num">عن الشهر السابق</th></tr></thead>
      <tbody>${rankingRows}</tbody>
    </table>
  </section>

  <section>
    <h2>التحليل والتنبيهات التلقائية</h2>
    <div class="insights"><ul>${insights.map((line) => `<li>${escapeFlowmeterPdfHtml(line)}</li>`).join('')}</ul></div>
  </section>

  <section class="long">
    <h2>مؤشرات كل منطقة — ${escapeFlowmeterPdfHtml(monthLabel)}</h2>
    <table>
      <thead><tr><th>المنطقة</th><th>CITY</th><th class="num">إجمالي الشهر</th><th class="num">المتوسط اليومي</th><th class="num">أعلى يوم</th><th class="num">الأيام المعبأة</th><th class="num">الاكتمال</th><th class="num">آخر قراءة</th><th class="num">أيام سالبة</th></tr></thead>
      <tbody>${indicatorRows}</tbody>
    </table>
  </section>

  <footer><span>${footerLeft}</span><span>${escapeFlowmeterPdfHtml(monthLabel)}</span></footer>
</body>
</html>`;
}
