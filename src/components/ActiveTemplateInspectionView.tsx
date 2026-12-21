import React, { Suspense, lazy, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { getDashboardClockNow } from '../utils/dashboardClock';
import {
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Layers,
  Pin,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { PublicSharedTemplate } from '../utils/templatesClient';
import { useLanguage } from '../utils/i18n';
import {
  localizeActiveTemplateCopy,
  localizeActiveTemplateImportWarning,
  localizeActiveTemplateValidationMessage,
} from './activeTemplateMessages';
import {
  BASE_EXCEL_SPEC_COLUMNS,
  DEFAULT_CONTRACTORS,
  DEFAULT_LOCATIONS,
  DEFAULT_REPORT_TYPES,
  calculateAssignmentMinutes,
  normalizeReportRecords,
  evaluateReportAlerts,
  extractMonthYear,
  extractUniqueIssueSuggestions,
  filterReports,
  findDuplicateWorkOrder,
  formatArabicMonthLabel,
  getDelayReasonRequirement,
  getTodayDDMMYYYY,
  matchesReportAttributes,
  normalizeMonthKey,
  recordMonthKey,
  sortMonthYearsDesc,
  validateReportDraft,
  type CustomColumn,
  type CustomColumnType,
  type DelayStatusFilter,
  type ExportGroupingMode,
  type OneDriveSettings,
  type ReportDraft,
  type ReportRecord,
} from '../utils/reportLogic';
import {
  pickHighestPriorityAudioAlert,
  playResolvedAlertAudio,
} from '../utils/alertAudio';
import { loadNotifSoundEnabled } from '../utils/communityNotifications';
import type { OperatorProfile } from '../utils/operatorProfile';
import {
  mergeRestoredReportsSafely,
  sendTelemetryAction,
  setDirtyWorkspaceSnapshot,
} from '../utils/telemetrySync';
import {
  bindRecordToAccount,
  classifyIncomingReport,
} from '../utils/syncIdentityAndDedupe';
import {
  readTemplateReportsResilient,
  writeTemplateReportsResilient,
} from '../utils/outboxQueue';
import { exportReportsToExcelBlob } from '../utils/excelExport';
import { historicalReportFilename } from '../utils/exportFilenames';
import {
  filterReportsForExcel,
  type ReportExcelFilters,
} from '../utils/reportExportFilters';
import {
  parseExcelWorkbookBuffer,
  type ExcelImportRowReview,
} from '../utils/excelImport';
import {
  buildMonthExcelFilename,
  buildWhatsAppProtocolUrl,
  buildWhatsAppSummaryMessage,
  exportExcelForElectronWhatsApp,
  isElectronEnvironment,
  shareExcelBlobNatively,
  supportsWebFileShare,
  triggerBlobDownload,
} from '../utils/whatsappShare';
import { triggerDownloadFromBlob } from '../utils/bulkExport';
import {
  getLocalDateISO,
  isReportRegisteredOnDate,
  type DailySummaryFocusMode,
} from '../utils/browserNotification';
import {
  mutateSchemaAddCustomColumn,
  mutateSchemaChangeCustomColumnType,
  mutateSchemaDeleteAnyColumn,
  mutateSchemaDeleteCustomColumn,
  mutateSchemaRenameColumn,
  mutateSchemaRestoreAllColumns,
  mutateSchemaRestoreHiddenColumn,
  type TemplateWorkspaceSchema,
} from '../utils/templateWorkspaceConfig';
import {
  addManagedFlowmeterLocation,
  AL_GHAZALAH_TEMPLATE_ID,
  applyFlowmeterCarryForward,
  buildFlowmeterMonthlyMatrix,
  FLOWMETER_METER_ID_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  GAZALA_WATER_LOCATIONS,
  isFlowmeterTemplate,
  isGazalaWaterDistributionTemplate,
  loadFlowmeterSharedGroups,
  loadManagedFlowmeterLocations,
  parseNumericReading,
  previewFlowmeterDraftDelta,
  saveFlowmeterSharedGroups,
  type FlowmeterGroupMap,
} from '../utils/flowmeterLogic';
import { isDailyPumpingTemplate } from '../utils/dailyPumpingTemplate';
import { isFlowmeterMonthlyTemplate } from '../utils/flowmeterMonthlyTemplate';
import { isCustomerInfoTemplate } from '../utils/customerInfoTemplate';
const CustomerInfoTemplateView = lazy(() =>
  import('./CustomerInfoTemplateView').then((m) => ({ default: m.CustomerInfoTemplateView }))
);
const MeterSearchView = lazy(() =>
  import('./MeterSearchView').then((m) => ({ default: m.MeterSearchView }))
);
const FlowmeterMonthlyTemplateView = lazy(() =>
  import('./FlowmeterMonthlyTemplateView').then((m) => ({
    default: m.FlowmeterMonthlyTemplateView,
  }))
);
import { CodeDesignedTemplateView } from './CodeDesignedTemplateView';
import { buildPumpingKpiCards } from '../utils/templateKpiContext';
import {
  prepareDraftForDynamicSubmit,
  resolveDynamicFormModel,
  validateDynamicTemplateDraft,
} from '../utils/dynamicTemplateForm';
import {
  undoBulkEditSnapshot,
  type BulkEditSnapshot,
} from '../utils/bulkEditLogic';
import { ReportForm } from './ReportForm';
import { ReportsTable } from './ReportsTable';
import { WorkspaceKpiStatCards } from './WorkspaceKpiStatCards';
const ReportsAnalyticsSection = lazy(() =>
  import('./ReportsAnalyticsSection').then((m) => ({ default: m.ReportsAnalyticsSection }))
);
import {
  PrintPdfReport,
  type PrintPdfExportFormat,
} from './PrintPdfReport';
import type { PdfCardsFilterContext } from '../utils/pdfCardsSummary';
import { WhatsAppShareModal } from './WhatsAppShareModal';
import { CustomColumnsModal } from './CustomColumnsModal';
import { DelayReasonPromptModal } from './DelayReasonPromptModal';
import {
  ExcelImportReviewModal,
  type ExcelImportResolutionPayload,
} from './ExcelImportReviewModal';
import {
  SaveFileAsModal,
  type PendingSaveFileRequest,
} from './SaveFileAsModal';

export interface ActiveTemplateInspectionViewProps {
  templateTab: {
    id: string;
    name: string;
    template: PublicSharedTemplate;
  };
  templateSchema: TemplateWorkspaceSchema;
  onUpdateTemplateSchema: (
    updater: (prev: TemplateWorkspaceSchema) => TemplateWorkspaceSchema
  ) => void;
  alertSettings: OneDriveSettings;
  operatorProfile: OperatorProfile;
  isDarkMode: boolean;
  isOnline: boolean;
  lowSpecMode: boolean;
  activeAccentColor: string;
  onOpenUserRegistration: () => void;
  onRemoveTab: (id: string) => void;
  onSwitchToWorkspace: () => void;
  isPinnedPrimary?: boolean;
  onTogglePinPrimary?: () => void;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
}

function makeInitialTemplateDraft(): ReportDraft {
  const today = getTodayDDMMYYYY();
  return {
    contractor: 'الخريف',
    reportType: '',
    location: '',
    workOrder: '',
    operationDate: today,
    operationStartTime: '',
    whatsappReceivedTime: '',
    assignmentDate: today,
    assignmentTime: '',
    reportIssue: '',
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    customValues: {},
  };
}

export const ActiveTemplateInspectionView: React.FC<
  ActiveTemplateInspectionViewProps
> = ({
  templateTab,
  templateSchema,
  onUpdateTemplateSchema,
  alertSettings,
  operatorProfile,
  isDarkMode,
  isOnline,
  lowSpecMode,
  activeAccentColor,
  onOpenUserRegistration,
  onRemoveTab,
  onSwitchToWorkspace,
  isPinnedPrimary = false,
  onTogglePinPrimary,
  onNotify,
}) => {
  const { language, isRtl, t } = useLanguage();
  const isEn = language === 'en';
  const copy = (arabic: string, english: string) =>
    localizeActiveTemplateCopy(arabic, english, isEn);
  const tpl = templateTab.template;

  // Independent storage key per template workspace
  const storageKey = `balaghat_tpl_workspace_${templateTab.id}`;
  const [reports, setReports] = useState<ReportRecord[]>(() => {
    try {
      const raw = localStorage.getItem(`${storageKey}_reports`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const hydratedTabIdRef = React.useRef<string>('');

  // Reload reports cleanly if switching directly from one template tab to another or on external restore
  useEffect(() => {
    let cancelled = false;
    hydratedTabIdRef.current = '';

    const loadSyncFromLocalStorage = (): ReportRecord[] => {
      try {
        const raw = localStorage.getItem(`balaghat_tpl_workspace_${templateTab.id}_reports`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return normalizeReportRecords(parsed);
        }
      } catch {
        // ignore
      }
      return [];
    };

    const reloadAllSources = async () => {
      const lsReports = loadSyncFromLocalStorage();
      if (lsReports.length > 0) {
        setReports(lsReports);
      }
      const idbFallback = normalizeReportRecords(
        await readTemplateReportsResilient<ReportRecord>(templateTab.id)
      );
      if (cancelled) return;
      if (idbFallback.length > lsReports.length) {
        setReports(idbFallback);
      } else if (lsReports.length === 0) {
        setReports(idbFallback);
      }
      hydratedTabIdRef.current = templateTab.id;
    };

    void reloadAllSources();

    const handleRestored = (e: Event) => {
      const custom = e as CustomEvent<{ tabId?: string }>;
      if (!custom.detail?.tabId || custom.detail.tabId === templateTab.id) {
        void reloadAllSources();
      }
    };
    window.addEventListener('balaghat:template-reports-restored', handleRestored);
    return () => {
      cancelled = true;
      window.removeEventListener('balaghat:template-reports-restored', handleRestored);
    };
  }, [templateTab.id]);

  useEffect(() => {
    if (hydratedTabIdRef.current !== templateTab.id) return;
    writeTemplateReportsResilient(templateTab.id, reports);
    if (!isOnline) {
      setDirtyWorkspaceSnapshot(true);
    }
    try {
      window.dispatchEvent(
        new CustomEvent('balaghat:template-reports-updated', {
          detail: { tabId: templateTab.id },
        })
      );
    } catch {
      // ignore dispatch errors
    }
  }, [reports, storageKey, templateTab.id, isOnline]);

  const customColumns = templateSchema.customColumns;
  const columnOrder = templateSchema.columnOrder;
  const columnTitles = templateSchema.columnTitles;
  const hiddenColumns = templateSchema.hiddenColumns;
  const columnWidths = templateSchema.columnWidths;
  const excelStyleConfig = templateSchema.excelStyle;
  const templateExcelFilename =
    templateSchema.excelFilename || `${templateTab.name || tpl.name || 'قالب'}.xlsx`;

  const isFlowmeterActive = useMemo(
    () =>
      isFlowmeterTemplate({
        programName: templateTab.name,
        templateName: tpl.name,
        category: tpl.category,
        columnTitles,
        customColumns,
      }),
    [templateTab.name, tpl.name, tpl.category, columnTitles, customColumns]
  );

  const formModel = useMemo(
    () =>
      resolveDynamicFormModel({
        programName: templateTab.name,
        templateName: tpl.name,
        templateCategory: tpl.category,
        columnTitles,
        customColumns,
        hiddenColumns,
      }),
    [templateTab.name, tpl.name, tpl.category, columnTitles, customColumns, hiddenColumns]
  );

  const [draft, setDraft] = useState<ReportDraft>(makeInitialTemplateDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [assignDateManual, setAssignDateManual] = useState<boolean>(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [pendingDelaySubmission, setPendingDelaySubmission] = useState<{
    draftSnapshot: ReportDraft;
    delayMinutes: number;
    threshold: number;
  } | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>(
    () => extractMonthYear(getTodayDDMMYYYY()) || '12-2026'
  );
  const [showAllMonths, setShowAllMonths] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [quickFilterMode, setQuickFilterMode] =
    useState<DailySummaryFocusMode>('all');
  const [contractorFilter, setContractorFilter] = useState<string>('ALL');
  const [selectedContractors, setSelectedContractors] = useState<string[]>([]);
  const [reportTypeFilter, setReportTypeFilter] = useState<string>('ALL');
  const [delayStatusFilter, setDelayStatusFilter] =
    useState<DelayStatusFilter>('all');
  const [reportDateFrom, setReportDateFrom] = useState<string>('');
  const [reportDateTo, setReportDateTo] = useState<string>('');
  const [minDelayMinutes, setMinDelayMinutes] = useState<number>(0);
  const [maxDelayMinutes, setMaxDelayMinutes] = useState<number | null>(null);
  const [exportMode, setExportMode] =
    useState<ExportGroupingMode>('selected_month');
  const [highlightedReportId, setHighlightedReportId] = useState<string | null>(
    null
  );

  const [customColumnsModalOpen, setCustomColumnsModalOpen] = useState(false);
  const [deleteContractorModalOpen, setDeleteContractorModalOpen] =
    useState(false);
  const [selectedContractorToDelete, setSelectedContractorToDelete] =
    useState('');
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [pdfPreviewFormat, setPdfPreviewFormat] =
    useState<PrintPdfExportFormat>('detailed');
  const [pdfCardsRecords, setPdfCardsRecords] = useState<ReportRecord[] | null>(
    null
  );
  const [pdfFilterContext, setPdfFilterContext] = useState<
    PdfCardsFilterContext | undefined
  >(undefined);
  const [pdfAutoPrintTrigger, setPdfAutoPrintTrigger] = useState<number>(0);
  const [whatsAppModalOpen, setWhatsAppModalOpen] = useState(false);
  const [shareModalIntent, setShareModalIntent] = useState<
    'whatsapp' | 'excel_share'
  >('whatsapp');
  const [shareExportFormat, setShareExportFormat] = useState<
    'detailed' | 'summary'
  >('detailed');
  const [whatsAppPhone, setWhatsAppPhone] = useState('');
  const [whatsAppMessage, setWhatsAppMessage] = useState('');
  const [whatsAppNotice, setWhatsAppNotice] = useState<string | null>(null);
  const [preparedMonthBlobState, setPreparedMonthBlobState] = useState<{
    format: 'detailed' | 'summary';
    blob: Blob;
  } | null>(null);
  const [pendingSaveFileRequest, setPendingSaveFileRequest] =
    useState<PendingSaveFileRequest | null>(null);
  const [pendingImportReview, setPendingImportReview] = useState<{
    fileName: string;
    reviewRows: ExcelImportRowReview[];
    newCustomColumns: CustomColumn[];
    skippedBlankRows: number;
    imageSyncWarnings?: string[];
  } | null>(null);
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [lastBulkEditSnapshot, setLastBulkEditSnapshot] =
    useState<BulkEditSnapshot | null>(null);

  const isGazalaActive = useMemo(
    () =>
      isGazalaWaterDistributionTemplate({
        templateId: tpl.id || templateTab.id,
        programName: templateTab.name,
        templateName: tpl.name,
      }),
    [tpl.id, templateTab.id, templateTab.name, tpl.name]
  );

  const [managedLocationsRevision, setManagedLocationsRevision] = useState(0);
  const [sharedFlowmeterGroups, setSharedFlowmeterGroups] = useState<FlowmeterGroupMap>(() =>
    loadFlowmeterSharedGroups(tpl.id || templateTab.id || AL_GHAZALAH_TEMPLATE_ID)
  );

  useEffect(() => {
    setSharedFlowmeterGroups(
      loadFlowmeterSharedGroups(tpl.id || templateTab.id || AL_GHAZALAH_TEMPLATE_ID)
    );
  }, [tpl.id, templateTab.id]);

  const handleAddKnownLocation = (newLoc: string) => {
    const clean = newLoc.replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const targetTplId = tpl.id || (isGazalaActive ? AL_GHAZALAH_TEMPLATE_ID : templateTab.id);
    addManagedFlowmeterLocation(
      targetTplId,
      clean,
      isGazalaActive ? GAZALA_WATER_LOCATIONS : []
    );
    setManagedLocationsRevision((v) => v + 1);
    setDraft((prev) => ({ ...prev, location: clean }));
    onNotify?.('success', copy(`تمت إضافة "${clean}" إلى قائمة المواقع المعتمدة.`, `Added "${clean}" to the approved locations.`));
  };

  const handleChangeSharedFlowmeterGroup = (location: string, meterGroupId: string) => {
    const cleanLocKey = location.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!cleanLocKey) return;
    const targetTplId = tpl.id || templateTab.id || AL_GHAZALAH_TEMPLATE_ID;
    setSharedFlowmeterGroups((prev) => {
      const next = { ...prev };
      const trimmedId = meterGroupId.trim();
      if (trimmedId) {
        next[cleanLocKey] = trimmedId;
      } else {
        delete next[cleanLocKey];
      }
      return saveFlowmeterSharedGroups(targetTplId, next);
    });
  };

  const knownLocations = useMemo(() => {
    void managedLocationsRevision;
    const set = new Set<string>();
    if (isGazalaActive) {
      GAZALA_WATER_LOCATIONS.forEach((loc) => set.add(loc));
      loadManagedFlowmeterLocations(tpl.id || AL_GHAZALAH_TEMPLATE_ID).forEach((loc) => {
        if (loc.trim()) set.add(loc.trim());
      });
    } else if (isFlowmeterActive) {
      loadManagedFlowmeterLocations(tpl.id || templateTab.id).forEach((loc) => {
        if (loc.trim()) set.add(loc.trim());
      });
    } else if (!Array.isArray(tpl.sampleRows) || tpl.sampleRows.length === 0) {
      DEFAULT_LOCATIONS.forEach((loc) => set.add(loc));
    }

    if (Array.isArray(tpl.sampleRows)) {
      for (const sample of tpl.sampleRows) {
        if (sample && typeof sample === 'object') {
          const rec = sample as Record<string, unknown>;
          const directLoc =
            (typeof rec.location === 'string' ? rec.location : '') ||
            (typeof rec['الموقع'] === 'string' ? rec['الموقع'] : '') ||
            (typeof rec['المدينة'] === 'string' ? rec['المدينة'] : '') ||
            (typeof rec['القرية'] === 'string' ? rec['القرية'] : '') ||
            (typeof rec['المدينة / القرية'] === 'string' ? rec['المدينة / القرية'] : '') ||
            (typeof rec['اسم المدينة/ قرية'] === 'string' ? rec['اسم المدينة/ قرية'] : '');
          if (directLoc.trim()) set.add(directLoc.trim());
        }
      }
    }
    for (const r of reports) {
      if (r.location?.trim()) set.add(r.location.trim());
    }
    return Array.from(set);
  }, [reports, isFlowmeterActive, isGazalaActive, tpl.id, templateTab.id, tpl.sampleRows, managedLocationsRevision]);

  const { knownReportIssues, knownAssignmentIssues } = useMemo(
    () => ({
      knownReportIssues: extractUniqueIssueSuggestions(reports, 'reportIssue'),
      knownAssignmentIssues: extractUniqueIssueSuggestions(
        reports,
        'assignmentIssue'
      ),
    }),
    [reports]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>([
      extractMonthYear(getTodayDDMMYYYY()) || '12-2026',
    ]);
    for (const r of reports) {
      if (r.monthYear) set.add(r.monthYear);
    }
    return sortMonthYearsDesc(Array.from(set));
  }, [reports]);

  const monthCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of reports) {
      if (r.monthYear) {
        counts[r.monthYear] = (counts[r.monthYear] ?? 0) + 1;
      }
    }
    return counts;
  }, [reports]);

  const availableContractors = useMemo(() => {
    const set = new Set<string>(DEFAULT_CONTRACTORS);
    for (const r of reports) {
      const c = r.contractor?.trim();
      if (c) set.add(c);
    }
    return Array.from(set);
  }, [reports]);

  // نوع البلاغ: الخمسة الثابتة فقط في كل قائمة، لا تُستخرج أنواع إضافية
  // من البلاغات المسجلة.
  const availableReportTypes = useMemo(() => [...DEFAULT_REPORT_TYPES], []);

  const todayDDMMYYYY = getTodayDDMMYYYY();
  const todayISO = getLocalDateISO();

  const todayReportsCount = useMemo(
    () =>
      reports.filter((r) => isReportRegisteredOnDate(r, todayDDMMYYYY, todayISO))
        .length,
    [reports, todayDDMMYYYY, todayISO]
  );

  const delayedReportsCount = useMemo(() => {
    const threshold = alertSettings.maxDelayMinutesThreshold || 15;
    return reports.filter((r) => (r.assignmentDelayMinutes || 0) > threshold)
      .length;
  }, [reports, alertSettings.maxDelayMinutesThreshold]);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredReports = useMemo(() => {
    const threshold = alertSettings.maxDelayMinutesThreshold || 15;
    const attributeOptions = {
      contractor: contractorFilter,
      contractors: selectedContractors,
      reportType: reportTypeFilter,
      delayStatus: delayStatusFilter,
      maxDelayThreshold: threshold,
      minDelayMinutes: minDelayMinutes > 0 ? minDelayMinutes : null,
      maxDelayMinutes: maxDelayMinutes !== null ? maxDelayMinutes : null,
      dateFrom: reportDateFrom,
      dateTo: reportDateTo,
    };

    if (quickFilterMode === 'today') {
      const q = deferredSearchQuery.trim().toLowerCase();
      return reports.filter((r) => {
        if (!isReportRegisteredOnDate(r, todayDDMMYYYY, todayISO)) return false;
        if (!matchesReportAttributes(r, attributeOptions)) return false;
        if (!q) return true;
        return (
          r.workOrder.toLowerCase().includes(q) ||
          r.location.toLowerCase().includes(q) ||
          r.contractor.toLowerCase().includes(q) ||
          r.reportType.toLowerCase().includes(q) ||
          r.operationDate.toLowerCase().includes(q)
        );
      });
    }
    if (quickFilterMode === 'delayed') {
      const q = deferredSearchQuery.trim().toLowerCase();
      return reports.filter((r) => {
        if (r.assignmentDelayMinutes <= threshold) return false;
        if (!matchesReportAttributes(r, attributeOptions)) return false;
        if (!q) return true;
        return (
          r.workOrder.toLowerCase().includes(q) ||
          r.location.toLowerCase().includes(q) ||
          r.contractor.toLowerCase().includes(q) ||
          r.reportType.toLowerCase().includes(q) ||
          r.operationDate.toLowerCase().includes(q)
        );
      });
    }
    return filterReports(
      reports,
      showAllMonths ? 'ALL' : selectedMonth,
      deferredSearchQuery,
      attributeOptions
    );
  }, [
    reports,
    selectedMonth,
    showAllMonths,
    deferredSearchQuery,
    quickFilterMode,
    contractorFilter,
    selectedContractors,
    reportTypeFilter,
    delayStatusFilter,
    minDelayMinutes,
    maxDelayMinutes,
    reportDateFrom,
    reportDateTo,
    todayDDMMYYYY,
    todayISO,
    alertSettings.maxDelayMinutesThreshold,
  ]);

  const selectedMonthReports = useMemo(
    () => reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(selectedMonth)),
    [reports, selectedMonth]
  );

  const flowmeterCarryResult = useMemo(
    () =>
      isFlowmeterActive
        ? applyFlowmeterCarryForward(filteredReports, customColumns, sharedFlowmeterGroups)
        : null,
    [isFlowmeterActive, filteredReports, customColumns, sharedFlowmeterGroups]
  );

  const [showFlowmeterMatrix, setShowFlowmeterMatrix] = useState(false);

  const flowmeterMatrix = useMemo(
    () =>
      isFlowmeterActive
        ? buildFlowmeterMonthlyMatrix({
            records: filteredReports,
            locations: isGazalaActive ? knownLocations : knownLocations,
            customColumns,
            monthYear: showAllMonths ? undefined : selectedMonth,
            sharedGroups: sharedFlowmeterGroups,
          })
        : null,
    [
      isFlowmeterActive,
      isGazalaActive,
      filteredReports,
      knownLocations,
      customColumns,
      showAllMonths,
      selectedMonth,
      sharedFlowmeterGroups,
    ]
  );

  // مؤشرات القالب نفسه (مستقلة تماماً عن مؤشرات «لوحة البلاغات»):
  // إجمالي الكمية / عدد المواقع / تنبيهات (بعد < قبل) / أيام الترحيل التلقائي
  const isDailyPumpingActive = useMemo(
    () =>
      isDailyPumpingTemplate({
        programName: templateTab.name,
        templateName: tpl.name,
      }),
    [templateTab.name, tpl.name]
  );

  const templateKpiCards = useMemo(() => {
    if (!isFlowmeterActive) return undefined;
    const matrix = flowmeterMatrix;
    let negativeWarningsCount = 0;
    let carriedForwardCount = 0;
    if (matrix) {
      for (const cellsByDate of Object.values(matrix.cells)) {
        for (const cell of Object.values(cellsByDate)) {
          if (cell.isNegativeDelta) negativeWarningsCount += 1;
          if (cell.isCarriedForward && !cell.recordIds?.length) carriedForwardCount += 1;
        }
      }
    }
    return buildPumpingKpiCards(isDailyPumpingActive ? 'daily_pumping' : 'pumping', {
      totalQuantity: matrix?.grandTotal ?? 0,
      locationsCount: matrix?.locations.length ?? 0,
      negativeWarningsCount,
      carriedForwardCount,
    });
  }, [isFlowmeterActive, isDailyPumpingActive, flowmeterMatrix]);

  const handleInlineMatrixReadingCommit = (
    loc: string,
    date: string,
    rawVal: string,
    existingRecordIds?: string[]
  ) => {
    const trimmed = rawVal.trim();
    if (trimmed !== '' && parseNumericReading(trimmed) === null) {
      onNotify?.('error', copy('يرجى إدخال قيمة رقمية صالحة لقراءة الفولوميتر.', 'Enter a valid numeric meter reading.'));
      return;
    }
    const opName = operatorProfile.name?.trim() || 'مستخدم القالب';
    const opPhone = operatorProfile.phone?.trim() || '';
    const targetId = existingRecordIds && existingRecordIds.length > 0
      ? existingRecordIds[existingRecordIds.length - 1]
      : null;

    const prevPreview = previewFlowmeterDraftDelta(
      {
        operationDate: date,
        location: loc,
        customValues: { [FLOWMETER_READING_CUSTOM_KEY]: trimmed },
        reportIssue: '',
        beforeImageDataUrl: '',
      },
      reports,
      targetId,
      customColumns,
      sharedFlowmeterGroups
    );
    if (prevPreview.isNegativeWarning) {
      onNotify?.(
        'error',
        copy(
          `تنبيه: القراءة المدخلة (${prevPreview.currentReading}) أقل من آخر قراءة لنفس الفولوميتر (${prevPreview.previousReading}) في "${loc}" (الكمية: ${prevPreview.expectedQuantity}).`,
          `Warning: The current reading (${prevPreview.currentReading}) is lower than the previous meter reading (${prevPreview.previousReading}) at "${loc}" (quantity: ${prevPreview.expectedQuantity}).`
        )
      );
    }

    if (targetId) {
      setReports((prev) =>
        prev.map((rec) => {
          if (rec.id !== targetId) return rec;
          const nextCustom = {
            ...(rec.customValues || {}),
            [FLOWMETER_READING_CUSTOM_KEY]: trimmed,
          };
            return bindRecordToAccount(
              {
                ...rec,
                customValues: nextCustom,
                updatedAt: getDashboardClockNow().toISOString(),
            },
            { operatorName: opName, operatorPhone: opPhone },
            { isUpdate: true }
          );
        })
      );
      return;
    }

    if (trimmed === '') return;

    const nowIso = getDashboardClockNow().toISOString();
    const monthYear = extractMonthYear(date) || selectedMonth;
    const newRec = bindRecordToAccount(
      {
        id: `tpl-rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        contractor: 'الخريف',
        reportType: 'قراءة الفولوميتر',
        location: loc,
        workOrder: `FM-${date.replace(/-/g, '')}-${reports.length + 1}`,
        operationDate: date,
        operationStartTime: '08:00',
        whatsappReceivedTime: '',
        assignmentDate: date,
        assignmentTime: '08:00',
        reportIssue: '',
        assignmentDelayMinutes: 0,
        assignmentIssue: '',
        beforeImageDataUrl: '',
        beforeImageName: '',
        afterImageDataUrl: '',
        afterImageName: '',
        customValues: {
          [FLOWMETER_READING_CUSTOM_KEY]: trimmed,
          ...(sharedFlowmeterGroups[loc.replace(/\s+/g, ' ').trim().toLowerCase()]
            ? {
                [FLOWMETER_METER_ID_CUSTOM_KEY]:
                  sharedFlowmeterGroups[loc.replace(/\s+/g, ' ').trim().toLowerCase()],
              }
            : {}),
        },
        monthYear,
        createdAt: nowIso,
        updatedAt: nowIso,
        programName: templateTab.name,
      } as ReportRecord,
      { operatorName: opName, operatorPhone: opPhone }
    );
    setReports((prev) => [...prev, newRec]);
  };

  const shareExcelFilename = useMemo(
    () =>
      buildMonthExcelFilename(
        templateExcelFilename,
        shareExportFormat === 'summary'
          ? `${selectedMonth}_مختصر_9_اعمدة`
          : selectedMonth
      ),
    [templateExcelFilename, selectedMonth, shareExportFormat]
  );

  const liveDuplicateWorkOrder = useMemo(
    () => findDuplicateWorkOrder(draft.workOrder, reports, editingId) || null,
    [draft.workOrder, reports, editingId]
  );

  const handleDraftChange = (
    patch: Partial<ReportDraft>,
    isManualAssignDate?: boolean
  ) => {
    if (isManualAssignDate) setAssignDateManual(true);
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      if (
        patch.operationDate !== undefined &&
        !assignDateManual &&
        patch.assignmentDate === undefined
      ) {
        next.assignmentDate = patch.operationDate;
      }
      return next;
    });
    if (validationErrors.length > 0) setValidationErrors([]);
  };

  const handleReset = () => {
    setEditingId(null);
    setAssignDateManual(false);
    setValidationErrors([]);
    setDraft(makeInitialTemplateDraft());
  };

  const commitReportSubmission = (resolvedDraft: ReportDraft) => {
    if (isFlowmeterActive) {
      const preview = previewFlowmeterDraftDelta(
        resolvedDraft,
        reports,
        editingId,
        customColumns,
        sharedFlowmeterGroups
      );
      if (preview.isNegativeWarning) {
        const warnMsg = isEn
          ? `Warning: Current reading (${preview.currentReading}) is lower than latest meter reading (${preview.previousReading}) at "${resolvedDraft.location}". Daily quantity is negative (${preview.expectedQuantity}).`
          : `تنبيه نقص العداد: القراءة المدخلة (${preview.currentReading}) أقل من آخر قراءة لنفس الفلوميتر (${preview.previousReading}) في موقع "${resolvedDraft.location}" (الكمية المستهلكة: ${preview.expectedQuantity}).`;
        onNotify?.('error', warnMsg);
      }
    }
    const delayMins =
      calculateAssignmentMinutes(
        resolvedDraft.operationDate,
        resolvedDraft.operationStartTime,
        resolvedDraft.assignmentDate,
        resolvedDraft.assignmentTime
      ) ?? 0;
    const monthYear = extractMonthYear(resolvedDraft.operationDate);
    const opName = operatorProfile.name?.trim() || 'مستخدم القالب';
    const opPhone = operatorProfile.phone?.trim() || '';

    if (editingId) {
      const oldRec = reports.find((rec) => rec.id === editingId);
      const updatedRec = bindRecordToAccount(
        {
          ...(oldRec || ({} as ReportRecord)),
          ...resolvedDraft,
          id: editingId,
          workOrder: resolvedDraft.workOrder.trim(),
          assignmentIssue: resolvedDraft.assignmentIssue.trim(),
          assignmentDelayMinutes: delayMins,
          monthYear,
          updatedAt: getDashboardClockNow().toISOString(),
          programName: templateTab.name,
        } as ReportRecord,
        { operatorName: opName, operatorPhone: opPhone },
        { isUpdate: true }
      );
      setReports((prev) =>
        prev.map((rec) => (rec.id === editingId ? updatedRec : rec))
      );
      onNotify?.(
        'success',
        copy(`تم تحديث السجل (${updatedRec.workOrder}) في قالب "${templateTab.name}".`, `Updated record (${updatedRec.workOrder}) in template "${templateTab.name}".`)
      );
      // Delay tones pruned (community sounds only).
    } else {
      const nowIso = getDashboardClockNow().toISOString();
      const newRecord = bindRecordToAccount(
        {
          id: `tpl-rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          contractor: resolvedDraft.contractor.trim(),
          reportType: resolvedDraft.reportType.trim(),
          location: resolvedDraft.location.trim(),
          workOrder: resolvedDraft.workOrder.trim(),
          operationDate: resolvedDraft.operationDate.trim(),
          operationStartTime: resolvedDraft.operationStartTime.trim(),
          whatsappReceivedTime: resolvedDraft.whatsappReceivedTime.trim(),
          assignmentDate: resolvedDraft.assignmentDate.trim(),
          assignmentTime: resolvedDraft.assignmentTime.trim(),
          reportIssue: resolvedDraft.reportIssue.trim(),
          assignmentDelayMinutes: delayMins,
          assignmentIssue: resolvedDraft.assignmentIssue.trim(),
          beforeImageDataUrl: resolvedDraft.beforeImageDataUrl,
          beforeImageName: resolvedDraft.beforeImageName,
          afterImageDataUrl: resolvedDraft.afterImageDataUrl,
          afterImageName: resolvedDraft.afterImageName,
          customValues: resolvedDraft.customValues || {},
          monthYear,
          createdAt: nowIso,
          updatedAt: nowIso,
          programName: templateTab.name,
        } as ReportRecord,
        { operatorName: opName, operatorPhone: opPhone }
      );
      const dedupeCls = classifyIncomingReport(reports, newRecord);
      if (dedupeCls.action === 'skip_exact_duplicate') {
        setValidationErrors([
          localizeActiveTemplateValidationMessage(
            'هذا السجل مسجل ومطابق تماماً في المحتوى والتاريخ بالفعل (تم منع التكرار تلقائياً).',
            isEn
          ),
        ]);
        return;
      }
      setReports((prev) => [...prev, newRecord]);
      void sendTelemetryAction({
        actionType: 'template_record_added',
        actionSummary: `إضافة سجل في قالب (${templateTab.name}): ${newRecord.workOrder}`,
        workOrder: newRecord.workOrder,
        operatorName: opName,
        operatorPhone: opPhone,
      });
      onNotify?.(
        'success',
        copy(`تم حفظ السجل (${newRecord.workOrder}) في قالب "${templateTab.name}".`, `Saved record (${newRecord.workOrder}) in template "${templateTab.name}".`)
      );
      // Delay tones pruned (community sounds only).
    }

    if (monthYear) setSelectedMonth(monthYear);
    handleReset();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const preparedDraft = prepareDraftForDynamicSubmit(
      draft,
      formModel,
      reports.length,
      isGazalaActive ? knownLocations : undefined
    );
    const errs =
      formModel.mode === 'complaints'
        ? validateReportDraft(preparedDraft, {
            flexibleWorkOrder: true,
            columnTitles,
          })
        : validateDynamicTemplateDraft(preparedDraft, formModel, {
            columnTitles,
            allowedFlowmeterLocations: isGazalaActive ? knownLocations : undefined,
            requireAllowedFlowmeterLocation: isGazalaActive,
          });
    const shouldCheckDuplicateWo =
      !isFlowmeterActive && formModel.isCoreVisible('أمر العمل \\ العملية');
    const duplicateRec = shouldCheckDuplicateWo
      ? findDuplicateWorkOrder(preparedDraft.workOrder, reports, editingId)
      : undefined;
    if (duplicateRec) {
      const workOrderTitle = columnTitles?.['أمر العمل \\ العملية'] || 'أمر العمل';
      errs.push(
        `${workOrderTitle} (${preparedDraft.workOrder.trim()}) مسجل مسبقاً في هذا القالب (${duplicateRec.location} · ${duplicateRec.operationDate}).`,
      );
    }
    if (!editingId && !duplicateRec && errs.length === 0) {
      const cls = classifyIncomingReport(reports, {
        ...preparedDraft,
        monthYear: extractMonthYear(preparedDraft.operationDate),
      } as unknown as Record<string, unknown>);
      if (cls.action === 'skip_exact_duplicate') {
        errs.push(localizeActiveTemplateValidationMessage('تم رصد سجل مطابق تماماً في البيانات والتاريخ — تم منعه لمنع التكرار.', isEn));
      }
    }
    if (errs.length > 0) {
      const localizedErrors = errs.map((message) =>
        localizeActiveTemplateValidationMessage(message, isEn)
      );
      setValidationErrors(localizedErrors);
      onNotify?.('error', localizedErrors[0]);
      return;
    }

    // NOTE: 'التسجيل&للاسناد' is computed and never in visibleCoreKeys.
    const requiresDelayPrompt =
      !isFlowmeterActive &&
      formModel.isCoreVisible('مشكلة الإسناد') &&
      formModel.isCoreVisible('وقت إسناد العملية');
    if (requiresDelayPrompt) {
      const delayLimit = Math.min(
        15,
        alertSettings.maxDelayMinutesThreshold > 0
          ? alertSettings.maxDelayMinutesThreshold
          : 15
      );
      const delayReq = getDelayReasonRequirement(preparedDraft, delayLimit);
      if (delayReq.required && delayReq.delayMinutes !== null) {
        setPendingDelaySubmission({
          draftSnapshot: preparedDraft,
          delayMinutes: delayReq.delayMinutes,
          threshold: delayReq.threshold,
        });
        return;
      }
    }

    commitReportSubmission(preparedDraft);
  };

  const handleEditRecord = (rec: ReportRecord) => {
    setEditingId(rec.id);
    setAssignDateManual(true);
    setValidationErrors([]);
    setDraft({
      contractor: rec.contractor,
      reportType: rec.reportType,
      location: rec.location,
      workOrder: rec.workOrder,
      operationDate: rec.operationDate,
      operationStartTime: rec.operationStartTime,
      whatsappReceivedTime: rec.whatsappReceivedTime,
      assignmentDate: rec.assignmentDate,
      assignmentTime: rec.assignmentTime,
      reportIssue: rec.reportIssue,
      assignmentIssue: rec.assignmentIssue,
      beforeImageDataUrl: rec.beforeImageDataUrl,
      beforeImageName: rec.beforeImageName,
      afterImageDataUrl: rec.afterImageDataUrl,
      afterImageName: rec.afterImageName,
      customValues: rec.customValues || {},
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleViewDuplicateRecord = (rec: ReportRecord) => {
    setShowAllMonths(false);
    setSelectedMonth(rec.monthYear);
    setQuickFilterMode('all');
    setSearchQuery('');
    setHighlightedReportId(rec.id);
    handleReset();
    window.setTimeout(() => {
      document
        .getElementById(`report-row-${rec.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  };

  const recordDeletedIds = (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      const raw = localStorage.getItem('balaghat_deleted_report_ids_v1');
      const existing: string[] = raw ? JSON.parse(raw) : [];
      const merged = Array.from(new Set([...(Array.isArray(existing) ? existing : []), ...ids])).slice(-2000);
      localStorage.setItem('balaghat_deleted_report_ids_v1', JSON.stringify(merged));
    } catch {
      // ignore storage errors
    }
  };

  const handleDeleteRecord = (rec: ReportRecord) => {
    recordDeletedIds([rec.id]);
    setReports((prev) => prev.filter((item) => item.id !== rec.id));
    if (editingId === rec.id) handleReset();
    onNotify?.('success', copy(`تم حذف السجل (${rec.workOrder || rec.id}) من القالب.`, `Deleted record (${rec.workOrder || rec.id}) from the template.`));
  };

  const handleBulkDeleteReports = (targetRecords: ReportRecord[]) => {
    if (!targetRecords || targetRecords.length === 0) return;
    const ids = targetRecords.map((r) => r.id);
    recordDeletedIds(ids);
    const idSet = new Set(ids);
    setReports((prev) => prev.filter((item) => !idSet.has(item.id)));
    if (editingId && idSet.has(editingId)) handleReset();
    onNotify?.('success', copy(`تم حذف ${targetRecords.length} سجل محدد من القالب.`, `Deleted ${targetRecords.length} selected record(s) from the template.`));
  };

  const handleBulkUpdateTemplateReports = (
    updatedRecords: ReportRecord[],
    snapshot: BulkEditSnapshot
  ) => {
    if (!updatedRecords || updatedRecords.length === 0) return;
    const updatedMap = new Map(updatedRecords.map((r) => [r.id, r]));
    const opName = operatorProfile.name?.trim() || 'مستخدم القالب';
    const opPhone = operatorProfile.phone?.trim() || '';

    setReports((prev) =>
      prev.map((rec) => {
        const replacement = updatedMap.get(rec.id);
        return replacement
          ? bindRecordToAccount(
              replacement,
              { operatorName: opName, operatorPhone: opPhone },
              { isUpdate: true }
            )
          : rec;
      })
    );
    setLastBulkEditSnapshot(snapshot);
    void sendTelemetryAction({
      actionType: 'TEMPLATE_BULK_EDIT',
      actionSummary: `تعديل جماعي في قالب (${templateTab.name}) لحقل "${snapshot.columnLabel}" (${snapshot.affectedCount} صف)`,
      operatorName: opName,
      operatorPhone: opPhone,
    });
    onNotify?.(
      'success',
      copy(`تم تعديل "${snapshot.columnLabel}" لعدد ${snapshot.affectedCount} صف في "${templateTab.name}".`, `Updated "${snapshot.columnLabel}" in ${snapshot.affectedCount} row(s) in "${templateTab.name}".`)
    );
  };

  const handleUndoTemplateBulkEdit = () => {
    if (!lastBulkEditSnapshot) return;
    const { nextReports, restoredCount } = undoBulkEditSnapshot(
      reports,
      lastBulkEditSnapshot
    );
    if (restoredCount > 0) {
      setReports(nextReports);
      onNotify?.(
        'info',
        copy(`تم التراجع عن التعديل الجماعي واستعادة ${restoredCount} صف في "${templateTab.name}".`, `Undid the bulk edit and restored ${restoredCount} row(s) in "${templateTab.name}".`)
      );
    }
    setLastBulkEditSnapshot(null);
  };

  const handleDeleteByContractor = () => {
    const contractor = selectedContractorToDelete.trim();
    if (!contractor) return;
    const targets = reports.filter((r) => r.contractor === contractor);
    recordDeletedIds(targets.map((r) => r.id));
    const count = targets.length;
    setReports((prev) => prev.filter((r) => r.contractor !== contractor));
    setDeleteContractorModalOpen(false);
    setSelectedContractorToDelete('');
    onNotify?.('success', copy(`تم حذف ${count} سجل لـ "${contractor}" من القالب.`, `Deleted ${count} record(s) for "${contractor}" from the template.`));
  };

  const handleExportExcel = async (filters?: ReportExcelFilters) => {
    const exportRecords = filters ? filterReportsForExcel(reports, filters) : reports;
    const baseName = templateExcelFilename.replace(/\.xlsx$/i, '');
    const suffix =
      exportMode === 'selected_month'
        ? selectedMonth
        : exportMode === 'all_by_month'
        ? 'شهر_بشهر'
        : exportMode === 'by_week'
        ? 'اسبوع_باسبوع'
        : exportMode === 'by_year'
        ? 'سنة_بسنة'
        : 'الكل';
    const defaultFilename =
      exportMode === 'selected_month'
        ? `${baseName}_${suffix}${filters ? '_مصفّى' : ''}.xlsx`
        : historicalReportFilename(exportRecords);

    setPendingSaveFileRequest({
      title: filters
        ? copy(`حفظ ملف تصدير "${templateTab.name}" المصفّى (.xlsx)`, `Save filtered export for "${templateTab.name}" (.xlsx)`)
        : copy(`حفظ ملف تصدير "${templateTab.name}" (.xlsx)`, `Save export for "${templateTab.name}" (.xlsx)`),
      defaultFilename,
      extension: 'xlsx',
      onConfirm: async (finalFilename) => {
        const blob = await exportReportsToExcelBlob(exportRecords, customColumns, {
          mode: exportMode,
          selectedMonth,
          exportFormat: 'detailed',
          columnOrder,
          columnTitles,
          hiddenColumns,
          columnWidths,
          styleConfig: excelStyleConfig,
          activeAccentColor,
          language,
          programName: templateTab.name,
          flowmeterLocations: isGazalaActive ? knownLocations : undefined,
          sharedFlowmeterGroups: isFlowmeterActive ? sharedFlowmeterGroups : undefined,
          maxDelayThreshold: alertSettings.maxDelayMinutesThreshold || 15,
        });
        triggerBlobDownload(blob, finalFilename);
        onNotify?.('success', copy(`تم تصدير "${finalFilename}" بنجاح.`, `Exported "${finalFilename}" successfully.`));
      },
    });
  };

  const handleExportSummaryMonth = async () => {
    const baseName = templateExcelFilename.replace(/\.xlsx$/i, '');
    const defaultFilename = `${baseName}_${selectedMonth}_مختصر_9_اعمدة.xlsx`;

    setPendingSaveFileRequest({
      title: copy(`حفظ التقرير المختصر "${templateTab.name}" (.xlsx)`, `Save summary report for "${templateTab.name}" (.xlsx)`),
      defaultFilename,
      extension: 'xlsx',
      onConfirm: async (finalFilename) => {
        const blob = await exportReportsToExcelBlob(reports, customColumns, {
          mode: 'selected_month',
          selectedMonth,
          exportFormat: 'summary',
          columnOrder,
          columnTitles,
          hiddenColumns,
          columnWidths,
          styleConfig: excelStyleConfig,
          activeAccentColor,
          language,
          programName: templateTab.name,
          maxDelayThreshold: alertSettings.maxDelayMinutesThreshold || 15,
        });
        triggerBlobDownload(blob, finalFilename);
        onNotify?.('success', copy(`تم تصدير المختصر (${finalFilename}) بنجاح.`, `Exported summary (${finalFilename}) successfully.`));
      },
    });
  };

  const handleExportSingleReport = async (rec: ReportRecord) => {
    try {
      const blob = await exportReportsToExcelBlob([rec], customColumns, {
        mode: 'all_single_sheet',
        exportFormat: 'detailed',
        columnOrder,
        columnTitles,
        hiddenColumns,
        columnWidths,
        styleConfig: excelStyleConfig,
        activeAccentColor,
        language,
        programName: templateTab.name,
        flowmeterLocations: isGazalaActive ? knownLocations : undefined,
        sharedFlowmeterGroups: isFlowmeterActive ? sharedFlowmeterGroups : undefined,
        maxDelayThreshold: alertSettings.maxDelayMinutesThreshold || 15,
      });
      const safeWo = (rec.workOrder || rec.id || 'report').replace(
        /[^\w\u0600-\u06FF-]/g,
        '_'
      );
      const filename = `${templateTab.name}_${safeWo}.xlsx`;
      triggerBlobDownload(blob, filename);
      onNotify?.('success', copy(`تم تصدير السجل (${rec.workOrder}) إلى Excel.`, `Exported record (${rec.workOrder}) to Excel.`));
    } catch {
      onNotify?.('error', copy(`تعذر تصدير السجل (${rec.workOrder}) إلى Excel.`, `Could not export record (${rec.workOrder}) to Excel. Please try again.`));
    }
  };

  const handleBulkExportExcel = async (targetRecords: ReportRecord[]) => {
    if (!targetRecords || targetRecords.length === 0) return;
    try {
      const blob = await exportReportsToExcelBlob(targetRecords, customColumns, {
        mode: 'all_single_sheet',
        exportFormat: 'detailed',
        columnOrder,
        columnTitles,
        hiddenColumns,
        columnWidths,
        styleConfig: excelStyleConfig,
        activeAccentColor,
        language,
        programName: templateTab.name,
        flowmeterLocations: isGazalaActive ? knownLocations : undefined,
        sharedFlowmeterGroups: isFlowmeterActive ? sharedFlowmeterGroups : undefined,
        maxDelayThreshold: alertSettings.maxDelayMinutesThreshold || 15,
      });
      const stamp = new Date().toISOString().slice(0, 10);
      const filename = `${templateTab.name}_محدد_${targetRecords.length}_${stamp}.xlsx`;
      triggerDownloadFromBlob(blob, filename);
      onNotify?.('success', copy(`تم تصدير ${targetRecords.length} سجل محدد إلى Excel.`, `Exported ${targetRecords.length} selected record(s) to Excel.`));
    } catch {
      onNotify?.('error', copy('تعذر تصدير السجلات المحددة إلى Excel.', 'Could not export the selected records to Excel. Please try again.'));
    }
  };

  const buildSelectedMonthExcelBlob = async (
    format: 'detailed' | 'summary' = shareExportFormat
  ): Promise<Blob> => {
    const blob = await exportReportsToExcelBlob(reports, customColumns, {
      mode: 'selected_month',
      selectedMonth,
      exportFormat: format,
      columnOrder,
      columnTitles,
      hiddenColumns,
      columnWidths,
      styleConfig: excelStyleConfig,
      activeAccentColor,
      language,
      programName: templateTab.name,
      flowmeterLocations: isGazalaActive ? knownLocations : undefined,
      sharedFlowmeterGroups: isFlowmeterActive ? sharedFlowmeterGroups : undefined,
      maxDelayThreshold: alertSettings.maxDelayMinutesThreshold || 15,
    });
    setPreparedMonthBlobState({ format, blob });
    return blob;
  };

  const getActiveShareBlob = async (): Promise<Blob> => {
    if (
      preparedMonthBlobState &&
      preparedMonthBlobState.format === shareExportFormat
    ) {
      return preparedMonthBlobState.blob;
    }
    return buildSelectedMonthExcelBlob(shareExportFormat);
  };

  const openShareModal = (intent: 'whatsapp' | 'excel_share') => {
    const targetFilename = buildMonthExcelFilename(
      templateExcelFilename,
      shareExportFormat === 'summary'
        ? `${selectedMonth}_مختصر_9_اعمدة`
        : selectedMonth
    );
    const defaultSummary = buildWhatsAppSummaryMessage({
      selectedMonth,
      monthReports: selectedMonthReports,
      alertSettings,
      excelFilename: targetFilename,
    });
    setShareModalIntent(intent);
    setWhatsAppMessage(defaultSummary);
    setWhatsAppNotice(null);
    setPreparedMonthBlobState(null);
    setWhatsAppModalOpen(true);
    void buildSelectedMonthExcelBlob(shareExportFormat);
  };

  const mergeImportedColumnsIntoTemplate = (incomingCols: CustomColumn[]) => {
    if (!incomingCols || incomingCols.length === 0) return;
    onUpdateTemplateSchema((prev) => {
      const existingIds = new Set(prev.customColumns.map((c) => c.id));
      const existingNames = new Set(prev.customColumns.map((c) => c.name.trim()));
      const toAdd = incomingCols.filter(
        (c) => !existingIds.has(c.id) && !existingNames.has(c.name.trim())
      );
      if (toAdd.length === 0) return prev;
      const nextCustom = [...prev.customColumns, ...toAdd];
      const existingOrder = prev.columnOrder || [];
      const nextOrder = [
        ...existingOrder,
        ...toAdd.map((c) => c.id).filter((id) => !existingOrder.includes(id)),
      ];
      return {
        ...prev,
        customColumns: nextCustom,
        columnOrder: nextOrder,
      };
    });
  };

  const handleImportExcel = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const maxDelayThreshold = Math.min(
        15,
        alertSettings.maxDelayMinutesThreshold > 0
          ? alertSettings.maxDelayMinutesThreshold
          : 15
      );
      const result = await parseExcelWorkbookBuffer(
        buffer,
        customColumns,
        reports,
        {
          requireDelayReason: !isFlowmeterActive,
          maxDelayThreshold,
          templateMode: isFlowmeterActive ? 'flowmeter' : 'flexible',
          programNameHint: templateTab.name,
          columnTitles,
        }
      );

      if (result.reviewRows.length === 0) {
        setImportFeedback({
          type: 'error',
          message: copy(`لم يتم العثور على صفوف بيانات صالحة داخل "${file.name}".`, `No valid data rows were found in "${file.name}".`),
        });
        return;
      }

      if (result.hasIssues) {
        setPendingImportReview({
          fileName: file.name,
          reviewRows: result.reviewRows,
          newCustomColumns: result.newCustomColumns,
          skippedBlankRows: result.skippedRows,
          imageSyncWarnings: result.imageSyncWarnings.map((message) =>
            localizeActiveTemplateImportWarning(message, isEn)
          ),
        });
        return;
      }

      if (result.newCustomColumns.length > 0) {
        mergeImportedColumnsIntoTemplate(result.newCustomColumns);
      }

      const opName = operatorProfile.name?.trim() || 'مستخدم القالب';
      const opPhone = operatorProfile.phone?.trim() || '';
      const stampedRecords = result.records.map((rec) =>
        bindRecordToAccount(
          {
            ...rec,
            updatedAt: getDashboardClockNow().toISOString(),
            programName: templateTab.name,
          },
          { operatorName: opName, operatorPhone: opPhone }
        )
      );
      const importedImagesCount = result.embeddedImagesCount;
      const mergedTpl = mergeRestoredReportsSafely(
        reports,
        stampedRecords,
        [],
        { operatorName: opName, operatorPhone: opPhone }
      );
      setReports(mergedTpl.merged);
      const importedMonthSet = new Set(
        stampedRecords.map((r) => r.monthYear).filter(Boolean)
      );
      if (importedMonthSet.size > 1) setShowAllMonths(true);
      setImportFeedback({
        type: 'success',
        message: copy(
          `تم استيراد ${mergedTpl.addedCount} سجل جديد${mergedTpl.skippedDuplicatesCount > 0 ? ` (منع تكرار ${mergedTpl.skippedDuplicatesCount})` : ''}${importedImagesCount > 0 ? ` مع ${importedImagesCount} صورة مدمجة` : ''} من "${file.name}" إلى قالب "${templateTab.name}" بنجاح.` +
            (result.imageSyncWarnings.length > 0 ? ` · ${result.imageSyncWarnings[0]}` : ''),
          `Imported ${mergedTpl.addedCount} new record(s)${mergedTpl.skippedDuplicatesCount > 0 ? ` (prevented ${mergedTpl.skippedDuplicatesCount} duplicate(s))` : ''}${importedImagesCount > 0 ? ` with ${importedImagesCount} embedded image(s)` : ''} from "${file.name}" into template "${templateTab.name}" successfully.` +
            (result.imageSyncWarnings.length > 0 ? ` · ${localizeActiveTemplateImportWarning(result.imageSyncWarnings[0], true)}` : '')
        ),
      });
    } catch {
      setImportFeedback({
        type: 'error',
        message: copy(`تعذر قراءة ملف الإكسيل "${file.name}".`, `Could not read Excel file "${file.name}". The file may be damaged or in an unsupported format.`),
      });
    }
  };

  const handleConfirmImportReview = (payload: ExcelImportResolutionPayload) => {
    if (!pendingImportReview) return;
    if (pendingImportReview.newCustomColumns.length > 0) {
      mergeImportedColumnsIntoTemplate(pendingImportReview.newCustomColumns);
    }
    const opName = operatorProfile.name?.trim() || 'مستخدم القالب';
    const opPhone = operatorProfile.phone?.trim() || '';

    const updateMap = new Map(
      (payload.recordsToUpdate || []).map((u) => [u.targetId, u.record])
    );
    const updated = reports.map((rec) => {
      const replacement = updateMap.get(rec.id);
      return replacement
        ? bindRecordToAccount(
            {
              ...replacement,
              id: rec.id,
              operatorName: rec.operatorName || undefined,
              operatorPhone: rec.operatorPhone || undefined,
              updatedAt: getDashboardClockNow().toISOString(),
              programName: templateTab.name,
            },
            { operatorName: opName, operatorPhone: opPhone },
            { isUpdate: true }
          )
        : rec;
    });

    const toAddCandidates = (payload.recordsToAdd || []).map((rec) =>
      bindRecordToAccount(
        {
          ...rec,
          updatedAt: getDashboardClockNow().toISOString(),
          programName: templateTab.name,
        },
        { operatorName: opName, operatorPhone: opPhone }
      )
    );
    const mergedReview = mergeRestoredReportsSafely(
      updated,
      toAddCandidates,
      [],
      { operatorName: opName, operatorPhone: opPhone }
    );

    setReports(mergedReview.merged);
    setImportFeedback({
      type: 'success',
      message: copy(`تم اعتماد استيراد "${pendingImportReview.fileName}": إضافة ${mergedReview.addedCount} سجل وتحديث ${payload.recordsToUpdate.length} سجل في القالب.`, `Import "${pendingImportReview.fileName}" applied: added ${mergedReview.addedCount} record(s) and updated ${payload.recordsToUpdate.length} record(s) in the template.`),
    });
    setPendingImportReview(null);
  };

  // Custom column & core column visibility handlers operating strictly on this template's schema
  const handleAddTemplateCustomColumn = (
    rawName: string,
    rawType: CustomColumnType = 'text'
  ): string | undefined => {
    let errorMsg: string | undefined;
    onUpdateTemplateSchema((prev) => {
      const res = mutateSchemaAddCustomColumn(prev, rawName, rawType);
      errorMsg = res.error
        ? localizeActiveTemplateValidationMessage(res.error, isEn)
        : undefined;
      return res.schema;
    });
    return errorMsg;
  };

  const handleRenameTemplateCustomColumn = (
    columnId: string,
    rawName: string
  ): string | undefined => {
    let errorMsg: string | undefined;
    onUpdateTemplateSchema((prev) => {
      const res = mutateSchemaRenameColumn(prev, columnId, rawName);
      errorMsg = res.error
        ? localizeActiveTemplateValidationMessage(res.error, isEn)
        : undefined;
      return res.schema;
    });
    return errorMsg;
  };

  const handleChangeTemplateCustomColumnType = (
    columnId: string,
    rawType: CustomColumnType
  ) => {
    onUpdateTemplateSchema((prev) =>
      mutateSchemaChangeCustomColumnType(prev, columnId, rawType)
    );
  };

  const handleDeleteTemplateCustomColumn = (columnId: string) => {
    onUpdateTemplateSchema((prev) =>
      mutateSchemaDeleteCustomColumn(prev, columnId)
    );
  };

  const handleToggleHideTemplateCoreColumn = (colKey: string) => {
    onUpdateTemplateSchema((prev) =>
      prev.hiddenColumns.includes(colKey)
        ? mutateSchemaRestoreHiddenColumn(prev, colKey)
        : mutateSchemaDeleteAnyColumn(prev, colKey, false)
    );
  };

  const handleRestoreAllTemplateColumns = () => {
    onUpdateTemplateSchema((prev) => mutateSchemaRestoreAllColumns(prev));
  };

  const contractorLabel = columnTitles?.['المقاول'] || 'المقاول';

  return (
    <div
      data-testid={`active-template-workspace-${templateTab.id}`}
      className="space-y-4 sm:space-y-5"
      dir={isRtl ? 'rtl' : 'ltr'}
      lang={language}
    >
      {/* Template Identity & Navigation Ribbon (Matches Workspace Operator Bar + Template Actions) */}
      <div className="glass-surface rounded-2xl px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 transition-colors">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">

          <div className="inline-flex items-center gap-2 rounded-xl border border-sky-500/25 bg-sky-500/10 px-3 py-1.5 min-w-0">
            <Layers className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
              {templateTab.name}
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-md">
              <CheckCircle2 className="w-3 h-3" />
              {isEn ? 'Synced Independent Board' : 'مطابق للوحة البلاغات · مستقل'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onTogglePinPrimary && (
            <button
              type="button"
              data-testid="template-pin-primary-btn"
              onClick={onTogglePinPrimary}
              title={
                isEn
                  ? 'Pin this template as the default primary startup board'
                  : 'تثبيت هذا القالب كواجهة رئيسية عند فتح التطبيق'
              }
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer border ${
                isPinnedPrimary
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'glass-subtle border-slate-300/60 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:opacity-90'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
              <span>
                {isPinnedPrimary
                  ? isEn
                    ? 'Primary Pinned'
                    : 'مثبّت كرئيسي'
                  : isEn
                  ? 'Pin as Primary'
                  : 'تثبيت كواجهة رئيسية'}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="template-back-to-workspace-btn"
            onClick={onSwitchToWorkspace}
            className="glass-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-opacity cursor-pointer"
          >
            {isRtl ? (
              <ArrowRight className="w-3.5 h-3.5" />
            ) : (
              <ArrowLeft className="w-3.5 h-3.5" />
            )}
            <span>{isEn ? 'Reports Board' : 'العودة للوحة البلاغات'}</span>
          </button>

          <button
            type="button"
            data-testid="template-remove-tab-btn"
            onClick={() => {
              const ok = window.confirm(
                isEn
                  ? `Delete template "${templateTab.name}" from the bar? Saved records stay preserved.`
                  : `حذف قالب «${templateTab.name}» من الشريط؟ ستبقى السجلات المحفوظة كما هي.`
              );
              if (ok) onRemoveTab(templateTab.id);
            }}
            title={
              isEn
                ? 'Remove tab from bar (keeps saved records)'
                : 'إزالة التبويب من الشريط (مع الحفاظ على السجلات)'
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isEn ? 'Remove from Bar' : 'حذف من الشريط'}</span>
          </button>
        </div>
      </div>

      {importFeedback && (
        <div
          role="status"
          data-testid="template-excel-import-feedback"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
            importFeedback.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
              : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200'
          }`}
        >
          <span>{importFeedback.message}</span>
          <button
            type="button"
            aria-label={isEn ? 'Close import notice' : 'إغلاق إشعار الاستيراد'}
            onClick={() => setImportFeedback(null)}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isFlowmeterMonthlyTemplate(tpl) ? (
        <Suspense
          fallback={
            <div className="glass-surface rounded-3xl p-6 text-center text-sm font-bold text-slate-500 dark:text-slate-400" role="status">
              {isEn ? 'Loading…' : 'جاري التحميل…'}
            </div>
          }
        >
          <FlowmeterMonthlyTemplateView templateTabId={templateTab.id} onNotify={onNotify} excelStyle={excelStyleConfig} />
        </Suspense>
      ) : tpl.kind === 'meter_search' || tpl.id === 'builtin_meter_search' ? (
        <Suspense fallback={<div className="glass-surface rounded-3xl p-6 text-center text-sm font-bold text-slate-500" role="status">{isEn ? 'Loading…' : 'جاري التحميل…'}</div>}>
          <MeterSearchView onNotify={onNotify} />
        </Suspense>
      ) : isCustomerInfoTemplate(tpl) ? (
        <Suspense fallback={<div className="glass-surface rounded-3xl p-6 text-center text-sm font-bold text-slate-500" role="status">{isEn ? 'Loading…' : 'جاري التحميل…'}</div>}>
          <CustomerInfoTemplateView templateTabId={templateTab.id} onNotify={onNotify} />
        </Suspense>
      ) : tpl.kind === 'code' && tpl.codeDefinition ? (
        <CodeDesignedTemplateView
          templateTabId={templateTab.id}
          definition={tpl.codeDefinition}
          onNotify={onNotify}
          excelStyle={excelStyleConfig}
        />
      ) : (
      <>
      {/* Template-owned KPI strip (no Reports Board leakage) + Dynamic ReportForm + ReportsTable + ReportsAnalyticsSection */}
      <div
        className="min-w-0 space-y-5"
        data-template-page={templateKpiCards ? (isDailyPumpingActive ? 'daily-pumping' : 'pumping') : 'complaints'}
      >
        <WorkspaceKpiStatCards
          reports={filteredReports}
          maxDelayThreshold={alertSettings.maxDelayMinutesThreshold || 15}
          palette="violet"
          isFlowmeterMode={isFlowmeterActive}
          flowmeterTotalQuantity={flowmeterCarryResult?.totalQuantity}
          kpiCards={templateKpiCards}
        />

        <ReportForm
          draft={draft}
          editingId={editingId}
          knownLocations={knownLocations}
          knownReportIssues={knownReportIssues}
          knownAssignmentIssues={knownAssignmentIssues}
          alertSettings={alertSettings}
          validationErrors={validationErrors}
          customColumns={customColumns}
          columnTitles={columnTitles}
          hiddenColumns={hiddenColumns}
          programName={templateTab.name}
          templateCategory={tpl.category}
          existingReports={reports}
          isFlowmeterMode={isFlowmeterActive}
          requireAllowedLocation={isGazalaActive}
          onAddKnownLocation={isFlowmeterActive ? handleAddKnownLocation : undefined}
          sharedFlowmeterGroups={isFlowmeterActive ? sharedFlowmeterGroups : undefined}
          onChangeSharedFlowmeterGroup={
            isFlowmeterActive ? handleChangeSharedFlowmeterGroup : undefined
          }
          onNotify={onNotify}
          flexibleWorkOrder={true}
          duplicateWorkOrderRecord={liveDuplicateWorkOrder}
          onViewDuplicateRecord={handleViewDuplicateRecord}
          onEditDuplicateRecord={handleEditRecord}
          onChange={handleDraftChange}
          onSubmit={handleSubmit}
          onReset={handleReset}
        />

        {isFlowmeterActive && flowmeterMatrix && (
          <div
            data-testid="gazala-matrix-preview"
            className="glass-surface rounded-2xl border border-sky-500/25 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {isEn
                    ? `Horizontal Daily Matrix View (${flowmeterMatrix.locations.length} sites × ${flowmeterMatrix.dates.length} dates)`
                    : `الجدول الأفقي للتوزيع اليومي (${flowmeterMatrix.locations.length} موقع × ${flowmeterMatrix.dates.length} تاريخ مسجل)`}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Edit any reading cell directly to recalculate consumed deltas & TOTAL. Unrecorded days auto-carry forward (0).'
                    : 'يمكنك تعديل أي خلية قراءة مباشرة داخل الجدول لإعادة حساب الكمية المستهلكة وTOTAL فوراً — والأيام غير المسجلة تُرحّل تلقائياً (0).'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span
                  data-testid="gazala-matrix-grand-total"
                  className="rounded-lg bg-sky-500/12 border border-sky-500/30 px-2.5 py-1 text-xs font-bold font-mono-num text-sky-700 dark:text-sky-300"
                >
                  {isEn ? 'TOTAL' : 'الإجمالي'}: {flowmeterMatrix.grandTotal.toLocaleString('en-US')}
                </span>
                <button
                  type="button"
                  data-testid="toggle-gazala-matrix-btn"
                  onClick={() => setShowFlowmeterMatrix((prev) => !prev)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/75 px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  {showFlowmeterMatrix
                    ? isEn
                      ? 'Collapse Matrix'
                      : 'طي الجدول الأفقي'
                    : isEn
                    ? 'Show Horizontal Matrix'
                    : 'عرض الجدول الأفقي كاملاً'}
                </button>
              </div>
            </div>

            {showFlowmeterMatrix && (
              <div className="overflow-x-auto max-h-96 rounded-xl border border-slate-200 dark:border-slate-700">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-800 text-white">
                    <tr>
                      <th
                        rowSpan={2}
                        className="px-3 py-2 border border-slate-700 text-start whitespace-nowrap sticky start-0 bg-slate-800 z-20"
                      >
                        {isEn ? 'City / village name' : 'اسم المدينة/ قرية'}
                      </th>
                      {flowmeterMatrix.dates.map((d, dIdx) => (
                        <th
                          key={d}
                          colSpan={3}
                          className="px-2 py-1.5 border border-slate-700 text-center font-mono-num whitespace-nowrap"
                        >
                          {flowmeterMatrix.isoDates[dIdx] || d}
                        </th>
                      ))}
                      <th className="px-3 py-1.5 border border-slate-700 text-center whitespace-nowrap">
                        {isEn
                          ? new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
                              new Date(
                                Number(selectedMonth.split('-')[1]),
                                Number(selectedMonth.split('-')[0]) - 1,
                                1
                              )
                            )
                          : formatArabicMonthLabel(selectedMonth)}
                      </th>
                    </tr>
                    <tr>
                      {flowmeterMatrix.dates.map((d) => (
                        <React.Fragment key={`${d}-sub`}>
                          <th className="px-2 py-1 border border-slate-700 whitespace-nowrap">{isEn ? 'Meter photo' : 'صوره الفولمياتر'}</th>
                          <th className="px-2 py-1 border border-slate-700 whitespace-nowrap">{isEn ? 'Meter reading' : 'قرائة الفلومياتر'}</th>
                          <th className="px-2 py-1 border border-slate-700 whitespace-nowrap">{isEn ? 'Consumed quantity' : 'الكمية المستهلكه'}</th>
                        </React.Fragment>
                      ))}
                      <th className="px-3 py-1 border border-slate-700 text-center whitespace-nowrap">
                        {isEn ? 'TOTAL' : 'الإجمالي'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
                    {flowmeterMatrix.locations.map((loc) => (
                      <tr key={loc} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <td className="px-3 py-1.5 font-semibold text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 whitespace-nowrap sticky start-0 bg-white dark:bg-slate-900">
                          {loc}
                        </td>
                        {flowmeterMatrix.dates.map((d, dIdx) => {
                          const cell = flowmeterMatrix.cells[loc]?.[d];
                          const cellValueStr =
                            cell?.reading !== null && cell?.reading !== undefined
                              ? String(cell.reading)
                              : '';
                          return (
                            <React.Fragment key={`${loc}-${d}`}>
                              <td className="px-2 py-1 text-center border border-slate-200 dark:border-slate-800">
                                {cell?.photoUrl ? (
                                  <img
                                    src={cell.photoUrl}
                                    alt={`${loc} ${d}`}
                                    className="w-8 h-8 object-cover rounded mx-auto"
                                  />
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td
                                className={`px-1.5 py-1 text-center font-mono-num border border-slate-200 dark:border-slate-800 ${
                                  cell?.isNegativeDelta
                                    ? 'bg-rose-50/70 dark:bg-rose-950/30'
                                    : ''
                                }`}
                              >
                                <input
                                  type="number"
                                  step="any"
                                  dir="ltr"
                                  aria-label={isEn ? `Meter reading ${loc} ${d}` : `قرائة الفلومياتر ${loc} ${d}`}
                                  data-testid={`matrix-reading-input-${dIdx}`}
                                  key={`${loc}|${d}|${cellValueStr}|${cell?.isCarriedForward ? 'cf' : 'raw'}`}
                                  defaultValue={cellValueStr}
                                  placeholder="—"
                                  onBlur={(e) => {
                                    const nextVal = e.currentTarget.value.trim();
                                    if (nextVal !== cellValueStr) {
                                      handleInlineMatrixReadingCommit(
                                        loc,
                                        d,
                                        nextVal,
                                        cell?.recordIds
                                      );
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className={`w-24 font-mono-num text-center rounded border px-1.5 py-0.5 text-[11px] bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:border-sky-500 focus:outline-none ${
                                    cell?.isCarriedForward
                                      ? 'text-slate-400 italic border-dashed border-slate-300/70 dark:border-slate-700'
                                      : 'text-slate-800 dark:text-slate-100 font-semibold border-slate-200 dark:border-slate-700'
                                  }`}
                                />
                              </td>
                              <td
                                className={`px-2 py-1 text-center font-mono-num font-bold border border-slate-200 dark:border-slate-800 ${
                                  cell?.isNegativeDelta
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-sky-700 dark:text-sky-300'
                                }`}
                              >
                                {cell?.reading !== null && cell?.reading !== undefined
                                  ? cell.dailyQuantity
                                  : 0}
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td className="px-3 py-1.5 text-center font-mono-num font-bold text-emerald-700 dark:text-emerald-300 border border-slate-200 dark:border-slate-800">
                          {flowmeterMatrix.siteTotals[loc] ?? 0}
                        </td>
                      </tr>
                    ))}
                    {flowmeterMatrix.locations.length > 0 && (
                      <tr className="bg-slate-100 dark:bg-slate-800/80 font-bold">
                        <td className="px-3 py-1.5 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 sticky start-0 bg-slate-100 dark:bg-slate-800">
                          {isEn ? 'TOTAL' : 'الإجمالي'}
                        </td>
                        {flowmeterMatrix.dates.map((d) => (
                          <React.Fragment key={`total-${d}`}>
                            <td className="px-2 py-1 border border-slate-300 dark:border-slate-700" />
                            <td className="px-2 py-1 border border-slate-300 dark:border-slate-700" />
                            <td className="px-2 py-1 text-center font-mono-num text-sky-800 dark:text-sky-300 border border-slate-300 dark:border-slate-700">
                              {flowmeterMatrix.dateTotals[d] ?? 0}
                            </td>
                          </React.Fragment>
                        ))}
                        <td className="px-3 py-1.5 text-center font-mono-num text-emerald-800 dark:text-emerald-300 border border-slate-300 dark:border-slate-700">
                          {flowmeterMatrix.grandTotal}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <ReportsTable
          reports={filteredReports}
          allReportsForExport={reports}
          alertSettings={alertSettings}
          months={availableMonths}
          selectedMonth={selectedMonth}
          showAllMonths={showAllMonths}
          totalAllMonthsCount={reports.length}
          monthCounts={monthCounts}
          searchQuery={searchQuery}
          exportMode={exportMode}
          customColumns={customColumns}
          columnOrder={columnOrder}
          columnTitles={columnTitles}
          hiddenColumns={hiddenColumns}
          isFlowmeterMode={isFlowmeterActive}
          templateKind={isFlowmeterActive ? 'flowmeter' : 'custom'}
          onNewReportClick={() => {
            document
              .getElementById('report-form')
              ?.scrollIntoView({ behavior: 'smooth' });
            document.getElementById('field-location')?.focus();
          }}
          onMonthChange={(m) => {
            if (m === 'ALL') {
              setShowAllMonths(true);
            } else {
              setShowAllMonths(false);
              setSelectedMonth(m);
            }
            setQuickFilterMode('all');
          }}
          onSearchChange={setSearchQuery}
          onExportModeChange={setExportMode}
          onEdit={handleEditRecord}
          onDelete={handleDeleteRecord}
          onBulkDelete={handleBulkDeleteReports}
          onBulkUpdateReports={handleBulkUpdateTemplateReports}
          onUndoBulkEdit={handleUndoTemplateBulkEdit}
          canUndoBulkEdit={Boolean(lastBulkEditSnapshot)}
          templateSampleRows={
            Array.isArray(tpl.sampleRows)
              ? (tpl.sampleRows as Array<Record<string, unknown>>)
              : undefined
          }
          onBulkExportExcel={(selectedRecords) => {
            void handleBulkExportExcel(selectedRecords);
          }}
          onNotify={(type, message) =>
            onNotify?.(
              type,
              type === 'error'
                ? localizeActiveTemplateValidationMessage(message, isEn)
                : message
            )
          }
          onExportExcel={handleExportExcel}
          onExportSummaryMonth={handleExportSummaryMonth}
          onImportExcel={handleImportExcel}
          onOpenPdfPreview={() => {
            setPdfPreviewFormat('detailed');
            setPdfCardsRecords(null);
            setPdfFilterContext(undefined);
            setPdfAutoPrintTrigger(0);
            setPdfPreviewOpen(true);
          }}
          onExportFilteredCardsPdf={(filteredSortedReports, filterCtx) => {
            setPdfPreviewFormat('cards_summary');
            setPdfCardsRecords(filteredSortedReports);
            setPdfFilterContext(filterCtx);
            setPdfAutoPrintTrigger((prev) => prev + 1);
            setPdfPreviewOpen(true);
          }}
          programName={templateTab.name}
          onOpenWhatsAppShare={() => openShareModal('whatsapp')}
          onShareMonthExcel={() => openShareModal('excel_share')}
          quickFilterMode={quickFilterMode}
          onQuickFilterChange={(mode) => {
            setQuickFilterMode(mode);
            if (mode === 'delayed' && delayStatusFilter === 'on_time') {
              setDelayStatusFilter('all');
            }
          }}
          contractors={availableContractors}
          reportTypes={availableReportTypes}
          contractorFilter={contractorFilter}
          selectedContractors={selectedContractors}
          reportTypeFilter={reportTypeFilter}
          delayStatusFilter={delayStatusFilter}
          dateFrom={reportDateFrom}
          dateTo={reportDateTo}
          minDelayMinutes={minDelayMinutes}
          maxDelayMinutes={maxDelayMinutes}
          onContractorFilterChange={setContractorFilter}
          onSelectedContractorsChange={setSelectedContractors}
          onReportTypeFilterChange={setReportTypeFilter}
          onDelayStatusFilterChange={(status) => {
            setDelayStatusFilter(status);
            if (status === 'on_time' && quickFilterMode === 'delayed') {
              setQuickFilterMode('all');
            }
          }}
          onDelayRangeChange={(min, max) => {
            setMinDelayMinutes(min);
            setMaxDelayMinutes(max);
          }}
          onDateFromChange={setReportDateFrom}
          onDateToChange={setReportDateTo}
          onExportSingleReport={handleExportSingleReport}
          onClearAllFilters={() => {
            setContractorFilter('ALL');
            setSelectedContractors([]);
            setReportTypeFilter('ALL');
            setDelayStatusFilter('all');
            setMinDelayMinutes(0);
            setMaxDelayMinutes(null);
            setReportDateFrom('');
            setReportDateTo('');
            setSearchQuery('');
            setQuickFilterMode('all');
          }}
          excelStyle={excelStyleConfig}
          todayReportsCount={todayReportsCount}
          delayedReportsCount={delayedReportsCount}
          highlightedReportId={highlightedReportId}
          onOpenCustomColumns={() => setCustomColumnsModalOpen(true)}
          onOpenDeleteContractor={() => setDeleteContractorModalOpen(true)}
          isOnline={isOnline}
          pendingSyncCount={0}
          lowSpecMode={lowSpecMode}
        />

        <Suspense fallback={null}>
          <ReportsAnalyticsSection
            reports={reports}
            selectedMonth={selectedMonth}
            maxDelayThreshold={alertSettings.maxDelayMinutesThreshold || 15}
            isDarkMode={isDarkMode}
            onRequestSaveFile={setPendingSaveFileRequest}
          />
        </Suspense>
      </div>
      </>
      )}

      {/* Supporting Modals for Template Workspace */}
      <ExcelImportReviewModal
        templateKind={isFlowmeterActive ? 'flowmeter' : 'custom'}
        isOpen={Boolean(pendingImportReview)}
        fileName={pendingImportReview?.fileName || ''}
        reviewRows={pendingImportReview?.reviewRows || []}
        newCustomColumns={pendingImportReview?.newCustomColumns || []}
        maxDelayThreshold={alertSettings.maxDelayMinutesThreshold || 15}
        knownAssignmentIssues={knownAssignmentIssues}
        imageSyncWarnings={pendingImportReview?.imageSyncWarnings}
        onClose={() => setPendingImportReview(null)}
        onConfirm={handleConfirmImportReview}
      />

      <DelayReasonPromptModal
        isOpen={Boolean(pendingDelaySubmission)}
        workOrder={pendingDelaySubmission?.draftSnapshot.workOrder || ''}
        location={pendingDelaySubmission?.draftSnapshot.location || ''}
        delayMinutes={pendingDelaySubmission?.delayMinutes || 0}
        thresholdMinutes={pendingDelaySubmission?.threshold || 15}
        initialReason={pendingDelaySubmission?.draftSnapshot.assignmentIssue || ''}
        knownAssignmentIssues={knownAssignmentIssues}
        onConfirm={(reason) => {
          if (!pendingDelaySubmission) return;
          const resolvedDraft: ReportDraft = {
            ...pendingDelaySubmission.draftSnapshot,
            assignmentIssue: reason,
          };
          setPendingDelaySubmission(null);
          commitReportSubmission(resolvedDraft);
        }}
        onClose={() => {
          if (pendingDelaySubmission) {
            setValidationErrors([
              isEn
                ? `Assignment delay (${pendingDelaySubmission.delayMinutes} min) exceeded ${pendingDelaySubmission.threshold} min — please enter a reason before saving.`
                : `مدة التسجيل & للإسناد (${pendingDelaySubmission.delayMinutes} دقيقة) تجاوزت ${pendingDelaySubmission.threshold} دقيقة — يجب كتابة المبرر قبل الحفظ.`,
            ]);
          }
          setPendingDelaySubmission(null);
        }}
      />

      <CustomColumnsModal
        isOpen={customColumnsModalOpen}
        columns={customColumns}
        coreColumns={BASE_EXCEL_SPEC_COLUMNS.filter((k) => k !== 'م').map((k) => ({
          key: k,
          title: columnTitles?.[k] || k,
          hidden: hiddenColumns.includes(k),
        }))}
        onClose={() => setCustomColumnsModalOpen(false)}
        onAddColumn={handleAddTemplateCustomColumn}
        onRenameColumn={handleRenameTemplateCustomColumn}
        onChangeColumnType={handleChangeTemplateCustomColumnType}
        onDeleteColumn={handleDeleteTemplateCustomColumn}
        onToggleHideCoreColumn={handleToggleHideTemplateCoreColumn}
        onRestoreAllColumns={handleRestoreAllTemplateColumns}
      />

      {deleteContractorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-red-600" />
                {isEn ? `Delete by ${contractorLabel}` : `حذف حسب ${contractorLabel}`}
              </h3>
              <button
                type="button"
                aria-label={isEn ? 'Close' : 'إغلاق'}
                onClick={() => setDeleteContractorModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={selectedContractorToDelete}
              onChange={(e) => setSelectedContractorToDelete(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="">
                {isEn ? `-- Select ${contractorLabel} --` : `-- اختر ${contractorLabel} --`}
              </option>
              {Array.from(
                new Set(reports.map((r) => r.contractor).filter(Boolean))
              ).map((c) => (
                <option key={c} value={c}>
                  {c} ({reports.filter((r) => r.contractor === c).length})
                </option>
              ))}
            </select>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteContractorModalOpen(false)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {isEn ? 'Cancel' : 'إلغاء'}
              </button>
              <button
                type="button"
                disabled={!selectedContractorToDelete}
                onClick={handleDeleteByContractor}
                className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
              >
                {isEn ? 'Confirm Delete' : 'تأكيد الحذف'}
              </button>
            </div>
          </div>
        </div>
      )}

      <WhatsAppShareModal
        isOpen={whatsAppModalOpen}
        shareIntent={shareModalIntent}
        shareExportFormat={shareExportFormat}
        onShareExportFormatChange={(nextFormat) => {
          setShareExportFormat(nextFormat);
          const nextFilename = buildMonthExcelFilename(
            templateExcelFilename,
            nextFormat === 'summary'
              ? `${selectedMonth}_مختصر_9_اعمدة`
              : selectedMonth
          );
          setWhatsAppMessage(
            buildWhatsAppSummaryMessage({
              selectedMonth,
              monthReports: selectedMonthReports,
              alertSettings,
              excelFilename: nextFilename,
            })
          );
          setPreparedMonthBlobState(null);
          void buildSelectedMonthExcelBlob(nextFormat);
        }}
        selectedMonth={selectedMonth}
        monthReportsCount={selectedMonthReports.length}
        exceededCount={
          alertSettings.maxDelayMinutesThreshold > 0
            ? selectedMonthReports.filter(
                (r) =>
                  r.assignmentDelayMinutes >
                  alertSettings.maxDelayMinutesThreshold
              ).length
            : 0
        }
        maxDelayThreshold={alertSettings.maxDelayMinutesThreshold}
        excelFilename={shareExcelFilename}
        recipientPhone={whatsAppPhone}
        messageText={whatsAppMessage}
        initialNotice={whatsAppNotice}
        isElectron={isElectronEnvironment()}
        canWebShareFiles={supportsWebFileShare(shareExcelFilename)}
        onRecipientPhoneChange={setWhatsAppPhone}
        onMessageChange={setWhatsAppMessage}
        onExportAndOpenWhatsAppDesktop={async () => {
          const blob = await getActiveShareBlob();
          const protocolUrl = buildWhatsAppProtocolUrl(
            whatsAppPhone,
            whatsAppMessage
          );
          const res = await exportExcelForElectronWhatsApp({
            blob,
            filename: shareExcelFilename,
            whatsappUrl: protocolUrl,
          });
          if (!res.shared) triggerBlobDownload(blob, shareExcelFilename);
          return {
            savedPath:
              res.method === 'electron_whatsapp' ? res.savedPath : undefined,
          };
        }}
        onShareFileNatively={async () => {
          const blob = await getActiveShareBlob();
          const outcome = await shareExcelBlobNatively({
            blob,
            filename: shareExcelFilename,
            title: `${templateTab.name} — ${selectedMonth}`,
            text: whatsAppMessage,
          });
          if (outcome.shared) {
            setWhatsAppModalOpen(false);
            onNotify?.(
              'success',
              isEn
                ? `Shared "${shareExcelFilename}" successfully.`
                : `تمت مشاركة "${shareExcelFilename}" بنجاح.`
            );
          } else if (outcome.method !== 'cancelled') {
            triggerBlobDownload(blob, shareExcelFilename);
            setWhatsAppNotice(
              isEn
                ? `Downloaded "${shareExcelFilename}"; you can attach it in WhatsApp.`
                : `تم تنزيل "${shareExcelFilename}"؛ يمكنك إرفاقه في الواتساب.`
            );
          }
        }}
        onDownloadExcelOnly={async () => {
          setPendingSaveFileRequest({
            title: isEn ? 'Save Monthly Excel File (.xlsx)' : 'حفظ ملف الشهر (.xlsx)',
            defaultFilename: shareExcelFilename,
            extension: 'xlsx',
            onConfirm: async (finalFilename) => {
              const blob = await getActiveShareBlob();
              triggerBlobDownload(blob, finalFilename);
            },
          });
        }}
        onClose={() => setWhatsAppModalOpen(false)}
      />

      <PrintPdfReport
        isOpen={pdfPreviewOpen}
        reports={
          pdfPreviewFormat === 'cards_summary' && pdfCardsRecords
            ? pdfCardsRecords
            : exportMode === 'selected_month'
            ? showAllMonths
              ? reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(selectedMonth))
              : filteredReports
            : reports
        }
        customColumns={customColumns}
        columnOrder={columnOrder}
        columnTitles={columnTitles}
        hiddenColumns={hiddenColumns}
        selectedMonth={
          pdfPreviewFormat === 'cards_summary' && pdfFilterContext?.scopeLabel
            ? pdfFilterContext.scopeLabel
            : exportMode === 'selected_month'
            ? selectedMonth
            : isEn
            ? 'All Records'
            : 'جميع السجلات'
        }
        maxDelayThreshold={alertSettings.maxDelayMinutesThreshold}
        exportFormat={pdfPreviewFormat}
        filterContext={pdfFilterContext}
        programName={templateTab.name}
        isFlowmeterMode={isFlowmeterActive}
        autoPrintTrigger={pdfAutoPrintTrigger}
        onClose={() => {
          setPdfPreviewOpen(false);
          setPdfCardsRecords(null);
          setPdfAutoPrintTrigger(0);
        }}
      />

      <SaveFileAsModal
        request={pendingSaveFileRequest}
        onClose={() => setPendingSaveFileRequest(null)}
      />

      {/* Footer note matching template status */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-sky-500" />
          <span>
            {isEn
              ? `Active template "${templateTab.name}" — identical structure with template-specific labels.`
              : `قالب "${templateTab.name}" — نفس هيكل وأيقونات لوحة البلاغات مع تسميات مخصصة ومساحة بيانات مستقلة.`}
          </span>
        </span>
        <span className="font-mono">ID: {tpl.id}</span>
      </div>
    </div>
  );
};
