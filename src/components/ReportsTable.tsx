import React, { useRef } from 'react';
import {
  Pencil,
  Search,
  Trash2,
  FileSpreadsheet,
  Columns3,
  Upload,
  FileText,
  MessageCircle,
  Share2,
} from 'lucide-react';
import type {
  CustomColumn,
  ExportGroupingMode,
  ReportRecord,
} from '../utils/reportLogic';

interface ReportsTableProps {
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  alertSettings: {
    alertsEnabled: boolean;
    maxDelayMinutesThreshold: number;
    approachingMinutesWindow: number;
  };
  months: string[];
  selectedMonth: string;
  searchQuery: string;
  exportMode: ExportGroupingMode;
  exportFormat: 'detailed' | 'summary';
  onMonthChange: (month: string) => void;
  onSearchChange: (query: string) => void;
  onExportModeChange: (mode: ExportGroupingMode) => void;
  onExportFormatChange: (format: 'detailed' | 'summary') => void;
  onEdit: (record: ReportRecord) => void;
  onDelete: (record: ReportRecord) => void;
  onExportExcel: () => void;
  onImportExcel: (file: File) => void;
  onOpenPdfPreview: () => void;
  onOpenColumnsModal: () => void;
  onOpenWhatsAppShare: () => void;
  onShareMonthExcel: () => void;
  onUpdateCustomCell: (reportId: string, columnId: string, value: string) => void;
}

export const ReportsTable: React.FC<ReportsTableProps> = ({
  reports,
  customColumns,
  alertSettings,
  months,
  selectedMonth,
  searchQuery,
  exportMode,
  exportFormat,
  onMonthChange,
  onSearchChange,
  onExportModeChange,
  onExportFormatChange,
  onEdit,
  onDelete,
  onExportExcel,
  onImportExcel,
  onOpenPdfPreview,
  onOpenColumnsModal,
  onOpenWhatsAppShare,
  onShareMonthExcel,
  onUpdateCustomCell,
}) => {
  const excelInputRef = useRef<HTMLInputElement>(null);

  return (
    <section
      aria-labelledby="table-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-4">
          <h2 id="table-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
            جدول معاينة البلاغات المسجلة
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            الشهر المختار:{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {selectedMonth}
            </strong>{' '}
            · العدد:{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {reports.length}
            </strong>{' '}
            بلاغ
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <label
              htmlFor="month-filter"
              className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
            >
              الشهر والسنة:
            </label>
            <select
              id="month-filter"
              value={selectedMonth}
              onChange={(e) => onMonthChange(e.target.value)}
              className="font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="relative min-w-[220px]">
            <Search
              className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="search-reports"
              type="search"
              aria-label="بحث برقم أمر العمل أو الموقع"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="بحث برقم أمر العمل أو الموقع..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pr-9 pl-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onOpenColumnsModal}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-[#1E3A5F] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            <Columns3 className="w-4 h-4" aria-hidden="true" />
            + إضافة عمود
          </button>

          <input
            ref={excelInputRef}
            data-testid="excel-import-input"
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportExcel(file);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            استيراد Excel
          </button>

          <button
            type="button"
            onClick={onOpenPdfPreview}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#1E3A5F] bg-[#1E3A5F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors"
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            تصدير PDF
          </button>

          <div className="inline-flex items-center gap-1.5">
            <select
              id="export-mode-select"
              data-testid="export-mode-select"
              aria-label="طريقة تقسيم ملف التصدير"
              value={exportMode}
              onChange={(e) =>
                onExportModeChange(e.target.value as ExportGroupingMode)
              }
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
            >
              <option value="selected_month">الشهر المختار ({selectedMonth})</option>
              <option value="all_by_month">شهر بشهر (كل الأشهر)</option>
              <option value="by_week">أسبوع بأسبوع</option>
              <option value="by_year">سنة بسنة</option>
              <option value="all_single_sheet">الكل في شيت واحد</option>
            </select>

            <select
              aria-label="نوع تنسيق تصدير الإكسيل"
              value={exportFormat}
              onChange={(e) =>
                onExportFormatChange(e.target.value as 'detailed' | 'summary')
              }
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
            >
              <option value="detailed">التفصيلي الكامل</option>
              <option value="summary">المختصر (9 أعمدة أساسية)</option>
            </select>

            <button
              type="button"
              data-testid="export-excel-btn"
              onClick={onExportExcel}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              {exportMode === 'selected_month'
                ? `تصدير شهر ${selectedMonth} (.xlsx)`
                : exportMode === 'all_by_month'
                ? 'تصدير شهر بشهر (.xlsx)'
                : exportMode === 'by_week'
                ? 'تصدير أسبوع بأسبوع (.xlsx)'
                : exportMode === 'by_year'
                ? 'تصدير سنة بسنة (.xlsx)'
                : 'تصدير الكل (.xlsx)'}
            </button>
          </div>

          <button
            type="button"
            data-testid="export-whatsapp-btn"
            onClick={onOpenWhatsAppShare}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-600 dark:border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            إرسال للواتساب
          </button>

          <button
            type="button"
            data-testid="share-excel-btn"
            onClick={onShareMonthExcel}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
            مشاركة الإكسيل
          </button>
        </div>
      </div>

      {reports.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50/50 dark:bg-slate-800/40">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            لا توجد بلاغات مطابقة لشهر {selectedMonth}
            {searchQuery.trim() ? ` أو لبحث "${searchQuery}"` : ''}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            يمكنك تسجيل بلاغ جديد من النموذج أعلاه، أو استيراد ملف Excel، أو تغيير الشهر المختار.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-lg">
          <table className="w-full text-[11.5px] text-center border-collapse">
            <thead>
              <tr className="bg-[#1E3A5F] text-white">
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">م</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">المقاول</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">نوع البلاغ</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">الموقع</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">أمر العمل \ العملية</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">تاريخ العملية</th>
                <th className="px-1.5 py-2.5 font-semibold whitespace-nowrap">وقت البدء</th>
                <th className="px-1.5 py-2.5 font-semibold whitespace-nowrap">الواتساب</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">تاريخ الإسناد</th>
                <th className="px-1.5 py-2.5 font-semibold whitespace-nowrap">وقت الإسناد</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">مشكلة البلاغ</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">التسجيل&amp;للاسناد</th>
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">مشكلة الإسناد</th>
                <th className="px-1.5 py-2.5 font-semibold whitespace-nowrap">قبل</th>
                <th className="px-1.5 py-2.5 font-semibold whitespace-nowrap">بعد</th>
                {customColumns.map((col) => (
                  <th
                    key={col.id}
                    className="px-2 py-2.5 font-semibold whitespace-nowrap bg-[#264773]"
                  >
                    {col.name}
                  </th>
                ))}
                <th className="px-2 py-2.5 font-semibold whitespace-nowrap">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {reports.map((rec, idx) => (
                <tr
                  key={rec.id}
                  className="hover:bg-slate-50 dark:hover:bg-slate-800/80 even:bg-slate-50/60 dark:even:bg-slate-800/40 transition-colors"
                >
                  <td className="px-2 py-2.5 font-mono-num text-slate-600 dark:text-slate-400">
                    {idx + 1}
                  </td>
                  <td className="px-2 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {rec.contractor}
                  </td>
                  <td className="px-2 py-2.5 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {rec.reportType}
                  </td>
                  <td className="px-2 py-2.5 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {rec.location}
                  </td>
                  <td
                    dir="ltr"
                    className="px-2 py-2.5 font-mono-num font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap"
                  >
                    {rec.workOrder}
                  </td>
                  <td className="px-2 py-2.5 font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {rec.operationDate}
                  </td>
                  <td className="px-1.5 py-2.5 font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {rec.operationStartTime}
                  </td>
                  <td className="px-1.5 py-2.5 font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {rec.whatsappReceivedTime || '—'}
                  </td>
                  <td className="px-2 py-2.5 font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {rec.assignmentDate}
                  </td>
                  <td className="px-1.5 py-2.5 font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {rec.assignmentTime}
                  </td>
                  <td
                    title={rec.reportIssue}
                    className="px-2 py-2.5 text-slate-700 dark:text-slate-300 max-w-[115px] truncate"
                  >
                    {rec.reportIssue || '—'}
                  </td>
                  <td className="px-2 py-2.5 font-mono-num font-bold whitespace-nowrap">
                    {(() => {
                      const isExceeded =
                        alertSettings.alertsEnabled &&
                        alertSettings.maxDelayMinutesThreshold > 0 &&
                        rec.assignmentDelayMinutes >
                          alertSettings.maxDelayMinutesThreshold;
                      const isNearLimit =
                        !isExceeded &&
                        alertSettings.alertsEnabled &&
                        alertSettings.maxDelayMinutesThreshold > 0 &&
                        alertSettings.approachingMinutesWindow > 0 &&
                        rec.assignmentDelayMinutes >=
                          Math.max(
                            1,
                            alertSettings.maxDelayMinutesThreshold -
                              alertSettings.approachingMinutesWindow
                          );
                      if (isExceeded) {
                        return (
                          <span className="text-red-700 dark:text-red-400">
                            {rec.assignmentDelayMinutes} د · تجاوز
                          </span>
                        );
                      }
                      if (isNearLimit) {
                        return (
                          <span className="text-amber-700 dark:text-amber-400">
                            {rec.assignmentDelayMinutes} د · قريب
                          </span>
                        );
                      }
                      return (
                        <span className="text-[#1E3A5F] dark:text-sky-400">
                          {rec.assignmentDelayMinutes} د
                        </span>
                      );
                    })()}
                  </td>
                  <td
                    title={rec.assignmentIssue}
                    className="px-2 py-2.5 text-slate-700 dark:text-slate-300 max-w-[135px] truncate"
                  >
                    {rec.assignmentIssue || '—'}
                  </td>
                  <td className="px-1.5 py-2.5">
                    {rec.beforeImageDataUrl ? (
                      <img
                        src={rec.beforeImageDataUrl}
                        alt={`صورة قبل للبلاغ ${rec.workOrder}`}
                        className="w-9 h-7 object-cover rounded border border-slate-200 dark:border-slate-700 mx-auto"
                      />
                    ) : (
                      <span className="text-slate-400 dark:text-slate-600">—</span>
                    )}
                  </td>
                  <td className="px-1.5 py-2.5">
                    {rec.afterImageDataUrl ? (
                      <img
                        src={rec.afterImageDataUrl}
                        alt={`صورة بعد للبلاغ ${rec.workOrder}`}
                        className="w-9 h-7 object-cover rounded border border-slate-200 dark:border-slate-700 mx-auto"
                      />
                    ) : (
                      <span className="text-slate-400 dark:text-slate-600">—</span>
                    )}
                  </td>
                  {customColumns.map((col) => (
                    <td key={col.id} className="px-1.5 py-1.5">
                      <input
                        type="text"
                        aria-label={`${col.name} للبلاغ ${rec.workOrder}`}
                        value={rec.customValues?.[col.id] ?? ''}
                        onChange={(e) =>
                          onUpdateCustomCell(rec.id, col.id, e.target.value)
                        }
                        placeholder="—"
                        className="w-28 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-[#1E3A5F] dark:focus:border-sky-500 bg-transparent focus:bg-white dark:focus:bg-slate-900 px-2 py-1 text-center text-[11.5px] text-slate-800 dark:text-slate-200 focus:outline-none"
                      />
                    </td>
                  ))}
                  <td className="px-2 py-2.5 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`تعديل البلاغ ${rec.workOrder}`}
                        onClick={() => onEdit(rec)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        تعديل
                      </button>
                      <button
                        type="button"
                        aria-label={`حذف البلاغ ${rec.workOrder}`}
                        onClick={() => onDelete(rec)}
                        className="inline-flex items-center gap-1 rounded border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/60 px-2 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        حذف
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
