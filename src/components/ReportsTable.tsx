import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Pencil,
  Search,
  Trash2,
  FileSpreadsheet,
  Upload,
  FileText,
  MessageCircle,
  Share2,
  ListChecks,
  Plus,
  ChevronDown,
  ChevronUp,
  WifiOff,
  RefreshCw,
  Filter,
  X,
  Mic,
  MicOff,
  Columns3,
  MoveHorizontal,
} from 'lucide-react';
import {
  filterColumnsForCompactView,
  paginateReportsMostRecent,
  resolveAllColumns,
  type CustomColumn,
  type DelayStatusFilter,
  type ExportGroupingMode,
  type ReportRecord,
} from '../utils/reportLogic';
import type { DailySummaryFocusMode } from '../utils/browserNotification';

interface ReportsTableProps {
  reports: ReportRecord[];
  alertSettings: {
    alertsEnabled: boolean;
    maxDelayMinutesThreshold: number;
    approachingMinutesWindow: number;
  };
  months: string[];
  selectedMonth: string;
  searchQuery: string;
  exportMode: ExportGroupingMode;
  onMonthChange: (month: string) => void;
  onSearchChange: (query: string) => void;
  onExportModeChange: (mode: ExportGroupingMode) => void;
  onEdit: (record: ReportRecord) => void;
  onDelete: (record: ReportRecord) => void;
  onExportExcel: () => void;
  onExportSummaryMonth: () => void;
  onImportExcel: (file: File) => void;
  onOpenPdfPreview: () => void;
  onOpenWhatsAppShare: () => void;
  onShareMonthExcel: () => void;
  quickFilterMode?: DailySummaryFocusMode;
  onQuickFilterChange?: (mode: DailySummaryFocusMode) => void;
  todayReportsCount?: number;
  delayedReportsCount?: number;
  highlightedReportId?: string | null;
  onOpenCustomColumns?: () => void;
  onOpenDeleteContractor?: () => void;
  showAllMonths?: boolean;
  totalAllMonthsCount?: number;
  monthCounts?: Record<string, number>;
  customColumns?: CustomColumn[];
  columnOrder?: string[];
  columnTitles?: Record<string, string>;
  hiddenColumns?: string[];
  onNewReportClick?: () => void;
  isOnline?: boolean;
  pendingSyncCount?: number;
  contractors?: string[];
  reportTypes?: string[];
  contractorFilter?: string;
  reportTypeFilter?: string;
  delayStatusFilter?: DelayStatusFilter;
  dateFrom?: string;
  dateTo?: string;
  onContractorFilterChange?: (contractor: string) => void;
  onReportTypeFilterChange?: (reportType: string) => void;
  onDelayStatusFilterChange?: (status: DelayStatusFilter) => void;
  onDateFromChange?: (date: string) => void;
  onDateToChange?: (date: string) => void;
  onExportSingleReport?: (record: ReportRecord) => void;
  onClearAllFilters?: () => void;
}

export const ReportsTable: React.FC<ReportsTableProps> = ({
  reports,
  alertSettings,
  months,
  selectedMonth,
  searchQuery,
  exportMode,
  onMonthChange,
  onSearchChange,
  onExportModeChange,
  onEdit,
  onDelete,
  onExportExcel,
  onExportSummaryMonth,
  onImportExcel,
  onOpenPdfPreview,
  onOpenWhatsAppShare,
  onShareMonthExcel,
  quickFilterMode = 'all',
  onQuickFilterChange,
  todayReportsCount = 0,
  delayedReportsCount = 0,
  highlightedReportId = null,
  onOpenCustomColumns,
  onOpenDeleteContractor,
  showAllMonths = false,
  totalAllMonthsCount,
  monthCounts = {},
  customColumns = [],
  columnOrder = [],
  columnTitles = {},
  hiddenColumns = [],
  onNewReportClick,
  isOnline = true,
  pendingSyncCount = 0,
  contractors = [],
  reportTypes = [],
  contractorFilter = 'ALL',
  reportTypeFilter = 'ALL',
  delayStatusFilter = 'all',
  dateFrom = '',
  dateTo = '',
  onContractorFilterChange,
  onReportTypeFilterChange,
  onDelayStatusFilterChange,
  onDateFromChange,
  onDateToChange,
  onExportSingleReport,
  onClearAllFilters,
}) => {
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(5);
  const [isVoiceListening, setIsVoiceListening] = useState<boolean>(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [collapseNonEssentialCols, setCollapseNonEssentialCols] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [manuallyCollapsedColKeys, setManuallyCollapsedColKeys] = useState<string[]>([]);
  const [columnPickerOpen, setColumnPickerOpen] = useState<boolean>(false);
  const recognitionRef = useRef<any>(null);

  const isSpeechSupported = useMemo(() => {
    return (
      typeof window !== 'undefined' &&
      Boolean(
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition
      )
    );
  }, []);

  const toggleVoiceSearch = () => {
    if (!isSpeechSupported) {
      setVoiceFeedback('البحث الصوتي غير مدعوم في هذا المتصفح');
      setTimeout(() => setVoiceFeedback(null), 3500);
      return;
    }

    if (isVoiceListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsVoiceListening(false);
      return;
    }

    try {
      const SpeechRecognitionClass =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const recognition = new SpeechRecognitionClass();
      recognitionRef.current = recognition;
      recognition.lang = 'ar-SA';
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        setIsVoiceListening(true);
        setVoiceFeedback('جارِ الاستماع... انطق اسم المقاول أو رقم أمر العمل');
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
        if (transcript) {
          onSearchChange(transcript);
          setVoiceFeedback(`تم التعرف: "${transcript}"`);
          setTimeout(() => setVoiceFeedback(null), 3000);
        }
      };

      recognition.onerror = (event: any) => {
        setIsVoiceListening(false);
        const errType = event?.error;
        if (errType === 'not-allowed') {
          setVoiceFeedback('تم رفض إذن الوصول للميكروفون');
        } else if (errType === 'no-speech') {
          setVoiceFeedback('لم يتم التقاط أي صوت، يرجى المحاولة ثانية');
        } else {
          setVoiceFeedback('تعذر التعرف على الصوت');
        }
        setTimeout(() => setVoiceFeedback(null), 3500);
      };

      recognition.onend = () => {
        setIsVoiceListening(false);
      };

      recognition.start();
    } catch (err) {
      setIsVoiceListening(false);
      setVoiceFeedback('تعذر تشغيل الميكروفون');
      setTimeout(() => setVoiceFeedback(null), 3000);
    }
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const hasActiveAttributeFilters =
    contractorFilter !== 'ALL' ||
    reportTypeFilter !== 'ALL' ||
    delayStatusFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const resolvedColumns = useMemo(
    () => resolveAllColumns(columnOrder, columnTitles, customColumns, hiddenColumns),
    [columnOrder, columnTitles, customColumns, hiddenColumns]
  );

  const {
    visibleColumns: displayedColumns,
    secondaryColumns,
    collapsedCount,
  } = useMemo(
    () =>
      filterColumnsForCompactView(
        resolvedColumns,
        collapseNonEssentialCols,
        manuallyCollapsedColKeys
      ),
    [resolvedColumns, collapseNonEssentialCols, manuallyCollapsedColKeys]
  );

  const toggleManualColumnCollapse = (colKey: string) => {
    setCollapseNonEssentialCols(false);
    setManuallyCollapsedColKeys((prev) =>
      prev.includes(colKey) ? prev.filter((k) => k !== colKey) : [...prev, colKey]
    );
  };

  useEffect(() => {
    setVisibleLimit(5);
  }, [
    selectedMonth,
    showAllMonths,
    searchQuery,
    quickFilterMode,
    contractorFilter,
    reportTypeFilter,
    delayStatusFilter,
    dateFrom,
    dateTo,
  ]);

  const {
    visibleReports,
    totalCount,
    remainingCount,
    hasMore,
  } = useMemo(
    () => paginateReportsMostRecent(reports, visibleLimit),
    [reports, visibleLimit]
  );

  return (
    <section
      id="reports-table"
      aria-labelledby="table-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-5 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pb-3.5 sm:pb-4 mb-3.5 sm:mb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-4">
          <h2 id="table-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
            جدول معاينة البلاغات المسجلة
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            النطاق المعروض:{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {showAllMonths ? 'جميع الأشهر' : selectedMonth}
            </strong>{' '}
            · المعروض:{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {visibleReports.length}
            </strong>{' '}
            من{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {totalCount}
            </strong>{' '}
            بلاغ
          </span>

          {onQuickFilterChange && (
            <div
              role="group"
              aria-label="تصفية سريعة للبلاغات"
              data-testid="reports-quick-filter-group"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 p-0.5 text-[11px] font-semibold"
            >
              <button
                type="button"
                data-testid="quick-filter-all"
                onClick={() => onQuickFilterChange('all')}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  quickFilterMode === 'all'
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                }`}
              >
                الكل
              </button>
              <button
                type="button"
                data-testid="quick-filter-today"
                onClick={() => onQuickFilterChange('today')}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  quickFilterMode === 'today'
                    ? 'bg-sky-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                }`}
              >
                مسجلة اليوم (<span className="font-mono-num">{todayReportsCount}</span>)
              </button>
              <button
                type="button"
                data-testid="quick-filter-delayed"
                onClick={() => onQuickFilterChange('delayed')}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  quickFilterMode === 'delayed'
                    ? 'bg-red-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                }`}
              >
                المتأخرة (<span className="font-mono-num">{delayedReportsCount}</span>)
              </button>
            </div>
          )}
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
              value={showAllMonths ? 'ALL' : selectedMonth}
              onChange={(e) => onMonthChange(e.target.value)}
              className="font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
            >
              <option value="ALL">
                جميع الأشهر ({totalAllMonthsCount ?? reports.length})
              </option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {m} {monthCounts[m] !== undefined ? `(${monthCounts[m]})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="relative w-full sm:w-auto sm:min-w-[240px]">
            <Search
              className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="search-reports"
              type="search"
              aria-label="بحث برقم أمر العمل أو المقاول أو الموقع"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="بحث برقم أمر العمل أو المقاول..."
              className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pr-9 pl-16 py-1.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
            />
            <div className="absolute left-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="مسح نص البحث"
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors rounded"
                  title="مسح البحث"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                data-testid="voice-search-btn"
                onClick={toggleVoiceSearch}
                aria-label="بحث صوتي"
                className={`p-1.5 rounded-md transition-all ${
                  isVoiceListening
                    ? 'bg-red-600 text-white animate-pulse shadow-sm shadow-red-500/50'
                    : 'text-slate-500 dark:text-slate-400 hover:text-[#1E3A5F] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
                title={
                  isVoiceListening
                    ? 'جارِ الاستماع... انقر للإيقاف'
                    : 'البحث الصوتي — انطق اسم المقاول أو رقم أمر العمل'
                }
              >
                {isVoiceListening ? (
                  <MicOff className="w-3.5 h-3.5 text-white" aria-hidden="true" />
                ) : (
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
            {voiceFeedback && (
              <div
                role="status"
                aria-live="polite"
                className="absolute z-20 top-full mt-1.5 right-0 left-0 bg-slate-900 dark:bg-slate-800 text-slate-100 text-xs px-2.5 py-1.5 rounded-md shadow-lg border border-slate-700 flex items-center gap-2"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isVoiceListening ? 'bg-red-500 animate-ping' : 'bg-emerald-400'
                  }`}
                />
                <span className="truncate">{voiceFeedback}</span>
              </div>
            )}
          </div>

          {onOpenCustomColumns && (
            <button
              type="button"
              data-testid="open-custom-columns-btn"
              onClick={onOpenCustomColumns}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              إضافة عمود
            </button>
          )}

          {onOpenDeleteContractor && (
            <button
              type="button"
              data-testid="open-delete-contractor-btn"
              onClick={onOpenDeleteContractor}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              حذف حسب المقاول
            </button>
          )}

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

            <button
              type="button"
              data-testid="export-summary-month-btn"
              onClick={onExportSummaryMonth}
              title="تصدير الأعمدة المختارة فقط (م، المقاول، الموقع، أمر العمل، تاريخ العملية، وقت بدء العملية، وقت الاستلام بالواتس اب، تاريخ الإسناد، وقت إسناد العملية) للشهر المختار"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-700 dark:border-sky-500 bg-sky-50 dark:bg-sky-950/60 px-3 py-1.5 text-xs font-semibold text-sky-900 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors"
            >
              <ListChecks className="w-4 h-4" aria-hidden="true" />
              تصدير المختصر (9 أعمدة) · {selectedMonth}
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

      {months.length > 0 && (
        <div
          data-testid="months-quick-tabs"
          className="flex flex-wrap items-center gap-1.5 mb-3 pb-3 border-b border-slate-100 dark:border-slate-800/80"
        >
          <button
            type="button"
            data-testid="month-tab-all"
            onClick={() => onMonthChange('ALL')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all ${
              showAllMonths
                ? 'bg-[#1E3A5F] text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <span>كل الأشهر</span>
            <span className="font-mono-num opacity-85">
              ({totalAllMonthsCount ?? reports.length})
            </span>
          </button>
          {months.map((m) => (
            <button
              key={m}
              type="button"
              data-testid={`month-tab-${m}`}
              onClick={() => onMonthChange(m)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold font-mono-num transition-all ${
                !showAllMonths && selectedMonth === m
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <span>{m}</span>
              {monthCounts[m] !== undefined && (
                <span className="opacity-85">({monthCounts[m]})</span>
              )}
            </button>
          ))}
        </div>
      )}

      {(onContractorFilterChange ||
        onReportTypeFilterChange ||
        onDelayStatusFilterChange ||
        onDateFromChange ||
        onDateToChange) && (
        <div
          data-testid="reports-attribute-filters-bar"
          className="flex flex-wrap items-center gap-3 mb-4 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/75 dark:bg-slate-800/50"
        >
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E3A5F] dark:text-sky-300 shrink-0">
            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تصفية سريعة:</span>
          </div>

          {onContractorFilterChange && (
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="filter-contractor-select"
                className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
              >
                المقاول:
              </label>
              <select
                id="filter-contractor-select"
                data-testid="filter-contractor-select"
                value={contractorFilter}
                onChange={(e) => onContractorFilterChange(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
              >
                <option value="ALL">جميع المقاولين</option>
                {contractors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}

          {onReportTypeFilterChange && (
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="filter-report-type-select"
                className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
              >
                نوع البلاغ:
              </label>
              <select
                id="filter-report-type-select"
                data-testid="filter-report-type-select"
                value={reportTypeFilter}
                onChange={(e) => onReportTypeFilterChange(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
              >
                <option value="ALL">جميع الأنواع</option>
                {reportTypes.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </div>
          )}

          {onDelayStatusFilterChange && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                حالة التأخير:
              </span>
              <div
                role="group"
                aria-label="تصفية حسب حالة التأخير"
                data-testid="filter-delay-status-group"
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-semibold"
              >
                <button
                  type="button"
                  data-testid="delay-filter-all"
                  onClick={() => onDelayStatusFilterChange('all')}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    delayStatusFilter === 'all'
                      ? 'bg-[#1E3A5F] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  data-testid="delay-filter-exceeded"
                  onClick={() => onDelayStatusFilterChange('exceeded')}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    delayStatusFilter === 'exceeded'
                      ? 'bg-red-700 text-white'
                      : 'text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                  }`}
                >
                  متجاوز (&gt; {alertSettings.maxDelayMinutesThreshold || 15} د)
                </button>
                <button
                  type="button"
                  data-testid="delay-filter-on-time"
                  onClick={() => onDelayStatusFilterChange('on_time')}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    delayStatusFilter === 'on_time'
                      ? 'bg-emerald-700 text-white'
                      : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                  }`}
                >
                  غير متجاوز (ضمن المدة)
                </button>
              </div>
            </div>
          )}

          {(onDateFromChange || onDateToChange) && (
            <div className="flex flex-wrap items-center gap-2">
              {onDateFromChange && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  <span>من تاريخ:</span>
                  <input
                    type="date"
                    data-testid="filter-date-from"
                    aria-label="من تاريخ"
                    value={dateFrom}
                    onChange={(e) => onDateFromChange(e.target.value)}
                    className="font-mono-num rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
                  />
                </label>
              )}
              {onDateToChange && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  <span>إلى تاريخ:</span>
                  <input
                    type="date"
                    data-testid="filter-date-to"
                    aria-label="إلى تاريخ"
                    value={dateTo}
                    onChange={(e) => onDateToChange(e.target.value)}
                    className="font-mono-num rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
                  />
                </label>
              )}
            </div>
          )}

          {hasActiveAttributeFilters && onClearAllFilters && (
            <button
              type="button"
              data-testid="clear-attribute-filters-btn"
              onClick={onClearAllFilters}
              className="ms-auto inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              مسح التصفية
            </button>
          )}
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          data-testid="offline-sync-progress-banner"
          className="mb-4 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/90 dark:bg-red-950/40 p-3.5 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-red-800 dark:text-red-200">
              <WifiOff className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
              <span>وضع عدم الاتصال — Syncing... في انتظار عودة الشبكة</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>
                {pendingSyncCount > 0
                  ? `${pendingSyncCount} تغييرات محفوظة محلياً وستُزامن تلقائياً عند الاتصال`
                  : 'جميع التغييرات محفوظة محلياً وستُزامن تلقائياً فور عودة الاتصال'}
              </span>
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-red-100 dark:bg-red-900/50 overflow-hidden relative">
            <motion.div
              className="h-full w-1/3 rounded-full bg-gradient-to-r from-red-500 via-amber-500 to-red-600"
              initial={{ x: '-100%' }}
              animate={{ x: '320%' }}
              transition={{
                repeat: Infinity,
                duration: 1.6,
                ease: 'easeInOut',
              }}
            />
          </div>
        </div>
      )}

      {reports.length === 0 ? (
        totalAllMonthsCount === 0 ||
        (totalAllMonthsCount === undefined &&
          !searchQuery.trim() &&
          !hasActiveAttributeFilters &&
          quickFilterMode === 'all') ? (
          <div
            data-testid="reports-empty-welcome-state"
            className="py-14 px-6 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl bg-gradient-to-b from-white to-slate-50/50 dark:from-slate-900 dark:to-slate-950/40 shadow-xs space-y-4"
          >
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 ring-8 ring-emerald-50/50 dark:ring-emerald-950/30 mx-auto">
              <FileSpreadsheet className="w-7 h-7" />
            </div>
            <div className="max-w-md mx-auto space-y-1.5">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ابدأ باستيراد ملف إكسيل أو تسجيل بلاغ جديد
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                لا توجد بلاغات مسجلة حتى الآن. يمكنك استيراد ملف إكسيل (.xlsx) يحتوي على البلاغات أو البدء بإضافة بلاغ جديد مباشرة من النموذج.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                data-testid="empty-state-import-btn"
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold shadow-sm transition-all"
              >
                <Upload className="w-4 h-4" />
                استيراد ملف Excel
              </button>
              <button
                type="button"
                data-testid="empty-state-new-report-btn"
                onClick={() => {
                  if (onNewReportClick) {
                    onNewReportClick();
                  } else {
                    document.getElementById('report-form')?.scrollIntoView({ behavior: 'smooth' });
                  }
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 px-4 py-2 text-xs font-bold shadow-xs transition-all"
              >
                <Plus className="w-4 h-4" />
                تسجيل بلاغ جديد
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="reports-no-match-state"
            className="py-12 px-4 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50/50 dark:bg-slate-800/40 space-y-2.5"
          >
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              لا توجد بلاغات مطابقة {showAllMonths ? 'في كل الأشهر' : `لشهر ${selectedMonth}`}
              {searchQuery.trim() ? ` أو لبحث "${searchQuery}"` : ''}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يمكنك تعديل خيارات التصفية أعلاه أو تغيير الشهر المختار لعرض المزيد من البلاغات.
            </p>
            {(hasActiveAttributeFilters || searchQuery.trim() || quickFilterMode !== 'all') &&
              onClearAllFilters && (
                <button
                  type="button"
                  data-testid="empty-state-reset-filters-btn"
                  onClick={onClearAllFilters}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-[#1E3A5F] dark:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  إعادة تعيين جميع الفلاتر
                </button>
              )}
          </div>
        )
      ) : (
        <div className="space-y-3">
          {/* Dedicated Mobile / Android APK Cards View */}
          <div
            data-testid="reports-mobile-cards-container"
            className="md:hidden space-y-3"
          >
            {visibleReports.map((rec, idx) => {
              const isExceeded =
                alertSettings.alertsEnabled &&
                alertSettings.maxDelayMinutesThreshold > 0 &&
                rec.assignmentDelayMinutes > alertSettings.maxDelayMinutesThreshold;
              const isHighlighted = highlightedReportId === rec.id;

              return (
                <article
                  key={`mobile-${rec.id}`}
                  className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                    isHighlighted
                      ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-500 ring-2 ring-amber-500/40'
                      : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center justify-center rounded-md bg-[#1E3A5F] text-white px-1.5 py-0.5 text-[10px] font-mono-num font-bold">
                          #{idx + 1}
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono-num text-sm font-bold text-slate-900 dark:text-white"
                        >
                          {rec.workOrder || '—'}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        {rec.contractor} · {rec.reportType}
                      </div>
                      {rec.location && (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          الموقع: {rec.location}
                        </div>
                      )}
                    </div>

                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-md text-[11px] font-bold font-mono-num border ${
                        isExceeded
                          ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      }`}
                    >
                      {rec.assignmentDelayMinutes} د {isExceeded ? '· تجاوز' : ''}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/60 p-2 text-[11px]">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">تاريخ العملية: </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {rec.operationDate || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">البدء: </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {rec.operationStartTime || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">تاريخ الإسناد: </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {rec.assignmentDate || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">وقت الإسناد: </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {rec.assignmentTime || '—'}
                      </span>
                    </div>
                  </div>

                  {(rec.reportIssue || rec.assignmentIssue) && (
                    <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                      {rec.reportIssue && (
                        <div className="truncate">
                          <span className="font-semibold text-slate-500">مشكلة البلاغ: </span>
                          {rec.reportIssue}
                        </div>
                      )}
                      {rec.assignmentIssue && (
                        <div className="truncate">
                          <span className="font-semibold text-slate-500">مشكلة الإسناد: </span>
                          {rec.assignmentIssue}
                        </div>
                      )}
                    </div>
                  )}

                  {(rec.beforeImageDataUrl || rec.afterImageDataUrl) && (
                    <div className="flex items-center gap-2 pt-0.5">
                      {rec.beforeImageDataUrl && (
                        <img
                          src={rec.beforeImageDataUrl}
                          alt={`صورة قبل للبلاغ ${rec.workOrder}`}
                          className="w-12 h-9 object-cover rounded border border-slate-200 dark:border-slate-700"
                        />
                      )}
                      {rec.afterImageDataUrl && (
                        <img
                          src={rec.afterImageDataUrl}
                          alt={`صورة بعد للبلاغ ${rec.workOrder}`}
                          className="w-12 h-9 object-cover rounded border border-slate-200 dark:border-slate-700"
                        />
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/70">
                    {onExportSingleReport && (
                      <button
                        type="button"
                        data-testid={`export-single-report-mobile-btn-${rec.id}`}
                        aria-label={`تصدير البلاغ ${rec.workOrder} إلى Excel`}
                        onClick={() => onExportSingleReport(rec)}
                        className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>تصدير Excel</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`تعديل البلاغ ${rec.workOrder}`}
                      onClick={() => onEdit(rec)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`حذف البلاغ ${rec.workOrder}`}
                      onClick={() => onDelete(rec)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/60 px-3 py-1.5 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>حذف</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop & Tablet Dense Table View */}
          <div className="hidden md:block space-y-2">
          {/* Column Folding & Smooth Scroll Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex flex-wrap items-center gap-2 relative">
              <button
                type="button"
                data-testid="toggle-compact-columns-btn"
                onClick={() => {
                  setCollapseNonEssentialCols((prev) => !prev);
                  setManuallyCollapsedColKeys([]);
                }}
                className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  collapseNonEssentialCols
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white dark:border-sky-600 dark:bg-sky-600'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {collapseNonEssentialCols
                    ? `إظهار الأعمدة المطوية (${collapsedCount})`
                    : 'طي الأعمدة غير الضرورية للهاتف'}
                </span>
              </button>

              {secondaryColumns.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    data-testid="column-collapse-picker-btn"
                    onClick={() => setColumnPickerOpen((prev) => !prev)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                  >
                    <span>تخصيص الأعمدة</span>
                    {collapsedCount > 0 && !collapseNonEssentialCols && (
                      <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200">
                        -{collapsedCount}
                      </span>
                    )}
                  </button>

                  {columnPickerOpen && (
                    <div
                      data-testid="column-collapse-picker-menu"
                      className="absolute right-0 mt-1.5 z-30 w-64 max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-2.5 space-y-1.5 text-right"
                    >
                      <div className="flex items-center justify-between px-1 pb-1.5 border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        <span>اختر الأعمدة الظاهرة</span>
                        <button
                          type="button"
                          onClick={() => setColumnPickerOpen(false)}
                          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                          aria-label="إغلاق قائمة الأعمدة"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {secondaryColumns.map((col) => {
                        const isVisible = displayedColumns.some((v) => v.key === col.key);
                        return (
                          <label
                            key={col.key}
                            className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-xs text-slate-700 dark:text-slate-200"
                          >
                            <input
                              type="checkbox"
                              checked={isVisible}
                              onChange={() => toggleManualColumnCollapse(col.key)}
                              className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                            />
                            <span className="truncate">{col.title}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
              <MoveHorizontal className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-hidden="true" />
              <span>اسحب الجدول أفقياً لاستعراض الأعمدة</span>
            </span>
          </div>

          <div
            data-testid="reports-table-scroll-container"
            className="w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth touch-pan-x [-webkit-overflow-scrolling:touch] border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <table className="w-full min-w-max text-[11.5px] text-center border-collapse">
              <thead>
                <tr className="bg-[#1E3A5F] text-white">
                  {displayedColumns.map((col) => (
                    <th
                      key={col.key}
                      className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center"
                    >
                      {col.title}
                    </th>
                  ))}
                  <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center">
                    إجراءات
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {visibleReports.map((rec, idx) => (
                  <motion.tr
                    key={rec.id}
                    id={`report-row-${rec.id}`}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, delay: Math.min(idx * 0.015, 0.2) }}
                    data-highlighted={highlightedReportId === rec.id ? 'true' : undefined}
                    className={`transition-colors ${
                      highlightedReportId === rec.id
                        ? 'bg-amber-50/90 dark:bg-amber-950/40 ring-2 ring-inset ring-amber-500 dark:ring-amber-400'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 even:bg-slate-50/60 dark:even:bg-slate-800/40'
                    }`}
                  >
                    {displayedColumns.map((col) => {
                    switch (col.key) {
                      case 'م':
                        return (
                          <td
                            key={col.key}
                            className="px-2 py-2.5 font-mono-num text-slate-600 dark:text-slate-400"
                          >
                            {idx + 1}
                          </td>
                        );
                      case 'المقاول':
                        return (
                          <td
                            key={col.key}
                            className="px-2 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap"
                          >
                            {rec.contractor}
                          </td>
                        );
                      case 'نوع البلاغ':
                        return (
                          <td
                            key={col.key}
                            className="px-2 py-2.5 text-slate-800 dark:text-slate-200 whitespace-nowrap"
                          >
                            {rec.reportType}
                          </td>
                        );
                      case 'الموقع':
                        return (
                          <td
                            key={col.key}
                            className="px-2 py-2.5 text-slate-800 dark:text-slate-200 whitespace-nowrap"
                          >
                            {rec.location}
                          </td>
                        );
                      case 'أمر العمل \\ العملية':
                        return (
                          <td
                            key={col.key}
                            dir="ltr"
                            className="px-2 py-2.5 font-mono-num font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap"
                          >
                            {rec.workOrder}
                          </td>
                        );
                      case 'تاريخ العملية':
                        return (
                          <td
                            key={col.key}
                            className="px-2 py-2.5 font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap"
                          >
                            {rec.operationDate}
                          </td>
                        );
                      case 'وقت بدء العملية':
                        return (
                          <td
                            key={col.key}
                            className="px-1.5 py-2.5 font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap"
                          >
                            {rec.operationStartTime}
                          </td>
                        );
                      case 'وقت الاستلام بالواتساب':
                        return (
                          <td
                            key={col.key}
                            className="px-1.5 py-2.5 font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap"
                          >
                            {rec.whatsappReceivedTime || '—'}
                          </td>
                        );
                      case 'تاريخ الإسناد':
                        return (
                          <td
                            key={col.key}
                            className="px-2 py-2.5 font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap"
                          >
                            {rec.assignmentDate}
                          </td>
                        );
                      case 'وقت إسناد العملية':
                        return (
                          <td
                            key={col.key}
                            className="px-1.5 py-2.5 font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap"
                          >
                            {rec.assignmentTime}
                          </td>
                        );
                      case 'مشكلة البلاغ':
                        return (
                          <td
                            key={col.key}
                            title={rec.reportIssue}
                            className="px-2 py-2.5 text-slate-700 dark:text-slate-300 max-w-[115px] truncate"
                          >
                            {rec.reportIssue || '—'}
                          </td>
                        );
                      case 'التسجيل&للاسناد': {
                        const isExceeded =
                          alertSettings.alertsEnabled &&
                          alertSettings.maxDelayMinutesThreshold > 0 &&
                          rec.assignmentDelayMinutes >
                            alertSettings.maxDelayMinutesThreshold;
                        if (isExceeded) {
                          return (
                            <td key={col.key} className="px-2 py-2.5 font-mono-num font-bold whitespace-nowrap">
                              <span className="text-red-700 dark:text-red-400">
                                {rec.assignmentDelayMinutes} د · تجاوز
                              </span>
                            </td>
                          );
                        }
                        return (
                          <td key={col.key} className="px-2 py-2.5 font-mono-num font-bold whitespace-nowrap">
                            <span className="text-[#1E3A5F] dark:text-sky-400">
                              {rec.assignmentDelayMinutes} د
                            </span>
                          </td>
                        );
                      }
                      case 'مشكلة الإسناد':
                        return (
                          <td
                            key={col.key}
                            title={rec.assignmentIssue}
                            className="px-2 py-2.5 text-slate-700 dark:text-slate-300 max-w-[135px] truncate"
                          >
                            {rec.assignmentIssue || '—'}
                          </td>
                        );
                      case 'صورة قبل':
                        return (
                          <td key={col.key} className="px-1.5 py-2.5">
                            {rec.beforeImageDataUrl ? (
                              <img
                                src={rec.beforeImageDataUrl}
                                alt={`صورة قبل للبلاغ ${rec.workOrder}`}
                                className="w-9 h-7 object-cover rounded border border-slate-200 dark:border-slate-700 mx-auto"
                              />
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500 text-[10px]">
                                لا يوجد صوره
                              </span>
                            )}
                          </td>
                        );
                      case 'صورة بعد':
                        return (
                          <td key={col.key} className="px-1.5 py-2.5">
                            {rec.afterImageDataUrl ? (
                              <img
                                src={rec.afterImageDataUrl}
                                alt={`صورة بعد للبلاغ ${rec.workOrder}`}
                                className="w-9 h-7 object-cover rounded border border-slate-200 dark:border-slate-700 mx-auto"
                              />
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500 text-[10px]">
                                لا يوجد صوره
                              </span>
                            )}
                          </td>
                        );
                      default: {
                        const customVal =
                          rec.customValues?.[col.customId || col.key] ??
                          rec.customValues?.[col.title] ??
                          '';
                        if (col.customType === 'image') {
                          return (
                            <td key={col.key} className="px-1.5 py-2.5">
                              {customVal && customVal.startsWith('data:image/') ? (
                                <img
                                  src={customVal}
                                  alt={`${col.title} للبلاغ ${rec.workOrder}`}
                                  className="w-9 h-7 object-cover rounded border border-slate-200 dark:border-slate-700 mx-auto"
                                />
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500 text-[10px]">
                                  لا يوجد صوره
                                </span>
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
                            className={`px-2 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap ${
                              isMonoType ? 'font-mono-num' : ''
                            }`}
                          >
                            {customVal || '—'}
                          </td>
                        );
                      }
                    }
                  })}
                  <td className="px-2 py-2.5 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {onExportSingleReport && (
                        <button
                          type="button"
                          data-testid={`export-single-report-btn-${rec.id}`}
                          aria-label={`تصدير البلاغ ${rec.workOrder} إلى Excel`}
                          title="تصدير التقرير الفردي إلى Excel (.xlsx)"
                          onClick={() => onExportSingleReport(rec)}
                          className="inline-flex items-center gap-1 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                        >
                          <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                          تصدير Excel
                        </button>
                      )}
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
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
        </div>
      )}

      {totalCount > 5 && (
        <div
          data-testid="reports-pagination-bar"
          className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-xs text-slate-600 dark:text-slate-400">
            يتم عرض أحدث{' '}
            <strong className="font-mono-num text-slate-900 dark:text-slate-100">
              {visibleReports.length}
            </strong>{' '}
            بلاغاً (من الأحدث إلى الأقدم) من أصل{' '}
            <strong className="font-mono-num text-slate-900 dark:text-slate-100">
              {totalCount}
            </strong>
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {visibleLimit > 5 && (
              <button
                type="button"
                data-testid="table-collapse-btn"
                onClick={() => setVisibleLimit(5)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                عرض أحدث 5 فقط
              </button>
            )}
            {hasMore && (
              <button
                type="button"
                data-testid="table-show-more-btn"
                onClick={() => setVisibleLimit((prev) => prev + 5)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#162D4A] transition-colors shadow-xs"
              >
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                عرض المزيد (متبقي {remainingCount})
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
