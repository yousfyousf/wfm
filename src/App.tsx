import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  X,
  User,
  Sparkles,
  Bell,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  CloudUpload,
  CloudAlert,
  Save,
  Layers,
  Pin,
  RefreshCw,
  RotateCcw,
  Volume2,
  VolumeX,
  StickyNote,
  MessageSquare,
  ChevronDown,
  Grid,
  Languages,
} from 'lucide-react';
import {
  CUSTOM_COLUMN_TYPE_LABELS,
  DEFAULT_CONTRACTORS,
  DEFAULT_LOCATIONS,
  DEFAULT_REPORT_TYPES,
  calculateAssignmentMinutes,
  normalizeReportRecords,
  normalizeReportRecord,
  createCustomColumn,
  dedupeAssignmentIssueCustomColumns,
  isAssignmentIssueAlias,
  normalizeCustomColumnType,
  renameCustomColumn,
  removeCustomColumn,
  updateCustomColumnType,
  evaluateReportAlerts,
  DEFAULT_CUSTOM_TYPE_ALERTS,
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
  BASE_EXCEL_SPEC_COLUMNS,
  type CustomColumn,
  type CustomColumnType,
  type DelayStatusFilter,
  type ExportGroupingMode,
  type OneDriveSettings,
  type ReportDraft,
  type ReportRecord,
} from './utils/reportLogic';
import { exportReportsToExcelBlob } from './utils/excelExport';
import { historicalReportFilename } from './utils/exportFilenames';
import { getDashboardClockNow, synchronizeDashboardClock } from './utils/dashboardClock';
import { createSingleFlightGate } from './utils/singleFlight';
import {
  filterReportsForExcel,
  type ReportExcelFilters,
} from './utils/reportExportFilters';
import {
  parseExcelWorkbookBuffer,
  type ExcelImportRowReview,
} from './utils/excelImport';
import { ReportForm } from './components/ReportForm';
import { ReportsTable } from './components/ReportsTable';
import { WorkspaceKpiStatCards } from './components/WorkspaceKpiStatCards';
import { OneDriveSettingsModal } from './components/OneDriveSettingsModal';
import { ExcelSpecView, type ExcelHubSubsectionId } from './components/ExcelSpecView';
const ReportsAnalyticsSection = lazy(() =>
  import('./components/ReportsAnalyticsSection').then((m) => ({
    default: m.ReportsAnalyticsSection,
  }))
);
import { AlertsBanner } from './components/AlertsBanner';
import {
  PrintPdfReport,
  type PrintPdfExportFormat,
} from './components/PrintPdfReport';
import type { PdfCardsFilterContext } from './utils/pdfCardsSummary';
import {
  ExcelImportReviewModal,
  type ExcelImportResolutionPayload,
} from './components/ExcelImportReviewModal';
import { WhatsAppShareModal } from './components/WhatsAppShareModal';
import { ActivityLogModal } from './components/ActivityLogModal';
import { DelayReasonPromptModal } from './components/DelayReasonPromptModal';
import {
  DEVICE_SECRET_STORAGE_KEY,
  OPERATOR_SESSION_STORAGE_KEY,
  ackPendingDualDeletes,
  areAllBackendEndpointsCoolingDown,
  ensureOperatorSessionToken,
  flushTelemetryQueue,
  formatSyncDiagnosticSummary,
  getLastSyncDiagnostic,
  hasCachedOperatorToken,
  hasDirtyWorkspaceSnapshot,
  hydrateTelemetryQueueFromIdb,
  mergeRestoredReportsSafely,
  restoreUserWorkspaceFromDashboard,
  sendTelemetryAction,
  subscribeDeviceBanned,
  subscribeOperatorPasswordGateRequest,
  clearOperatorPasswordGateRequest,
  syncUserWorkspaceSnapshot,
  type DeviceBanEventPayload,
  type WorkspaceRestoreResult,
} from './utils/telemetrySync.ts';
import { hydrateSecureTokenStorage } from './utils/secureTokenStorage.ts';
import {
  bindRecordToAccount,
  classifyIncomingReport,
  deduplicateRecordsStrict,
} from './utils/syncIdentityAndDedupe.ts';
import {
  undoBulkEditSnapshot,
  type BulkEditSnapshot,
} from './utils/bulkEditLogic';
import {
  createInitialBackgroundUpdateState,
  evaluateUpdateResultToBackgroundState,
  resolveBackgroundUpdateIntervalMs,
  savePersistedBackgroundUpdateMeta,
  shouldRunBackgroundUpdateCheck,
  verifyLocalSessionIntegrityForUpdate,
  type BackgroundUpdateState,
} from './utils/backgroundUpdateCoordinator.ts';
import {
  loadDesktopBackgroundSettings,
  saveDesktopBackgroundSettings,
  subscribeDesktopBackgroundEvents,
  syncDesktopBackgroundSettingsToElectron,
  type DesktopBackgroundSettings,
} from './utils/desktopBackgroundMode.ts';
import {
  createInitialAndroidBackgroundRuntimeState,
  executeAndroidBoundedPauseFlush,
  executeAndroidResumeSyncCycle,
  loadAndroidBackgroundSettings,
  saveAndroidBackgroundSettings,
  subscribeAndroidLifecycleAndNetworkEvents,
  type AndroidBackgroundRuntimeState,
  type AndroidBackgroundSyncSettings,
  type AndroidResumeTriggerReason,
} from './utils/androidBackgroundSync.ts';
const OwnerDashboardView = lazy(() =>
  import('./components/OwnerDashboardView.tsx').then((m) => ({ default: m.OwnerDashboardView }))
);
const DashboardStaffView = lazy(() =>
  import('./components/DashboardStaffView.tsx').then((m) => ({ default: m.DashboardStaffView }))
);
import { useLanguage } from './utils/i18n';
import { CustomColumnsModal } from './components/CustomColumnsModal';
const AiHqPanel = lazy(() =>
  import('./components/AiHqPanel').then((m) => ({
    default: m.default,
  }))
);

const ComprehensiveAnalyticsView = lazy(() =>
  import('./components/ComprehensiveAnalyticsView').then((m) => ({
    default: m.ComprehensiveAnalyticsView,
  }))
);
import {
  SaveFileAsModal,
  type PendingSaveFileRequest,
} from './components/SaveFileAsModal';
import {
  createActivityEntry,
  compareReportChanges,
  loadActivityLogs,
  saveActivityLogs,
  type ActivityLogEntry,
  type FieldChange,
} from './utils/activityLog';
import {
  deleteIdbValue,
  loadIdbValue,
  loadIdbValueResult,
  requestPersistentStorage,
  mergePreservedActivityLogs,
  mergePreservedCustomColumns,
  mergePreservedReports,
  runSafeUpgradeMigrationIfNeeded,
  saveIdbValue,
  shouldDropLocalStorageCopy,
  saveReports,
} from './utils/appStorage';
import {
  addTombstone,
  clearTombstone,
  filterTombstoned,
  filterTombstonedSchemas,
  loadTombstones,
  tombstoneIdSet,
  DELETED_CUSTOM_COLUMNS_KEY,
  DELETED_TEMPLATE_TABS_KEY,
} from './utils/deletionTombstones';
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
import {
  buildAutoBackupFilename,
  buildSQLiteBackupSql,
  getAutoBackupSnapshot,
  getTodayISO,
  mergeRestoredCustomColumns,
  mergeRestoredReports,
  parseAutoBackupJsonPayload,
  runAutoBackup,
  shouldRunDailyAutoBackup,
} from './utils/autoBackup';
import {
  buildDailyBrowserNotificationPayload,
  buildExceededReportPushPayload,
  dispatchBrowserDailySummaryNotification,
  dispatchExceededReportPushNotification,
  filterExceededReportsForPush,
  getBrowserNotificationPermission,
  isReportRegisteredOnDate,
  parseDailySummaryDeepLink,
  parseOpenReportDeepLink,
  registerPushServiceWorker,
  requestBrowserNotificationPermission,
  shouldDispatchDailyBrowserNotification,
  sendEmailSummaryNotification,
  type DailySummaryFocusMode,
  type ParsedOpenReportDeepLink,
} from './utils/browserNotification';
import { SplashScreen } from './components/SplashScreen';
import { UserRegistrationModal } from './components/UserRegistrationModal';
import {
  OperatorPasswordGate,
  type OperatorPasswordGateMode,
} from './components/OperatorPasswordGate';
import { WelcomeSplashScreenModal } from './components/WelcomeSplashScreenModal';
import { AppUpdateModal } from './components/AppUpdateModal';
import { ComposioModal } from './components/ComposioModal';
import { AppLockModal } from './components/AppLockModal';
import {
  changeDataLockPasscode,
  disableDataLock,
  enableDataLock,
  isDataLockEnabled,
  saveEncryptedReportsPayload,
  verifyAndUnlockDataLock,
  wipeLockedLocalData,
} from './utils/dataProtection';
import {
  CURRENT_APP_VERSION,
  SESSION_UPDATED_TOAST_KEY,
  checkAppUpdates,
  compareSemver,
  loadOperatorProfile,
  performInAppUpdate,
  mergeUpdateCheckResults,
  saveOperatorProfile,
  type AppUpdateCheckResult,
  type InAppUpdateProgress,
  type OperatorProfile,
} from './utils/operatorProfile';
import {
  fetchSyncApprovalStatus,
  loginWithCredentials,
  recoverOperatorPassword,
  requestSyncAccess,
  type UserApprovalStatusResult,
} from './utils/userApproval';
import {
  createRealtimeSyncEvent,
  enqueueSyncEvent,
  flushSyncQueue as flushSharedSyncQueue,
  loadSyncQueue,
  loadSyncQueueWithIdbFallback,
  performLoginBackupToDrive,
  resolveEffectiveDriveWebhookUrl,
  saveSyncQueue,
  type RealtimeSyncActionType,
  type RealtimeSyncEvent,
} from './utils/realtimeOneDriveSync';
import { useAppearance } from './utils/appearance';
import { AppearanceModal, AppearanceTriggerButton } from './components/AppearanceModal';
import SyncStatusModal from './components/SyncStatusModal';
import { SudokuGameModal } from './components/SudokuGameModal';
import { BrandLogoIcon } from './components/BrandLogoIcon';
import { triggerDownloadFromBlob } from './utils/bulkExport';
import {
  DEFAULT_PROGRAM_NAME_AR,
  DEFAULT_PROGRAM_NAME_EN,
  FIXED_SYSTEM_BRAND_AR,
  FIXED_SYSTEM_BRAND_EN,
  getFixedSystemBrandTitle,
  getStoredColumnTitles,
  getStoredProgramName,
  PROGRAM_PROFILE_EVENT,
  setStoredColumnTitles,
  setStoredProgramName,
  upsertAppliedTemplateTab,
} from './utils/programProfile';
import {
  DEFAULT_EXCEL_STYLE_CONFIG,
  loadExcelStyleConfig,
  resetExcelStyleConfig,
  saveExcelStyleConfig,
  type ExcelTableStyleConfig,
} from './utils/excelStyleConfig';
import {
  loadAnalyticsPanelsConfig,
  normalizeAnalyticsPanels,
  saveAnalyticsPanelsConfig,
  type AnalyticsPanelConfigItem,
} from './utils/analyticsConfig';
import {
  publishUiTemplate,
  recordTemplateTrial,
  type PublicSharedTemplate,
} from './utils/templatesClient';
import {
  MAIN_WORKSPACE_TEMPLATE_ID,
  applyFormattingBundleToSchema,
  createSchemaFromTemplate,
  mergeTemplateWorkspaceSchemaMaps,
  loadTemplateSchemasMap,
  mutateSchemaAddCustomColumn,
  mutateSchemaChangeCustomColumnType,
  mutateSchemaColumnWidth,
  mutateSchemaDeleteAnyColumn,
  mutateSchemaDeleteCustomColumn,
  mutateSchemaExcelFilename,
  mutateSchemaRenameColumn,
  mutateSchemaRestoreAllColumns,
  mutateSchemaRestoreHiddenColumn,
  resolveTargetSchema,
  saveTemplateSchemasMap,
  type TemplateSwitcherTarget,
  type TemplateWorkspaceSchema,
} from './utils/templateWorkspaceConfig';
import {
  sanitizeColumnWidthsMap,
  sanitizeExcelFilename,
} from './utils/excelExportStability';
import { builtinTemplateColumns } from './utils/templateWorkspaceConfig';
import {
  applyFlowmeterCarryForward,
  isFlowmeterTemplate,
} from './utils/flowmeterLogic';
import { loadFlowmeterStored } from './utils/flowmeterStorage';
import { customerAnalyticsRecords, meterRegistryAnalyticsRecords } from './utils/templateAnalytics';
import type { CustomerInfoState } from './utils/customerInfoTemplate';
import type { MeterRegistryState } from './utils/meterBarcode';
import { listIdbKeys } from './utils/appStorage';
import {
  codeTemplateAnalyticsRecords,
  flowmeterMonthlyAnalyticsRecords,
  parseCodeTemplateValues,
} from './utils/templateAnalyticsData';
import {
  prepareDraftForDynamicSubmit,
  resolveDynamicFormModel,
  validateDynamicTemplateDraft,
} from './utils/dynamicTemplateForm';
import {
  normalizeAndEnsureTemplateCompatibility,
  toApplicableSharedTemplate,
} from './utils/templateSchema';
import { ExcelStyleCustomizerModal } from './components/ExcelStyleCustomizerModal';
import { ProgramCustomizerModal } from './components/ProgramCustomizerModal';
import { ProfileView } from './components/ProfileView';
const PostsFeedView = lazy(() =>
  import('./components/PostsFeedView').then((m) => ({ default: m.PostsFeedView }))
);
import { ActiveTemplateInspectionView } from './components/ActiveTemplateInspectionView';
const WhatsAppImportModal = lazy(() =>
  import('./components/WhatsAppImportModal').then((m) => ({ default: m.WhatsAppImportModal }))
);
import {
  fetchChatThreads,
  fetchCommunityPostReadState,
  fetchCommunityNotificationPostsPage,
  flushChatOfflineOutbox,
  flushCommentsOfflineOutbox,
  flushPostsOfflineOutbox,
  hydrateSocialOutboxesFromIdb,
  markCommunityPostsSeen,
  syncRemoteProfanityRules,
} from './utils/socialClient';
import {
  flushCloudNotesSync,
  hydrateNotesFromIdb,
  loadLocalNotes,
  mergeCloudAndLocalNotes,
  normalizeNotesArray,
  saveLocalNotes,
} from './utils/notesStorage';
import {
  IDB_CUSTOM_TEMPLATES_KEY,
  IDB_TEMPLATE_SCHEMAS_KEY,
  computeOutboxCounts,
  releaseSyncingIndicatorSafe,
  runOrderedOutboxFlush,
  setLastSyncError,
  subscribeOutboxStatus,
  writeTemplateReportsResilient,
  type OutboxStatusSnapshot,
} from './utils/outboxQueue';
import { getOrCreateDeviceId } from './utils/telemetrySync';
import {
  coalesceNotifications,
  ensureAndroidNotificationPermission,
  isAndroidLocalNotificationsAvailable,
  notifyAndroidLocal,
} from './utils/androidLocalNotifications';
import {
  detectNewCommunityItems,
  loadNotifSoundEnabled,
  playCommunityNotificationChime,
  saveNotifSoundEnabled,
  type CommunityNotificationItem,
} from './utils/communityNotifications';
import { installInteractionSoundUnlock } from './utils/interactionSounds';
import { backoffDelayMs } from './utils/adaptiveSync';
import { installScrollPerfGuard } from './utils/scrollPerf';
import { BackgroundJobsIndicator } from './components/BackgroundJobsIndicator';
import {
  pickHighestPriorityAudioAlert,
  playResolvedAlertAudio,
  unlockAlertAudioContext,
} from './utils/alertAudio';
import { DashboardLoginModal } from './components/DashboardLoginModal';
import {
  DASHBOARD_SESSION_STORAGE_KEY,
  checkDashboardServerSession,
  isDashboardPathRequested,
  loadPersistedDashboardSession,
  logoutDashboardServerSession,
  resolveDashboardViewKind,
  subscribeDashboardSessionChanged,
  syncDashboardLocationBar,
} from './utils/dashboardAuth';

import {
  STORAGE_REPORTS_KEY,
  STORAGE_SETTINGS_KEY,
  STORAGE_CUSTOM_COLS_KEY,
  STORAGE_DARK_MODE_KEY,
  STORAGE_WHATSAPP_PHONE_KEY,
  STORAGE_ACTIVITY_LOGS_KEY,
  STORAGE_PUSHED_EXCEEDED_KEY,
  IDB_REPORTS_KEY,
  IDB_ACTIVITY_LOGS_KEY,
  IDB_CUSTOM_COLS_KEY,
  STORAGE_CUSTOM_EXCEL_ORDER_KEY,
  IDB_CUSTOM_EXCEL_ORDER_KEY,
  STORAGE_COLUMN_TITLES_KEY,
  IDB_COLUMN_TITLES_KEY,
  STORAGE_HIDDEN_EXCEL_COLUMNS_KEY,
  IDB_HIDDEN_EXCEL_COLUMNS_KEY,
  STORAGE_READ_ALERTS_KEY,
  STORAGE_DELETED_REPORT_IDS_KEY,
  loadLocalDeletedReportIds,
  recordLocalDeletedReportIds,
  ActiveTab,
  LazyViewFallback,
  makeInitialDraft,
  DEFAULT_ONEDRIVE_SETTINGS,
  normalizePrunedSettings,
  HIDE_DEFAULT_WORKSPACE_KEY,
  PINNED_PRIMARY_TAB_KEY,
} from './app/appConstants';

export default function App() {
  const [appliedTemplateTabs, setAppliedTemplateTabs] = useState<Array<{ id: string; name: string; template: PublicSharedTemplate }>>(() => {
    try {
      const raw = localStorage.getItem('balaghat_applied_template_tabs_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [isDefaultWorkspaceHidden, setIsDefaultWorkspaceHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HIDE_DEFAULT_WORKSPACE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [pinnedPrimaryTabId, setPinnedPrimaryTabId] = useState<string>(() => {
    try {
      return localStorage.getItem(PINNED_PRIMARY_TAB_KEY) || 'workspace';
    } catch {
      return 'workspace';
    }
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    try {
      const tabsRaw = localStorage.getItem('balaghat_applied_template_tabs_v1');
      const tabs = tabsRaw ? (JSON.parse(tabsRaw) as Array<{ id: string }>) : [];
      const hidden = localStorage.getItem(HIDE_DEFAULT_WORKSPACE_KEY) === 'true';
      // لوحة البلاغات هي اللوحة الأساسية عند الفتح دائماً، إلا إذا حذفها
      // المستخدم بعد إضافة قالب آخر (عندها تُفتح أول لوحة قالب).
      if (hidden && Array.isArray(tabs) && tabs.length > 0) {
        return tabs[0].id;
      }
    } catch {}
    return 'workspace';
  });
  const [appLockEnabled, setAppLockEnabled] = useState<boolean>(() => isDataLockEnabled());
  const [isAppLocked, setIsAppLocked] = useState<boolean>(() => isDataLockEnabled());
  const [appLockModalOpen, setAppLockModalOpen] = useState<boolean>(false);
  const activeCryptoKeyRef = useRef<CryptoKey | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSaveFileRequest, setPendingSaveFileRequest] =
    useState<PendingSaveFileRequest | null>(null);
  const [isDashboardView, setIsDashboardView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return isDashboardPathRequested(window);
  });
  const [dashboardLoginModalOpen, setDashboardLoginModalOpen] = useState<boolean>(false);
  const [isDashboardOwnerVerified, setIsDashboardOwnerVerified] = useState<boolean>(false);
  const [isDashboardStaffVerified, setIsDashboardStaffVerified] = useState<boolean>(false);
  const [isDashboardSessionResolved, setIsDashboardSessionResolved] = useState<boolean>(false);
  const [dashboardSessionMeta, setDashboardSessionMeta] = useState<{
    email?: string | null;
    expiresAt?: string | null;
  }>(() => {
    const persisted = loadPersistedDashboardSession();
    return {
      email: persisted?.email || null,
      expiresAt: persisted?.expiresAt || null,
    };
  });

  const {
    appearance,
    isDarkMode,
    autoLowSpecEvaluation,
    updateAppearance,
    selectPreset,
    toggleLightDark,
    resetAppearance,
  } = useAppearance();
  const { language, t, isRtl, toggleLanguage } = useLanguage();
  const [appearanceModalOpen, setAppearanceModalOpen] = useState<boolean>(false);
  const [appearanceModalInitialTab, setAppearanceModalInitialTab] =
    useState<'appearance' | 'tools'>('appearance');
  const [syncModalOpen, setSyncModalOpen] = useState<boolean>(false);
  const [sudokuModalOpen, setSudokuModalOpen] = useState<boolean>(false);
  const [programName, setProgramName] = useState<string>(() => getStoredProgramName(language));
  const [excelStyleConfig, setExcelStyleConfig] = useState<ExcelTableStyleConfig>(() =>
    loadExcelStyleConfig()
  );
  const [excelStyleModalOpen, setExcelStyleModalOpen] = useState<boolean>(false);
  const [programCustomizerOpen, setProgramCustomizerOpen] = useState<boolean>(false);
  const [lastBulkEditSnapshot, setLastBulkEditSnapshot] =
    useState<BulkEditSnapshot | null>(null);
  const [analyticsPanels, setAnalyticsPanels] = useState<AnalyticsPanelConfigItem[]>(() =>
    loadAnalyticsPanelsConfig()
  );
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [unreadPostsCount, setUnreadPostsCount] = useState<number>(0);
  const [notifSoundEnabled, setNotifSoundEnabled] = useState<boolean>(() =>
    loadNotifSoundEnabled()
  );
  const notifSoundEnabledRef = useRef(notifSoundEnabled);
  notifSoundEnabledRef.current = notifSoundEnabled;
  const [communityAlerts, setCommunityAlerts] = useState<CommunityNotificationItem[]>([]);
  const [communityToast, setCommunityToast] = useState<CommunityNotificationItem | null>(null);
  const seenPostIdsRef = useRef<Set<string>>(new Set());
  const seenThreadSigsRef = useRef<Map<string, string>>(new Map());
  const communityReadStateLoadedRef = useRef<boolean>(false);
  const communityPostsBaselineLoadedRef = useRef<boolean>(false);
  const communityThreadsBaselineLoadedRef = useRef<boolean>(false);
  const communityLastSeenPostAtRef = useRef<string | undefined>(undefined);
  const communitySectionRef = useRef<'posts' | 'shorts' | 'chat' | 'notes' | 'games'>('posts');
  const communityPollGateRef = useRef(createSingleFlightGate());
  const [ambientShift, setAmbientShift] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const appliedTemplateTabsRef = useRef(appliedTemplateTabs);
  appliedTemplateTabsRef.current = appliedTemplateTabs;
  const persistCommunityPostsSeen = useCallback(async (
    posts: Array<{ id?: string; createdAt?: string }>,
    initialized = true,
  ): Promise<boolean> => {
    const postIds = posts.map((post) => post.id).filter((id): id is string => Boolean(id));
    const latestPostTime = posts.reduce((latest, post) => {
      const time = post.createdAt ? Date.parse(post.createdAt) : NaN;
      return Number.isFinite(time) ? Math.max(latest, time) : latest;
    }, 0);
    try {
      const result = await markCommunityPostsSeen({
        postIds,
        ...(latestPostTime > 0 ? { lastSeenPostAt: new Date(latestPostTime).toISOString() } : {}),
        initialized,
      });
      if (!result.ok) return false;
      seenPostIdsRef.current = new Set([
        ...seenPostIdsRef.current,
        ...result.seenPostIds,
      ]);
      communityReadStateLoadedRef.current = true;
      if (result.lastSeenPostAt) communityLastSeenPostAtRef.current = result.lastSeenPostAt;
      if (result.initialized) communityPostsBaselineLoadedRef.current = true;
      return true;
    } catch {
      return false;
    }
  }, []);
  const handleCommunityPostsSeen = useCallback((posts: Array<{ id: string; createdAt: string }>) => {
    void persistCommunityPostsSeen(posts, true);
  }, [persistCommunityPostsSeen]);
  const [templateSchemasMap, setTemplateSchemasMap] = useState<
    Record<string, TemplateWorkspaceSchema>
  >(() => loadTemplateSchemasMap());
  const templateSchemasMapRef = useRef(templateSchemasMap);
  templateSchemasMapRef.current = templateSchemasMap;
  const [templateReportsVersion, setTemplateReportsVersion] = useState(0);
  // قراءات قالب الفلوميتر الشهري للتحليل الشامل (مخزنها IndexedDB)
  const [flowmeterAnalyticsReports, setFlowmeterAnalyticsReports] = useState<
    Record<string, ReportRecord[]>
  >({});
  // سجلات قالبَي العملاء وبحث العدادات للتحليل الشامل (IndexedDB)
  const [builtinAnalyticsReports, setBuiltinAnalyticsReports] = useState<{
    customer: ReportRecord[];
    meter: ReportRecord[];
  }>({ customer: [], meter: [] });
  const [excelSpecTargetId, setExcelSpecTargetId] = useState<string>(MAIN_WORKSPACE_TEMPLATE_ID);
  const [excelHubSubsection, setExcelHubSubsection] = useState<ExcelHubSubsectionId>('editor');
  const [excelStyleTargetId, setExcelStyleTargetId] = useState<string>('main_workspace');
  const [lastWorkspaceTemplateId, setLastWorkspaceTemplateId] = useState<string>('workspace_main');

  const collectTemplateReportsMap = useCallback((): Record<string, unknown[]> => {
    const out: Record<string, unknown[]> = {};
    if (typeof window === 'undefined') return out;
    for (const tab of appliedTemplateTabsRef.current) {
      try {
        const raw = window.localStorage.getItem(`balaghat_tpl_workspace_${tab.id}_reports`);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          out[tab.id] = normalizeReportRecords(parsed as ReportRecord[]);
        }
      } catch {
        // ignore storage read errors
      }
    }
    return out;
  }, []);

  const handleToggleNotifSound = useCallback(() => {
    setNotifSoundEnabled((prev) => {
      const next = !prev;
      saveNotifSoundEnabled(next);
      if (next) {
        playCommunityNotificationChime('message', true);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let stopped = false;
    const syncClockIfOnline = () => {
      if (!stopped && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        void synchronizeDashboardClock();
      }
    };
    syncClockIfOnline();
    const interval = window.setInterval(syncClockIfOnline, 60_000);
    window.addEventListener('online', syncClockIfOnline);
    window.addEventListener('focus', syncClockIfOnline);
    return () => {
      stopped = true;
      window.clearInterval(interval);
      window.removeEventListener('online', syncClockIfOnline);
      window.removeEventListener('focus', syncClockIfOnline);
    };
  }, []);

  useEffect(() => {
    runSafeUpgradeMigrationIfNeeded(CURRENT_APP_VERSION);
    void syncRemoteProfanityRules(true);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onTemplateReportsUpdated = () => {
      setTemplateReportsVersion((prev) => prev + 1);
    };
    window.addEventListener('balaghat:template-reports-updated', onTemplateReportsUpdated);
    return () => {
      window.removeEventListener('balaghat:template-reports-updated', onTemplateReportsUpdated);
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'posts') {
      setUnreadPostsCount(0);
    }
    if (activeTab === 'workspace') {
      setLastWorkspaceTemplateId('workspace_main');
      setExcelSpecTargetId(MAIN_WORKSPACE_TEMPLATE_ID);
    } else if (appliedTemplateTabsRef.current.some((t) => t.id === activeTab)) {
      setLastWorkspaceTemplateId(activeTab);
      setExcelSpecTargetId(activeTab);
    }
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined' || appearance.lowSpecMode) {
      setAmbientShift({ x: 0, y: 0 });
      return;
    }
    const win = window as Window & {
      electronPlatform?: {
        onWindowMotion?: (
          cb: (data: { dx: number; dy: number; settled?: boolean }) => void
        ) => () => void;
      };
    };
    const unsubscribe = win.electronPlatform?.onWindowMotion?.((motionData) => {
      if (motionData?.settled) {
        setAmbientShift({ x: 0, y: 0 });
        return;
      }
      const shiftX = Math.max(-28, Math.min(28, -(motionData?.dx || 0) * 0.55));
      const shiftY = Math.max(-22, Math.min(22, -(motionData?.dy || 0) * 0.45));
      setAmbientShift({ x: shiftX, y: shiftY });
    });
    return () => {
      unsubscribe?.();
    };
  }, [appearance.lowSpecMode]);

  const [deviceBanNotice, setDeviceBanNotice] = useState<DeviceBanEventPayload | null>(null);

  // Smooth scrolling everywhere (incl. dashboard): drop backdrop blur while
  // actively scrolling; see utils/scrollPerf.ts.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    return installScrollPerfGuard();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || isDashboardView || deviceBanNotice) return;

    installInteractionSoundUnlock();
    let communityPollFailures = 0;
    let communityNextPollAt = 0;
    const pollCommunityUpdates = async () => {
      if (Date.now() < communityNextPollAt) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        await hydrateSecureTokenStorage([DASHBOARD_SESSION_STORAGE_KEY, OPERATOR_SESSION_STORAGE_KEY]);
        const op = operatorProfileRef.current;
        if (!op.hasCompletedOnboarding || !op.name.trim() || !op.phone.trim()) return;
        const token = await ensureOperatorSessionToken().catch(() => null);
        if (!token) return;
        const [threadsRes, readStateRes] = await Promise.all([
          fetchChatThreads(),
          fetchCommunityPostReadState(),
        ]);
        if (readStateRes.ok) {
          communityReadStateLoadedRef.current = true;
          seenPostIdsRef.current = new Set([
            ...seenPostIdsRef.current,
            ...readStateRes.seenPostIds,
          ]);
          if (readStateRes.lastSeenPostAt) {
            communityLastSeenPostAtRef.current = readStateRes.lastSeenPostAt;
          }
          if (readStateRes.initialized) communityPostsBaselineLoadedRef.current = true;
        }
        const postsList: Array<{
          id: string;
          authorKey: string;
          authorName: string;
          text: string;
          createdAt: string;
        }> = [];
        let postsPollOk = false;
        if (readStateRes.ok) {
          let cursor: string | null = null;
          let completed = false;
          const since = readStateRes.initialized ? readStateRes.lastSeenPostAt : undefined;
          // Current store retention is at most 300 posts; 20 pages of 30 is
          // a hard safety cap. If pagination is incomplete, do not advance the
          // baseline or announce from a partial snapshot.
          for (let pageIndex = 0; pageIndex < 20; pageIndex += 1) {
            const page = await fetchCommunityNotificationPostsPage({ since, cursor, limit: 30 });
            if (!page.ok) break;
            postsList.push(...page.posts);
            if (!page.hasMore) {
              completed = true;
              break;
            }
            if (!page.nextCursor) break;
            cursor = page.nextCursor;
          }
          postsPollOk = completed;
        }
        const canProcessPosts = postsPollOk && communityReadStateLoadedRef.current;
        const threadsList = threadsRes.ok ? threadsRes.threads : [];
        if (postsPollOk || threadsRes.ok) {
          communityPollFailures = 0;
          communityNextPollAt = 0;
        } else {
          communityPollFailures += 1;
          communityNextPollAt =
            Date.now() + backoffDelayMs(communityPollFailures, 25_000);
        }

        if (threadsRes.ok) {
          const totalUnread = threadsList.reduce(
            (sum, t) => sum + (Number(t.unreadCount) || 0),
            0
          );
          setUnreadChatCount(totalUnread);
        }

        const ownKeys = new Set<string>([getOrCreateDeviceId()]);
        const cleanPhone = (operatorProfileRef.current?.phone || '').replace(/\D+/g, '');
        if (cleanPhone) ownKeys.add(`phone:${cleanPhone}`);
        if (threadsRes.callerKey) ownKeys.add(threadsRes.callerKey);

        const isBaseline =
          !communityPostsBaselineLoadedRef.current && !communityThreadsBaselineLoadedRef.current;
        const isPostsBaseline = canProcessPosts && !communityPostsBaselineLoadedRef.current;
        const isThreadsBaseline = threadsRes.ok && !communityThreadsBaselineLoadedRef.current;
        const { notifications, unreadPostsDelta } = detectNewCommunityItems({
          posts: postsList,
          threads: threadsList,
          ownKeys,
          seenPostIds: seenPostIdsRef.current,
          seenThreadSignatures: seenThreadSigsRef.current,
          isBaseline,
          isPostsBaseline,
          isThreadsBaseline,
          lastSeenPostAt: communityLastSeenPostAtRef.current,
          language,
        });
        if (isPostsBaseline) {
          await persistCommunityPostsSeen(postsList, true);
        }
        if (threadsRes.ok) communityThreadsBaselineLoadedRef.current = true;

        // Android local-notification permission (POST_NOTIFICATIONS,
        // Android 13+): asked at most once automatically, only after
        // onboarding. Community post/message notifications are on by
        // default and independent of the (default-off) report OS-push.
        if (
          isBaseline && (canProcessPosts || threadsRes.ok) &&
          isAndroidLocalNotificationsAvailable() &&
          operatorProfileRef.current.hasCompletedOnboarding
        ) {
          void ensureAndroidNotificationPermission({ request: true });
        }

        if (
          unreadPostsDelta > 0 &&
          !(activeTab === 'posts' && communitySectionRef.current === 'posts')
        ) {
          setUnreadPostsCount((prev) => prev + unreadPostsDelta);
        }

        if (notifications.length > 0) {
          setCommunityAlerts((prev) => [...notifications, ...prev].slice(0, 20));
          const latest = notifications[0];
          setCommunityToast(latest);
          playCommunityNotificationChime(latest.kind, notifSoundEnabledRef.current);

          const electronBridge = (
            window as Window & {
              electronPlatform?: {
                showNativeNotification?: (payload: {
                  title: string;
                  body: string;
                }) => Promise<unknown>;
              };
            }
          ).electronPlatform;

          if (electronBridge?.showNativeNotification && document.hidden) {
            void electronBridge.showNativeNotification({
              title: latest.title,
              body: latest.body,
            });
          } else if (
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted' &&
            document.hidden
          ) {
            try {
              new Notification(latest.title, { body: latest.body });
            } catch {
              // ignore browser notification failures
            }
          }

          // Android APK: local notification for newly discovered posts /
          // messages (the default-on notification channel). Fires only
          // while the app process is alive (running, backgrounded-but-not-
          // killed, or on resume/focus poll) — true push to a killed app
          // would need FCM/Firebase setup by the owner. Coalesced + deduped
          // + throttled inside the helper.
          if (isAndroidLocalNotificationsAvailable()) {
            const coalesced = coalesceNotifications(notifications, language);
            if (coalesced) {
              void notifyAndroidLocal({ ...coalesced, language });
            }
          }
        }
      } catch {
        // silent background poll
      }
    };

    const initialTimer = window.setTimeout(() => {
      if (document.visibilityState !== 'hidden' && navigator.onLine !== false) {
        void communityPollGateRef.current.run(pollCommunityUpdates);
      }
    }, 2400);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
      // Skip ticks while every backend origin is in failure cooldown;
      // the first tick after cooldown expiry probes again.
      if (areAllBackendEndpointsCoolingDown()) return;
      void communityPollGateRef.current.run(pollCommunityUpdates);
    }, 25_000);
    const onFocusOrOnline = () => {
      if (document.visibilityState !== 'hidden' && navigator.onLine !== false) {
        communityPollFailures = 0;
        communityNextPollAt = 0;
        void communityPollGateRef.current.run(pollCommunityUpdates);
      }
    };
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
    };
  }, [isDashboardView, deviceBanNotice, language, activeTab, persistCommunityPostsSeen]);

  // Synchronize & verify Owner Dashboard authentication state across Web / Electron / Android
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    const revalidateSession = async () => {
      const res = await checkDashboardServerSession({ timeoutMs: 8_000 });
      if (cancelled) return;
      if (res.authenticated) {
        setIsDashboardOwnerVerified(Boolean(res.isOwner));
        setIsDashboardStaffVerified(!res.isOwner);
        setDashboardSessionMeta({
          email: res.email || null,
          expiresAt: res.expiresAt || null,
        });
      } else if (!res.offlineOrUnreachable) {
        setIsDashboardOwnerVerified(false);
        setIsDashboardStaffVerified(false);
        setDashboardSessionMeta({ email: null, expiresAt: null });
      }
      setIsDashboardSessionResolved(true);
    };

    void revalidateSession();

    const unsub = subscribeDashboardSessionChanged((detail) => {
      setIsDashboardOwnerVerified(Boolean(detail.authenticated && detail.isOwner));
      setIsDashboardStaffVerified(Boolean(detail.authenticated && !detail.isOwner));
      setIsDashboardSessionResolved(true);
      setDashboardSessionMeta({
        email: detail.authenticated ? detail.email || null : null,
        expiresAt: detail.authenticated ? detail.expiresAt || null : null,
      });
    });

    const onResumeCheck = () => {
      void revalidateSession();
    };
    window.addEventListener('online', onResumeCheck);
    window.addEventListener('focus', onResumeCheck);

    return () => {
      cancelled = true;
      unsub();
      window.removeEventListener('online', onResumeCheck);
      window.removeEventListener('focus', onResumeCheck);
    };
  }, []);

  useEffect(() => {
    // Never write before hydration: the mount write of the initial state
    // clobbered the localStorage list, which then blocked the IndexedDB
    // copy from ever being restored (templates vanished after updates).
    if (!storageHydratedRef.current) return;
    if (failedIdbKeysRef.current.has(IDB_CUSTOM_TEMPLATES_KEY)) return;
    try {
      localStorage.setItem('balaghat_applied_template_tabs_v1', JSON.stringify(appliedTemplateTabs));
    } catch {}
    void saveIdbValue(IDB_CUSTOM_TEMPLATES_KEY, appliedTemplateTabs, {
      allowEmptyOverwrite: true,
    });
  }, [appliedTemplateTabs]);

  useEffect(() => {
    try {
      localStorage.setItem(HIDE_DEFAULT_WORKSPACE_KEY, String(isDefaultWorkspaceHidden));
    } catch {}
  }, [isDefaultWorkspaceHidden]);

  useEffect(() => {
    try {
      localStorage.setItem(PINNED_PRIMARY_TAB_KEY, pinnedPrimaryTabId);
    } catch {}
  }, [pinnedPrimaryTabId]);

  useEffect(() => {
    if (isDefaultWorkspaceHidden && appliedTemplateTabs.length === 0) {
      setIsDefaultWorkspaceHidden(false);
    }
    if (
      pinnedPrimaryTabId !== 'workspace' &&
      !appliedTemplateTabs.some((t) => t.id === pinnedPrimaryTabId)
    ) {
      setPinnedPrimaryTabId('workspace');
    }
  }, [appliedTemplateTabs, isDefaultWorkspaceHidden, pinnedPrimaryTabId]);

  useEffect(() => {
    if (!storageHydratedRef.current) return;
    if (failedIdbKeysRef.current.has(IDB_TEMPLATE_SCHEMAS_KEY)) return;
    saveTemplateSchemasMap(templateSchemasMap);
    void saveIdbValue(IDB_TEMPLATE_SCHEMAS_KEY, templateSchemasMap, {
      allowEmptyOverwrite: true,
    });
  }, [templateSchemasMap]);

  useEffect(() => {
    const resolved = getStoredProgramName(language);
    if (resolved !== DEFAULT_PROGRAM_NAME_AR && resolved !== DEFAULT_PROGRAM_NAME_EN) {
      setProgramName(resolved);
    } else {
      setProgramName(language === 'en' ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR);
    }
  }, [language]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = getFixedSystemBrandTitle(language);
      const description = language === 'en'
        ? 'Follow-Up System — manage daily reports and data, and export Excel and PDF reports.'
        : 'نظام المتابعة — إدارة ومتابعة التقارير والبيانات اليومية وإصدار تقارير Excel وPDF.';
      document.documentElement.lang = language;
      document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
      document.querySelector('meta[name="description"]')?.setAttribute('content', description);
      document.querySelector('meta[property="og:title"]')?.setAttribute('content', getFixedSystemBrandTitle(language));
      document.querySelector('meta[property="og:description"]')?.setAttribute('content', description);
    }
  }, [language, isRtl]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleProgramProfileChange = () => {
      setProgramName(getStoredProgramName(language));
    };
    window.addEventListener(PROGRAM_PROFILE_EVENT, handleProgramProfileChange);
    return () => {
      window.removeEventListener(PROGRAM_PROFILE_EVENT, handleProgramProfileChange);
    };
  }, [language]);

  const [hasManualThemeOverride, setHasManualThemeOverride] = useState<boolean>(() => {
    try {
      const v2 = localStorage.getItem('balaghat_theme_preference_v2');
      return v2 === 'dark' || v2 === 'light';
    } catch {
      return false;
    }
  });

  const [reports, setReports] = useState<ReportRecord[]>(() => {
    if (isDataLockEnabled()) {
      return [];
    }
    try {
      const raw = localStorage.getItem(STORAGE_REPORTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return normalizeReportRecords(parsed);
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const [settings, setSettings] = useState<OneDriveSettings>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        delete parsed.githubRepo;
        delete parsed.githubToken;
        return normalizePrunedSettings({ ...DEFAULT_ONEDRIVE_SETTINGS, ...(parsed as Partial<OneDriveSettings>) });
      }
    } catch {
      // ignore
    }
    return DEFAULT_ONEDRIVE_SETTINGS;
  });

  const [draft, setDraft] = useState<ReportDraft>(makeInitialDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [assignDateManual, setAssignDateManual] = useState<boolean>(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const link = parseDailySummaryDeepLink(window.location.search);
      if (link?.monthYear) return link.monthYear;
    }
    return extractMonthYear(getTodayDDMMYYYY()) || '11-2026';
  });
  const [showAllMonths, setShowAllMonths] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const link = parseDailySummaryDeepLink(window.location.search);
      if (link?.monthYear) return false;
    }
    return true;
  });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [quickFilterMode, setQuickFilterMode] = useState<DailySummaryFocusMode>(() => {
    if (typeof window !== 'undefined') {
      const link = parseDailySummaryDeepLink(window.location.search);
      if (link) return link.focus;
    }
    return 'all';
  });
  const [contractorFilter, setContractorFilter] = useState<string>('ALL');
  const [selectedContractors, setSelectedContractors] = useState<string[]>([]);
  const [reportTypeFilter, setReportTypeFilter] = useState<string>('ALL');
  const [delayStatusFilter, setDelayStatusFilter] = useState<DelayStatusFilter>('all');
  const [reportDateFrom, setReportDateFrom] = useState<string>('');
  const [reportDateTo, setReportDateTo] = useState<string>('');
  const [minDelayMinutes, setMinDelayMinutes] = useState<number>(0);
  const [maxDelayMinutes, setMaxDelayMinutes] = useState<number | null>(null);
  const [exportMode, setExportMode] = useState<ExportGroupingMode>('selected_month');

  useEffect(() => {
    return subscribeDeviceBanned((payload) => {
      setDeviceBanNotice(payload);
    });
  }, []);

  const [operatorProfile, setOperatorProfile] = useState<OperatorProfile>(() =>
    loadOperatorProfile()
  );
  const [userRegModalOpen, setUserRegModalOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return false;
    }
    const op = loadOperatorProfile();
    return !op.hasCompletedOnboarding || !op.name.trim() || !op.phone.trim();
  });
  const [splashWelcomeGuideOpen, setSplashWelcomeGuideOpen] = useState<boolean>(false);
  // Sync approval only: entering the app needs just name + phone. The owner
  // approves synchronization (password request); until then the app works
  // locally and nothing syncs. A dismissible notice explains the state.
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const syncPromptDismissedRef = useRef<boolean>(false);
  const [passwordGateMode, setPasswordGateMode] =
    useState<OperatorPasswordGateMode | null>(null);
  // Bumped after a password-gate login so community/chat remount and refetch
  // with the freshly minted signed token instead of keeping the sync error.
  const [communityRefreshKey, setCommunityRefreshKey] = useState(0);
  const [communitySection, setCommunitySection] = useState<
    'posts' | 'shorts' | 'chat' | 'notes' | 'games'
  >('posts');
  const syncCheckedRef = useRef<boolean>(false);
  // Sync-approved identity: legacy users set a password once, forced changes
  // run next, and a missing/expired token asks for the sync password (always
  // skippable — the app itself never requires it).
  const decidePasswordGate = (res: UserApprovalStatusResult) => {
    if (res.status !== 'approved') return;
    // Auto-sync: no password setup gate; device secret issues the token.
    if (res.passwordResetRequired && res.hasPassword) setPasswordGateMode('change');
    else if (!hasCachedOperatorToken()) setPasswordGateMode('login');
    else {
      // A cached token may be stale server-side (republish changed the
      // signing secret): validate/refresh it; on password_required the
      // telemetry layer clears it and requests the gate via subscription.
      void ensureOperatorSessionToken({ forceRefresh: true });
    }
  };
  useEffect(() => {
    return subscribeOperatorPasswordGateRequest((mode) => {
      const op = loadOperatorProfile();
      if (!op.hasCompletedOnboarding || !op.name.trim() || !op.phone.trim()) return;
      if (syncPromptDismissedRef.current) return;
      setPasswordGateMode((prev) => prev ?? mode);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [updateCheckResult, setUpdateCheckResult] = useState<AppUpdateCheckResult | null>(
    null
  );
  const [updateChecking, setUpdateChecking] = useState<boolean>(false);
  const [bgUpdateState, setBgUpdateState] = useState<BackgroundUpdateState>(() =>
    createInitialBackgroundUpdateState({ currentVersion: CURRENT_APP_VERSION })
  );
  const bgUpdateStateRef = useRef<BackgroundUpdateState>(bgUpdateState);
  bgUpdateStateRef.current = bgUpdateState;
  const [updateModalOpen, setUpdateModalOpen] = useState<boolean>(false);
  const [desktopBgSettings, setDesktopBgSettings] = useState<DesktopBackgroundSettings>(
    () => loadDesktopBackgroundSettings()
  );
  const desktopBgSettingsRef = useRef<DesktopBackgroundSettings>(desktopBgSettings);
  desktopBgSettingsRef.current = desktopBgSettings;
  const [androidBgSettings, setAndroidBgSettings] = useState<AndroidBackgroundSyncSettings>(
    () => loadAndroidBackgroundSettings()
  );
  const androidBgSettingsRef = useRef<AndroidBackgroundSyncSettings>(androidBgSettings);
  androidBgSettingsRef.current = androidBgSettings;
  const androidBgRuntimeRef = useRef<AndroidBackgroundRuntimeState>(
    createInitialAndroidBackgroundRuntimeState()
  );
  const [inAppUpdating, setInAppUpdating] = useState<boolean>(false);
  const [inAppUpdateProgress, setInAppUpdateProgress] =
    useState<InAppUpdateProgress | null>(null);
  const [inAppUpdateError, setInAppUpdateError] = useState<string | null>(null);
  const updateAbortControllerRef = useRef<AbortController | null>(null);

  const [syncQueue, setSyncQueue] = useState<RealtimeSyncEvent[]>(() => loadSyncQueue());
  const [isSyncFlushing, setIsSyncFlushing] = useState<boolean>(false);
  const [syncIssueMessage, setSyncIssueMessage] = useState<string | null>(null);
  const [outboxStatus, setOutboxStatus] = useState<OutboxStatusSnapshot | null>(null);
  useEffect(() => subscribeOutboxStatus(setOutboxStatus), []);
  const [notificationsOpen, setNotificationsOpen] = useState<boolean>(false);
  const notificationsContainerRef = useRef<HTMLDivElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [composioModalOpen, setComposioModalOpen] = useState<boolean>(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState<boolean>(false);
  const [pdfPreviewFormat, setPdfPreviewFormat] =
    useState<PrintPdfExportFormat>('detailed');
  const [pdfCardsRecords, setPdfCardsRecords] = useState<ReportRecord[] | null>(
    null
  );
  const [pdfFilterContext, setPdfFilterContext] = useState<
    PdfCardsFilterContext | undefined
  >(undefined);
  const [pdfAutoPrintTrigger, setPdfAutoPrintTrigger] = useState<number>(0);
  const [whatsAppModalOpen, setWhatsAppModalOpen] = useState<boolean>(false);
  const [shareModalIntent, setShareModalIntent] = useState<'whatsapp' | 'excel_share'>('whatsapp');
  const [shareExportFormat, setShareExportFormat] = useState<'detailed' | 'summary'>('detailed');
  const [whatsAppPhone, setWhatsAppPhone] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_WHATSAPP_PHONE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [whatsAppMessage, setWhatsAppMessage] = useState<string>('');
  const [whatsAppNotice, setWhatsAppNotice] = useState<string | null>(null);
  const [preparedMonthBlobState, setPreparedMonthBlobState] = useState<{
    format: 'detailed' | 'summary';
    blob: Blob;
  } | null>(null);
  const [newlyAddedReportIds, setNewlyAddedReportIds] = useState<string[]>([]);
  const [storageHydrated, setStorageHydrated] = useState<boolean>(false);
  const storageHydratedRef = useRef<boolean>(false);
  // IndexedDB keys whose load FAILED at startup: their in-memory state may
  // be an empty fallback, so save effects must not persist over the stored
  // copy until a load succeeds (2026-12-18: data vanished after updates).
  const failedIdbKeysRef = useRef<Set<string>>(new Set());
  const [whatsAppImportOpen, setWhatsAppImportOpen] = useState(false);
  const [pendingDelaySubmission, setPendingDelaySubmission] = useState<{
    draftSnapshot: ReportDraft;
    delayMinutes: number;
    threshold: number;
  } | null>(null);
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
  const [driveBackupToast, setDriveBackupToast] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [backupReminderAlert, setBackupReminderAlert] = useState<{
    show: boolean;
    todayISO: string;
    reason: 'failed' | 'missing';
  } | null>(null);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_READ_ALERTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_READ_ALERTS_KEY, JSON.stringify(dismissedAlertIds));
    } catch {
      // ignore
    }
  }, [dismissedAlertIds]);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [highlightedReportId, setHighlightedReportId] = useState<string | null>(null);
  const [openedReportNotice, setOpenedReportNotice] = useState<{
    reportId: string;
    workOrder: string;
    location: string;
    delayMinutes: number;
    threshold: number;
  } | null>(null);
  const [osPushPermission, setOsPushPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserNotificationPermission());
  const [pendingOsPushReports, setPendingOsPushReports] = useState<ReportRecord[]>([]);
  const notifiedPushKeysRef = useRef<Set<string>>(
    (() => {
      try {
        const raw = localStorage.getItem(STORAGE_PUSHED_EXCEEDED_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return new Set<string>(parsed.map(String));
        }
      } catch {
        // ignore
      }
      return new Set<string>();
    })()
  );
  const pendingDeepLinkRef = useRef<ParsedOpenReportDeepLink | null>(
    typeof window !== 'undefined'
      ? parseOpenReportDeepLink(window.location.search)
      : null
  );

  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(() =>
    mergePreservedActivityLogs(
      loadActivityLogs(STORAGE_ACTIVITY_LOGS_KEY),
      loadActivityLogs('taqareer_activity_logs_v1')
    )
  );
  const [activityLogOpen, setActivityLogOpen] = useState<boolean>(false);
  const [backupBusy, setBackupBusy] = useState<boolean>(false);

  const executeBackupWorkflow = async (
    targetSettings: OneDriveSettings,
    isManual: boolean
  ) => {
    setBackupBusy(true);
    try {
      const outcome = await runAutoBackup({
        reports,
        customColumns,
        settings: targetSettings,
        activityLogs,
      });
      const isolatedTarget = `\u2066${outcome.targetDescription}\u2069`;
      if (!outcome.ok) {
        // Nothing persisted: do not mark today as backed up, so the
        // scheduled check retries instead of silently skipping the day.
        setSettings((prev) => ({
          ...prev,
          ...targetSettings,
          lastAutoBackupStatus: 'تعذر الحفظ — ستتم إعادة المحاولة',
        }));
        if (isManual) {
          setImportFeedback({
            type: 'error',
            message: 'تعذر حفظ النسخة الاحتياطية محلياً. جرّب تنزيل نسخة SQLite (.sql) يدوياً.',
          });
        }
        return;
      }
      const statusText = `تم الحفظ (${isolatedTarget})`;
      setSettings((prev) => ({
        ...prev,
        ...targetSettings,
        lastAutoBackupDate: outcome.backupDate,
        lastAutoBackupStatus: statusText,
      }));
      if (isManual) {
        setImportFeedback({
          type: 'success',
          message: `تم إنشاء نسخة احتياطية لقاعدة بيانات SQLite بنجاح: ${isolatedTarget}`,
        });
      }
    } catch {
      if (isManual) {
        setImportFeedback({
          type: 'error',
          message: 'تعذر تنفيذ النسخ الاحتياطي التلقائي لقاعدة البيانات.',
        });
      }
    } finally {
      setBackupBusy(false);
    }
  };

  const runVersionUpdateCheck = useCallback(
    async (
      openModalIfUpdate: boolean,
      forceGithub: boolean = false,
      options?: { silentBackground?: boolean }
    ) => {
      const gate = shouldRunBackgroundUpdateCheck({
        isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        isVisible: typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
        autoCheckEnabled: operatorProfileRef.current.autoCheckUpdates !== false,
        lowSpecMode: Boolean(appearance.lowSpecMode),
        state: bgUpdateStateRef.current,
        force: !options?.silentBackground || forceGithub,
      });
      if (!gate.allowed) {
        return;
      }

      setUpdateChecking(true);
      setBgUpdateState((prev) => ({
        ...prev,
        status: 'checking',
        message: 'جاري التحقق في الخلفية من وجود تحديثات...',
        preservesLocalSession: true,
      }));
      try {
        const result = await checkAppUpdates(CURRENT_APP_VERSION, undefined, {
          forceGithub,
          // Manual checks offer a previously skipped version again; only
          // silent background checks respect the skip.
          ignoreSkippedVersion: !options?.silentBackground,
        });
        setUpdateCheckResult(result);
        const evaluated = evaluateUpdateResultToBackgroundState(
          bgUpdateStateRef.current,
          result,
          { lowSpecMode: Boolean(appearance.lowSpecMode) }
        );
        setBgUpdateState(evaluated);
        savePersistedBackgroundUpdateMeta(evaluated);

        if (openModalIfUpdate && result.hasUpdate) {
          setSettingsOpen(false);
          setUpdateModalOpen(true);
        } else if (options?.silentBackground && result.hasUpdate) {
          setDriveBackupToast((prev) =>
            prev || {
              type: 'info',
              message: `يتوفر تحديث جديد (${result.latestVersion}) في الخلفية — بياناتك المحلية وهويتك محفوظة بالكامل عند التثبيت أو إعادة التشغيل.`,
            }
          );
        }
      } catch {
        const failed = evaluateUpdateResultToBackgroundState(
          bgUpdateStateRef.current,
          {
            currentVersion: CURRENT_APP_VERSION,
            latestVersion: CURRENT_APP_VERSION,
            hasUpdate: false,
            releaseTitle: '',
            releaseNotes: '',
            exeDownloadUrl: '',
            apkDownloadUrl: '',
            publishedDate: '',
            checkedAt: new Date().toISOString(),
            source: 'offline',
          },
          { lowSpecMode: Boolean(appearance.lowSpecMode) }
        );
        setBgUpdateState(failed);
        savePersistedBackgroundUpdateMeta(failed);
      } finally {
        setUpdateChecking(false);
      }
    },
    [appearance.lowSpecMode]
  );

  const handleInstallInAppUpdate = async () => {
    if (inAppUpdating) return;
    setInAppUpdating(true);
    setInAppUpdateError(null);
    verifyLocalSessionIntegrityForUpdate();
    setBgUpdateState((prev) => ({
      ...prev,
      status: 'updating',
      message: 'جاري تنزيل التحديث في الخلفية مع الحفاظ على بياناتك...',
      preservesLocalSession: true,
    }));
    setInAppUpdateProgress({
      percent: 10,
      message: 'جاري الاتصال بمستودع GitHub لجلب أحدث إصدار...',
    });
    const controller = new AbortController();
    updateAbortControllerRef.current = controller;
    try {
      // 1) جلب أحدث بيانات الإصدار مباشرة من مستودع GitHub الرسمي المثبّت
      const freshCheck = await checkAppUpdates(
        CURRENT_APP_VERSION,
        undefined,
        {
          forceGithub: true,
          // Pressing install is a manual action: a previously skipped
          // version must not silence it, and a stale/failed re-check
          // must not erase the newer update already on screen.
          ignoreSkippedVersion: true,
        }
      );
      const latestGithubRelease = mergeUpdateCheckResults(
        updateCheckResult,
        freshCheck
      );
      setUpdateCheckResult(latestGithubRelease);

      // 2) تحميل الملفات وتطبيق التحديث تلقائياً مع تحديث الحالة وإعادة التحميل
      setInAppUpdateProgress({
        percent: 25,
        message: `تم بدء تحديث البرنامج (v${latestGithubRelease.latestVersion}): جاري تحميل الملفات من GitHub...`,
      });

      const outcome = await performInAppUpdate(
        latestGithubRelease,
        (progress) => {
          setInAppUpdateProgress(progress);
        },
        {
          signal: controller.signal,
          onNotifyVersion: (info) => {
            setDriveBackupToast({
              type: 'info',
              message: `يتوفر تحديث جديد (${info.formattedNewVersion}) للبرنامج — جاري التثبيت...`,
            });
          },
        }
      );

      if (!outcome.ok) {
        setInAppUpdateError(outcome.message);
        setBgUpdateState((prev) => ({
          ...prev,
          status: 'restart_required',
          requiresRestart: true,
          message: outcome.message,
          preservesLocalSession: true,
        }));
        setInAppUpdating(false);
        return;
      }

      setUpdateCheckResult({
        ...latestGithubRelease,
        hasUpdate: false,
      });
      if (outcome.mode === 'already_latest') {
        setBgUpdateState((prev) => ({
          ...prev,
          status: 'up_to_date',
          requiresRestart: false,
          message: outcome.message,
          preservesLocalSession: true,
        }));
        setDriveBackupToast({
          type: 'info',
          message: outcome.message,
        });
        setInAppUpdating(false);
        return;
      }
      const opName = operatorProfileRef.current.name.trim() || 'مستخدم_عام';
      const opPhone = operatorProfileRef.current.phone.trim() || undefined;
      logActivity(
        createActivityEntry({
          action: 'update',
          operatorName: opName,
          operatorPhone: opPhone,
          summary: `تحديث تلقائي داخل البرنامج إلى الإصدار v${latestGithubRelease.latestVersion} من GitHub`,
        })
      );
      const needsRestartNow = outcome.mode === 'electron_installer';
      setBgUpdateState((prev) => ({
        ...prev,
        status: needsRestartNow ? 'restart_required' : 'updated',
        latestVersion: latestGithubRelease.latestVersion,
        requiresRestart: needsRestartNow,
        message: outcome.message,
        preservesLocalSession: true,
      }));
      setDriveBackupToast({
        type: 'success',
        message: outcome.message,
      });
      if (outcome.mode !== 'web_reload') {
        setInAppUpdating(false);
      }
    } catch (err) {
      setInAppUpdateError(
        err instanceof Error ? err.message : 'تعذر إتمام التحديث من مستودع GitHub.'
      );
      setBgUpdateState((prev) => ({
        ...prev,
        status: 'backoff_waiting',
        consecutiveFailures: prev.consecutiveFailures + 1,
        nextAllowedCheckAt: Date.now() + 5 * 60 * 1000,
        preservesLocalSession: true,
      }));
      setInAppUpdating(false);
    }
  };

  useEffect(() => {
    try {
      const updatedVer = sessionStorage.getItem(SESSION_UPDATED_TOAST_KEY);
      if (updatedVer) {
        sessionStorage.removeItem(SESSION_UPDATED_TOAST_KEY);
        verifyLocalSessionIntegrityForUpdate();
        setBgUpdateState((prev) => ({
          ...prev,
          status: 'updated',
          latestVersion: updatedVer,
          requiresRestart: false,
          preservesLocalSession: true,
          message: `تم التحديث إلى الإصدار v${updatedVer} مع الحفاظ على جلسة المستخدم وبياناتك`,
        }));
        setDriveBackupToast({
          type: 'success',
          message: `تم تحديث البرنامج داخل التطبيق بنجاح إلى الإصدار v${updatedVer} مع الحفاظ على كافة البيانات والجلسة.`,
        });
      }
    } catch {
      // ignore storage errors
    }
    if (operatorProfile.autoCheckUpdates !== false) {
      void runVersionUpdateCheck(false, false, { silentBackground: true });
    }
    void hydrateSecureTokenStorage([
      DASHBOARD_SESSION_STORAGE_KEY,
      OPERATOR_SESSION_STORAGE_KEY,
    ])
      .then(() => ensureOperatorSessionToken())
      .catch(() => null)
      .then(() =>
        sendTelemetryAction({
          actionSummary: `تشغيل البرنامج والاتصال بلوحة المتابعة المركزية (الإصدار v${CURRENT_APP_VERSION})`,
          actionType: 'startup',
        })
      );
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || operatorProfile.autoCheckUpdates === false) {
      return;
    }
    const intervalMs = resolveBackgroundUpdateIntervalMs(Boolean(appearance.lowSpecMode));
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
      void runVersionUpdateCheck(false, false, { silentBackground: true });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [appearance.lowSpecMode, operatorProfile.autoCheckUpdates, runVersionUpdateCheck]);

  const runScheduledDailyBackupCheck = useCallback(
    async (options?: { forceAlert?: boolean }) => {
      if (!storageHydrated || isAppLocked || reports.length === 0) return;
      const todayISO = getTodayISO();
      const currentSettings = settingsRef.current;

      const lastBackupDate = (currentSettings.lastAutoBackupDate || '').trim().slice(0, 10);
      const hasBackupToday = lastBackupDate === todayISO;

      if (hasBackupToday && !options?.forceAlert) {
        setBackupReminderAlert(null);
        return;
      }

      const isAutoBackupAllowed = currentSettings.autoBackupEnabled !== false;
      const activeDriveWebhookUrl = resolveEffectiveDriveWebhookUrl(
        currentSettings.googleDriveWebhookUrl
      );

      if (isAutoBackupAllowed || activeDriveWebhookUrl) {
        try {
          await executeBackupWorkflow(currentSettings, false);
          const currentOp = loadOperatorProfile();
          if (activeDriveWebhookUrl && currentOp.name) {
            void triggerLoginBackup(currentOp.name, currentOp.phone);
          }
          setBackupReminderAlert(null);
          setDriveBackupToast({
            type: 'success',
            message: `تم تنفيذ النسخ الاحتياطي التلقائي بنجاح (${todayISO}).`,
          });
        } catch {
          setBackupReminderAlert({
            show: true,
            todayISO,
            reason: 'failed',
          });
        }
      } else {
        try {
          const dismissed = localStorage.getItem('balaghat_daily_backup_reminder_dismissed');
          if (dismissed !== todayISO || options?.forceAlert) {
            setBackupReminderAlert({
              show: true,
              todayISO,
              reason: 'missing',
            });
          }
        } catch {
          setBackupReminderAlert({
            show: true,
            todayISO,
            reason: 'missing',
          });
        }
      }
    },
    [storageHydrated, isAppLocked, reports.length]
  );

  const handleExecuteDailyBackupNow = async () => {
    const todayISO = getTodayISO();
    await executeBackupWorkflow(settings, true);
    const currentOp = loadOperatorProfile();
    const activeWebhook = resolveEffectiveDriveWebhookUrl(settings.googleDriveWebhookUrl);
    if (activeWebhook && currentOp.name) {
      void triggerLoginBackup(currentOp.name, currentOp.phone);
    }
    setBackupReminderAlert(null);
    try {
      localStorage.setItem('balaghat_daily_backup_reminder_dismissed', todayISO);
    } catch {
      // ignore
    }
  };

  const handleEnableAutoBackupAndRun = async () => {
    const todayISO = getTodayISO();
    const updatedSettings: OneDriveSettings = { ...settings, autoBackupEnabled: true };
    setSettings(updatedSettings);
    await executeBackupWorkflow(updatedSettings, true);
    const currentOp = loadOperatorProfile();
    const activeWebhook = resolveEffectiveDriveWebhookUrl(updatedSettings.googleDriveWebhookUrl);
    if (activeWebhook && currentOp.name) {
      void triggerLoginBackup(currentOp.name, currentOp.phone);
    }
    setBackupReminderAlert(null);
    try {
      localStorage.setItem('balaghat_daily_backup_reminder_dismissed', todayISO);
    } catch {
      // ignore
    }
  };

  // Restore a retained daily snapshot by MERGING: missing reports/columns
  // come back, existing ones are untouched, nothing is ever deleted.
  const handleRestoreAutoBackup = async (
    backupDate: string
  ): Promise<{ ok: boolean; addedCount: number; message: string }> => {
    const snapshot = await getAutoBackupSnapshot(backupDate);
    const parsed = snapshot
      ? parseAutoBackupJsonPayload(snapshot.jsonPayload)
      : null;
    if (!parsed) {
      return {
        ok: false,
        addedCount: 0,
        message:
          language === 'en'
            ? 'That backup snapshot could not be read.'
            : 'تعذرت قراءة نسخة النسخ الاحتياطي هذه.',
      };
    }
    const reportsMerge = mergeRestoredReports(reports, parsed.reports);
    const columnsMerge = mergeRestoredCustomColumns(
      customColumns,
      parsed.customColumns
    );
    if (reportsMerge.addedCount > 0) setReports(reportsMerge.merged);
    if (columnsMerge.addedCount > 0) setCustomColumns(columnsMerge.merged);
    const message =
      language === 'en'
        ? `Restored backup ${backupDate}: ${reportsMerge.addedCount} report(s) added back, ${reportsMerge.skippedCount} already present (nothing deleted).`
        : `تمت استعادة نسخة ${backupDate}: أُضيف ${reportsMerge.addedCount} بلاغ، و${reportsMerge.skippedCount} موجود أصلاً (لم يُحذف شيء).`;
    setImportFeedback({ type: 'success', message });
    return { ok: true, addedCount: reportsMerge.addedCount, message };
  };

  const handleDismissDailyBackupReminder = () => {
    try {
      localStorage.setItem('balaghat_daily_backup_reminder_dismissed', getTodayISO());
    } catch {
      // ignore
    }
    setBackupReminderAlert(null);
  };

  useEffect(() => {
    if (!storageHydrated || isAppLocked || reports.length === 0) return;
    void runScheduledDailyBackupCheck();
  }, [storageHydrated, isAppLocked, reports.length, runScheduledDailyBackupCheck]);

  useEffect(() => {
    if (!storageHydrated || isAppLocked) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
      void runScheduledDailyBackupCheck();
    }, 30 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [storageHydrated, isAppLocked, runScheduledDailyBackupCheck]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleCheckOnFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void runScheduledDailyBackupCheck();
      }
    };
    document.addEventListener('visibilitychange', handleCheckOnFocusOrVisible);
    window.addEventListener('focus', handleCheckOnFocusOrVisible);
    return () => {
      document.removeEventListener('visibilitychange', handleCheckOnFocusOrVisible);
      window.removeEventListener('focus', handleCheckOnFocusOrVisible);
    };
  }, [runScheduledDailyBackupCheck]);

  useEffect(() => {
    if (!storageHydratedRef.current) return;
    if (failedIdbKeysRef.current.has(IDB_ACTIVITY_LOGS_KEY)) return;
    void saveIdbValue(IDB_ACTIVITY_LOGS_KEY, activityLogs, {
      allowEmptyOverwrite: true,
    }).then((saved) => {
      let serialized = '';
      try { serialized = JSON.stringify(activityLogs); } catch { serialized = ''; }
      if (saved && shouldDropLocalStorageCopy(serialized)) {
        try { localStorage.removeItem(STORAGE_ACTIVITY_LOGS_KEY); } catch { /* ignore */ }
      } else {
        saveActivityLogs(activityLogs, STORAGE_ACTIVITY_LOGS_KEY);
      }
    });
  }, [activityLogs, storageHydrated]);

  const logActivity = (
    entry: ActivityLogEntry,
    options?: { skipRemoteTelemetry?: boolean }
  ) => {
    setActivityLogs((prev) => [entry, ...prev].slice(0, 500));
    if (options?.skipRemoteTelemetry) return;
    try {
      void sendTelemetryAction({
        eventId: entry.id,
        actionSummary: entry.summary,
        actionType: entry.action,
        operatorName: entry.operatorName,
        operatorPhone: entry.operatorPhone,
        timestamp: entry.timestamp,
        workOrder: entry.workOrder,
        reportId: entry.reportId,
        contractor: entry.contractor,
        location: entry.location,
        reportType: entry.reportType,
        monthYear: entry.monthYear,
        changes: entry.changes,
      });
    } catch {
      // ignore network errors on telemetry relay
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WHATSAPP_PHONE_KEY, whatsAppPhone);
    } catch {
      // ignore
    }
  }, [whatsAppPhone]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemThemeChange = (e: MediaQueryListEvent) => {
      try {
        const stored = localStorage.getItem('balaghat_theme_preference_v2');
        if (!stored || stored === 'system') {
          selectPreset(e.matches ? 'dark-glass' : 'light-glass');
        }
      } catch {
        // ignore
      }
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleSystemThemeChange);
      return () => mediaQuery.removeEventListener('change', handleSystemThemeChange);
    } else if ((mediaQuery as any).addListener) {
      (mediaQuery as any).addListener(handleSystemThemeChange);
      return () => (mediaQuery as any).removeListener(handleSystemThemeChange);
    }
  }, [selectPreset]);

  const handleResetThemeToSystem = () => {
    try {
      localStorage.removeItem('balaghat_theme_preference_v2');
      localStorage.removeItem('balaghat_appearance_v2');
      localStorage.removeItem(STORAGE_DARK_MODE_KEY);
    } catch {
      // ignore
    }
    setHasManualThemeOverride(false);
    resetAppearance();
    if (typeof window !== 'undefined' && window.matchMedia) {
      const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      selectPreset(systemDark ? 'dark-glass' : 'light-glass');
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(new Date());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOnline(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const [customColumns, setCustomColumns] = useState<CustomColumn[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_COLS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return filterTombstoned(parsed, DELETED_CUSTOM_COLUMNS_KEY);
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    if (!storageHydratedRef.current) return;
    try {
      localStorage.setItem(STORAGE_CUSTOM_COLS_KEY, JSON.stringify(customColumns));
    } catch {
      // ignore
    }
    if (failedIdbKeysRef.current.has(IDB_CUSTOM_COLS_KEY)) return;
    void saveIdbValue(IDB_CUSTOM_COLS_KEY, customColumns, { allowEmptyOverwrite: true });
  }, [customColumns, storageHydrated]);

  const [columnOrder, setColumnOrder] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_EXCEL_ORDER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return [...BASE_EXCEL_SPEC_COLUMNS];
  });

  const [columnTitles, setColumnTitles] = useState<Record<string, string>>(() => {
    const storedProfileTitles = getStoredColumnTitles();
    try {
      const raw = localStorage.getItem(STORAGE_COLUMN_TITLES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return { ...storedProfileTitles, ...parsed };
        }
      }
    } catch {
      // ignore
    }
    return storedProfileTitles;
  });

  const [hiddenColumns, setHiddenColumns] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_HIDDEN_EXCEL_COLUMNS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0);
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem('balaghat_excel_column_widths_v1');
      if (raw) {
        return sanitizeColumnWidthsMap(JSON.parse(raw));
      }
    } catch {
      // ignore
    }
    return {};
  });

  useEffect(() => {
    if (!storageHydratedRef.current) return;
    try {
      localStorage.setItem('balaghat_excel_column_widths_v1', JSON.stringify(columnWidths));
    } catch {
      // ignore
    }
  }, [columnWidths, storageHydrated]);

  useEffect(() => {
    if (!storageHydratedRef.current) return;
    try {
      localStorage.setItem(STORAGE_CUSTOM_EXCEL_ORDER_KEY, JSON.stringify(columnOrder));
    } catch {
      // ignore
    }
    if (failedIdbKeysRef.current.has(IDB_CUSTOM_EXCEL_ORDER_KEY)) return;
    void saveIdbValue(IDB_CUSTOM_EXCEL_ORDER_KEY, columnOrder, { allowEmptyOverwrite: true });
  }, [columnOrder, storageHydrated]);

  useEffect(() => {
    if (!storageHydratedRef.current) return;
    try {
      localStorage.setItem(STORAGE_COLUMN_TITLES_KEY, JSON.stringify(columnTitles));
    } catch {
      // ignore
    }
    setStoredColumnTitles(columnTitles);
    if (failedIdbKeysRef.current.has(IDB_COLUMN_TITLES_KEY)) return;
    void saveIdbValue(IDB_COLUMN_TITLES_KEY, columnTitles, { allowEmptyOverwrite: true });
  }, [columnTitles, storageHydrated]);

  useEffect(() => {
    if (!storageHydratedRef.current) return;
    try {
      localStorage.setItem(
        STORAGE_HIDDEN_EXCEL_COLUMNS_KEY,
        JSON.stringify(hiddenColumns)
      );
    } catch {
      // ignore
    }
    if (failedIdbKeysRef.current.has(IDB_HIDDEN_EXCEL_COLUMNS_KEY)) return;
    void saveIdbValue(IDB_HIDDEN_EXCEL_COLUMNS_KEY, hiddenColumns, { allowEmptyOverwrite: true });
  }, [hiddenColumns, storageHydrated]);

  const handleDeleteAnyExcelColumn = (
    colKey: string,
    isCustom: boolean,
    customId?: string
  ) => {
    if (isCustom && customId) {
      handleDeleteCustomColumn(customId);
      setHiddenColumns((prev) => prev.filter((k) => k !== customId && k !== colKey));
      return;
    }
    setHiddenColumns((prev) => (prev.includes(colKey) ? prev : [...prev, colKey]));
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();
    const title = (columnTitles && columnTitles[colKey]) || colKey;
    const entry = createActivityEntry({
      action: 'update',
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: `حذف عمود من تنسيق الإكسيل والجدول (${title})`,
    });
    logActivity(entry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'SETTINGS_CHANGE',
      summary: entry.summary,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) بحذف العمود (${title}) من تنسيق الإكسيل`,
      activityLog: entry,
      metadata: { colKey, title },
    });
  };

  const handleRestoreHiddenColumn = (colKey: string) => {
    setHiddenColumns((prev) => prev.filter((k) => k !== colKey));
  };

  const handleRestoreAllColumns = () => {
    setHiddenColumns([]);
  };

  const handleRenameColumn = (columnKey: string, newTitle: string): string | undefined => {
    const trimmed = newTitle.trim();
    if (!trimmed) return 'اسم العمود مطلوب';
    const custom = customColumns.find((c) => c.id === columnKey || c.name === columnKey);
    if (custom) {
      const err = handleRenameCustomColumn(custom.id, trimmed);
      if (err) return err;
      setColumnTitles((prev) => ({ ...prev, [columnKey]: trimmed }));
      return undefined;
    } else {
      setColumnTitles((prev) => ({ ...prev, [columnKey]: trimmed }));
      const storedProfile = loadOperatorProfile();
      const opName = (storedProfile.name || operatorProfile.name || '').trim();
      const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();
      const entry = createActivityEntry({
        action: 'update',
        operatorName: opName || undefined,
        operatorPhone: opPhone || undefined,
        summary: `تعديل مسمى العمود (${columnKey} -> ${trimmed})`,
      });
      logActivity(entry, { skipRemoteTelemetry: true });
      enqueueAndSyncAction({
        actionType: 'SETTINGS_CHANGE',
        summary: entry.summary,
        description: `قام المستخدم (${opName || 'مستخدم_عام'}) بتغيير مسمى العمود "${columnKey}" إلى "${trimmed}"`,
        activityLog: entry,
        metadata: { columnKey, newTitle: trimmed },
      });
      return undefined;
    }
  };

  const [customColumnsModalOpen, setCustomColumnsModalOpen] = useState(false);
  const [deleteContractorModalOpen, setDeleteContractorModalOpen] = useState(false);
  const [selectedContractorToDelete, setSelectedContractorToDelete] = useState('');

  const handleDeleteByContractor = () => {
    const contractor = selectedContractorToDelete.trim();
    if (!contractor) return;
    const matching = reports.filter((r) => r.contractor === contractor);
    if (matching.length === 0) return;

    recordLocalDeletedReportIds(matching.map((r) => r.id));
    const nextReports = reports.filter((r) => r.contractor !== contractor);
    setReports(nextReports);

    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();
    const entry = createActivityEntry({
      action: 'delete',
      contractor,
      summary: `حذف جميع بلاغات المقاول (${contractor}) - عدد البلاغات المحذوفة: ${matching.length}`,
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
    });
    logActivity(entry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'DELETE_REPORT',
      summary: entry.summary,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) بحذف جميع بلاغات المقاول (${contractor}) وعددها ${matching.length} بلاغ`,
      metadata: { deletedContractor: contractor, deletedCount: matching.length },
      activityLog: entry,
    });

    setDeleteContractorModalOpen(false);
    setSelectedContractorToDelete('');
  };

  const handleAddCustomColumn = (
    rawName: string,
    rawType: CustomColumnType = 'text'
  ): string | undefined => {
    const colType = normalizeCustomColumnType(rawType);
    const res = createCustomColumn(rawName, customColumns, colType);
    if (res.error) return res.error;
    if (res.column) {
      const addedCol = res.column;
      const typeLabel = CUSTOM_COLUMN_TYPE_LABELS[colType];
      clearTombstone(DELETED_CUSTOM_COLUMNS_KEY, addedCol.id);
      clearTombstone(DELETED_CUSTOM_COLUMNS_KEY, addedCol.name);
      setCustomColumns([...customColumns, addedCol]);
      setColumnOrder((prev) => [...prev, addedCol.id]);
      const storedProfile = loadOperatorProfile();
      const opName = (storedProfile.name || operatorProfile.name || '').trim();
      const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();
      const entry = createActivityEntry({
        action: 'update',
        operatorName: opName || undefined,
        operatorPhone: opPhone || undefined,
        summary: `إضافة عمود مخصص جديد (${addedCol.name} — ${typeLabel})`,
      });
      logActivity(entry, { skipRemoteTelemetry: true });
      enqueueAndSyncAction({
        actionType: 'SETTINGS_CHANGE',
        summary: entry.summary,
        description: `قام المستخدم (${opName || 'مستخدم_عام'}) بإضافة عمود مخصص جديد (${addedCol.name}) بنوع (${typeLabel})`,
        activityLog: entry,
        metadata: {
          columnId: addedCol.id,
          columnName: addedCol.name,
          columnType: colType,
        },
      });
    }
    return undefined;
  };

  const handleChangeCustomColumnType = (
    columnId: string,
    rawType: CustomColumnType
  ) => {
    const nextType = normalizeCustomColumnType(rawType);
    const prevCol = customColumns.find((c) => c.id === columnId);
    if (!prevCol || normalizeCustomColumnType(prevCol.type) === nextType) return;
    setCustomColumns((prev) => updateCustomColumnType(columnId, nextType, prev));
    const typeLabel = CUSTOM_COLUMN_TYPE_LABELS[nextType];
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();
    const entry = createActivityEntry({
      action: 'update',
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: `تغيير نوع العمود المخصص (${prevCol.name}) إلى (${typeLabel})`,
    });
    logActivity(entry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'SETTINGS_CHANGE',
      summary: entry.summary,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) بتغيير نوع العمود المخصص (${prevCol.name}) إلى (${typeLabel})`,
      activityLog: entry,
      metadata: {
        columnId,
        columnName: prevCol.name,
        columnType: nextType,
      },
    });
  };

  const handleRenameCustomColumn = (columnId: string, rawName: string): string | undefined => {
    const prevCol = customColumns.find((c) => c.id === columnId);
    const res = renameCustomColumn(columnId, rawName, customColumns);
    if (res.error) return res.error;
    setCustomColumns(res.columns);
    const nextCol = res.columns.find((c) => c.id === columnId);
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();
    const entry = createActivityEntry({
      action: 'update',
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: `تعديل اسم العمود المخصص (${prevCol?.name || columnId} -> ${nextCol?.name || rawName})`,
    });
    logActivity(entry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'SETTINGS_CHANGE',
      summary: entry.summary,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) بتعديل اسم العمود المخصص من "${prevCol?.name || columnId}" إلى "${nextCol?.name || rawName}"`,
      activityLog: entry,
      metadata: { columnId, oldName: prevCol?.name, newName: nextCol?.name },
    });
    return undefined;
  };

  const handleDeleteCustomColumn = (columnId: string) => {
    const prevCol = customColumns.find((c) => c.id === columnId);
    addTombstone(DELETED_CUSTOM_COLUMNS_KEY, columnId, prevCol?.name);
    setCustomColumns(removeCustomColumn(columnId, customColumns));
    setColumnOrder((prev) => prev.filter((k) => k !== columnId && k !== prevCol?.name));
    setHiddenColumns((prev) => prev.filter((k) => k !== columnId && k !== prevCol?.name));
    setColumnTitles((prev) => {
      const next = { ...prev };
      delete next[columnId];
      if (prevCol) delete next[prevCol.name];
      return next;
    });
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();
    const entry = createActivityEntry({
      action: 'delete',
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: `حذف العمود المخصص (${prevCol?.name || columnId})`,
    });
    logActivity(entry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'SETTINGS_CHANGE',
      summary: entry.summary,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) بحذف العمود المخصص (${prevCol?.name || columnId})`,
      activityLog: entry,
      metadata: { columnId, columnName: prevCol?.name },
    });
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loadTracked = async <T,>(key: string): Promise<T | null> => {
          const result = await loadIdbValueResult<T>(key);
          if (!result.ok) failedIdbKeysRef.current.add(key);
          return result.value;
        };
        const [
          idbReports,
          idbActivityLogs,
          idbCustomCols,
          idbSyncQueue,
          idbOrder,
          idbTitles,
          idbHiddenCols,
          idbTemplates,
          idbSchemas,
        ] = await Promise.all([
          loadTracked<ReportRecord[]>(IDB_REPORTS_KEY),
          loadTracked<ActivityLogEntry[]>(IDB_ACTIVITY_LOGS_KEY),
          loadTracked<CustomColumn[]>(IDB_CUSTOM_COLS_KEY),
          loadSyncQueueWithIdbFallback(),
          loadTracked<string[]>(IDB_CUSTOM_EXCEL_ORDER_KEY),
          loadTracked<Record<string, string>>(IDB_COLUMN_TITLES_KEY),
          loadTracked<string[]>(IDB_HIDDEN_EXCEL_COLUMNS_KEY),
          loadTracked<Array<{ id: string; name: string; template: PublicSharedTemplate }>>(IDB_CUSTOM_TEMPLATES_KEY),
          loadTracked<Record<string, TemplateWorkspaceSchema>>(IDB_TEMPLATE_SCHEMAS_KEY),
          hydrateTelemetryQueueFromIdb(),
          hydrateSocialOutboxesFromIdb(),
          hydrateNotesFromIdb(),
          hydrateSecureTokenStorage([DASHBOARD_SESSION_STORAGE_KEY, OPERATOR_SESSION_STORAGE_KEY]).then(
            () => ensureOperatorSessionToken()
          ),
        ]);
        if (cancelled) return;
        if (!isDataLockEnabled() && Array.isArray(idbReports) && idbReports.length > 0) {
          const localDeleted = new Set(loadLocalDeletedReportIds());
          const filteredIdbReports =
            localDeleted.size > 0
              ? idbReports.filter((r) => !localDeleted.has(r.id))
              : idbReports;
          if (filteredIdbReports.length > 0) {
            setReports((prev) =>
              mergePreservedReports(prev, normalizeReportRecords(filteredIdbReports))
            );
          }
        }
        if (Array.isArray(idbActivityLogs) && idbActivityLogs.length > 0) {
          setActivityLogs((prev) => mergePreservedActivityLogs(prev, idbActivityLogs));
        }
        // شواهد الحذف: المحذوف لا يرجع من نسخة IDB أقدم من الحذف
        if (Array.isArray(idbCustomCols) && idbCustomCols.length > 0) {
          const aliveCols = filterTombstoned(idbCustomCols, DELETED_CUSTOM_COLUMNS_KEY);
          if (aliveCols.length > 0) {
            setCustomColumns((prev) =>
              filterTombstoned(
                mergePreservedCustomColumns(prev, aliveCols),
                DELETED_CUSTOM_COLUMNS_KEY
              )
            );
          }
        }
        if (Array.isArray(idbTemplates) && idbTemplates.length > 0) {
          const aliveTemplates = filterTombstoned(idbTemplates, DELETED_TEMPLATE_TABS_KEY);
          // localStorage هو المرجع إن وُجدت قائمته (حتى لو فارغة بعد حذف الكل)
          const lsTabsRaw = (() => {
            try {
              return window.localStorage.getItem('balaghat_applied_template_tabs_v1');
            } catch {
              return null;
            }
          })();
          if (lsTabsRaw === null && aliveTemplates.length > 0) {
            setAppliedTemplateTabs((prev) => (prev.length > 0 ? prev : aliveTemplates));
          }
        }
        if (idbSchemas && typeof idbSchemas === 'object' && Object.keys(idbSchemas).length > 0) {
          setTemplateSchemasMap((prev) => filterTombstonedSchemas(
            mergeTemplateWorkspaceSchemaMaps(prev, filterTombstonedSchemas(idbSchemas))
          ));
        }
        // ترتيب/عناوين/إخفاء الأعمدة: تعديل المستخدم في localStorage هو المرجع،
        // وIDB للاسترداد فقط عند غياب القيمة المحلية (حتى لا يرجع تعديل محذوف)
        const lsHas = (key: string) => {
          try {
            return window.localStorage.getItem(key) !== null;
          } catch {
            return false;
          }
        };
        if (
          Array.isArray(idbOrder) &&
          idbOrder.length > 0 &&
          !lsHas(STORAGE_CUSTOM_EXCEL_ORDER_KEY)
        ) {
          setColumnOrder(idbOrder);
        }
        if (
          idbTitles &&
          typeof idbTitles === 'object' &&
          Object.keys(idbTitles).length > 0 &&
          !lsHas(STORAGE_COLUMN_TITLES_KEY)
        ) {
          setColumnTitles((prev) => ({ ...idbTitles, ...prev }));
        }
        if (
          Array.isArray(idbHiddenCols) &&
          idbHiddenCols.length > 0 &&
          !lsHas(STORAGE_HIDDEN_EXCEL_COLUMNS_KEY)
        ) {
          setHiddenColumns((prev) => (prev.length > 0 ? prev : idbHiddenCols));
        }
        if (Array.isArray(idbSyncQueue) && idbSyncQueue.length > 0) {
          let hydratedQueue: RealtimeSyncEvent[] = [];
          setSyncQueue((prev) => {
            const byId = new Map(prev.map((item) => [item.id, item]));
            for (const item of idbSyncQueue) {
              if (!byId.has(item.id)) byId.set(item.id, item);
            }
            const merged = Array.from(byId.values());
            syncQueueRef.current = merged;
            hydratedQueue = merged;
            return merged;
          });
          if (
            hydratedQueue.length > 0 &&
            (typeof navigator === 'undefined' || navigator.onLine !== false)
          ) {
            void runOrderedReconnectSyncRef.current();
          }
        }
      } finally {
        if (!cancelled) {
          storageHydratedRef.current = true;
          setStorageHydrated(true);
          void requestPersistentStorage();
          if (failedIdbKeysRef.current.size > 0) {
            setDriveBackupToast({
              type: 'error',
              message:
                'تعذّرت قراءة بعض البيانات المحلية المحفوظة، فلم يُكتب فوقها حتى لا تضيع. أعد تشغيل البرنامج، وإن استمرت المشكلة لا تحذف بيانات المتصفح/التطبيق.',
            });
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!storageHydratedRef.current || isAppLocked) return;
    // Load failed at startup: in-memory reports may be a partial/empty
    // fallback — never persist them over the stored copy.
    if (failedIdbKeysRef.current.has(IDB_REPORTS_KEY)) return;
    if (appLockEnabled) {
      if (activeCryptoKeyRef.current) {
        void saveEncryptedReportsPayload(reports, activeCryptoKeyRef.current);
      }
      return;
    }
    const serializedReports = (() => {
      try { return JSON.stringify(reports); } catch { return ''; }
    })();
    if (!shouldDropLocalStorageCopy(serializedReports)) {
      try {
        localStorage.setItem(STORAGE_REPORTS_KEY, serializedReports);
      } catch {
        // ignore quota error; IndexedDB below holds the full copy
      }
    }
    void saveIdbValue(IDB_REPORTS_KEY, reports, {
      allowEmptyOverwrite: true,
    }).then((saved) => {
      // Large report sets live in IndexedDB (+ Neon workspace sync once
      // approved); keeping a second copy in localStorage exhausts quota.
      if (saved && shouldDropLocalStorageCopy(serializedReports)) {
        try { localStorage.removeItem(STORAGE_REPORTS_KEY); } catch { /* ignore */ }
      }
    });
  }, [reports, storageHydrated, appLockEnabled, isAppLocked]);

  // Only inspect existing sync status on startup. A new device opts in with
  // its password and waits for owner approval before a session is requested.
  useEffect(() => {
    if (syncCheckedRef.current || !storageHydrated || isAppLocked) return;
    const op = operatorProfileRef.current;
    if (!op.hasCompletedOnboarding || !op.name.trim() || !op.phone.trim()) return;
    syncCheckedRef.current = true;
    let cancelled = false;
    void hydrateSecureTokenStorage([OPERATOR_SESSION_STORAGE_KEY, DEVICE_SECRET_STORAGE_KEY])
      .catch(() => undefined)
      .then(() => fetchSyncApprovalStatus())
      .then((res) => {
        if (cancelled) return;
        if (res.status === 'pending') {
          setSyncNotice(
            language === 'en'
              ? 'Your sync request is waiting for owner approval. The app remains available locally.'
              : 'طلب المزامنة بانتظار موافقة المالك. تقدر تستخدم البرنامج محلياً.'
          );
        } else if (res.status === 'suspended') {
          setSyncNotice(
            language === 'en'
              ? 'Synchronization is suspended by the owner. You can keep using the app locally without sync.'
              : 'المزامنة موقوفة من المالك. تقدر تكمل استخدام البرنامج محلياً بدون مزامنة.'
          );
        } else if (res.status === 'approved' && !isDashboardView) {
          decidePasswordGate(res);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Run once per session after profile hydration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageHydrated, isAppLocked]);

  useEffect(() => {
    if (!storageHydrated || isAppLocked) return;
    const hasIdentityOrData =
      reports.length > 0 ||
      activityLogs.length > 0 ||
      customColumns.length > 0 ||
      appliedTemplateTabs.length > 0 ||
      Object.keys(templateSchemasMap).length > 0 ||
      operatorProfile.hasCompletedOnboarding ||
      Boolean(operatorProfile.name.trim());
    if (!hasIdentityOrData) return;

    const delayMs = isDashboardView ? 80 : 1000;
    const timer = window.setTimeout(() => {
      void syncUserWorkspaceSnapshot({
        operatorName: operatorProfileRef.current.name.trim() || undefined,
        operatorPhone: operatorProfileRef.current.phone.trim() || undefined,
        programName,
        columnTitles,
        reports,
        customColumns,
        activityLogs,
        customTemplates: appliedTemplateTabsRef.current,
        templateSchemas: templateSchemasMapRef.current,
        templateReports: collectTemplateReportsMap(),
        notes: loadLocalNotes(),
        onPendingDualDeleteIds: handlePendingDualDeletes,
        onImageSyncWarning: (warnMsg) => {
          setDriveBackupToast((prev) => prev || { type: 'info', message: warnMsg });
        },
      })
        .then((ok) => {
          if (ok) {
            if (syncQueueRef.current.length === 0) {
              setSyncIssueMessage(null);
              setLastSyncError(null, true);
            }
          } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            const diag = formatSyncDiagnosticSummary(getLastSyncDiagnostic());
            const msg = diag || 'تعذرت مزامنة مساحة العمل مع الخادم';
            setSyncIssueMessage(msg);
            setLastSyncError(msg, true);
          }
        })
        .catch((err) => {
          if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            const msg = err instanceof Error ? err.message : 'تعذرت مزامنة مساحة العمل مع الخادم';
            setSyncIssueMessage(msg);
            setLastSyncError(msg, true);
          }
        });
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    reports,
    customColumns,
    activityLogs,
    programName,
    columnTitles,
    appliedTemplateTabs,
    templateSchemasMap,
    templateReportsVersion,
    operatorProfile.name,
    operatorProfile.phone,
    operatorProfile.hasCompletedOnboarding,
    storageHydrated,
    isAppLocked,
    isDashboardView,
    collectTemplateReportsMap,
  ]);

  useEffect(() => {
    try {
      const cleanSettings = { ...settings } as Record<string, unknown>;
      delete cleanSettings.githubRepo;
      delete cleanSettings.githubToken;
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(cleanSettings));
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

  const { knownReportIssues, knownAssignmentIssues } = useMemo(() => {
    return {
      knownReportIssues: extractUniqueIssueSuggestions(reports, 'reportIssue'),
      knownAssignmentIssues: extractUniqueIssueSuggestions(reports, 'assignmentIssue'),
    };
  }, [reports]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([extractMonthYear(getTodayDDMMYYYY()) || '11-2026']);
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

  const dailyNotifPayload = useMemo(
    () =>
      buildDailyBrowserNotificationPayload(
        reports,
        settings.maxDelayMinutesThreshold || 15,
        nowTick
      ),
    [reports, settings.maxDelayMinutesThreshold, nowTick]
  );

  const openDailySummaryTarget = (
    focus: 'today' | 'delayed' | 'date_custom',
    targetMonthYear?: string
  ) => {
    setActiveTab('workspace');
    if (targetMonthYear) {
      setSelectedMonth(targetMonthYear);
    }
    setSearchQuery('');
    setQuickFilterMode(focus);
    window.setTimeout(() => {
      document
        .getElementById('reports-table')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const openReportDirectly = (
    reportId: string,
    workOrder?: string,
    monthYear?: string,
    sourceList: ReportRecord[] = reports
  ): boolean => {
    const cleanId = (reportId || '').trim();
    const cleanWo = (workOrder || '').trim();
    const target =
      (cleanId ? sourceList.find((r) => r.id === cleanId) : undefined) ||
      (cleanWo ? sourceList.find((r) => r.workOrder.trim() === cleanWo) : undefined);

    if (!target) {
      if (monthYear) {
        setActiveTab('workspace');
        setSelectedMonth(monthYear);
      }
      return false;
    }

    setActiveTab('workspace');
    setSelectedMonth(target.monthYear);
    setQuickFilterMode('all');
    setSearchQuery('');
    setHighlightedReportId(target.id);
    setOpenedReportNotice({
      reportId: target.id,
      workOrder: target.workOrder,
      location: target.location,
      delayMinutes: target.assignmentDelayMinutes,
      threshold: settings.maxDelayMinutesThreshold || 15,
    });
    handleEditRecord(target);
    return true;
  };

  const openReportDirectlyRef = useRef(openReportDirectly);
  openReportDirectlyRef.current = openReportDirectly;

  const triggerOsPushForReports = async (
    candidateReports: ReportRecord[],
    overrideSettings: OneDriveSettings = settings
  ) => {
    const pushEnabled = overrideSettings.osPushNotificationsEnabled ?? false;
    if (!overrideSettings.alertsEnabled || !pushEnabled || candidateReports.length === 0) {
      return;
    }

    const threshold = overrideSettings.maxDelayMinutesThreshold || 15;
    const { pendingReports, nextNotifiedKeys } = filterExceededReportsForPush(
      candidateReports,
      threshold,
      notifiedPushKeysRef.current
    );
    if (pendingReports.length === 0) return;

    const currentPerm = getBrowserNotificationPermission();
    setOsPushPermission(currentPerm);

    const hasElectronBridge = Boolean(
      typeof window !== 'undefined' &&
        (window as Window & { electronPlatform?: { showNativeNotification?: unknown } })
          .electronPlatform?.showNativeNotification
    );

    if (!hasElectronBridge && currentPerm !== 'granted') {
      if (currentPerm === 'default') {
        setPendingOsPushReports((prev) => {
          const map = new Map(prev.map((r) => [r.id, r]));
          for (const rec of pendingReports) map.set(rec.id, rec);
          return Array.from(map.values());
        });
      }
      return;
    }

    notifiedPushKeysRef.current = new Set(nextNotifiedKeys);
    try {
      localStorage.setItem(
        STORAGE_PUSHED_EXCEEDED_KEY,
        JSON.stringify(nextNotifiedKeys)
      );
    } catch {
      // ignore storage errors
    }

    for (const rec of pendingReports) {
      const payload = buildExceededReportPushPayload(rec, threshold);
      await dispatchExceededReportPushNotification(payload, (clicked) => {
        openReportDirectlyRef.current(
          clicked.reportId,
          clicked.workOrder,
          clicked.monthYear
        );
      });
    }
  };

  const handleEnableOsPushAndFlush = async () => {
    const perm = await requestBrowserNotificationPermission();
    setOsPushPermission(perm);
    if (perm === 'granted' && pendingOsPushReports.length > 0) {
      const queued = [...pendingOsPushReports];
      setPendingOsPushReports([]);
      await triggerOsPushForReports(queued, settings);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    void registerPushServiceWorker();

    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data as
        | {
            type?: string;
            payload?: { reportId?: string; workOrder?: string; monthYear?: string };
          }
        | undefined;
      if (msg?.type === 'OPEN_REPORT_FROM_NOTIFICATION' && msg.payload) {
        openReportDirectlyRef.current(
          msg.payload.reportId || '',
          msg.payload.workOrder || '',
          msg.payload.monthYear || ''
        );
      }
    };

    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    sw?.addEventListener('message', handleSwMessage);

    const electronWin = window as Window & {
      electronPlatform?: {
        onNotificationOpenReport?: (
          cb: (data: { reportId?: string; workOrder?: string; monthYear?: string }) => void
        ) => () => void;
      };
    };
    const unsubscribeElectron = electronWin.electronPlatform?.onNotificationOpenReport?.(
      (data) => {
        openReportDirectlyRef.current(
          data?.reportId || '',
          data?.workOrder || '',
          data?.monthYear || ''
        );
      }
    );

    const link = parseDailySummaryDeepLink(window.location.search);
    if (link) {
      setActiveTab('workspace');
      if (link.monthYear) setSelectedMonth(link.monthYear);
      setQuickFilterMode(link.focus);
      window.setTimeout(() => {
        document
          .getElementById('reports-table')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    }

    return () => {
      sw?.removeEventListener('message', handleSwMessage);
      unsubscribeElectron?.();
    };
  }, []);

  useEffect(() => {
    const pending = pendingDeepLinkRef.current;
    if (!pending) return;
    const found = openReportDirectlyRef.current(
      pending.reportId,
      pending.workOrder,
      pending.monthYear,
      reports
    );
    if (found || storageHydrated) {
      pendingDeepLinkRef.current = null;
    }
  }, [reports, storageHydrated]);

  useEffect(() => {
    const canDispatch = shouldDispatchDailyBrowserNotification({
      enabled: Boolean(settings.browserDailyNotificationEnabled),
      scheduledTimeHHMM: settings.browserDailyNotificationTime || '17:00',
      lastSentDateISO: settings.lastBrowserDailyNotificationDate || '',
      now: nowTick,
      permission: getBrowserNotificationPermission(),
    });
    if (!canDispatch) return;

    const outcome = dispatchBrowserDailySummaryNotification(
      dailyNotifPayload,
      (payload) => openDailySummaryTarget(payload.focus, payload.stats.monthYear)
    );
    if (outcome.sent) {
      setSettings((prev) => ({
        ...prev,
        lastBrowserDailyNotificationDate: dailyNotifPayload.stats.todayISO,
      }));
    }
  }, [
    settings.browserDailyNotificationEnabled,
    settings.browserDailyNotificationTime,
    settings.lastBrowserDailyNotificationDate,
    nowTick,
    dailyNotifPayload,
  ]);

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

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredReports = useMemo(() => {
    const threshold = settings.maxDelayMinutesThreshold || 15;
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
        const isToday = isReportRegisteredOnDate(
          r,
          dailyNotifPayload.stats.todayDDMMYYYY,
          dailyNotifPayload.stats.todayISO
        );
        if (!isToday) return false;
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
    dailyNotifPayload.stats.todayDDMMYYYY,
    dailyNotifPayload.stats.todayISO,
    settings.maxDelayMinutesThreshold,
  ]);

  const isMainFlowmeterMode = useMemo(
    () =>
      isFlowmeterTemplate({
        programName,
        columnTitles,
        customColumns,
      }),
    [programName, columnTitles, customColumns]
  );

  const mainFormModel = useMemo(
    () =>
      resolveDynamicFormModel({
        programName,
        columnTitles,
        customColumns,
        hiddenColumns,
      }),
    [programName, columnTitles, customColumns, hiddenColumns]
  );

  const mainFlowmeterCarryResult = useMemo(
    () =>
      isMainFlowmeterMode
        ? applyFlowmeterCarryForward(filteredReports, customColumns)
        : null,
    [isMainFlowmeterMode, filteredReports, customColumns]
  );

  const selectedMonthReports = useMemo(
    () => reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(selectedMonth)),
    [reports, selectedMonth]
  );

  const shareExcelFilename = useMemo(
    () =>
      buildMonthExcelFilename(
        settings.excelFilename,
        shareExportFormat === 'summary'
          ? `${selectedMonth}_مختصر_9_اعمدة`
          : selectedMonth
      ),
    [settings.excelFilename, selectedMonth, shareExportFormat]
  );

  const newlyAddedReportIdSet = useMemo(
    () => new Set(newlyAddedReportIds),
    [newlyAddedReportIds]
  );

  const alertsTargetMonth = useMemo(() => {
    if (!showAllMonths) return selectedMonth;
    const monthsWithReports = sortMonthYearsDesc(
      Array.from(new Set(reports.map((r) => r.monthYear).filter(Boolean)))
    );
    return monthsWithReports[0] || availableMonths[0] || selectedMonth;
  }, [showAllMonths, selectedMonth, reports, availableMonths]);

  const allAlerts = useMemo(
    () =>
      // تنبيهات تأخير الإسناد خاصة بالبلاغات؛ لا تظهر في قالب القراءة
      isMainFlowmeterMode
        ? []
        : evaluateReportAlerts(reports, settings, nowTick, alertsTargetMonth),
    [reports, settings, nowTick, alertsTargetMonth, isMainFlowmeterMode]
  );

  const visibleAlerts = useMemo(() => {
    const priorityRank = { high: 0, medium: 1, low: 2 } as const;
    return allAlerts
      .filter((a) => !dismissedAlertIds.includes(a.id) && a.visualAlert !== false)
      .sort((a, b) => {
        const pA = priorityRank[a.priority || 'medium'];
        const pB = priorityRank[b.priority || 'medium'];
        return pA - pB;
      });
  }, [allAlerts, dismissedAlertIds]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unlockOnce = () => {
      unlockAlertAudioContext();
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
    window.addEventListener('keydown', unlockOnce, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  // Report-delay sounds/priority tones pruned: the 15-minute warning and
  // mandatory reason live inside registration; sounds are community-only.

  const dismissedAlertsCount = allAlerts.length - visibleAlerts.length;

  useEffect(() => {
    if (!notificationsOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        notificationsContainerRef.current &&
        !notificationsContainerRef.current.contains(event.target as Node)
      ) {
        setNotificationsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notificationsOpen]);

  const syncQueueRef = useRef<RealtimeSyncEvent[]>(syncQueue);
  syncQueueRef.current = syncQueue;
  const operatorProfileRef = useRef<OperatorProfile>(operatorProfile);
  operatorProfileRef.current = operatorProfile;
  const reportsRef = useRef<ReportRecord[]>(reports);
  reportsRef.current = reports;
  const settingsRef = useRef<OneDriveSettings>(settings);
  settingsRef.current = settings;
  const customColumnsRef = useRef<CustomColumn[]>(customColumns);
  customColumnsRef.current = customColumns;
  const columnOrderRef = useRef<string[]>(columnOrder);
  columnOrderRef.current = columnOrder;
  const programNameRef = useRef<string>(programName);
  programNameRef.current = programName;
  const columnTitlesRef = useRef<Record<string, string>>(columnTitles);
  columnTitlesRef.current = columnTitles;
  const activityLogsRef = useRef<ActivityLogEntry[]>(activityLogs);
  activityLogsRef.current = activityLogs;

  // Losslessly fold any legacy duplicate custom column named like
  // 'سبب تأخير الإسناد' / 'مشكلة الإسناد' back into the built-in field.
  useEffect(() => {
    const res = dedupeAssignmentIssueCustomColumns(reports, customColumns);
    if (!res.changed) return;
    if (res.reports !== reports) {
      setReports(res.reports);
    }
    setCustomColumns(res.customColumns);
    const removedSet = new Set(res.removedIds);
    setColumnOrder((prev) => {
      const next = prev.filter((id) => !removedSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [reports, customColumns]);

  // Flush local data to IndexedDB when the app is hidden/closed or the
  // desktop updater asks, so the newest records are on disk before an
  // update restart instead of only in memory.
  useEffect(() => {
    const flushLocalData = () => {
      if (!storageHydratedRef.current) return;
      if (!failedIdbKeysRef.current.has(IDB_REPORTS_KEY)) {
        void saveIdbValue(IDB_REPORTS_KEY, reportsRef.current, {
          allowEmptyOverwrite: true,
        });
      }
      if (!failedIdbKeysRef.current.has(IDB_ACTIVITY_LOGS_KEY)) {
        void saveIdbValue(IDB_ACTIVITY_LOGS_KEY, activityLogsRef.current, {
          allowEmptyOverwrite: true,
        });
      }
      if (!failedIdbKeysRef.current.has(IDB_CUSTOM_COLS_KEY)) {
        void saveIdbValue(IDB_CUSTOM_COLS_KEY, customColumnsRef.current, {
          allowEmptyOverwrite: true,
        });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushLocalData();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', flushLocalData);
    window.addEventListener('wfm:flush-local-data', flushLocalData);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', flushLocalData);
      window.removeEventListener('wfm:flush-local-data', flushLocalData);
    };
  }, []);
  const flushPromiseRef = useRef<Promise<void> | null>(null);
  const pendingFlushRequestedRef = useRef<boolean>(false);
  const flushChainDepthRef = useRef<number>(0);
  const lastVisibilitySyncAtRef = useRef<number>(0);
  const initialLoginSyncedRef = useRef<boolean>(false);
  const initialLoginBackupSentRef = useRef<boolean>(false);

  const applyFullWorkspaceExtras = useCallback(
    (
      payload: {
        customTemplates?: unknown[];
        templateSchemas?: Record<string, unknown>;
        templateReports?: Record<string, unknown[]>;
        notes?: unknown[];
      },
      mode: 'merge' | 'replace',
      blockedIds: string[] = []
    ) => {
      const normalizedTemplates: Array<{ id: string; name: string; template: PublicSharedTemplate }> = [];
      if (Array.isArray(payload.customTemplates)) {
        for (const item of payload.customTemplates) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : '';
          if (!id) continue;
          const tplObj =
            rec.template && typeof rec.template === 'object'
              ? (rec.template as PublicSharedTemplate)
              : (rec as unknown as PublicSharedTemplate);
          const name =
            (typeof rec.name === 'string' && rec.name.trim()) ||
            (typeof tplObj.name === 'string' && tplObj.name.trim()) ||
            id;
          normalizedTemplates.push({ id, name, template: tplObj });
        }
      }

      const aliveTemplates =
        mode === 'merge'
          ? filterTombstoned(normalizedTemplates, DELETED_TEMPLATE_TABS_KEY)
          : normalizedTemplates;
      if (mode === 'replace') {
        // استبدال صريح: القوالب المستعادة تعود بقرار المستخدم
        for (const t of normalizedTemplates) {
          clearTombstone(DELETED_TEMPLATE_TABS_KEY, t.id);
        }
      }
      if (aliveTemplates.length > 0 || mode === 'replace') {
        setAppliedTemplateTabs((prev) => {
          if (mode === 'replace') {
            return aliveTemplates;
          }
          const byId = new Map(prev.map((t) => [t.id, t]));
          for (const t of aliveTemplates) {
            if (!byId.has(t.id)) {
              byId.set(t.id, t);
            }
          }
          return Array.from(byId.values());
        });
      }

      if (payload.templateSchemas && typeof payload.templateSchemas === 'object') {
        const incomingSchemas = payload.templateSchemas as Record<string, TemplateWorkspaceSchema>;
        setTemplateSchemasMap((prev) =>
          mode === 'replace'
            ? incomingSchemas
            : { ...filterTombstonedSchemas(incomingSchemas), ...prev }
        );
      }

      if (payload.templateReports && typeof payload.templateReports === 'object' && typeof window !== 'undefined') {
        const blocked = new Set(blockedIds);
        const deletedTabIds =
          mode === 'merge' ? tombstoneIdSet(DELETED_TEMPLATE_TABS_KEY) : new Set<string>();
        for (const [tabId, rawList] of Object.entries(payload.templateReports)) {
          if (!Array.isArray(rawList)) continue;
          if (deletedTabIds.has(tabId)) continue;
          const incomingList = (rawList as unknown as ReportRecord[]).filter(
            (r) => r && typeof r.id === 'string' && !blocked.has(r.id)
          );
          const storageKey = `balaghat_tpl_workspace_${tabId}_reports`;
          try {
            let nextList = incomingList;
            if (mode === 'merge') {
              const existingRaw = window.localStorage.getItem(storageKey);
              const existingList: ReportRecord[] = existingRaw ? JSON.parse(existingRaw) : [];
              const mergedRes = mergeRestoredReportsSafely(
                Array.isArray(existingList) ? existingList : [],
                incomingList,
                blockedIds
              );
              nextList = mergedRes.merged;
            }
            writeTemplateReportsResilient(tabId, nextList);
            window.dispatchEvent(
              new CustomEvent('balaghat:template-reports-restored', {
                detail: { tabId },
              })
            );
          } catch {
            // ignore storage quota errors
          }
        }
      }

      if (Array.isArray(payload.notes)) {
        const normalizedIncomingNotes = normalizeNotesArray(payload.notes);
        if (mode === 'replace') {
          saveLocalNotes(normalizedIncomingNotes);
          window.dispatchEvent(new CustomEvent('balaghat:notes-restored'));
        } else if (normalizedIncomingNotes.length > 0) {
          const mergedNotes = mergeCloudAndLocalNotes(loadLocalNotes(), normalizedIncomingNotes);
          saveLocalNotes(mergedNotes);
          window.dispatchEvent(new CustomEvent('balaghat:notes-restored'));
        }
      }
    },
    []
  );

  const handlePendingDualDeletes = useCallback((ids: string[]) => {
    if (!Array.isArray(ids) || ids.length === 0) return;
    recordLocalDeletedReportIds(ids);
    const idSet = new Set(ids);
    setReports((prev) => prev.filter((r) => !idSet.has(r.id)));
    if (typeof window !== 'undefined') {
      for (const tab of appliedTemplateTabsRef.current) {
        try {
          const storageKey = `balaghat_tpl_workspace_${tab.id}_reports`;
          const raw = window.localStorage.getItem(storageKey);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) continue;
          const filtered = parsed.filter(
            (r) => !r || typeof r.id !== 'string' || !idSet.has(r.id)
          );
          if (filtered.length !== parsed.length) {
            writeTemplateReportsResilient(tab.id, filtered);
            window.dispatchEvent(
              new CustomEvent('balaghat:template-reports-restored', {
                detail: { tabId: tab.id },
              })
            );
          }
        } catch {
          // ignore per-tab cleanup errors
        }
      }
    }
    void ackPendingDualDeletes(ids);
  }, []);

  const handleWorkspaceRestored = useCallback(
    (result: WorkspaceRestoreResult): { addedCount: number; totalCount: number } => {
      const ownerBlockedIds = Array.isArray(result.pendingDualDeleteIds)
        ? result.pendingDualDeleteIds
        : [];
      if (ownerBlockedIds.length > 0) {
        recordLocalDeletedReportIds(ownerBlockedIds);
      }
      const blockedIds = Array.from(new Set([...ownerBlockedIds, ...loadLocalDeletedReportIds()]));
      const incomingReports = normalizeReportRecords(
        Array.isArray(result.reports)
          ? (result.reports as unknown as ReportRecord[])
          : []
      );
      const currentOp = loadOperatorProfile();
      const opIdentity = {
        operatorName: (currentOp.name || operatorProfileRef.current.name || result.operatorName || '').trim(),
        operatorPhone: (currentOp.phone || operatorProfileRef.current.phone || result.operatorPhone || '').trim(),
      };
      const { merged, addedCount, updatedCount, hasChanges } = mergeRestoredReportsSafely(
        reportsRef.current,
        incomingReports,
        blockedIds,
        opIdentity
      );
      if (hasChanges || merged.length !== reportsRef.current.length) {
        setReports(merged);
      }
      if (Array.isArray(result.customColumns) && result.customColumns.length > 0) {
        const normalizedCols: CustomColumn[] = result.customColumns.map((c) => ({
          id: c.id,
          name: c.name,
          type: normalizeCustomColumnType(c.type),
        }));
        setCustomColumns((prev) =>
          filterTombstoned(
            mergePreservedCustomColumns(prev, normalizedCols),
            DELETED_CUSTOM_COLUMNS_KEY
          )
        );
      }
      if (
        result.programName &&
        result.programName.trim() &&
        (programNameRef.current === DEFAULT_PROGRAM_NAME_AR ||
          programNameRef.current === DEFAULT_PROGRAM_NAME_EN)
      ) {
        const cleanName = result.programName.trim();
        setProgramName(cleanName);
        setStoredProgramName(cleanName);
      }
      if (result.columnTitles && Object.keys(result.columnTitles).length > 0) {
        setColumnTitles((prev) => ({ ...result.columnTitles, ...prev }));
      }
      applyFullWorkspaceExtras(
        {
          customTemplates: result.customTemplates,
          templateSchemas: result.templateSchemas,
          templateReports: result.templateReports,
          notes: result.notes,
        },
        'merge',
        blockedIds
      );
      if (ownerBlockedIds.length > 0) {
        void ackPendingDualDeletes(ownerBlockedIds);
      }
      return { addedCount: addedCount + updatedCount, totalCount: merged.length };
    },
    [applyFullWorkspaceExtras]
  );

  const accountDeltaSyncInFlightRef = useRef<boolean>(false);
  const runBackgroundAccountDeltaSync = useCallback(
    async (opName?: string, opPhone?: string) => {
      if (accountDeltaSyncInFlightRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const profile = loadOperatorProfile();
      const name = (opName || profile.name || operatorProfileRef.current.name || '').trim();
      const phone = (opPhone || profile.phone || operatorProfileRef.current.phone || '').trim();
      if (!name || !phone || isAppLocked) return;
      if (!hasCachedOperatorToken()) return;

      accountDeltaSyncInFlightRef.current = true;
      try {
        const restored = await restoreUserWorkspaceFromDashboard({
          operatorName: name,
          operatorPhone: phone,
        });
        if (restored.ok && restored.matched) {
          const outcome = handleWorkspaceRestored(restored);
          if (outcome.addedCount > 0) {
            setDriveBackupToast((prev) =>
              prev || {
                type: 'success',
                message: `تمت مزامنة ${outcome.addedCount} تحديث/سجل مرتبط بحسابك (${name}) دون أي تكرار.`,
              }
            );
          }
        }
      } catch {
        // non-blocking silent delta check
      } finally {
        accountDeltaSyncInFlightRef.current = false;
      }
    },
    [handleWorkspaceRestored, isAppLocked]
  );

  const runBackgroundAccountDeltaSyncRef = useRef(runBackgroundAccountDeltaSync);
  runBackgroundAccountDeltaSyncRef.current = runBackgroundAccountDeltaSync;

  const initialAccountDeltaSyncedRef = useRef<boolean>(false);
  useEffect(() => {
    if (!storageHydrated || isAppLocked || initialAccountDeltaSyncedRef.current) return;
    const stored = loadOperatorProfile();
    if (stored.name.trim() && stored.phone.trim()) {
      initialAccountDeltaSyncedRef.current = true;
      void runBackgroundAccountDeltaSync(stored.name.trim(), stored.phone.trim());
    }
  }, [storageHydrated, isAppLocked, runBackgroundAccountDeltaSync]);

  useEffect(() => {
    const pendingTotal = outboxStatus ? outboxStatus.pendingCount : syncQueue.length;
    const isSyncActive = isSyncFlushing || Boolean(outboxStatus?.isSyncing);
    const activeSyncStatus = !isOnline
      ? 'offline'
      : isSyncActive
      ? 'syncing'
      : pendingTotal > 0
      ? 'pending'
      : outboxStatus?.status === 'error' || syncIssueMessage
      ? 'error'
      : 'synced';
    const accountLabel = operatorProfile.name.trim()
      ? `${operatorProfile.name.trim()}${
          operatorProfile.phone.trim() ? ` (${operatorProfile.phone.trim()})` : ''
        }`
      : '';
    void syncDesktopBackgroundSettingsToElectron(
      {
        ...desktopBgSettings,
        lowSpecMode: Boolean(appearance.lowSpecMode),
      },
      {
        pendingCount: pendingTotal,
        syncStatus: activeSyncStatus,
        accountLabel,
      }
    );
  }, [
    desktopBgSettings,
    appearance.lowSpecMode,
    isOnline,
    isSyncFlushing,
    outboxStatus,
    syncQueue.length,
    syncIssueMessage,
    operatorProfile.name,
    operatorProfile.phone,
  ]);

  useEffect(() => {
    return subscribeDesktopBackgroundEvents({
      onBackgroundModeChanged: (next) => {
        const saved = saveDesktopBackgroundSettings({
          ...next,
          lowSpecMode: Boolean(appearance.lowSpecMode),
        });
        setDesktopBgSettings(saved);
      },
      onTriggerBackgroundSync: () => {
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void runOrderedReconnectSyncRef.current();
          void runBackgroundAccountDeltaSyncRef.current();
        }
      },
      onWindowBackgroundHidden: () => {
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void runOrderedReconnectSyncRef.current();
          void runBackgroundAccountDeltaSyncRef.current();
        }
      },
    });
  }, [appearance.lowSpecMode]);

  const mainWorkspaceSchema = useMemo<TemplateWorkspaceSchema>(
    () => ({
      templateId: MAIN_WORKSPACE_TEMPLATE_ID,
      customColumns,
      columnOrder,
      columnTitles,
      hiddenColumns,
      columnWidths,
      excelStyle: excelStyleConfig,
      excelFilename: settings.excelFilename,
    }),
    [
      customColumns,
      columnOrder,
      columnTitles,
      hiddenColumns,
      columnWidths,
      excelStyleConfig,
      settings.excelFilename,
    ]
  );

  const updateIsolatedTemplateSchema = useCallback(
    (
      targetId: string,
      updater: (prev: TemplateWorkspaceSchema) => TemplateWorkspaceSchema
    ) => {
      if (!targetId || targetId === MAIN_WORKSPACE_TEMPLATE_ID || targetId === 'main_workspace') {
        return;
      }
      const matchedTab = appliedTemplateTabsRef.current.find((t) => t.id === targetId);
      setTemplateSchemasMap((prevMap) => {
        const current =
          prevMap[targetId] ||
          createSchemaFromTemplate(targetId, matchedTab?.template, excelStyleConfig);
        const updated = updater(current);
        return {
          ...prevMap,
          [targetId]: {
            ...updated,
            revision: (current.revision || 0) + 1,
            updatedAt: getDashboardClockNow().toISOString(),
          },
        };
      });
    },
    [excelStyleConfig]
  );

  const resolvedExcelSpecTargetId = useMemo(() => {
    if (
      excelSpecTargetId !== MAIN_WORKSPACE_TEMPLATE_ID &&
      appliedTemplateTabs.some((t) => t.id === excelSpecTargetId)
    ) {
      return excelSpecTargetId;
    }
    return MAIN_WORKSPACE_TEMPLATE_ID;
  }, [excelSpecTargetId, appliedTemplateTabs]);

  const resolvedExcelStyleTargetId = useMemo(() => {
    if (
      excelStyleTargetId !== 'main_workspace' &&
      appliedTemplateTabs.some((t) => t.id === excelStyleTargetId)
    ) {
      return excelStyleTargetId;
    }
    return 'main_workspace';
  }, [excelStyleTargetId, appliedTemplateTabs]);

  const excelTemplateTargets = useMemo<TemplateSwitcherTarget[]>(() => {
    const mainLabel = language === 'en' ? 'Reports Board (Main)' : 'لوحة البلاغات';
    const items: TemplateSwitcherTarget[] = [
      {
        id: MAIN_WORKSPACE_TEMPLATE_ID,
        label: mainLabel,
        isMain: true,
        columnsCount:
          BASE_EXCEL_SPEC_COLUMNS.length + customColumns.length - hiddenColumns.length,
        category: 'main',
      },
    ];
    for (const tab of appliedTemplateTabs) {
      const schema = resolveTargetSchema(tab.id, mainWorkspaceSchema, templateSchemasMap, tab);
      items.push({
        id: tab.id,
        label: tab.name,
        isMain: false,
        columnsCount:
          tab.template.kind === 'code' && tab.template.codeDefinition
            ? tab.template.codeDefinition.columns.length + 1
            : builtinTemplateColumns(tab.template.kind)
              ? builtinTemplateColumns(tab.template.kind)!.length +
                schema.customColumns.length -
                schema.hiddenColumns.length
              : BASE_EXCEL_SPEC_COLUMNS.length +
                schema.customColumns.length -
                schema.hiddenColumns.length,
        category: tab.template.category,
      });
    }
    return items;
  }, [
    language,
    customColumns.length,
    hiddenColumns.length,
    appliedTemplateTabs,
    mainWorkspaceSchema,
    templateSchemasMap,
  ]);

  const activeExcelSpecTab = useMemo(
    () => appliedTemplateTabs.find((t) => t.id === resolvedExcelSpecTargetId) || null,
    [appliedTemplateTabs, resolvedExcelSpecTargetId]
  );

  const activeExcelSpecSchema = useMemo(
    () =>
      resolveTargetSchema(
        resolvedExcelSpecTargetId,
        mainWorkspaceSchema,
        templateSchemasMap,
        activeExcelSpecTab
      ),
    [resolvedExcelSpecTargetId, mainWorkspaceSchema, templateSchemasMap, activeExcelSpecTab]
  );

  const activeExcelStyleTab = useMemo(
    () => appliedTemplateTabs.find((t) => t.id === resolvedExcelStyleTargetId) || null,
    [appliedTemplateTabs, resolvedExcelStyleTargetId]
  );

  const activeExcelStyleSchema = useMemo(
    () =>
      resolvedExcelStyleTargetId === 'main_workspace'
        ? mainWorkspaceSchema
        : resolveTargetSchema(
            resolvedExcelStyleTargetId,
            mainWorkspaceSchema,
            templateSchemasMap,
            activeExcelStyleTab
          ),
    [resolvedExcelStyleTargetId, mainWorkspaceSchema, templateSchemasMap, activeExcelStyleTab]
  );

  // حمّل قراءات قوالب الفلوميتر الشهري حتى يعرض التحليل الشامل تحليلها
  // الصحيح عند اختيارها، لا تحليل بلاغات فارغاً.
  useEffect(() => {
    const flowmeterTabs = appliedTemplateTabs.filter(
      (tab) => tab.template.kind === 'flowmeter_monthly'
    );
    if (flowmeterTabs.length === 0) return;
    let cancelled = false;
    void Promise.all(
      flowmeterTabs.map(async (tab) => {
        try {
          const result = await loadFlowmeterStored(tab.id);
          return [tab.id, flowmeterMonthlyAnalyticsRecords(result.state, tab.id)] as const;
        } catch {
          return [tab.id, []] as const;
        }
      })
    ).then((entries) => {
      if (!cancelled) setFlowmeterAnalyticsReports(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [appliedTemplateTabs, templateReportsVersion, activeTab]);

  // التحليلات الشاملة تعمل مع جميع القوالب: حمّل سجلات العملاء
  // وقائمة عدادات الصور وحوّلها لصفوف تحليل، فيشتغل أي قالب جديد
  // مع اللوحة تلقائيًا دون إعداد إضافي.
  useEffect(() => {
    if (activeTab !== 'analytics') return;
    let cancelled = false;
    void (async () => {
      try {
        const keys = await listIdbKeys();
        const customerRows: ReportRecord[] = [];
        for (const key of keys.filter((k) => k.startsWith('balaghat_idb_customer_info_'))) {
          const saved = await loadIdbValue<CustomerInfoState>(key);
          if (saved?.records) customerRows.push(...customerAnalyticsRecords(saved.records));
        }
        const registry = await loadIdbValue<MeterRegistryState>('balaghat_idb_meter_registry_v1');
        if (!cancelled) {
          setBuiltinAnalyticsReports({
            customer: customerRows,
            meter: meterRegistryAnalyticsRecords(registry?.entries ?? []),
          });
        }
      } catch { /* analytics stays with other templates */ }
    })();
    return () => { cancelled = true; };
  }, [activeTab, templateReportsVersion]);

  const comprehensiveTemplateOptions = useMemo(() => {
    const list: Array<{
      id: string;
      name: string;
      reports: ReportRecord[];
      programName?: string;
      category?: string;
      kind?: 'flowmeter_monthly' | 'code' | 'customer_info' | 'meter_search';
      columnTitles?: Record<string, string>;
      customColumns?: CustomColumn[];
      hiddenColumns?: string[];
      isFlowmeterMode?: boolean;
    }> = [
      {
        id: 'workspace_main',
        name: language === 'en' ? 'Main Reports Board' : 'لوحة البلاغات الرئيسية',
        reports: reports,
        programName,
        columnTitles,
        customColumns,
        hiddenColumns,
        isFlowmeterMode: isMainFlowmeterMode,
      },
    ];
    for (const tab of appliedTemplateTabs) {
      let tplReports: ReportRecord[] = [];
      if (tab.template.kind === 'customer_info') {
        tplReports = builtinAnalyticsReports.customer;
      } else if (tab.template.kind === 'meter_search') {
        tplReports = builtinAnalyticsReports.meter;
      } else if (tab.template.kind === 'flowmeter_monthly') {
        tplReports = flowmeterAnalyticsReports[tab.id] || [];
      } else if (tab.template.kind === 'code' && tab.template.codeDefinition) {
        try {
          const raw =
            typeof window !== 'undefined'
              ? localStorage.getItem(`balaghat_code_template_${tab.id}_v1`)
              : null;
          tplReports = codeTemplateAnalyticsRecords(
            tab.template.codeDefinition,
            parseCodeTemplateValues(raw),
            tab.id
          );
        } catch {
          tplReports = [];
        }
      } else {
        try {
          const raw = typeof window !== 'undefined' ? localStorage.getItem(`balaghat_tpl_workspace_${tab.id}_reports`) : null;
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) tplReports = normalizeReportRecords(parsed as ReportRecord[]);
          }
        } catch {
          // ignore
        }
      }
      const schema = templateSchemasMap[tab.id];
      const tplCustomCols = schema?.customColumns ?? tab.template.customColumns ?? [];
      const tplTitles = schema?.columnTitles ?? tab.template.columnTitles ?? {};
      const tplHidden = schema?.hiddenColumns ?? tab.template.hiddenColumns ?? [];
      const tplProgramName = tab.template.programName || tab.name || tab.template.name;
      list.push({
        id: tab.id,
        name: tab.name || tab.template.name,
        reports: tplReports,
        programName: tplProgramName,
        category: tab.template.category,
        kind: tab.template.kind,
        columnTitles: tplTitles,
        customColumns: tplCustomCols,
        hiddenColumns: tplHidden,
        isFlowmeterMode:
          tab.template.kind === 'flowmeter_monthly' ||
          isFlowmeterTemplate({
            programName: tplProgramName,
            templateName: tab.name || tab.template.name,
            category: tab.template.category,
            columnTitles: tplTitles,
            customColumns: tplCustomCols,
          }),
      });
    }
    return list;
  }, [
    reports,
    appliedTemplateTabs,
    templateReportsVersion,
    flowmeterAnalyticsReports,
    builtinAnalyticsReports,
    language,
    programName,
    columnTitles,
    customColumns,
    hiddenColumns,
    isMainFlowmeterMode,
    templateSchemasMap,
  ]);

  const handleApplySharedTemplate = useCallback(
    (rawTpl: PublicSharedTemplate) => {
      const normalized = normalizeAndEnsureTemplateCompatibility(rawTpl);
      const tpl = toApplicableSharedTemplate(normalized, rawTpl.id);
      const { tabs, targetTabId } = upsertAppliedTemplateTab(appliedTemplateTabsRef.current, tpl);
      clearTombstone(DELETED_TEMPLATE_TABS_KEY, targetTabId);
      clearTombstone(DELETED_TEMPLATE_TABS_KEY, tpl.id);
      appliedTemplateTabsRef.current = tabs;
      setAppliedTemplateTabs(tabs);
      setTemplateSchemasMap((prevMap) => ({
        ...prevMap,
          [targetTabId]: {
            ...createSchemaFromTemplate(targetTabId, tpl, excelStyleConfig),
            revision: 1,
            updatedAt: tpl.updatedAt || getDashboardClockNow().toISOString(),
          },
      }));
      setExcelSpecTargetId(targetTabId);
      setActiveTab(targetTabId);

      // Register template application/sync immediately in Dashboard with operator identity
      const isClientLocalTemplateId =
        tpl.id.startsWith('imported_') ||
        tpl.id.startsWith('custom_preset_') ||
        tpl.id.startsWith('rollback_');
      if (!isClientLocalTemplateId) {
        void recordTemplateTrial(tpl.id);
      }
      if (
        tpl.id.startsWith('imported_') ||
        tpl.id.startsWith('custom_preset_')
      ) {
        void publishUiTemplate({
          name: tpl.name,
          description: tpl.description,
          category: tpl.category,
          programName: tpl.programName,
          columnTitles: tpl.columnTitles || {},
          customColumns: (tpl.customColumns || []).map((c) => ({
            id: c.id,
            name: c.name,
            type: normalizeCustomColumnType(c.type),
          })),
          hiddenColumns: tpl.hiddenColumns,
          excelStyle: excelStyleConfig,
          analyticsLayout: { panels: analyticsPanels },
        });
      }
      void sendTelemetryAction({
        actionType: 'TEMPLATE_CREATE',
        actionSummary: `إضافة وتفعيل قالب "${tpl.name}" (${tpl.programName})`,
        operatorName: operatorProfileRef.current.name.trim() || undefined,
        operatorPhone: operatorProfileRef.current.phone.trim() || undefined,
        changes: {
          templateId: tpl.id,
          templateName: tpl.name,
          programName: tpl.programName,
          category: tpl.category,
        },
      });

      setDriveBackupToast({
        type: 'success',
        message: `تمت إضافة قالب "${tpl.name}" إلى الشريط وتطبيقه كمساحة مستقلة مع بقاء «لوحة البلاغات» وسجلاتها دون تغيير.`,
      });
    },
    [excelStyleConfig, analyticsPanels]
  );

  const handleRestorePreviousTemplate = useCallback(
    (snap: {
      programName: string;
      columnTitles: Record<string, string>;
      customColumns: CustomColumn[];
      excelStyle: ExcelTableStyleConfig;
      analyticsPanels: AnalyticsPanelConfigItem[];
    }) => {
      const cleanName = snap.programName.trim();
      if (cleanName) {
        setProgramName(cleanName);
        setStoredProgramName(cleanName);
      }
      const restoredTitles = { ...(snap.columnTitles || {}) };
      setColumnTitles(restoredTitles);
      setStoredColumnTitles(restoredTitles);
      if (Array.isArray(snap.customColumns)) {
        setCustomColumns((prev) =>
          filterTombstoned(
            mergePreservedCustomColumns(prev, snap.customColumns),
            DELETED_CUSTOM_COLUMNS_KEY
          )
        );
      }
      if (snap.excelStyle) {
        setExcelStyleConfig(snap.excelStyle);
        saveExcelStyleConfig(snap.excelStyle);
      }
      if (Array.isArray(snap.analyticsPanels)) {
        const normalized = normalizeAnalyticsPanels(snap.analyticsPanels);
        setAnalyticsPanels(normalized);
        saveAnalyticsPanelsConfig(normalized);
      }
      setDriveBackupToast({
        type: 'success',
        message: `تمت استعادة الإعداد السابق (${cleanName || 'النظام'}) بنجاح دون تعديل السجلات.`,
      });
    },
    []
  );

  useEffect(() => {
    saveSyncQueue(syncQueue);
  }, [syncQueue]);

  const flushSyncQueue = async (overrideQueue?: RealtimeSyncEvent[]): Promise<boolean> => {
    if (flushPromiseRef.current) {
      pendingFlushRequestedRef.current = true;
      await flushPromiseRef.current;
      return syncQueueRef.current.length === 0;
    }

    const initialQueue = overrideQueue || syncQueueRef.current;
    const inFlightIds = new Set(initialQueue.map((item) => item.id));
    if (!initialQueue || initialQueue.length === 0) {
      setIsSyncFlushing(false);
      return true;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsSyncFlushing(false);
      return false;
    }

    let shouldChainNextFlush = false;
    let flushSucceeded = true;
    setIsSyncFlushing(true);
    const runner = (async () => {
      // Drive Apps Script mirror pruned: sync goes to the dashboard only.
      const storedOp = loadOperatorProfile();
      const opName = (
        operatorProfileRef.current.name ||
        storedOp.name ||
        ''
      ).trim();
      const opPhone = (
        operatorProfileRef.current.phone ||
        storedOp.phone ||
        ''
      ).trim();

      const result = await flushSharedSyncQueue({
        queue: initialQueue,
        googleDriveWebhookUrl: undefined,
        username: opName || undefined,
        userPhone: opPhone || undefined,
        onQueueUpdated: (workingQueue) => {
          const addedWhileFlushing = syncQueueRef.current.filter(
            (item) => !inFlightIds.has(item.id)
          );
          const reconciled = Array.from(
            new Map([...workingQueue, ...addedWhileFlushing].map((item) => [item.id, item])).values()
          );
          syncQueueRef.current = reconciled;
          setSyncQueue(reconciled);
          void saveSyncQueue(reconciled);
        },
        onIssue: (msg) => {
          if (!msg) {
            setSyncIssueMessage(null);
            setLastSyncError(null);
            return;
          }
          const diag = formatSyncDiagnosticSummary(getLastSyncDiagnostic());
          const fullMsg = diag && !msg.includes(diag) ? `${msg} · ${diag}` : msg;
          setSyncIssueMessage(fullMsg);
          setLastSyncError(fullMsg);
        },
      });

      if (result.failedCount > 0 || (result.remainingQueue?.length ?? 0) > 0) {
        flushSucceeded = false;
      } else {
        flushSucceeded = true;
        setSyncIssueMessage(null);
        setLastSyncError(null);
      }

      if (
        result.failedCount === 0 &&
        flushChainDepthRef.current < 1 &&
        (syncQueueRef.current.length > 0 || pendingFlushRequestedRef.current)
      ) {
        shouldChainNextFlush = true;
      }
    })().catch((err) => {
      flushSucceeded = false;
      const errMsg = err instanceof Error ? err.message : 'تعذرت مزامنة الطابور';
      const diag = formatSyncDiagnosticSummary(getLastSyncDiagnostic());
      const fullMsg = diag ? `${errMsg} · ${diag}` : errMsg;
      setSyncIssueMessage(fullMsg);
      setLastSyncError(fullMsg);
    });

    const wrappedPromise = runner.finally(() => {
      if (flushPromiseRef.current === wrappedPromise) {
        flushPromiseRef.current = null;
      }
      setIsSyncFlushing(false);
      const hadPending = pendingFlushRequestedRef.current;
      pendingFlushRequestedRef.current = false;
      if (
        (shouldChainNextFlush || (hadPending && flushSucceeded)) &&
        flushChainDepthRef.current < 1 &&
        syncQueueRef.current.length > 0 &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        flushChainDepthRef.current += 1;
        void flushSyncQueue();
      } else {
        flushChainDepthRef.current = 0;
      }
    });
    flushPromiseRef.current = wrappedPromise;
    await wrappedPromise;
    return flushSucceeded;
  };

  const runOrderedReconnectSync = useCallback(async () => {
    lastVisibilitySyncAtRef.current = Date.now();
    const res = await runOrderedOutboxFlush([
      { name: 'telemetry', run: () => flushTelemetryQueue() },
      { name: 'realtimeSync', run: () => flushSyncQueue() },
      {
        name: 'workspaceSnapshot',
        run: async () => {
          if (
            reportsRef.current.length > 0 ||
            customColumnsRef.current.length > 0 ||
            appliedTemplateTabsRef.current.length > 0 ||
            hasDirtyWorkspaceSnapshot()
          ) {
            const ok = await syncUserWorkspaceSnapshot({
              operatorName: operatorProfileRef.current.name,
              operatorPhone: operatorProfileRef.current.phone,
              programName: programNameRef.current,
              columnTitles: columnTitlesRef.current,
              reports: reportsRef.current,
              customColumns: customColumnsRef.current,
              activityLogs: activityLogsRef.current,
              customTemplates: appliedTemplateTabsRef.current,
              templateSchemas: templateSchemasMapRef.current,
              templateReports: collectTemplateReportsMap(),
              notes: loadLocalNotes(),
              onPendingDualDeleteIds: handlePendingDualDeletes,
              // Manual «Sync now» / reconnect action: allowed to break the
              // post-403 session cooldown and re-prove the session.
              bypassSessionCooldown: true,
            });
            if (!ok) {
              const diag = formatSyncDiagnosticSummary(getLastSyncDiagnostic());
              if (diag) setLastSyncError(diag);
            }
            return ok;
          }
          return true;
        },
      },
      { name: 'posts', run: () => flushPostsOfflineOutbox() },
      { name: 'chat', run: () => flushChatOfflineOutbox() },
      { name: 'comments', run: () => flushCommentsOfflineOutbox() },
      { name: 'notes', run: () => flushCloudNotesSync() },
    ]);
    if (!res.skippedOffline && res.failedSteps.length === 0 && res.finalStatus === 'synced') {
      setSyncIssueMessage(null);
    } else if (!res.skippedOffline && res.failedSteps.length > 0) {
      const diag = formatSyncDiagnosticSummary(getLastSyncDiagnostic());
      if (diag) {
        setSyncIssueMessage(diag);
      }
    }
    return res;
  }, [collectTemplateReportsMap, handlePendingDualDeletes]);

  const runOrderedReconnectSyncRef = useRef(runOrderedReconnectSync);
  runOrderedReconnectSyncRef.current = runOrderedReconnectSync;

  const enqueueAndSyncAction = (params: {
    actionType: RealtimeSyncActionType;
    summary: string;
    description?: string;
    reportId?: string;
    workOrder?: string;
    report?: ReportRecord;
    changes?: FieldChange[];
    activityLog?: ActivityLogEntry;
    metadata?: Record<string, unknown>;
    overrideUsername?: string;
    overridePhone?: string;
  }) => {
    const storedProfile = loadOperatorProfile();
    const opName = (
      params.overrideUsername ||
      storedProfile.name ||
      operatorProfileRef.current.name ||
      'مستخدم_عام'
    ).trim();
    const opPhone = (
      params.overridePhone ||
      storedProfile.phone ||
      operatorProfileRef.current.phone ||
      ''
    ).trim();

    const event = createRealtimeSyncEvent({
      actionType: params.actionType,
      username: opName,
      userPhone: opPhone || undefined,
      summary: params.summary,
      description: params.description || params.summary,
      reportId: params.reportId,
      workOrder: params.workOrder,
      report: params.report,
      changes: params.changes,
      activityLog: params.activityLog,
      metadata: params.metadata,
    });

    const nextQueue = enqueueSyncEvent(syncQueueRef.current, event);
    syncQueueRef.current = nextQueue;
    setSyncQueue(nextQueue);
    saveSyncQueue(nextQueue);
    void flushSyncQueue(nextQueue);
  };

  // Google Drive Apps Script backup pruned: stored webhook URL is preserved
  // in settings but never sent; backups stay local/dashboard.
  const triggerLoginBackup = async (username: string, userPhone?: string) => {
    void username;
    void userPhone;
  };

  useEffect(() => {
    if (!driveBackupToast) return;
    const timer = window.setTimeout(() => {
      setDriveBackupToast(null);
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [driveBackupToast]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const triggerAndroidAwareResumeSync = async (
      reason: AndroidResumeTriggerReason,
      force = false
    ) => {
      const storedOp = loadOperatorProfile();
      const opName = (storedOp.name || operatorProfileRef.current.name || '').trim();
      const opPhone = (storedOp.phone || operatorProfileRef.current.phone || '').trim();
      const onlineNow =
        typeof navigator === 'undefined' ? true : navigator.onLine !== false;
      const pendingCount = computeOutboxCounts().totalPending + syncQueueRef.current.length;

      const outcome = await executeAndroidResumeSyncCycle({
        reason,
        isOnline: onlineNow,
        hasPendingOutbox: pendingCount > 0,
        settings: {
          ...androidBgSettingsRef.current,
          lowSpecMode: Boolean(appearance.lowSpecMode),
        },
        state: androidBgRuntimeRef.current,
        operatorName: opName,
        operatorPhone: opPhone,
        force,
        flushOutbox: async () => {
          lastVisibilitySyncAtRef.current = Date.now();
          const flushRes = await runOrderedReconnectSyncRef.current();
          return !flushRes.skippedOffline && flushRes.failedSteps.length === 0;
        },
        pullAccountDelta: async ({ operatorName: aName, operatorPhone: aPhone }) => {
          await runBackgroundAccountDeltaSyncRef.current(aName, aPhone);
          return { ok: true, addedCount: 0, updatedCount: 0 };
        },
        onGuaranteeUiReset: () => {
          setIsSyncFlushing(false);
          releaseSyncingIndicatorSafe();
        },
      });
      androidBgRuntimeRef.current = outcome.nextState;
    };

    const unsubscribeLifecycle = subscribeAndroidLifecycleAndNetworkEvents({
      onOnline: () => {
        setIsOnline(true);
        setSyncIssueMessage(null);
        androidBgRuntimeRef.current = {
          ...androidBgRuntimeRef.current,
          isOnline: true,
          consecutiveFailures: 0,
          nextAllowedSyncAt: 0,
        };
        void triggerAndroidAwareResumeSync('network_restored', true);
      },
      onOffline: () => {
        setIsOnline(false);
        setIsSyncFlushing(false);
        releaseSyncingIndicatorSafe();
        androidBgRuntimeRef.current = {
          ...androidBgRuntimeRef.current,
          isOnline: false,
          isRunning: false,
          status: 'paused_offline',
        };
        setSyncIssueMessage(
          'لا يوجد اتصال بالإنترنت · يتم حفظ التعديلات محلياً وسيتم إرسالها فور عودة الاتصال'
        );
      },
      onPause: () => {
        const pendingCount = computeOutboxCounts().totalPending + syncQueueRef.current.length;
        const onlineNow =
          typeof navigator === 'undefined' ? true : navigator.onLine !== false;
        void executeAndroidBoundedPauseFlush({
          settings: {
            ...androidBgSettingsRef.current,
            lowSpecMode: Boolean(appearance.lowSpecMode),
          },
          isOnline: onlineNow,
          pendingCount,
          persistLocalSnapshot: () => {
            saveReports(reportsRef.current);
            saveSyncQueue(syncQueueRef.current);
          },
          flushOutbox: async () => {
            const flushRes = await runOrderedReconnectSyncRef.current();
            return !flushRes.skippedOffline && flushRes.failedSteps.length === 0;
          },
          onGuaranteeUiReset: () => {
            setIsSyncFlushing(false);
            releaseSyncingIndicatorSafe();
          },
        }).then((pauseOutcome) => {
          androidBgRuntimeRef.current = {
            ...androidBgRuntimeRef.current,
            isActive: false,
            isRunning: false,
            lastPausedAt: pauseOutcome.pausedAt,
            status: pauseOutcome.flushed ? 'flushed_on_pause' : androidBgRuntimeRef.current.status,
          };
        });
      },
      onResume: (source) => {
        if (
          source === 'visibility_visible' &&
          typeof document !== 'undefined' &&
          document.visibilityState !== 'visible'
        ) {
          return;
        }
        const reason: AndroidResumeTriggerReason =
          source === 'capacitor_resume' || source === 'capacitor_appStateChange'
            ? 'app_resumed'
            : 'visibility_visible';
        void triggerAndroidAwareResumeSync(reason, false);
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void checkDashboardServerSession({ timeoutMs: 8_000, emitOnVerify: true }).then((res) => {
            if (res.authenticated && res.isOwner === true) {
              setIsDashboardOwnerVerified(true);
              setDashboardSessionMeta({
                email: res.email || null,
                expiresAt: res.expiresAt || null,
              });
            } else if (!res.offlineOrUnreachable) {
              setIsDashboardOwnerVerified(false);
              setDashboardSessionMeta({ email: null, expiresAt: null });
            }
          });
        }
      },
    });

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      void runOrderedReconnectSyncRef.current();
    }

    const storedOp = loadOperatorProfile();
    const existingName = storedOp.name.trim();
    if (!initialLoginSyncedRef.current && existingName) {
      initialLoginSyncedRef.current = true;
      enqueueAndSyncAction({
        actionType: 'LOGIN',
        summary: `تسجيل دخول المستخدم (${existingName}) وبدء جلسة العمل`,
        description: `فتح المستخدم (${existingName}) التطبيق وبدأ جلسة عمل جديدة`,
        overrideUsername: existingName,
        overridePhone: storedOp.phone.trim() || undefined,
      });
    }

    return () => {
      unsubscribeLifecycle();
    };
  }, [appearance.lowSpecMode]);

  useEffect(() => {
    if (!storageHydrated || initialLoginBackupSentRef.current) return;
    const storedOp = loadOperatorProfile();
    const existingName = storedOp.name.trim();
    if (existingName && storedOp.hasCompletedOnboarding) {
      initialLoginBackupSentRef.current = true;
      void triggerLoginBackup(existingName, storedOp.phone.trim());
    }
  }, [storageHydrated]);

  useEffect(() => {
    if (syncQueue.length === 0) return;
    // Quiet exponential retry (10s → 20s → 40s … capped 2min) instead of a
    // fixed 10s hammer on weak networks. Queued actions are never dropped;
    // they flush on reconnect/'online' or the next backoff tick.
    let attempts = 0;
    let timer = 0;
    let cancelled = false;
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (
          (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          areAllBackendEndpointsCoolingDown()
        ) {
          schedule();
          return;
        }
        attempts += 1;
        void flushSyncQueue();
        schedule();
      }, backoffDelayMs(attempts, 10_000));
    };
    schedule();
    const onOnline = () => {
      attempts = 0;
      window.clearTimeout(timer);
      void flushSyncQueue();
      schedule();
    };
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [syncQueue.length]);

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

  const commitReportSubmission = (resolvedDraft: ReportDraft) => {
    const delayMins =
      calculateAssignmentMinutes(
        resolvedDraft.operationDate,
        resolvedDraft.operationStartTime,
        resolvedDraft.assignmentDate,
        resolvedDraft.assignmentTime
      ) ?? 0;
    const monthYear = extractMonthYear(resolvedDraft.operationDate);
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();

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
        } as ReportRecord,
        { operatorName: opName, operatorPhone: opPhone },
        { isUpdate: true }
      );
      if (oldRec) {
        const changes = compareReportChanges(oldRec, updatedRec, customColumns);
        if (changes.length > 0) {
          const entry = createActivityEntry({
            action: 'update',
            reportId: editingId,
            workOrder: updatedRec.workOrder || oldRec.workOrder,
            contractor: updatedRec.contractor,
            location: updatedRec.location,
            reportType: updatedRec.reportType,
            monthYear,
            changes,
            operatorName: opName || undefined,
            operatorPhone: opPhone || undefined,
            summary: `تعديل البلاغ أمر عمل (${updatedRec.workOrder || oldRec.workOrder}) - تعديل ${changes.length} حقل`,
          });
          logActivity(entry, { skipRemoteTelemetry: true });
          const changedLabels = changes.map((c) => c.label).slice(0, 4).join('، ');
          enqueueAndSyncAction({
            actionType: 'UPDATE_REPORT',
            summary: entry.summary,
            description: `قام المستخدم (${opName || 'مستخدم_عام'}) بتعديل البلاغ رقم (${updatedRec.workOrder || oldRec.workOrder}) في موقع (${updatedRec.location}) — الحقول المعدلة: ${changedLabels}${changes.length > 4 ? '، ...' : ''}`,
            reportId: updatedRec.id,
            workOrder: updatedRec.workOrder,
            report: updatedRec,
            changes,
            activityLog: entry,
          });
        }
      }
      setReports((prev) =>
        prev.map((rec) => (rec.id === editingId ? updatedRec : rec))
      );
      setNewlyAddedReportIds([updatedRec.id]);
      setDismissedAlertIds([]);
      void triggerOsPushForReports([updatedRec]);
    } else {
      const nowIso = getDashboardClockNow().toISOString();
      const newRecord = bindRecordToAccount(
        {
          id: `rep-${Date.now()}`,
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
        } as ReportRecord,
        { operatorName: opName, operatorPhone: opPhone }
      );
      const dedupeCheck = classifyIncomingReport(reports, newRecord);
      if (dedupeCheck.action === 'skip_exact_duplicate') {
        setValidationErrors([
          'هذا البلاغ مسجل ومطابق تماماً في المحتوى والتاريخ بالفعل (تم منع التكرار تلقائياً).',
        ]);
        return;
      }
      setReports((prev) => [...prev, newRecord]);
      setNewlyAddedReportIds([newRecord.id]);
      setDismissedAlertIds([]);
      void triggerOsPushForReports([newRecord]);
      const entry = createActivityEntry({
        action: 'create',
        reportId: newRecord.id,
        workOrder: newRecord.workOrder,
        contractor: newRecord.contractor,
        location: newRecord.location,
        reportType: newRecord.reportType,
        monthYear,
        operatorName: opName || undefined,
        operatorPhone: opPhone || undefined,
        summary: `إضافة بلاغ جديد أمر عمل (${newRecord.workOrder}) بالموقع (${newRecord.location}) للمقاول (${newRecord.contractor})`,
      });
      logActivity(entry, { skipRemoteTelemetry: true });
      enqueueAndSyncAction({
        actionType: 'CREATE_REPORT',
        summary: entry.summary,
        description: `قام المستخدم (${opName || 'مستخدم_عام'}) بإضافة بلاغ جديد رقم (${newRecord.workOrder}) من نوع (${newRecord.reportType}) في موقع (${newRecord.location}) للمقاول (${newRecord.contractor})`,
        reportId: newRecord.id,
        workOrder: newRecord.workOrder,
        report: newRecord,
        activityLog: entry,
      });
    }

    setSelectedMonth(monthYear);
    handleReset();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isDynamic = mainFormModel.mode !== 'complaints';
    const preparedDraft = isDynamic
      ? prepareDraftForDynamicSubmit(draft, mainFormModel)
      : draft;
    const errs = isDynamic
      ? validateDynamicTemplateDraft(preparedDraft, mainFormModel, { columnTitles })
      : validateReportDraft(preparedDraft);
    const shouldCheckDuplicateWo =
      !isMainFlowmeterMode && mainFormModel.isCoreVisible('أمر العمل \\ العملية');
    const duplicateRec = shouldCheckDuplicateWo
      ? findDuplicateWorkOrder(preparedDraft.workOrder, reports, editingId)
      : undefined;
    if (duplicateRec) {
      errs.push(
        `رقم CCB / أمر العمل (${preparedDraft.workOrder.trim()}) مسجل مسبقاً في بلاغ آخر (${duplicateRec.location} · ${duplicateRec.operationDate}) ولا يمكن إضافته أكثر من مرة.`
      );
    }
    if (!editingId && !duplicateRec && errs.length === 0) {
      const probeCandidate = {
        ...preparedDraft,
        monthYear: extractMonthYear(preparedDraft.operationDate),
        assignmentDelayMinutes:
          calculateAssignmentMinutes(
            preparedDraft.operationDate,
            preparedDraft.operationStartTime,
            preparedDraft.assignmentDate,
            preparedDraft.assignmentTime
          ) ?? 0,
      };
      const cls = classifyIncomingReport(reports, probeCandidate as unknown as Record<string, unknown>);
      if (cls.action === 'skip_exact_duplicate') {
        errs.push('تم رصد سجل مطابق تماماً في البيانات والتاريخ — تم منعه لحفظ التطابق ومنع التكرار.');
      }
    }
    if (errs.length > 0) {
      setValidationErrors(errs);
      return;
    }

    // NOTE: 'التسجيل&للاسناد' is a computed column and is never part of
    // visibleCoreKeys, so it must not gate the delay-reason prompt.
    const requiresDelayPrompt =
      !isMainFlowmeterMode &&
      mainFormModel.isCoreVisible('مشكلة الإسناد') &&
      mainFormModel.isCoreVisible('وقت إسناد العملية');
    if (requiresDelayPrompt) {
      const delayLimit = Math.min(
        15,
        settings.maxDelayMinutesThreshold > 0
          ? settings.maxDelayMinutesThreshold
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

  const liveDuplicateWorkOrder = useMemo(
    () => findDuplicateWorkOrder(draft.workOrder, reports, editingId) || null,
    [draft.workOrder, reports, editingId]
  );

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
    setActiveTab('workspace');
    setShowAllMonths(false);
    setSelectedMonth(rec.monthYear);
    setQuickFilterMode('all');
    setSearchQuery('');
    setHighlightedReportId(rec.id);
    setOpenedReportNotice({
      reportId: rec.id,
      workOrder: rec.workOrder,
      location: rec.location,
      delayMinutes: rec.assignmentDelayMinutes,
      threshold: settings.maxDelayMinutesThreshold || 15,
    });
    handleReset();
    window.setTimeout(() => {
      document
        .getElementById(`report-row-${rec.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  };

  const handleEditDuplicateRecord = (rec: ReportRecord) => {
    setActiveTab('workspace');
    setShowAllMonths(false);
    setSelectedMonth(rec.monthYear);
    setQuickFilterMode('all');
    setHighlightedReportId(rec.id);
    handleEditRecord(rec);
  };

  const handleDeleteRecord = (rec: ReportRecord) => {
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();

    recordLocalDeletedReportIds([rec.id]);
    setReports((prev) => prev.filter((item) => item.id !== rec.id));
    setNewlyAddedReportIds((prev) => prev.filter((id) => id !== rec.id));
    if (editingId === rec.id) {
      handleReset();
    }
    const deleteEntry = createActivityEntry({
      action: 'delete',
      reportId: rec.id,
      workOrder: rec.workOrder,
      contractor: rec.contractor,
      location: rec.location,
      reportType: rec.reportType,
      monthYear: rec.monthYear,
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: `حذف البلاغ أمر عمل (${rec.workOrder}) بالموقع (${rec.location})`,
    });
    logActivity(deleteEntry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'DELETE_REPORT',
      summary: deleteEntry.summary,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) بحذف البلاغ رقم (${rec.workOrder}) من موقع (${rec.location}) للمقاول (${rec.contractor})`,
      reportId: rec.id,
      workOrder: rec.workOrder,
      report: rec,
      activityLog: deleteEntry,
    });
    setDriveBackupToast({
      type: 'success',
      message: `تم حذف البلاغ (${rec.workOrder || rec.id}) بنجاح.`,
    });
  };

  const handleDeleteActivityLogs = (ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);
    setActivityLogs((prev) => prev.filter((item) => !idSet.has(item.id)));
    setDriveBackupToast({
      type: 'success',
      message: `تم حذف ${ids.length} سجل من سجل النشاطات بنجاح.`,
    });
  };

  const handleBulkDeleteReports = (targetRecords: ReportRecord[]) => {
    if (!targetRecords || targetRecords.length === 0) return;
    const idSet = new Set(targetRecords.map((r) => r.id));
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();

    recordLocalDeletedReportIds(targetRecords.map((r) => r.id));
    setReports((prev) => prev.filter((item) => !idSet.has(item.id)));
    setNewlyAddedReportIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (editingId && idSet.has(editingId)) {
      handleReset();
    }

    const sampleOrders = targetRecords
      .map((r) => r.workOrder)
      .filter(Boolean)
      .slice(0, 4)
      .join('، ');
    const deleteEntry = createActivityEntry({
      action: 'delete',
      workOrder: targetRecords[0]?.workOrder || '—',
      contractor: targetRecords[0]?.contractor,
      location: targetRecords[0]?.location,
      monthYear: targetRecords[0]?.monthYear,
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: `حذف جماعي لعدد (${targetRecords.length}) بلاغ${sampleOrders ? ` (${sampleOrders}${targetRecords.length > 4 ? '، ...' : ''})` : ''}`,
    });
    logActivity(deleteEntry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'DELETE_REPORT',
      summary: deleteEntry.summary,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) بحذف ${targetRecords.length} بلاغاً دفعة واحدة.`,
      activityLog: deleteEntry,
      overrideUsername: opName || undefined,
      overridePhone: opPhone || undefined,
      metadata: {
        bulkDeletedCount: targetRecords.length,
        workOrders: targetRecords.map((r) => r.workOrder).slice(0, 20).join('، '),
      },
    });
    setDriveBackupToast({
      type: 'success',
      message: `تم حذف ${targetRecords.length} بلاغ محدّد بنجاح.`,
    });
  };

  const handleBulkUpdateReports = (
    updatedRecords: ReportRecord[],
    snapshot: BulkEditSnapshot
  ) => {
    if (!updatedRecords || updatedRecords.length === 0) return;
    const updatedMap = new Map(updatedRecords.map((r) => [r.id, r]));
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfile.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();

    setReports((prev) =>
      prev.map((rec) => {
        const replacement = updatedMap.get(rec.id);
        return replacement
          ? bindRecordToAccount(
              replacement,
              { operatorName: opName || undefined, operatorPhone: opPhone || undefined },
              { isUpdate: true }
            )
          : rec;
      })
    );
    setLastBulkEditSnapshot(snapshot);

    const sampleOrders = updatedRecords
      .map((r) => r.workOrder)
      .filter(Boolean)
      .slice(0, 4)
      .join('، ');
    const editEntry = createActivityEntry({
      action: 'update',
      workOrder: updatedRecords[0]?.workOrder || '—',
      contractor: updatedRecords[0]?.contractor,
      location: updatedRecords[0]?.location,
      monthYear: updatedRecords[0]?.monthYear,
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: `تعديل جماعي لحقل "${snapshot.columnLabel}" لعدد (${snapshot.affectedCount}) صف إلى "${snapshot.newValue || 'فارغ'}"${
        sampleOrders ? ` (${sampleOrders}${updatedRecords.length > 4 ? '، ...' : ''})` : ''
      }`,
    });
    logActivity(editEntry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'UPDATE_REPORT',
      summary: editEntry.summary,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) بتعديل جماعي لحقل "${snapshot.columnLabel}" لعدد ${snapshot.affectedCount} صفاً.`,
      activityLog: editEntry,
      overrideUsername: opName || undefined,
      overridePhone: opPhone || undefined,
      metadata: {
        bulkEditedCount: snapshot.affectedCount,
        columnKey: snapshot.columnKey,
        columnLabel: snapshot.columnLabel,
        newValue: snapshot.newValue,
      },
    });
    setDriveBackupToast({
      type: 'success',
      message: `تم تعديل "${snapshot.columnLabel}" لعدد ${snapshot.affectedCount} صف بنجاح (يمكنك التراجع بنقرة واحدة).`,
    });
  };

  const handleUndoBulkEdit = () => {
    if (!lastBulkEditSnapshot) return;
    const { nextReports, restoredCount } = undoBulkEditSnapshot(
      reportsRef.current,
      lastBulkEditSnapshot
    );
    if (restoredCount > 0) {
      setReports(nextReports);
      const storedProfile = loadOperatorProfile();
      const opName = (storedProfile.name || operatorProfile.name || '').trim();
      const opPhone = (storedProfile.phone || operatorProfile.phone || '').trim();
      const undoEntry = createActivityEntry({
        action: 'update',
        operatorName: opName || undefined,
        operatorPhone: opPhone || undefined,
        summary: `تراجع عن التعديل الجماعي لحقل "${lastBulkEditSnapshot.columnLabel}" واستعادة ${restoredCount} صف`,
      });
      logActivity(undoEntry, { skipRemoteTelemetry: true });
      enqueueAndSyncAction({
        actionType: 'UPDATE_REPORT',
        summary: undoEntry.summary,
        description: `قام المستخدم (${opName || 'مستخدم_عام'}) بالتراجع عن آخر تعديل جماعي واستعادة ${restoredCount} صف.`,
        activityLog: undoEntry,
        overrideUsername: opName || undefined,
        overridePhone: opPhone || undefined,
      });
      setDriveBackupToast({
        type: 'info',
        message: `تم التراجع عن التعديل الجماعي واستعادة ${restoredCount} صف كما كان.`,
      });
    }
    setLastBulkEditSnapshot(null);
  };

  const trackExportActivity = (params: {
    format: 'excel' | 'pdf';
    filename: string;
    details: string;
    recordsCount: number;
  }) => {
    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfileRef.current.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfileRef.current.phone || '').trim();
    const exportEntry = createActivityEntry({
      action: 'update',
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: params.details,
    });
    logActivity(exportEntry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'EXPORT_DATA',
      summary: params.details,
      description: `قام المستخدم (${opName || 'مستخدم_عام'}) ${params.details}`,
      activityLog: exportEntry,
      overrideUsername: opName || undefined,
      overridePhone: opPhone || undefined,
      metadata: {
        format: params.format,
        filename: params.filename,
        recordsCount: params.recordsCount,
      },
    });
  };

  const handleExportExcel = async (filters?: ReportExcelFilters) => {
    const exportRecords = filters ? filterReportsForExcel(reports, filters) : reports;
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
    const defaultFilename =
      exportMode === 'selected_month'
        ? `${baseName}_${suffix}${filters ? '_مصفّى' : ''}.xlsx`
        : historicalReportFilename(exportRecords);

    setPendingSaveFileRequest({
      title: filters
        ? language === 'en' ? 'Save filtered reports export (.xlsx)' : 'حفظ ملف تصدير البلاغات المصفّى (.xlsx)'
        : language === 'en' ? 'Save reports export (.xlsx)' : 'حفظ ملف تصدير البلاغات (.xlsx)',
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
          activeAccentColor: appearance.accentColor,
          language,
          programName,
          maxDelayThreshold: settings.maxDelayMinutesThreshold || 15,
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = finalFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        trackExportActivity({
          format: 'excel',
          filename: finalFilename,
          details: `بتصدير ملف إكسيل للبلاغات (${finalFilename}) - إجمالي السجلات: ${exportRecords.length}`,
          recordsCount: exportRecords.length,
        });
      },
    });
  };

  const handleExportSummaryMonth = async () => {
    const baseName = (settings.excelFilename || 'متابعة البلاغات.xlsx').replace(
      /\.xlsx$/i,
      ''
    );
    const defaultFilename = `متابعة البلاغات اليومية - شهر ${selectedMonth}.xlsx`;

    setPendingSaveFileRequest({
      title: language === 'en' ? 'Save summary report (.xlsx)' : 'حفظ ملف التقرير المختصر (.xlsx)',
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
          activeAccentColor: appearance.accentColor,
          language,
          programName,
          maxDelayThreshold: settings.maxDelayMinutesThreshold || 15,
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = finalFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        trackExportActivity({
          format: 'excel',
          filename: finalFilename,
          details: `بتصدير التقرير المختصر لشهر ${selectedMonth} (${finalFilename})`,
          recordsCount: selectedMonthReports.length,
        });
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
        activeAccentColor: appearance.accentColor,
        language,
        programName,
        maxDelayThreshold: settings.maxDelayMinutesThreshold || 15,
      });
      const safeWorkOrder = (rec.workOrder || rec.id || 'report').replace(/[^\w\u0600-\u06FF-]/g, '_');
      const finalFilename = `بلاغ_${safeWorkOrder}.xlsx`;
      triggerBlobDownload(blob, finalFilename);
      setImportFeedback({
        type: 'success',
        message: language === 'en'
          ? `Report (${rec.workOrder}) was exported to Excel (${finalFilename}).`
          : `تم تصدير البلاغ (${rec.workOrder}) إلى ملف Excel (${finalFilename}) بنجاح.`,
      });
      trackExportActivity({
        format: 'excel',
        filename: finalFilename,
        details: `بتصدير البلاغ الفردي رقم (${rec.workOrder}) إلى ملف إكسيل (${finalFilename})`,
        recordsCount: 1,
      });
    } catch {
      setImportFeedback({
        type: 'error',
        message: language === 'en'
          ? `Could not export report (${rec.workOrder}) to Excel.`
          : `تعذر تصدير البلاغ (${rec.workOrder}) إلى ملف Excel.`,
      });
    }
  };

  const handleBulkExportReportsExcel = async (targetRecords: ReportRecord[]) => {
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
        activeAccentColor: appearance.accentColor,
        language,
        programName,
        maxDelayThreshold: settings.maxDelayMinutesThreshold || 15,
      });
      const stamp = new Date().toISOString().slice(0, 10);
      const filename = `بلاغات_محددة_${targetRecords.length}_${stamp}.xlsx`;
      triggerDownloadFromBlob(blob, filename);
      trackExportActivity({
        format: 'excel',
        filename,
        details: `بتصدير (${targetRecords.length}) بلاغ محدد إلى ملف إكسيل (${filename})`,
        recordsCount: targetRecords.length,
      });
      setDriveBackupToast({
        type: 'success',
        message: language === 'en'
          ? `Exported ${targetRecords.length} selected report(s) to Excel.`
          : `تم تصدير ${targetRecords.length} بلاغ محدد إلى ملف Excel بنجاح.`,
      });
    } catch {
      setDriveBackupToast({
        type: 'error',
        message: language === 'en'
          ? 'Could not export the selected reports to Excel.'
          : 'تعذر تصدير البلاغات المحددة إلى ملف Excel.',
      });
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
      activeAccentColor: appearance.accentColor,
      language,
      programName,
      maxDelayThreshold: settings.maxDelayMinutesThreshold || 15,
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

  const openShareModal = (
    intent: 'whatsapp' | 'excel_share',
    notice: string | null = null
  ) => {
    const targetFilename = buildMonthExcelFilename(
      settings.excelFilename,
      shareExportFormat === 'summary'
        ? `${selectedMonth}_مختصر_9_اعمدة`
        : selectedMonth
    );
    const defaultSummary = buildWhatsAppSummaryMessage({
      selectedMonth,
      monthReports: selectedMonthReports,
      alertSettings: settings,
      excelFilename: targetFilename,
    });
    setShareModalIntent(intent);
    setWhatsAppMessage(defaultSummary);
    setWhatsAppNotice(notice);
    setPreparedMonthBlobState(null);
    setWhatsAppModalOpen(true);
    void buildSelectedMonthExcelBlob(shareExportFormat);
  };

  const handleShareExportFormatChange = (nextFormat: 'detailed' | 'summary') => {
    setShareExportFormat(nextFormat);
    const nextFilename = buildMonthExcelFilename(
      settings.excelFilename,
      nextFormat === 'summary'
        ? `${selectedMonth}_مختصر_9_اعمدة`
        : selectedMonth
    );
    setWhatsAppMessage(
      buildWhatsAppSummaryMessage({
        selectedMonth,
        monthReports: selectedMonthReports,
        alertSettings: settings,
        excelFilename: nextFilename,
      })
    );
    setPreparedMonthBlobState(null);
    void buildSelectedMonthExcelBlob(nextFormat);
  };

  const handleDownloadSelectedMonthExcelOnly = async () => {
    setPendingSaveFileRequest({
      title: 'حفظ ملف الشهر (.xlsx)',
      defaultFilename: shareExcelFilename,
      extension: 'xlsx',
      onConfirm: async (finalFilename) => {
        const blob = await getActiveShareBlob();
        triggerBlobDownload(blob, finalFilename);
        trackExportActivity({
          format: 'excel',
          filename: finalFilename,
          details: `بتنزيل ملف إكسيل شهر ${selectedMonth} (${finalFilename})`,
          recordsCount: selectedMonthReports.length,
        });
      },
    });
  };

  const handleElectronExportAndOpenWhatsApp = async () => {
    const blob = await getActiveShareBlob();
    const protocolUrl = buildWhatsAppProtocolUrl(whatsAppPhone, whatsAppMessage);
    const res = await exportExcelForElectronWhatsApp({
      blob,
      filename: shareExcelFilename,
      whatsappUrl: protocolUrl,
    });
    if (!res.shared) {
      triggerBlobDownload(blob, shareExcelFilename);
    }
    trackExportActivity({
      format: 'excel',
      filename: shareExcelFilename,
      details: `بتصدير ومشاركة ملف إكسيل شهر ${selectedMonth} عبر واتساب (${shareExcelFilename})`,
      recordsCount: selectedMonthReports.length,
    });
    return {
      savedPath: res.method === 'electron_whatsapp' ? res.savedPath : undefined,
    };
  };

  const handleShareSelectedMonthExcel = async () => {
    const blob = await getActiveShareBlob();
    const summaryText =
      whatsAppMessage.trim() ||
      buildWhatsAppSummaryMessage({
        selectedMonth,
        monthReports: selectedMonthReports,
        alertSettings: settings,
        excelFilename: shareExcelFilename,
      });

    const outcome = await shareExcelBlobNatively({
      blob,
      filename: shareExcelFilename,
      title: `تقرير متابعة البلاغات — ${selectedMonth}`,
      text: summaryText,
    });

    if (outcome.shared) {
      setWhatsAppModalOpen(false);
      setImportFeedback({
        type: 'success',
        message: `تمت مشاركة ملف إكسيل شهر ${selectedMonth} (${shareExcelFilename}) بنجاح.`,
      });
      trackExportActivity({
        format: 'excel',
        filename: shareExcelFilename,
        details: `بمشاركة ملف إكسيل شهر ${selectedMonth} (${shareExcelFilename})`,
        recordsCount: selectedMonthReports.length,
      });
      return;
    }

    if (outcome.method === 'cancelled') {
      return;
    }

    triggerBlobDownload(blob, shareExcelFilename);
    trackExportActivity({
      format: 'excel',
      filename: shareExcelFilename,
      details: `بتصدير وتنزيل ملف إكسيل شهر ${selectedMonth} (${shareExcelFilename})`,
      recordsCount: selectedMonthReports.length,
    });
    setWhatsAppNotice(
      `تم تنزيل ملف "${shareExcelFilename}" إلى جهازك. المتصفح الحالي لا يدعم مشاركة الملفات مباشرة؛ يمكنك فتح الواتساب أدناه وإرفاق الملف.`
    );
  };

  const mergeImportedMainCustomColumns = (incomingCols: CustomColumn[]) => {
    if (!incomingCols || incomingCols.length === 0) return;
    const allowedCols = filterTombstoned(incomingCols, DELETED_CUSTOM_COLUMNS_KEY).filter(
      (c) => !isAssignmentIssueAlias(c.name)
    );
    if (allowedCols.length === 0) return;
    setCustomColumns((prev) =>
      filterTombstoned(
        mergePreservedCustomColumns(prev, allowedCols),
        DELETED_CUSTOM_COLUMNS_KEY
      )
    );
    setColumnOrder((prev) => {
      const existingSet = new Set(prev);
      const toAdd = allowedCols.map((c) => c.id).filter((id) => !existingSet.has(id));
      return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
    });
  };

  const handleImportExcel = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const maxDelayThreshold = Math.min(
        15,
        settings.maxDelayMinutesThreshold > 0
          ? settings.maxDelayMinutesThreshold
          : 15
      );
      const deletedColumnNames = loadTombstones(DELETED_CUSTOM_COLUMNS_KEY)
        .map((t) => t.name || '')
        .filter(Boolean);
      const result = await parseExcelWorkbookBuffer(buffer, customColumns, reports, {
        requireDelayReason: !isMainFlowmeterMode,
        maxDelayThreshold,
        templateMode: isMainFlowmeterMode
          ? 'flowmeter'
          : customColumns.some((c) => !isAssignmentIssueAlias(c.name)) ||
            hiddenColumns.length > 0
          ? 'flexible'
          : undefined,
        programNameHint: programName,
        columnTitles,
        deletedColumnNames,
      });

      if (result.reviewRows.length === 0) {
        setImportFeedback({
          type: 'error',
          message: `لم يتم العثور على صفوف بيانات داخل الملف "${file.name}". تأكد من وجود أعمدة مثل (أمر العمل / الموقع / نوع البلاغ).`,
        });
        return;
      }

      if (result.hasIssues) {
        // Ask the user interactively how to handle every issue/duplicate/delay > 15m
        setPendingImportReview({
          fileName: file.name,
          reviewRows: result.reviewRows,
          newCustomColumns: result.newCustomColumns,
          skippedBlankRows: result.skippedRows,
          imageSyncWarnings: result.imageSyncWarnings,
        });
        return;
      }

      if (result.newCustomColumns.length > 0) {
        mergeImportedMainCustomColumns(result.newCustomColumns);
      }

      const storedProfile = loadOperatorProfile();
      const opName = (storedProfile.name || operatorProfileRef.current.name || '').trim();
      const opPhone = (storedProfile.phone || operatorProfileRef.current.phone || '').trim();
      const stampedRecords = normalizeReportRecords(
        result.records.map((rec) =>
          bindRecordToAccount(
            {
              ...rec,
              updatedAt: rec.updatedAt || rec.createdAt || getDashboardClockNow().toISOString(),
            },
            { operatorName: opName, operatorPhone: opPhone }
          )
        )
      );

      const mergedImport = mergeRestoredReportsSafely(
        reports,
        stampedRecords,
        loadLocalDeletedReportIds(),
        { operatorName: opName, operatorPhone: opPhone }
      );
      setReports(mergedImport.merged);
      if (stampedRecords.length > 0) {
        void triggerOsPushForReports(stampedRecords);
      }
      const nextMonth = stampedRecords.some((r) => recordMonthKey(r) === normalizeMonthKey(selectedMonth))
        ? selectedMonth
        : stampedRecords[0]?.monthYear || selectedMonth;
      setSelectedMonth(nextMonth);
      const importedMonthSet = new Set(
        stampedRecords.map((r) => r.monthYear).filter(Boolean)
      );
      if (importedMonthSet.size > 1) {
        setShowAllMonths(true);
      }

      setSearchQuery('');

      const monthNamesSummary = result.sheetSummaries
        .map((s) =>
          s.monthYear
            ? `${formatArabicMonthLabel(s.monthYear)} (${s.rowCount})`
            : `${s.sheetName} (${s.rowCount})`
        )
        .join(' · ');

      const parts = [
        `تم استيراد ${mergedImport.addedCount} سجل جديد من "${file.name}" عبر ${
          result.sheetSummaries.length || 1
        } صفحة وحفظ جدول الإكسيل داخل البرنامج`,
      ];
      if (mergedImport.skippedDuplicatesCount > 0) {
        parts.push(`(تم منع تكرار ${mergedImport.skippedDuplicatesCount} سجل متطابق تماماً)`);
      }
      if (result.embeddedImagesCount > 0) {
        parts.push(`مع استخراج ومزامنة ${result.embeddedImagesCount} صورة مدمجة`);
      }
      if (monthNamesSummary) {
        parts.push(`وتوزيعها على الأشهر: ${monthNamesSummary}`);
      }
      if (result.skippedRows > 0) {
        parts.push(`(تجاهل ${result.skippedRows} صف فارغ/بدون CCB)`);
      }
      if (result.imageSyncWarnings.length > 0) {
        parts.push(`· تنبيه الصور: ${result.imageSyncWarnings[0]}`);
      }

      setImportFeedback({
        type: 'success',
        message: parts.join(' '),
      });
      const importEntry = createActivityEntry({
        action: 'import',
        operatorName: opName || undefined,
        operatorPhone: opPhone || undefined,
        summary: `استيراد وحفظ جدول "${file.name}" (${mergedImport.addedCount} جديد، ${result.embeddedImagesCount} صورة مدمجة)`,
      });
      logActivity(importEntry, { skipRemoteTelemetry: true });
      enqueueAndSyncAction({
        actionType: 'excel_import',
        summary: importEntry.summary,
        activityLog: importEntry,
        overrideUsername: opName || undefined,
        overridePhone: opPhone || undefined,
        metadata: {
          fileName: file.name,
          importedCount: mergedImport.addedCount,
          skippedDuplicatesCount: mergedImport.skippedDuplicatesCount,
          embeddedImagesCount: result.embeddedImagesCount,
          imageSyncWarnings: result.imageSyncWarnings,
          importedBy: opName || undefined,
        },
      });
    } catch {
      setImportFeedback({
        type: 'error',
        message: `تعذر قراءة ملف الإكسيل "${file.name}". يرجى التأكد من أن الملف بصيغة .xlsx صالحة.`,
      });
    }
  };

  const sanitizeReportRecord = (raw: any): ReportRecord | null => {
    if (!raw || typeof raw !== 'object') return null;
    const workOrder = String(raw.workOrder || '').trim();
    const contractor = String(raw.contractor || '').trim();
    const location = String(raw.location || '').trim();
    const reportType = String(raw.reportType || '').trim();
    const operationDate = String(raw.operationDate || '').trim();
    if (!workOrder || !contractor || !location || !operationDate) {
      return null;
    }
    const safeCustomValues: Record<string, string> = {};
    if (raw.customValues && typeof raw.customValues === 'object' && !Array.isArray(raw.customValues)) {
      for (const [k, v] of Object.entries(raw.customValues as Record<string, unknown>)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (v !== undefined && v !== null) {
          safeCustomValues[k] = String(v);
        }
      }
    }
    return {
      id: String(raw.id || `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
      contractor,
      reportType: reportType || 'بلاغ عام',
      location,
      workOrder,
      operationDate,
      operationStartTime: String(raw.operationStartTime || '08:00').trim(),
      whatsappReceivedTime: String(raw.whatsappReceivedTime || '').trim(),
      assignmentDate: String(raw.assignmentDate || '').trim(),
      assignmentTime: String(raw.assignmentTime || '').trim(),
      reportIssue: String(raw.reportIssue || '').trim(),
      assignmentDelayMinutes: normalizeReportRecord(
        raw as unknown as ReportRecord
      ).assignmentDelayMinutes,
      assignmentIssue: String(raw.assignmentIssue || '').trim(),
      beforeImageDataUrl: typeof raw.beforeImageDataUrl === 'string' ? raw.beforeImageDataUrl : undefined,
      beforeImageName: typeof raw.beforeImageName === 'string' ? raw.beforeImageName : undefined,
      afterImageDataUrl: typeof raw.afterImageDataUrl === 'string' ? raw.afterImageDataUrl : undefined,
      afterImageName: typeof raw.afterImageName === 'string' ? raw.afterImageName : undefined,
      customValues: safeCustomValues,
      monthYear: extractMonthYear(operationDate),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      operatorName: typeof raw.operatorName === 'string' ? raw.operatorName : undefined,
      operatorPhone: typeof raw.operatorPhone === 'string' ? raw.operatorPhone : undefined,
    };
  };

  const handleWhatsAppImport = (records: ReportRecord[]) => {
    if (records.length === 0) return;
    // Reuse the exact Excel-import merge/dedupe/audit/sync pipeline.
    handleConfirmImportReview(
      {
        recordsToAdd: records,
        recordsToUpdate: [],
        newCustomColumns: [],
        skippedCount: 0,
      },
      language === 'en' ? 'WhatsApp import' : 'استيراد واتساب'
    );
  };

  const handleConfirmImportReview = (
    payload: ExcelImportResolutionPayload,
    sourceFileName?: string
  ) => {
    const importFileName = sourceFileName || pendingImportReview?.fileName;
    if (!importFileName) return;
    if (pendingImportReview && pendingImportReview.newCustomColumns.length > 0) {
      mergeImportedMainCustomColumns(pendingImportReview.newCustomColumns);
    }

    const storedProfile = loadOperatorProfile();
    const opName = (storedProfile.name || operatorProfileRef.current.name || '').trim();
    const opPhone = (storedProfile.phone || operatorProfileRef.current.phone || '').trim();

    const sanitizedToUpdate: Array<{ targetId: string; record: ReportRecord }> = [];
    for (const u of payload.recordsToUpdate || []) {
      const sanitized = sanitizeReportRecord(u.record);
      if (sanitized && u.targetId) {
        sanitizedToUpdate.push({ targetId: u.targetId, record: sanitized });
      }
    }

    const updateMap = new Map(
      sanitizedToUpdate.map((u) => [u.targetId, u.record])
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
            },
            { operatorName: opName, operatorPhone: opPhone },
            { isUpdate: true }
          )
        : rec;
    });
    // Guarantee uniqueness & strict deduplication by CCB + content + date + attachments
    const candidatesToAdd: ReportRecord[] = [];
    for (const rec of payload.recordsToAdd || []) {
      const sanitized = sanitizeReportRecord(rec);
      if (!sanitized) continue;
      candidatesToAdd.push(
        bindRecordToAccount(
          normalizeReportRecord({
            ...sanitized,
            updatedAt: sanitized.updatedAt || sanitized.createdAt || getDashboardClockNow().toISOString(),
          }),
          { operatorName: opName, operatorPhone: opPhone }
        )
      );
    }
    const { merged: dedupedCombined, addedCount: strictAddedCount } = mergeRestoredReportsSafely(
      updated,
      candidatesToAdd,
      [],
      { operatorName: opName, operatorPhone: opPhone }
    );
    const existingIds = new Set(updated.map((r) => r.id));
    const dedupedToAdd = dedupedCombined.filter((r) => !existingIds.has(r.id));
    const nextReports = deduplicateRecordsStrict(dedupedCombined, {
      operatorName: opName,
      operatorPhone: opPhone,
    }).deduped;
    setReports(nextReports);
    void strictAddedCount;
    void triggerOsPushForReports([
      ...sanitizedToUpdate.map((u) => ({ ...u.record, id: u.targetId })),
      ...dedupedToAdd,
    ]);

    const firstImported =
      dedupedToAdd[0] || payload.recordsToUpdate[0]?.record;
    const nextMonth =
      firstImported &&
      ![
        ...dedupedToAdd,
        ...payload.recordsToUpdate.map((u) => u.record),
      ].some((r) => recordMonthKey(r) === normalizeMonthKey(selectedMonth))
        ? firstImported.monthYear
        : selectedMonth;
    setSelectedMonth(nextMonth);
    const importedMonthSet = new Set(
      [...dedupedToAdd, ...payload.recordsToUpdate.map((u) => u.record)]
        .map((r) => r.monthYear)
        .filter(Boolean)
    );
    if (importedMonthSet.size > 1) {
      setShowAllMonths(true);
    }

    const importedImagesCount = [...sanitizedToUpdate.map((u) => u.record), ...dedupedToAdd].reduce(
      (acc, rec) => {
        let count = (rec.beforeImageDataUrl ? 1 : 0) + (rec.afterImageDataUrl ? 1 : 0);
        if (rec.customValues) {
          for (const val of Object.values(rec.customValues)) {
            if (typeof val === 'string' && val.startsWith('data:image/')) count += 1;
          }
        }
        return acc + count;
      },
      0
    );

    setSearchQuery('');
    const parts = [
      `تم اعتماد استيراد ملف "${importFileName}": إضافة ${dedupedToAdd.length} بلاغ`,
    ];
    if (payload.recordsToUpdate.length > 0) {
      parts.push(`تحديث ${payload.recordsToUpdate.length} سجل`);
    }
    if (importedImagesCount > 0) {
      parts.push(`مزامنة ${importedImagesCount} صورة مدمجة`);
    }
    if (payload.skippedCount > 0) {
      parts.push(`تجاهل ${payload.skippedCount} صف بناءً على اختيارك`);
    }
    if (pendingImportReview?.imageSyncWarnings && pendingImportReview.imageSyncWarnings.length > 0) {
      parts.push(pendingImportReview.imageSyncWarnings[0]);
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
    if (importedImagesCount > 0) {
      summaryParts.push(`${importedImagesCount} صورة مدمجة`);
    }
    if (payload.skippedCount > 0) {
      summaryParts.push(`تجاهل ${payload.skippedCount}`);
    }
    const reviewImportEntry = createActivityEntry({
      action: 'import',
      operatorName: opName || undefined,
      operatorPhone: opPhone || undefined,
      summary: `اعتماد استيراد وحفظ جدول "${importFileName}": ${summaryParts.join('، ') || 'اكتملت المراجعة'}`,
    });
    logActivity(reviewImportEntry, { skipRemoteTelemetry: true });
    enqueueAndSyncAction({
      actionType: 'excel_import',
      summary: reviewImportEntry.summary,
      activityLog: reviewImportEntry,
      overrideUsername: opName || undefined,
      overridePhone: opPhone || undefined,
      metadata: {
        fileName: importFileName,
        addedCount: dedupedToAdd.length,
        updatedCount: payload.recordsToUpdate.length,
        embeddedImagesCount: importedImagesCount,
        importedBy: opName || undefined,
      },
    });

    setPendingImportReview(null);
  };

  if (isDashboardView) {
    if (!isDashboardSessionResolved) return <LazyViewFallback label="dashboard" />;
    if (resolveDashboardViewKind({
      isOwnerVerified: isDashboardOwnerVerified,
      isStaffVerified: isDashboardStaffVerified,
    }) === 'staff') {
      return (
        <Suspense fallback={<LazyViewFallback label="dashboard" />}>
          <DashboardStaffView onBackToApp={() => {
            syncDashboardLocationBar(false);
            setIsDashboardView(false);
          }} />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<LazyViewFallback label="dashboard" />}>
        <OwnerDashboardView
        localDeviceReportsCount={reports.length}
        localDeviceActivityLogsCount={activityLogs.length}
        localDeviceCustomColumnsCount={customColumns.length}
        onBackToApp={() => {
          syncDashboardLocationBar(false);
          setIsDashboardView(false);
        }}
        onPushCurrentDeviceSnapshot={async () => {
          if (isAppLocked) return false;
          return syncUserWorkspaceSnapshot({
            operatorName: operatorProfileRef.current.name.trim() || undefined,
            operatorPhone: operatorProfileRef.current.phone.trim() || undefined,
            programName: programNameRef.current,
            columnTitles: columnTitlesRef.current,
            reports,
            customColumns,
            activityLogs,
            customTemplates: appliedTemplateTabsRef.current,
            templateSchemas: templateSchemasMapRef.current,
            templateReports: collectTemplateReportsMap(),
            notes: loadLocalNotes(),
            onPendingDualDeleteIds: handlePendingDualDeletes,
            // Manual owner-dashboard push: may break the session cooldown.
            bypassSessionCooldown: true,
          });
        }}
        onPullUserWorkspace={(workspace, mode) => {
          const incomingReports = normalizeReportRecords(
            Array.isArray(workspace.reports)
              ? (workspace.reports as ReportRecord[])
              : []
          );
          const incomingCols = Array.isArray(workspace.customColumns)
            ? (workspace.customColumns as CustomColumn[]).map((c) => ({
                id: c.id,
                name: c.name,
                type: normalizeCustomColumnType(c.type),
              }))
            : [];

          let addedCount = 0;
          let nextTotalCount = incomingReports.length;
          const localDeleted = loadLocalDeletedReportIds();

          if (mode === 'replace') {
            addedCount = incomingReports.length;
            nextTotalCount = incomingReports.length;
            setReports(incomingReports);
            if (incomingCols.length > 0) {
              setCustomColumns(filterTombstoned(incomingCols, DELETED_CUSTOM_COLUMNS_KEY));
            }
          } else {
            const { merged, addedCount: safeAdded } = mergeRestoredReportsSafely(
              reports,
              incomingReports,
              localDeleted
            );
            addedCount = safeAdded;
            nextTotalCount = merged.length;
            setReports(merged);
            if (incomingCols.length > 0) {
              setCustomColumns((prev) =>
                filterTombstoned(
                  mergePreservedCustomColumns(prev, incomingCols),
                  DELETED_CUSTOM_COLUMNS_KEY
                )
              );
            }
          }

          applyFullWorkspaceExtras(
            {
              customTemplates: workspace.customTemplates,
              templateSchemas: workspace.templateSchemas,
              templateReports: workspace.templateReports,
              notes: workspace.notes,
            },
            mode,
            mode === 'merge' ? localDeleted : []
          );

          const opName =
            operatorProfileRef.current.name.trim() || 'المالك';
          const opPhone = operatorProfileRef.current.phone.trim() || undefined;
          const pullEntry = createActivityEntry({
            action: 'import',
            workOrder: '—',
            operatorName: opName,
            operatorPhone: opPhone,
            summary:
              mode === 'replace'
                ? `سحب واستبدال بيانات المستخدم (${workspace.operatorName}) — ${incomingReports.length} بلاغ`
                : `سحب ودمج بيانات المستخدم (${workspace.operatorName}) — ${addedCount} بلاغ جديد (الإجمالي ${nextTotalCount})`,
          });
          logActivity(pullEntry, { skipRemoteTelemetry: true });

          return { addedCount, totalCount: nextTotalCount };
        }}
      />
      </Suspense>
  );
}

  return (
    <MotionConfig reducedMotion={appearance.lowSpecMode ? 'always' : 'user'}>
      <SplashScreen visible={!storageHydrated} />
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        aria-hidden={isAppLocked}
        style={
          {
            '--canvas-shift-x': `${ambientShift.x}px`,
            '--canvas-shift-y': `${ambientShift.y}px`,
          } as React.CSSProperties
        }
        className={`no-print min-h-screen overflow-x-hidden app-ambient-canvas text-slate-900 dark:text-slate-100 flex flex-col ${
          appearance.lowSpecMode ? '' : 'transition-colors app-window-enter'
        } ${
          isAppLocked ? 'invisible pointer-events-none select-none overflow-hidden max-h-screen' : ''
        }`}
      >
        {/* Top Bar Contract: clean fixed top system bar (نظام المتابعة) + lower navigation bar with template side tabs */}
        <header className="glass-surface electron-drag-region border-x-0 border-t-0 sticky top-0 z-30 transition-colors">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 pt-[max(0.5rem,env(safe-area-inset-top))] pb-1.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="order-1 flex items-center gap-2 shrink-0 min-w-0">
            <BrandLogoIcon
              iconId={appearance.brandIcon}
              accentColor={appearance.accentColor}
              size="sm"
            />
            <a
              href="#top"
              data-testid="header-system-brand-title"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('workspace');
              }}
              className="text-sm sm:text-base xl:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
              title={getFixedSystemBrandTitle(language)}
            >
              {getFixedSystemBrandTitle(language)}
            </a>
            <button
              type="button"
              data-action="update-modal"
              data-testid="app-header-version-badge"
              data-update-status={bgUpdateState.status}
              onClick={() => {
                setUpdateModalOpen(true);
                void runVersionUpdateCheck(false, true, { silentBackground: false });
              }}
              title={bgUpdateState.message || t('btnUpdates')}
              aria-label={t('btnUpdates')}
              className={`inline-flex items-center gap-1.5 rounded-xl glass-subtle hover:opacity-90 h-10 px-2.5 text-[11px] font-mono font-semibold shrink-0 cursor-pointer transition-opacity whitespace-nowrap ${
                bgUpdateState.status === 'restart_required' || updateCheckResult?.hasUpdate || bgUpdateState.requiresRestart
                  ? 'text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {(bgUpdateState.status === 'checking' ||
                bgUpdateState.status === 'updating' ||
                bgUpdateState.status === 'restart_required' ||
                updateCheckResult?.hasUpdate) && (
                <span
                  className={`inline-flex w-2 h-2 rounded-full shrink-0 ${
                    bgUpdateState.status === 'checking' || bgUpdateState.status === 'updating'
                      ? 'bg-sky-500 animate-pulse'
                      : 'bg-emerald-500'
                  }`}
                />
              )}
              <span dir="ltr">v{CURRENT_APP_VERSION}</span>
              {(updateCheckResult?.hasUpdate || bgUpdateState.requiresRestart) && (
                <span className="text-[10px] font-bold">↑</span>
              )}
            </button>
          </div>

          <nav
            data-testid="bottom-nav-bar"
            aria-label={language === 'en' ? 'Primary navigation' : 'شريط التنقل السفلي'}
            className="order-5 w-full flex items-center justify-start gap-3 sm:gap-5 px-1 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 overflow-x-auto no-scrollbar scroll-smooth border-t border-slate-200/60 dark:border-white/10 pt-1.5"
          >
            {/* Tab 1: Workspace (لوحة البلاغات) — hideable when additional templates exist, restorable anytime */}
            {!isDefaultWorkspaceHidden ? (
              <button
                type="button"
                data-action="tab-workspace"
                data-testid="nav-workspace-btn"
                onClick={() => setActiveTab('workspace')}
                className={`relative whitespace-nowrap shrink-0 py-2 min-h-[40px] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'workspace'
                    ? 'text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {pinnedPrimaryTabId === 'workspace' && appliedTemplateTabs.length > 0 && (
                  <Pin className="w-3 h-3 text-amber-500 shrink-0" aria-hidden="true" />
                )}
                <span>{t('tabWorkspace')}</span>
                {activeTab === 'workspace' && (
                  <motion.span
                    layoutId="active-nav-tab-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-full"
                    style={{ backgroundColor: appearance.accentColor }}
                  />
                )}
              </button>
            ) : (
              <button
                type="button"
                data-testid="nav-workspace-btn"
                onClick={() => {
                  setIsDefaultWorkspaceHidden(false);
                  setActiveTab('workspace');
                }}
                title={
                  language === 'en'
                    ? 'Restore default Reports Board tab'
                    : 'استعادة تبويب «لوحة البلاغات» في الشريط'
                }
                className="relative whitespace-nowrap shrink-0 py-2 px-1.5 min-h-[40px] inline-flex items-center gap-1 text-xs text-slate-400 hover:text-sky-600 dark:hover:text-sky-300 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{language === 'en' ? 'Restore Board' : 'استعادة البلاغات'}</span>
              </button>
            )}

            {/* AI HQ Office Tab */}
            <button
              type="button"
              onClick={() => setActiveTab('ai-hq')}
              className={`relative whitespace-nowrap shrink-0 py-2 min-h-[40px] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'ai-hq'
                  ? 'text-slate-900 dark:text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>🏢 {language === 'en' ? 'AI HQ' : 'مكتب الشركة'}</span>
              {activeTab === 'ai-hq' && (
                <motion.span
                  layoutId="active-nav-tab-indicator"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-x-0 bottom-0 h-0.5 rounded-full"
                  style={{ backgroundColor: appearance.accentColor }}
                />
              )}
            </button>

            {/* Added Templates Side Tabs right next to لوحة البلاغات */}
            {appliedTemplateTabs.map((tplTab) => {
              const isTplActive = activeTab === tplTab.id;
              const isPinned = pinnedPrimaryTabId === tplTab.id;
              return (
                <button
                  key={tplTab.id}
                  type="button"
                  data-template-tab="true"
                  data-testid={`nav-template-tab-${tplTab.id}`}
                  onClick={() => {
                    setActiveTab(tplTab.id);
                    void sendTelemetryAction({
                      actionType: 'TEMPLATE_OPEN',
                      actionSummary: `فتح قالب "${tplTab.name}"`,
                      operatorName: operatorProfileRef.current.name.trim() || undefined,
                      operatorPhone: operatorProfileRef.current.phone.trim() || undefined,
                      changes: { templateId: tplTab.id, templateName: tplTab.name },
                    });
                  }}
                  title={tplTab.name}
                  className={`relative whitespace-nowrap shrink-0 py-2 px-1 min-h-[40px] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isTplActive
                      ? 'text-slate-900 dark:text-white font-bold'
                      : 'text-sky-700 dark:text-sky-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isPinned ? (
                    <Pin className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                  ) : (
                    <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="max-w-[210px] truncate" dir="auto">{tplTab.name}</span>
                  {isTplActive && (
                    <motion.span
                      layoutId="active-nav-tab-indicator"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-x-0 bottom-0 h-0.5 rounded-full"
                      style={{ backgroundColor: appearance.accentColor }}
                    />
                  )}
                </button>
              );
            })}

            {appliedTemplateTabs.length > 0 && (
              <span
                className="h-4 w-px bg-slate-300/70 dark:bg-slate-700/70 shrink-0"
                aria-hidden="true"
              />
            )}

            {/* Remaining Core Tabs + Community Group (المجتمع) */}
            {(
              [
                { id: 'analytics', label: t('tabAnalytics'), testId: 'nav-comprehensive-analytics-btn', actionAttr: 'tab-analytics' },
                { id: 'excel', label: t('tabExcel'), testId: 'nav-excel-spec-btn', actionAttr: 'tab-excel' },
              ] as const
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-action={tab.actionAttr}
                  data-testid={tab.testId}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative whitespace-nowrap shrink-0 py-2 min-h-[40px] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-slate-900 dark:text-white font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  {isActive && (
                    <motion.span
                      layoutId="active-nav-tab-indicator"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-x-0 bottom-0 h-0.5 rounded-full"
                      style={{ backgroundColor: appearance.accentColor }}
                    />
                  )}
                </button>
              );
            })}

            {/* Community opens directly: posts/Shorts/chat/notes/games all
                live in its sidebar — no separate old menus. */}
            <button
              type="button"
              data-action="tab-posts"
              data-testid="nav-community-group"
              onClick={() => {
                setActiveTab('posts');
                setUnreadPostsCount(0);
              }}
              className={`relative whitespace-nowrap shrink-0 px-3 py-2 min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border transition-colors cursor-pointer ${
                activeTab === 'posts' || activeTab === 'chat' || activeTab === 'notes'
                  ? 'bg-white/95 dark:bg-slate-900/85 border-slate-300/90 dark:border-slate-700 text-slate-900 dark:text-white font-semibold shadow-2xs'
                  : 'bg-slate-100/80 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700/70 text-slate-700 dark:text-slate-200 hover:bg-white/75 dark:hover:bg-slate-800'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('communityLabel')}</span>
              {activeTab === 'posts' && (
                <span className="text-[11px] font-medium opacity-80">
                  ·{' '}
                  {communitySection === 'posts'
                    ? t('tabPosts')
                    : communitySection === 'shorts'
                      ? language === 'en' ? 'Shorts' : 'المقاطع القصيرة'
                      : communitySection === 'chat'
                        ? t('tabChat')
                        : communitySection === 'notes'
                          ? t('tabNotes')
                          : language === 'en'
                            ? 'Games'
                            : 'الألعاب'}
                </span>
              )}
              {unreadPostsCount + unreadChatCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-num">
                  {unreadPostsCount + unreadChatCount}
                </span>
              )}
              {(activeTab === 'posts' || activeTab === 'chat' || activeTab === 'notes') && (
                <motion.span
                  layoutId="active-nav-tab-indicator"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-x-1 bottom-0 h-0.5 rounded-full"
                  style={{ backgroundColor: appearance.accentColor }}
                />
              )}
            </button>
          </nav>

          <div className="order-2 xl:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0">
            {(() => {
              const pendingTotal = outboxStatus ? outboxStatus.pendingCount : syncQueue.length;
              const isSyncActive = isSyncFlushing || Boolean(outboxStatus?.isSyncing);
              const activeErrorText = outboxStatus?.lastError || syncIssueMessage;
              const hasSyncError = Boolean(
                isOnline &&
                  !isSyncActive &&
                  pendingTotal === 0 &&
                  (outboxStatus?.status === 'error' || activeErrorText)
              );
              const syncStateAttr = !isOnline
                ? 'offline'
                : isSyncActive
                ? 'syncing'
                : pendingTotal > 0
                ? 'pending'
                : hasSyncError
                ? 'error'
                : 'synced';
              return (
                <button
                  type="button"
                  role="status"
                  data-testid="top-connection-status-cell"
                  data-online={String(isOnline)}
                  data-sync-state={syncStateAttr}
                  data-pending-count={String(pendingTotal)}
                  onClick={() => {
                    setSyncModalOpen(true);
                    if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
                      setIsOnline(true);
                      setSyncIssueMessage(null);
                      setLastSyncError(null, true);
                      void runOrderedReconnectSyncRef.current();
                    }
                  }}
                  title={
                    !isOnline
                      ? language === 'en'
                        ? 'Offline — changes are saved on this device and will sync when the connection returns. Tap to retry.'
                        : 'غير متصل — التغييرات محفوظة على جهازك وستُزامن عند عودة الاتصال. اضغط لإعادة المحاولة.'
                      : isSyncActive
                      ? language === 'en'
                        ? 'Syncing now…'
                        : 'جاري المزامنة الآن…'
                      : pendingTotal > 0
                      ? language === 'en'
                        ? `${pendingTotal} change(s) waiting to sync — nothing is lost. Tap to sync now.`
                        : `${pendingTotal} تغيير بانتظار المزامنة — لا شيء يضيع. اضغط للمزامنة الآن.`
                      : hasSyncError
                      ? language === 'en'
                        ? 'Weak connection — will sync later automatically. Tap to retry now.'
                        : 'الاتصال ضعيف — سيُزامن لاحقاً تلقائياً. اضغط لإعادة المحاولة الآن.'
                      : language === 'en'
                        ? 'Synced — everything is saved.'
                        : 'تمت المزامنة — كل شيء محفوظ.'
                  }
                  aria-label={
                    !isOnline
                      ? language === 'en'
                        ? 'Sync status: offline, will sync later'
                        : 'حالة المزامنة: غير متصل، سيُزامن لاحقاً'
                      : isSyncActive
                      ? language === 'en'
                        ? 'Sync status: syncing'
                        : 'حالة المزامنة: جاري المزامنة'
                      : pendingTotal > 0
                      ? language === 'en'
                        ? `Sync status: ${pendingTotal} waiting`
                        : `حالة المزامنة: ${pendingTotal} بانتظار المزامنة`
                      : hasSyncError
                      ? language === 'en'
                        ? 'Sync status: will sync later'
                        : 'حالة المزامنة: سيُزامن لاحقاً'
                      : language === 'en'
                        ? 'Sync status: synced'
                        : 'حالة المزامنة: تمت المزامنة'
                  }
                  className="inline-flex items-center justify-center rounded-full glass-subtle hover:opacity-95 h-10 w-10 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
                >
                  <span
                    data-testid="top-sync-dot"
                    className={`inline-flex rounded-full h-3 w-3 shrink-0 ring-4 ${
                      !isOnline
                        ? 'bg-red-500 ring-red-500/20'
                        : isSyncActive
                        ? 'bg-sky-500 ring-sky-500/25 animate-pulse'
                        : pendingTotal > 0
                        ? 'bg-amber-500 ring-amber-500/25 animate-pulse'
                        : hasSyncError
                        ? 'bg-amber-500 ring-amber-500/25'
                        : 'bg-emerald-500 ring-emerald-500/20'
                    }`}
                  />
                </button>
              );
            })()}

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              data-action="tab-profile"
              data-testid="header-profile-btn"
              onClick={() => setActiveTab('profile')}
              title={t('tabProfile')}
              aria-label={t('tabProfile')}
              className={`inline-flex items-center gap-1.5 h-10 px-2.5 sm:px-3 rounded-xl glass-subtle transition-colors cursor-pointer shrink-0 ${
                activeTab === 'profile'
                  ? 'ring-2 ring-sky-500/70 text-[#1E3A5F] dark:text-sky-300 font-bold'
                  : 'text-slate-700 dark:text-slate-200 hover:opacity-95'
              }`}
            >
              <User className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline text-xs font-semibold whitespace-nowrap">
                <span dir="auto">{operatorProfile.name.trim() || t('tabProfile')}</span>
              </span>
            </motion.button>

            <AppearanceTriggerButton
              appearance={appearance}
              onClick={() => {
                setAppearanceModalInitialTab('appearance');
                setAppearanceModalOpen(true);
              }}
              testId="header-appearance-btn"
            />

            <button
              type="button"
              data-testid="header-language-toggle"
              onClick={toggleLanguage}
              title={t('langSwitchTitle')}
              aria-label={t('langSwitchTitle')}
              className="inline-flex items-center gap-1.5 h-10 px-2.5 rounded-xl glass-subtle text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-95 transition-colors cursor-pointer shrink-0"
            >
              <Languages className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('langSwitchBtn')}</span>
            </button>

            <button
              type="button"
              data-testid="header-sound-toggle-btn"
              aria-pressed={!notifSoundEnabled}
              onClick={handleToggleNotifSound}
              title={notifSoundEnabled ? t('soundOnLabel') : t('soundOffLabel')}
              aria-label={notifSoundEnabled ? t('soundOnLabel') : t('soundOffLabel')}
              className={`inline-flex items-center justify-center w-10 h-10 rounded-xl glass-subtle transition-colors cursor-pointer shrink-0 ${
                notifSoundEnabled
                  ? 'text-emerald-700 dark:text-emerald-300 hover:opacity-95'
                  : 'text-slate-400 dark:text-slate-500 hover:text-slate-700'
              }`}
            >
              {notifSoundEnabled ? (
                <Volume2 className="w-4.5 h-4.5" aria-hidden="true" />
              ) : (
                <VolumeX className="w-4.5 h-4.5" aria-hidden="true" />
              )}
            </button>

            <div className="relative shrink-0" ref={notificationsContainerRef}>
              <motion.button
                whileTap={{ scale: 0.94 }}
                type="button"
                data-testid="header-notifications-bell"
                aria-label={t('notificationsAria')}
                aria-expanded={notificationsOpen}
                aria-haspopup="dialog"
                onClick={() => setNotificationsOpen((prev) => !prev)}
                className={`inline-flex items-center justify-center gap-1 min-w-[40px] h-10 px-2 rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                  notificationsOpen
                    ? 'border-[#1E3A5F] dark:border-sky-400 bg-sky-50 dark:bg-sky-950/60 text-[#1E3A5F] dark:text-sky-300'
                    : communityAlerts.length > 0
                    ? 'border-red-300 dark:border-red-800/70 bg-red-50/80 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100/80 dark:hover:bg-red-950/60'
                    : 'glass-subtle text-slate-700 dark:text-slate-200 hover:opacity-95'
                }`}
                title={t('notificationsAria')}
              >
                <Bell className="w-4.5 h-4.5 shrink-0" aria-hidden="true" />
                {communityAlerts.length > 0 && (
                  <span
                    data-testid="header-notifications-badge"
                    className="min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full bg-red-600 text-white text-[10px] font-bold font-mono-num"
                  >
                    {communityAlerts.length}
                  </span>
                )}
              </motion.button>

              <AnimatePresence>
                {notificationsOpen && (
                  <motion.div
                    key="notifications-popover"
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    data-testid="notifications-dropdown-panel"
                    className={`absolute ${language === 'ar' ? 'left-0' : 'right-0'} mt-2.5 w-[min(92vw,390px)] rounded-2xl glass-surface shadow-2xl z-50 overflow-hidden`}
                  >
                    {communityAlerts.length > 0 && (
                      <div className="p-3 border-b border-slate-200/70 dark:border-slate-700/70 bg-sky-50/70 dark:bg-sky-950/30 space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                          <span className="inline-flex items-center gap-1.5">
                            <MessageSquare className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            {language === 'en' ? 'Community Updates' : 'تحديثات المجتمع'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setCommunityAlerts([])}
                            className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            {language === 'en' ? 'Clear' : 'مسح'}
                          </button>
                        </div>
                        <div className="space-y-1 max-h-40 overflow-y-auto">
                          {communityAlerts.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                setNotificationsOpen(false);
                                setActiveTab(item.targetTab);
                                if (item.targetTab === 'posts') setUnreadPostsCount(0);
                                setCommunityAlerts((prev) => prev.filter((x) => x.id !== item.id));
                              }}
                              className="w-full text-start rounded-lg bg-white/85 dark:bg-slate-900/75 border border-slate-200/70 dark:border-slate-700/60 px-2.5 py-1.5 text-xs hover:border-sky-400 cursor-pointer"
                            >
                              <p className="font-bold text-slate-800 dark:text-slate-100 truncate" dir="auto">
                                {item.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate" dir="auto">
                                {item.body}
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {communityAlerts.length === 0 && (
                      <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400" data-testid="community-notifications-empty">
                        {language === 'en' ? 'No community notifications yet. Post and message alerts will appear here.' : 'لا إشعارات مجتمع بعد. ستظهر هنا تنبيهات البوستات والرسائل فقط.'}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 sm:space-y-5">
        {deviceBanNotice && (
          <div
            role="alert"
            data-testid="device-banned-banner"
            className="rounded-xl border border-rose-300 dark:border-rose-700/80 bg-rose-50 dark:bg-rose-950/70 px-4 py-3 shadow-sm flex items-start sm:items-center justify-between gap-3 text-rose-900 dark:text-rose-200"
          >
            <div className="flex items-start gap-2.5 text-xs sm:text-sm font-semibold">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p dir="auto">{deviceBanNotice.message}</p>
                {deviceBanNotice.reason && (
                  <p className="text-xs font-normal text-rose-700 dark:text-rose-300 mt-0.5">
                    {language === 'en' ? 'Recorded reason:' : 'السبب المسجل:'} <span dir="auto">{deviceBanNotice.reason}</span>
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label={language === 'en' ? 'Close ban notice' : 'إغلاق تنبيه الحظر'}
              onClick={() => setDeviceBanNotice(null)}
              className="p-1.5 rounded-lg hover:bg-rose-200/60 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
        <AnimatePresence mode="wait">
          {activeTab === 'workspace' && (
            <motion.div
              key="tab-workspace"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-4 sm:space-y-5"
            >
              {/* Daily Backup Schedule Reminder Alert */}
              <AnimatePresence>
                {backupReminderAlert && backupReminderAlert.show && (
                  <motion.div
                    key="daily-backup-reminder-alert"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2 }}
                    data-testid="daily-backup-reminder-banner"
                    className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/70 p-4 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-amber-900 dark:text-amber-200"
                  >
                    <div className="flex items-start gap-3">
                      <div className="p-2 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5 md:mt-0">
                        <CloudAlert className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                          <span>{language === 'en' ? 'Daily reports backup reminder' : 'تذكير النسخة الاحتياطية اليومية للبلاغات'}</span>
                          <span dir="ltr" className="text-[10px] px-1.5 py-0.5 rounded bg-amber-200 dark:bg-amber-900 font-mono">
                            {backupReminderAlert.todayISO}
                          </span>
                        </h4>
                        <p className="text-xs text-amber-800 dark:text-amber-300/90 mt-0.5">
                          {language === 'en'
                            ? 'Create a backup to keep your changes safe, or enable automatic backups.'
                            : `${backupReminderAlert.reason === 'failed'
                              ? 'تعذر إتمام النسخ الاحتياطي التلقائي لليوم، يرجى إجراء النسخ يدوياً لحماية بياناتك.'
                              : 'لم يتم العثور على نسخة احتياطية حديثة لليوم.'} أنشئ نسخة احتياطية لحفظ التعديلات، أو فعّل النسخ التلقائي لحماية عملك.`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-stretch md:self-auto shrink-0">
                      <button
                        type="button"
                        data-testid="run-daily-backup-now-btn"
                        onClick={() => void handleExecuteDailyBackupNow()}
                        disabled={backupBusy}
                        className="flex-1 md:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-3 py-1.5 text-xs font-bold shadow-xs transition-colors disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{backupBusy ? (language === 'en' ? 'Backing up…' : 'جارٍ إنشاء النسخة…') : (language === 'en' ? 'Back up now' : 'إنشاء نسخة الآن')}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="enable-daily-autobackup-btn"
                        onClick={() => void handleEnableAutoBackupAndRun()}
                        disabled={backupBusy}
                        className="flex-1 md:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50"
                      >
                        <span>{language === 'en' ? 'Enable automatic backup' : 'تفعيل النسخ التلقائي'}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="dismiss-daily-backup-btn"
                        onClick={handleDismissDailyBackupReminder}
                        title={language === 'en' ? 'Remind me later' : 'تذكيري لاحقًا'}
                        className="p-1.5 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-400 shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence>
                {updateCheckResult?.hasUpdate && !updateModalOpen && (
                  <motion.div
                    key="update-banner"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                    role="status"
                    data-testid="app-update-banner"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/50 px-4 py-3 text-xs font-semibold text-emerald-950 dark:text-emerald-100"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                      <span>
                        {language === 'en' ? 'A new app update is available (' : 'يتوفر تحديث جديد للتطبيق ('}
                        <span className="font-mono-num">v{updateCheckResult.latestVersion}</span>
                        ): <span dir="auto">{updateCheckResult.releaseTitle}</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="banner-in-app-update-btn"
                        disabled={inAppUpdating}
                        onClick={() => {
                          void handleInstallInAppUpdate();
                        }}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800 transition-colors disabled:opacity-60"
                      >
                        {inAppUpdating
                          ? (language === 'en' ? 'Updating…' : 'جارٍ التحديث…')
                          : (language === 'en' ? 'Update now' : 'التحديث الآن')}
                      </button>
                      <button
                        type="button"
                        data-testid="open-update-modal-banner-btn"
                        onClick={() => setUpdateModalOpen(true)}
                        className="rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/70 dark:hover:bg-slate-800 transition-colors"
                      >
                        {language === 'en' ? 'Details' : 'التفاصيل'}
                      </button>
                    </div>
                  </motion.div>
                )}

                {importFeedback && (
                  <motion.div
                    key="import-feedback-banner"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                    role="status"
                    data-testid="excel-import-feedback"
                    className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
                      importFeedback.type === 'success'
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                        : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200'
                    }`}
                  >
                    <span dir="auto">{language === 'en'
                      ? (importFeedback.type === 'success' ? 'Import completed successfully.' : 'Could not complete the import.')
                      : importFeedback.message}</span>
                    <button
                      type="button"
                      aria-label={language === 'en' ? 'Close import notice' : 'إغلاق إشعار الاستيراد'}
                      onClick={() => setImportFeedback(null)}
                      className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </motion.div>
                )}

                {openedReportNotice && (
                  <motion.div
                    key="opened-report-banner"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                    role="status"
                    data-testid="opened-report-direct-banner"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs font-semibold text-amber-950 dark:text-amber-200"
                  >
                    <span dir="auto">
                      {language === 'en' ? 'Opened report from alert: work order ' : 'فُتح البلاغ مباشرة من التنبيه: أمر العمل '}
                      <strong dir="ltr" className="font-mono-num">
                        {openedReportNotice.workOrder}
                      </strong>{' '}
                      (<span dir="auto">{openedReportNotice.location}</span>) — {language === 'en' ? 'assignment delay: ' : 'مدة الإسناد: '}
                      <strong className="font-mono-num">
                        {openedReportNotice.delayMinutes} {language === 'en' ? 'min' : 'دقيقة'}
                      </strong>{' '}
                      {openedReportNotice.delayMinutes > openedReportNotice.threshold
                        ? (language === 'en'
                            ? `(over ${openedReportNotice.threshold} min limit)`
                            : `(تجاوز الحد ${openedReportNotice.threshold} دقيقة)`)
                        : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="scroll-to-opened-row-btn"
                        onClick={() => {
                          document
                            .getElementById(`report-row-${openedReportNotice.reportId}`)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className="rounded-md border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                      >
                        {language === 'en' ? 'Show row in table' : 'عرض الصف في الجدول'}
                      </button>
                      <button
                        type="button"
                        aria-label={language === 'en' ? 'Close opened report notice' : 'إغلاق تنبيه البلاغ المفتوح'}
                        onClick={() => setOpenedReportNotice(null)}
                        className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

            <div className="min-w-0 space-y-5">
              <WorkspaceKpiStatCards
                reports={filteredReports}
                maxDelayThreshold={settings.maxDelayMinutesThreshold || 15}
                palette={appearance.statCardPalette}
                isFlowmeterMode={isMainFlowmeterMode}
                flowmeterTotalQuantity={mainFlowmeterCarryResult?.totalQuantity}
              />

              <ReportForm
                draft={draft}
                editingId={editingId}
                knownLocations={knownLocations}
                knownReportIssues={knownReportIssues}
                knownAssignmentIssues={knownAssignmentIssues}
                alertSettings={settings}
                notifSoundEnabled={notifSoundEnabled}
                validationErrors={validationErrors}
                customColumns={customColumns}
                columnTitles={columnTitles}
                hiddenColumns={hiddenColumns}
                programName={programName}
                existingReports={reports}
                isFlowmeterMode={isMainFlowmeterMode}
                flexibleWorkOrder={mainFormModel.mode !== 'complaints'}
                duplicateWorkOrderRecord={liveDuplicateWorkOrder}
                onViewDuplicateRecord={handleViewDuplicateRecord}
                onEditDuplicateRecord={handleEditDuplicateRecord}
                onChange={handleDraftChange}
                onSubmit={handleSubmit}
                onReset={handleReset}
              />

              <ReportsTable
                reports={filteredReports}
                allReportsForExport={reports}
                alertSettings={settings}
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
                isFlowmeterMode={isMainFlowmeterMode}
                onNewReportClick={() => {
                  document.getElementById('report-form')?.scrollIntoView({ behavior: 'smooth' });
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
                onBulkUpdateReports={handleBulkUpdateReports}
                onUndoBulkEdit={handleUndoBulkEdit}
                canUndoBulkEdit={Boolean(lastBulkEditSnapshot)}
                onBulkExportExcel={(selectedRecords) => {
                  void handleBulkExportReportsExcel(selectedRecords);
                }}
                onNotify={(type, message) => setDriveBackupToast({ type, message })}
                onExportExcel={handleExportExcel}
                onExportSummaryMonth={handleExportSummaryMonth}
                onImportExcel={handleImportExcel}
                onOpenWhatsAppImport={() => setWhatsAppImportOpen(true)}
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
                programName={programName}
                onOpenWhatsAppShare={() => openShareModal('whatsapp', null)}
                onShareMonthExcel={() => openShareModal('excel_share', null)}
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
                todayReportsCount={dailyNotifPayload.stats.todayCount}
                delayedReportsCount={dailyNotifPayload.stats.totalDelayedCount}
                highlightedReportId={highlightedReportId}
                onOpenCustomColumns={() => setCustomColumnsModalOpen(true)}
                onOpenDeleteContractor={() => setDeleteContractorModalOpen(true)}
                isOnline={isOnline}
                pendingSyncCount={syncQueue.length}
                lowSpecMode={appearance.lowSpecMode}
                excelStyle={excelStyleConfig}
                activeAccentColor={appearance.accentColor}
              />

              <Suspense fallback={<LazyViewFallback label="reports-analytics" />}>
                <ReportsAnalyticsSection
                  reports={reports}
                  selectedMonth={selectedMonth}
                  maxDelayThreshold={settings.maxDelayMinutesThreshold || 15}
                  isDarkMode={isDarkMode}
                  onRequestSaveFile={setPendingSaveFileRequest}
                />
              </Suspense>
            </div>
            </motion.div>
          )}

          {activeTab === 'ai-hq' && (
            <motion.div
              key="tab-ai-hq"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <Suspense fallback={<LazyViewFallback label="ai-hq" />}>
                <AiHqPanel />
              </Suspense>
            </motion.div>
          )}

          {activeTab === 'analytics' && (
            <motion.div
              key="tab-analytics"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <Suspense fallback={<LazyViewFallback label="analytics" />}>
              <ComprehensiveAnalyticsView
                reports={reports}
                selectedMonth={selectedMonth}
                maxDelayThreshold={settings.maxDelayMinutesThreshold || 15}
                isDarkMode={isDarkMode}
                onRequestSaveFile={setPendingSaveFileRequest}
                analyticsPanels={analyticsPanels}
                onAnalyticsPanelsChange={(nextPanels) => {
                  setAnalyticsPanels(nextPanels);
                  saveAnalyticsPanelsConfig(nextPanels);
                }}
                templateOptions={comprehensiveTemplateOptions}
                activeWorkspaceTemplateId={lastWorkspaceTemplateId}
                lowSpecMode={appearance.lowSpecMode}
              />
              </Suspense>
            </motion.div>
          )}

          {activeTab === 'excel' && (
            <motion.div
              key="tab-excel"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <ExcelSpecView
                baseColumns={builtinTemplateColumns(activeExcelSpecTab?.template.kind) ?? undefined}
                templateKind={activeExcelSpecTab?.template.kind}
                templateName={activeExcelSpecTab?.name}
                customColumns={activeExcelSpecSchema.customColumns}
                columnOrder={activeExcelSpecSchema.columnOrder}
                onChangeColumnOrder={(nextOrder) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    setColumnOrder(nextOrder);
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) => ({
                      ...s,
                      columnOrder: [...nextOrder],
                    }));
                  }
                }}
                columnTitles={activeExcelSpecSchema.columnTitles}
                onRenameColumn={(colKey, newTitle) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    return handleRenameColumn(colKey, newTitle);
                  }
                  let renameErr: string | undefined;
                  updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) => {
                    const res = mutateSchemaRenameColumn(s, colKey, newTitle);
                    renameErr = res.error;
                    return res.schema;
                  });
                  return renameErr;
                }}
                hiddenColumns={activeExcelSpecSchema.hiddenColumns}
                onDeleteAnyColumn={(colKey, isCustom, customId) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    handleDeleteAnyExcelColumn(colKey, isCustom, customId);
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) =>
                      mutateSchemaDeleteAnyColumn(s, colKey, isCustom, customId)
                    );
                  }
                }}
                onRestoreHiddenColumn={(colKey) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    handleRestoreHiddenColumn(colKey);
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) =>
                      mutateSchemaRestoreHiddenColumn(s, colKey)
                    );
                  }
                }}
                onRestoreAllColumns={() => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    handleRestoreAllColumns();
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) =>
                      mutateSchemaRestoreAllColumns(s)
                    );
                  }
                }}
                onAddCustomColumn={(rawName, rawType) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    return handleAddCustomColumn(rawName, rawType);
                  }
                  let addErr: string | undefined;
                  updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) => {
                    const res = mutateSchemaAddCustomColumn(s, rawName, rawType);
                    addErr = res.error;
                    return res.schema;
                  });
                  return addErr;
                }}
                onRenameCustomColumn={(colId, rawName) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    return handleRenameCustomColumn(colId, rawName);
                  }
                  let renameErr: string | undefined;
                  updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) => {
                    const res = mutateSchemaRenameColumn(s, colId, rawName);
                    renameErr = res.error;
                    return res.schema;
                  });
                  return renameErr;
                }}
                onChangeCustomColumnType={(colId, rawType) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    handleChangeCustomColumnType(colId, rawType);
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) =>
                      mutateSchemaChangeCustomColumnType(s, colId, rawType)
                    );
                  }
                }}
                onDeleteCustomColumn={(colId) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    handleDeleteCustomColumn(colId);
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) =>
                      mutateSchemaDeleteCustomColumn(s, colId)
                    );
                  }
                }}
                templateTargets={excelTemplateTargets}
                selectedTargetId={resolvedExcelSpecTargetId}
                onSelectTargetId={(nextId) => setExcelSpecTargetId(nextId)}
                activeSubsection={excelHubSubsection}
                onSelectSubsection={setExcelHubSubsection}
                onOpenProgramCustomizer={() => setProgramCustomizerOpen(true)}
                excelStyleConfig={
                  resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID
                    ? excelStyleConfig
                    : activeExcelSpecSchema.excelStyle
                }
                excelFilename={activeExcelSpecSchema.excelFilename}
                columnWidths={activeExcelSpecSchema.columnWidths || {}}
                onChangeColumnWidth={(colKey, width) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    setColumnWidths((prev) => {
                      const next = { ...prev };
                      if (width === null || !Number.isFinite(width) || width <= 0) {
                        delete next[colKey];
                      } else {
                        next[colKey] = Math.round(Math.min(80, Math.max(6, width)) * 10) / 10;
                      }
                      return next;
                    });
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) =>
                      mutateSchemaColumnWidth(s, colKey, width)
                    );
                  }
                }}
                onUpdateExcelFilename={(rawName) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    const nextName = rawName.trim() ? sanitizeExcelFilename(rawName) : 'متابعة البلاغات.xlsx';
                    setSettings((prev) => ({ ...prev, excelFilename: nextName }));
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) =>
                      mutateSchemaExcelFilename(s, rawName)
                    );
                  }
                }}
                onApplyFormattingBundle={(bundle) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    const updated = applyFormattingBundleToSchema(mainWorkspaceSchema, bundle, {
                      includeStructure: true,
                    });
                    setExcelStyleConfig(updated.excelStyle);
                    saveExcelStyleConfig(updated.excelStyle);
                    if (updated.excelFilename) {
                      setSettings((prev) => ({ ...prev, excelFilename: updated.excelFilename! }));
                    }
                    if (updated.columnWidths) setColumnWidths(updated.columnWidths);
                    if (updated.columnTitles) setColumnTitles(updated.columnTitles);
                    if (updated.columnOrder.length > 0) setColumnOrder(updated.columnOrder);
                    setHiddenColumns(updated.hiddenColumns);
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) =>
                      applyFormattingBundleToSchema(s, bundle, { includeStructure: true })
                    );
                  }
                }}
                onCloneStyleFromTarget={(sourceTargetId) => {
                  const sourceTab = appliedTemplateTabs.find((t) => t.id === sourceTargetId);
                  const sourceSchema = resolveTargetSchema(
                    sourceTargetId,
                    mainWorkspaceSchema,
                    templateSchemasMap,
                    sourceTab
                  );
                  const clonedStyle = { ...sourceSchema.excelStyle };
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    setExcelStyleConfig(clonedStyle);
                    saveExcelStyleConfig(clonedStyle);
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) => ({
                      ...s,
                      excelStyle: clonedStyle,
                    }));
                  }
                }}
                activeAccentColor={appearance.accentColor}
                onChangeExcelStyle={(nextStyle) => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    setExcelStyleConfig(nextStyle);
                    saveExcelStyleConfig(nextStyle);
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) => ({
                      ...s,
                      excelStyle: nextStyle,
                    }));
                  }
                }}
                onResetExcelStyle={() => {
                  if (resolvedExcelSpecTargetId === MAIN_WORKSPACE_TEMPLATE_ID) {
                    const resetCfg = resetExcelStyleConfig();
                    setExcelStyleConfig(resetCfg);
                    setColumnWidths({});
                  } else {
                    updateIsolatedTemplateSchema(resolvedExcelSpecTargetId, (s) => ({
                      ...s,
                      excelStyle: { ...DEFAULT_EXCEL_STYLE_CONFIG },
                      columnWidths: {},
                    }));
                  }
                }}
                analyticsPanels={analyticsPanels}
                onAnalyticsPanelsChange={(nextPanels) => {
                  setAnalyticsPanels(nextPanels);
                  saveAnalyticsPanelsConfig(nextPanels);
                }}
                onCreateAiTemplate={handleApplySharedTemplate}
                onOpenComprehensiveAnalytics={(tplId) => {
                  if (tplId) {
                    setLastWorkspaceTemplateId(
                      tplId === MAIN_WORKSPACE_TEMPLATE_ID ? 'workspace_main' : tplId
                    );
                  }
                  setActiveTab('analytics');
                }}
              />
            </motion.div>
          )}

          {activeTab === 'profile' && (
            <motion.div
              key="tab-profile"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <ProfileView
                operatorProfile={operatorProfile}
                reportsCount={reports.length}
                onUpdateProfile={(nextProfile) => {
                  setOperatorProfile(nextProfile);
                  operatorProfileRef.current = nextProfile;
                  saveOperatorProfile(nextProfile);
                  void ensureOperatorSessionToken({
                    forceRefresh: true,
                    operatorPhone: nextProfile.phone,
                    operatorName: nextProfile.name,
                    // Manual profile update/save: allowed to break the
                    // post-403 session cooldown (user just acted).
                    bypassCooldown: true,
                  });
                }}
                onWorkspaceRestored={handleWorkspaceRestored}
              />
            </motion.div>
          )}

          {(activeTab === 'posts' || activeTab === 'chat' || activeTab === 'notes') && (
            <motion.div
              key={`tab-community-${communityRefreshKey}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <Suspense fallback={<LazyViewFallback label="community" />}>
                <PostsFeedView
                  operatorProfile={operatorProfile}
                  isOwner={isDashboardOwnerVerified}
                  section={
                    activeTab === 'chat'
                      ? 'chat'
                      : activeTab === 'notes'
                        ? 'notes'
                        : communitySection
                  }
                  onSectionChange={(next) => {
                    communitySectionRef.current = next;
                    setCommunitySection(next);
                    setActiveTab('posts');
                    if (next === 'posts') setUnreadPostsCount(0);
                  }}
                  onPostsSeen={handleCommunityPostsSeen}
                  unreadChatCount={unreadChatCount}
                  onUnreadChatChange={setUnreadChatCount}
                  onOpenSudoku={() => setSudokuModalOpen(true)}
                />
              </Suspense>
            </motion.div>
          )}

          {appliedTemplateTabs.some((t) => t.id === activeTab) && (() => {
            const activeTplTab = appliedTemplateTabs.find((t) => t.id === activeTab)!;
            const activeTplSchema = resolveTargetSchema(
              activeTplTab.id,
              mainWorkspaceSchema,
              templateSchemasMap,
              activeTplTab
            );
            return (
              <motion.div
                key={`tab-tpl-${activeTab}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <ActiveTemplateInspectionView
                  templateTab={activeTplTab}
                  templateSchema={activeTplSchema}
                  onUpdateTemplateSchema={(updater) => {
                    updateIsolatedTemplateSchema(activeTplTab.id, updater);
                    void sendTelemetryAction({
                      actionType: 'TEMPLATE_EDIT',
                      actionSummary: `تعديل هيكل وأعمدة قالب "${activeTplTab.name}"`,
                      operatorName: operatorProfileRef.current.name.trim() || undefined,
                      operatorPhone: operatorProfileRef.current.phone.trim() || undefined,
                      changes: { templateId: activeTplTab.id, templateName: activeTplTab.name },
                    });
                  }}
                  alertSettings={settings}
                  operatorProfile={operatorProfile}
                  isDarkMode={isDarkMode}
                  isOnline={isOnline}
                  lowSpecMode={appearance.lowSpecMode}
                  activeAccentColor={appearance.accentColor}
                  onOpenUserRegistration={() => setUserRegModalOpen(true)}
                  onNotify={(type, message) => setDriveBackupToast({ type, message })}
                  isPinnedPrimary={pinnedPrimaryTabId === activeTplTab.id}
                  onTogglePinPrimary={() => {
                    const nextPin =
                      pinnedPrimaryTabId === activeTplTab.id ? 'workspace' : activeTplTab.id;
                    setPinnedPrimaryTabId(nextPin);
                    setDriveBackupToast({
                      type: 'success',
                      message:
                        nextPin === activeTplTab.id
                          ? language === 'en'
                            ? `Pinned "${activeTplTab.name}" as your primary startup board.`
                            : `تم تثبيت «${activeTplTab.name}» كواجهة رئيسية عند فتح التطبيق.`
                          : language === 'en'
                          ? 'Restored Reports Board as primary startup view.'
                          : 'تمت استعادة «لوحة البلاغات» كواجهة رئيسية افتراضية.',
                    });
                  }}
                  onRemoveTab={(id) => {
                    const removedTab = appliedTemplateTabsRef.current.find((p) => p.id === id);
                    // شاهد حذف دائم: لا يرجع القالب من IDB أو مزامنة أقدم
                    addTombstone(DELETED_TEMPLATE_TABS_KEY, id, removedTab?.name);
                    const nextTabs = appliedTemplateTabsRef.current.filter((p) => p.id !== id);
                    appliedTemplateTabsRef.current = nextTabs;
                    try {
                      localStorage.setItem(
                        'balaghat_applied_template_tabs_v1',
                        JSON.stringify(nextTabs)
                      );
                    } catch {}
                    void saveIdbValue(IDB_CUSTOM_TEMPLATES_KEY, nextTabs);
                    setAppliedTemplateTabs(nextTabs);
                    setTemplateSchemasMap((prevMap) => {
                      const next = { ...prevMap };
                      delete next[id];
                      return next;
                    });
                    if (pinnedPrimaryTabId === id) setPinnedPrimaryTabId('workspace');
                    if (excelSpecTargetId === id) setExcelSpecTargetId(MAIN_WORKSPACE_TEMPLATE_ID);
                    if (excelStyleTargetId === id) setExcelStyleTargetId('main_workspace');
                    if (nextTabs.length === 0) setIsDefaultWorkspaceHidden(false);
                    setActiveTab(nextTabs.length > 0 && isDefaultWorkspaceHidden ? nextTabs[0].id : 'workspace');
                  }}
                  onSwitchToWorkspace={() => {
                    setIsDefaultWorkspaceHidden(false);
                    setActiveTab('workspace');
                  }}
                />
              </motion.div>
            );
          })()}
        </AnimatePresence>
      </main>

      <OneDriveSettingsModal
        isOpen={settingsOpen}
        settings={settings}
        reports={reports}
        backupBusy={backupBusy}
        onRestoreAutoBackup={handleRestoreAutoBackup}
        operatorProfile={operatorProfile}
        onOpenUserRegistration={() => setUserRegModalOpen(true)}
        onOpenSplashScreen={() => setSplashWelcomeGuideOpen(true)}
        isAppLockEnabled={appLockEnabled}
        onOpenAppLockSettings={() => setAppLockModalOpen(true)}
        desktopBgSettings={desktopBgSettings}
        onSaveDesktopBgSettings={(nextBg) => {
          const savedBg = saveDesktopBackgroundSettings({
            ...nextBg,
            lowSpecMode: Boolean(appearance.lowSpecMode),
          });
          setDesktopBgSettings(savedBg);
        }}
        androidBgSettings={androidBgSettings}
        onSaveAndroidBgSettings={(nextAndroidBg) => {
          const savedAndroid = saveAndroidBackgroundSettings({
            ...nextAndroidBg,
            lowSpecMode: Boolean(appearance.lowSpecMode),
          });
          setAndroidBgSettings(savedAndroid);
        }}
        onOpenComposio={() => {
          setSettingsOpen(false);
          setComposioModalOpen(true);
        }}
        isDashboardAuthenticated={isDashboardOwnerVerified}
        dashboardSessionEmail={dashboardSessionMeta.email}
        onOpenDashboardLogin={() => {
          if (isDashboardOwnerVerified) {
            syncDashboardLocationBar(true);
            setIsDashboardView(true);
          } else {
            setDashboardLoginModalOpen(true);
          }
        }}
        onLogoutDashboard={async () => {
          await logoutDashboardServerSession();
          setIsDashboardOwnerVerified(false);
          setDashboardSessionMeta({ email: null, expiresAt: null });
          setDriveBackupToast({
            type: 'info',
            message:
              language === 'en'
                ? 'Signed out of Dashboard session.'
                : 'تم تسجيل الخروج من جلسة الداشبورد بنجاح.',
          });
        }}
        onClose={() => setSettingsOpen(false)}
        onBack={() => {
          setSettingsOpen(false);
          setAppearanceModalInitialTab('tools');
          setAppearanceModalOpen(true);
        }}
        onSave={(next) => {
          setSettings(next);
          setOsPushPermission(getBrowserNotificationPermission());
          const storedProfile = loadOperatorProfile();
          const opName = (storedProfile.name || operatorProfileRef.current.name || '').trim();
          const opPhone = (storedProfile.phone || operatorProfileRef.current.phone || '').trim();
          const settingsEntry = createActivityEntry({
            action: 'update',
            operatorName: opName || undefined,
            operatorPhone: opPhone || undefined,
            summary: `تحديث إعدادات النظام والتنبيهات والنسخ الاحتياطي (ملف التصدير: ${next.excelFilename}، حد التأخير: ${next.maxDelayMinutesThreshold} د)`,
          });
          logActivity(settingsEntry, { skipRemoteTelemetry: true });
          enqueueAndSyncAction({
            actionType: 'SETTINGS_CHANGE',
            summary: settingsEntry.summary,
            description: `قام المستخدم (${opName || 'مستخدم_عام'}) بتحديث إعدادات النظام (اسم ملف الإكسيل: ${next.excelFilename}، سقف التأخير: ${next.maxDelayMinutesThreshold} دقيقة، التنبيهات: ${next.alertsEnabled ? 'مفعلة' : 'معطلة'})`,
            activityLog: settingsEntry,
            overrideUsername: opName || undefined,
            overridePhone: opPhone || undefined,
            metadata: {
              excelFilename: next.excelFilename,
              maxDelayMinutesThreshold: next.maxDelayMinutesThreshold,
              alertsEnabled: next.alertsEnabled,
              autoBackupEnabled: next.autoBackupEnabled,
            },
          });
        }}
        onRunBackupNow={(draftSettings) => executeBackupWorkflow(draftSettings, true)}
        onDownloadSqliteBackup={() => {
          const defaultFilename = buildAutoBackupFilename(getTodayISO(), 'sql');
          setPendingSaveFileRequest({
            title: 'حفظ نسخة قاعدة بيانات SQLite (.sql)',
            defaultFilename,
            extension: 'sql',
            onConfirm: (finalFilename) => {
              const sql = buildSQLiteBackupSql(
                reports,
                customColumns,
                settings,
                activityLogs
              );
              const blob = new Blob([sql], { type: 'application/sql;charset=utf-8' });
              triggerBlobDownload(blob, finalFilename);
            },
          });
        }}
        onSendTestBrowserNotification={(_draftSettings, payload) => {
          const outcome = dispatchBrowserDailySummaryNotification(
            payload,
            (clickedPayload) =>
              openDailySummaryTarget(
                clickedPayload.focus,
                clickedPayload.stats.monthYear
              )
          );
          if (outcome.sent) {
            return {
              sent: true,
              message: `تم إرسال إشعار المتصفح بنجاح (المسجلة اليوم: ${payload.stats.todayCount} · المتأخرة: ${payload.stats.totalDelayedCount}).`,
            };
          }
          if (outcome.reason === 'denied') {
            return {
              sent: false,
              message: 'تم رفض إذن الإشعارات في المتصفح — يمكنك فتح الرابط المباشر أعلاه لعرض البلاغات.',
            };
          }
          if (outcome.reason === 'unsupported') {
            return {
              sent: false,
              message: 'المتصفح الحالي لا يدعم إشعارات الويب — استخدم الرابط المباشر أعلاه للوصول للبلاغات.',
            };
          }
          return {
            sent: false,
            message: 'يرجى السماح بإشعارات المتصفح عند ظهور طلب الإذن ثم المحاولة مرة أخرى.',
          };
        }}
        onOpenDailySummaryTarget={(focus, monthYear) =>
          openDailySummaryTarget(focus, monthYear)
        }
        onSendTestExceededPushNotification={async (draftSettings) => {
          const threshold = draftSettings.maxDelayMinutesThreshold || 15;
          const targetReport =
            [...reports]
              .reverse()
              .find((r) => (Number(r.assignmentDelayMinutes) || 0) > threshold) ||
            reports[0];
          if (!targetReport) {
            return {
              sent: false,
              message: 'لا توجد بلاغات مسجلة لإرسال إشعار تجريبي لها.',
            };
          }
          const payload = buildExceededReportPushPayload(
            {
              ...targetReport,
              assignmentDelayMinutes: Math.max(
                threshold + 5,
                Number(targetReport.assignmentDelayMinutes) || 0
              ),
            },
            threshold
          );
          const outcome = await dispatchExceededReportPushNotification(
            payload,
            (clicked) =>
              openReportDirectlyRef.current(
                clicked.reportId,
                clicked.workOrder,
                clicked.monthYear
              )
          );
          setOsPushPermission(getBrowserNotificationPermission());
          if (outcome.sent) {
            return {
              sent: true,
              message: `تم إرسال إشعار نظام التشغيل للبلاغ ${targetReport.workOrder} — عند الضغط عليه سيُفتح البلاغ مباشرة.`,
            };
          }
          if (outcome.reason === 'denied') {
            return {
              sent: false,
              message: 'إذن إشعارات نظام التشغيل محظور في المتصفح؛ يمكنك فتح البلاغ مباشرة من الزر المجاور.',
            };
          }
          if (outcome.reason === 'unsupported') {
            return {
              sent: false,
              message: 'هذا المتصفح لا يدعم إشعارات النظام.',
            };
          }
          return {
            sent: false,
            message: 'يرجى الموافقة على إذن الإشعارات عند ظهوره في المتصفح ثم المحاولة مرة أخرى.',
          };
        }}
        onOpenReportDirectly={(reportId, workOrder, monthYear) => {
          openReportDirectly(reportId, workOrder, monthYear);
        }}
        onSendTestEmailSummary={async (draftSettings) => {
          const res = await sendEmailSummaryNotification(
            reports,
            draftSettings.maxDelayMinutesThreshold || 15,
            draftSettings.emailSummaryRecipient || ''
          );
          if (res.sent) {
            setSettings((prev) => ({
              ...prev,
              lastEmailSummaryDate: new Date().toLocaleString(),
            }));
          }
          return res;
        }}
      />

      {whatsAppImportOpen && (
        <Suspense fallback={null}>
          <WhatsAppImportModal
            isOpen={whatsAppImportOpen}
            isEn={language === 'en'}
            operatorName={operatorProfile.name}
            operatorPhone={operatorProfile.phone}
            onClose={() => setWhatsAppImportOpen(false)}
            onImport={handleWhatsAppImport}
          />
        </Suspense>
      )}

      <ExcelImportReviewModal
        templateKind={isMainFlowmeterMode ? 'flowmeter' : 'reports'}
        isOpen={Boolean(pendingImportReview)}
        fileName={pendingImportReview?.fileName || ''}
        reviewRows={pendingImportReview?.reviewRows || []}
        newCustomColumns={pendingImportReview?.newCustomColumns || []}
        maxDelayThreshold={settings.maxDelayMinutesThreshold || 15}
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
              `مدة التسجيل & للإسناد (${pendingDelaySubmission.delayMinutes} دقيقة) تجاوزت ${pendingDelaySubmission.threshold} دقيقة — يجب كتابة المبرر (مشكلة الإسناد) قبل الحفظ.`,
            ]);
          }
          setPendingDelaySubmission(null);
        }}
      />

      <WhatsAppShareModal
        templateKind={isMainFlowmeterMode ? 'flowmeter' : 'reports'}
        isOpen={whatsAppModalOpen}
        shareIntent={shareModalIntent}
        shareExportFormat={shareExportFormat}
        onShareExportFormatChange={handleShareExportFormatChange}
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
        excelFilename={shareExcelFilename}
        recipientPhone={whatsAppPhone}
        messageText={whatsAppMessage}
        initialNotice={whatsAppNotice}
        isElectron={isElectronEnvironment()}
        canWebShareFiles={supportsWebFileShare(shareExcelFilename)}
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
        onRequestSaveFile={setPendingSaveFileRequest}
        onDeleteLogs={handleDeleteActivityLogs}
        onNotify={(type, message) => setDriveBackupToast({ type, message })}
        onFocusReport={(reportId) => {
          const target = reports.find((r) => r.id === reportId);
          if (target) {
            setSelectedMonth(target.monthYear);
            setSearchQuery(target.workOrder);
            setActiveTab('workspace');
            setActivityLogOpen(false);
            setAppearanceModalOpen(false);
          }
        }}
      />

      <SyncStatusModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        isOnline={isOnline}
        isSyncing={isSyncFlushing || Boolean(outboxStatus?.isSyncing)}
        pending={outboxStatus ? outboxStatus.pendingCount : syncQueue.length}
        pendingBytes={syncModalOpen ? (() => { try { return JSON.stringify(syncQueue).length; } catch { return 0; } })() : 0}
        lastError={outboxStatus?.lastError || syncIssueMessage}
        localReportCount={reports.length}
        telemetryPendingCount={outboxStatus?.counts.telemetry ?? 0}
        channelBreakdown={
          outboxStatus
            ? {
                syncQueue: outboxStatus.counts.syncQueue,
                posts: outboxStatus.counts.posts,
                chat: outboxStatus.counts.chat,
                comments: outboxStatus.counts.comments,
                notesPending: outboxStatus.counts.notesPending,
                snapshotDirty: outboxStatus.counts.snapshotDirty,
              }
            : undefined
        }
        unsyncedItems={syncQueue.slice(-5).map((item, idx) => {
          const rec = item as unknown as Record<string, unknown>;
          const wo = String(rec.workOrder || (rec.report as Record<string, unknown> | undefined)?.workOrder || '').trim();
          const summary = String(rec.description || rec.actionSummary || rec.action || 'تغيير معلق').trim();
          const label = wo && wo !== '—' ? `${wo} · ${summary}` : summary;
          const id = String(rec.id || `${wo || 'item'}-${idx}`);
          const reason = rec.lastError ? String(rec.lastError) : undefined;
          return { id, label, reason };
        })}
        onSyncAll={async () => { await runOrderedReconnectSyncRef.current(); }}
      />

      <AppearanceModal
        isOpen={appearanceModalOpen}
        appearance={appearance}
        isDarkMode={isDarkMode}
        initialTab={appearanceModalInitialTab}
        autoLowSpecEvaluation={autoLowSpecEvaluation}
        onSelectPreset={(presetId) => {
          selectPreset(presetId);
          setHasManualThemeOverride(true);
        }}
        onUpdateAppearance={(patch) => updateAppearance(patch)}
        onToggleLightDark={() => {
          toggleLightDark();
          setHasManualThemeOverride(true);
        }}
        onReset={() => {
          resetAppearance();
        }}
        onResetThemeToSystem={handleResetThemeToSystem}
        onClose={() => setAppearanceModalOpen(false)}
        onNotify={(message) => setDriveBackupToast({ type: 'success', message })}
        onOpenExcelStyle={() => setExcelStyleModalOpen(true)}
        onOpenExcelSubsection={(sub) => {
          setExcelHubSubsection(sub);
          setActiveTab('excel');
        }}
        onOpenAlertsBackupSettings={() => setSettingsOpen(true)}
        onOpenComposio={() => setComposioModalOpen(true)}
        onOpenDataProtection={() => setAppLockModalOpen(true)}
        onLockAppNow={() => {
          activeCryptoKeyRef.current = null;
          setReports([]);
          setIsAppLocked(true);
        }}
        onOpenActivityLog={() => setActivityLogOpen(true)}
        onOpenDashboardLogin={() => {
          if (isDashboardOwnerVerified) {
            setAppearanceModalOpen(false);
            syncDashboardLocationBar(true);
            setIsDashboardView(true);
          } else {
            setDashboardLoginModalOpen(true);
          }
        }}
        isDashboardOwnerVerified={isDashboardOwnerVerified}
        dashboardOwnerEmail={dashboardSessionMeta.email || ''}
        isAppLockEnabled={appLockEnabled}
        activityLogsCount={activityLogs.length}
      />

      <SudokuGameModal
        isOpen={sudokuModalOpen}
        onClose={() => setSudokuModalOpen(false)}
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
        onAddColumn={handleAddCustomColumn}
        onRenameColumn={handleRenameCustomColumn}
        onChangeColumnType={handleChangeCustomColumnType}
        onDeleteColumn={handleDeleteCustomColumn}
        onToggleHideCoreColumn={(colKey) => {
          if (hiddenColumns.includes(colKey)) {
            handleRestoreHiddenColumn(colKey);
          } else {
            handleDeleteAnyExcelColumn(colKey, false);
          }
        }}
        onRestoreAllColumns={handleRestoreAllColumns}
      />

      {deleteContractorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-fadeIn">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-red-600" />
                {language === 'en' ? 'Delete reports by contractor' : 'حذف البلاغات حسب المقاول'}
              </h3>
              <button
                type="button"
                onClick={() => setDeleteContractorModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {language === 'en'
                ? 'Choose a contractor to permanently delete all of their reports from this app and sync the change to the cloud.'
                : 'اختر المقاول لحذف جميع بلاغاته نهائيًا من التطبيق ومزامنة التغيير مع السحابة.'}
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {language === 'en' ? 'Contractor whose reports will be deleted' : 'المقاول المطلوب حذف بلاغاته'}
                </label>
                <select
                  value={selectedContractorToDelete}
                  onChange={(e) => setSelectedContractorToDelete(e.target.value)}
                  dir="auto"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                >
                  <option value="">{language === 'en' ? '-- Select a contractor --' : '-- اختر المقاول --'}</option>
                  {Array.from(new Set(reports.map((r) => r.contractor).filter(Boolean))).map((c) => (
                    <option key={c} value={c}>
                      {c} ({reports.filter((r) => r.contractor === c).length} {language === 'en' ? 'reports' : 'بلاغ'})
                    </option>
                  ))}
                </select>
              </div>

              {selectedContractorToDelete && (
                <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3 text-xs text-red-800 dark:text-red-200 space-y-2">
                  <p className="font-bold">{language === 'en' ? 'Important warning:' : 'تحذير مهم:'}</p>
                  <p>
                    {language === 'en' ? 'Permanently delete all reports for contractor ' : 'سيتم حذف جميع بلاغات المقاول «'}
                    <span dir="auto">{selectedContractorToDelete}</span>
                    {language === 'en' ? ' (' : '» وعددها '}
                    {reports.filter((r) => r.contractor === selectedContractorToDelete).length}
                    {language === 'en' ? ')? This action cannot be undone.' : ' بلاغًا. لا يمكن التراجع عن هذا الإجراء بعد تنفيذه.'}
                  </p>
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteContractorModalOpen(false)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {language === 'en' ? 'Cancel' : 'إلغاء'}
              </button>
              <button
                type="button"
                disabled={!selectedContractorToDelete}
                onClick={handleDeleteByContractor}
                className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-xs font-bold disabled:opacity-50 transition-colors shadow-sm"
              >
                {language === 'en' ? 'Confirm permanent deletion' : 'تأكيد الحذف النهائي'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
      <UserRegistrationModal
        isOpen={userRegModalOpen}
        profile={operatorProfile}
        isFirstTime={
          !operatorProfile.hasCompletedOnboarding ||
          !operatorProfile.name.trim() ||
          !operatorProfile.phone.trim()
        }
        onRestoreFromDashboard={handleWorkspaceRestored}
        onSave={(nextProfile) => {
          setOperatorProfile(nextProfile);
          operatorProfileRef.current = nextProfile;
          saveOperatorProfile(nextProfile);
          const cleanName = nextProfile.name.trim();
          const cleanPhone = nextProfile.phone.trim();
          if (cleanName) {
            initialLoginSyncedRef.current = true;
            initialLoginBackupSentRef.current = true;
            const loginEntry = createActivityEntry({
              action: 'update',
              operatorName: cleanName,
              operatorPhone: cleanPhone || undefined,
              summary: `تسجيل دخول / تحديث بيانات المستخدم (${cleanName})`,
            });
            logActivity(loginEntry, { skipRemoteTelemetry: true });
            if (hasCachedOperatorToken()) {
              enqueueAndSyncAction({
                actionType: 'LOGIN',
                summary: loginEntry.summary,
                description: `قام المستخدم (${cleanName}) بتسجيل الدخول وتوثيق هويته في النظام`,
                activityLog: loginEntry,
                overrideUsername: cleanName,
                overridePhone: cleanPhone,
              });
              void triggerLoginBackup(cleanName, cleanPhone);
              void runBackgroundAccountDeltaSync(cleanName, cleanPhone);
            }
          }
        }}
        onClose={() => setUserRegModalOpen(false)}
        onSaved={async (nextProfile, credentials) => {
          // Local profile setup may remain offline. When sync is selected,
          // the first device is approved automatically; another device must
          // authenticate with the account password before it is bound.
          if (!credentials) {
            return { ok: true };
          }
          syncCheckedRef.current = true;
          try {
            if (credentials.mode === 'recover') {
              const recovered = await recoverOperatorPassword({
                operatorName: nextProfile.name,
                operatorPhone: nextProfile.phone,
                recoveryCode: credentials.recoveryCode || '',
                newPassword: credentials.password,
              });
              if (!recovered.ok) {
                return { ok: false, error: recovered.error || (language === 'en' ? 'Account recovery failed.' : 'تعذرت استعادة الحساب.') };
              }
              const recoveredLogin = await loginWithCredentials({
                operatorName: nextProfile.name,
                operatorPhone: nextProfile.phone,
                password: credentials.password,
              });
              if (!recoveredLogin.ok) {
                return {
                  ok: false,
                  error: language === 'en'
                    ? 'Password was recovered. Sign in again with the new password.'
                    : 'تمت استعادة كلمة المرور. سجّل الدخول مجدداً بكلمة المرور الجديدة.',
                };
              }
              setSyncNotice(
                language === 'en'
                  ? 'Account recovered and synchronization is active on this device.'
                  : 'تمت استعادة الحساب وتفعيل المزامنة على هذا الجهاز.'
              );
              setCommunityRefreshKey((k) => k + 1);
              void runBackgroundAccountDeltaSync(nextProfile.name, nextProfile.phone);
              return { ok: true };
            }
            const submitted = await requestSyncAccess({
              operatorName: nextProfile.name,
              operatorPhone: nextProfile.phone,
              password: credentials.password,
            });
            if (submitted.status === 'pending') {
              setSyncNotice(
                language === 'en'
                  ? 'Sync request sent to the owner. You can use the app normally; synchronization starts after approval.'
                  : 'تم إرسال طلب المزامنة للمالك. تقدر تستخدم البرنامج عادياً، وتبدأ المزامنة بعد الموافقة.'
              );
              return { ok: true };
            }
            if (submitted.status === 'suspended') {
              setSyncNotice(
                language === 'en'
                  ? 'Synchronization is suspended by the owner. You can keep using the app locally without sync.'
                  : 'المزامنة موقوفة من المالك. تقدر تكمل استخدام البرنامج محلياً بدون مزامنة.'
              );
              return { ok: true };
            }
            const existingAccountNeedsPasswordLogin = submitted.code === 'credential_login_required';
            if (submitted.status !== 'approved' && !existingAccountNeedsPasswordLogin) {
              setSyncNotice(
                submitted.error ||
                  (language === 'en'
                    ? 'Could not send the sync request. You can retry from your profile; the app works normally without sync.'
                    : 'تعذر إرسال طلب المزامنة. تقدر تعيد المحاولة من بياناتك، والبرنامج يعمل عادياً بدون مزامنة.')
              );
              return { ok: true };
            }
            const login = await loginWithCredentials({
              operatorName: nextProfile.name,
              operatorPhone: nextProfile.phone,
              password: credentials.password,
            });
            if (login.ok) {
              setSyncNotice(
                language === 'en'
                  ? 'Synchronization is active on this device.'
                  : 'المزامنة مفعّلة على هذا الجهاز.'
              );
              setCommunityRefreshKey((k) => k + 1);
              void runBackgroundAccountDeltaSync(nextProfile.name, nextProfile.phone);
              return { ok: true };
            }
            if (login.code === 'password_change_required') {
              setPasswordGateMode('change');
              return { ok: true };
            }
            return { ok: false, error: login.error || (language === 'en' ? 'Could not activate synchronization.' : 'تعذر تفعيل المزامنة.') };
          } catch {
            setSyncNotice(
              language === 'en'
                ? 'Could not reach the server for the sync request. The app works normally without sync.'
                : 'تعذر الوصول للخادم لإرسال طلب المزامنة. البرنامج يعمل عادياً بدون مزامنة.'
            );
            return { ok: true };
          }
        }}
      />
      {syncNotice && !isDashboardView && !userRegModalOpen && (
        <div
          role="status"
          data-testid="sync-notice"
          className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:max-w-md z-[110] rounded-2xl border border-sky-500/30 bg-sky-50 dark:bg-slate-900 px-4 py-3 shadow-2xl flex items-start gap-3"
        >
          <p className="flex-1 text-xs leading-relaxed text-slate-800 dark:text-slate-100">{syncNotice}</p>
          <button
            type="button"
            data-testid="sync-notice-close-btn"
            onClick={() => setSyncNotice(null)}
            className="min-h-[32px] rounded-lg px-2 text-xs font-bold text-sky-700 dark:text-sky-300 cursor-pointer"
          >
            {language === 'en' ? 'OK' : 'تمام'}
          </button>
        </div>
      )}
      {passwordGateMode && !isDashboardView && !userRegModalOpen && (
        <OperatorPasswordGate
          operatorName={operatorProfile.name}
          operatorPhone={operatorProfile.phone}
          initialMode={passwordGateMode}
          onDone={() => {
            clearOperatorPasswordGateRequest();
            setPasswordGateMode(null);
            setCommunityRefreshKey((k) => k + 1);
          }}
          onSkip={() => {
            syncPromptDismissedRef.current = true;
            clearOperatorPasswordGateRequest();
            setPasswordGateMode(null);
          }}
        />
      )}

      <WelcomeSplashScreenModal
        isOpen={splashWelcomeGuideOpen}
        profile={operatorProfile}
        isFirstTime={false}
        onSave={(nextProfile) => {
          setOperatorProfile(nextProfile);
          operatorProfileRef.current = nextProfile;
          saveOperatorProfile(nextProfile);
          void ensureOperatorSessionToken({
            forceRefresh: true,
            operatorPhone: nextProfile.phone,
            operatorName: nextProfile.name,
            // Manual profile update/save: allowed to break the
            // post-403 session cooldown (user just acted).
            bypassCooldown: true,
          });
          const cleanName = nextProfile.name.trim();
          const cleanPhone = nextProfile.phone.trim();
          if (cleanName) {
            initialLoginSyncedRef.current = true;
            initialLoginBackupSentRef.current = true;
            const loginEntry = createActivityEntry({
              action: 'update',
              operatorName: cleanName,
              operatorPhone: cleanPhone || undefined,
              summary: `تسجيل دخول المستخدم (${cleanName})`,
            });
            logActivity(loginEntry, { skipRemoteTelemetry: true });
            enqueueAndSyncAction({
              actionType: 'LOGIN',
              summary: loginEntry.summary,
              description: `قام المستخدم (${cleanName}) بتسجيل الدخول عبر شاشة الترحيب`,
              activityLog: loginEntry,
              overrideUsername: cleanName,
              overridePhone: cleanPhone,
            });
            void triggerLoginBackup(cleanName, cleanPhone);
            void runBackgroundAccountDeltaSync(cleanName, cleanPhone);
          }
        }}
        onClose={() => setSplashWelcomeGuideOpen(false)}
      />

      <AppUpdateModal
        isOpen={updateModalOpen}
        updateInfo={updateCheckResult}
        isChecking={updateChecking}
        onClose={() => setUpdateModalOpen(false)}
        onCheckAgain={() =>
          runVersionUpdateCheck(false, true, { silentBackground: false })
        }
        onRunInAppUpdate={handleInstallInAppUpdate}
        onCancelInAppUpdate={() => {
          updateAbortControllerRef.current?.abort();
          setInAppUpdating(false);
        }}
        updatingInApp={inAppUpdating}
        updateProgress={inAppUpdateProgress}
        updateError={inAppUpdateError}
      />

      <ExcelStyleCustomizerModal
        isOpen={excelStyleModalOpen}
        config={activeExcelStyleSchema.excelStyle}
        activeAccentColor={appearance.accentColor}
        programName={
          resolvedExcelStyleTargetId === 'main_workspace'
            ? programName
            : activeExcelStyleTab?.name || programName
        }
        excelFilename={activeExcelStyleSchema.excelFilename}
        columnOrder={activeExcelStyleSchema.columnOrder}
        columnTitles={activeExcelStyleSchema.columnTitles}
        hiddenColumns={activeExcelStyleSchema.hiddenColumns}
        columnWidths={activeExcelStyleSchema.columnWidths || {}}
        customColumns={activeExcelStyleSchema.customColumns}
        baseColumns={builtinTemplateColumns(activeExcelStyleTab?.template.kind) ?? undefined}
        analyticsPanels={analyticsPanels}
        appliedTemplates={appliedTemplateTabs.map((t) => ({ id: t.id, name: t.name }))}
        selectedTargetTemplateId={resolvedExcelStyleTargetId}
        onSelectTargetTemplateId={(targetId) => setExcelStyleTargetId(targetId)}
        onUpdateExcelFilename={(rawName) => {
          if (resolvedExcelStyleTargetId === 'main_workspace') {
            const nextName = rawName.trim() ? sanitizeExcelFilename(rawName) : 'متابعة البلاغات.xlsx';
            setSettings((prev) => ({ ...prev, excelFilename: nextName }));
          } else {
            updateIsolatedTemplateSchema(resolvedExcelStyleTargetId, (s) =>
              mutateSchemaExcelFilename(s, rawName)
            );
          }
        }}
        onApplyFormattingBundle={(bundle) => {
          if (resolvedExcelStyleTargetId === 'main_workspace') {
            const updated = applyFormattingBundleToSchema(mainWorkspaceSchema, bundle, {
              includeStructure: true,
            });
            setExcelStyleConfig(updated.excelStyle);
            saveExcelStyleConfig(updated.excelStyle);
            if (updated.excelFilename) {
              setSettings((prev) => ({ ...prev, excelFilename: updated.excelFilename! }));
            }
            if (updated.columnWidths) setColumnWidths(updated.columnWidths);
            if (updated.columnTitles) setColumnTitles(updated.columnTitles);
            if (updated.columnOrder.length > 0) setColumnOrder(updated.columnOrder);
            setHiddenColumns(updated.hiddenColumns);
          } else {
            updateIsolatedTemplateSchema(resolvedExcelStyleTargetId, (s) =>
              applyFormattingBundleToSchema(s, bundle, { includeStructure: true })
            );
          }
        }}
        onChange={(nextStyle) => {
          if (resolvedExcelStyleTargetId === 'main_workspace') {
            setExcelStyleConfig(nextStyle);
            saveExcelStyleConfig(nextStyle);
          } else {
            updateIsolatedTemplateSchema(resolvedExcelStyleTargetId, (s) => ({
              ...s,
              excelStyle: nextStyle,
            }));
          }
        }}
        onReset={() => {
          if (resolvedExcelStyleTargetId === 'main_workspace') {
            const resetConfig = resetExcelStyleConfig();
            setExcelStyleConfig(resetConfig);
          } else {
            updateIsolatedTemplateSchema(resolvedExcelStyleTargetId, (s) => ({
              ...s,
              excelStyle: { ...DEFAULT_EXCEL_STYLE_CONFIG },
            }));
          }
        }}
        onClose={() => setExcelStyleModalOpen(false)}
      />

      <ProgramCustomizerModal
        isOpen={programCustomizerOpen}
        programName={programName}
        columnTitles={columnTitles}
        customColumns={customColumns}
        excelStyle={excelStyleConfig}
        analyticsPanels={analyticsPanels}
        hasTemplateTabs={appliedTemplateTabs.length > 0}
        isDefaultWorkspaceHidden={isDefaultWorkspaceHidden}
        onToggleDefaultWorkspaceHidden={(hide) => {
          if (hide && appliedTemplateTabs.length === 0) return;
          setIsDefaultWorkspaceHidden(hide);
          if (hide && activeTab === 'workspace' && appliedTemplateTabs.length > 0) {
            const target =
              pinnedPrimaryTabId !== 'workspace' &&
              appliedTemplateTabs.some((t) => t.id === pinnedPrimaryTabId)
                ? pinnedPrimaryTabId
                : appliedTemplateTabs[0].id;
            setActiveTab(target);
          } else if (!hide) {
            setActiveTab('workspace');
          }
        }}
        pinnedPrimaryTabId={pinnedPrimaryTabId}
        onPinPrimaryTab={(tabId) => setPinnedPrimaryTabId(tabId)}
        onSaveProgramConfig={({ programName: nextName, columnTitles: nextTitles }) => {
          const cleanName =
            nextName.trim() ||
            (language === 'en' ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR);
          const mergedTitles =
            Object.keys(nextTitles).length === 0
              ? {}
              : { ...columnTitlesRef.current, ...nextTitles };

          const isMainDefaultName =
            cleanName === DEFAULT_PROGRAM_NAME_AR ||
            cleanName === DEFAULT_PROGRAM_NAME_EN ||
            cleanName === FIXED_SYSTEM_BRAND_AR ||
            cleanName === FIXED_SYSTEM_BRAND_EN;

          if (isMainDefaultName) {
            setProgramName(cleanName);
            setStoredProgramName(cleanName);
            setColumnTitles(mergedTitles);
            setStoredColumnTitles(mergedTitles);
            setDriveBackupToast({
              type: 'success',
              message:
                language === 'en'
                  ? 'Saved workspace column labels.'
                  : 'تم حفظ تسميات «لوحة البلاغات» بنجاح.',
            });
            return;
          }

          // Isolate custom / domain-preset template into its own side tab & schema without mutating لوحة البلاغات globals
          const generatedAtIso = getDashboardClockNow().toISOString();
          const generatedTpl: PublicSharedTemplate = {
            id: `custom_preset_${cleanName.slice(0, 24)}`,
            name: cleanName,
            description:
              language === 'en'
                ? `Workspace template for ${cleanName}`
                : `قالب مخصص لبيئة ${cleanName}`,
            category: 'custom',
            programName: cleanName,
            columnTitles: nextTitles,
            customColumns: customColumns.map((c) => ({
              id: c.id,
              name: c.name,
              type: c.type ?? 'text',
            })),
            excelStyle: excelStyleConfig,
            analyticsLayout: { panels: analyticsPanels },
            createdByName: operatorProfile.name || (language === 'en' ? 'Local' : 'محلي'),
            createdAt: generatedAtIso,
            updatedAt: generatedAtIso,
            isActive: true,
            trialsCount: 1,
          };
          const { tabs, targetTabId } = upsertAppliedTemplateTab(
            appliedTemplateTabsRef.current,
            generatedTpl
          );
          clearTombstone(DELETED_TEMPLATE_TABS_KEY, targetTabId);
          appliedTemplateTabsRef.current = tabs;
          setAppliedTemplateTabs(tabs);
          setTemplateSchemasMap((prevMap) => ({
            ...prevMap,
            [targetTabId]: {
              ...createSchemaFromTemplate(targetTabId, generatedTpl, excelStyleConfig),
              revision: 1,
              updatedAt: generatedTpl.updatedAt || generatedAtIso,
            },
          }));
          setExcelSpecTargetId(targetTabId);
          setActiveTab(targetTabId);

          // Immediately register created template in Dashboard (تتبع القوالب) under operator identity
          void publishUiTemplate({
            name: generatedTpl.name,
            description: generatedTpl.description,
            category: generatedTpl.category,
            programName: generatedTpl.programName,
            columnTitles: generatedTpl.columnTitles,
            customColumns,
            excelStyle: excelStyleConfig,
            analyticsLayout: { panels: analyticsPanels },
          });
          void sendTelemetryAction({
            actionType: 'TEMPLATE_CREATE',
            actionSummary: `إنشاء وإدراج قالب جديد: "${cleanName}"`,
            operatorName: operatorProfileRef.current.name.trim() || undefined,
            operatorPhone: operatorProfileRef.current.phone.trim() || undefined,
            changes: {
              templateId: targetTabId,
              templateName: cleanName,
              programName: cleanName,
              columnTitlesCount: Object.keys(nextTitles).length,
            },
          });

          setDriveBackupToast({
            type: 'success',
            message:
              language === 'en'
                ? `Added "${cleanName}" as a dedicated tab next to Reports Board without altering existing labels.`
                : `تمت إضافة «${cleanName}» كقالب مستقل في الشريط بجانب «لوحة البلاغات» مع الحفاظ التام على لوحة البلاغات دون تغيير.`,
          });
        }}
        onApplySharedTemplate={handleApplySharedTemplate}
        onRestorePreviousTemplate={handleRestorePreviousTemplate}
        onClose={() => setProgramCustomizerOpen(false)}
      />

      <ComposioModal
        isOpen={composioModalOpen}
        onClose={() => setComposioModalOpen(false)}
        reports={reports}
        selectedMonth={selectedMonth}
        thresholdMinutes={settings.maxDelayMinutesThreshold || 15}
        operatorProfile={operatorProfile}
        onNotify={(type, message) => setDriveBackupToast({ type, message })}
      />

      <AppLockModal
        isOpen={isAppLocked || appLockModalOpen}
        mode={isAppLocked ? 'unlock' : 'manage'}
        isLockEnabled={appLockEnabled}
        onUnlock={async (pass) => {
          let fallbackPlain: ReportRecord[] = [];
          try {
            const raw = localStorage.getItem(STORAGE_REPORTS_KEY);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) fallbackPlain = parsed;
            }
          } catch {
            // ignore
          }
          if (fallbackPlain.length === 0) {
            const idbPlain = await loadIdbValue<ReportRecord[]>(IDB_REPORTS_KEY);
            if (Array.isArray(idbPlain)) fallbackPlain = idbPlain;
          }
          const res = await verifyAndUnlockDataLock(pass, fallbackPlain);
          if (!res.ok) return { ok: false, error: res.error };
          activeCryptoKeyRef.current = res.cryptoKey;
          setReports(normalizeReportRecords(res.reports));
          setAppLockEnabled(true);
          setIsAppLocked(false);
          setAppLockModalOpen(false);
          return { ok: true };
        }}
        onEnableLock={async (newPass) => {
          const res = await enableDataLock(newPass, reportsRef.current);
          if (!res.ok) return { ok: false, error: res.error };
          activeCryptoKeyRef.current = res.cryptoKey;
          setAppLockEnabled(true);
          setIsAppLocked(false);
          try {
            localStorage.removeItem(STORAGE_REPORTS_KEY);
          } catch {
            // ignore
          }
          await deleteIdbValue(IDB_REPORTS_KEY);
          setDriveBackupToast({
            type: 'success',
            message: 'تم تفعيل رمز القفل وتشفير البيانات المحلية بخوارزمية AES-256-GCM.',
          });
          return { ok: true };
        }}
        onChangePasscode={async (currPass, newPass) => {
          const res = await changeDataLockPasscode(currPass, newPass, reportsRef.current);
          if (!res.ok) return { ok: false, error: res.error };
          activeCryptoKeyRef.current = res.cryptoKey;
          setAppLockEnabled(true);
          return { ok: true };
        }}
        onDisableLock={async (currPass) => {
          const res = await disableDataLock(currPass, reportsRef.current);
          if (!res.ok) return { ok: false, error: res.error };
          activeCryptoKeyRef.current = null;
          setReports(normalizeReportRecords(res.reports));
          setAppLockEnabled(false);
          setIsAppLocked(false);
          setDriveBackupToast({
            type: 'info',
            message: 'تم إلغاء قفل البيانات وإعادتها للتخزين المحلي الاعتيادي.',
          });
          return { ok: true };
        }}
        onEmergencyWipe={async () => {
          await wipeLockedLocalData();
          activeCryptoKeyRef.current = null;
          setReports([]);
          setAppLockEnabled(false);
          setIsAppLocked(false);
          setAppLockModalOpen(false);
          setDriveBackupToast({
            type: 'info',
            message: 'تم مسح البيانات المحلية المشفّرة وإزالة القفل بنجاح.',
          });
        }}
        onClose={() => {
          if (!isAppLocked) setAppLockModalOpen(false);
        }}
      />

      <BackgroundJobsIndicator />
      <AnimatePresence>
        {driveBackupToast && (
          <motion.div
            key="login-backup-toast"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            role="status"
            data-testid="login-backup-toast"
            className={`fixed bottom-5 left-5 z-50 max-w-md flex items-center gap-3 rounded-xl border px-4 py-3 shadow-xl text-xs font-semibold backdrop-blur-sm ${
              driveBackupToast.type === 'success'
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/95 dark:bg-emerald-950/95 text-emerald-900 dark:text-emerald-100'
                : driveBackupToast.type === 'error'
                ? 'border-red-300 dark:border-red-800 bg-red-50/95 dark:bg-red-950/95 text-red-900 dark:text-red-100'
                : 'border-sky-300 dark:border-sky-800 bg-sky-50/95 dark:bg-sky-950/95 text-sky-900 dark:text-sky-100'
            }`}
          >
            {driveBackupToast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : driveBackupToast.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
            ) : (
              <CloudUpload className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400" />
            )}
            <span className="leading-relaxed" dir="auto">{language === 'en'
              ? (driveBackupToast.type === 'success'
                ? 'Operation completed successfully.'
                : driveBackupToast.type === 'error'
                  ? 'Could not complete the operation.'
                  : 'Operation notice.')
              : driveBackupToast.message}</span>
            <button
              type="button"
              aria-label={language === 'en' ? 'Close backup notice' : 'إغلاق إشعار النسخة الاحتياطية'}
              onClick={() => setDriveBackupToast(null)}
              className="p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}

        {communityToast && (
          <motion.div
            key={communityToast.id}
            data-testid="community-live-toast"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-20 left-4 right-4 sm:left-auto sm:right-6 sm:w-[340px] z-40 rounded-2xl glass-surface border border-sky-300/80 dark:border-sky-700/70 p-3 shadow-xl flex items-start gap-2.5"
          >
            <span className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-300 inline-flex items-center justify-center shrink-0">
              {communityToast.kind === 'message' ? (
                <MessageSquare className="w-4 h-4" />
              ) : (
                <StickyNote className="w-4 h-4" />
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveTab(communityToast.targetTab);
                if (communityToast.targetTab === 'posts') setUnreadPostsCount(0);
                setCommunityToast(null);
              }}
              className="flex-1 text-start min-w-0 cursor-pointer"
            >
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate" dir="auto">
                {communityToast.title}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate" dir="auto">
                {communityToast.body}
              </p>
            </button>
            <button
              type="button"
              aria-label={language === 'en' ? 'Dismiss community alert' : 'إغلاق تنبيه المجتمع'}
              onClick={() => setCommunityToast(null)}
              className="p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10 text-slate-400 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      </div>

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
            : 'جميع السجلات'
        }
        maxDelayThreshold={settings.maxDelayMinutesThreshold}
        exportFormat={pdfPreviewFormat}
        filterContext={pdfFilterContext}
        programName={programName}
        isFlowmeterMode={isMainFlowmeterMode}
        autoPrintTrigger={pdfAutoPrintTrigger}
        alwaysMountPrintSheet={!pdfPreviewOpen && activeTab === 'workspace'}
        onPrintPdf={() => {
          const isCardsExport = pdfPreviewFormat === 'cards_summary';
          const activePdfReports =
            isCardsExport && pdfCardsRecords
              ? pdfCardsRecords
              : exportMode === 'selected_month'
              ? showAllMonths
                ? reports.filter((r) => recordMonthKey(r) === normalizeMonthKey(selectedMonth))
                : filteredReports
              : reports;
          const pdfScopeLabel =
            isCardsExport && pdfFilterContext?.scopeLabel
              ? pdfFilterContext.scopeLabel
              : exportMode === 'selected_month'
              ? selectedMonth
              : 'جميع_السجلات';
          const pdfReportsCount = activePdfReports.length;
          trackExportActivity({
            format: 'pdf',
            filename: isCardsExport
              ? `ملخص_بطاقات_البلاغات_${pdfScopeLabel}.pdf`
              : `تقرير_البلاغات_${pdfScopeLabel}.pdf`,
            details: isCardsExport
              ? `بتصدير ملخص بطاقات البلاغات PDF (${pdfScopeLabel}) - عدد البطاقات: ${pdfReportsCount}`
              : `بطباعة / تصدير تقرير PDF (${pdfScopeLabel}) - عدد السجلات: ${pdfReportsCount}`,
            recordsCount: pdfReportsCount,
          });
        }}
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

      <DashboardLoginModal
        isOpen={dashboardLoginModalOpen}
        isAlreadyAuthenticated={isDashboardOwnerVerified || isDashboardStaffVerified}
        authenticatedEmail={dashboardSessionMeta.email}
        sessionExpiresAt={dashboardSessionMeta.expiresAt}
        onClose={() => setDashboardLoginModalOpen(false)}
        onOpenDashboard={() => {
          setAppearanceModalOpen(false);
          syncDashboardLocationBar(true);
          setIsDashboardView(true);
        }}
        onLogout={async () => {
          await logoutDashboardServerSession();
          setIsDashboardOwnerVerified(false);
          setIsDashboardStaffVerified(false);
          setDashboardSessionMeta({ email: null, expiresAt: null });
        }}
      />

    </MotionConfig>
  );
}
