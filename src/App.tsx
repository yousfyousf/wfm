import React, { useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Settings,
  CheckCircle2,
  Loader2,
  Download,
  Moon,
  Sun,
  History,
  X,
} from 'lucide-react';
import {
  DEFAULT_LOCATIONS,
  INITIAL_SEED_REPORTS,
  calculateAssignmentMinutes,
  createCustomColumn,
  evaluateReportAlerts,
  extractMonthYear,
  filterReports,
  formatArabicMonthLabel,
  getTodayDDMMYYYY,
  getYesterdayDDMMYYYY,
  removeCustomColumn,
  renameCustomColumn,
  sortMonthYearsDesc,
  validateReportDraft,
  type CustomColumn,
  type ExportGroupingMode,
  type OneDriveSettings,
  type ReportDraft,
  type ReportRecord,
} from './utils/reportLogic';
import { exportReportsToExcelBlob } from './utils/excelExport';
import {
  parseExcelWorkbookBuffer,
  type ExcelImportRowReview,
} from './utils/excelImport';
import { ReportForm } from './components/ReportForm';
import { ReportsTable } from './components/ReportsTable';
import { OneDriveSettingsModal } from './components/OneDriveSettingsModal';
import { PythonCodeStudio } from './components/PythonCodeStudio';
import { ExcelSpecView } from './components/ExcelSpecView';
import { ReportsAnalyticsSection } from './components/ReportsAnalyticsSection';
import { CustomColumnsModal } from './components/CustomColumnsModal';
import { AlertsBanner } from './components/AlertsBanner';
import { PrintPdfReport } from './components/PrintPdfReport';
import {
  ExcelImportReviewModal,
  type ExcelImportResolutionPayload,
} from './components/ExcelImportReviewModal';
import { ExcelWorkspaceView } from './components/ExcelWorkspaceView';
import { WhatsAppShareModal } from './components/WhatsAppShareModal';
import { ActivityLogModal } from './components/ActivityLogModal';
import {
  createActivityEntry,
  compareReportChanges,
  loadActivityLogs,
  saveActivityLogs,
  type ActivityLogEntry,
} from './utils/activityLog';
import {
  buildMonthlySheetsFromReports,
  createReportsLinkedSheet,
  type SpreadsheetSheet,
} from './utils/spreadsheetEngine';
import {
  buildMonthExcelFilename,
  buildWhatsAppProtocolUrl,
  buildWhatsAppSummaryMessage,
  exportExcelForElectronWhatsApp,
  isElectronEnvironment,
  shareExcelBlobNatively,
  supportsWebFileShare,
  triggerBlobDownload,
} from './utils/whatsappShare';

const STORAGE_REPORTS_KEY = 'balaghat_reports_v1';
const STORAGE_SETTINGS_KEY = 'balaghat_onedrive_settings_v2';
const STORAGE_CUSTOM_COLS_KEY = 'balaghat_custom_columns_v1';
const STORAGE_DARK_MODE_KEY = 'balaghat_dark_mode_v1';
const STORAGE_SHEETS_KEY = 'balaghat_excel_sheets_v1';
const STORAGE_WHATSAPP_PHONE_KEY = 'balaghat_whatsapp_phone_v1';
const STORAGE_ACTIVITY_LOGS_KEY = 'balaghat_activity_logs_v1';

type ActiveTab = 'workspace' | 'sheet' | 'python' | 'excel';
type SyncState = 'ready' | 'syncing';

function makeInitialDraft(): ReportDraft {
  const today = getTodayDDMMYYYY();
  return {
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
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

const DEFAULT_ONEDRIVE_SETTINGS: OneDriveSettings = {
  syncMode: 'local_folder',
  autoSyncEnabled: true,
  localOneDriveDir: 'C:\\Users\\User\\OneDrive\\متابعة البلاغات',
  excelFilename: 'متابعة البلاغات.xlsx',
  graphClientId: '',
  graphTenantId: 'common',
  graphRemotePath: 'متابعة البلاغات/متابعة البلاغات.xlsx',
  graphConnectedAccount: '',
  alertsEnabled: true,
  dailyReminderEnabled: true,
  maxDelayMinutesThreshold: 15,
  approachingMinutesWindow: 5,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('workspace');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_DARK_MODE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [reports, setReports] = useState<ReportRecord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_REPORTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return INITIAL_SEED_REPORTS;
  });

  const [settings, setSettings] = useState<OneDriveSettings>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
      if (raw) return { ...DEFAULT_ONEDRIVE_SETTINGS, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return DEFAULT_ONEDRIVE_SETTINGS;
  });

  const [draft, setDraft] = useState<ReportDraft>(makeInitialDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [assignDateManual, setAssignDateManual] = useState<boolean>(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    extractMonthYear(getTodayDDMMYYYY()) || '11-2026'
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [exportMode, setExportMode] = useState<ExportGroupingMode>('selected_month');
  const [exportFormat, setExportFormat] = useState<'detailed' | 'summary'>('detailed');

  useEffect(() => {
    if (!settings.dailyReminderEnabled) return;
    const yesterday = getYesterdayDDMMYYYY();
    const yesterdayReports = reports.filter((r) => r.operationDate === yesterday);
    const incompleteYesterday = yesterdayReports.filter(
      (r) => !r.reportIssue.trim() || !r.assignmentIssue.trim()
    );
    if (incompleteYesterday.length > 0) {
      setImportFeedback({
        type: 'error',
        message: `تذكير يومي: يوجد عدد ${incompleteYesterday.length} بلاغ من أمس (${yesterday}) لم يتم إدخال 'مشكلة البلاغ' أو 'مشكلة الإسناد' لها.`,
      });
    }
  }, []);
  const [syncState, setSyncState] = useState<SyncState>('ready');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('الآن');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [customColumnsOpen, setCustomColumnsOpen] = useState<boolean>(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState<boolean>(false);
  const [whatsAppModalOpen, setWhatsAppModalOpen] = useState<boolean>(false);
  const [whatsAppPhone, setWhatsAppPhone] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_WHATSAPP_PHONE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [whatsAppMessage, setWhatsAppMessage] = useState<string>('');
  const [whatsAppNotice, setWhatsAppNotice] = useState<string | null>(null);
  const [preparedMonthBlob, setPreparedMonthBlob] = useState<Blob | null>(null);
  const [pendingImportReview, setPendingImportReview] = useState<{
    fileName: string;
    reviewRows: ExcelImportRowReview[];
    newCustomColumns: CustomColumn[];
    skippedBlankRows: number;
  } | null>(null);
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<string[]>([]);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(() =>
    loadActivityLogs(STORAGE_ACTIVITY_LOGS_KEY)
  );
  const [activityLogOpen, setActivityLogOpen] = useState<boolean>(false);

  useEffect(() => {
    saveActivityLogs(activityLogs, STORAGE_ACTIVITY_LOGS_KEY);
  }, [activityLogs]);

  const logActivity = (entry: ActivityLogEntry) => {
    setActivityLogs((prev) => [entry, ...prev].slice(0, 500));
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WHATSAPP_PHONE_KEY, whatsAppPhone);
    } catch {
      // ignore
    }
  }, [whatsAppPhone]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
    try {
      localStorage.setItem(STORAGE_DARK_MODE_KEY, String(isDarkMode));
    } catch {
      // ignore
    }
  }, [isDarkMode]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(new Date());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const [customColumns, setCustomColumns] = useState<CustomColumn[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_COLS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [sheets, setSheets] = useState<SpreadsheetSheet[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SHEETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [activeSheetId, setActiveSheetId] = useState<string>(
    () => sheets[0]?.id || 'sheet-reports-main'
  );
  const [autoSyncSheetToTable, setAutoSyncSheetToTable] = useState<boolean>(true);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_COLS_KEY, JSON.stringify(customColumns));
    } catch {
      // ignore
    }
  }, [customColumns]);

  useEffect(() => {
    try {
      if (sheets.length > 0) {
        localStorage.setItem(STORAGE_SHEETS_KEY, JSON.stringify(sheets));
      }
    } catch {
      // ignore
    }
  }, [sheets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_REPORTS_KEY, JSON.stringify(reports));
    } catch {
      // ignore quota error
    }
  }, [reports]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  const knownLocations = useMemo(() => {
    const set = new Set<string>(DEFAULT_LOCATIONS);
    for (const r of reports) {
      if (r.location.trim()) set.add(r.location.trim());
    }
    return Array.from(set);
  }, [reports]);

  useEffect(() => {
    if (sheets.length === 0) {
      const initialSheets = buildMonthlySheetsFromReports(
        reports,
        customColumns,
        knownLocations,
        selectedMonth
      );
      if (initialSheets.length > 0) {
        const preferred =
          initialSheets.find((s) => s.linkedMonthYear === selectedMonth) ||
          initialSheets[0];
        setSheets(initialSheets);
        setActiveSheetId(preferred.id);
      } else {
        const fallback = createReportsLinkedSheet(
          reports,
          customColumns,
          knownLocations
        );
        setSheets([fallback]);
        setActiveSheetId(fallback.id);
      }
    }
  }, [sheets.length, reports, customColumns, knownLocations, selectedMonth]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([extractMonthYear(getTodayDDMMYYYY()) || '11-2026']);
    for (const r of reports) {
      if (r.monthYear) set.add(r.monthYear);
    }
    return sortMonthYearsDesc(Array.from(set));
  }, [reports]);

  const filteredReports = useMemo(
    () => filterReports(reports, selectedMonth, searchQuery),
    [reports, selectedMonth, searchQuery]
  );

  const selectedMonthReports = useMemo(
    () => reports.filter((r) => r.monthYear === selectedMonth),
    [reports, selectedMonth]
  );

  const selectedMonthExcelFilename = useMemo(
    () => buildMonthExcelFilename(settings.excelFilename, selectedMonth),
    [settings.excelFilename, selectedMonth]
  );

  const allAlerts = useMemo(
    () => evaluateReportAlerts(reports, settings, nowTick, selectedMonth),
    [reports, settings, nowTick, selectedMonth]
  );

  const visibleAlerts = useMemo(
    () => allAlerts.filter((a) => !dismissedAlertIds.includes(a.id)),
    [allAlerts, dismissedAlertIds]
  );

  const dismissedAlertsCount = allAlerts.length - visibleAlerts.length;

  const triggerSyncPulse = () => {
    setSyncState('syncing');
    setTimeout(() => {
      setSyncState('ready');
      const now = new Date();
      setLastSyncedAt(
        `${String(now.getHours()).padStart(2, '0')}:${String(
          now.getMinutes()
        ).padStart(2, '0')}`
      );
    }, 450);
  };

  const handleDraftChange = (
    patch: Partial<ReportDraft>,
    isManualAssignDate?: boolean
  ) => {
    if (isManualAssignDate) {
      setAssignDateManual(true);
    }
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
    if (validationErrors.length > 0) {
      setValidationErrors([]);
    }
  };

  const handleReset = () => {
    setEditingId(null);
    setAssignDateManual(false);
    setValidationErrors([]);
    setDraft(makeInitialDraft());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateReportDraft(draft);
    if (errs.length > 0) {
      setValidationErrors(errs);
      return;
    }

    const delayMins =
      calculateAssignmentMinutes(
        draft.operationDate,
        draft.operationStartTime,
        draft.assignmentDate,
        draft.assignmentTime
      ) ?? 0;
    const monthYear = extractMonthYear(draft.operationDate);

    if (editingId) {
      const oldRec = reports.find((rec) => rec.id === editingId);
      const updatedRec: ReportRecord = {
        ...(oldRec || ({} as ReportRecord)),
        ...draft,
        id: editingId,
        workOrder: draft.workOrder.trim(),
        assignmentDelayMinutes: delayMins,
        monthYear,
      };
      if (oldRec) {
        const changes = compareReportChanges(oldRec, updatedRec);
        if (changes.length > 0) {
          logActivity(
            createActivityEntry({
              action: 'update',
              reportId: editingId,
              workOrder: updatedRec.workOrder || oldRec.workOrder,
              contractor: updatedRec.contractor,
              location: updatedRec.location,
              changes,
              summary: `تعديل البلاغ أمر عمل (${updatedRec.workOrder || oldRec.workOrder}) - تعديل ${changes.length} حقل`,
            })
          );
        }
      }
      setReports((prev) =>
        prev.map((rec) => (rec.id === editingId ? updatedRec : rec))
      );
    } else {
      const newRecord: ReportRecord = {
        id: `rep-${Date.now()}`,
        contractor: draft.contractor.trim(),
        reportType: draft.reportType.trim(),
        location: draft.location.trim(),
        workOrder: draft.workOrder.trim(),
        operationDate: draft.operationDate.trim(),
        operationStartTime: draft.operationStartTime.trim(),
        whatsappReceivedTime: draft.whatsappReceivedTime.trim(),
        assignmentDate: draft.assignmentDate.trim(),
        assignmentTime: draft.assignmentTime.trim(),
        reportIssue: draft.reportIssue.trim(),
        assignmentDelayMinutes: delayMins,
        assignmentIssue: draft.assignmentIssue.trim(),
        beforeImageDataUrl: draft.beforeImageDataUrl,
        beforeImageName: draft.beforeImageName,
        afterImageDataUrl: draft.afterImageDataUrl,
        afterImageName: draft.afterImageName,
        customValues: draft.customValues || {},
        monthYear,
        createdAt: new Date().toISOString(),
      };
      setReports((prev) => [...prev, newRecord]);
      logActivity(
        createActivityEntry({
          action: 'create',
          reportId: newRecord.id,
          workOrder: newRecord.workOrder,
          contractor: newRecord.contractor,
          location: newRecord.location,
          summary: `إضافة بلاغ جديد أمر عمل (${newRecord.workOrder}) بالموقع (${newRecord.location}) للمقاول (${newRecord.contractor})`,
        })
      );
    }

    setSelectedMonth(monthYear);
    handleReset();
    if (settings.autoSyncEnabled) {
      triggerSyncPulse();
    }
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

  const handleDeleteRecord = (rec: ReportRecord) => {
    setReports((prev) => prev.filter((item) => item.id !== rec.id));
    if (editingId === rec.id) {
      handleReset();
    }
    logActivity(
      createActivityEntry({
        action: 'delete',
        reportId: rec.id,
        workOrder: rec.workOrder,
        contractor: rec.contractor,
        location: rec.location,
        summary: `حذف البلاغ أمر عمل (${rec.workOrder}) بالموقع (${rec.location})`,
      })
    );
    if (settings.autoSyncEnabled) {
      triggerSyncPulse();
    }
  };

  const handleAddCustomColumn = (name: string): string | undefined => {
    const res = createCustomColumn(name, customColumns);
    if (res.error || !res.column) return res.error;
    setCustomColumns((prev) => [...prev, res.column!]);
    return undefined;
  };

  const handleRenameCustomColumn = (
    columnId: string,
    newName: string
  ): string | undefined => {
    const res = renameCustomColumn(columnId, newName, customColumns);
    if (res.error) return res.error;
    setCustomColumns(res.columns);
    return undefined;
  };

  const handleDeleteCustomColumn = (columnId: string) => {
    setCustomColumns((prev) => removeCustomColumn(columnId, prev));
    if (settings.autoSyncEnabled) {
      triggerSyncPulse();
    }
  };

  const handleUpdateCustomCell = (
    reportId: string,
    columnId: string,
    value: string
  ) => {
    const targetRec = reports.find((r) => r.id === reportId);
    const colDef = customColumns.find((c) => c.id === columnId);
    const colName = colDef ? colDef.name : columnId;
    const oldVal = targetRec?.customValues?.[columnId] || '';
    if (oldVal !== value) {
      logActivity(
        createActivityEntry({
          action: 'update',
          reportId,
          workOrder: targetRec?.workOrder || '—',
          contractor: targetRec?.contractor,
          location: targetRec?.location,
          changes: [
            {
              field: `custom_${columnId}`,
              label: colName,
              oldValue: oldVal || '(فارغ)',
              newValue: value || '(فارغ)',
            },
          ],
          summary: `تحديث حقل مخصص (${colName}) في البلاغ (${targetRec?.workOrder || reportId})`,
        })
      );
    }

    setReports((prev) =>
      prev.map((rec) =>
        rec.id === reportId
          ? {
              ...rec,
              customValues: {
                ...(rec.customValues || {}),
                [columnId]: value,
              },
            }
          : rec
      )
    );
  };

  const handleExportExcel = async () => {
    const blob = await exportReportsToExcelBlob(reports, customColumns, {
      mode: exportMode,
      selectedMonth,
      exportFormat,
    });
    const url = URL.createObjectURL(blob);
    const baseName = (settings.excelFilename || 'متابعة البلاغات.xlsx').replace(
      /\.xlsx$/i,
      ''
    );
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
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName}_${suffix}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const buildSelectedMonthExcelBlob = async (): Promise<Blob> => {
    const blob = await exportReportsToExcelBlob(reports, customColumns, {
      mode: 'selected_month',
      selectedMonth,
    });
    setPreparedMonthBlob(blob);
    return blob;
  };

  const openWhatsAppShareModal = (notice: string | null = null) => {
    const defaultSummary = buildWhatsAppSummaryMessage({
      selectedMonth,
      monthReports: selectedMonthReports,
      alertSettings: settings,
      excelFilename: selectedMonthExcelFilename,
    });
    setWhatsAppMessage(defaultSummary);
    setWhatsAppNotice(notice);
    setPreparedMonthBlob(null);
    setWhatsAppModalOpen(true);
    void buildSelectedMonthExcelBlob();
  };

  const handleDownloadSelectedMonthExcelOnly = async () => {
    const blob = preparedMonthBlob || (await buildSelectedMonthExcelBlob());
    triggerBlobDownload(blob, selectedMonthExcelFilename);
  };

  const handleElectronExportAndOpenWhatsApp = async () => {
    const blob = preparedMonthBlob || (await buildSelectedMonthExcelBlob());
    const protocolUrl = buildWhatsAppProtocolUrl(whatsAppPhone, whatsAppMessage);
    const res = await exportExcelForElectronWhatsApp({
      blob,
      filename: selectedMonthExcelFilename,
      whatsappUrl: protocolUrl,
    });
    if (!res.shared) {
      triggerBlobDownload(blob, selectedMonthExcelFilename);
    }
    return {
      savedPath: res.method === 'electron_whatsapp' ? res.savedPath : undefined,
    };
  };

  const handleShareSelectedMonthExcel = async () => {
    const blob = preparedMonthBlob || (await buildSelectedMonthExcelBlob());
    const summaryText =
      whatsAppMessage.trim() ||
      buildWhatsAppSummaryMessage({
        selectedMonth,
        monthReports: selectedMonthReports,
        alertSettings: settings,
        excelFilename: selectedMonthExcelFilename,
      });

    const outcome = await shareExcelBlobNatively({
      blob,
      filename: selectedMonthExcelFilename,
      title: `تقرير متابعة البلاغات — ${selectedMonth}`,
      text: summaryText,
    });

    if (outcome.shared) {
      setWhatsAppModalOpen(false);
      setImportFeedback({
        type: 'success',
        message: `تمت مشاركة ملف إكسيل شهر ${selectedMonth} (${selectedMonthExcelFilename}) بنجاح.`,
      });
      return;
    }

    if (outcome.method === 'cancelled') {
      return;
    }

    triggerBlobDownload(blob, selectedMonthExcelFilename);
    openWhatsAppShareModal(
      `تم تنزيل ملف "${selectedMonthExcelFilename}" إلى جهازك. المتصفح الحالي لا يدعم مشاركة الملفات مباشرة؛ يمكنك فتح الواتساب أدناه وإرفاق الملف.`
    );
  };

  const handleImportExcel = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const result = await parseExcelWorkbookBuffer(
        buffer,
        customColumns,
        reports
      );

      if (result.reviewRows.length === 0) {
        setImportFeedback({
          type: 'error',
          message: `لم يتم العثور على صفوف بيانات داخل الملف "${file.name}". تأكد من وجود أعمدة مثل (أمر العمل / الموقع / نوع البلاغ).`,
        });
        return;
      }

      if (result.hasIssues) {
        // Ask the user interactively how to handle every issue/duplicate
        setPendingImportReview({
          fileName: file.name,
          reviewRows: result.reviewRows,
          newCustomColumns: result.newCustomColumns,
          skippedBlankRows: result.skippedRows,
        });
        return;
      }

      const updatedCols =
        result.newCustomColumns.length > 0
          ? [...customColumns, ...result.newCustomColumns]
          : customColumns;
      if (result.newCustomColumns.length > 0) {
        setCustomColumns(updatedCols);
      }

      const nextReports = [...reports, ...result.records];
      setReports(nextReports);
      const nextMonth = result.records.some((r) => r.monthYear === selectedMonth)
        ? selectedMonth
        : result.records[0].monthYear;
      setSelectedMonth(nextMonth);
      setSheets((prevSheets) =>
        buildMonthlySheetsFromReports(
          nextReports,
          updatedCols,
          knownLocations,
          nextMonth,
          prevSheets
        )
      );
      setSearchQuery('');
      if (settings.autoSyncEnabled) {
        triggerSyncPulse();
      }

      const monthNamesSummary = result.sheetSummaries
        .map((s) =>
          s.monthYear
            ? `${formatArabicMonthLabel(s.monthYear)} (${s.rowCount})`
            : `${s.sheetName} (${s.rowCount})`
        )
        .join(' · ');

      const parts = [
        `تم استيراد ${result.records.length} بلاغ من "${file.name}" عبر ${
          result.sheetSummaries.length || 1
        } صفحة`,
      ];
      if (monthNamesSummary) {
        parts.push(`وتوزيعها على الأشهر: ${monthNamesSummary}`);
      }
      if (result.newCustomColumns.length > 0) {
        parts.push(`وإضافة ${result.newCustomColumns.length} عمود مخصص تلقائياً`);
      }

      setImportFeedback({
        type: 'success',
        message: parts.join(' '),
      });
      logActivity(
        createActivityEntry({
          action: 'import',
          summary: `استيراد تلقائي لـ ${result.records.length} بلاغ من الملف "${file.name}" عبر ${result.sheetSummaries.length || 1} صفحة`,
        })
      );
    } catch {
      setImportFeedback({
        type: 'error',
        message: `تعذر قراءة ملف الإكسيل "${file.name}". يرجى التأكد من أن الملف بصيغة .xlsx صالحة.`,
      });
    }
  };

  const handleConfirmImportReview = (payload: ExcelImportResolutionPayload) => {
    if (!pendingImportReview) return;

    const updatedCols =
      payload.newCustomColumns.length > 0
        ? [...customColumns, ...payload.newCustomColumns]
        : customColumns;
    if (payload.newCustomColumns.length > 0) {
      setCustomColumns(updatedCols);
    }

    const updateMap = new Map(
      payload.recordsToUpdate.map((u) => [u.targetId, u.record])
    );
    const updated = reports.map((rec) => {
      const replacement = updateMap.get(rec.id);
      return replacement ? { ...replacement, id: rec.id } : rec;
    });
    const nextReports = [...updated, ...payload.recordsToAdd];
    setReports(nextReports);

    const firstImported =
      payload.recordsToAdd[0] || payload.recordsToUpdate[0]?.record;
    const nextMonth =
      firstImported &&
      ![
        ...payload.recordsToAdd,
        ...payload.recordsToUpdate.map((u) => u.record),
      ].some((r) => r.monthYear === selectedMonth)
        ? firstImported.monthYear
        : selectedMonth;
    setSelectedMonth(nextMonth);
    setSheets((prevSheets) =>
      buildMonthlySheetsFromReports(
        nextReports,
        updatedCols,
        knownLocations,
        nextMonth,
        prevSheets
      )
    );

    if (
      (payload.recordsToAdd.length > 0 || payload.recordsToUpdate.length > 0) &&
      settings.autoSyncEnabled
    ) {
      triggerSyncPulse();
    }

    setSearchQuery('');
    const parts = [
      `تم اعتماد الاستيراد من "${pendingImportReview.fileName}": إضافة ${payload.recordsToAdd.length} بلاغ`,
    ];
    if (payload.recordsToUpdate.length > 0) {
      parts.push(`تحديث ${payload.recordsToUpdate.length} سجل`);
    }
    if (payload.skippedCount > 0) {
      parts.push(`تجاهل ${payload.skippedCount} صف بناءً على اختيارك`);
    }
    if (payload.newCustomColumns.length > 0) {
      parts.push(`إضافة ${payload.newCustomColumns.length} عمود مخصص`);
    }

    setImportFeedback({
      type: 'success',
      message: parts.join(' · '),
    });

    const summaryParts: string[] = [];
    if (payload.recordsToAdd.length > 0) {
      summaryParts.push(`إضافة ${payload.recordsToAdd.length} جديد`);
    }
    if (payload.recordsToUpdate.length > 0) {
      summaryParts.push(`تحديث ${payload.recordsToUpdate.length} سجل`);
    }
    if (payload.skippedCount > 0) {
      summaryParts.push(`تجاهل ${payload.skippedCount}`);
    }
    logActivity(
      createActivityEntry({
        action: 'import',
        summary: `اعتماد استيراد مراجع من "${pendingImportReview.fileName}": ${summaryParts.join('، ') || 'اكتملت المراجعة'}`,
      })
    );

    setPendingImportReview(null);
  };

  return (
    <>
      <div className="no-print min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
        {/* Top Bar Contract: 3 zones separated by gap-8 */}
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30 transition-colors">
        <div className="max-w-[1380px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('workspace');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            نظام متابعة البلاغات
          </a>

          <nav
            aria-label="التنقل الرئيسي"
            className="flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <button
              type="button"
              onClick={() => setActiveTab('workspace')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === 'workspace'
                  ? 'border-[#1E3A5F] dark:border-sky-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              لوحة البلاغات
            </button>
            <button
              type="button"
              data-testid="nav-excel-editor-btn"
              onClick={() => setActiveTab('sheet')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === 'sheet'
                  ? 'border-[#1E3A5F] dark:border-sky-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              محرر إكسيل
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('python')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === 'python'
                  ? 'border-[#1E3A5F] dark:border-sky-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              كود بايثون (PyQt6)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('excel')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === 'excel'
                  ? 'border-[#1E3A5F] dark:border-sky-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              تنسيق Excel
            </button>
          </nav>

          <div className="shrink-0">
            <a
              href="/api/python-zip"
              download="balaghat_tracker_pyqt6.zip"
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              تحميل مشروع بايثون ZIP
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 space-y-5">
        {activeTab === 'workspace' && (
          <>
            {/* Workspace OneDrive & Theme Toolbar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 transition-colors">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span
                  data-testid="sync-status-indicator"
                  className={`inline-flex items-center gap-1.5 font-semibold ${
                    syncState === 'syncing'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {syncState === 'syncing' ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  )}
                  {syncState === 'syncing' ? 'جاري الرفع...' : 'متصل ومحدّث'}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <span className="text-slate-600 dark:text-slate-300">
                  الوضع:{' '}
                  <strong className="text-slate-800 dark:text-slate-100">
                    {settings.syncMode === 'graph_api'
                      ? 'Microsoft Graph API'
                      : 'مجلد OneDrive المحلي'}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  آخر تحديث: <span className="font-mono-num">{lastSyncedAt}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="theme-toggle-btn"
                  onClick={() => setIsDarkMode((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  {isDarkMode ? (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      الوضع النهاري
                    </>
                  ) : (
                    <>
                      <Moon className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
                      الوضع الليلي
                    </>
                  )}
                </button>
                <button
                  type="button"
                  data-testid="activity-log-btn"
                  onClick={() => setActivityLogOpen(true)}
                  className="relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                  title="سجل النشاطات والتعديلات السابقة للمساعدة في تتبع الأخطاء"
                >
                  <History className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>سجل النشاطات</span>
                  {activityLogs.length > 0 && (
                    <span
                      data-testid="activity-log-count-badge"
                      className="inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-bold font-mono-num rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700"
                    >
                      {activityLogs.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={triggerSyncPulse}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  مزامنة فورية
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                  إعدادات OneDrive والتنبيهات
                </button>
              </div>
            </div>

            {importFeedback && (
              <div
                role="status"
                data-testid="excel-import-feedback"
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
                  importFeedback.type === 'success'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                    : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200'
                }`}
              >
                <span>{importFeedback.message}</span>
                <button
                  type="button"
                  aria-label="إغلاق إشعار الاستيراد"
                  onClick={() => setImportFeedback(null)}
                  className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-9 min-w-0 space-y-5">
                <ReportForm
                  draft={draft}
                  editingId={editingId}
                  knownLocations={knownLocations}
                  customColumns={customColumns}
                  alertSettings={settings}
                  validationErrors={validationErrors}
                  onChange={handleDraftChange}
                  onSubmit={handleSubmit}
                  onReset={handleReset}
                />

                <ReportsTable
                  reports={filteredReports}
                  customColumns={customColumns}
                  alertSettings={settings}
                  months={availableMonths}
                  selectedMonth={selectedMonth}
                  searchQuery={searchQuery}
                  exportMode={exportMode}
                  exportFormat={exportFormat}
                  onMonthChange={setSelectedMonth}
                  onSearchChange={setSearchQuery}
                  onExportModeChange={setExportMode}
                  onExportFormatChange={setExportFormat}
                  onEdit={handleEditRecord}
                  onDelete={handleDeleteRecord}
                  onExportExcel={handleExportExcel}
                  onImportExcel={handleImportExcel}
                  onOpenPdfPreview={() => setPdfPreviewOpen(true)}
                  onOpenColumnsModal={() => setCustomColumnsOpen(true)}
                  onOpenWhatsAppShare={() => openWhatsAppShareModal(null)}
                  onShareMonthExcel={() => void handleShareSelectedMonthExcel()}
                  onUpdateCustomCell={handleUpdateCustomCell}
                />

                <ReportsAnalyticsSection
                  reports={reports}
                  selectedMonth={selectedMonth}
                  isDarkMode={isDarkMode}
                />
              </div>

              <div className="xl:col-span-3 xl:sticky xl:top-20">
                <AlertsBanner
                  alerts={visibleAlerts}
                  dismissedCount={dismissedAlertsCount}
                  selectedMonth={selectedMonth}
                  maxDelayThreshold={settings.maxDelayMinutesThreshold}
                  approachingWindow={settings.approachingMinutesWindow}
                  alertsEnabled={settings.alertsEnabled}
                  onFocusReport={(reportId) => {
                    const target = reports.find((r) => r.id === reportId);
                    if (target) {
                      setSelectedMonth(target.monthYear);
                      setSearchQuery(target.workOrder);
                    }
                  }}
                  onDismissAlert={(alertId) =>
                    setDismissedAlertIds((prev) => [...prev, alertId])
                  }
                  onRestoreDismissed={() => setDismissedAlertIds([])}
                  onOpenSettings={() => setSettingsOpen(true)}
                />
              </div>
            </div>
          </>
        )}

        {activeTab === 'sheet' && (
          <ExcelWorkspaceView
            sheets={sheets}
            activeSheetId={activeSheetId}
            reports={reports}
            customColumns={customColumns}
            knownLocations={knownLocations}
            selectedMonth={selectedMonth}
            autoSyncToTable={autoSyncSheetToTable}
            onChangeSheets={(updater, nextActiveId) => {
              setSheets((prev) => updater(prev));
              if (nextActiveId) setActiveSheetId(nextActiveId);
            }}
            onSelectActiveSheet={setActiveSheetId}
            onToggleAutoSyncToTable={setAutoSyncSheetToTable}
            onSyncRecordsToTable={({
              validRecords,
              newCustomColumns,
              sheetId,
              updatedRowReportIds,
            }) => {
              if (newCustomColumns.length > 0) {
                setCustomColumns((prev) => [...prev, ...newCustomColumns]);
              }
              if (validRecords.length > 0) {
                setReports((prev) => {
                  const byId = new Map(prev.map((r) => [r.id, r]));
                  const byWo = new Map(prev.map((r) => [r.workOrder.trim(), r]));
                  const next = [...prev];
                  for (const rec of validRecords) {
                    const target =
                      byId.get(rec.id) || byWo.get(rec.workOrder.trim());
                    if (target) {
                      const idx = next.findIndex((x) => x.id === target.id);
                      if (idx !== -1) {
                        next[idx] = { ...rec, id: target.id };
                      }
                    } else {
                      next.push(rec);
                    }
                  }
                  return next;
                });
                if (settings.autoSyncEnabled) {
                  triggerSyncPulse();
                }
              }
              setSheets((prev) =>
                prev.map((s) =>
                  s.id === sheetId
                    ? { ...s, rowReportIds: updatedRowReportIds }
                    : s
                )
              );
            }}
            onSyncMultipleSheetsToTable={({
              validRecords,
              newCustomColumns,
              rowIdsBySheetId,
              targetMonthToSelect,
            }) => {
              if (newCustomColumns.length > 0) {
                setCustomColumns((prev) => [...prev, ...newCustomColumns]);
              }
              if (validRecords.length > 0) {
                setReports((prev) => {
                  const byId = new Map(prev.map((r) => [r.id, r]));
                  const byWo = new Map(prev.map((r) => [r.workOrder.trim(), r]));
                  const next = [...prev];
                  for (const rec of validRecords) {
                    const target =
                      byId.get(rec.id) || byWo.get(rec.workOrder.trim());
                    if (target) {
                      const idx = next.findIndex((x) => x.id === target.id);
                      if (idx !== -1) {
                        next[idx] = { ...rec, id: target.id };
                      }
                    } else {
                      next.push(rec);
                    }
                  }
                  return next;
                });
                if (settings.autoSyncEnabled) {
                  triggerSyncPulse();
                }
              }
              if (targetMonthToSelect) {
                setSelectedMonth(targetMonthToSelect);
              }
              setSheets((prev) =>
                prev.map((s) =>
                  rowIdsBySheetId[s.id]
                    ? { ...s, rowReportIds: rowIdsBySheetId[s.id] }
                    : s
                )
              );
            }}
            onOpenMonthReport={(monthYear) => {
              setSelectedMonth(monthYear);
              setSearchQuery('');
              setActiveTab('workspace');
            }}
          />
        )}

        {activeTab === 'python' && <PythonCodeStudio />}

        {activeTab === 'excel' && <ExcelSpecView />}
      </main>

      <OneDriveSettingsModal
        isOpen={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          setSettings(next);
          triggerSyncPulse();
        }}
      />

      <CustomColumnsModal
        isOpen={customColumnsOpen}
        columns={customColumns}
        onClose={() => setCustomColumnsOpen(false)}
        onAddColumn={handleAddCustomColumn}
        onRenameColumn={handleRenameCustomColumn}
        onDeleteColumn={handleDeleteCustomColumn}
      />

      <ExcelImportReviewModal
        isOpen={Boolean(pendingImportReview)}
        fileName={pendingImportReview?.fileName || ''}
        reviewRows={pendingImportReview?.reviewRows || []}
        newCustomColumns={pendingImportReview?.newCustomColumns || []}
        onClose={() => setPendingImportReview(null)}
        onConfirm={handleConfirmImportReview}
      />

      <WhatsAppShareModal
        isOpen={whatsAppModalOpen}
        selectedMonth={selectedMonth}
        monthReportsCount={selectedMonthReports.length}
        exceededCount={
          settings.maxDelayMinutesThreshold > 0
            ? selectedMonthReports.filter(
                (r) =>
                  r.assignmentDelayMinutes > settings.maxDelayMinutesThreshold
              ).length
            : 0
        }
        maxDelayThreshold={settings.maxDelayMinutesThreshold}
        excelFilename={selectedMonthExcelFilename}
        recipientPhone={whatsAppPhone}
        messageText={whatsAppMessage}
        initialNotice={whatsAppNotice}
        isElectron={isElectronEnvironment()}
        canWebShareFiles={supportsWebFileShare(selectedMonthExcelFilename)}
        onRecipientPhoneChange={setWhatsAppPhone}
        onMessageChange={setWhatsAppMessage}
        onExportAndOpenWhatsAppDesktop={handleElectronExportAndOpenWhatsApp}
        onShareFileNatively={handleShareSelectedMonthExcel}
        onDownloadExcelOnly={handleDownloadSelectedMonthExcelOnly}
        onClose={() => setWhatsAppModalOpen(false)}
      />

      <ActivityLogModal
        isOpen={activityLogOpen}
        logs={activityLogs}
        onClose={() => setActivityLogOpen(false)}
        onClearLogs={() => setActivityLogs([])}
        onFocusReport={(reportId) => {
          const target = reports.find((r) => r.id === reportId);
          if (target) {
            setSelectedMonth(target.monthYear);
            setSearchQuery(target.workOrder);
            setActiveTab('workspace');
            setActivityLogOpen(false);
          }
        }}
      />
      </div>

      <PrintPdfReport
        isOpen={pdfPreviewOpen}
        reports={exportMode === 'selected_month' ? filteredReports : reports}
        customColumns={customColumns}
        selectedMonth={
          exportMode === 'selected_month' ? selectedMonth : 'جميع السجلات'
        }
        maxDelayThreshold={settings.maxDelayMinutesThreshold}
        onClose={() => setPdfPreviewOpen(false)}
      />
    </>
  );
}
