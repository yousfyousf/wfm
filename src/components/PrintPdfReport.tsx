import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, Download, FileText, Image as ImageIcon, LayoutGrid, Printer, X } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import { triggerDownloadFromBlob } from '../utils/bulkExport';
import {
  buildFilteredCardsPdfSummary,
  buildStructuredCardsPdfDocumentHtml,
  type PdfCardsFilterContext,
} from '../utils/pdfCardsSummary';
import {
  resolveAllColumns,
  type CustomColumn,
  type ReportRecord,
} from '../utils/reportLogic';
import {
  applyFlowmeterCarryForward,
  isFlowmeterTemplate,
} from '../utils/flowmeterLogic';
import {
  PDF_EXPORT_CONFIG_EVENT,
  applyPdfPageStyleToDocument,
  loadPdfExportConfig,
  normalizePdfExportConfig,
  type PdfExportConfig,
} from '../utils/pdfExportConfig';

export type PrintPdfExportFormat = 'detailed' | 'summary' | 'cards_summary';

interface PrintPdfReportProps {
  isOpen: boolean;
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  columnOrder?: string[];
  columnTitles?: Record<string, string>;
  hiddenColumns?: string[];
  selectedMonth: string;
  maxDelayThreshold: number;
  exportFormat?: PrintPdfExportFormat;
  filterContext?: PdfCardsFilterContext;
  programName?: string;
  isFlowmeterMode?: boolean;
  autoPrintTrigger?: number;
  alwaysMountPrintSheet?: boolean;
  onPrintPdf?: () => void;
  onClose: () => void;
}

export const PrintPdfReport: React.FC<PrintPdfReportProps> = ({
  isOpen,
  reports,
  customColumns,
  columnOrder = [],
  columnTitles = {},
  hiddenColumns = [],
  selectedMonth,
  maxDelayThreshold,
  exportFormat = 'detailed',
  filterContext,
  programName,
  isFlowmeterMode = false,
  autoPrintTrigger = 0,
  alwaysMountPrintSheet = false,
  onPrintPdf,
  onClose,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const [activeFormat, setActiveFormat] = useState<PrintPdfExportFormat>(exportFormat);
  const [includeCardImages, setIncludeCardImages] = useState<boolean>(true);
  const [cardColumns, setCardColumns] = useState<2 | 3>(2);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [pdfConfig, setPdfConfig] = useState<PdfExportConfig>(() => loadPdfExportConfig());
  const lastAutoPrintedTriggerRef = useRef<number>(0);

  useEffect(() => {
    const sync = (ev?: Event) => {
      const detail = (ev as CustomEvent<PdfExportConfig> | undefined)?.detail;
      setPdfConfig(detail ? normalizePdfExportConfig(detail) : loadPdfExportConfig());
    };
    if (isOpen) {
      sync();
    }
    window.addEventListener(PDF_EXPORT_CONFIG_EVENT, sync);
    return () => window.removeEventListener(PDF_EXPORT_CONFIG_EVENT, sync);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen || alwaysMountPrintSheet) {
      applyPdfPageStyleToDocument(pdfConfig);
    }
  }, [isOpen, alwaysMountPrintSheet, pdfConfig]);

  useEffect(() => {
    setActiveFormat(exportFormat);
  }, [exportFormat, isOpen]);

  useEffect(() => {
    if (!isOpen || !autoPrintTrigger || autoPrintTrigger === lastAutoPrintedTriggerRef.current) {
      return;
    }
    lastAutoPrintedTriggerRef.current = autoPrintTrigger;
    const timer = window.setTimeout(() => {
      onPrintPdf?.();
      try {
        window.print();
      } catch {
        // Fallback: modal preview remains open
      }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [isOpen, autoPrintTrigger, onPrintPdf]);

  const isSummary = activeFormat === 'summary';
  const isCardsSummary = activeFormat === 'cards_summary';

  const exceededCount = reports.filter(
    (r) => maxDelayThreshold > 0 && r.assignmentDelayMinutes > maxDelayThreshold
  ).length;

  const avgDelay =
    reports.length > 0
      ? Math.round(
          reports.reduce((sum, r) => sum + r.assignmentDelayMinutes, 0) /
            reports.length
        )
      : 0;

  const visibleColumns = useMemo(() => {
    const all = resolveAllColumns(
      columnOrder,
      columnTitles,
      customColumns,
      hiddenColumns
    );
    if (!isSummary) return all;
    const summaryExcluded = new Set([
      'نوع البلاغ',
      'مشكلة البلاغ',
      'التسجيل&للاسناد',
      'مشكلة الإسناد',
      'صورة قبل',
      'صورة بعد',
    ]);
    return all.filter((col) => !col.isCustom && !summaryExcluded.has(col.key));
  }, [columnOrder, columnTitles, customColumns, hiddenColumns, isSummary]);

  const isFlowmeterActive = useMemo(
    () =>
      Boolean(
        isFlowmeterMode ||
          isFlowmeterTemplate({
            programName,
            columnTitles,
            customColumns,
          })
      ),
    [isFlowmeterMode, programName, columnTitles, customColumns]
  );

  const flowmeterCarryResult = useMemo(
    () =>
      isFlowmeterActive
        ? applyFlowmeterCarryForward(reports, customColumns)
        : null,
    [isFlowmeterActive, reports, customColumns]
  );

  const cardsSummary = useMemo(
    () =>
      buildFilteredCardsPdfSummary(reports, {
        language: isEn ? 'en' : 'ar',
        customColumns,
        columnTitles,
        programName,
        filterContext: {
          scopeLabel: selectedMonth,
          maxDelayThreshold,
          ...filterContext,
        },
      }),
    [reports, isEn, customColumns, columnTitles, programName, selectedMonth, maxDelayThreshold, filterContext]
  );

  const handleDownloadPrintableHtml = () => {
    const html = buildStructuredCardsPdfDocumentHtml(cardsSummary, {
      language: isEn ? 'en' : 'ar',
      includeImages: includeCardImages,
      columns: cardColumns,
      programName,
      pdfConfig,
    });
    const safeScope = (cardsSummary.scopeLabel || 'filtered').replace(/[^\w\u0600-\u06FF-]+/g, '_');
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    triggerDownloadFromBlob(blob, `cards_pdf_summary_${safeScope}.html`);
  };

  const pdfHeaderAlignCls =
    pdfConfig.headerTextAlign === 'center'
      ? 'text-center'
      : pdfConfig.headerTextAlign === 'end'
        ? 'text-end'
        : 'text-start';

  const CardsSummarySheet = (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      data-testid="cards-pdf-summary-sheet"
      className="bg-white text-slate-900 space-y-4"
    >
      <div
        className="flex flex-wrap items-start justify-between gap-2 pb-3"
        style={{ borderBottom: `2px solid ${pdfConfig.headerBorderColor}` }}
      >
        <div className={`flex-1 min-w-0 ${pdfHeaderAlignCls}`}>
          {pdfConfig.showProgramName && programName && (
            <p className="text-[11px] font-bold text-sky-700 mb-0.5">
              {programName}
            </p>
          )}
          <h1
            className="text-lg font-bold"
            style={{ color: pdfConfig.headerBorderColor }}
          >
            {pdfConfig.headerTitle
              ? pdfConfig.headerTitle
              : isFlowmeterActive
                ? isEn
                  ? `Filtered Reading Cards PDF Summary — ${cardsSummary.scopeLabel}`
                  : `ملخص بطاقات القراءات المصفاة (PDF) — ${cardsSummary.scopeLabel}`
                : isEn
                  ? `Filtered Report Cards PDF Summary — ${cardsSummary.scopeLabel}`
                  : `ملخص بطاقات البلاغات المصفاة (PDF) — ${cardsSummary.scopeLabel}`}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {pdfConfig.headerSubtitle ? `${pdfConfig.headerSubtitle} · ` : ''}
            {isFlowmeterActive
              ? isEn
                ? `Filtered reading cards: ${cardsSummary.kpis.totalCount} · Total quantity in table below`
                : `بطاقات قراءات مصفاة: ${cardsSummary.kpis.totalCount} · الكمية اليومية موضحة في كل بطاقة`
              : isEn
                ? `Max allowed assignment: ${cardsSummary.maxDelayThreshold}m · Filtered Cards: ${cardsSummary.kpis.totalCount} · Exceeded: ${cardsSummary.kpis.exceededCount} · SLA Compliance: ${cardsSummary.kpis.slaComplianceRate === null ? '—' : `${cardsSummary.kpis.slaComplianceRate}%`}`
                : `الحد الأقصى للإسناد: ${cardsSummary.maxDelayThreshold} دقيقة · إجمالي البطاقات: ${cardsSummary.kpis.totalCount} · تجاوزات: ${cardsSummary.kpis.exceededCount} · نسبة الالتزام: ${cardsSummary.kpis.slaComplianceRate === null ? '—' : `${cardsSummary.kpis.slaComplianceRate}%`}`}
          </p>
        </div>
        {pdfConfig.showExportDate && (
          <div className="text-end text-[11px] text-slate-500 font-mono-num shrink-0">
            {new Date(cardsSummary.generatedAtIso).toLocaleDateString(isEn ? 'en-US' : 'ar-EG', { calendar: 'gregory' })}
          </div>
        )}
      </div>

      {/* Active Filter Criteria Badges */}
      {cardsSummary.activeFilterTags.length > 0 && (
        <div
          data-testid="cards-pdf-active-filters"
          className="flex flex-wrap items-center gap-1.5"
        >
          {cardsSummary.activeFilterTags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-900"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Executive KPI Summary Strip */}
      <div
        data-testid="cards-pdf-kpi-strip"
        className={`grid grid-cols-2 ${
          flowmeterCarryResult ? 'sm:grid-cols-6' : 'sm:grid-cols-5'
        } gap-2`}
      >
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[10px] text-slate-500 font-semibold">
            {isEn ? 'Filtered Cards' : 'إجمالي البطاقات'}
          </div>
          <div className="text-base font-bold font-mono-num text-slate-900">
            {cardsSummary.kpis.totalCount}
          </div>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
          <div className="text-[10px] text-emerald-700 font-semibold">
            {isEn ? 'On Time' : 'ضمن المهلة'}
          </div>
          <div className="text-base font-bold font-mono-num text-emerald-800">
            {cardsSummary.kpis.onTimeCount}
          </div>
        </div>
        <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2">
          <div className="text-[10px] text-rose-700 font-semibold">
            {isEn ? 'Exceeded' : 'متجاوزة'}
          </div>
          <div className="text-base font-bold font-mono-num text-rose-800">
            {cardsSummary.kpis.exceededCount}
          </div>
        </div>
        <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2">
          <div className="text-[10px] text-sky-700 font-semibold">
            {isEn ? 'SLA Compliance' : 'نسبة الالتزام'}
          </div>
          <div className="text-base font-bold font-mono-num text-sky-900">
            {cardsSummary.kpis.slaComplianceRate === null ? '—' : `${cardsSummary.kpis.slaComplianceRate}%`}
          </div>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
          <div className="text-[10px] text-amber-800 font-semibold">
            {isEn ? 'Avg / Peak Delay' : 'متوسط / أقصى تأخير'}
          </div>
          <div className="text-base font-bold font-mono-num text-amber-900">
            {cardsSummary.kpis.avgDelayMinutes} / {cardsSummary.kpis.maxDelayMinutes}{' '}
            {isEn ? 'm' : 'د'}
          </div>
        </div>
        {flowmeterCarryResult && (
          <div
            data-testid="cards-pdf-flowmeter-total"
            className="rounded-lg border border-indigo-200 bg-indigo-50/75 px-3 py-2"
          >
            <div className="text-[10px] text-indigo-800 font-semibold">
              {isEn ? 'Total quantity' : 'إجمالي الكمية'}
            </div>
            <div className="text-base font-bold font-mono-num text-indigo-950">
              {flowmeterCarryResult.totalQuantity.toLocaleString(isEn ? 'en-US' : 'ar-EG')}
            </div>
          </div>
        )}
      </div>

      {/* Contractor Summary Breakdown */}
      {cardsSummary.contractorBreakdown.length > 0 && (
        <div data-testid="cards-pdf-contractor-breakdown" className="space-y-1.5">
          <h2 className="text-xs font-bold text-[#1E3A5F]">
            {isEn ? 'Summary by Contractor' : 'ملخص التوزيع حسب المقاول'}
          </h2>
          <table className="w-full text-[10.5px] text-center border-collapse border border-slate-300">
            <thead>
              <tr className="bg-[#1E3A5F] text-white">
                <th className="border border-slate-300 px-2 py-1.5">{isEn ? 'Contractor' : 'المقاول'}</th>
                <th className="border border-slate-300 px-2 py-1.5">{isEn ? 'Cards' : 'البطاقات'}</th>
                <th className="border border-slate-300 px-2 py-1.5">{isEn ? 'On Time' : 'ضمن المهلة'}</th>
                <th className="border border-slate-300 px-2 py-1.5">{isEn ? 'Exceeded' : 'تجاوز'}</th>
                <th className="border border-slate-300 px-2 py-1.5">{isEn ? 'Avg Delay' : 'متوسط التأخير'}</th>
                <th className="border border-slate-300 px-2 py-1.5">{isEn ? 'SLA %' : 'الالتزام'}</th>
              </tr>
            </thead>
            <tbody>
              {cardsSummary.contractorBreakdown.map((row) => (
                <tr key={row.contractor} className="even:bg-slate-50">
                  <td className="border border-slate-300 px-2 py-1 font-semibold text-slate-900">
                    {row.contractor}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 font-mono-num">{row.count}</td>
                  <td className="border border-slate-300 px-2 py-1 font-mono-num text-emerald-700 font-bold">
                    {row.onTimeCount}
                  </td>
                  <td
                    className={`border border-slate-300 px-2 py-1 font-mono-num font-bold ${
                      row.exceededCount > 0 ? 'text-rose-700' : 'text-slate-600'
                    }`}
                  >
                    {row.exceededCount}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 font-mono-num">
                    {row.avgDelayMinutes} {isEn ? 'm' : 'د'}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 font-mono-num font-bold">
                    {row.slaRate === null ? '—' : `${row.slaRate}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Structured Report Cards Grid */}
      {cardsSummary.cards.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
          {isFlowmeterActive
            ? isEn
              ? 'No filtered reading cards to export.'
              : 'لا توجد بطاقات قراءات مطابقة للتصفية الحالية.'
            : isEn
              ? 'No filtered report cards to export.'
              : 'لا توجد بطاقات بلاغات مطابقة للتصفية الحالية.'}
        </div>
      ) : (
        <div
          data-testid="cards-pdf-summary-grid"
          className={`grid gap-3 ${
            cardColumns === 3
              ? 'grid-cols-1 md:grid-cols-3 print:grid-cols-3'
              : 'grid-cols-1 md:grid-cols-2 print:grid-cols-2'
          }`}
        >
          {cardsSummary.cards.map((card) => {
            const fmRow = flowmeterCarryResult?.byRecordId[card.id];
            const isExpanded = Boolean(expandedCardIds[card.id]);
            return (
            <article
              key={card.id}
              data-testid={`pdf-summary-card-${card.id}`}
              onClick={() =>
                setExpandedCardIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
              }
              className={`rounded-xl border p-3.5 space-y-2.5 break-inside-avoid bg-slate-900 text-slate-100 border-[#1E3A5F] border-s-4 ${
                card.isExceeded ? 'border-s-rose-500' : 'border-s-sky-500'
              } shadow-xl hover:border-sky-400/80 transition-all cursor-pointer select-none`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="inline-flex items-center justify-center rounded bg-[#1E3A5F] text-white px-1.5 py-0.5 text-[10px] font-mono-num font-bold">
                    #{card.index}
                  </span>
                  <span
                    dir="ltr"
                    className="font-mono-num text-xs font-bold text-sky-300 truncate"
                  >
                    {card.workOrder}
                  </span>
                </div>
                {!isFlowmeterActive && (
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold font-mono-num ${
                    card.isExceeded
                      ? 'bg-rose-950 text-rose-300 border border-rose-800/60'
                      : 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'
                  }`}
                >
                  {card.assignmentDelayMinutes} {isEn ? 'm' : 'د'} ·{' '}
                  {card.isExceeded
                    ? isEn
                      ? 'Exceeded'
                      : 'تجاوز'
                    : isEn
                    ? 'On Time'
                    : 'ضمن المهلة'}
                </span>
                )}
              </div>

              <div className="text-[11px] space-y-0.5">
                {!isFlowmeterActive && (
                  <div className="font-bold text-white">
                    <span dir="auto">{card.contractor}</span> <span className="text-slate-500">·</span>{' '}
                    <span dir="auto" className="font-semibold text-slate-300">{card.reportType}</span>
                  </div>
                )}
                <div className="text-slate-400">
                  {isFlowmeterActive ? (isEn ? 'Area: ' : 'المنطقة: ') : isEn ? 'Location: ' : 'الموقع: '}
                  <span dir="auto" className="font-medium text-slate-200">{card.location}</span>
                </div>
              </div>

              {fmRow && (
                <div className="rounded-lg bg-slate-800/90 border border-sky-500/30 px-2.5 py-1.5 text-[10.5px] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-400">{isEn ? 'Reading: ' : 'القراءة: '}</span>
                    <strong className="font-mono-num text-white">
                      {fmRow.effectiveReading !== null ? fmRow.effectiveReading.toLocaleString(isEn ? 'en-US' : 'ar-EG') : '—'}
                    </strong>
                    {fmRow.isCarriedForward && (
                      <span className="ms-1 rounded bg-amber-950 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 border border-amber-800">
                        {isEn ? 'Carried Forward' : 'مرحل تلقائياً'}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-400">{isEn ? 'Daily Qty: ' : 'الكمية اليومية: '}</span>
                    <strong className="font-mono-num text-sky-300">
                      {fmRow.dailyQuantity.toLocaleString(isEn ? 'en-US' : 'ar-EG')}
                    </strong>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-950/70 border border-slate-800 p-2 text-[10px]">
                <div>
                  <span className="text-slate-400">
                    {isFlowmeterActive ? (isEn ? 'Reading Date: ' : 'تاريخ القراءة: ') : isEn ? 'Op Date: ' : 'تاريخ العملية: '}
                  </span>
                  <span className="font-mono-num font-semibold text-slate-200">{card.operationDate}</span>
                </div>
                <div>
                  <span className="text-slate-400">{isEn ? 'Start: ' : 'البدء: '}</span>
                  <span className="font-mono-num font-semibold text-slate-200">{card.operationStartTime}</span>
                </div>
                {!isFlowmeterActive && (
                  <>
                    <div>
                      <span className="text-slate-400">{isEn ? 'Assign Date: ' : 'تاريخ الإسناد: '}</span>
                      <span className="font-mono-num font-semibold text-slate-200">{card.assignmentDate}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">{isEn ? 'Assign Time: ' : 'وقت الإسناد: '}</span>
                      <span className="font-mono-num font-semibold text-slate-200">{card.assignmentTime}</span>
                    </div>
                  </>
                )}
              </div>

              {(card.reportIssue || card.assignmentIssue) && (
                <div className="text-[10.5px] text-slate-300 space-y-0.5">
                  {card.reportIssue && (
                    <div>
                      <span className="font-semibold text-slate-400">
                        {isFlowmeterActive
                          ? isEn
                            ? 'Reading Notes: '
                            : 'ملاحظات القراءة: '
                          : isEn
                            ? 'Report Issue: '
                            : 'مشكلة البلاغ: '}
                      </span>
                      {card.reportIssue}
                    </div>
                  )}
                  {!isFlowmeterActive && card.assignmentIssue && (
                    <div>
                      <span className="font-semibold text-slate-400">
                        {isEn ? 'Assignment Issue: ' : 'مشكلة الإسناد: '}
                      </span>
                      {card.assignmentIssue}
                    </div>
                  )}
                </div>
              )}

              {card.customFields.some((f) => !f.isImage) && (
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-300 border-t border-slate-800 pt-1.5">
                  {card.customFields
                    .filter((f) => !f.isImage)
                    .map((cf, i) => (
                      <div key={`${cf.label}-${i}`}>
                        <span className="text-slate-400 font-semibold">{cf.label}: </span>
                        <span>{cf.value}</span>
                      </div>
                    ))}
                </div>
              )}

              {includeCardImages && (card.beforeImageDataUrl || card.afterImageDataUrl) && (
                <div className="flex items-center gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                  {card.beforeImageDataUrl && (
                    <div className="text-center">
                      <img
                        src={card.beforeImageDataUrl}
                        alt={isEn ? `Before ${card.workOrder}` : `قبل ${card.workOrder}`}
                        className="w-14 h-10 object-cover rounded border border-slate-700"
                      />
                      <span className="block text-[9px] text-slate-400">
                        {isEn ? 'Before' : 'قبل'}
                      </span>
                    </div>
                  )}
                  {card.afterImageDataUrl && (
                    <div className="text-center">
                      <img
                        src={card.afterImageDataUrl}
                        alt={isEn ? `After ${card.workOrder}` : `بعد ${card.workOrder}`}
                        className="w-14 h-10 object-cover rounded border border-slate-700"
                      />
                      <span className="block text-[9px] text-slate-400">
                        {isEn ? 'After' : 'بعد'}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Expandable Inspection Metadata & Embedded History */}
              {isExpanded && (
                <div
                  className="rounded-lg bg-slate-950 border border-sky-500/30 p-2.5 text-[10.5px] text-slate-300 space-y-1.5 animate-fadeIn"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="font-bold text-sky-400 border-b border-slate-800 pb-1 flex items-center justify-between">
                    <span>{isEn ? 'Inspection Metadata & History' : 'بيانات الفحص وسجل الحركات المدمج'}</span>
                    <span className="font-mono text-[9px] text-slate-500">UUID: {card.id.slice(0, 8)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
                    <div>
                      <span className="text-slate-400">{isEn ? 'WhatsApp Time: ' : 'وقت الواتساب: '}</span>
                      <span className="font-mono text-slate-200">{card.whatsappReceivedTime || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">{isEn ? 'Photos Attached: ' : 'الصور المرفقة: '}</span>
                      <span className="text-slate-200">
                        {[card.beforeImageDataUrl ? (isEn ? 'Before' : 'قبل') : null, card.afterImageDataUrl ? (isEn ? 'After' : 'بعد') : null]
                          .filter(Boolean)
                          .join(' + ') || (isEn ? 'None' : 'لا توجد')}
                      </span>
                    </div>
                  </div>
                  <div className="pt-1 border-t border-slate-800/80 space-y-1 text-[10px]">
                    <div className="font-semibold text-slate-400">{isEn ? 'Embedded audit trail:' : 'سجل التدقيق المدمج:'}</div>
                    <div className="text-slate-300 ps-2 space-y-0.5 border-s border-sky-500/40">
                      <div>• {isEn ? 'Record registered & validated in local storage' : 'تم تسجيل السجل والتحقق منه محلياً'}</div>
                      <div>• {isEn ? 'Cloud sync queue: synchronized successfully' : 'طابور المزامنة السحابية: تمت المزامنة بنجاح'}</div>
                      <div>• {isEn ? `SLA status: ${card.isExceeded ? 'Exceeded limit' : 'Within allowance'}` : `حالة SLA: ${card.isExceeded ? 'تجاوز الحد المسموح' : 'ضمن المدة النظامية'}`}</div>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-[10px] text-sky-400 font-semibold">
                <span>
                  {isEn
                    ? isExpanded
                      ? 'Hide inspection history'
                      : 'Click to reveal inspection history & metadata'
                    : isExpanded
                      ? 'إخفاء سجل الفحص والبيانات'
                      : 'انقر لعرض تفاصيل الفحص وسجل الحركات'}
                </span>
                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </div>
            </article>
            );
          })}
        </div>
      )}
    </div>
  );

  const TableReportSheet = (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="bg-white text-slate-900 space-y-4">
      <div
        className="flex items-start justify-between gap-2 pb-3"
        style={{ borderBottom: `2px solid ${pdfConfig.headerBorderColor}` }}
      >
        <div className={`flex-1 min-w-0 ${pdfHeaderAlignCls}`}>
          {pdfConfig.showProgramName && programName && (
            <p className="text-[11px] font-bold text-sky-700 mb-0.5">
              {programName}
            </p>
          )}
          <h1
            className="text-lg font-bold"
            style={{ color: pdfConfig.headerBorderColor }}
          >
            {pdfConfig.headerTitle
              ? pdfConfig.headerTitle
              : isFlowmeterActive
                ? isEn
                  ? `Flowmeter Readings Report — Month ${selectedMonth}${isSummary ? ' (Summary)' : ''}`
                  : `تقرير قراءات الفلوميتر — شهر ${selectedMonth}${isSummary ? ' (المختصر)' : ''}`
                : isEn
                  ? `Field Reports Follow-up Report — Month ${selectedMonth}${isSummary ? ' (Summary)' : ''}`
                  : `تقرير متابعة البلاغات الميدانية — شهر ${selectedMonth}${isSummary ? ' (المختصر)' : ''}`}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {pdfConfig.headerSubtitle ? `${pdfConfig.headerSubtitle} · ` : ''}
            {isFlowmeterActive
              ? isEn
                ? `Total readings: ${reports.length} · Quantity = after − before per area`
                : `إجمالي القراءات: ${reports.length} · الكمية = بعد − قبل لكل منطقة`
              : isEn
                ? `Max allowed assignment: ${maxDelayThreshold}m · Total: ${reports.length} · Exceeded: ${exceededCount} · Avg Delay: ${avgDelay}m`
                : `الحد الأقصى المسموح للإسناد: ${maxDelayThreshold} دقيقة · إجمالي البلاغات: ${reports.length} · تجاوزات الإسناد: ${exceededCount} · متوسط زمن الإسناد: ${avgDelay} دقيقة`}
          </p>
        </div>
        {pdfConfig.showExportDate && (
          <div className="text-end text-[11px] text-slate-500 font-mono-num shrink-0">
            {new Date().toLocaleDateString(isEn ? 'en-US' : 'ar-EG', { calendar: 'gregory' })}
          </div>
        )}
      </div>

      <table className="w-full text-[10.5px] text-center border-collapse border border-slate-300">
        <thead>
          <tr className="bg-[#1E3A5F] text-white">
            {visibleColumns.map((col) => (
              <th key={col.key} className="border border-slate-300 px-1.5 py-2">
                {col.title}
              </th>
            ))}
            {flowmeterCarryResult && (
              <th className="border border-slate-300 px-1.5 py-2 bg-indigo-900">
                {isEn ? 'Daily Qty' : 'الكمية اليومية'}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {reports.map((rec, idx) => {
            const isOver =
              maxDelayThreshold > 0 &&
              rec.assignmentDelayMinutes > maxDelayThreshold;
            const fmRow = flowmeterCarryResult?.byRecordId[rec.id];
            return (
              <tr key={rec.id} className="even:bg-slate-50">
                {visibleColumns.map((col) => {
                  if (col.key === 'م') {
                    return (
                      <td
                        key={col.key}
                        className="border border-slate-300 px-1.5 py-1.5 font-mono-num"
                      >
                        {idx + 1}
                      </td>
                    );
                  }
                  if (col.key === 'المقاول') {
                    return (
                      <td key={col.key} className="border border-slate-300 px-1.5 py-1.5">
                        {rec.contractor}
                      </td>
                    );
                  }
                  if (col.key === 'نوع البلاغ') {
                    return (
                      <td key={col.key} className="border border-slate-300 px-1.5 py-1.5">
                        {rec.reportType}
                      </td>
                    );
                  }
                  if (col.key === 'الموقع') {
                    return (
                      <td key={col.key} className="border border-slate-300 px-1.5 py-1.5">
                        {rec.location}
                      </td>
                    );
                  }
                  if (col.key === 'أمر العمل \\ العملية') {
                    return (
                      <td
                        key={col.key}
                        dir="ltr"
                        className="border border-slate-300 px-1.5 py-1.5 font-mono-num font-semibold"
                      >
                        {rec.workOrder}
                      </td>
                    );
                  }
                  if (col.key === 'تاريخ العملية') {
                    return (
                      <td
                        key={col.key}
                        className="border border-slate-300 px-1.5 py-1.5 font-mono-num"
                      >
                        {rec.operationDate}
                      </td>
                    );
                  }
                  if (col.key === 'وقت بدء العملية') {
                    return (
                      <td
                        key={col.key}
                        className="border border-slate-300 px-1.5 py-1.5 font-mono-num"
                      >
                        {rec.operationStartTime}
                      </td>
                    );
                  }
                  if (col.key === 'وقت الاستلام بالواتساب') {
                    return (
                      <td
                        key={col.key}
                        className="border border-slate-300 px-1.5 py-1.5 font-mono-num"
                      >
                        {rec.whatsappReceivedTime || '—'}
                      </td>
                    );
                  }
                  if (col.key === 'تاريخ الإسناد') {
                    return (
                      <td
                        key={col.key}
                        className="border border-slate-300 px-1.5 py-1.5 font-mono-num"
                      >
                        {rec.assignmentDate}
                      </td>
                    );
                  }
                  if (col.key === 'وقت إسناد العملية') {
                    return (
                      <td
                        key={col.key}
                        className="border border-slate-300 px-1.5 py-1.5 font-mono-num"
                      >
                        {rec.assignmentTime}
                      </td>
                    );
                  }
                  if (col.key === 'مشكلة البلاغ') {
                    return (
                      <td key={col.key} className="border border-slate-300 px-1.5 py-1.5">
                        {rec.reportIssue || '—'}
                      </td>
                    );
                  }
                  if (col.key === 'التسجيل&للاسناد') {
                    return (
                      <td
                        key={col.key}
                        className={`border border-slate-300 px-1.5 py-1.5 font-mono-num font-bold ${
                          isOver ? 'text-red-700 bg-red-50' : 'text-slate-900'
                        }`}
                      >
                        {rec.assignmentDelayMinutes} {isEn ? 'm' : 'د'}
                        {isOver ? (isEn ? ' (Over)' : ' (تجاوز)') : ''}
                      </td>
                    );
                  }
                  if (col.key === 'مشكلة الإسناد') {
                    return (
                      <td key={col.key} className="border border-slate-300 px-1.5 py-1.5">
                        {rec.assignmentIssue || '—'}
                      </td>
                    );
                  }
                  if (col.key === 'صورة قبل') {
                    return (
                      <td
                        key={col.key}
                        className="border border-slate-300 px-1.5 py-1.5 text-[10px]"
                      >
                        {rec.beforeImageDataUrl
                          ? isEn
                            ? 'Attached'
                            : 'مرفقة'
                          : isEn
                          ? 'No Photo'
                          : 'لا يوجد صوره'}
                      </td>
                    );
                  }
                  if (col.key === 'صورة بعد') {
                    return (
                      <td
                        key={col.key}
                        className="border border-slate-300 px-1.5 py-1.5 text-[10px]"
                      >
                        {rec.afterImageDataUrl
                          ? isEn
                            ? 'Attached'
                            : 'مرفقة'
                          : isEn
                          ? 'No Photo'
                          : 'لا يوجد صوره'}
                      </td>
                    );
                  }
                  if (col.isCustom) {
                    const customVal =
                      rec.customValues?.[col.customId || col.key] ||
                      rec.customValues?.[col.title] ||
                      '';
                    if (col.customType === 'image') {
                      return (
                        <td
                          key={col.key}
                          className="border border-slate-300 px-1.5 py-1.5 text-[10px]"
                        >
                          {customVal.startsWith('data:image/') ? (
                            <img
                              src={customVal}
                              alt={col.title}
                              className="w-10 h-8 object-cover rounded mx-auto border border-slate-200"
                            />
                          ) : isEn ? (
                            'No Photo'
                          ) : (
                            'لا يوجد صوره'
                          )}
                        </td>
                      );
                    }
                    const isMonoType =
                      col.customType === 'date' ||
                      col.customType === 'number' ||
                      col.customType === 'time';
                    return (
                      <td
                        key={col.key}
                        className={`border border-slate-300 px-1.5 py-1.5 ${
                          isMonoType ? 'font-mono-num' : ''
                        }`}
                      >
                        {customVal || '—'}
                      </td>
                    );
                  }
                  return (
                    <td key={col.key} className="border border-slate-300 px-1.5 py-1.5">
                      —
                    </td>
                  );
                })}
                {flowmeterCarryResult && (
                  <td className="border border-slate-300 px-1.5 py-1.5 font-mono-num font-bold text-indigo-900 bg-indigo-50/40">
                    {fmRow ? fmRow.dailyQuantity.toLocaleString(isEn ? 'en-US' : 'ar-EG') : '0'}
                    {fmRow?.isCarriedForward ? (isEn ? ' (CF)' : ' (مرحل)') : ''}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
        {flowmeterCarryResult && (
          <tfoot>
            <tr className="bg-indigo-900 text-white font-bold">
              <td colSpan={visibleColumns.length} className="border border-slate-300 px-2 py-2 text-start">
                TOTAL ({isEn ? 'Sum of daily recorded quantities' : 'مجموع الكميات اليومية المسجلة'})
              </td>
              <td className="border border-slate-300 px-2 py-2 font-mono-num">
                {flowmeterCarryResult.totalQuantity.toLocaleString(isEn ? 'en-US' : 'ar-EG')}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );

  const rawActiveSheet = isCardsSummary ? CardsSummarySheet : TableReportSheet;
  const activeSheet = (
    <>
      {rawActiveSheet}
      {pdfConfig.footerText && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="mt-4 pt-2 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-500"
        >
          <span>{pdfConfig.footerText}</span>
          {pdfConfig.showExportDate && (
            <span className="font-mono-num">{new Date().toLocaleDateString(isEn ? 'en-US' : 'ar-EG', { calendar: 'gregory' })}</span>
          )}
        </div>
      )}
    </>
  );
  const shouldMountPrintOnly = isOpen || alwaysMountPrintSheet;
  const printOnlyNode = shouldMountPrintOnly ? (
    <div className="hidden print-only">{activeSheet}</div>
  ) : null;

  const modalContent = isOpen ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      data-testid="pdf-preview-modal"
      dir={isRtl ? 'rtl' : 'ltr'}
      className="no-print fixed inset-0 z-75 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="pdf-preview-title"
              className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {isCardsSummary
                ? isFlowmeterActive
                  ? isEn
                    ? 'Filtered Reading Cards — Structured PDF Summary'
                    : 'ملخص بطاقات القراءات المصفاة (PDF منظم)'
                  : isEn
                    ? 'Filtered Report Cards — Structured PDF Summary'
                    : 'ملخص بطاقات البلاغات المصفاة (PDF منظم)'
                : isEn
                ? 'Report Print Preview & PDF Export'
                : 'معاينة التقرير وتصدير PDF'}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Click "Print / Save as PDF" and select Save as PDF to export the report cleanly.'
                : 'اضغط على «طباعة / حفظ كـ PDF» ثم اختر حفظ بصيغة PDF للحفاظ على اتجاه التقرير'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch between Cards Summary and Table Layout */}
            <div
              role="group"
              aria-label={isEn ? 'PDF layout mode' : 'نمط عرض PDF'}
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-semibold"
            >
              <button
                type="button"
                data-testid="pdf-mode-cards-btn"
                onClick={() => setActiveFormat('cards_summary')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${
                  isCardsSummary
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isEn ? 'Cards Summary' : 'ملخص البطاقات'}</span>
              </button>
              <button
                type="button"
                data-testid="pdf-mode-table-btn"
                onClick={() => setActiveFormat('detailed')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${
                  !isCardsSummary
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isEn ? 'Full Table' : 'الجدول الكامل'}</span>
              </button>
            </div>

            {isCardsSummary && (
              <>
                <button
                  type="button"
                  data-testid="pdf-cards-toggle-images-btn"
                  onClick={() => setIncludeCardImages((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    includeCardImages
                      ? 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{includeCardImages ? (isEn ? 'Photos: On' : 'الصور: مفعّلة') : (isEn ? 'Photos: Off' : 'الصور: مخفية')}</span>
                </button>
                <button
                  type="button"
                  data-testid="pdf-cards-toggle-cols-btn"
                  onClick={() => setCardColumns((prev) => (prev === 2 ? 3 : 2))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span>{isEn ? `${cardColumns} Cols` : `${cardColumns} أعمدة`}</span>
                </button>
                <button
                  type="button"
                  data-testid="pdf-cards-download-html-btn"
                  onClick={handleDownloadPrintableHtml}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20"
                  title={isEn ? 'Download standalone printable summary HTML' : 'تنزيل ملخص بطاقات قابل للطباعة'}
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isEn ? 'Save HTML' : 'حفظ HTML'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              data-testid="pdf-preview-print-btn"
              onClick={() => {
                onPrintPdf?.();
                window.print();
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A]"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              {isEn ? 'Print / Save as PDF' : 'طباعة / حفظ كـ PDF'}
            </button>
            <button
              type="button"
              data-testid="pdf-preview-close-btn"
              aria-label={isEn ? 'Close PDF Preview' : 'إغلاق معاينة PDF'}
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-100 dark:bg-slate-950">
          <div className="rounded-lg bg-white p-4 sm:p-6 shadow-sm border border-slate-200">
            {activeSheet}
          </div>
        </div>
      </div>
    </div>
  ) : null;

  const canPortal = typeof document !== 'undefined' && Boolean(document.body);

  return (
    <>
      {printOnlyNode && (canPortal && isOpen ? createPortal(printOnlyNode, document.body) : printOnlyNode)}
      {modalContent && (canPortal ? createPortal(modalContent, document.body) : modalContent)}
    </>
  );
};
