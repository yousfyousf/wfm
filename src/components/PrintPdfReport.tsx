import React, { useMemo } from 'react';
import { Printer, X } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import {
  resolveAllColumns,
  type CustomColumn,
  type ReportRecord,
} from '../utils/reportLogic';

interface PrintPdfReportProps {
  isOpen: boolean;
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  columnOrder?: string[];
  columnTitles?: Record<string, string>;
  hiddenColumns?: string[];
  selectedMonth: string;
  maxDelayThreshold: number;
  exportFormat?: 'detailed' | 'summary';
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
  onPrintPdf,
  onClose,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const isSummary = exportFormat === 'summary';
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

  const ReportSheet = (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="bg-white text-slate-900 space-y-4">
      <div className="flex items-start justify-between border-b-2 border-[#1E3A5F] pb-3">
        <div>
          <h1 className="text-lg font-bold text-[#1E3A5F]">
            {isEn
              ? `Field Reports Follow-up Report — Month ${selectedMonth}${isSummary ? ' (Summary)' : ''}`
              : `تقرير متابعة البلاغات الميدانية — شهر ${selectedMonth}${isSummary ? ' (المختصر)' : ''}`}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {isEn
              ? `Max allowed assignment: ${maxDelayThreshold}m · Total: ${reports.length} · Exceeded: ${exceededCount} · Avg Delay: ${avgDelay}m`
              : `الحد الأقصى المسموح للإسناد: ${maxDelayThreshold} دقيقة · إجمالي البلاغات: ${reports.length} · تجاوزات الإسناد: ${exceededCount} · متوسط زمن الإسناد: ${avgDelay} دقيقة`}
          </p>
        </div>
        <div className="text-end text-[11px] text-slate-500 font-mono-num">
          {new Date().toLocaleDateString('en-GB')}
        </div>
      </div>

      <table className="w-full text-[10.5px] text-center border-collapse border border-slate-300">
        <thead>
          <tr className="bg-[#1E3A5F] text-white">
            {visibleColumns.map((col) => (
              <th key={col.key} className="border border-slate-300 px-1.5 py-2">
                {col.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {reports.map((rec, idx) => {
            const isOver =
              maxDelayThreshold > 0 &&
              rec.assignmentDelayMinutes > maxDelayThreshold;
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
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      {/* Hidden outside print mode, always rendered for @media print */}
      <div className="hidden print-only">{ReportSheet}</div>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-preview-title"
          dir={isRtl ? 'rtl' : 'ltr'}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
        >
          <div className="w-full max-w-6xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2
                  id="pdf-preview-title"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  {isEn ? 'Report Print Preview & PDF Export' : 'معاينة التقرير وتصدير PDF'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Click "Print / Save as PDF" and select Save as PDF to export the report cleanly.'
                    : 'اضغط على "طباعة / حفظ كـ PDF" واختر Save as PDF لحفظ التقرير بالاتجاه العربي'}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onPrintPdf?.();
                    window.print();
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162D4A]"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  {isEn ? 'Print / Save as PDF' : 'طباعة / حفظ كـ PDF'}
                </button>
                <button
                  type="button"
                  aria-label={isEn ? 'Close PDF Preview' : 'إغلاق معاينة PDF'}
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-6 bg-slate-100 dark:bg-slate-950">
              <div className="rounded-lg bg-white p-6 shadow-sm border border-slate-200">
                {ReportSheet}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
