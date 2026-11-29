import React from 'react';
import { Printer, X } from 'lucide-react';
import type { CustomColumn, ReportRecord } from '../utils/reportLogic';

interface PrintPdfReportProps {
  isOpen: boolean;
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  selectedMonth: string;
  maxDelayThreshold: number;
  exportFormat?: 'detailed' | 'summary';
  onClose: () => void;
}

export const PrintPdfReport: React.FC<PrintPdfReportProps> = ({
  isOpen,
  reports,
  customColumns,
  selectedMonth,
  maxDelayThreshold,
  exportFormat = 'detailed',
  onClose,
}) => {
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

  const ReportSheet = (
    <div dir="rtl" className="bg-white text-slate-900 space-y-4">
      <div className="flex items-start justify-between border-b-2 border-[#1E3A5F] pb-3">
        <div>
          <h1 className="text-lg font-bold text-[#1E3A5F]">
            تقرير متابعة البلاغات الميدانية — شهر {selectedMonth}
            {isSummary ? ' (المختصر)' : ''}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            الحد الأقصى المسموح للإسناد: {maxDelayThreshold} دقيقة · إجمالي البلاغات:{' '}
            {reports.length} · تجاوزات الإسناد: {exceededCount} · متوسط زمن الإسناد:{' '}
            {avgDelay} دقيقة
          </p>
        </div>
        <div className="text-left text-[11px] text-slate-500 font-mono-num">
          {new Date().toLocaleDateString('en-GB')}
        </div>
      </div>

      <table className="w-full text-[10.5px] text-center border-collapse border border-slate-300">
        <thead>
          <tr className="bg-[#1E3A5F] text-white">
            <th className="border border-slate-300 px-1.5 py-2">م</th>
            <th className="border border-slate-300 px-1.5 py-2">المقاول</th>
            {!isSummary && <th className="border border-slate-300 px-1.5 py-2">نوع البلاغ</th>}
            <th className="border border-slate-300 px-1.5 py-2">الموقع</th>
            <th className="border border-slate-300 px-1.5 py-2">أمر العمل</th>
            <th className="border border-slate-300 px-1.5 py-2">تاريخ العملية</th>
            <th className="border border-slate-300 px-1.5 py-2">وقت بدء العملية</th>
            <th className="border border-slate-300 px-1.5 py-2">وقت الاستلام بالواتس اب</th>
            <th className="border border-slate-300 px-1.5 py-2">تاريخ الإسناد</th>
            <th className="border border-slate-300 px-1.5 py-2">وقت إسناد العملية</th>
            {!isSummary && (
              <>
                <th className="border border-slate-300 px-1.5 py-2">مشكلة البلاغ</th>
                <th className="border border-slate-300 px-1.5 py-2">التسجيل&amp;للاسناد</th>
                <th className="border border-slate-300 px-1.5 py-2">مشكلة الإسناد</th>
                {customColumns.map((col) => (
                  <th key={col.id} className="border border-slate-300 px-1.5 py-2">
                    {col.name}
                  </th>
                ))}
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {reports.map((rec, idx) => {
            const isOver =
              maxDelayThreshold > 0 &&
              rec.assignmentDelayMinutes > maxDelayThreshold;
            return (
              <tr key={rec.id} className="even:bg-slate-50">
                <td className="border border-slate-300 px-1.5 py-1.5 font-mono-num">
                  {idx + 1}
                </td>
                <td className="border border-slate-300 px-1.5 py-1.5">
                  {rec.contractor}
                </td>
                {!isSummary && (
                  <td className="border border-slate-300 px-1.5 py-1.5">
                    {rec.reportType}
                  </td>
                )}
                <td className="border border-slate-300 px-1.5 py-1.5">
                  {rec.location}
                </td>
                <td
                  dir="ltr"
                  className="border border-slate-300 px-1.5 py-1.5 font-mono-num font-semibold"
                >
                  {rec.workOrder}
                </td>
                <td className="border border-slate-300 px-1.5 py-1.5 font-mono-num">
                  {rec.operationDate}
                </td>
                <td className="border border-slate-300 px-1.5 py-1.5 font-mono-num">
                  {rec.operationStartTime}
                </td>
                <td className="border border-slate-300 px-1.5 py-1.5 font-mono-num">
                  {rec.whatsappReceivedTime || '—'}
                </td>
                <td className="border border-slate-300 px-1.5 py-1.5 font-mono-num">
                  {rec.assignmentDate}
                </td>
                <td className="border border-slate-300 px-1.5 py-1.5 font-mono-num">
                  {rec.assignmentTime}
                </td>
                {!isSummary && (
                  <>
                    <td className="border border-slate-300 px-1.5 py-1.5">
                      {rec.reportIssue || '—'}
                    </td>
                    <td
                      className={`border border-slate-300 px-1.5 py-1.5 font-mono-num font-bold ${
                        isOver ? 'text-red-700 bg-red-50' : 'text-slate-900'
                      }`}
                    >
                      {rec.assignmentDelayMinutes} د{isOver ? ' (تجاوز)' : ''}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1.5">
                      {rec.assignmentIssue || '—'}
                    </td>
                    {customColumns.map((col) => (
                      <td
                        key={col.id}
                        className="border border-slate-300 px-1.5 py-1.5"
                      >
                        {rec.customValues?.[col.id] || '—'}
                      </td>
                    ))}
                  </>
                )}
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
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
        >
          <div className="w-full max-w-6xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2
                  id="pdf-preview-title"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  معاينة التقرير وتصدير PDF
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  اضغط على "طباعة / حفظ كـ PDF" واختر Save as PDF لحفظ التقرير بالاتجاه العربي
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162D4A]"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  طباعة / حفظ كـ PDF
                </button>
                <button
                  type="button"
                  aria-label="إغلاق معاينة PDF"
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
