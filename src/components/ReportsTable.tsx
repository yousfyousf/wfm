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
  Columns3,
  MoveHorizontal,
  ArrowUpDown,
  Copy,
  Check,
  CheckSquare,
  Square,
  Download,
  AlertTriangle,
  SlidersHorizontal,
  Users,
  RotateCcw,
  Clock,
  LayoutGrid,
  Droplets,
} from 'lucide-react';
import {
  DEFAULT_REPORT_TYPES,
  filterColumnsForCompactView,
  paginateReportsMostRecent,
  recomputeReportDelayMinutes,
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
import type { PdfCardsFilterContext } from '../utils/pdfCardsSummary';
import { PrintPdfReport } from './PrintPdfReport';
import type { DailySummaryFocusMode } from '../utils/browserNotification';
import { useLanguage } from '../utils/i18n';
import {
  FLOWMETER_READING_CUSTOM_KEY,
  applyFlowmeterCarryForward,
  isFlowmeterTemplate,
} from '../utils/flowmeterLogic';
import {
  applyMultiCellEditToReports,
  collectBulkEditableColumns,
  collectExistingValuesForColumn,
  readReportColumnValue,
  type BulkEditSnapshot,
  type MultiCellAssignment,
} from '../utils/bulkEditLogic';
import {
  applyCellClick,
  cellKey,
  cellsToSelection,
  columnCells,
  parseClipboardGrid,
  rowCells,
  selectionCoords,
  selectionToTsv,
  type CellCoord,
} from '../utils/cellSelection';
import { CellSelectionBar } from './CellSelectionBar';
import { SuggestionInput } from './SuggestionInput';
import { resolveTemplateLabels, type TemplateKind } from '../utils/templateLabels';
import {
  DEFAULT_EXCEL_STYLE_CONFIG,
  excelStyleCssVars,
  formatNumberForStyle,
  normalizeExcelStyleConfig,
  resolveEffectiveExcelHeaderColor,
  resolveSheetRightToLeft,
  type ExcelTableStyleConfig,
} from '../utils/excelStyleConfig';
import { BulkEditModal } from './BulkEditModal';
import {
  applyDynamicColumnFilters,
  collectFilterableColumns,
  collectUniqueColumnValuesWithCounts,
  type DynamicColumnFilterCondition,
} from '../utils/tableFilterLogic';
import {
  filterReportsForExcel,
  type ReportExcelFilters,
  type ReportExportFilterMode,
} from '../utils/reportExportFilters';

interface ExportFilterPickerProps {
  label: string;
  values: string[];
  selectedValues: string[];
  onSelectedValuesChange: (values: string[]) => void;
  mode: ReportExportFilterMode;
  onModeChange: (mode: ReportExportFilterMode) => void;
  search: string;
  onSearchChange: (search: string) => void;
  isEn: boolean;
}

const ExportFilterPicker: React.FC<ExportFilterPickerProps> = ({
  label,
  values,
  selectedValues,
  onSelectedValuesChange,
  mode,
  onModeChange,
  search,
  onSearchChange,
  isEn,
}) => {
  const blankLabel = isEn ? '(blank)' : '(فارغ)';
  const visibleValues = values.filter((value) =>
    (value || blankLabel).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );

  const toggleValue = (value: string) => {
    onSelectedValuesChange(
      selectedValues.includes(value)
        ? selectedValues.filter((item) => item !== value)
        : [...selectedValues, value]
    );
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{label}</h3>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {selectedValues.length}/{values.length} {isEn ? 'selected' : 'محدد'}
        </span>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <label className="flex-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          {isEn ? 'Action for selected values' : 'الإجراء للقيم المحددة'}
          <select
            aria-label={`${label} ${isEn ? 'filter action' : 'إجراء المرشح'}`}
            value={mode}
            onChange={(event) => onModeChange(event.target.value as ReportExportFilterMode)}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2 text-xs text-slate-800 dark:text-slate-100"
          >
            <option value="include">{isEn ? 'Include selected' : 'تضمين المحدد'}</option>
            <option value="exclude">{isEn ? 'Exclude selected' : 'استبعاد المحدد'}</option>
          </select>
        </label>
        <label className="flex-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          {isEn ? 'Search values' : 'بحث في القيم'}
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={isEn ? 'Search…' : 'ابحث…'}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2 text-xs text-slate-800 dark:text-slate-100"
          />
        </label>
      </div>
      <div className="max-h-44 overflow-y-auto rounded-lg bg-slate-50/80 dark:bg-slate-950/50 p-2 space-y-1">
        {visibleValues.length > 0 ? (
          visibleValues.map((value) => (
            <label
              key={value || '__blank__'}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={selectedValues.includes(value)}
                onChange={() => toggleValue(value)}
                className="accent-emerald-600"
              />
              <span className="break-words">{value || blankLabel}</span>
            </label>
          ))
        ) : (
          <p className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">
            {isEn ? 'No matching values.' : 'لا توجد قيم مطابقة.'}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onSelectedValuesChange(Array.from(new Set([...selectedValues, ...visibleValues])))}
          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
        >
          {isEn ? 'Select shown' : 'تحديد المعروض'}
        </button>
        <button
          type="button"
          onClick={() => onSelectedValuesChange([])}
          className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline"
        >
          {isEn ? 'Clear' : 'مسح'}
        </button>
      </div>
    </section>
  );
};

const DEFAULT_COLUMN_EN_TITLES: Record<string, string> = {
  'م': '#',
  'المقاول': 'Contractor',
  'نوع البلاغ': 'Report Type',
  'الموقع': 'Location',
  'أمر العمل \\ العملية': 'Work Order',
  'تاريخ العملية': 'Operation Date',
  'وقت بدء العملية': 'Start Time',
  'وقت الاستلام بالواتساب': 'WhatsApp Time',
  'تاريخ الإسناد': 'Assignment Date',
  'وقت إسناد العملية': 'Assignment Time',
  'مشكلة البلاغ': 'Report Issue',
  'التسجيل&للاسناد': 'Assign Velocity',
  'مشكلة الإسناد': 'Assignment Issue',
  'صورة قبل': 'Before Photo',
  'صورة بعد': 'After Photo',
};

export type ReportsSortOption =
  | 'newest'
  | 'oldest'
  | 'delay_desc'
  | 'delay_asc'
  | 'contractor'
  | 'op_date_desc'
  | 'op_date_asc';

interface ReportsTableProps {
  reports: ReportRecord[];
  allReportsForExport?: ReportRecord[];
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
  onExportExcel: (filters?: ReportExcelFilters) => void;
  onExportSummaryMonth: () => void;
  onImportExcel: (file: File) => void;
  onOpenWhatsAppImport?: () => void;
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
  selectedContractors?: string[];
  reportTypeFilter?: string;
  delayStatusFilter?: DelayStatusFilter;
  dateFrom?: string;
  dateTo?: string;
  minDelayMinutes?: number | null;
  maxDelayMinutes?: number | null;
  onContractorFilterChange?: (contractor: string) => void;
  onSelectedContractorsChange?: (contractors: string[]) => void;
  onReportTypeFilterChange?: (reportType: string) => void;
  onDelayStatusFilterChange?: (status: DelayStatusFilter) => void;
  onDateFromChange?: (date: string) => void;
  onDateToChange?: (date: string) => void;
  onDelayRangeChange?: (min: number, max: number | null) => void;
  onExportSingleReport?: (record: ReportRecord) => void;
  onExportFilteredCardsPdf?: (
    filteredSortedReports: ReportRecord[],
    filterContext: PdfCardsFilterContext
  ) => void;
  onClearAllFilters?: () => void;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
  onBulkUpdateReports?: (updatedRecords: ReportRecord[], snapshot: BulkEditSnapshot) => void;
  onUndoBulkEdit?: () => void;
  canUndoBulkEdit?: boolean;
  templateSampleRows?: Array<Record<string, unknown>>;
  programName?: string;
  isFlowmeterMode?: boolean;
  /** نوع القالب لتسمياته الخاصة؛ يُستنتج من وضع الفلوميتر إن لم يُمرَّر */
  templateKind?: TemplateKind;
  lowSpecMode?: boolean;
  /** تنسيق Excel الحالي: يُطبق فوراً على اللوحة كما يُطبق على التصدير */
  excelStyle?: ExcelTableStyleConfig;
  activeAccentColor?: string;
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
  allReportsForExport,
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
  onOpenWhatsAppImport,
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
  selectedContractors: propSelectedContractors,
  reportTypeFilter = 'ALL',
  delayStatusFilter = 'all',
  dateFrom = '',
  dateTo = '',
  minDelayMinutes: propMinDelay,
  maxDelayMinutes: propMaxDelay,
  onContractorFilterChange,
  onSelectedContractorsChange,
  onReportTypeFilterChange,
  onDelayStatusFilterChange,
  onDateFromChange,
  onDateToChange,
  onDelayRangeChange,
  onExportSingleReport,
  onExportFilteredCardsPdf,
  onClearAllFilters,
  onNotify,
  onBulkUpdateReports,
  onUndoBulkEdit,
  canUndoBulkEdit = false,
  templateSampleRows,
  programName,
  isFlowmeterMode = false,
  templateKind,
  lowSpecMode = false,
  excelStyle: excelStyleProp,
  activeAccentColor,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const excelStyle = normalizeExcelStyleConfig(
    excelStyleProp ?? DEFAULT_EXCEL_STYLE_CONFIG
  );
  const excelHeaderColor = resolveEffectiveExcelHeaderColor(
    excelStyle,
    activeAccentColor
  );
  const excelTableDir = resolveSheetRightToLeft(excelStyle, language)
    ? 'rtl'
    : 'ltr';
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(5);
  const [collapseNonEssentialCols, setCollapseNonEssentialCols] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [manuallyCollapsedColKeys, setManuallyCollapsedColKeys] = useState<string[]>([]);
  const [columnPickerOpen, setColumnPickerOpen] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<ReportsSortOption>('newest');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // تحديد خلايا متعددة داخل الجدول (صف مرئي × عمود معروض)
  const [cellSelection, setCellSelection] = useState<Set<string>>(new Set());
  const [cellAnchor, setCellAnchor] = useState<CellCoord | null>(null);
  const cellDraggingRef = useRef(false);
  const reportsTableRef = useRef<HTMLTableElement | null>(null);
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState<boolean>(false);
  const [pendingDeleteRecord, setPendingDeleteRecord] = useState<ReportRecord | null>(null);
  const [bulkEditModalOpen, setBulkEditModalOpen] = useState<boolean>(false);
  const [bulkEditTargetsOverride, setBulkEditTargetsOverride] = useState<ReportRecord[] | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [internalCardsPdfOpen, setInternalCardsPdfOpen] = useState<boolean>(false);
  const [internalAutoPrintTrigger, setInternalAutoPrintTrigger] = useState<number>(0);
  const [dynamicFilterConditions, setDynamicFilterConditions] = useState<DynamicColumnFilterCondition[]>([]);
  const [selectedFilterColKey, setSelectedFilterColKey] = useState<string>('');
  const [draftFilterValue, setDraftFilterValue] = useState<string>('');
  const [draftFilterOperator, setDraftFilterOperator] = useState<'contains' | 'equals'>('contains');
  const [exportFilterModalOpen, setExportFilterModalOpen] = useState(false);
  const [exportReportTypeValues, setExportReportTypeValues] = useState<string[]>([]);
  const [exportReportIssueValues, setExportReportIssueValues] = useState<string[]>([]);
  const [exportReportTypeMode, setExportReportTypeMode] = useState<ReportExportFilterMode>('include');
  const [exportReportIssueMode, setExportReportIssueMode] = useState<ReportExportFilterMode>('include');
  const [exportReportTypeSearch, setExportReportTypeSearch] = useState('');
  const [exportReportIssueSearch, setExportReportIssueSearch] = useState('');

  const exportFilterRecords = allReportsForExport ?? reports;
  const exportReportTypeOptions = useMemo(
    () => Array.from(new Set(exportFilterRecords.map((record) => record.reportType?.trim() || '')))
      .sort((a, b) => a.localeCompare(b, isEn ? 'en' : 'ar')),
    [exportFilterRecords, isEn]
  );
  const exportReportIssueOptions = useMemo(
    () => Array.from(new Set(exportFilterRecords.map((record) => record.reportIssue?.trim() || '')))
      .sort((a, b) => a.localeCompare(b, isEn ? 'en' : 'ar')),
    [exportFilterRecords, isEn]
  );
  const activeExportFilters: ReportExcelFilters = {
    reportType: { mode: exportReportTypeMode, values: exportReportTypeValues },
    reportIssue: { mode: exportReportIssueMode, values: exportReportIssueValues },
  };
  const exportFilterPreviewCount = useMemo(
    () => filterReportsForExcel(exportFilterRecords, activeExportFilters).length,
    [exportFilterRecords, exportReportTypeMode, exportReportTypeValues, exportReportIssueMode, exportReportIssueValues]
  );

  // Contractor Multi-Select state
  const [contractorDropdownOpen, setContractorDropdownOpen] = useState(false);
  const [contractorSearch, setContractorSearch] = useState('');
  const [internalSelectedContractors, setInternalSelectedContractors] = useState<string[]>(() => {
    if (contractorFilter && contractorFilter !== 'ALL') return [contractorFilter];
    return [];
  });
  const contractorDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        contractorDropdownRef.current &&
        !contractorDropdownRef.current.contains(e.target as Node)
      ) {
        setContractorDropdownOpen(false);
      }
    };
    if (contractorDropdownOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      return () => document.removeEventListener('mousedown', handleOutsideClick);
    }
  }, [contractorDropdownOpen]);

  const activeSelectedContractors = useMemo(() => {
    if (propSelectedContractors !== undefined) {
      return propSelectedContractors.filter((c) => c && c !== 'ALL');
    }
    return internalSelectedContractors;
  }, [propSelectedContractors, internalSelectedContractors]);

  useEffect(() => {
    if (propSelectedContractors === undefined) {
      if (contractorFilter && contractorFilter !== 'ALL') {
        setInternalSelectedContractors([contractorFilter]);
      } else if (contractorFilter === 'ALL') {
        setInternalSelectedContractors([]);
      }
    }
  }, [contractorFilter, propSelectedContractors]);

  // Advanced Delay Slider state & calculations
  const maxObservedDelay = useMemo(() => {
    let m = 60;
    for (const r of reports) {
      const d = Number(r.assignmentDelayMinutes) || 0;
      if (d > m) m = d;
    }
    return Math.max(120, Math.ceil(m / 30) * 30);
  }, [reports]);

  const [delaySliderOpen, setDelaySliderOpen] = useState(false);
  const [internalMinDelay, setInternalMinDelay] = useState<number>(0);
  const [internalMaxDelay, setInternalMaxDelay] = useState<number | null>(null);

  const activeMinDelay =
    propMinDelay !== undefined && propMinDelay !== null ? propMinDelay : internalMinDelay;
  const activeMaxDelay =
    propMaxDelay !== undefined && propMaxDelay !== null
      ? propMaxDelay
      : (internalMaxDelay ?? maxObservedDelay);
  const isDelayRangeActive =
    activeMinDelay > 0 || (activeMaxDelay < maxObservedDelay && activeMaxDelay > 0);

  const contractorCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of reports) {
      const c = r.contractor?.trim();
      if (c) counts[c] = (counts[c] || 0) + 1;
    }
    return counts;
  }, [reports]);

  const handleToggleContractor = (cName: string) => {
    const exists = activeSelectedContractors.some(
      (c) => c.toLowerCase() === cName.toLowerCase()
    );
    const updated = exists
      ? activeSelectedContractors.filter((c) => c.toLowerCase() !== cName.toLowerCase())
      : [...activeSelectedContractors, cName];

    if (propSelectedContractors === undefined) {
      setInternalSelectedContractors(updated);
    }
    onSelectedContractorsChange?.(updated);
    if (updated.length === 1) {
      onContractorFilterChange?.(updated[0]);
    } else {
      onContractorFilterChange?.(updated.length === 0 ? 'ALL' : updated[0]);
    }
  };

  const handleSelectAllContractors = () => {
    if (propSelectedContractors === undefined) {
      setInternalSelectedContractors([]);
    }
    onSelectedContractorsChange?.([]);
    onContractorFilterChange?.('ALL');
  };

  const handleClearSelectedContractors = () => {
    if (propSelectedContractors === undefined) {
      setInternalSelectedContractors([]);
    }
    onSelectedContractorsChange?.([]);
    onContractorFilterChange?.('ALL');
  };

  const handleMinDelaySliderChange = (newMin: number) => {
    const clampedMin = Math.max(0, Math.min(newMin, activeMaxDelay));
    if (propMinDelay === undefined) {
      setInternalMinDelay(clampedMin);
    }
    onDelayRangeChange?.(clampedMin, activeMaxDelay);
  };

  const handleMaxDelaySliderChange = (newMax: number) => {
    const clampedMax = Math.max(activeMinDelay, Math.min(newMax, maxObservedDelay));
    if (propMaxDelay === undefined) {
      setInternalMaxDelay(clampedMax);
    }
    onDelayRangeChange?.(activeMinDelay, clampedMax);
  };

  const handleResetDelayRange = () => {
    if (propMinDelay === undefined) setInternalMinDelay(0);
    if (propMaxDelay === undefined) setInternalMaxDelay(null);
    onDelayRangeChange?.(0, null);
  };

  const handleApplyDelayPreset = (min: number, max: number | null) => {
    const finalMax = max ?? maxObservedDelay;
    if (propMinDelay === undefined) setInternalMinDelay(min);
    if (propMaxDelay === undefined) setInternalMaxDelay(finalMax);
    onDelayRangeChange?.(min, finalMax);
  };

  const colLabel = (key: string, enFallback: string) => {
    const custom = columnTitles?.[key];
    if (custom && custom !== key) return custom;
    return isEn ? enFallback : key;
  };
  const displayColumnTitle = (col: { key: string; title: string; isCustom: boolean }) => {
    if (!col.isCustom && isEn && col.title === col.key) {
      return DEFAULT_COLUMN_EN_TITLES[col.key] || col.title;
    }
    return col.title;
  };

  const contractorLabel = colLabel('المقاول', 'Contractor');
  const reportTypeLabel = colLabel('نوع البلاغ', 'Report Type');
  const locationLabel = colLabel('الموقع', 'Location');
  const workOrderLabel = colLabel('أمر العمل \\ العملية', 'Work Order');
  const opDateLabel = colLabel('تاريخ العملية', 'Operation Date');
  const assignDateLabel = colLabel('تاريخ الإسناد', 'Assign Date');
  const assignTimeLabel = colLabel('وقت إسناد العملية', 'Assign Time');
  const reportIssueLabel = colLabel('مشكلة البلاغ', 'Report Issue');
  const assignIssueLabel = colLabel('مشكلة الإسناد', 'Assignment Issue');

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

  const resolvedColumns = useMemo(
    () => resolveAllColumns(columnOrder, columnTitles, customColumns, hiddenColumns),
    [columnOrder, columnTitles, customColumns, hiddenColumns]
  );

  const isFlowmeterActive = useMemo(
    () =>
      Boolean(isFlowmeterMode) ||
      isFlowmeterTemplate({
        programName,
        columnTitles,
        customColumns,
      }),
    [isFlowmeterMode, programName, columnTitles, customColumns]
  );

  const tplLabels = resolveTemplateLabels(
    isFlowmeterActive ? 'flowmeter' : templateKind || 'reports',
    isEn
  );
  // فلاتر/مفاهيم البلاغات فقط (مقاول/نوع بلاغ/تأخير إسناد) لا تظهر في قالب
  // القراءة أو القوالب الكودية، إلا إن أعاد القالب تسمية العمود بمسماه الخاص
  const isReportsKind = tplLabels.kind === 'reports';
  const contractorColumnRenamed = Boolean(
    columnTitles?.['المقاول'] && columnTitles['المقاول'] !== 'المقاول'
  );
  const reportTypeColumnRenamed = Boolean(
    columnTitles?.['نوع البلاغ'] && columnTitles['نوع البلاغ'] !== 'نوع البلاغ'
  );
  const showContractorFilter = isReportsKind || contractorColumnRenamed;
  const showReportTypeFilter = isReportsKind || reportTypeColumnRenamed;

  const filterableColumns = useMemo(
    () =>
      collectFilterableColumns({
        columnTitles,
        customColumns,
        hiddenColumns,
        isFlowmeterMode: isFlowmeterActive,
        language,
      }),
    [columnTitles, customColumns, hiddenColumns, isFlowmeterActive, language]
  );

  useEffect(() => {
    if (filterableColumns.length === 0) return;
    if (!filterableColumns.some((c) => c.key === selectedFilterColKey)) {
      setSelectedFilterColKey(filterableColumns[0].key);
    }
  }, [filterableColumns, selectedFilterColKey]);

  const activeFilterColumn = useMemo(
    () =>
      filterableColumns.find((c) => c.key === selectedFilterColKey) ||
      filterableColumns[0] ||
      null,
    [filterableColumns, selectedFilterColKey]
  );

  const baseFlowmeterCarryResult = useMemo(
    () =>
      isFlowmeterActive
        ? applyFlowmeterCarryForward(reports, customColumns)
        : null,
    [isFlowmeterActive, reports, customColumns]
  );

  const existingFilterColValues = useMemo(
    () =>
      activeFilterColumn
        ? collectUniqueColumnValuesWithCounts({
            records: reports,
            columnKey: activeFilterColumn.key,
            columnLabel: activeFilterColumn.label,
            flowmeterCarryResult: baseFlowmeterCarryResult,
          })
        : [],
    [activeFilterColumn, reports, baseFlowmeterCarryResult]
  );

  const dynamicallyFilteredReports = useMemo(
    () =>
      applyDynamicColumnFilters(
        reports,
        dynamicFilterConditions,
        activeFilterColumn && draftFilterValue.trim()
          ? {
              columnKey: activeFilterColumn.key,
              columnLabel: activeFilterColumn.label,
              operator: draftFilterOperator,
              value: draftFilterValue,
            }
          : null,
        baseFlowmeterCarryResult
      ),
    [
      reports,
      dynamicFilterConditions,
      activeFilterColumn,
      draftFilterValue,
      draftFilterOperator,
      baseFlowmeterCarryResult,
    ]
  );

  const sortedReports = useMemo(() => {
    if (sortBy === 'newest') return dynamicallyFilteredReports;
    const copy = [...dynamicallyFilteredReports];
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
    if (sortBy === 'op_date_desc') {
      return copy.sort((a, b) => parseRecordTimestamp(b) - parseRecordTimestamp(a));
    }
    if (sortBy === 'op_date_asc') {
      return copy.sort((a, b) => parseRecordTimestamp(a) - parseRecordTimestamp(b));
    }
    return copy;
  }, [dynamicallyFilteredReports, sortBy]);

  const hasActiveDynamicColFilters =
    dynamicFilterConditions.length > 0 || Boolean(draftFilterValue.trim());

  const hasActiveAttributeFilters =
    activeSelectedContractors.length > 0 ||
    contractorFilter !== 'ALL' ||
    reportTypeFilter !== 'ALL' ||
    delayStatusFilter !== 'all' ||
    isDelayRangeActive ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    hasActiveDynamicColFilters ||
    sortBy !== 'newest';

  const handleAddDynamicFilterCondition = () => {
    if (!activeFilterColumn || !draftFilterValue.trim()) return;
    const cleanVal = draftFilterValue.trim();
    setDynamicFilterConditions((prev) => [
      ...prev,
      {
        id: `df_${Date.now().toString(36)}_${prev.length}`,
        columnKey: activeFilterColumn.key,
        columnLabel: activeFilterColumn.label,
        operator: draftFilterOperator,
        value: cleanVal,
      },
    ]);
    setDraftFilterValue('');
  };

  const handleClearDynamicColFilters = () => {
    setDynamicFilterConditions([]);
    setDraftFilterValue('');
  };

  const flowmeterCarryResult = useMemo(
    () =>
      isFlowmeterActive
        ? applyFlowmeterCarryForward(sortedReports, customColumns)
        : null,
    [isFlowmeterActive, sortedReports, customColumns]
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

  const editableCellColumns = useMemo(
    () =>
      collectBulkEditableColumns({
        columnTitles,
        customColumns,
        hiddenColumns,
        isFlowmeterMode: isFlowmeterActive,
        language,
      }),
    [columnTitles, customColumns, hiddenColumns, isFlowmeterActive, language]
  );
  const editableCellColumnKeys = useMemo(
    () => new Set(editableCellColumns.map((c) => c.key)),
    [editableCellColumns]
  );

  // إلغاء تحديد الخلايا عند تغيّر الصفوف/الأعمدة المعروضة حتى لا يشير لغير مقصوده
  const cellScopeSignature = useMemo(
    () =>
      `${visibleReports.map((r) => r.id).join(',')}|${displayedColumns.map((c) => c.key).join(',')}`,
    [visibleReports, displayedColumns]
  );
  const lastCellScopeRef = useRef(cellScopeSignature);
  useEffect(() => {
    if (lastCellScopeRef.current !== cellScopeSignature) {
      lastCellScopeRef.current = cellScopeSignature;
      setCellSelection(new Set());
      setCellAnchor(null);
    }
  }, [cellScopeSignature]);

  // تظليل الخلايا المحددة في DOM الجدول دون تغيير بنية خلايا العرض
  useEffect(() => {
    const table = reportsTableRef.current;
    if (!table) return;
    table.querySelectorAll('td[data-cell-selected="true"]').forEach((td) => {
      td.removeAttribute('data-cell-selected');
      (td as HTMLElement).style.backgroundColor = '';
      (td as HTMLElement).style.boxShadow = '';
    });
    for (const coord of selectionCoords(cellSelection)) {
      const tr = table.rows[coord.row + 1];
      const td = tr?.cells[coord.col + 1];
      if (td) {
        td.setAttribute('data-cell-selected', 'true');
        td.style.backgroundColor = 'rgba(14,165,233,0.22)';
        td.style.boxShadow = 'inset 0 0 0 2px rgb(14,165,233)';
      }
    }
  }, [cellSelection, cellScopeSignature]);

  useEffect(() => {
    const stopDrag = () => {
      cellDraggingRef.current = false;
    };
    window.addEventListener('mouseup', stopDrag);
    return () => window.removeEventListener('mouseup', stopDrag);
  }, []);

  const cellCoordFromEvent = (e: React.MouseEvent): CellCoord | null => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, a, select, textarea, label')) return null;
    const td = target.closest('td');
    const tr = target.closest('tr');
    if (!td || !tr) return null;
    const row = (tr as HTMLTableRowElement).rowIndex - 1;
    const col = (td as HTMLTableCellElement).cellIndex - 1;
    if (row < 0 || row >= visibleReports.length) return null;
    if (col < 0 || col >= displayedColumns.length) return null;
    return { row, col };
  };

  const handleTableCellMouseDown = (e: React.MouseEvent) => {
    const coord = cellCoordFromEvent(e);
    if (!coord) return;
    // نقرة على خلية الرقم (م) تحدد الصف كاملاً
    if (displayedColumns[coord.col]?.key === 'م' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      setCellSelection(cellsToSelection(rowCells(coord.row, displayedColumns.length)));
      setCellAnchor({ row: coord.row, col: 0 });
      return;
    }
    const mode = e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'single';
    const next = applyCellClick(cellSelection, cellAnchor, coord, mode);
    setCellSelection(next.selection);
    setCellAnchor(next.anchor);
    cellDraggingRef.current = mode !== 'toggle';
  };

  const handleTableCellMouseOver = (e: React.MouseEvent) => {
    if (!cellDraggingRef.current || !(e.buttons & 1) || !cellAnchor) return;
    const coord = cellCoordFromEvent(e);
    if (!coord) return;
    setCellSelection(
      applyCellClick(cellSelection, cellAnchor, coord, 'range').selection
    );
  };

  const handleTableHeaderClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, button')) return;
    const th = target.closest('th');
    if (!th) return;
    const col = (th as HTMLTableCellElement).cellIndex - 1;
    if (col < 0 || col >= displayedColumns.length) return;
    setCellSelection(cellsToSelection(columnCells(col, visibleReports.length)));
    setCellAnchor({ row: 0, col });
  };

  const reportCellValue = (row: number, col: number): string => {
    const rec = visibleReports[row];
    const column = displayedColumns[col];
    if (!rec || !column) return '';
    if (column.key === 'م') return String(row + 1);
    if (column.key === 'التسجيل&للاسناد') return String(recomputeReportDelayMinutes(rec));
    if (column.key === 'صورة قبل') return rec.beforeImageDataUrl ? 'صورة قبل' : '';
    if (column.key === 'صورة بعد') return rec.afterImageDataUrl ? 'صورة بعد' : '';
    return readReportColumnValue(rec, column.key, column.title);
  };

  const applyCellAssignments = (assignments: MultiCellAssignment[], verb: string) => {
    if (!onBulkUpdateReports) {
      onNotify?.('error', isEn ? 'Bulk update is not available here.' : 'التعديل الجماعي غير متاح في هذه الشاشة.');
      return;
    }
    const editable = assignments.filter((a) => editableCellColumnKeys.has(a.columnKey));
    if (editable.length === 0) {
      onNotify?.(
        'error',
        isEn
          ? 'Selected cells are not editable (photos/sequence/delay are read-only).'
          : 'الخلايا المحددة غير قابلة للتحرير (الصور/الرقم/مدة الإسناد للعرض فقط).'
      );
      return;
    }
    const columnMeta: Record<string, { label: string; type: (typeof editableCellColumns)[number]['type'] }> = {};
    for (const c of editableCellColumns) columnMeta[c.key] = { label: c.label, type: c.type };
    const result = applyMultiCellEditToReports({
      allReports: reports,
      assignments: editable,
      columnMeta,
      maxDelayThreshold: alertSettings.maxDelayMinutesThreshold,
    });
    if (result.error) {
      onNotify?.('error', result.error);
      return;
    }
    onBulkUpdateReports(result.updatedRecords, result.snapshot);
    onNotify?.(
      'success',
      isEn
        ? `${verb} ${editable.length} cells across ${result.updatedRecords.length} rows (undo available).`
        : `${verb} ${editable.length} خلية في ${result.updatedRecords.length} صف — ويمكن التراجع من زر «تراجع».`
    );
  };

  const selectedCellAssignments = (value: string): MultiCellAssignment[] =>
    selectionCoords(cellSelection)
      .filter((c) => visibleReports[c.row] && displayedColumns[c.col])
      .map((c) => ({
        recordId: visibleReports[c.row].id,
        columnKey: displayedColumns[c.col].key,
        value,
      }));

  const cellFillSuggestions = useMemo(() => {
    const coords = selectionCoords(cellSelection);
    const cols = new Set(coords.map((c) => c.col));
    if (coords.length === 0 || cols.size !== 1) return [];
    const column = displayedColumns[coords[0].col];
    if (!column || !editableCellColumnKeys.has(column.key)) return [];
    // نوع البلاغ: fixed suggestions only.
    if (column.key === 'نوع البلاغ') return [...DEFAULT_REPORT_TYPES];
    return collectExistingValuesForColumn({
      records: reports,
      columnKey: column.key,
      columnLabel: column.title,
      sampleRows: templateSampleRows,
      limit: 50,
    });
  }, [cellSelection, displayedColumns, editableCellColumnKeys, reports, templateSampleRows]);

  const handleCopyWorkOrder = async (workOrder: string, id: string) => {
    const ok = await copyTextToClipboard(workOrder);
    if (ok) {
      setCopiedId(id);
      onNotify?.('success', isEn ? `Copied Work Order: ${workOrder}` : `تم نسخ رقم أمر العمل: ${workOrder}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  const handleBulkCsvExport = () => {
    if (selectedRecords.length === 0) return;
    const blob = createSelectedReportsCsvBlob(selectedRecords, customColumns, isEn);
    const filename = `${tplLabels.csvFilenameBase}_${new Date().toISOString().slice(0, 10)}.csv`;
    triggerDownloadFromBlob(blob, filename);
    onNotify?.(
      'success',
      tplLabels.exportedSelectedCsv(selectedRecords.length)
    );
  };

  const handleConfirmSingleDelete = () => {
    if (!pendingDeleteRecord) return;
    const target = pendingDeleteRecord;
    setPendingDeleteRecord(null);
    setSelectedIds((prev) => {
      if (!prev.has(target.id)) return prev;
      const next = new Set(prev);
      next.delete(target.id);
      return next;
    });
    onDelete(target);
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
      dir={isRtl ? 'rtl' : 'ltr'}
      data-action="reports-table"
      data-low-spec={String(lowSpecMode)}
      aria-labelledby="table-heading"
      className={`glass-surface ops-board rounded-2xl p-3.5 sm:p-5 max-w-full min-w-0 overflow-hidden ${
        lowSpecMode ? '' : 'transition-colors'
      }`}
    >
      {/* Top Header & Actions Toolbar — Mobile-First Grid/Flex with zero clipping */}
      <div className="flex flex-col gap-3.5 pb-3.5 sm:pb-4 mb-3.5 sm:mb-4 border-b border-slate-200/70 dark:border-white/10 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
            <h2 id="table-heading" className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              {tplLabels.tableTitle}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {isEn ? 'Scope:' : 'النطاق:'}{' '}
              <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                {showAllMonths ? (isEn ? 'All Months' : 'جميع الأشهر') : selectedMonth}
              </strong>{' '}
              · {isEn ? 'Showing:' : 'المعروض:'}{' '}
              <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                {visibleReports.length}
              </strong>{' '}
              {isEn ? 'of' : 'من'}{' '}
              <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                {totalCount}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            {onQuickFilterChange && (
              <div
                role="group"
                aria-label={tplLabels.quickFiltersAria}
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
                  {isEn ? 'All' : 'الكل'}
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
                  <span>{isEn ? `Today (${todayReportsCount})` : `مسجلة اليوم (${todayReportsCount})`}</span>
                </button>
                {isReportsKind && (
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
                  <span>{isEn ? `Delayed (${delayedReportsCount})` : `المتأخرة (${delayedReportsCount})`}</span>
                </button>
                )}
              </div>
            )}

            {onOpenCustomColumns && (
              <button
                type="button"
                data-testid="reports-manage-columns-btn"
                onClick={onOpenCustomColumns}
                className="glass-subtle min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/10"
                title={isEn ? 'Add or delete board columns' : 'إضافة أو حذف الأعمدة'}
              >
                <Columns3 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Manage Columns' : 'إدارة الأعمدة'}</span>
              </button>
            )}

            {isFlowmeterActive && flowmeterCarryResult && (
              <div className="flex items-center gap-2">
                <div
                  data-testid="flowmeter-table-total-badge"
                  className="inline-flex items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 py-1.5 min-h-[36px] text-xs font-bold text-sky-900 dark:text-sky-100"
                >
                  <Droplets className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                  <span>{isEn ? 'Total:' : 'الإجمالي:'}</span>
                  <span className="font-mono-num text-sm">{flowmeterCarryResult.totalQuantity}</span>
                  {flowmeterCarryResult.negativeWarningsCount > 0 && (
                    <span className="rounded bg-rose-600 text-white px-1.5 py-0.5 text-[10px]">
                      {flowmeterCarryResult.negativeWarningsCount} {isEn ? 'alert' : 'تنبيه'}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="toggle-flowmeter-matrix-btn"
                  onClick={() => {
                    const el = document.getElementById('flowmeter-matrix-view-container');
                    if (el) el.classList.toggle('hidden');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/12 px-3 py-1.5 min-h-[36px] text-xs font-bold text-sky-800 dark:text-sky-200 hover:bg-sky-500/20 transition-colors cursor-pointer"
                >
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                  <span>{isEn ? 'Matrix View' : 'عرض مصفوفة المواقع والتواريخ'}</span>
                </button>
              </div>
            )}

            <button
              type="button"
              data-testid="export-filtered-cards-pdf-btn"
              disabled={sortedReports.length === 0}
              onClick={() => {
                const filterContext: PdfCardsFilterContext = {
                  scopeLabel: showAllMonths ? (isEn ? 'All Months' : 'جميع الأشهر') : selectedMonth,
                  searchQuery,
                  contractorFilter,
                  selectedContractors: activeSelectedContractors,
                  reportTypeFilter,
                  delayStatusFilter,
                  minDelayMinutes: isDelayRangeActive ? activeMinDelay : null,
                  maxDelayMinutes: isDelayRangeActive ? activeMaxDelay : null,
                  dateFrom,
                  dateTo,
                  quickFilterMode,
                  maxDelayThreshold: alertSettings.maxDelayMinutesThreshold || 15,
                };
                if (onExportFilteredCardsPdf) {
                  onExportFilteredCardsPdf(sortedReports, filterContext);
                } else {
                  setInternalCardsPdfOpen(true);
                  setInternalAutoPrintTrigger((prev) => prev + 1);
                }
              }}
              title={
                isEn
                  ? `Export all currently filtered ${tplLabels.noun} cards into a structured PDF summary`
                  : `تصدير جميع بطاقات ${tplLabels.nounPlural} المصفاة حالياً إلى ملخص PDF منظم`
              }
              className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold shadow-xs transition-all ${
                sortedReports.length === 0
                  ? 'opacity-50 cursor-not-allowed bg-slate-400 text-white'
                  : 'bg-[#1E3A5F] hover:bg-[#162D4A] text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{isEn ? 'Cards PDF Summary' : 'ملخص البطاقات PDF'}</span>
              <span
                data-testid="export-filtered-cards-pdf-count"
                className="font-mono-num rounded-md bg-white/20 px-1.5 py-0.5 text-[10px]"
              >
                {sortedReports.length}
              </span>
            </button>
          </div>
        </div>

        {/* Search + Month Select + Sort */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center min-w-0">
          <div className="sm:col-span-5 relative min-w-0">
            <Search
              className={`w-4 h-4 text-slate-400 dark:text-slate-500 absolute ${isEn ? 'left-3' : 'right-3'} top-1/2 -translate-y-1/2 pointer-events-none`}
              aria-hidden="true"
            />
            <input
              id="search-reports"
              data-action="search-input"
              type="search"
              aria-label={
                isEn
                  ? 'Search across all table columns and records'
                  : 'بحث شامل في جميع أعمدة وبيانات الجدول'
              }
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                isEn
                  ? 'Search across all table columns & records...'
                  : 'بحث شامل في جميع أعمدة وبيانات الجدول...'
              }
              className="glass-subtle w-full min-h-[42px] rounded-xl px-9 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
            />
            {searchQuery && (
              <div className={`absolute ${isEn ? 'right-1.5' : 'left-1.5'} top-1/2 -translate-y-1/2 flex items-center`}>
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label={isEn ? 'Clear search' : 'مسح نص البحث'}
                  className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors rounded"
                  title={isEn ? 'Clear search' : 'مسح البحث'}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div className="sm:col-span-4 flex items-center gap-2 min-w-0">
            <label
              htmlFor="month-filter"
              className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0"
            >
              {isEn ? 'Month:' : 'الشهر:'}
            </label>
            <select
              id="month-filter"
              value={showAllMonths ? 'ALL' : selectedMonth}
              onChange={(e) => onMonthChange(e.target.value)}
              className="glass-subtle font-mono-num w-full min-w-0 min-h-[42px] rounded-xl px-2.5 py-2 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
            >
              <option value="ALL">
                {isEn ? 'All Months' : 'جميع الأشهر'} ({totalAllMonthsCount ?? reports.length})
              </option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {m} {monthCounts[m] !== undefined ? `(${monthCounts[m]})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3 flex flex-wrap items-center gap-2 min-w-0">
            <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <select
                data-testid="reports-sort-select"
                aria-label={tplLabels.sortAria}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ReportsSortOption)}
                className="glass-subtle w-full min-w-0 min-h-[42px] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none"
              >
                <option value="newest">{isEn ? 'Newest First' : 'الأحدث أولاً'}</option>
                <option value="oldest">{isEn ? 'Oldest First' : 'الأقدم أولاً'}</option>
                {isReportsKind && (
                  <>
                    <option value="delay_desc">{isEn ? 'Highest Delay' : 'الأعلى تأخيراً أولاً'}</option>
                    <option value="delay_asc">{isEn ? 'Fastest Assigned' : 'الأسرع إسناداً أولاً'}</option>
                  </>
                )}
                <option value="op_date_desc">
                  {tplLabels.kind === 'flowmeter'
                    ? isEn ? 'Reading Date (Newest)' : 'تاريخ القراءة (الأحدث)'
                    : isEn ? 'Operation Date (Newest)' : 'تاريخ العمليات (الأحدث)'}
                </option>
                <option value="op_date_asc">
                  {tplLabels.kind === 'flowmeter'
                    ? isEn ? 'Reading Date (Oldest)' : 'تاريخ القراءة (الأقدم)'
                    : isEn ? 'Operation Date (Oldest)' : 'تاريخ العمليات (الأقدم)'}
                </option>
                {showContractorFilter && (
                  <option value="contractor">{isEn ? `By ${contractorLabel}` : `حسب ${contractorLabel}`}</option>
                )}
              </select>
            </div>
            {/* Quick Sort Buttons */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="sort-op-date-btn"
                onClick={() => setSortBy(sortBy === 'op_date_desc' ? 'op_date_asc' : 'op_date_desc')}
                className={`min-h-[42px] px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors inline-flex items-center gap-1 ${
                  sortBy === 'op_date_desc' || sortBy === 'op_date_asc'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800'
                }`}
                title={isEn ? 'Sort by Operation Date' : 'فرز حسب تاريخ العمليات'}
              >
                <span>{opDateLabel}</span>
                {sortBy === 'op_date_desc' ? <ChevronDown className="w-3.5 h-3.5" /> : sortBy === 'op_date_asc' ? <ChevronUp className="w-3.5 h-3.5" /> : <ArrowUpDown className="w-3 h-3 opacity-60" />}
              </button>
              <button
                type="button"
                data-testid="sort-delay-btn"
                onClick={() => setSortBy(sortBy === 'delay_desc' ? 'delay_asc' : 'delay_desc')}
                className={`min-h-[42px] px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors inline-flex items-center gap-1 ${
                  sortBy === 'delay_desc' || sortBy === 'delay_asc'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800'
                }`}
                title={isEn ? 'Sort by Delay Duration' : 'فرز حسب مدة التأخير'}
              >
                <span>{isEn ? 'Delay' : 'التأخير'}</span>
                {sortBy === 'delay_desc' ? <ChevronDown className="w-3.5 h-3.5" /> : sortBy === 'delay_asc' ? <ChevronUp className="w-3.5 h-3.5" /> : <ArrowUpDown className="w-3 h-3 opacity-60" />}
              </button>
            </div>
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
              aria-label={isEn ? 'Export grouping mode' : 'طريقة تقسيم ملف التصدير'}
              value={exportMode}
              onChange={(e) =>
                onExportModeChange(e.target.value as ExportGroupingMode)
              }
              className="glass-subtle w-full sm:w-auto min-w-0 min-h-[40px] rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
            >
              <option value="selected_month">{isEn ? `Selected Month (${selectedMonth})` : `الشهر المختار (${selectedMonth})`}</option>
              <option value="all_by_month">{isEn ? 'By Month (All Sheets)' : 'شهر بشهر (كل الأشهر)'}</option>
              <option value="by_week">{isEn ? 'By Week' : 'أسبوع بأسبوع'}</option>
              <option value="by_year">{isEn ? 'By Year' : 'سنة بسنة'}</option>
              <option value="all_single_sheet">{isEn ? 'All in Single Sheet' : 'الكل في شيت واحد'}</option>
            </select>

            <button
              type="button"
              data-testid="export-excel-btn"
              data-action="export-excel"
              onClick={() => onExportExcel()}
              className="w-full sm:w-auto min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white transition-colors text-center"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {isEn
                  ? exportMode === 'selected_month'
                    ? `Export ${selectedMonth} (.xlsx)`
                    : exportMode === 'all_by_month'
                    ? 'Export Monthly (.xlsx)'
                    : exportMode === 'by_week'
                    ? 'Export Weekly (.xlsx)'
                    : exportMode === 'by_year'
                    ? 'Export Yearly (.xlsx)'
                    : 'Export All (.xlsx)'
                  : exportMode === 'selected_month'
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
            <button
              type="button"
              data-testid="export-excel-with-filters-btn"
              onClick={() => setExportFilterModalOpen(true)}
              className="w-full sm:w-auto min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-700/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20 transition-colors"
            >
              <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {isEn ? 'Export with filters' : 'تصدير بمرشحات'}
              </span>
            </button>
          </div>

          <button
            type="button"
            data-testid="export-summary-month-btn"
            onClick={onExportSummaryMonth}
            title={isEn ? 'Export 9 summary columns for selected month' : 'تصدير الأعمدة المختارة فقط (9 أعمدة) للشهر المختار'}
            className="col-span-2 sm:col-span-1 sm:w-auto min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-600/40 bg-sky-500/12 px-3 py-1.5 text-xs font-semibold text-sky-900 dark:text-sky-200 hover:bg-sky-500/20 transition-colors"
          >
            <ListChecks className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {isEn ? `Export Summary (9 cols) · ${selectedMonth}` : `تصدير المختصر (9 أعمدة) · ${selectedMonth}`}
            </span>
          </button>

          <button
            type="button"
            data-action="import-excel"
            onClick={() => excelInputRef.current?.click()}
            className="glass-subtle min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:opacity-90 transition-opacity"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{isEn ? 'Import Excel' : 'استيراد Excel'}</span>
          </button>

          {onOpenWhatsAppImport && (
            <button
              type="button"
              data-testid="import-whatsapp-btn"
              onClick={onOpenWhatsAppImport}
              className="min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-600/50 bg-gradient-to-l from-emerald-500/20 to-teal-500/15 px-3 py-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-200 hover:opacity-90 transition-opacity"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{isEn ? 'Import WhatsApp' : 'استيراد واتساب'}</span>
            </button>
          )}

          <button
            type="button"
            data-action="export-pdf"
            onClick={onOpenPdfPreview}
            className="accent-btn min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white transition-colors"
          >
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{isEn ? 'Export PDF' : 'تصدير PDF'}</span>
          </button>

          <button
            type="button"
            data-testid="export-whatsapp-btn"
            onClick={onOpenWhatsAppShare}
            className="min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-600/40 bg-emerald-500/12 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
          >
            <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{isEn ? 'Send WhatsApp' : 'إرسال للواتساب'}</span>
          </button>

          <button
            type="button"
            data-testid="share-excel-btn"
            onClick={onShareMonthExcel}
            className="glass-subtle min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:opacity-90 transition-opacity"
          >
            <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{isEn ? 'Share Excel' : 'مشاركة الإكسيل'}</span>
          </button>

          {onOpenCustomColumns && (
            <button
              type="button"
              data-testid="open-custom-columns-btn"
              onClick={onOpenCustomColumns}
              className="glass-subtle min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-opacity"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{isEn ? 'Add Column' : 'إضافة عمود'}</span>
            </button>
          )}

          {onOpenDeleteContractor && showContractorFilter && (
            <button
              type="button"
              data-testid="open-delete-contractor-btn"
              onClick={onOpenDeleteContractor}
              className="min-w-0 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {isEn
                  ? `Delete by ${contractorLabel}`
                  : contractorLabel === 'المقاول' ? 'حذف حسب المقاول' : `حذف حسب ${contractorLabel}`}
              </span>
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
            <span>{isEn ? 'All Months' : 'كل الأشهر'}</span>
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

      {/* Attribute Filters Bar — Always visible for Any-Column Dynamic Filtering & Bulk Edit */}
      <div
        data-testid="reports-attribute-filters-bar"
        className="glass-subtle flex flex-wrap items-center gap-2.5 sm:gap-3 mb-4 px-3 py-2.5 rounded-xl"
      >
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-800 dark:text-sky-300 shrink-0">
          <Filter className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isEn ? 'Quick Filter:' : 'تصفية سريعة:'}</span>
        </div>

        {/* Dynamic Any-Column Filter Group */}
        {filterableColumns.length > 0 && (
          <div
            data-testid="dynamic-column-filter-group"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-sky-500/25 bg-sky-500/5 px-2 py-1"
          >
            <select
              data-testid="dynamic-filter-column-select"
              aria-label={isEn ? 'Choose any table column to filter' : 'اختر أي عمود في الجدول للتصفية'}
              value={activeFilterColumn?.key || ''}
              onChange={(e) => {
                setSelectedFilterColKey(e.target.value);
                setDraftFilterValue('');
              }}
              className="glass-subtle rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none"
            >
              {filterableColumns.map((col) => (
                <option key={col.key} value={col.key}>
                  {col.label}
                </option>
              ))}
            </select>

            <select
              data-testid="dynamic-filter-value-select"
              aria-label={isEn ? 'Pick an existing column value' : 'اختر قيمة موجودة في العمود'}
              value={
                draftFilterOperator === 'equals' &&
                existingFilterColValues.some((v) => v.value === draftFilterValue)
                  ? draftFilterValue
                  : ''
              }
              onChange={(e) => {
                const picked = e.target.value;
                setDraftFilterOperator(picked ? 'equals' : 'contains');
                setDraftFilterValue(picked);
              }}
              className="glass-subtle rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 max-w-[165px] focus:outline-none"
            >
              <option value="">
                {isEn ? 'All Column Values' : 'كل قيم العمود'}
              </option>
              {(activeFilterColumn?.key === 'نوع البلاغ'
                ? DEFAULT_REPORT_TYPES.map((value) => ({
                    value,
                    count:
                      existingFilterColValues.find((item) => item.value === value)
                        ?.count ?? 0,
                  }))
                : existingFilterColValues
              ).map((item) => (
                <option key={item.value} value={item.value}>
                  {item.value} ({item.count})
                </option>
              ))}
            </select>

            <SuggestionInput
              testId="dynamic-filter-value-input"
              ariaLabel={isEn ? 'Match value in selected column' : 'تصفية أو مطابقة قيمة العمود'}
              suggestions={
                activeFilterColumn?.key === 'نوع البلاغ'
                  ? DEFAULT_REPORT_TYPES
                  : existingFilterColValues.map((item) => item.value)
              }
              value={draftFilterValue}
              onValueChange={(v) => {
                setDraftFilterOperator('contains');
                setDraftFilterValue(v);
              }}
              onSelectSuggestion={(v) => {
                setDraftFilterOperator('equals');
                setDraftFilterValue(v);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && draftFilterValue.trim()) {
                  e.preventDefault();
                  handleAddDynamicFilterCondition();
                }
              }}
              placeholder={
                isEn
                  ? `Filter ${activeFilterColumn?.label || 'column'}...`
                  : `تصفية حسب ${activeFilterColumn?.label || 'العمود'}...`
              }
              wrapperClassName="relative w-36 sm:w-44"
              className="glass-subtle rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 w-36 sm:w-44 focus:outline-none"
            />

            <button
              type="button"
              data-testid="dynamic-filter-add-btn"
              disabled={!draftFilterValue.trim()}
              onClick={handleAddDynamicFilterCondition}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-45 cursor-pointer"
              title={isEn ? 'Pin condition & add another column filter' : 'تثبيت الشرط لإضافة تصفية على عمود آخر'}
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>{isEn ? 'Add Filter' : 'إضافة شرط'}</span>
            </button>

            {hasActiveDynamicColFilters && (
              <button
                type="button"
                data-testid="dynamic-filter-clear-btn"
                onClick={handleClearDynamicColFilters}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
                <span>{isEn ? 'Clear Columns' : 'مسح الأعمدة'}</span>
              </button>
            )}
          </div>
        )}

          {/* Multi-Select Contractors Component */}
          {showContractorFilter && (onContractorFilterChange || onSelectedContractorsChange) && (
            <div ref={contractorDropdownRef} className="relative flex flex-wrap items-center gap-1.5 min-w-0">
              <label
                htmlFor="filter-contractor-select"
                className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
              >
                {contractorLabel}:
              </label>

              {/* Accessible select preserved for automated tests and screen readers */}
              <select
                id="filter-contractor-select"
                data-testid="filter-contractor-select"
                value={activeSelectedContractors.length === 1 ? activeSelectedContractors[0] : contractorFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'ALL') {
                    handleSelectAllContractors();
                  } else {
                    handleToggleContractor(val);
                  }
                }}
                className="sr-only"
                aria-hidden="true"
                tabIndex={-1}
              >
                <option value="ALL">{isEn ? `All (${contractorLabel})` : `الكل (${contractorLabel})`}</option>
                {contractors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              {/* Multi-Select Trigger Button */}
              <button
                type="button"
                id="contractor-multiselect-btn"
                data-testid="contractor-multiselect-btn"
                aria-expanded={contractorDropdownOpen}
                aria-haspopup="listbox"
                onClick={() => setContractorDropdownOpen((prev) => !prev)}
                className={`glass-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 border transition-all ${
                  activeSelectedContractors.length > 0
                    ? 'border-sky-500/60 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                    : 'border-slate-200/60 dark:border-white/10 hover:bg-white/40 dark:hover:bg-white/10'
                }`}
                title={isEn ? 'Filter by multiple contractors' : 'تصفية باختيار متعدد للمقاولين'}
              >
                <Users className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-[120px] sm:max-w-[160px]">
                  {activeSelectedContractors.length === 0
                    ? isEn
                      ? `All (${contractors.length})`
                      : `الكل (${contractors.length})`
                    : activeSelectedContractors.length === 1
                    ? activeSelectedContractors[0]
                    : isEn
                    ? `${activeSelectedContractors.length} Contractors`
                    : `${activeSelectedContractors.length} مقاولين`}
                </span>
                {activeSelectedContractors.length > 1 && (
                  <span className="rounded-full bg-sky-600 text-white text-[10px] px-1.5 py-0.2 font-mono-num font-bold">
                    {activeSelectedContractors.length}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                    contractorDropdownOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {/* Selected Contractor Quick Chips */}
              {activeSelectedContractors.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {activeSelectedContractors.slice(0, 2).map((cName) => (
                    <span
                      key={cName}
                      data-testid={`selected-contractor-chip-${cName}`}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300 border border-sky-300 dark:border-sky-800"
                    >
                      <span className="truncate max-w-[80px]">{cName}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleContractor(cName);
                        }}
                        aria-label={isEn ? `Remove ${cName}` : `إزالة ${cName}`}
                        className="hover:text-red-600 dark:hover:text-red-400 p-0.5"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                  {activeSelectedContractors.length > 2 && (
                    <span className="text-[10px] font-bold text-sky-700 dark:text-sky-300">
                      +{activeSelectedContractors.length - 2}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleClearSelectedContractors}
                    className="text-[10px] text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 underline font-medium ms-0.5"
                  >
                    {isEn ? 'Clear' : 'مسح'}
                  </button>
                </div>
              )}

              {/* Multi-Select Floating Dropdown Menu */}
              {contractorDropdownOpen && (
                <div
                  data-testid="contractor-multiselect-dropdown"
                  role="listbox"
                  aria-multiselectable="true"
                  className="suggestion-listbox absolute z-[90] top-full mt-1.5 start-0 w-72 sm:w-80 space-y-2"
                >
                  <div className="flex items-center justify-between px-2 pb-2 border-b border-sky-300/20 text-sm font-bold text-sky-50">
                    <span>{isEn ? 'Contractors Multi-Select' : 'تحديد متعدد للمقاولين'}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="select-all-contractors-btn"
                        onClick={handleSelectAllContractors}
                        className="text-xs text-sky-300 hover:text-sky-100 font-semibold px-2 py-1 rounded"
                      >
                        {isEn ? 'All' : 'الكل'}
                      </button>
                      <span className="text-slate-300 dark:text-slate-700">|</span>
                      <button
                        type="button"
                        data-testid="clear-contractors-btn"
                        onClick={handleClearSelectedContractors}
                        className="text-xs text-slate-300 hover:text-rose-300 font-semibold px-2 py-1 rounded"
                      >
                        {isEn ? 'None' : 'إلغاء'}
                      </button>
                    </div>
                  </div>

                  {contractors.length > 4 && (
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        data-testid="contractor-search-input"
                        placeholder={isEn ? 'Filter contractors...' : 'بحث في قائمة المقاولين...'}
                        value={contractorSearch}
                        onChange={(e) => setContractorSearch(e.target.value)}
                        className="w-full rounded-xl border border-sky-300/25 bg-[#081426]/80 py-2.5 ps-8 pe-3 text-sm text-sky-50 placeholder:text-slate-400 focus:outline-none focus:border-sky-400/60"
                      />
                    </div>
                  )}

                  <div className="max-h-80 overflow-y-auto overscroll-contain space-y-1 pe-0.5">
                    {contractors
                      .filter((c) =>
                        contractorSearch.trim()
                          ? c.toLowerCase().includes(contractorSearch.trim().toLowerCase())
                          : true
                      )
                      .map((c) => {
                        const isChecked = activeSelectedContractors.some(
                          (sel) => sel.toLowerCase() === c.toLowerCase()
                        );
                        const count = contractorCounts[c] || 0;
                        return (
                          <button
                            key={c}
                            type="button"
                            role="option"
                            aria-selected={isChecked}
                            data-testid={`contractor-checkbox-${c}`}
                            onClick={() => handleToggleContractor(c)}
                            data-selected={isChecked || undefined}
                            className="suggestion-option justify-between"

                          >
                            <span className="flex items-center gap-2 truncate">
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span className="truncate">{c}</span>
                            </span>
                            <span className="text-[11px] font-mono-num px-2 py-0.5 rounded-full bg-sky-400/15 text-sky-200">
                              {count}
                            </span>
                          </button>
                        );
                      })}
                  </div>

                  <div className="pt-2 px-2 border-t border-sky-300/20 flex items-center justify-between text-xs">
                    <span className="text-slate-300">
                      {isEn ? `${activeSelectedContractors.length} selected` : `${activeSelectedContractors.length} محدد`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setContractorDropdownOpen(false)}
                      className="px-2.5 py-1 rounded-lg accent-btn text-white font-semibold text-[11px]"
                    >
                      {isEn ? 'Done' : 'تم'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {showReportTypeFilter && onReportTypeFilterChange && (
            <div className="flex items-center gap-1.5 min-w-0">
              <label
                htmlFor="filter-report-type-select"
                className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
              >
                {reportTypeLabel}:
              </label>
              <select
                id="filter-report-type-select"
                data-testid="filter-report-type-select"
                value={reportTypeFilter}
                onChange={(e) => onReportTypeFilterChange(e.target.value)}
                className="glass-subtle rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none"
              >
                <option value="ALL">{isEn ? 'All Types' : 'جميع الأنواع'}</option>
                {reportTypes.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Delay Status Filters & Advanced Range Slider Toggle */}
          {isReportsKind && (onDelayStatusFilterChange || onDelayRangeChange) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                {isEn ? 'Delay:' : 'التأخير:'}
              </span>
              {onDelayStatusFilterChange && (
                <div
                  role="group"
                  aria-label={isEn ? 'Filter by delay status' : 'تصفية حسب حالة التأخير'}
                  data-testid="filter-delay-status-group"
                  className="glass-subtle inline-flex flex-wrap items-center rounded-lg p-0.5 text-[11px] font-semibold"
                >
                  <button
                    type="button"
                    data-testid="delay-filter-all"
                    onClick={() => {
                      onDelayStatusFilterChange('all');
                      handleResetDelayRange();
                    }}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      delayStatusFilter === 'all' && !isDelayRangeActive
                        ? 'accent-btn text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isEn ? 'All' : 'الكل'}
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
                    {isEn
                      ? `Exceeded (> ${alertSettings.maxDelayMinutesThreshold || 15}m)`
                      : `متجاوز (> ${alertSettings.maxDelayMinutesThreshold || 15} د)`}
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
                    {isEn ? 'On Time' : 'ضمن المدة'}
                  </button>
                </div>
              )}

              {/* Advanced Delay Range Slider Button */}
              <button
                type="button"
                id="toggle-delay-slider-btn"
                data-testid="toggle-delay-slider-btn"
                aria-expanded={delaySliderOpen}
                onClick={() => setDelaySliderOpen((prev) => !prev)}
                className={`glass-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all border ${
                  isDelayRangeActive
                    ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                    : 'border-slate-200/70 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-white/40 dark:hover:bg-white/10'
                }`}
                title={isEn ? 'Advanced delay range sliders' : 'سلايدر نطاق التأخير المتقدم'}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Delay Range Slider' : 'سلايدر التأخير'}</span>
                {isDelayRangeActive && (
                  <span
                    data-testid="delay-slider-badge"
                    className="font-mono-num text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-500 text-white"
                  >
                    {`${activeMinDelay} - ${activeMaxDelay >= maxObservedDelay ? `${maxObservedDelay}+` : activeMaxDelay}د`}
                  </span>
                )}
                <ChevronDown
                  className={`w-3 h-3 text-slate-400 transition-transform duration-200 ${
                    delaySliderOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}

          {(onDateFromChange || onDateToChange) && (
            <div className="flex flex-wrap items-center gap-2">
              {onDateFromChange && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span>{isEn ? 'From:' : 'من:'}</span>
                  <input
                    type="date"
                    data-testid="filter-date-from"
                    aria-label={isEn ? 'From date' : 'من تاريخ'}
                    value={dateFrom}
                    onChange={(e) => onDateFromChange(e.target.value)}
                    className="glass-subtle font-mono-num rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                </label>
              )}
              {onDateToChange && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span>{isEn ? 'To:' : 'إلى:'}</span>
                  <input
                    type="date"
                    data-testid="filter-date-to"
                    aria-label={isEn ? 'To date' : 'إلى تاريخ'}
                    value={dateTo}
                    onChange={(e) => onDateToChange(e.target.value)}
                    className="glass-subtle font-mono-num rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                </label>
              )}
            </div>
          )}

          {onBulkUpdateReports && (sortedReports.length > 0 || canUndoBulkEdit) && (
            <div className="flex flex-wrap items-center gap-1.5 ms-auto">
              {sortedReports.length > 0 && (
                <>
                  <button
                    type="button"
                    data-testid="quick-filter-select-all-btn"
                    onClick={handleSelectAllFiltered}
                    className="glass-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-sky-500 border border-slate-200/70 dark:border-white/10 cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <span>
                      {isEn
                        ? `Select All Filtered (${sortedReports.length})`
                        : `تحديد كل المصفّى (${sortedReports.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="quick-filter-bulk-edit-btn"
                    onClick={() => {
                      handleSelectAllFiltered();
                      setBulkEditTargetsOverride(sortedReports);
                      setBulkEditModalOpen(true);
                    }}
                    className="accent-btn inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold text-white shadow-xs cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isEn
                        ? `Bulk Edit Filtered (${sortedReports.length})`
                        : `تعديل جماعي للمصفّى (${sortedReports.length})`}
                    </span>
                  </button>
                </>
              )}
              {canUndoBulkEdit && onUndoBulkEdit && (
                <button
                  type="button"
                  data-testid="reports-bulk-edit-undo-btn"
                  onClick={onUndoBulkEdit}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/12 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isEn ? 'Undo Bulk Edit' : 'تراجع عن التعديل'}</span>
                </button>
              )}
            </div>
          )}

          {dynamicFilterConditions.length > 0 && (
            <div
              data-testid="dynamic-filter-active-chips"
              className="w-full basis-full flex flex-wrap items-center gap-1.5 pt-1"
            >
              {dynamicFilterConditions.map((cond) => (
                <span
                  key={cond.id}
                  data-testid="dynamic-filter-condition-chip"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/12 px-2 py-0.5 text-[11px] font-semibold text-sky-900 dark:text-sky-100"
                >
                  <span>
                    {cond.columnLabel}: <strong>{cond.value}</strong>
                  </span>
                  <button
                    type="button"
                    aria-label={isEn ? `Remove filter ${cond.columnLabel}` : `إزالة شرط ${cond.columnLabel}`}
                    onClick={() =>
                      setDynamicFilterConditions((prev) =>
                        prev.filter((item) => item.id !== cond.id)
                      )
                    }
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {hasActiveAttributeFilters && (
            <button
              type="button"
              data-testid="clear-attribute-filters-btn"
              onClick={() => {
                setSortBy('newest');
                setInternalSelectedContractors([]);
                setInternalMinDelay(0);
                setInternalMaxDelay(null);
                handleClearDynamicColFilters();
                onClearAllFilters?.();
              }}
              className="glass-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:opacity-85"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              {isEn ? 'Reset Filters' : 'إعادة ضبط الفلاتر'}
            </button>
          )}

          {/* Advanced Delay Range Sliders Panel */}
          {delaySliderOpen && (
            <div
              data-testid="advanced-delay-slider-panel"
              className="w-full basis-full mt-2 p-3 rounded-xl glass-surface border border-amber-500/30 dark:border-amber-500/20 bg-amber-50/40 dark:bg-amber-950/20 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-amber-200/50 dark:border-amber-800/30">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {isEn ? 'Advanced Delay Duration Range (Minutes)' : 'نطاق مدة التأخير المتقدم (بالدقائق)'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    data-testid="delay-slider-current-range"
                    className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/30"
                  >
                    {isEn
                      ? `Range: ${activeMinDelay}m - ${
                          activeMaxDelay >= maxObservedDelay
                            ? `${maxObservedDelay}m+`
                            : `${activeMaxDelay}m`
                        }`
                      : `النطاق: ${activeMinDelay} د - ${
                          activeMaxDelay >= maxObservedDelay
                            ? `${maxObservedDelay} د+`
                            : `${activeMaxDelay} د`
                        }`}
                  </span>
                  {isDelayRangeActive && (
                    <button
                      type="button"
                      data-testid="reset-delay-slider-btn"
                      onClick={handleResetDelayRange}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 px-2 py-0.5 rounded"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{isEn ? 'Reset' : 'إعادة ضبط'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Dual Sliders: Min Delay & Max Delay */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Min Delay Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="delay-slider-min"
                      className="font-semibold text-slate-700 dark:text-slate-300"
                    >
                      {isEn ? 'Min Delay:' : 'الحد الأدنى للتأخير:'}
                    </label>
                    <span className="font-mono-num font-bold text-amber-600 dark:text-amber-400">
                      {activeMinDelay} {isEn ? 'min' : 'دقيقة'}
                    </span>
                  </div>
                  <input
                    id="delay-slider-min"
                    data-testid="delay-slider-min"
                    type="range"
                    min={0}
                    max={maxObservedDelay}
                    step={5}
                    value={activeMinDelay}
                    onChange={(e) => handleMinDelaySliderChange(Number(e.target.value))}
                    aria-label={isEn ? 'Minimum delay in minutes' : 'الحد الأدنى للتأخير بالدقائق'}
                    className="w-full accent-amber-500 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono-num">
                    <span>0 د</span>
                    <span>{Math.round(maxObservedDelay / 2)} د</span>
                    <span>{maxObservedDelay} د</span>
                  </div>
                </div>

                {/* Max Delay Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="delay-slider-max"
                      className="font-semibold text-slate-700 dark:text-slate-300"
                    >
                      {isEn ? 'Max Delay:' : 'الحد الأقصى للتأخير:'}
                    </label>
                    <span className="font-mono-num font-bold text-amber-600 dark:text-amber-400">
                      {activeMaxDelay >= maxObservedDelay
                        ? `${maxObservedDelay}+ ${isEn ? 'min' : 'دقيقة'}`
                        : `${activeMaxDelay} ${isEn ? 'min' : 'دقيقة'}`}
                    </span>
                  </div>
                  <input
                    id="delay-slider-max"
                    data-testid="delay-slider-max"
                    type="range"
                    min={0}
                    max={maxObservedDelay}
                    step={5}
                    value={activeMaxDelay}
                    onChange={(e) => handleMaxDelaySliderChange(Number(e.target.value))}
                    aria-label={isEn ? 'Maximum delay in minutes' : 'الحد الأقصى للتأخير بالدقائق'}
                    className="w-full accent-amber-500 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono-num">
                    <span>0 د</span>
                    <span>{Math.round(maxObservedDelay / 2)} د</span>
                    <span>{maxObservedDelay}+ د</span>
                  </div>
                </div>
              </div>

              {/* Quick Preset Buttons */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {isEn ? 'Presets:' : 'نطاقات سريعة:'}
                </span>
                <button
                  type="button"
                  data-testid="delay-preset-0-15"
                  onClick={() => handleApplyDelayPreset(0, 15)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    activeMinDelay === 0 && activeMaxDelay === 15
                      ? 'bg-emerald-600 text-white'
                      : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-white/40'
                  }`}
                >
                  0 - 15 د ({isEn ? 'On Time' : 'ضمن المهلة'})
                </button>
                <button
                  type="button"
                  data-testid="delay-preset-16-30"
                  onClick={() => handleApplyDelayPreset(16, 30)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    activeMinDelay === 16 && activeMaxDelay === 30
                      ? 'bg-amber-600 text-white'
                      : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-white/40'
                  }`}
                >
                  16 - 30 د ({isEn ? 'Minor' : 'تأخير بسيط'})
                </button>
                <button
                  type="button"
                  data-testid="delay-preset-31-60"
                  onClick={() => handleApplyDelayPreset(31, 60)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    activeMinDelay === 31 && activeMaxDelay === 60
                      ? 'bg-orange-600 text-white'
                      : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-white/40'
                  }`}
                >
                  31 - 60 د ({isEn ? 'Moderate' : 'تأخير متوسط'})
                </button>
                <button
                  type="button"
                  data-testid="delay-preset-61-120"
                  onClick={() => handleApplyDelayPreset(61, 120)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    activeMinDelay === 61 && activeMaxDelay === 120
                      ? 'bg-red-600 text-white'
                      : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-white/40'
                  }`}
                >
                  61 - 120 د ({isEn ? 'High' : 'تأخير عالي'})
                </button>
                <button
                  type="button"
                  data-testid="delay-preset-120-plus"
                  onClick={() => handleApplyDelayPreset(120, maxObservedDelay)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    activeMinDelay === 120 && activeMaxDelay === maxObservedDelay
                      ? 'bg-rose-700 text-white'
                      : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-white/40'
                  }`}
                >
                  120+ د ({isEn ? 'Critical' : 'تأخير حرج'})
                </button>
                <button
                  type="button"
                  data-testid="delay-preset-all"
                  onClick={handleResetDelayRange}
                  className="rounded-md px-2 py-0.5 text-[11px] font-medium glass-subtle text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  {isEn ? 'All (0 - max)' : 'الكل (0 - أقصى)'}
                </button>
              </div>
            </div>
          )}
        </div>

      {/* شريط تحديد الخلايا المتعدد */}
      {cellSelection.size > 0 && (
        <div className="mb-4">
          <CellSelectionBar
            count={cellSelection.size}
            fillSuggestions={cellFillSuggestions}
            hint={
              isEn
                ? 'Ctrl+click adds cells, Shift+click or drag selects a range, header click selects the column, # cell selects the row. Paste TSV from Excel into the fill box to paste a grid.'
                : 'Ctrl+نقرة لإضافة خلايا، Shift+نقرة أو السحب لنطاق، نقرة على عنوان العمود لتحديده كاملاً، وخلية «م» لتحديد الصف. الصق شبكة TSV من Excel في خانة التعبئة للصقها كاملة.'
            }
            onCopy={() => {
              const tsv = selectionToTsv(cellSelection, reportCellValue);
              void copyTextToClipboard(tsv).then((ok) =>
                onNotify?.(
                  ok ? 'success' : 'error',
                  ok
                    ? isEn
                      ? `Copied ${cellSelection.size} cells (TSV).`
                      : `تم نسخ ${cellSelection.size} خلية (TSV يصلح للصق في Excel).`
                    : isEn
                      ? 'Copy failed.'
                      : 'تعذر النسخ.'
                )
              );
            }}
            onFill={(value) => {
              const coords = selectionCoords(cellSelection);
              if (coords.length === 0) return;
              const grid = parseClipboardGrid(value);
              if (grid.length === 1 && grid[0].length === 1) {
                applyCellAssignments(selectedCellAssignments(grid[0][0]), isEn ? 'Filled' : 'تمت تعبئة');
              } else {
                const anchor = coords[0];
                const assignments: MultiCellAssignment[] = [];
                grid.forEach((line, dr) =>
                  line.forEach((cellValue, dc) => {
                    const rec = visibleReports[anchor.row + dr];
                    const column = displayedColumns[anchor.col + dc];
                    if (rec && column) {
                      assignments.push({ recordId: rec.id, columnKey: column.key, value: cellValue });
                    }
                  })
                );
                applyCellAssignments(assignments, isEn ? 'Pasted into' : 'تم اللصق في');
              }
            }}
            onClearCells={() =>
              applyCellAssignments(selectedCellAssignments(''), isEn ? 'Cleared' : 'تم مسح')
            }
            onDeselect={() => setCellSelection(new Set())}
          />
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
            <span className="font-mono-num">
              {tplLabels.selectedCount(selectedRecords.length)}
            </span>
            {sortedReports.length > selectedRecords.length && (
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                className="text-[11px] underline opacity-90 hover:opacity-100 cursor-pointer"
              >
                {isEn ? `Select all filtered (${sortedReports.length})` : `تحديد كل المصفى (${sortedReports.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-[11px] underline opacity-80 hover:opacity-100 cursor-pointer"
            >
              {isEn ? 'Clear selection' : 'إلغاء التحديد'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onBulkUpdateReports && (
              <button
                type="button"
                data-testid="reports-bulk-edit-btn"
                onClick={() => {
                  setBulkEditTargetsOverride(null);
                  setBulkEditModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 min-h-[36px] text-xs font-bold cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>
                  {isEn
                    ? `Bulk Edit (${selectedRecords.length})`
                    : `تعديل جماعي (${selectedRecords.length})`}
                </span>
              </button>
            )}
            {canUndoBulkEdit && onUndoBulkEdit && (
              <button
                type="button"
                data-testid="reports-bulk-bar-undo-btn"
                onClick={onUndoBulkEdit}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-200 px-3 py-1.5 min-h-[36px] text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Undo Bulk Edit' : 'تراجع'}</span>
              </button>
            )}
            {onBulkExportExcel && (
              <button
                type="button"
                data-testid="reports-bulk-export-excel-btn"
                onClick={() => onBulkExportExcel(selectedRecords)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 min-h-[36px] text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{isEn ? 'Export Selected Excel' : 'تصدير المحدد Excel'}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="reports-bulk-export-csv-btn"
              onClick={handleBulkCsvExport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 min-h-[36px] text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isEn ? 'Selected CSV' : 'CSV المحدد'}</span>
            </button>
            {onBulkDelete && (
              <button
                type="button"
                data-testid="reports-bulk-delete-btn"
                onClick={() => setConfirmBulkDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 min-h-[36px] text-xs font-bold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{tplLabels.deleteSelected(selectedRecords.length)}</span>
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
              {tplLabels.deleteSelectedConfirm(selectedRecords.length)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmBulkDeleteOpen(false)}
              className="glass-subtle rounded-lg px-3 py-1.5 font-semibold"
            >
              {isEn ? 'Cancel' : 'إلغاء'}
            </button>
            <button
              type="button"
              data-testid="reports-bulk-delete-confirm-btn"
              onClick={handleConfirmBulkDelete}
              className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-1.5 font-bold"
            >
              {isEn ? `Confirm Delete (${selectedRecords.length})` : `تأكيد حذف (${selectedRecords.length})`}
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
              <span>{isEn ? 'Offline Mode — Waiting for connection' : 'وضع عدم الاتصال — في انتظار عودة الشبكة'}</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>
                {pendingSyncCount > 0
                  ? (isEn
                      ? `${pendingSyncCount} changes saved locally and will sync automatically`
                      : `${pendingSyncCount} تغييرات محفوظة محلياً وستُزامن تلقائياً`)
                  : (isEn
                      ? 'All changes saved locally and will sync automatically'
                      : 'جميع التغييرات محفوظة محلياً وستُزامن تلقائياً')}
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
                {isEn ? `Start by importing Excel or registering a new ${tplLabels.noun}` : `ابدأ باستيراد ملف إكسيل أو ${tplLabels.newEntry}`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {tplLabels.emptyHint}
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
                {isEn ? 'Import Excel File' : 'استيراد ملف Excel'}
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
                {tplLabels.newEntry}
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="reports-no-match-state"
            className="glass-subtle py-12 px-4 text-center border border-dashed rounded-xl space-y-2.5"
          >
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {tplLabels.noMatchTitle(
                  `${showAllMonths ? (isEn ? 'across all months' : 'في كل الأشهر') : isEn ? `for ${selectedMonth}` : `لشهر ${selectedMonth}`}${searchQuery.trim() ? (isEn ? ` matching "${searchQuery}"` : ` أو لبحث "${searchQuery}"`) : ''}`
                )}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Adjust the filter options above or select another month to view more records.'
                : `يمكنك تعديل خيارات التصفية أعلاه أو تغيير الشهر المختار لعرض المزيد من ${tplLabels.nounPlural}.`}
            </p>
            {(hasActiveAttributeFilters || searchQuery.trim() || quickFilterMode !== 'all') && (
                <button
                  type="button"
                  data-testid="empty-state-reset-filters-btn"
                  onClick={() => {
                    setSortBy('newest');
                    handleClearDynamicColFilters();
                    onClearAllFilters?.();
                  }}
                  className="glass-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  {isEn ? 'Reset All Filters' : 'إعادة تعيين جميع الفلاتر'}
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
              <span>{isEn ? `Select all visible (${visibleReports.length})` : `تحديد الكل المعروض (${visibleReports.length})`}</span>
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
                          aria-label={tplLabels.selectOneAria(rec.workOrder || rec.location || rec.id.slice(0, 8))}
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
                              aria-label={isEn ? `Copy ${rec.workOrder}` : `نسخ رقم أمر العمل ${rec.workOrder}`}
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
                            {locationLabel}: {rec.location}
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
                      {formatNumberForStyle(rec.assignmentDelayMinutes || 0, excelStyle)} {isEn ? 'm' : 'د'} {isExceeded ? (isEn ? '· Overdue' : '· تجاوز') : ''}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white/50 dark:bg-slate-900/50 border border-slate-200/60 dark:border-white/10 p-2 text-[11px]">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">{opDateLabel}: </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {rec.operationDate || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">{isEn ? 'Start: ' : 'البدء: '}</span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {rec.operationStartTime || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">{assignDateLabel}: </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {rec.assignmentDate || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">{assignTimeLabel}: </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {rec.assignmentTime || '—'}
                      </span>
                    </div>
                  </div>

                  {isFlowmeterActive && flowmeterCarryResult?.byRecordId[rec.id] && (() => {
                    const fmRow = flowmeterCarryResult.byRecordId[rec.id];
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-300/50 bg-sky-500/10 px-2.5 py-1.5 text-[11px]">
                        <span>
                          {isEn ? 'Reading:' : 'القراءة:'}{' '}
                          <strong className="font-mono-num">
                            {fmRow.effectiveReading !== null ? fmRow.effectiveReading : '—'}
                          </strong>
                          {fmRow.isCarriedForward && (
                            <span className="ms-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                              {isEn ? 'Carried Forward' : 'ترحيل تلقائي'}
                            </span>
                          )}
                        </span>
                        <span
                          className={`font-bold font-mono-num ${
                            fmRow.isNegativeDelta
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isEn ? 'Qty:' : 'الكمية:'} {fmRow.dailyQuantity}
                        </span>
                      </div>
                    );
                  })()}

                  {(rec.reportIssue || rec.assignmentIssue) && (
                    <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                      {rec.reportIssue && (
                        <div className="truncate">
                          <span className="font-semibold text-slate-500">{reportIssueLabel}: </span>
                          {rec.reportIssue}
                        </div>
                      )}
                      {rec.assignmentIssue && (
                        <div className="truncate">
                          <span className="font-semibold text-slate-500">{assignIssueLabel}: </span>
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
                          alt={tplLabels.beforePhotoAlt(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                          className="w-12 h-9 object-cover rounded border border-slate-200 dark:border-slate-700"
                        />
                      )}
                      {rec.afterImageDataUrl && (
                        <img
                          src={rec.afterImageDataUrl}
                          alt={tplLabels.afterPhotoAlt(rec.workOrder || rec.location || rec.id.slice(0, 8))}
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
                        aria-label={tplLabels.exportOneAria(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                        onClick={() => onExportSingleReport(rec)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-2 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Excel</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={tplLabels.editAria(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                      onClick={() => onEdit(rec)}
                      className="glass-subtle min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{isEn ? 'Edit' : 'تعديل'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`delete-report-card-btn-${rec.id}`}
                      aria-label={tplLabels.deleteAria(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                      onClick={() => setPendingDeleteRecord(rec)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/12 px-2 py-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{isEn ? 'Delete' : 'حذف'}</span>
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
                      ? (isEn ? `Show Hidden Columns (${collapsedCount})` : `إظهار الأعمدة المطوية (${collapsedCount})`)
                      : (isEn ? 'Collapse Secondary Columns' : 'طي الأعمدة غير الضرورية للهاتف')}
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
                      <span>{isEn ? 'Customize Columns' : 'تخصيص الأعمدة'}</span>
                      {collapsedCount > 0 && !collapseNonEssentialCols && (
                        <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-800 dark:text-sky-200">
                          -{collapsedCount}
                        </span>
                      )}
                    </button>

                    {columnPickerOpen && (
                      <div
                        data-testid="column-collapse-picker-menu"
                        className={`glass-surface absolute ${isEn ? 'left-0 text-left' : 'right-0 text-right'} mt-1.5 z-30 w-64 max-h-72 overflow-y-auto rounded-xl shadow-xl p-2.5 space-y-1.5`}
                      >
                        <div className="flex items-center justify-between px-1 pb-1.5 border-b border-slate-200/70 dark:border-white/10 text-[11px] font-bold">
                          <span>{isEn ? 'Select Visible Columns' : 'اختر الأعمدة الظاهرة'}</span>
                          <button
                            type="button"
                            onClick={() => setColumnPickerOpen(false)}
                            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                            aria-label={isEn ? 'Close columns menu' : 'إغلاق قائمة الأعمدة'}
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
                              <span className="truncate">{displayColumnTitle(col)}</span>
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
                <span>{isEn ? 'Scroll horizontally to inspect all columns' : 'اسحب الجدول أفقياً لاستعراض الأعمدة'}</span>
              </span>
            </div>

            {excelStyle.printTitle && (
              <div
                data-testid="reports-table-print-title"
                className="text-center text-sm font-bold text-slate-800 dark:text-slate-100 pb-2"
              >
                {excelStyle.printTitle}
              </div>
            )}
            <div
              data-testid="reports-table-scroll-container"
              dir={excelTableDir}
              className="glass-subtle w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth touch-pan-x [-webkit-overflow-scrolling:touch] rounded-xl"
            >
              <table
                ref={reportsTableRef}
                onMouseDown={handleTableCellMouseDown}
                onMouseOver={handleTableCellMouseOver}
                data-xl-style="true"
                data-testid="reports-board-table"
                data-xl-freeze-header={excelStyle.freezeHeader ? 'true' : 'false'}
                data-xl-freeze-cols={excelStyle.freezeColumns}
                data-xl-zebra={excelStyle.zebraStriping ? 'true' : 'false'}
                className="w-full min-w-max text-center border-collapse"
                style={excelStyleCssVars(excelStyle, excelHeaderColor) as React.CSSProperties}
              >
                <thead onClick={handleTableHeaderClick}>
                  <tr>
                    <th className="px-2.5 py-2.5 w-10 text-center">
                      <input
                        type="checkbox"
                        data-testid="reports-desktop-select-all-checkbox"
                        aria-label={tplLabels.selectAllAria}
                        checked={allVisibleSelected}
                        onChange={toggleSelectVisible}
                        className="w-4 h-4 rounded border-white/60 cursor-pointer"
                      />
                    </th>
                    {displayedColumns.map((col) => (
                      <th
                        key={col.key}
                        title={isEn ? 'Click to select this column' : 'انقر لتحديد هذا العمود كاملاً'}
                        className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center cursor-pointer"
                      >
                        {displayColumnTitle(col)}
                        {excelStyle.autoFilter ? ' ▾' : ''}
                      </th>
                    ))}
                    {isFlowmeterActive && (
                      <>
                        <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center">
                          {isEn ? 'Daily Quantity' : 'الكمية اليومية'}
                        </th>
                        <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center">
                          {isEn ? 'Carry Status' : 'حالة الترحيل'}
                        </th>
                      </>
                    )}
                    <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center">
                      {isEn ? 'Actions' : 'إجراءات'}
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
                        data-selected={isSelected ? 'true' : undefined}
                        className={rowClassName}
                      >
                        <td className="px-2.5 py-2.5 text-center">
                          <input
                            type="checkbox"
                            data-testid={`report-checkbox-${rec.id}`}
                            aria-label={tplLabels.selectOneAria(rec.workOrder || rec.location || rec.id.slice(0, 8))}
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
                              const computedDelay = recomputeReportDelayMinutes(rec);
                              const isExceeded =
                                alertSettings.alertsEnabled &&
                                alertSettings.maxDelayMinutesThreshold > 0 &&
                                computedDelay >
                                  alertSettings.maxDelayMinutesThreshold;
                              if (isExceeded) {
                                return (
                                  <td key={col.key} className="px-2 py-2.5 font-mono-num font-bold whitespace-nowrap">
                                    <span className="text-red-700 dark:text-red-400">
                                      {formatNumberForStyle(computedDelay, excelStyle)} {isEn ? 'm · Overdue' : 'د · تجاوز'}
                                    </span>
                                  </td>
                                );
                              }
                              return (
                                <td key={col.key} className="px-2 py-2.5 font-mono-num font-bold whitespace-nowrap">
                                  <span className="text-sky-700 dark:text-sky-400">
                                    {formatNumberForStyle(computedDelay, excelStyle)} {isEn ? 'm' : 'د'}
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
                                      alt={tplLabels.beforePhotoAlt(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                                      className="w-9 h-7 object-cover rounded border border-slate-200 dark:border-slate-700 mx-auto"
                                    />
                                  ) : (
                                    <span className="text-slate-400 dark:text-slate-500 text-[10px]">
                                      {isEn ? 'No photo' : 'لا يوجد صوره'}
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
                                      alt={tplLabels.afterPhotoAlt(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                                      className="w-9 h-7 object-cover rounded border border-slate-200 dark:border-slate-700 mx-auto"
                                    />
                                  ) : (
                                    <span className="text-slate-400 dark:text-slate-500 text-[10px]">
                                      {isEn ? 'No photo' : 'لا يوجد صوره'}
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
                                        alt={`${col.title}`}
                                        className="w-9 h-7 object-cover rounded border border-slate-200 dark:border-slate-700 mx-auto"
                                      />
                                    ) : (
                                      <span className="text-slate-400 dark:text-slate-500 text-[10px]">
                                        {isEn ? 'No photo' : 'لا يوجد صوره'}
                                      </span>
                                    )}
                                  </td>
                                );
                              }
                              const isMonoType =
                                col.customType === 'date' ||
                                col.customType === 'number' ||
                                col.customType === 'time';
                              const fmCellRow = isFlowmeterActive
                                ? flowmeterCarryResult?.byRecordId[rec.id]
                                : undefined;
                              const isFlowmeterReadingCell =
                                isFlowmeterActive &&
                                (col.customId === FLOWMETER_READING_CUSTOM_KEY ||
                                  col.key === FLOWMETER_READING_CUSTOM_KEY ||
                                  /قراءة|فولوميتر|reading|flowmeter/i.test(col.title));
                              const displayVal =
                                isFlowmeterReadingCell && fmCellRow && fmCellRow.isCarriedForward
                                  ? String(fmCellRow.effectiveReading ?? '')
                                  : customVal || '—';
                              return (
                                <td
                                  key={col.key}
                                  className={`px-2 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap ${
                                    isMonoType ? 'font-mono-num' : ''
                                  }`}
                                >
                                  <span>{displayVal}</span>
                                  {isFlowmeterReadingCell && fmCellRow?.isCarriedForward && (
                                    <span
                                      data-testid={`flowmeter-carry-forward-badge-${rec.id}`}
                                      className="ms-1.5 inline-block rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300"
                                    >
                                      {isEn ? 'Carried' : 'مرحل'}
                                    </span>
                                  )}
                                </td>
                              );
                            }
                          }
                        })}
                        {isFlowmeterActive && (() => {
                          const fmRow = flowmeterCarryResult?.byRecordId[rec.id];
                          return (
                            <>
                              <td
                                data-testid={`flowmeter-qty-cell-${rec.id}`}
                                className={`px-2 py-2.5 font-mono-num font-bold whitespace-nowrap ${
                                  fmRow?.isNegativeDelta
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {fmRow ? fmRow.dailyQuantity : 0}
                              </td>
                              <td className="px-2 py-2.5 whitespace-nowrap text-[11px]">
                                {fmRow?.isCarriedForward ? (
                                  <span
                                    data-testid={`flowmeter-carry-forward-badge-${rec.id}`}
                                    className="inline-flex items-center rounded bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300"
                                  >
                                    {isEn ? 'Carried Forward' : 'ترحيل تلقائي'}
                                  </span>
                                ) : fmRow?.isNegativeDelta ? (
                                  <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300">
                                    <AlertTriangle className="w-3 h-3" />
                                    {isEn ? 'Decreased' : 'تنبيه: قراءة أقل'}
                                  </span>
                                ) : fmRow?.isBaseline ? (
                                  <span className="inline-flex items-center rounded bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-800 dark:text-sky-300">
                                    {isEn ? 'Initial' : 'قراءة أساس'}
                                  </span>
                                ) : (
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {isEn ? 'Recorded' : 'قراءة مسجلة'}
                                  </span>
                                )}
                              </td>
                            </>
                          );
                        })()}
                        <td className="px-2 py-2.5 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {onExportSingleReport && (
                              <button
                                type="button"
                                data-testid={`export-single-report-btn-${rec.id}`}
                                aria-label={tplLabels.exportOneAria(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                                title={isEn ? 'Export single report to Excel (.xlsx)' : 'تصدير التقرير الفردي إلى Excel (.xlsx)'}
                                onClick={() => onExportSingleReport(rec)}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/12 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                              >
                                <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                                {isEn ? 'Excel' : 'تصدير Excel'}
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={tplLabels.editAria(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                              onClick={() => onEdit(rec)}
                              className="glass-subtle inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              {isEn ? 'Edit' : 'تعديل'}
                            </button>
                            <button
                              type="button"
                              data-testid={`delete-report-row-btn-${rec.id}`}
                              aria-label={tplLabels.deleteAria(rec.workOrder || rec.location || rec.id.slice(0, 8))}
                              onClick={() => setPendingDeleteRecord(rec)}
                              className="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-rose-500/12 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              {isEn ? 'Delete' : 'حذف'}
                            </button>
                          </div>
                        </td>
                      </RowTag>
                    );
                  })}
                </tbody>
                {((isFlowmeterActive && flowmeterCarryResult) ||
                  excelStyle.includeSummaryRow) && (
                  <tfoot>
                    {excelStyle.includeSummaryRow && (
                      <tr
                        data-testid="reports-board-summary-row"
                        className="font-bold border-t-2"
                        style={{
                          backgroundColor: '#E2E8F0',
                          color: excelHeaderColor,
                          borderColor: excelHeaderColor,
                        }}
                      >
                        <td className="px-3 py-2 text-start" colSpan={2}>
                          {isEn ? 'Total' : 'الإجمالي'} —{' '}
                          {formatNumberForStyle(totalCount, excelStyle)}{' '}
                          {isEn ? 'records' : 'سجل'}
                        </td>
                        <td
                          className="px-2 py-2"
                          colSpan={Math.max(1, displayedColumns.length - 1)}
                        >
                          {isEn ? 'Avg assignment delay' : 'متوسط دقائق الإسناد'}:{' '}
                          {formatNumberForStyle(
                            totalCount > 0
                              ? Math.round(
                                  sortedReports.reduce(
                                    (sum, r) =>
                                      sum + (Number(r.assignmentDelayMinutes) || 0),
                                    0
                                  ) / totalCount
                                )
                              : 0,
                            excelStyle
                          )}{' '}
                          {isEn ? 'min' : 'دقيقة'}
                        </td>
                        <td className="px-2 py-2" />
                      </tr>
                    )}
                    {isFlowmeterActive && flowmeterCarryResult && (
                    <tr className="bg-sky-500/15 font-bold text-slate-900 dark:text-slate-100 border-t-2 border-sky-500/40">
                      <td colSpan={displayedColumns.length + 1} className="px-3 py-2 text-start">
                        TOTAL — {isEn ? 'Net Water Distribution Quantity' : 'إجمالي كمية المياه الموزعة (الفروقات اليومية)'}
                      </td>
                      <td
                        data-testid="flowmeter-footer-total-qty"
                        className="px-2 py-2 font-mono-num text-sm text-sky-700 dark:text-sky-300"
                      >
                        {flowmeterCarryResult.totalQuantity}
                      </td>
                      <td colSpan={2} className="px-2 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                        {flowmeterCarryResult.carriedForwardCount > 0
                          ? (isEn
                              ? `${flowmeterCarryResult.carriedForwardCount} carried forward`
                              : `${flowmeterCarryResult.carriedForwardCount} يوم مرحّل تلقائياً`)
                          : ''}
                      </td>
                    </tr>
                    )}
                  </tfoot>
                )}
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
            {isEn ? 'Showing ' : 'يتم عرض '}
            <strong className="font-mono-num text-slate-900 dark:text-slate-100">
              {visibleReports.length}
            </strong>{' '}
            {isEn ? 'of' : 'من أصل'}{' '}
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
                {isEn ? 'Show Latest 5 Only' : 'عرض أحدث 5 فقط'}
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
                {isEn ? `Show More (${remainingCount} left)` : `عرض المزيد (متبقي ${remainingCount})`}
              </button>
            )}
          </div>
        </div>
      )}
      {!onExportFilteredCardsPdf && internalCardsPdfOpen && (
        <PrintPdfReport
          isOpen={internalCardsPdfOpen}
          reports={sortedReports}
          customColumns={customColumns}
          columnOrder={columnOrder}
          columnTitles={columnTitles}
          hiddenColumns={hiddenColumns}
          selectedMonth={showAllMonths ? (isEn ? 'All Months' : 'جميع الأشهر') : selectedMonth}
          maxDelayThreshold={alertSettings.maxDelayMinutesThreshold || 15}
          exportFormat="cards_summary"
          programName={programName}
          autoPrintTrigger={internalAutoPrintTrigger}
          filterContext={{
            scopeLabel: showAllMonths ? (isEn ? 'All Months' : 'جميع الأشهر') : selectedMonth,
            searchQuery,
            contractorFilter,
            selectedContractors: activeSelectedContractors,
            reportTypeFilter,
            delayStatusFilter,
            minDelayMinutes: isDelayRangeActive ? activeMinDelay : null,
            maxDelayMinutes: isDelayRangeActive ? activeMaxDelay : null,
            dateFrom,
            dateTo,
            quickFilterMode,
            maxDelayThreshold: alertSettings.maxDelayMinutesThreshold || 15,
          }}
          onClose={() => setInternalCardsPdfOpen(false)}
        />
      )}

      {onBulkUpdateReports && (
        <BulkEditModal
          isOpen={bulkEditModalOpen}
          targetRecords={
            bulkEditTargetsOverride && bulkEditTargetsOverride.length > 0
              ? bulkEditTargetsOverride
              : selectedRecords
          }
          allReferenceRecords={sortedReports}
          columnTitles={columnTitles}
          customColumns={customColumns}
          hiddenColumns={hiddenColumns}
          isFlowmeterMode={isFlowmeterActive}
          templateKind={tplLabels.kind}
          maxDelayThreshold={alertSettings.maxDelayMinutesThreshold || 15}
          templateSampleRows={templateSampleRows}
          onApply={(updatedRecords, snapshot) => {
            onBulkUpdateReports(updatedRecords, snapshot);
            setBulkEditTargetsOverride(null);
            setBulkEditModalOpen(false);
          }}
          onClose={() => {
            setBulkEditTargetsOverride(null);
            setBulkEditModalOpen(false);
          }}
        />
      )}

      {pendingDeleteRecord && (
        <div
          data-testid="report-delete-confirm-backdrop"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4"
          onClick={() => setPendingDeleteRecord(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="report-delete-confirm-title"
            data-testid="report-delete-confirm"
            className="w-full max-w-md rounded-2xl glass-surface p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setPendingDeleteRecord(null);
            }}
          >
            <div className="flex items-start gap-2.5">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 shrink-0">
                <AlertTriangle className="w-4.5 h-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3
                  id="report-delete-confirm-title"
                  className="text-sm font-bold text-slate-900 dark:text-white"
                >
                  {tplLabels.deleteOneConfirm}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-1 break-words [overflow-wrap:anywhere]">
                  {isEn
                    ? `${tplLabels.noun} (${pendingDeleteRecord.workOrder?.trim() || pendingDeleteRecord.location || pendingDeleteRecord.id.slice(0, 8)})${
                        pendingDeleteRecord.location ? ` at ${pendingDeleteRecord.location}` : ''
                      } will be permanently deleted from the system and sync. This cannot be undone.`
                    : `سيتم حذف ${tplLabels.noun} (${pendingDeleteRecord.workOrder?.trim() || pendingDeleteRecord.location || pendingDeleteRecord.id.slice(0, 8)})${
                        pendingDeleteRecord.location ? ` بموقع ${pendingDeleteRecord.location}` : ''
                      } نهائياً من النظام والمزامنة، ولا يمكن التراجع عن هذا الإجراء.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                autoFocus
                data-testid="report-delete-cancel-btn"
                onClick={() => setPendingDeleteRecord(null)}
                className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold"
              >
                {isEn ? 'Cancel' : 'إلغاء'}
              </button>
              <button
                type="button"
                data-testid="report-delete-confirm-btn"
                onClick={handleConfirmSingleDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                {isEn ? 'Confirm Delete' : 'تأكيد الحذف'}
              </button>
            </div>
          </div>
        </div>
      )}
      {exportFilterModalOpen && (
        <div
          data-testid="export-filter-modal-backdrop"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-3 sm:p-5"
          onClick={() => setExportFilterModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-filter-modal-title"
            data-testid="export-filter-modal"
            className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl glass-surface p-4 sm:p-5 space-y-4"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setExportFilterModalOpen(false);
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="export-filter-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  {isEn ? 'Filter Excel export' : 'مرشحات تصدير Excel'}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {isEn
                    ? 'Choose values to include or exclude for each column. Leaving a selection empty does not filter that column.'
                    : 'اختر القيم التي تريد تضمينها أو استبعادها في كل عمود. ترك الاختيار فارغًا يعني عدم تطبيق مرشح على ذلك العمود.'}
                </p>
              </div>
              <button
                type="button"
                aria-label={isEn ? 'Close export filters' : 'إغلاق مرشحات التصدير'}
                onClick={() => setExportFilterModalOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <ExportFilterPicker
                label={isEn ? 'Report type' : 'نوع البلاغ'}
                values={exportReportTypeOptions}
                selectedValues={exportReportTypeValues}
                onSelectedValuesChange={setExportReportTypeValues}
                mode={exportReportTypeMode}
                onModeChange={setExportReportTypeMode}
                search={exportReportTypeSearch}
                onSearchChange={setExportReportTypeSearch}
                isEn={isEn}
              />
              <ExportFilterPicker
                label={isEn ? 'Report issue' : 'مشكلة البلاغ'}
                values={exportReportIssueOptions}
                selectedValues={exportReportIssueValues}
                onSelectedValuesChange={setExportReportIssueValues}
                mode={exportReportIssueMode}
                onModeChange={setExportReportIssueMode}
                search={exportReportIssueSearch}
                onSearchChange={setExportReportIssueSearch}
                isEn={isEn}
              />
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200 dark:border-slate-700 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {isEn ? 'Matching records: ' : 'السجلات المطابقة: '}
                <strong className="font-mono-num text-slate-900 dark:text-white">
                  {exportFilterPreviewCount}
                </strong>
                {' / '}
                <span className="font-mono-num">{exportFilterRecords.length}</span>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  data-testid="export-filter-reset-btn"
                  onClick={() => {
                    setExportReportTypeValues([]);
                    setExportReportIssueValues([]);
                    setExportReportTypeMode('include');
                    setExportReportIssueMode('include');
                    setExportReportTypeSearch('');
                    setExportReportIssueSearch('');
                  }}
                  className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                >
                  {isEn ? 'Clear filters' : 'مسح المرشحات'}
                </button>
                <button
                  type="button"
                  onClick={() => setExportFilterModalOpen(false)}
                  className="rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
                <button
                  type="button"
                  data-testid="confirm-filtered-excel-export-btn"
                  disabled={exportFilterPreviewCount === 0}
                  onClick={() => {
                    onExportExcel(activeExportFilters);
                    setExportFilterModalOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  {isEn ? 'Export matching records' : 'تصدير السجلات المطابقة'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
