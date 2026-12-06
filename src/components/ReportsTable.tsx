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
  ArrowUpDown,
  Copy,
  Check,
  CheckSquare,
  Download,
  AlertTriangle,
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
import {
  copyTextToClipboard,
  createSelectedReportsCsvBlob,
  triggerDownloadFromBlob,
} from '../utils/bulkExport';
import type { DailySummaryFocusMode } from '../utils/browserNotification';

export type ReportsSortOption =
  | 'newest'
  | 'oldest'
  | 'delay_desc'
  | 'delay_asc'
  | 'contractor';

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
  onBulkDelete?: (records: ReportRecord[]) => void;
  onBulkExportExcel?: (records: ReportRecord[]) => void;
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
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
  lowSpecMode?: boolean;
}

function parseRecordTimestamp(rec: ReportRecord): number {
  if (rec.operationDate) {
    const parts = rec.operationDate.split('-');
    if (parts.length === 3) {
      const [dd, mm, yyyy] = parts;
      const iso = `${yyyy}-${mm}-${dd}T${rec.operationStartTime || '00:00'}:00`;
      const t = new Date(iso).getTime();
      if (!Number.isNaN(t)) return t;
    }
  }
  const fallback = rec.createdAt;
  if (fallback) {
    const t = new Date(fallback).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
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
  onBulkDelete,
  onBulkExportExcel,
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
  onNotify,
  lowSpecMode = false,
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
  const [sortBy, setSortBy] = useState<ReportsSortOption>('newest');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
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
    } catch {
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

  useEffect(() => {
    const validIds = new Set(reports.map((r) => r.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [reports]);

  const sortedReports = useMemo(() => {
    if (sortBy === 'newest') return reports;
    const copy = [...reports];
    if (sortBy === 'oldest') {
      return copy.reverse();
    }
    if (sortBy === 'delay_desc') {
      return copy.sort((a, b) => (b.assignmentDelayMinutes || 0) - (a.assignmentDelayMinutes || 0));
    }
    if (sortBy === 'delay_asc') {
      return copy.sort((a, b) => (a.assignmentDelayMinutes || 0) - (b.assignmentDelayMinutes || 0));
    }
    if (sortBy === 'contractor') {
      return copy.sort((a, b) => {
        const cmp = a.contractor.localeCompare(b.contractor, 'ar');
        return cmp !== 0 ? cmp : parseRecordTimestamp(b) - parseRecordTimestamp(a);
      });
    }
    return copy;
  }, [reports, sortBy]);

  const hasActiveAttributeFilters =
    contractorFilter !== 'ALL' ||
    reportTypeFilter !== 'ALL' ||
    delayStatusFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    sortBy !== 'newest';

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
    sortBy,
  ]);

  const { visibleReports, totalCount, remainingCount, hasMore } = useMemo(() => {
    if (sortBy === 'newest') {
      return paginateReportsMostRecent(sortedReports, visibleLimit);
    }
    const clamped = Math.max(1, visibleLimit);
    const slice = sortedReports.slice(0, clamped);
    return {
      visibleReports: slice,
      totalCount: sortedReports.length,
      remainingCount: Math.max(0, sortedReports.length - slice.length),
      hasMore: sortedReports.length > slice.length,
    };
  }, [sortedReports, visibleLimit, sortBy]);

  const selectedRecords = useMemo(
    () => sortedReports.filter((r) => selectedIds.has(r.id)),
    [sortedReports, selectedIds]
  );

  const allVisibleSelected =
    visibleReports.length > 0 && visibleReports.every((r) => selectedIds.has(r.id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const r of visibleReports) next.delete(r.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const r of visibleReports) next.add(r.id);
        return next;
      });
    }
  };

  const handleSelectAllFiltered = () => {
    setSelectedIds(new Set(sortedReports.map((r) => r.id)));
  };

  const handleCopyWorkOrder = async (workOrder: string, id: string) => {
    const ok = await copyTextToClipboard(workOrder);
    if (ok) {
      setCopiedId(id);
      onNotify?.('success', `تم نسخ رقم أمر العمل: ${workOrder}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  const handleBulkCsvExport = () => {
    if (selectedRecords.length === 0) return;
    const blob = createSelectedReportsCsvBlob(selectedRecords, customColumns);
    const filename = `بلاغات_محددة_${new Date().toISOString().slice(0, 10)}.csv`;
    triggerDownloadFromBlob(blob, filename);
    onNotify?.('success', `تم تصدير ${selectedRecords.length} بلاغات محددة بصيغة CSV.`);
  };

  const handleConfirmBulkDelete = () => {
    if (selectedRecords.length === 0 || !onBulkDelete) {
      setConfirmBulkDeleteOpen(false);
      return;
    }
    onBulkDelete(selectedRecords);
    setSelectedIds(new Set());
    setConfirmBulkDeleteOpen(false);
  };

  return (
    <section
      id="reports-table"
      data-action="reports-table"
      data-low-spec={String(lowSpecMode)}
      aria-labelledby="table-heading"
      className={`glass-surface rounded-2xl p-3.5 sm:p-5 max-w-full min-w-0 overflow-hidden ${
        lowSpecMode ? '' : 'transition-colors'
      }`}
    >
      {/* Top Header & Actions Toolbar — Mobile-First Grid/Flex with zero clipping */}
      <div className="flex flex-col gap-3.5 pb-3.5 sm:pb-4 mb-3.5 sm:mb-4 border-b border-slate-200/70 dark:border-white/10 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
            <h2 id="table-heading" className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              جدول معاينة البلاغات المسجلة
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              النطاق:{' '}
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
              </strong>
            </span>
          </div>

          {onQuickFilterChange && (
            <div
              role="group"
              aria-label="تصفية سريعة للبلاغات"
              data-testid="reports-quick-filter-group"
              className="glass-subtle inline-flex flex-wrap items-center rounded-xl p-0.5 text-[11px] font-semibold max-w-full"
            >
              <button
                type="button"
                data-testid="quick-filter-all"
                onClick={() => onQuickFilterChange('all')}
                className={`rounded-lg px-2.5 py-1.5 min-h-[34px] transition-colors ${
                  quickFilterMode === 'all'
                    ? 'accent-btn text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/40 dark:hover:bg-white/10'
                }`}
              >
                الكل
              </button>
              <button
                type="button"
                data-testid="quick-filter-today"
                onClick={() => onQuickFilterChange('today')}
                className={`rounded-lg px-2.5 py-1.5 min-h-[34px] transition-colors ${
                  quickFilterMode === 'today'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/40 dark:hover:bg-white/10'
                }`}
              >
                مسجلة اليوم (<span className="font-mono-num">{todayReportsCount}</span>)
              </button>
              <button
                type="button"
                data-testid="quick-filter-delayed"
                onClick={() => onQuickFilterChange('delayed')}
                className={`rounded-lg px-2.5 py-1.5 min-h-[34px] transition-colors ${
                  quickFilterMode === 'delayed'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/40 dark:hover:bg-white/10'
                }`}
              >
                المتأخرة (<span className="font-mono-num">{delayedReportsCount}</span>)
              </button>
            </div>
          )}
        </div>

        {/* Search + Month Select + Sort */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center min-w-0">
          <div className="sm:col-span-5 relative min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="search-reports"
              data-action="search-input"
              type="search"
              aria-label="بحث برقم أمر العمل أو المقاول أو الموقع"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="بحث برقم أمر العمل أو المقاول أو الموقع..."
              className="glass-subtle w-full min-h-[42px] rounded-xl pr-9 pl-16 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
            />
            <div className="absolute left-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="مسح نص البحث"
                  className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors rounded"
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
                className={`p-1.5 rounded-lg transition-all ${
                  isVoiceListening
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400'
                }`}
                title="البحث الصوتي"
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
                className="absolute z-20 top-full mt-1.5 right-0 left-0 bg-slate-900 text-slate-100 text-xs px-2.5 py-1.5 rounded-lg shadow-lg border border-slate-700 flex items-center gap-2"
              >
                <span className="truncate">{voiceFeedback}</span>
              </div>
            )}
          </div>

          <div className="sm:col-span-4 flex items-center gap-2 min-w-0">
            <label
              htmlFor="month-filter"
              className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0"
            >
              الشهر:
            </label>
            <select
              id="month-filter"
              value={showAllMonths ? 'ALL' : selectedMonth}
              onChange={(e) => onMonthChange(e.target.value)}
              className="glass-subtle font-mono-num w-full min-w-0 min-h-[42px] rounded-xl px-2.5 py-2 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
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

          <div className="sm:col-span-3 flex items-center gap-2 min-w-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <select
              data-testid="reports-sort-select"
              aria-label="ترتيب البلاغات"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ReportsSortOption)}
              className="glass-subtle w-full min-w-0 min-h-[42px] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none"
            >
              <option value="newest">الأحدث أولاً</option>
              <option value="oldest">الأقدم أولاً</option>
              <option value="delay_desc">الأعلى تأخيراً أولاً</option>
              <option value="delay_asc">الأسرع إسناداً أولاً</option>
              <option value="contractor">حسب اسم المقاول</option>
            </select>
          </div>
        </div>

        {/* Action Buttons Toolbar — Responsive 2-col Grid on Mobile, Wrapped Flex on Desktop */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2 min-w-0">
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

          <div className="col-span-2 sm:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
            <select
              id="export-mode-select"
              data-testid="export-mode-select"
              aria-label="طريقة تقسيم ملف التصدير"
              value={exportMode}
              onChange={(e) =>
                onExportModeChange(e.target.value as ExportGroupingMode)
              }
              className="glass-subtle w-full sm:w-auto min-w-0 min-h-[40px] rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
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
              data-action="export-excel"
              onClick={onExportExcel}
              className="w-full sm:w-auto min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white transition-colors text-center"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {exportMode === 'selected_month'
                  ? `تصدير شهر ${selectedMonth} (.xlsx)`
                  : exportMode === 'all_by_month'
                  ? 'تصدير شهر بشهر (.xlsx)'
                  : exportMode === 'by_week'
                  ? 'تصدير أسبوع بأسبوع (.xlsx)'
                  : exportMode === 'by_year'
                  ? 'تصدير سنة بسنة (.xlsx)'
                  : 'تصدير الكل (.xlsx)'}
              </span>
            </button>
          </div>

          <button
            type="button"
            data-testid="export-summary-month-btn"
            onClick={onExportSummaryMonth}
            title="تصدير الأعمدة المختارة فقط (9 أعمدة) للشهر المختار"
            className="col-span-2 sm:col-span-1 sm:w-auto min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-600/40 bg-sky-500/12 px-3 py-1.5 text-xs font-semibold text-sky-900 dark:text-sky-200 hover:bg-sky-500/20 transition-colors"
          >
            <ListChecks className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">تصدير المختصر (9 أعمدة) · {selectedMonth}</span>
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="glass-subtle min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:opacity-90 transition-opacity"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">استيراد Excel</span>
          </button>

          <button
            type="button"
            data-action="export-pdf"
            onClick={onOpenPdfPreview}
            className="accent-btn min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white transition-colors"
          >
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">تصدير PDF</span>
          </button>

          <button
            type="button"
            data-testid="export-whatsapp-btn"
            onClick={onOpenWhatsAppShare}
            className="min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-600/40 bg-emerald-500/12 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
          >
            <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">إرسال للواتساب</span>
          </button>

          <button
            type="button"
            data-testid="share-excel-btn"
            onClick={onShareMonthExcel}
            className="glass-subtle min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:opacity-90 transition-opacity"
          >
            <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">مشاركة الإكسيل</span>
          </button>

          {onOpenCustomColumns && (
            <button
              type="button"
              data-testid="open-custom-columns-btn"
              onClick={onOpenCustomColumns}
              className="glass-subtle min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-opacity"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">إضافة عمود</span>
            </button>
          )}

          {onOpenDeleteContractor && (
            <button
              type="button"
              data-testid="open-delete-contractor-btn"
              onClick={onOpenDeleteContractor}
              className="min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">حذف حسب المقاول</span>
            </button>
          )}
        </div>
      </div>

      {/* Months Tabs */}
      {months.length > 0 && (
        <div
          data-testid="months-quick-tabs"
          className="flex flex-wrap items-center gap-1.5 mb-3 pb-3 border-b border-slate-200/60 dark:border-white/10"
        >
          <button
            type="button"
            data-testid="month-tab-all"
            onClick={() => onMonthChange('ALL')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-all ${
              showAllMonths
                ? 'accent-btn text-white shadow-xs'
                : 'glass-subtle text-slate-700 dark:text-slate-300'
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
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold font-mono-num transition-all ${
                !showAllMonths && selectedMonth === m
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'glass-subtle text-slate-700 dark:text-slate-300'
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

      {/* Attribute Filters Bar */}
      {(onContractorFilterChange ||
        onReportTypeFilterChange ||
        onDelayStatusFilterChange ||
        onDateFromChange ||
        onDateToChange) && (
        <div
          data-testid="reports-attribute-filters-bar"
          className="glass-subtle flex flex-wrap items-center gap-2.5 sm:gap-3 mb-4 px-3 py-2.5 rounded-xl"
        >
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-800 dark:text-sky-300 shrink-0">
            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تصفية سريعة:</span>
          </div>

          {onContractorFilterChange && (
            <div className="flex items-center gap-1.5 min-w-0">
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
                className="glass-subtle rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none"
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
            <div className="flex items-center gap-1.5 min-w-0">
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
                className="glass-subtle rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none"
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
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                حالة التأخير:
              </span>
              <div
                role="group"
                aria-label="تصفية حسب حالة التأخير"
                data-testid="filter-delay-status-group"
                className="glass-subtle inline-flex flex-wrap items-center rounded-lg p-0.5 text-[11px] font-semibold"
              >
                <button
                  type="button"
                  data-testid="delay-filter-all"
                  onClick={() => onDelayStatusFilterChange('all')}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    delayStatusFilter === 'all'
                      ? 'accent-btn text-white'
                      : 'text-slate-600 dark:text-slate-300'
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
                      : 'text-red-700 dark:text-red-400'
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
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  ضمن المدة
                </button>
              </div>
            </div>
          )}

          {(onDateFromChange || onDateToChange) && (
            <div className="flex flex-wrap items-center gap-2">
              {onDateFromChange && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span>من:</span>
                  <input
                    type="date"
                    data-testid="filter-date-from"
                    aria-label="من تاريخ"
                    value={dateFrom}
                    onChange={(e) => onDateFromChange(e.target.value)}
                    className="glass-subtle font-mono-num rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                </label>
              )}
              {onDateToChange && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span>إلى:</span>
                  <input
                    type="date"
                    data-testid="filter-date-to"
                    aria-label="إلى تاريخ"
                    value={dateTo}
                    onChange={(e) => onDateToChange(e.target.value)}
                    className="glass-subtle font-mono-num rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                </label>
              )}
            </div>
          )}

          {hasActiveAttributeFilters && (
            <button
              type="button"
              data-testid="clear-attribute-filters-btn"
              onClick={() => {
                setSortBy('newest');
                onClearAllFilters?.();
              }}
              className="ms-auto glass-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:opacity-85"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              إعادة ضبط الفلاتر
            </button>
          )}
        </div>
      )}

      {/* Bulk Selection Bar */}
      {selectedIds.size > 0 && (
        <div
          data-testid="reports-bulk-action-bar"
          className="mb-4 rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 accent-pill"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <CheckSquare className="w-4 h-4 shrink-0" />
            <span className="font-mono-num">تم تحديد {selectedRecords.length} بلاغ</span>
            {sortedReports.length > selectedRecords.length && (
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                className="text-[11px] underline opacity-90 hover:opacity-100 cursor-pointer"
              >
                تحديد كل المصفى ({sortedReports.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-[11px] underline opacity-80 hover:opacity-100 cursor-pointer"
            >
              إلغاء التحديد
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onBulkExportExcel && (
              <button
                type="button"
                data-testid="reports-bulk-export-excel-btn"
                onClick={() => onBulkExportExcel(selectedRecords)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 min-h-[36px] text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>تصدير المحدد Excel</span>
              </button>
            )}
            <button
              type="button"
              data-testid="reports-bulk-export-csv-btn"
              onClick={handleBulkCsvExport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 min-h-[36px] text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV المحدد</span>
            </button>
            {onBulkDelete && (
              <button
                type="button"
                data-testid="reports-bulk-delete-btn"
                onClick={() => setConfirmBulkDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 min-h-[36px] text-xs font-bold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف المحدد ({selectedRecords.length})</span>
              </button>
            )}
          </div>
        </div>
      )}

      {confirmBulkDeleteOpen && (
        <div
          data-testid="reports-bulk-delete-confirm"
          className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/12 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2 font-bold text-rose-800 dark:text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>
              هل أنت متأكد من حذف {selectedRecords.length} بلاغاً محدداً نهائياً من النظام والمزامنة؟
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmBulkDeleteOpen(false)}
              className="glass-subtle rounded-lg px-3 py-1.5 font-semibold"
            >
              إلغاء
            </button>
            <button
              type="button"
              data-testid="reports-bulk-delete-confirm-btn"
              onClick={handleConfirmBulkDelete}
              className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-1.5 font-bold"
            >
              تأكيد حذف ({selectedRecords.length})
            </button>
          </div>
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          data-testid="offline-sync-progress-banner"
          className="mb-4 rounded-xl border border-red-400/40 bg-red-500/12 p-3.5 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-red-800 dark:text-red-200">
              <WifiOff className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
              <span>وضع عدم الاتصال — في انتظار عودة الشبكة</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>
                {pendingSyncCount > 0
                  ? `${pendingSyncCount} تغييرات محفوظة محلياً وستُزامن تلقائياً`
                  : 'جميع التغييرات محفوظة محلياً وستُزامن تلقائياً'}
              </span>
            </div>
          </div>
        </div>
      )}

      {sortedReports.length === 0 ? (
        totalAllMonthsCount === 0 ||
        (totalAllMonthsCount === undefined &&
          !searchQuery.trim() &&
          !hasActiveAttributeFilters &&
          quickFilterMode === 'all') ? (
          <div
            data-testid="reports-empty-welcome-state"
            className="glass-subtle py-12 px-5 text-center border-2 border-dashed rounded-2xl space-y-4"
          >
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 mx-auto">
              <FileSpreadsheet className="w-7 h-7" />
            </div>
            <div className="max-w-md mx-auto space-y-1.5">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ابدأ باستيراد ملف إكسيل أو تسجيل بلاغ جديد
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                لا توجد بلاغات مسجلة حتى الآن. يمكنك استيراد ملف إكسيل (.xlsx) أو البدء بإضافة بلاغ جديد من النموذج.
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
                  if (onNewReportClick) onNewReportClick();
                  else document.getElementById('report-form')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="glass-subtle inline-flex items-center gap-2 rounded-xl text-slate-800 dark:text-slate-200 px-4 py-2 text-xs font-bold"
              >
                <Plus className="w-4 h-4" />
                تسجيل بلاغ جديد
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="reports-no-match-state"
            className="glass-subtle py-12 px-4 text-center border border-dashed rounded-xl space-y-2.5"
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
                  onClick={() => {
                    setSortBy('newest');
                    onClearAllFilters();
                  }}
                  className="glass-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  إعادة تعيين جميع الفلاتر
                </button>
              )}
          </div>
        )
      ) : (
        <div className="space-y-3">
          {/* Mobile Multi-Select Header */}
          <div className="md:hidden flex items-center justify-between gap-2 px-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                data-testid="reports-mobile-select-all-checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectVisible}
                className="w-4 h-4 rounded border-slate-400 text-sky-600 focus:ring-sky-500"
              />
              <span>تحديد الكل المعروض ({visibleReports.length})</span>
            </label>
          </div>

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
              const isSelected = selectedIds.has(rec.id);

              return (
                <article
                  key={`mobile-${rec.id}`}
                  className={`glass-subtle rounded-xl p-3.5 space-y-2.5 ${
                    lowSpecMode ? '' : 'transition-all'
                  } ${
                    isHighlighted
                      ? 'ring-2 ring-amber-500 border-amber-500'
                      : isSelected
                      ? 'ring-2 ring-sky-500/70 border-sky-500/60'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <label className="pt-0.5 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          data-testid={`report-mobile-checkbox-${rec.id}`}
                          aria-label={`تحديد البلاغ ${rec.workOrder}`}
                          checked={isSelected}
                          onChange={() => toggleSelectOne(rec.id)}
                          className="w-4 h-4 rounded border-slate-400 text-sky-600 focus:ring-sky-500"
                        />
                      </label>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center justify-center rounded-md accent-btn text-white px-1.5 py-0.5 text-[10px] font-mono-num font-bold">
                            #{idx + 1}
                          </span>
                          <span
                            dir="ltr"
                            className="font-mono-num text-sm font-bold text-slate-900 dark:text-white"
                          >
                            {rec.workOrder || '—'}
                          </span>
                          {rec.workOrder && (
                            <button
                              type="button"
                              aria-label={`نسخ رقم أمر العمل ${rec.workOrder}`}
                              onClick={() => void handleCopyWorkOrder(rec.workOrder, rec.id)}
                              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-slate-400 hover:text-sky-500"
                            >
                              {copiedId === rec.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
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

                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white/50 dark:bg-slate-900/50 border border-slate-200/60 dark:border-white/10 p-2 text-[11px]">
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

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/60 dark:border-white/10">
                    {onExportSingleReport && (
                      <button
                        type="button"
                        data-testid={`export-single-report-mobile-btn-${rec.id}`}
                        aria-label={`تصدير البلاغ ${rec.workOrder} إلى Excel`}
                        onClick={() => onExportSingleReport(rec)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-2 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Excel</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`تعديل البلاغ ${rec.workOrder}`}
                      onClick={() => onEdit(rec)}
                      className="glass-subtle min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`حذف البلاغ ${rec.workOrder}`}
                      onClick={() => onDelete(rec)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/12 px-2 py-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>حذف</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop & Tablet Dense Table View */}
          <div className="hidden md:block space-y-2">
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
                      ? 'accent-btn text-white border-transparent'
                      : 'glass-subtle text-slate-700 dark:text-slate-200'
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
                      className="glass-subtle min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <span>تخصيص الأعمدة</span>
                      {collapsedCount > 0 && !collapseNonEssentialCols && (
                        <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-800 dark:text-sky-200">
                          -{collapsedCount}
                        </span>
                      )}
                    </button>

                    {columnPickerOpen && (
                      <div
                        data-testid="column-collapse-picker-menu"
                        className="glass-surface absolute right-0 mt-1.5 z-30 w-64 max-h-72 overflow-y-auto rounded-xl shadow-xl p-2.5 space-y-1.5 text-right"
                      >
                        <div className="flex items-center justify-between px-1 pb-1.5 border-b border-slate-200/70 dark:border-white/10 text-[11px] font-bold">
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
                              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={isVisible}
                                onChange={() => toggleManualColumnCollapse(col.key)}
                                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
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
              className="glass-subtle w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth touch-pan-x [-webkit-overflow-scrolling:touch] rounded-xl"
            >
              <table className="w-full min-w-max text-[11.5px] text-center border-collapse">
                <thead>
                  <tr className="text-white" style={{ backgroundColor: 'var(--app-accent, #1E3A5F)' }}>
                    <th className="px-2.5 py-2.5 w-10 text-center">
                      <input
                        type="checkbox"
                        data-testid="reports-desktop-select-all-checkbox"
                        aria-label="تحديد كل البلاغات المعروضة"
                        checked={allVisibleSelected}
                        onChange={toggleSelectVisible}
                        className="w-4 h-4 rounded border-white/60 cursor-pointer"
                      />
                    </th>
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
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                  {visibleReports.map((rec, idx) => {
                    const isSelected = selectedIds.has(rec.id);
                    const rowClassName = `${lowSpecMode ? '' : 'transition-colors'} ${
                      highlightedReportId === rec.id
                        ? 'bg-amber-500/20 ring-2 ring-inset ring-amber-500'
                        : isSelected
                        ? 'bg-sky-500/15'
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`;
                    const RowTag = lowSpecMode ? 'tr' : motion.tr;
                    const rowMotionProps = lowSpecMode
                      ? {}
                      : {
                          initial: { opacity: 0, y: 4 },
                          animate: { opacity: 1, y: 0 },
                          transition: { duration: 0.16, delay: Math.min(idx * 0.015, 0.2) },
                        };
                    return (
                      <RowTag
                        key={rec.id}
                        id={`report-row-${rec.id}`}
                        {...rowMotionProps}
                        data-highlighted={highlightedReportId === rec.id ? 'true' : undefined}
                        className={rowClassName}
                      >
                        <td className="px-2.5 py-2.5 text-center">
                          <input
                            type="checkbox"
                            data-testid={`report-checkbox-${rec.id}`}
                            aria-label={`تحديد البلاغ ${rec.workOrder}`}
                            checked={isSelected}
                            onChange={() => toggleSelectOne(rec.id)}
                            className="w-4 h-4 rounded border-slate-400 text-sky-600 focus:ring-sky-500 cursor-pointer"
                          />
                        </td>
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
                                  <span className="inline-flex items-center gap-1">
                                    <span>{rec.workOrder}</span>
                                    {rec.workOrder && (
                                      <button
                                        type="button"
                                        aria-label={`نسخ رقم أمر العمل ${rec.workOrder}`}
                                        onClick={() => void handleCopyWorkOrder(rec.workOrder, rec.id)}
                                        className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-slate-400 hover:text-sky-500"
                                      >
                                        {copiedId === rec.id ? (
                                          <Check className="w-3 h-3 text-emerald-500" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                    )}
                                  </span>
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
                                  <span className="text-sky-700 dark:text-sky-400">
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
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/12 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                              >
                                <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                                تصدير Excel
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`تعديل البلاغ ${rec.workOrder}`}
                              onClick={() => onEdit(rec)}
                              className="glass-subtle inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              تعديل
                            </button>
                            <button
                              type="button"
                              aria-label={`حذف البلاغ ${rec.workOrder}`}
                              onClick={() => onDelete(rec)}
                              className="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-rose-500/12 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              حذف
                            </button>
                          </div>
                        </td>
                      </RowTag>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {totalCount > 5 && (
        <div
          data-testid="reports-pagination-bar"
          className="mt-4 pt-3 border-t border-slate-200/70 dark:border-white/10 flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-xs text-slate-600 dark:text-slate-400">
            يتم عرض{' '}
            <strong className="font-mono-num text-slate-900 dark:text-slate-100">
              {visibleReports.length}
            </strong>{' '}
            من أصل{' '}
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
                className="glass-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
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
                className="accent-btn inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold text-white shadow-xs"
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
