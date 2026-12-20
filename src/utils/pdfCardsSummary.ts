import {
  classifyReportDelay,
  clampDelayForAverage,
  complianceRate,
  type CustomColumn,
  type DelayStatusFilter,
  type ReportRecord,
} from './reportLogic';
import {
  buildPdfPageCss,
  normalizePdfExportConfig,
  type PdfExportConfig,
} from './pdfExportConfig';

export interface PdfCardsFilterContext {
  scopeLabel?: string;
  searchQuery?: string;
  contractorFilter?: string;
  selectedContractors?: string[];
  reportTypeFilter?: string;
  delayStatusFilter?: DelayStatusFilter;
  minDelayMinutes?: number | null;
  maxDelayMinutes?: number | null;
  dateFrom?: string;
  dateTo?: string;
  quickFilterMode?: string;
  maxDelayThreshold?: number;
}

export interface PdfCardsSummaryKpis {
  totalCount: number;
  exceededCount: number;
  onTimeCount: number;
  slaComplianceRate: number | null;
  avgDelayMinutes: number;
  maxDelayMinutes: number;
  minDelayMinutes: number;
  withImagesCount: number;
  contractorsCount: number;
}

export interface PdfCardsContractorRow {
  contractor: string;
  count: number;
  exceededCount: number;
  onTimeCount: number;
  avgDelayMinutes: number;
  slaRate: number | null;
}

export interface PdfCardCustomField {
  label: string;
  value: string;
  isImage: boolean;
}

export interface PdfStructuredCard {
  index: number;
  id: string;
  workOrder: string;
  contractor: string;
  reportType: string;
  location: string;
  operationDate: string;
  operationStartTime: string;
  whatsappReceivedTime: string;
  assignmentDate: string;
  assignmentTime: string;
  assignmentDelayMinutes: number;
  isExceeded: boolean;
  reportIssue: string;
  assignmentIssue: string;
  hasBeforeImage: boolean;
  hasAfterImage: boolean;
  beforeImageDataUrl: string;
  afterImageDataUrl: string;
  customFields: PdfCardCustomField[];
}

export interface FilteredCardsPdfSummary {
  generatedAtIso: string;
  scopeLabel: string;
  maxDelayThreshold: number;
  activeFilterTags: string[];
  kpis: PdfCardsSummaryKpis;
  contractorBreakdown: PdfCardsContractorRow[];
  cards: PdfStructuredCard[];
}

export interface BuildPdfCardsSummaryOptions {
  filterContext?: PdfCardsFilterContext;
  customColumns?: CustomColumn[];
  columnTitles?: Record<string, string>;
  language?: 'ar' | 'en';
  programName?: string;
}

export function buildActiveFilterTags(
  ctx: PdfCardsFilterContext | undefined,
  lang: 'ar' | 'en' = 'ar'
): string[] {
  if (!ctx) return [];
  const isEn = lang === 'en';
  const tags: string[] = [];

  if (ctx.scopeLabel) {
    tags.push(isEn ? `Scope: ${ctx.scopeLabel}` : `النطاق: ${ctx.scopeLabel}`);
  }

  const multiContractors = (ctx.selectedContractors || [])
    .map((c) => c.trim())
    .filter((c) => c && c !== 'ALL');
  if (multiContractors.length > 0) {
    tags.push(
      isEn
        ? `Contractors (${multiContractors.length}): ${multiContractors.join(', ')}`
        : `المقاولون (${multiContractors.length}): ${multiContractors.join('، ')}`
    );
  } else if (ctx.contractorFilter && ctx.contractorFilter !== 'ALL') {
    tags.push(
      isEn ? `Contractor: ${ctx.contractorFilter}` : `المقاول: ${ctx.contractorFilter}`
    );
  }

  if (ctx.reportTypeFilter && ctx.reportTypeFilter !== 'ALL') {
    tags.push(
      isEn ? `Report Type: ${ctx.reportTypeFilter}` : `نوع البلاغ: ${ctx.reportTypeFilter}`
    );
  }

  if (ctx.quickFilterMode === 'today') {
    tags.push(isEn ? 'Quick Filter: Registered Today' : 'تصفية: مسجلة اليوم');
  } else if (ctx.quickFilterMode === 'delayed') {
    tags.push(isEn ? 'Quick Filter: Delayed Only' : 'تصفية: المتأخرة فقط');
  }

  if (ctx.delayStatusFilter === 'exceeded') {
    tags.push(isEn ? 'Delay Status: Exceeded' : 'حالة التأخير: متجاوز');
  } else if (ctx.delayStatusFilter === 'on_time') {
    tags.push(isEn ? 'Delay Status: On Time' : 'حالة التأخير: ضمن المدة');
  }

  const hasMin = typeof ctx.minDelayMinutes === 'number' && ctx.minDelayMinutes > 0;
  const hasMax = typeof ctx.maxDelayMinutes === 'number' && ctx.maxDelayMinutes >= 0;
  if (hasMin || hasMax) {
    const minStr = hasMin ? `${ctx.minDelayMinutes}` : '0';
    const maxStr = hasMax ? `${ctx.maxDelayMinutes}` : '∞';
    tags.push(
      isEn
        ? `Delay Range: ${minStr} - ${maxStr} min`
        : `نطاق التأخير: ${minStr} - ${maxStr} د`
    );
  }

  if (ctx.dateFrom || ctx.dateTo) {
    tags.push(
      isEn
        ? `Date: ${ctx.dateFrom || '…'} → ${ctx.dateTo || '…'}`
        : `التاريخ: ${ctx.dateFrom || '…'} ← ${ctx.dateTo || '…'}`
    );
  }

  if (ctx.searchQuery && ctx.searchQuery.trim()) {
    tags.push(
      isEn ? `Search: "${ctx.searchQuery.trim()}"` : `بحث: "${ctx.searchQuery.trim()}"`
    );
  }

  return tags;
}

export function buildFilteredCardsPdfSummary(
  reports: ReportRecord[],
  options: BuildPdfCardsSummaryOptions = {}
): FilteredCardsPdfSummary {
  const lang = options.language === 'en' ? 'en' : 'ar';
  const ctx = options.filterContext || {};
  const threshold =
    typeof ctx.maxDelayThreshold === 'number' && ctx.maxDelayThreshold > 0
      ? ctx.maxDelayThreshold
      : 15;
  const scopeLabel =
    ctx.scopeLabel?.trim() || (lang === 'en' ? 'Filtered Selection' : 'البلاغات المصفاة');
  const customColumns = options.customColumns || [];

  let exceededCount = 0;
  let onTimeCount = 0;
  let delaySum = 0;
  let maxDelay = 0;
  let minDelay = reports.length > 0 ? Infinity : 0;
  let withImagesCount = 0;

  const byContractor = new Map<
    string,
    { count: number; exceeded: number; onTime: number; delaySum: number }
  >();

  const cards: PdfStructuredCard[] = reports.map((rec, idx) => {
    const delay = Number(rec.assignmentDelayMinutes) || 0;
    const cls = classifyReportDelay(rec, threshold);
    const isExceeded = cls === 'delayed';
    if (isExceeded) exceededCount += 1;
    if (cls === 'onTime') onTimeCount += 1;
    delaySum += clampDelayForAverage(delay);
    if (delay > maxDelay) maxDelay = delay;
    if (clampDelayForAverage(delay) < minDelay) minDelay = clampDelayForAverage(delay);
    const hasBeforeImage = Boolean(rec.beforeImageDataUrl);
    const hasAfterImage = Boolean(rec.afterImageDataUrl);
    if (hasBeforeImage || hasAfterImage) withImagesCount += 1;

    const cKey = (rec.contractor || '').trim() || (lang === 'en' ? 'Unspecified' : 'غير محدد');
    const cEntry = byContractor.get(cKey) || { count: 0, exceeded: 0, onTime: 0, delaySum: 0 };
    cEntry.count += 1;
    if (isExceeded) cEntry.exceeded += 1;
    if (cls === 'onTime') cEntry.onTime += 1;
    cEntry.delaySum += clampDelayForAverage(delay);
    byContractor.set(cKey, cEntry);

    const customFields: PdfCardCustomField[] = customColumns
      .map((col) => {
        const val =
          rec.customValues?.[col.id] ?? rec.customValues?.[col.name] ?? '';
        const isImage = col.type === 'image' || val.startsWith('data:image/');
        return {
          label: col.name,
          value: val,
          isImage,
        };
      })
      .filter((f) => Boolean(f.value));

    return {
      index: idx + 1,
      id: rec.id,
      workOrder: rec.workOrder || '—',
      contractor: rec.contractor || '—',
      reportType: rec.reportType || '—',
      location: rec.location || '—',
      operationDate: rec.operationDate || '—',
      operationStartTime: rec.operationStartTime || '—',
      whatsappReceivedTime: rec.whatsappReceivedTime || '—',
      assignmentDate: rec.assignmentDate || '—',
      assignmentTime: rec.assignmentTime || '—',
      assignmentDelayMinutes: delay,
      isExceeded,
      reportIssue: rec.reportIssue || '',
      assignmentIssue: rec.assignmentIssue || '',
      hasBeforeImage,
      hasAfterImage,
      beforeImageDataUrl: rec.beforeImageDataUrl || '',
      afterImageDataUrl: rec.afterImageDataUrl || '',
      customFields,
    };
  });

  const totalCount = reports.length;
  const slaComplianceRate = complianceRate(onTimeCount, totalCount);
  const avgDelayMinutes = totalCount > 0 ? Math.round(delaySum / totalCount) : 0;

  const contractorBreakdown: PdfCardsContractorRow[] = Array.from(byContractor.entries())
    .map(([contractor, stats]) => {
      return {
        contractor,
        count: stats.count,
        exceededCount: stats.exceeded,
        onTimeCount: stats.onTime,
        avgDelayMinutes: Math.round(stats.delaySum / stats.count),
        slaRate: complianceRate(stats.onTime, stats.count),
      };
    })
    .sort((a, b) => b.count - a.count || a.contractor.localeCompare(b.contractor, 'ar'));

  return {
    generatedAtIso: new Date().toISOString(),
    scopeLabel,
    maxDelayThreshold: threshold,
    activeFilterTags: buildActiveFilterTags(ctx, lang),
    kpis: {
      totalCount,
      exceededCount,
      onTimeCount,
      slaComplianceRate,
      avgDelayMinutes,
      maxDelayMinutes: maxDelay,
      minDelayMinutes: minDelay === Infinity ? 0 : minDelay,
      withImagesCount,
      contractorsCount: contractorBreakdown.length,
    },
    contractorBreakdown,
    cards,
  };
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeImageSrc(raw?: string): string {
  const clean = (raw || '').trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(clean)) {
    return clean;
  }
  return '';
}

export function buildStructuredCardsPdfDocumentHtml(
  summary: FilteredCardsPdfSummary,
  options: {
    language?: 'ar' | 'en';
    includeImages?: boolean;
    columns?: 2 | 3;
    programName?: string;
    pdfConfig?: Partial<PdfExportConfig>;
  } = {}
): string {
  const isEn = options.language === 'en';
  const dir = isEn ? 'ltr' : 'rtl';
  const includeImages = options.includeImages ?? true;
  const cols = options.columns === 3 ? 3 : 2;
  const pdfCfg = options.pdfConfig ? normalizePdfExportConfig(options.pdfConfig) : null;
  const pageCss = pdfCfg
    ? buildPdfPageCss(pdfCfg)
    : '@page { size: A4 landscape; margin: 10mm; }';
  const headerBorderColor = pdfCfg?.headerBorderColor || '#1E3A5F';
  const headerAlign =
    pdfCfg?.headerTextAlign === 'center'
      ? 'center'
      : pdfCfg?.headerTextAlign === 'end'
        ? isEn
          ? 'right'
          : 'left'
        : isEn
          ? 'left'
          : 'right';
  const showProgramName = pdfCfg ? pdfCfg.showProgramName : true;
  const showExportDate = pdfCfg ? pdfCfg.showExportDate : true;
  const programName = escapeHtml(
    options.programName || (isEn ? 'Operations Follow-up System' : 'نظام المتابعة')
  );
  const customHeaderTitle = pdfCfg?.headerTitle ? escapeHtml(pdfCfg.headerTitle) : '';
  const customHeaderSubtitle = pdfCfg?.headerSubtitle ? escapeHtml(pdfCfg.headerSubtitle) : '';
  const footerText = pdfCfg?.footerText ? escapeHtml(pdfCfg.footerText) : '';
  const dateDisplay = new Date(summary.generatedAtIso).toLocaleDateString('en-GB');

  const filterTagsHtml =
    summary.activeFilterTags.length > 0
      ? `<div class="filters">${summary.activeFilterTags
          .map((t) => `<span class="tag">${escapeHtml(t)}</span>`)
          .join('')}</div>`
      : '';

  const breakdownHtml =
    summary.contractorBreakdown.length > 0
      ? `<section class="breakdown">
          <h2>${isEn ? 'Contractor Summary Breakdown' : 'ملخص التوزيع حسب المقاول'}</h2>
          <table>
            <thead>
              <tr>
                <th>${isEn ? 'Contractor' : 'المقاول'}</th>
                <th>${isEn ? 'Cards' : 'البلاغات'}</th>
                <th>${isEn ? 'On Time' : 'ضمن المهلة'}</th>
                <th>${isEn ? 'Exceeded' : 'تجاوز'}</th>
                <th>${isEn ? 'Avg Delay' : 'متوسط التأخير'}</th>
                <th>${isEn ? 'SLA %' : 'نسبة الالتزام'}</th>
              </tr>
            </thead>
            <tbody>
              ${summary.contractorBreakdown
                .map(
                  (row) => `<tr>
                    <td>${escapeHtml(row.contractor)}</td>
                    <td class="num">${row.count}</td>
                    <td class="num ok">${row.onTimeCount}</td>
                    <td class="num ${row.exceededCount > 0 ? 'bad' : ''}">${row.exceededCount}</td>
                    <td class="num">${row.avgDelayMinutes} ${isEn ? 'm' : 'د'}</td>
                    <td class="num">${row.slaRate === null ? '—' : `${row.slaRate}%`}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </section>`
      : '';

  const cardsHtml = summary.cards
    .map((card) => {
      const beforeSafe = includeImages ? sanitizeImageSrc(card.beforeImageDataUrl) : '';
      const afterSafe = includeImages ? sanitizeImageSrc(card.afterImageDataUrl) : '';
      const customHtml =
        card.customFields.length > 0
          ? `<div class="custom-fields">${card.customFields
              .filter((cf) => !cf.isImage)
              .map(
                (cf) =>
                  `<div><span>${escapeHtml(cf.label)}:</span> <strong>${escapeHtml(cf.value)}</strong></div>`
              )
              .join('')}</div>`
          : '';
      const imagesHtml =
        beforeSafe || afterSafe
          ? `<div class="photos">
              ${beforeSafe ? `<figure><img src="${beforeSafe}" alt="${isEn ? 'Before' : 'قبل'}" /><figcaption>${isEn ? 'Before' : 'قبل'}</figcaption></figure>` : ''}
              ${afterSafe ? `<figure><img src="${afterSafe}" alt="${isEn ? 'After' : 'بعد'}" /><figcaption>${isEn ? 'After' : 'بعد'}</figcaption></figure>` : ''}
            </div>`
          : '';

      return `<article class="card ${card.isExceeded ? 'card-over' : 'card-ok'}">
        <header class="card-head">
          <div>
            <span class="idx">#${card.index}</span>
            <strong class="wo" dir="ltr">${escapeHtml(card.workOrder)}</strong>
          </div>
          <span class="badge ${card.isExceeded ? 'badge-over' : 'badge-ok'}">
            ${card.assignmentDelayMinutes} ${isEn ? 'm' : 'د'} · ${
        card.isExceeded
          ? isEn
            ? 'Exceeded'
            : 'تجاوز'
          : isEn
          ? 'On Time'
          : 'ضمن المهلة'
      }
          </span>
        </header>
        <div class="meta">
          <div><strong>${escapeHtml(card.contractor)}</strong> · ${escapeHtml(card.reportType)}</div>
          <div class="loc">${isEn ? 'Location:' : 'الموقع:'} ${escapeHtml(card.location)}</div>
        </div>
        <div class="times">
          <div><span>${isEn ? 'Op Date:' : 'تاريخ العملية:'}</span> <b>${escapeHtml(card.operationDate)}</b></div>
          <div><span>${isEn ? 'Start:' : 'البدء:'}</span> <b>${escapeHtml(card.operationStartTime)}</b></div>
          <div><span>${isEn ? 'Assign Date:' : 'تاريخ الإسناد:'}</span> <b>${escapeHtml(card.assignmentDate)}</b></div>
          <div><span>${isEn ? 'Assign Time:' : 'وقت الإسناد:'}</span> <b>${escapeHtml(card.assignmentTime)}</b></div>
        </div>
        ${
          card.reportIssue || card.assignmentIssue
            ? `<div class="issues">
                ${card.reportIssue ? `<div><span>${isEn ? 'Report Issue:' : 'مشكلة البلاغ:'}</span> ${escapeHtml(card.reportIssue)}</div>` : ''}
                ${card.assignmentIssue ? `<div><span>${isEn ? 'Assign Issue:' : 'مشكلة الإسناد:'}</span> ${escapeHtml(card.assignmentIssue)}</div>` : ''}
              </div>`
            : ''
        }
        ${customHtml}
        ${imagesHtml}
      </article>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'ar'}" dir="${dir}">
<head>
<meta charset="utf-8" />
<title>${isEn ? 'Filtered Report Cards PDF Summary' : 'ملخص بطاقات البلاغات المصفاة'}</title>
<style>
  ${pageCss}
  * { box-sizing: border-box; }
  body { font-family: "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 18px; }
  .sheet-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid ${headerBorderColor}; padding-bottom: 10px; margin-bottom: 12px; text-align: ${headerAlign}; }
  .sheet-head h1 { margin: 0; font-size: 18px; color: ${headerBorderColor}; }
  .sheet-head p { margin: 4px 0 0; font-size: 11px; color: #475569; }
  .sheet-foot { margin-top: 16px; border-top: 1px solid #cbd5e1; padding-top: 8px; font-size: 10px; color: #64748b; display: flex; justify-content: space-between; align-items: center; }
  .filters { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .tag { background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; border-radius: 6px; padding: 3px 8px; font-size: 10px; font-weight: 600; }
  .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
  .kpi small { display: block; font-size: 10px; color: #64748b; }
  .kpi strong { font-size: 15px; color: #0f172a; }
  .breakdown { margin-bottom: 14px; }
  .breakdown h2 { font-size: 12px; margin: 0 0 6px; color: #1E3A5F; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5px; text-align: center; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 6px; }
  th { background: #1E3A5F; color: #fff; }
  .ok { color: #047857; font-weight: 700; }
  .bad { color: #b91c1c; font-weight: 700; }
  .cards-grid { display: grid; grid-template-columns: repeat(${cols}, minmax(0, 1fr)); gap: 10px; }
  .card { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px; background: #ffffff; break-inside: avoid; page-break-inside: avoid; }
  .card-over { border-color: #fca5a5; background: #fffafa; }
  .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
  .idx { display: inline-block; background: #1E3A5F; color: #fff; border-radius: 4px; padding: 1px 6px; font-size: 10px; font-weight: 700; margin-inline-end: 6px; }
  .wo { font-family: monospace; font-size: 12px; }
  .badge { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 6px; white-space: nowrap; }
  .badge-ok { background: #dcfce7; color: #166534; }
  .badge-over { background: #fee2e2; color: #991b1b; }
  .meta { font-size: 11px; margin-bottom: 6px; color: #1e293b; }
  .loc { color: #475569; font-size: 10px; margin-top: 2px; }
  .times { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; font-size: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px; margin-bottom: 6px; }
  .times span { color: #64748b; }
  .issues, .custom-fields { font-size: 10px; color: #334155; margin-top: 4px; }
  .issues span, .custom-fields span { font-weight: 700; color: #475569; }
  .photos { display: flex; gap: 8px; margin-top: 6px; }
  .photos figure { margin: 0; text-align: center; }
  .photos img { width: 64px; height: 48px; object-fit: cover; border-radius: 4px; border: 1px solid #cbd5e1; }
  .photos figcaption { font-size: 9px; color: #64748b; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
  <header class="sheet-head">
    <div style="flex:1;min-width:0;">
      <h1>${
        customHeaderTitle ||
        `${showProgramName ? `${programName} — ` : ''}${
          isEn ? 'Filtered Report Cards PDF Summary' : 'ملخص بطاقات البلاغات المصفاة (PDF)'
        }`
      }</h1>
      <p>${
        customHeaderSubtitle
          ? `${customHeaderSubtitle} · `
          : ''
      }${isEn ? `Scope: ${escapeHtml(summary.scopeLabel)} · Cards: ${summary.kpis.totalCount} · Threshold: ${summary.maxDelayThreshold}m` : `النطاق: ${escapeHtml(summary.scopeLabel)} · عدد البطاقات: ${summary.kpis.totalCount} · حد التأخير: ${summary.maxDelayThreshold} دقيقة`}</p>
    </div>
    ${showExportDate ? `<div style="font-size:11px;color:#64748b;font-family:monospace;white-space:nowrap;margin-inline-start:12px;">${dateDisplay}</div>` : ''}
  </header>
  ${filterTagsHtml}
  <section class="kpis">
    <div class="kpi"><small>${isEn ? 'Filtered Cards' : 'إجمالي البطاقات'}</small><strong>${summary.kpis.totalCount}</strong></div>
    <div class="kpi"><small>${isEn ? 'On Time' : 'ضمن المدة'}</small><strong class="ok">${summary.kpis.onTimeCount}</strong></div>
    <div class="kpi"><small>${isEn ? 'Exceeded' : 'متجاوزة'}</small><strong class="bad">${summary.kpis.exceededCount}</strong></div>
    <div class="kpi"><small>${isEn ? 'SLA Compliance' : 'نسبة الالتزام'}</small><strong>${summary.kpis.slaComplianceRate === null ? '—' : `${summary.kpis.slaComplianceRate}%`}</strong></div>
    <div class="kpi"><small>${isEn ? 'Avg / Peak Delay' : 'متوسط / أقصى تأخير'}</small><strong>${summary.kpis.avgDelayMinutes} / ${summary.kpis.maxDelayMinutes} ${isEn ? 'm' : 'د'}</strong></div>
  </section>
  ${breakdownHtml}
  <section class="cards-grid">${cardsHtml}</section>
  ${
    footerText
      ? `<footer class="sheet-foot"><span>${footerText}</span><span>${showExportDate ? dateDisplay : ''}</span></footer>`
      : ''
  }
</body>
</html>`;
}
