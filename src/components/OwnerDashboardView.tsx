import React, { useState, useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  Shield,
  Mail,
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Lock,
  RefreshCw,
  Search,
  ArrowLeft,
  Smartphone,
  Activity,
  Database,
  LogOut,
  Phone,
  Eye,
  Download,
  FileSpreadsheet,
  X,
  RotateCw,
  Pencil,
  Trash2,
  Save,
  ClipboardList,
  UploadCloud,
  Users,
  ArrowDownToLine,
  Layers,
  Replace,
  Calendar,
  Ban,
  Clock,
  ShieldAlert,
  ShieldCheck,
  ArrowUpDown,
  Check,
  CheckSquare,
  Copy,
  Square,
  LayoutTemplate,
  ToggleLeft,
  ToggleRight,
  SlidersHorizontal,
  Edit3,
  UserPlus,
  UserCheck,
  Plus,
  MessageSquare,
  Volume2,
  VolumeX,
  Languages,
  ImagePlus,
  Pin,
  Send,
  Loader2,
  Sun,
  Moon,
  LayoutDashboard,
} from 'lucide-react';
import { compressImageFileToDataUrl } from '../utils/socialClient';
import {
  WELCOME_PINNED_POST_ID,
  decidePinnedGuardAction,
  loadPinnedPostSnapshot,
  rememberPinnedPostDeletion,
  rememberPinnedPostEdit,
  snapshotFromPost,
  savePinnedPostSnapshot,
} from '../utils/pinnedPostGuard';
import { CURRENT_APP_VERSION, loadOperatorProfile } from '../utils/operatorProfile';
import {
  countDashboardUserRows,
  dashboardPhoneDigits,
  filterDashboardUserRows,
  getSyncOnlyDashboardUsers,
} from '../utils/dashboardUserFilters';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
} from 'recharts';
import { loadActivityLogs } from '../utils/activityLog';
import { Suspense, lazy } from 'react';
const CodeTemplateDesigner = lazy(() =>
  import('./CodeTemplateDesigner').then((m) => ({ default: m.CodeTemplateDesigner }))
);
import {
  flushSyncQueue,
  loadSyncQueue,
  addToSyncQueue,
} from '../utils/realtimeOneDriveSync';
import {
  deleteJsonFromBackendEndpoints,
  getJsonFromBackendEndpoints,
  getOrCreateDeviceId,
  neutralizeCsvCell,
  patchJsonToBackendEndpoints,
  postJsonToBackendEndpoints,
  putJsonToBackendEndpoints,
  sanitizeTelHref,
} from '../utils/telemetrySync';
import {
  getDashboardClockSnapshot,
  subscribeDashboardClock,
  synchronizeDashboardClock,
} from '../utils/dashboardClock';
import { banDashboardUser, unbanDashboardUser } from '../utils/accessControl';
import {
  buildFullBackupRestoreCandidates,
  restoreCandidateKindLabel,
  selectionFromRestoreCandidates,
  type RestoreCandidate,
} from '../utils/fullBackupRestore';
import {
  fetchOwnerDashboardTemplates,
  updateOwnerDashboardTemplate,
  deleteOwnerDashboardTemplate,
  createOwnerDashboardTemplate,
  type OwnerManagedTemplate,
  type SharedTemplateCategory,
} from '../utils/templatesClient';
import {
  exportDashboardEventsToExcelBlob,
  exportSingleDashboardEventToExcelBlob,
  type DashboardEventChange,
  type DashboardReportSnapshot,
} from '../utils/dashboardExcelExport';
import { exportReportsToExcelBlob } from '../utils/excelExport';
import { buildEmployeePerformance } from '../utils/employeePerformance';
import type { PublicSharedTemplate } from '../utils/templatesClient';
import {
  normalizeCustomColumnType,
  type CustomColumn,
  type ReportRecord,
} from '../utils/reportLogic';
import { useAppearance } from '../utils/appearance';
import { AppearanceModal, AppearanceTriggerButton } from './AppearanceModal';
import { BrandLogoIcon } from './BrandLogoIcon';
import { SecuritySourcesSection, type DashboardSecurityStatus } from './SecuritySourcesSection';
import GeminiKeySettings from './dashboard/GeminiKeySettings';
import {
  copyTextToClipboard,
  createTelemetryEventsCsvBlob,
  createTelemetryEventsExcelBlob,
  type TelemetryExportItem,
} from '../utils/bulkExport';
import { formatRelativeTimeLocalized } from '../utils/relativeTime';
import {
  censorProfanity,
  containsProfanity,
  getCustomProfanityRules,
  getScopedProfanityRules,
  setCustomProfanityRules,
  setScopedProfanityRules,
  type ProfanityScope,
  type ScopedProfanityRulesConfig,
} from '../utils/profanityFilter';
import { useLanguage } from '../utils/i18n';
import { toProviderFacingError } from '../utils/providerError';
import {
  loadNotifSoundEnabled,
  playCommunityNotificationChime,
  saveNotifSoundEnabled,
} from '../utils/communityNotifications';
import { UserExcelSheetPanel } from './UserExcelSheetPanel';
import {
  OWNER_EMAIL,
  buildDashboardAuthHeaders,
  checkDashboardServerSession,
  clearDashboardSessionStorage,
  emitDashboardSessionChanged,
  extendDashboardSessionDuration,
  hydrateDashboardSessionVault,
  loadPersistedDashboardSession,
  loadOwnerCredential,
  loginDashboardWithPassword,
  logoutDashboardServerSession,
  purgeLegacyDashboardV1SessionOnly,
  requestDashboardOtpCode,
  savePersistedDashboardSession,
  setOwnerDashboardPassword,
  subscribeDashboardSessionChanged,
  verifyDashboardOtpCode,
  type DashboardSessionStayDays,
} from '../utils/dashboardAuth';
import { DashboardRbacPanel } from './DashboardRbacPanel';
import './OwnerDashboardView.css';

type LocalHttpTransferMetrics = {
  scope: string;
  startedAt: string;
  totals: {
    requests: number;
    requestBytes: number;
    responseBytes: number;
    unmeasuredRequestBytes: number;
    unmeasuredResponseBytes: number;
  };
  byRoute: Record<string, {
    requests: number;
    requestBytes: number;
    responseBytes: number;
    unmeasuredRequestBytes: number;
    unmeasuredResponseBytes: number;
    statuses: Record<string, number>;
  }>;
};

type DurableTransferMetrics = {
  byCollection: Record<string, {
    versionChecks: number;
    payloadReads: number;
    payloadBytes: number;
    writes: number;
    writeBytes: number;
    casConflicts: number;
  }>;
};

export interface UserWorkspaceSummaryItem {
  userKey: string;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  programName?: string;
  columnTitles?: Record<string, string>;
  version: string;
  lastSyncedAt: string;
  reportsCount: number;
  customColumnsCount: number;
  activityLogsCount: number;
  isBanned?: boolean;
  bannedAt?: string;
  bannedReason?: string;
  bannedBy?: string;
}

export interface StoredUserWorkspaceClient extends UserWorkspaceSummaryItem {
  reports: ReportRecord[];
  customColumns: Array<{ id: string; name: string; type?: string }>;
  activityLogs: Array<{
    id: string;
    timestamp: string;
    displayDate?: string;
    displayTime?: string;
    action: string;
    workOrder: string;
    title: string;
    summary: string;
    contractor?: string;
    location?: string;
  }>;
  templateSchemas?: Record<string, unknown>;
  customTemplates?: unknown[];
  templateReports?: Record<string, ReportRecord[]>;
  notes?: unknown[];
}

interface OwnerDashboardViewProps {
  onBackToApp?: () => void;
  onPullUserWorkspace?: (
    workspace: StoredUserWorkspaceClient,
    mode: 'merge' | 'replace'
  ) => { addedCount: number; totalCount: number };
  onPushCurrentDeviceSnapshot?: () => Promise<boolean>;
  localDeviceReportsCount?: number;
  localDeviceActivityLogsCount?: number;
  localDeviceCustomColumnsCount?: number;
}

interface OwnerAiKeyMetadataItem {
  id: string;
  userName: string;
  provider: string;
  label: string;
  model: string;
  enabled: boolean;
  addedAt: string;
  last4: string;
}

// Session persistence & OWNER_EMAIL imported from ../utils/dashboardAuth
const purgeLegacyV1SessionOnly = purgeLegacyDashboardV1SessionOnly;
const purgeLegacyClientSessionStorage = clearDashboardSessionStorage;
const loadPersistedOwnerSession = loadPersistedDashboardSession;
const savePersistedOwnerSession = savePersistedDashboardSession;

import {
  ActionCategory,
  formatLocalDatetimeInput,
  parseDateTimeFilterMs,
  isUserOnline,
  resolveActionCategory,
  getActionCategoryMeta,
  buildEditDraftFromEvent,
  resolveEventKeyId,
  toTelemetryExportItems,
  triggerBlobDownload,
  DashboardSparkline,
  type DashboardSortOption,
} from './dashboard/dashboardHelpers';
import type { EventEditDraft, TelemetryEventItem } from './dashboard/dashboardTypes';

export const OwnerDashboardView: React.FC<OwnerDashboardViewProps> = ({
  onBackToApp,
  onPullUserWorkspace,
  onPushCurrentDeviceSnapshot,
  localDeviceReportsCount = 0,
  localDeviceActivityLogsCount = 0,
  localDeviceCustomColumnsCount = 0,
}) => {
  const {
    appearance,
    isDarkMode: appearanceDarkMode,
    updateAppearance,
    selectPreset,
    toggleLightDark,
    resetAppearance,
  } = useAppearance();
  const { language, toggleLanguage, isRtl } = useLanguage();
  const isEn = language === 'en';
  const dateLocale = isEn ? 'en-US' : 'ar-SA';
  const [clockTick, setClockTick] = useState(0);
  const dashboardClock = useMemo(() => getDashboardClockSnapshot(), [clockTick]);
  const [appearanceModalOpen, setAppearanceModalOpen] = useState<boolean>(false);
  const [notifSoundEnabled, setNotifSoundEnabled] = useState<boolean>(() =>
    loadNotifSoundEnabled()
  );
  const seenDashPostIdsRef = useRef<Set<string> | null>(null);
  const seenDashChatIdsRef = useRef<Set<string> | null>(null);

  // Authentication Guard: server-verified HttpOnly cookie + persistent opaque token for packaged/cross-origin apps.
  const [sessionToken, setSessionToken] = useState<string | null>(() => loadPersistedOwnerSession()?.token ?? null);
  const [sessionStayDays, setSessionStayDays] = useState<DashboardSessionStayDays>(
    () => loadPersistedOwnerSession()?.stayDays ?? 7
  );
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(
    () => loadPersistedOwnerSession()?.expiresAt ?? null
  );
  const [extendingSession, setExtendingSession] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isOwnerSession, setIsOwnerSession] = useState<boolean>(true);
  const [isCheckingSession, setIsCheckingSession] = useState<boolean>(true);

  // Login form state
  const [step, setStep] = useState<'password' | 'email' | 'otp' | 'set-password'>(() =>
    loadOwnerCredential() ? 'password' : 'email'
  );
  const [syncRequests, setSyncRequests] = useState<
    Array<{
      userKey: string;
      deviceId?: string;
      operatorName?: string;
      operatorPhone?: string;
      status: 'pending' | 'approved' | 'suspended';
      requestedAt?: string;
      registeredAt?: string;
      lastLoginAt?: string;
      createdAt?: string;
      decidedAt?: string;
      updatedAt?: string;
      hasPassword?: boolean;
      passwordResetRequired?: boolean;
      deviceCount?: number;
      isBanned?: boolean;
      bannedAt?: string;
      bannedReason?: string;
    }>
  >([]);
  const [syncRequestBusyId, setSyncRequestBusyId] = useState<string | null>(null);
  const [recoveryCodeReveal, setRecoveryCodeReveal] = useState<{
    userKey: string;
    code: string;
    expiresAt: string;
  } | null>(null);

  const [emailInput, setEmailInput] = useState(OWNER_EMAIL);
  const [otpCode, setOtpCode] = useState('');
  const [ownerPasswordInput, setOwnerPasswordInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);

  // Dashboard navigation & live data state
    const [activeView, setActiveView] = useState<
      'events' | 'users' | 'templates' | 'analytics' | 'posts' | 'chats' | 'profanity' | 'backup' | 'security' | 'access'
    >('events');
  const [activeEventSubView, setActiveEventSubView] = useState<'all_events' | 'report_actions_table' | 'archive'>('all_events');
  const [events, setEvents] = useState<TelemetryEventItem[]>([]);
  const [totalActions, setTotalActions] = useState(0);
  const [uniqueDevices, setUniqueDevices] = useState(0);
  const [eventWindow, setEventWindow] = useState<{ source: 'sql' | 'local'; limit: number; hasMore: boolean } | null>(null);
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveCategory, setArchiveCategory] = useState<ActionCategory>('ALL');
  const [archiveFrom, setArchiveFrom] = useState('');
  const [archiveTo, setArchiveTo] = useState('');
  const [archiveSort, setArchiveSort] = useState<DashboardSortOption>('newest');
  const [archiveData, setArchiveData] = useState<{
    events: TelemetryEventItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    snapshotMaxId?: number;
    source: 'sql' | 'local';
    historyComplete: boolean;
    notice?: string;
  } | null>(null);
  const [archiveBusy, setArchiveBusy] = useState<'load' | 'export' | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [userWorkspaces, setUserWorkspaces] = useState<UserWorkspaceSummaryItem[]>([]);
  const [posts, setPosts] = useState<any[]>([]);
  const [chats, setChats] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [postComments, setPostComments] = useState<any[]>([]);

  const allAggregatedReports = useMemo(() => {
    const map = new Map<string, { id: string; contractor: string; monthYear: string }>();
    for (const ev of events) {
      if (ev.report && ev.report.id) {
        map.set(ev.report.id, {
          id: ev.report.id,
          contractor: ev.report.contractor || (isEn ? 'Unspecified' : 'غير محدد'),
          monthYear: ev.report.monthYear || new Date().toISOString().slice(0, 7),
        });
      }
    }
    return Array.from(map.values());
  }, [events, isEn]);

  const employeePerformance = useMemo(
    () =>
      buildEmployeePerformance(
        events,
        [
          ...userWorkspaces.map((u) => ({
            operatorName: u.operatorName,
            operatorPhone: u.operatorPhone,
            reportsCount: u.reportsCount,
            lastSyncedAt: u.lastSyncedAt,
          })),
          ...syncRequests.map((u) => ({
            operatorName: u.operatorName,
            operatorPhone: u.operatorPhone,
            lastLoginAt: u.lastLoginAt,
          })),
        ],
        isEn
      ),
    [events, userWorkspaces, syncRequests, isEn]
  );
  const [selectedEmployeeKey, setSelectedEmployeeKey] = useState('');
  const selectedEmployee =
    employeePerformance.find((e) => e.key === selectedEmployeeKey) || employeePerformance[0] || null;

  // Last-14-days activity derived from real telemetry events (KPI sparklines + main chart).
  const dailyActivitySeries = useMemo(() => {
    const days: Array<{ key: string; label: string; actions: number; devices: Set<string> }> = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(today.getTime() - i * 86_400_000);
      days.push({
        key: `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`,
        label: d.toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' }),
        actions: 0,
        devices: new Set<string>(),
      });
    }
    const byKey = new Map(days.map((d) => [d.key, d]));
    for (const ev of events) {
      const t = new Date(ev.timestamp);
      if (!Number.isFinite(t.getTime())) continue;
      const bucket = byKey.get(`${t.getFullYear()}-${t.getMonth()}-${t.getDate()}`);
      if (!bucket) continue;
      bucket.actions += 1;
      if (ev.deviceId) bucket.devices.add(ev.deviceId);
    }
    return days.map((d) => ({ label: d.label, actions: d.actions, devices: d.devices.size }));
  }, [events, dateLocale]);

  const actionsDeltaPct = useMemo(() => {
    const prev = dailyActivitySeries.slice(0, 7).reduce((sum, d) => sum + d.actions, 0);
    const curr = dailyActivitySeries.slice(7).reduce((sum, d) => sum + d.actions, 0);
    if (prev === 0) return null;
    return Math.round(((curr - prev) / prev) * 100);
  }, [dailyActivitySeries]);

  const recentActivity = useMemo(
    () =>
      [...events]
        .filter((ev) => Number.isFinite(new Date(ev.timestamp).getTime()))
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, 6),
    [events]
  );
  const [userSearchFilter, setUserSearchFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'banned'>('all');
  const [userProgramFilter, setUserProgramFilter] = useState<string>('ALL');
  
  // User management states
  const [registeredUsers, setRegisteredUsers] = useState<Array<{ userKey: string; email: string; name: string; status: 'active' | 'suspended'; createdAt: string; addedBy: string }>>([]);
  const [registeredUsersError, setRegisteredUsersError] = useState<string | null>(null);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [isAddingUser, setIsAddingUser] = useState(false);
  
  const [templates, setTemplates] = useState<OwnerManagedTemplate[]>([]);
  // Permanently deleted template ids: never show them again in the dashboard,
  // even if a stale server instance briefly lists them.
  const deletedTemplateIdsRef = useRef<Set<string>>(new Set());
  const [templateSearch, setTemplateSearch] = useState('');
  const [editingTemplate, setEditingTemplate] = useState<OwnerManagedTemplate | null>(null);
  const [editTemplateDraft, setEditTemplateDraft] = useState<{
    name: string;
    description: string;
    programName: string;
    category: SharedTemplateCategory;
    isActive: boolean;
  } | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [showAddTemplate, setShowAddTemplate] = useState(false);
  const [savingNewTemplate, setSavingNewTemplate] = useState(false);
  const [newTemplateDraft, setNewTemplateDraft] = useState<{
    name: string;
    description: string;
    programName: string;
    category: SharedTemplateCategory;
  }>({ name: '', description: '', programName: '', category: 'custom' });
  const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(null);
  const [expandedTriedById, setExpandedTriedById] = useState<string | null>(null);
  const [pendingReportDelete, setPendingReportDelete] = useState<{
    userKey: string;
    reportId: string;
    workOrder?: string;
    mode: 'dashboard_only' | 'dashboard_and_user';
  } | null>(null);
  const [deletingReportBusy, setDeletingReportBusy] = useState(false);
  const [banModalTarget, setBanModalTarget] = useState<UserWorkspaceSummaryItem | null>(null);
  const [banReasonInput, setBanReasonInput] = useState('');
  const [banBusy, setBanBusy] = useState(false);
  const [dateFilterFrom, setDateFilterFrom] = useState('');
  const [dateFilterTo, setDateFilterTo] = useState('');
  const [sortBy, setSortBy] = useState<DashboardSortOption>('newest');
  const [selectedEventIds, setSelectedEventIds] = useState<Set<string>>(new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [copiedValueKey, setCopiedValueKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);
  const [exportingEventKey, setExportingEventKey] = useState<string | null>(null);
  const [exportingUserKey, setExportingUserKey] = useState<string | null>(null);
  const [isExportingAllUsers, setIsExportingAllUsers] = useState(false);
  const [loadingUserKey, setLoadingUserKey] = useState<string | null>(null);
  const [selectedUserWorkspace, setSelectedUserWorkspace] =
    useState<StoredUserWorkspaceClient | null>(null);
  const [pullConfirmTarget, setPullConfirmTarget] =
    useState<StoredUserWorkspaceClient | null>(null);
  const [confirmDeleteUserKey, setConfirmDeleteUserKey] = useState<string | null>(null);
  const [isPushingSnapshot, setIsPushingSnapshot] = useState(false);

  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isPushingLocalLogs, setIsPushingLocalLogs] = useState(false);
  const [syncStatusBanner, setSyncStatusBanner] = useState<string | null>(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<ActionCategory>('ALL');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [systemStatus, setSystemStatus] = useState<{
    sqlConfigured?: boolean;
    databaseUrlConfigured?: boolean;
    durableStorageConfigured?: boolean;
    durableStorageReachable?: boolean;
    durableStorageError?: string | null;
    persistenceWarning?: string | null;
    emailConfigured?: boolean;
    geminiConfigured?: boolean;
    dashboardSecretConfigured?: boolean;
    security?: DashboardSecurityStatus | null;
    localHttpTransferMetrics?: LocalHttpTransferMetrics;
    durableTransferMetrics?: DurableTransferMetrics | null;
    dbUsage?: {
      kind?: string;
      bytes: number;
      payloadBytes: number;
      limitBytes: number;
      percent: number;
      level: 'ok' | 'notice' | 'warning' | 'critical';
      egressEstimate?: { measured: boolean; freeTransferLimitBytes: number; estimatedFullDownloadBytes: number; fullDownloadsToLimit: number | null; level: string };
    } | null;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState<'download' | 'restore' | null>(null);
  // Security status loads independently of the big dashboard fetch:
  // gating it behind Promise.all of every endpoint left the page on
  // «جارٍ تحميل حالة الأمان…» for minutes when any endpoint hung.
  const [securityStatus, setSecurityStatus] = useState<DashboardSecurityStatus | null>(null);
  const [securityLoadError, setSecurityLoadError] = useState<string | null>(null);
  const securityLoadInFlightRef = useRef(false);
  const [ownerAiKeyMetadata, setOwnerAiKeyMetadata] = useState<OwnerAiKeyMetadataItem[] | null>(null);
  const [ownerAiKeyMetadataError, setOwnerAiKeyMetadataError] = useState<string | null>(null);
  const [ownerAiKeyMetadataLoading, setOwnerAiKeyMetadataLoading] = useState(false);
  const loadSecurityStatus = async () => {
    if (securityLoadInFlightRef.current) return;
    securityLoadInFlightRef.current = true;
    try {
      const res = await getJsonFromBackendEndpoints<{ ok?: boolean; security?: DashboardSecurityStatus | null }>(
        '/api/dashboard/security-status',
        { headers: buildAuthHeaders(), timeoutMs: 10_000 }
      );
      if (res.ok && res.data?.security) {
        setSecurityStatus(res.data.security);
        setSecurityLoadError(null);
      } else {
        setSecurityLoadError(res.error || 'Failed to fetch');
      }
    } catch (err) {
      setSecurityLoadError(err instanceof Error ? err.message : 'Failed to fetch');
    } finally {
      securityLoadInFlightRef.current = false;
    }
  };
  const loadOwnerAiKeyMetadata = async () => {
    setOwnerAiKeyMetadataLoading(true);
    try {
      const res = await getJsonFromBackendEndpoints<{
        ok?: boolean;
        keys?: OwnerAiKeyMetadataItem[];
      }>('/api/dashboard/user-ai-keys', { headers: buildAuthHeaders(), timeoutMs: 15_000 });
      if (res.ok && res.data?.ok && Array.isArray(res.data.keys)) {
        setOwnerAiKeyMetadata(res.data.keys);
        setOwnerAiKeyMetadataError(null);
      } else {
        setOwnerAiKeyMetadataError(toProviderFacingError(res.error, isEn ? 'Could not load key metadata.' : 'تعذر تحميل بيانات المفاتيح.', isEn));
      }
    } catch (err) {
      setOwnerAiKeyMetadataError(toProviderFacingError(err, isEn ? 'Could not load key metadata.' : 'تعذر تحميل بيانات المفاتيح.', isEn));
    } finally {
      setOwnerAiKeyMetadataLoading(false);
    }
  };
  const [backupResult, setBackupResult] = useState<string | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);
  const [restoreDraft, setRestoreDraft] = useState<{ backup: any; candidates: RestoreCandidate[] } | null>(null);
  const [restoreSearch, setRestoreSearch] = useState('');
  const [restoreSelectedKeys, setRestoreSelectedKeys] = useState<Set<string>>(new Set());
  const pinnedGuardInFlightRef = useRef(false);

  // Modal details / editing / deletion state
  const [selectedEvent, setSelectedEvent] = useState<TelemetryEventItem | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editDraft, setEditDraft] = useState<EventEditDraft | null>(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalFeedback, setModalFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingPostTarget, setEditingPostTarget] = useState<{
    id: string;
    authorName?: string;
    title?: string;
    text: string;
    imageDataUrl?: string;
    isPinned?: boolean;
  } | null>(null);
  const [editingPostTitle, setEditingPostTitle] = useState('');
  const [editingPostDraft, setEditingPostDraft] = useState('');
  const [editingPostImage, setEditingPostImage] = useState<string | undefined>(undefined);
  const [editingPostRemoveImage, setEditingPostRemoveImage] = useState(false);
  const [editingPostPinned, setEditingPostPinned] = useState(false);
  const [editingPostCompressing, setEditingPostCompressing] = useState(false);
  const editPostImageInputRef = useRef<HTMLInputElement>(null);

  const [newPostTitle, setNewPostTitle] = useState('');
  const [newPostAuthor, setNewPostAuthor] = useState(
    isEn ? 'Follow-Up System Management' : 'إدارة نظام المتابعة'
  );
  const [newPostText, setNewPostText] = useState('');
  const [newPostImage, setNewPostImage] = useState<string | undefined>(undefined);
  const [newPostPinned, setNewPostPinned] = useState(false);
  const [newPostBusy, setNewPostBusy] = useState(false);
  const [newPostCompressing, setNewPostCompressing] = useState(false);
  const newPostImageInputRef = useRef<HTMLInputElement>(null);

  const [confirmDeletePostTarget, setConfirmDeletePostTarget] = useState<{
    id: string;
    operatorName?: string;
    preview: string;
  } | null>(null);
  const [editingChatTarget, setEditingChatTarget] = useState<{
    id: string;
    senderName?: string;
    recipientKey?: string;
    text: string;
  } | null>(null);
  const [editingChatDraft, setEditingChatDraft] = useState('');
  const [confirmDeleteChatTarget, setConfirmDeleteChatTarget] = useState<{
    id: string;
    senderName?: string;
    preview: string;
  } | null>(null);
  const [postSearchFilter, setPostSearchFilter] = useState('');
  const [chatSearchFilter, setChatSearchFilter] = useState('');
  const [moderationBusy, setModerationBusy] = useState(false);
  const [scopedProfanity, setScopedProfanity] = useState<ScopedProfanityRulesConfig>(() =>
    getScopedProfanityRules()
  );
  const [postsBlockedInput, setPostsBlockedInput] = useState('');
  const [postsAllowedInput, setPostsAllowedInput] = useState('');
  const [chatBlockedInput, setChatBlockedInput] = useState('');
  const [chatAllowedInput, setChatAllowedInput] = useState('');
  const [postsTestInput, setPostsTestInput] = useState('');
  const [chatTestInput, setChatTestInput] = useState('');
  const [editingRuleWord, setEditingRuleWord] = useState<{
    scope: ProfanityScope;
    kind: 'blockedWords' | 'allowedWords';
    original: string;
  } | null>(null);
  const [editingRuleValue, setEditingRuleValue] = useState('');
  const [savingProfanityRules, setSavingProfanityRules] = useState(false);
  const [directPullingKey, setDirectPullingKey] = useState<string | null>(null);

  const fetchInFlightRef = useRef(false);
  const eventCursorRef = useRef<{ source: 'sql' | 'local'; value: number } | null>(null);
  const isModalOpenRef = useRef(false);
  const sessionTokenRef = useRef<string | null>(sessionToken);
  sessionTokenRef.current = sessionToken;
  const isAuthenticatedRef = useRef<boolean>(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;
  const localDeviceId = useMemo(() => getOrCreateDeviceId(), []);

  const showToast = (type: 'success' | 'info' | 'error', message: string) => {
    setToast({ type, message });
  };

  useEffect(() => {
    const refreshDisplay = () => setClockTick((tick) => tick + 1);
    const unsubscribe = subscribeDashboardClock(refreshDisplay);
    void synchronizeDashboardClock();
    const interval = window.setInterval(refreshDisplay, 1000);
    return () => {
      unsubscribe();
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    setSelectedEventIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(events.map(resolveEventKeyId).filter(Boolean));
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [events]);

  useEffect(() => {
    isModalOpenRef.current = Boolean(
      selectedEvent ||
        selectedUserWorkspace ||
        pullConfirmTarget ||
        banModalTarget ||
        appearanceModalOpen ||
        bulkDeleteConfirmOpen ||
        editingPostTarget ||
        confirmDeletePostTarget ||
        editingChatTarget ||
        confirmDeleteChatTarget
    );
  }, [
    selectedEvent,
    selectedUserWorkspace,
    pullConfirmTarget,
    banModalTarget,
    appearanceModalOpen,
    bulkDeleteConfirmOpen,
    editingPostTarget,
    confirmDeletePostTarget,
    editingChatTarget,
    confirmDeleteChatTarget,
  ]);

  // Restore verified HttpOnly cookie or persistent signed token session on mount & revalidate on resume/focus
  useEffect(() => {
    purgeLegacyV1SessionOnly();
    let cancelled = false;
    (async () => {
      try {
        await hydrateDashboardSessionVault();
        if (cancelled) return;
        setStep((currentStep) => currentStep === 'email' || currentStep === 'password'
          ? loadOwnerCredential() ? 'password' : 'email'
          : currentStep);
        const persisted = loadPersistedOwnerSession();
        const res = await checkDashboardServerSession({
          tokenOverride: persisted?.token ?? null,
          timeoutMs: 8_000,
          emitOnVerify: true,
        });
        if (cancelled) return;
        if (res.authenticated) {
          if (res.token) {
            sessionTokenRef.current = res.token;
            setSessionToken(res.token);
          }
          setSessionStayDays(res.stayDays);
          setSessionExpiresAt(res.expiresAt || null);
          isAuthenticatedRef.current = true;
          setIsOwnerSession(Boolean(res.isOwner));
          setIsAuthenticated(true);
        } else if (!res.offlineOrUnreachable) {
          sessionTokenRef.current = null;
          setSessionToken(null);
          isAuthenticatedRef.current = false;
          setIsAuthenticated(false);
        }
      } catch {
        // Keep stored token on transient offline error while server is unreachable
      } finally {
        if (!cancelled) {
          setIsCheckingSession(false);
        }
      }
    })();

    const unsubSession = subscribeDashboardSessionChanged((detail) => {
      if (!detail.authenticated && isAuthenticatedRef.current) {
        sessionTokenRef.current = null;
        isAuthenticatedRef.current = false;
        setSessionToken(null);
        setSessionExpiresAt(null);
        setIsAuthenticated(false);
      }
    });

    const handleResumeRevalidate = () => {
      if (!isAuthenticatedRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void checkDashboardServerSession({
        tokenOverride: sessionTokenRef.current,
        timeoutMs: 8_000,
      }).then((res) => {
        if (!cancelled && !res.authenticated && !res.offlineOrUnreachable) {
          resetAuthToLoginGuard(
            isEn
              ? 'Session ended. Please verify via email to reconnect.'
              : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
          );
        }
      });
    };

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleResumeRevalidate();
      }
    };
    window.addEventListener('focus', handleResumeRevalidate);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      unsubSession();
      window.removeEventListener('focus', handleResumeRevalidate);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isEn]);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldownSec]);

  // Owner OTP is reserved for first device enrollment or explicit owner recovery.
  const submitOtpRequest = async (cleanEmail: string) => {
    if (cleanEmail.trim().toLowerCase() !== OWNER_EMAIL) {
      setErrorMsg(isEn ? 'Owner OTP is available only for the owner account.' : 'رمز OTP متاح لحساب المالك فقط.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const outcome = await requestDashboardOtpCode(cleanEmail, isEn);
      if (!outcome.ok) {
        throw new Error(outcome.error || (isEn ? 'Could not send verification code.' : 'تعذر إرسال كود التحقق.'));
      }

      setInfoMsg(outcome.message || (isEn
        ? 'Owner verification code requested for this device setup or password recovery.'
        : 'طُلب رمز تحقق المالك لإعداد هذا الجهاز أو استعادة كلمة المرور.'));
      setStep('otp');
      setResendCooldownSec(45);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
          ? 'Unexpected error sending verification code.'
          : 'حدث خطأ غير متوقع أثناء إرسال الكود.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitOtpRequest(emailInput.trim().toLowerCase());
  };

  // Verify OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const outcome = await verifyDashboardOtpCode({
        email: emailInput.trim().toLowerCase(),
        code: otpCode,
        stayDays: sessionStayDays,
        isEn,
      });

      if (!outcome.ok) {
        setInfoMsg(null);
        throw new Error(
          outcome.error ||
            (isEn ? 'Verification code is invalid or expired.' : 'كود التحقق غير صحيح أو انتهت صلاحيته.')
        );
      }

      setOtpCode('');
      if (!outcome.isOwner || !outcome.token) {
        throw new Error(isEn ? 'Only the owner can use Dashboard email OTP.' : 'رمز OTP بالبريد مخصص للمالك فقط.');
      }
      setOwnerPasswordInput('');
      setStep('set-password');
      setInfoMsg(isEn
        ? 'Verification succeeded. Set a password now; future routine sign-ins on this device use the password.'
        : 'تم التحقق. عيّن كلمة مرور الآن؛ سيكون الدخول المعتاد لهذا الجهاز بكلمة المرور.');
    } catch (err) {
      setInfoMsg(null);
      setErrorMsg(
        err instanceof Error ? err.message : isEn ? 'Failed to verify code.' : 'فشل التحقق من الكود.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const outcome = await loginDashboardWithPassword({ email: OWNER_EMAIL, password: ownerPasswordInput, stayDays: sessionStayDays });
      if (!outcome.ok || !outcome.isOwner || !outcome.token) {
        throw new Error(outcome.error || (isEn ? 'Owner email or password is incorrect.' : 'بريد المالك أو كلمة المرور غير صحيحة.'));
      }
      setSessionExpiresAt(outcome.expiresAt || null);
      setOwnerPasswordInput('');
      sessionTokenRef.current = outcome.token;
      isAuthenticatedRef.current = true;
      setIsOwnerSession(true);
      setSessionToken(outcome.token);
      setIsAuthenticated(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isEn ? 'Owner password sign-in failed.' : 'تعذر دخول المالك بكلمة المرور.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetOwnerPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const outcome = await setOwnerDashboardPassword(ownerPasswordInput);
      if (!outcome.ok) throw new Error(outcome.error || (isEn ? 'Could not save owner password.' : 'تعذر حفظ كلمة مرور المالك.'));
      const session = loadPersistedOwnerSession();
      if (!session?.token) throw new Error(isEn ? 'Owner session is missing after password setup.' : 'جلسة المالك غير موجودة بعد تعيين كلمة المرور.');
      setSessionExpiresAt(session.expiresAt || null);
      setOwnerPasswordInput('');
      sessionTokenRef.current = session.token;
      isAuthenticatedRef.current = true;
      setIsOwnerSession(true);
      setSessionToken(session.token);
      setIsAuthenticated(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isEn ? 'Could not save owner password.' : 'تعذر حفظ كلمة مرور المالك.');
    } finally {
      setBusy(false);
    }
  };

  const buildAuthHeaders = (tokenOverride?: string | null): Record<string, string> | undefined => {
    const activeToken = tokenOverride !== undefined ? tokenOverride : sessionTokenRef.current;
    return buildDashboardAuthHeaders(activeToken);
  };

  const resetAuthToLoginGuard = (message: string) => {
    purgeLegacyClientSessionStorage();
    emitDashboardSessionChanged({ authenticated: false, expiresAt: null, reason: 'expired' });
    sessionTokenRef.current = null;
    isAuthenticatedRef.current = false;
    setSessionToken(null);
    setIsAuthenticated(false);
    setEvents([]);
    setUserWorkspaces([]);
    setPosts([]);
    setChats([]);
    setGroups([]);
    setPostComments([]);
    setSyncRequests([]);
    setTemplates([]);
    setRegisteredUsers([]);
    setSelectedUserWorkspace(null);
    setPullConfirmTarget(null);
    setBanModalTarget(null);
    setTotalActions(0);
    setUniqueDevices(0);
    setSelectedEvent(null);
    setStep(loadOwnerCredential() ? 'password' : 'email');
    setErrorMsg(message);
  };

  const restoreArchivedChatMessage = async (messageId: string) => {
    setModerationBusy(true);
    const res = await postJsonToBackendEndpoints<{ ok: boolean; message?: any; error?: string }>(
      `/api/dashboard/chats/${messageId}/restore`,
      {},
      { headers: buildAuthHeaders(), timeoutMs: 15_000 }
    );
    setModerationBusy(false);
    if (res.statusCode === 401) {
      resetAuthToLoginGuard(isEn ? 'Session expired. Verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
      return;
    }
    if (!res.ok) {
      showToast('error', res.error || (isEn ? 'Could not restore the message.' : 'تعذر استعادة الرسالة.'));
      return;
    }
    setChats((prev) => prev.map((message) => {
      if (message.id !== messageId) return message;
      const { hiddenForEveryoneAt: _hiddenForEveryoneAt, hiddenByKey: _hiddenByKey, ...visibleMessage } = {
        ...message,
        ...(res.data?.message || {}),
      };
      return { ...visibleMessage, hiddenForMeBy: [] };
    }));
    showToast('success', isEn ? 'Message restored for participants.' : 'أُعيدت الرسالة إلى المشاركين.');
  };

  // Flush pending syncQueue events then fetch live Dashboard data
  const runPinnedPostGuard = async (serverPosts: any[]) => {
    if (pinnedGuardInFlightRef.current) return;
    const serverPost = serverPosts.find((x: any) => x.id === WELCOME_PINNED_POST_ID) || null;
    const saved = await loadPinnedPostSnapshot();
    const decision = decidePinnedGuardAction(saved, serverPost);
    if (decision === 'save-current' && serverPost) {
      await savePinnedPostSnapshot(snapshotFromPost(serverPost));
      return;
    }
    if (decision !== 'push' || !saved) return;
    pinnedGuardInFlightRef.current = true;
    try {
      const res = await postJsonToBackendEndpoints<{ ok: boolean; restored?: boolean; post?: any; error?: string }>(
        '/api/dashboard/pinned-post/restore',
        {
          title: saved.title,
          text: saved.text,
          ...(saved.imageDataUrl ? { imageDataUrl: saved.imageDataUrl } : {}),
          authorName: saved.authorName,
          editedAt: saved.editedAt,
        },
        { headers: buildAuthHeaders(), timeoutMs: 20_000 }
      );
      if (res.ok && res.data?.post) {
        const restoredPost = res.data.post;
        setPosts((prev) => prev.map((x) => (x.id === restoredPost.id ? { ...x, ...restoredPost } : x)));
        showToast(
          'success',
          isEn
            ? 'The pinned post was reset by the update; your saved edit was restored automatically.'
            : 'المنشور المثبت رجع للافتراضي بعد التحديث، وتمت استعادة تعديلك المحفوظ على هذا الجهاز تلقائياً.'
        );
      }
    } catch {
      // Next dashboard refresh retries; server re-checks default/deleted.
    } finally {
      pinnedGuardInFlightRef.current = false;
    }
  };

  const handleDownloadFullBackup = async () => {
    if (backupBusy) return;
    setBackupBusy('download');
    setBackupResult(null);
    try {
      const res = await getJsonFromBackendEndpoints<any>('/api/dashboard/full-backup', {
        headers: buildAuthHeaders(),
        timeoutMs: 60_000,
      });
      if (!res.ok || !res.data || res.data.kind !== 'wfm-full-server-backup') {
        showToast('error', res.error || (isEn ? 'Could not download the backup.' : 'تعذر تنزيل النسخة الاحتياطية.'));
        return;
      }
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wfm-server-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      const c = res.data.counts || {};
      setBackupResult(
        isEn
          ? `Backup downloaded: ${c.userApprovals ?? 0} sync approvals, ${c.posts ?? 0} posts, ${c.chats ?? 0} messages, ${c.templates ?? 0} templates. Keep the file private — it contains credential hashes.`
          : `تم تنزيل النسخة الاحتياطية: ${c.userApprovals ?? 0} موافقة مزامنة، ${c.posts ?? 0} منشور، ${c.chats ?? 0} رسالة، ${c.templates ?? 0} قالب. احفظ الملف في مكان آمن ولا تشاركه — يحتوي على هاشات الاعتمادات.`
      );
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreFullBackupFile = async (file: File) => {
    if (backupBusy) return;
    let parsed: any = null;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      showToast('error', isEn ? 'That file is not valid JSON.' : 'هذا الملف ليس JSON صالحاً.');
      return;
    }
    if (!parsed || parsed.kind !== 'wfm-full-server-backup') {
      showToast(
        'error',
        isEn
          ? 'That is not a full wfm server backup file.'
          : 'هذا الملف ليس نسخة احتياطية كاملة من نظام المتابعة.'
      );
      return;
    }
    const candidates = buildFullBackupRestoreCandidates(parsed);
    setRestoreDraft({ backup: parsed, candidates });
    setRestoreSearch('');
    setRestoreSelectedKeys(new Set());
  };

  const handleConfirmFullBackupRestore = async () => {
    if (backupBusy || !restoreDraft) return;
    const selectedCandidates = restoreDraft.candidates.filter((candidate) => restoreSelectedKeys.has(candidate.key));
    const confirmed = window.confirm(
      isEn
        ? `Restore this backup with a safe merge? ${selectedCandidates.length} item(s) are explicitly selected for recovery. All other deletion markers stay in place; newer server edits win.`
        : `استعادة هذه النسخة بدمج آمن؟ تم تحديد ${selectedCandidates.length} عنصرًا للاستعادة المقصودة. ستظل علامات حذف العناصر الأخرى كما هي، والتعديلات الأحدث على الخادم لها الأولوية.`
    );
    if (!confirmed) return;
    setBackupBusy('restore');
    setBackupResult(null);
    try {
      const restoreSelection = selectionFromRestoreCandidates(selectedCandidates);
      const res = await postJsonToBackendEndpoints<any>(
        '/api/dashboard/full-backup/restore',
        { backup: restoreDraft.backup, restoreSelection },
        { headers: buildAuthHeaders(), timeoutMs: 60_000 }
      );
      if (res.ok && res.data?.ok) {
        const c = res.data.counts || {};
        setBackupResult(
        (isEn
          ? `Restore merged: ${c.userApprovals ?? 0} sync approvals, ${c.posts ?? 0} posts, ${c.comments ?? 0} comments, ${c.chats ?? 0} messages, ${c.templates ?? 0} templates, ${c.userAiKeys ?? 0} AI keys. Explicit recovery choices: ${res.data.explicitRestoreSelections ?? 0}.`
          : `تم الدمج: ${c.userApprovals ?? 0} موافقة مزامنة، ${c.posts ?? 0} منشور، ${c.comments ?? 0} تعليق، ${c.chats ?? 0} رسالة، ${c.templates ?? 0} قالب، ${c.userAiKeys ?? 0} مفتاح AI. اختيارات الاستعادة الصريحة: ${res.data.explicitRestoreSelections ?? 0}.`) +
            (res.data.persistenceWarning ? ` ⚠ ${res.data.persistenceWarning}` : '')
        );
        setRestoreDraft(null);
        setRestoreSelectedKeys(new Set());
        void fetchDashboardData(sessionTokenRef.current, { forceAuth: true });
      } else {
        showToast('error', res.error || res.data?.error || (isEn ? 'Restore failed.' : 'تعذرت الاستعادة.'));
      }
    } finally {
      setBackupBusy(null);
    }
  };

  const fetchDashboardData = async (
    token = sessionTokenRef.current,
    options?: { silent?: boolean; forceAuth?: boolean }
  ) => {
    if ((!isAuthenticatedRef.current && !options?.forceAuth && !token) || fetchInFlightRef.current) {
      return;
    }
    fetchInFlightRef.current = true;
    if (!options?.silent) {
      setIsLoadingData(true);
    }

    try {
      const profile = loadOperatorProfile();
      const pendingBeforeFlush = loadSyncQueue();
      if (pendingBeforeFlush.length > 0) {
        const flushResult = await flushSyncQueue({
          username: profile.name || undefined,
          userPhone: profile.phone || undefined,
        });
        if (flushResult.flushedCount > 0) {
          setSyncStatusBanner(
            isEn
              ? `Synced and pushed ${flushResult.flushedCount} queued operations to the dashboard.`
              : `تمت مزامنة وإرسال ${flushResult.flushedCount} حركة معلّقة للوحة التحكم الآن.`
          );
        }
      }

      const authHeaders = buildAuthHeaders(token);
      void loadSecurityStatus();
      const [
        outcome,
        usersOutcome,
        templatesOutcome,
        postsOutcome,
        chatsOutcome,
        groupsOutcome,
        commentsOutcome,
        syncRequestsOutcome,
        profanityOutcome,
        systemStatusOutcome,
      ] = await Promise.all([
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          events?: TelemetryEventItem[];
          totalActionsCount?: number;
          uniqueDevicesCount?: number;
          isDelta?: boolean;
          cursorSource?: 'sql' | 'local';
          nextCursor?: number;
          hasMore?: boolean;
          source?: 'sql' | 'local';
          eventWindowLimit?: number;
          error?: string;
        }>(eventCursorRef.current
          ? `/api/dashboard/data?after=${eventCursorRef.current.value}&cursorSource=${eventCursorRef.current.source}`
          : '/api/dashboard/data', {
          headers: authHeaders,
          timeoutMs: 30_000,
        }),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          users?: UserWorkspaceSummaryItem[];
          error?: string;
        }>('/api/dashboard/users', {
          headers: authHeaders,
          timeoutMs: 30_000,
        }),
        fetchOwnerDashboardTemplates(authHeaders || {}),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          posts?: any[];
          error?: string;
        }>('/api/dashboard/posts', {
          headers: authHeaders,
          timeoutMs: 20_000,
        }),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          messages?: any[];
          error?: string;
        }>('/api/dashboard/chats', {
          headers: authHeaders,
          timeoutMs: 20_000,
        }),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          groups?: any[];
          error?: string;
        }>('/api/dashboard/groups', {
          headers: authHeaders,
          timeoutMs: 20_000,
        }),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          comments?: any[];
          error?: string;
        }>('/api/dashboard/comments', {
          headers: authHeaders,
          timeoutMs: 20_000,
        }),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          requests?: Array<{
            userKey: string;
            deviceId?: string;
            operatorName?: string;
            operatorPhone?: string;
            status: 'pending' | 'approved' | 'suspended';
            requestedAt?: string;
            registeredAt?: string;
            lastLoginAt?: string;
            createdAt?: string;
            decidedAt?: string;
            updatedAt?: string;
            hasPassword?: boolean;
            passwordResetRequired?: boolean;
            deviceCount?: number;
          }>;
        }>('/api/dashboard/sync-requests', {
          headers: authHeaders,
          timeoutMs: 15_000,
        }),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          posts?: { enabled?: boolean; blockedWords?: string[]; allowedWords?: string[] };
          chat?: { enabled?: boolean; blockedWords?: string[]; allowedWords?: string[] };
          blockedWords?: string[];
          allowedWords?: string[];
        }>('/api/dashboard/profanity-rules', {
          headers: authHeaders,
          timeoutMs: 15_000,
        }),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          sqlConfigured?: boolean;
          databaseUrlConfigured?: boolean;
          durableStorageConfigured?: boolean;
          durableStorageReachable?: boolean;
          durableStorageError?: string | null;
          persistenceWarning?: string | null;
          emailConfigured?: boolean;
          geminiConfigured?: boolean;
          dashboardSecretConfigured?: boolean;
          security?: DashboardSecurityStatus | null;
          localHttpTransferMetrics?: LocalHttpTransferMetrics;
          durableTransferMetrics?: DurableTransferMetrics | null;
          dbUsage?: {
            kind?: string;
            bytes: number;
            payloadBytes: number;
            limitBytes: number;
            percent: number;
            level: 'ok' | 'notice' | 'warning' | 'critical';
            egressEstimate?: { measured: boolean; freeTransferLimitBytes: number; estimatedFullDownloadBytes: number; fullDownloadsToLimit: number | null; level: string };
          } | null;
        }>('/api/dashboard/system-status', {
          headers: authHeaders,
          timeoutMs: 15_000,
        }),
      ]);
      if (systemStatusOutcome?.ok && systemStatusOutcome.data) setSystemStatus(systemStatusOutcome.data);

      if (
        outcome.statusCode === 401 ||
        usersOutcome.statusCode === 401 ||
        templatesOutcome.statusCode === 401
      ) {
        resetAuthToLoginGuard(
          isEn
            ? 'Session ended. Please verify via email to reconnect.'
            : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }

      if (outcome.ok && outcome.data && Array.isArray(outcome.data.events)) {
        const nextEvents = outcome.data.events;
        if (outcome.data.isDelta) {
          setEvents((current) => {
            const byId = new Map(current.map((event) => [
              event.sqlRowId ? `sql_${event.sqlRowId}` : String(event.eventId || event.id),
              event,
            ]));
            for (const event of nextEvents) {
              const key = event.sqlRowId ? `sql_${event.sqlRowId}` : String(event.eventId || event.id);
              byId.set(key, event);
            }
            return Array.from(byId.values())
              .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime() ||
                String(b.sqlRowId || b.id).localeCompare(String(a.sqlRowId || a.id)))
              .slice(0, 300);
          });
        } else {
          setEvents(nextEvents);
          setTotalActions(outcome.data.totalActionsCount ?? nextEvents.length);
          setUniqueDevices(outcome.data.uniqueDevicesCount ?? 0);
          setEventWindow({
            source: outcome.data.source || 'local',
            limit: outcome.data.eventWindowLimit || (outcome.data.source === 'sql' ? 200 : 300),
            hasMore: Boolean(outcome.data.hasMore),
          });
        }
        if (outcome.data.cursorSource && Number.isSafeInteger(outcome.data.nextCursor)) {
          eventCursorRef.current = { source: outcome.data.cursorSource, value: outcome.data.nextCursor! };
        }
        setLastUpdated(new Date());

        // Keep selectedEvent synced when modal is open in read mode
        setSelectedEvent((prevSelected) => {
          if (!prevSelected) return null;
          const prevKey = resolveEventKeyId(prevSelected);
          if (!prevKey) return prevSelected;
          const refreshed = nextEvents.find((ev) => resolveEventKeyId(ev) === prevKey);
          return refreshed || prevSelected;
        });
      } else if (!options?.silent && outcome.error) {
        setSyncStatusBanner(outcome.error);
      }

      if (usersOutcome.ok && usersOutcome.data && Array.isArray(usersOutcome.data.users)) {
        setUserWorkspaces(usersOutcome.data.users);
      }
      if (templatesOutcome.ok) {
        for (const id of templatesOutcome.deletedTemplateIds || []) {
          deletedTemplateIdsRef.current.add(id);
        }
        setTemplates(
          templatesOutcome.templates.filter(
            (t) => !deletedTemplateIdsRef.current.has(t.id)
          )
        );
      }
      if (postsOutcome?.ok && postsOutcome?.data && Array.isArray(postsOutcome.data.posts)) {
        const nextPosts = postsOutcome.data.posts;
        if (seenDashPostIdsRef.current === null) {
          seenDashPostIdsRef.current = new Set(nextPosts.map((p: any) => String(p.id)));
        } else {
          const hasNew = nextPosts.some((p: any) => !seenDashPostIdsRef.current!.has(String(p.id)));
          nextPosts.forEach((p: any) => seenDashPostIdsRef.current!.add(String(p.id)));
          if (hasNew) {
            playCommunityNotificationChime('post', notifSoundEnabled);
          }
        }
        setPosts(nextPosts);
        // Pinned-post guard: if a republish reset the welcome post to the
        // factory default, re-push the edit saved on this (owner) device.
        void runPinnedPostGuard(nextPosts);
      }
      if (chatsOutcome?.ok && chatsOutcome?.data && Array.isArray(chatsOutcome.data.messages)) {
        const nextChats = chatsOutcome.data.messages;
        if (seenDashChatIdsRef.current === null) {
          seenDashChatIdsRef.current = new Set(nextChats.map((m: any) => String(m.id)));
        } else {
          const hasNew = nextChats.some((m: any) => !seenDashChatIdsRef.current!.has(String(m.id)));
          nextChats.forEach((m: any) => seenDashChatIdsRef.current!.add(String(m.id)));
          if (hasNew) {
            playCommunityNotificationChime('message', notifSoundEnabled);
          }
        }
        setChats(nextChats);
      }
      if (groupsOutcome?.ok && Array.isArray(groupsOutcome.data?.groups)) {
        setGroups(groupsOutcome.data.groups);
      }
      if (commentsOutcome?.ok && Array.isArray(commentsOutcome.data?.comments)) {
        setPostComments(commentsOutcome.data.comments);
      }
      if (syncRequestsOutcome?.ok && Array.isArray(syncRequestsOutcome.data?.requests)) {
        setSyncRequests(syncRequestsOutcome.data!.requests);
      }
      if (profanityOutcome?.ok && profanityOutcome.data) {
        if (profanityOutcome.data.posts || profanityOutcome.data.chat) {
          const updatedScoped = setScopedProfanityRules({
            ...(profanityOutcome.data.posts ? { posts: profanityOutcome.data.posts } : {}),
            ...(profanityOutcome.data.chat ? { chat: profanityOutcome.data.chat } : {}),
          });
          setScopedProfanity(updatedScoped);
        } else {
          const nextBlocked = Array.isArray(profanityOutcome.data.blockedWords)
            ? profanityOutcome.data.blockedWords
            : [];
          const nextAllowed = Array.isArray(profanityOutcome.data.allowedWords)
            ? profanityOutcome.data.allowedWords
            : [];
          setCustomProfanityRules({ blockedWords: nextBlocked, allowedWords: nextAllowed });
          setScopedProfanity(getScopedProfanityRules());
        }
      }
    } catch (err) {
      if (!options?.silent) {
        setSyncStatusBanner(
          isEn
            ? 'Server temporarily unreachable; preserving active session.'
            : 'تعذر الوصول إلى الخادم مؤقتاً؛ جاري الاحتفاظ بالجلسة الحالية.'
        );
      }
      console.warn('Dashboard fetch error:', err);
    } finally {
      fetchInFlightRef.current = false;
      setIsLoadingData(false);
    }
  };

  // Initial fetch & real-time polling ONLY after OTP session is verified
  useEffect(() => {
    if (!isAuthenticated) return;
    (async () => {
      if (onPushCurrentDeviceSnapshot) {
        try {
          await onPushCurrentDeviceSnapshot();
        } catch {
          // ignore
        }
      }
      void fetchDashboardData(sessionTokenRef.current, { forceAuth: true });
    })();
    const interval = window.setInterval(() => {
      // Gentle polling (weak networks): 15s, never while hidden/offline.
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
      if (!isModalOpenRef.current) {
        void fetchDashboardData(sessionTokenRef.current, { silent: true, forceAuth: true });
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!syncStatusBanner) return;
    const t = window.setTimeout(() => setSyncStatusBanner(null), 5000);
    return () => window.clearTimeout(t);
  }, [syncStatusBanner]);

  // Count unsynced local device activity logs so user can restore/upload prior local actions into dashboard
  const unsyncedLocalLogs = useMemo(() => {
    const localLogs = loadActivityLogs();
    if (!localLogs.length) return [];
    const existingIds = new Set(
      events.flatMap((e) => [e.id, e.eventId].filter(Boolean) as string[])
    );
    return localLogs.filter((log) => {
      if (existingIds.has(log.id)) return false;
      const logTime = new Date(log.timestamp).getTime();
      return !events.some(
        (ev) =>
          ev.actionSummary === log.summary &&
          Math.abs(new Date(ev.timestamp).getTime() - logTime) < 3000
      );
    });
  }, [events]);

  const handlePushLocalLogs = async () => {
    if (!isAuthenticated || unsyncedLocalLogs.length === 0 || isPushingLocalLogs) return;
    setIsPushingLocalLogs(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const profile = loadOperatorProfile();
      let pushed = 0;

      for (const log of unsyncedLocalLogs.slice(0, 60)) {
        const mappedActionType =
          log.action === 'create'
            ? 'CREATE_REPORT'
            : log.action === 'delete'
            ? 'DELETE_REPORT'
            : log.action === 'import'
            ? 'EXPORT_DATA'
            : 'UPDATE_REPORT';

        const outcome = await postJsonToBackendEndpoints('/api/telemetry/report', {
          eventId: log.id,
          deviceId,
          operatorName: log.operatorName || profile.name || (isEn ? 'local_operator' : 'مشغل_محلي'),
          operatorPhone: log.operatorPhone || profile.phone || '',
          actionSummary: log.summary || log.title,
          actionType: mappedActionType,
          version: CURRENT_APP_VERSION,
          timestamp: log.timestamp,
          workOrder: log.workOrder !== '—' ? log.workOrder : undefined,
          reportId: log.reportId,
          payload: {
            id: log.id,
            workOrder: log.workOrder !== '—' ? log.workOrder : undefined,
            reportId: log.reportId,
            changes: log.changes,
            report: {
              id: log.reportId,
              workOrder: log.workOrder !== '—' ? log.workOrder : undefined,
              contractor: log.contractor,
              reportType: log.reportType,
              location: log.location,
              monthYear: log.monthYear,
            },
          },
        });
        if (outcome.ok) pushed += 1;
      }

      if (pushed > 0) {
        setSyncStatusBanner(
          isEn
            ? `Synced ${pushed} operations from local device history to dashboard.`
            : `تمت مزامنة ${pushed} حركة من سجل هذا الجهاز إلى لوحة التحكم.`
        );
        await fetchDashboardData(sessionToken, { forceAuth: true });
      } else {
        setSyncStatusBanner(
          isEn
            ? 'Could not upload local history right now; please retry shortly.'
            : 'تعذر رفع السجل المحلي حالياً، يرجى المحاولة لاحقاً.'
        );
      }
    } finally {
      setIsPushingLocalLogs(false);
    }
  };

  const handleUpdateSessionStayDays = async (nextDays: DashboardSessionStayDays) => {
    setSessionStayDays(nextDays);
    if (!isAuthenticatedRef.current) return;
    setExtendingSession(true);
    try {
      const outcome = await extendDashboardSessionDuration({
        token: sessionTokenRef.current,
        stayDays: nextDays,
      });
      if (outcome.ok) {
        setSessionExpiresAt(outcome.expiresAt || null);
        showToast(
          'success',
          nextDays === 0
            ? isEn
              ? 'Dashboard session set to stay open continuously.'
              : 'تم ضبط جلسة الداشبورد للبقاء مفتوحة باستمرار.'
            : isEn
            ? `Dashboard session extended for ${nextDays} days.`
            : `تم تمديد صلاحية جلسة الداشبورد إلى ${nextDays} أيام.`
        );
      }
    } catch {
      // ignore extend failure silently
    } finally {
      setExtendingSession(false);
    }
  };

  const handleLogout = () => {
    const activeToken = sessionTokenRef.current;
    sessionTokenRef.current = null;
    isAuthenticatedRef.current = false;
    setSessionToken(null);
    setSessionExpiresAt(null);
    setIsAuthenticated(false);
    setEvents([]);
    setUserWorkspaces([]);
    setPosts([]);
    setChats([]);
    setGroups([]);
    setPostComments([]);
    setSyncRequests([]);
    setTemplates([]);
    setRegisteredUsers([]);
    setSelectedUserWorkspace(null);
    setPullConfirmTarget(null);
    setBanModalTarget(null);
    setTotalActions(0);
    setUniqueDevices(0);
    setSelectedEvent(null);
    setIsEditMode(false);
    setEditDraft(null);
    setStep(loadOwnerCredential() ? 'password' : 'email');
    setOtpCode('');
    setInfoMsg(null);
    setErrorMsg(null);
    void logoutDashboardServerSession(activeToken);
  };

  const availablePrograms = useMemo(() => {
    const set = new Set<string>();
    for (const u of userWorkspaces) {
      set.add((u.programName || '').trim() || (isEn ? 'Tracking System' : 'نظام المتابعة'));
    }
    return Array.from(set);
  }, [userWorkspaces, isEn]);

  // ONE merged user list (Youssef 2026-12-18): sync identity + workspace
  // data live on the same card; matching by userKey or phone digits.
  const syncOnlyUsers = useMemo(
    () => getSyncOnlyDashboardUsers(syncRequests, userWorkspaces),
    [syncRequests, userWorkspaces]
  );
  const defaultUserProgram = isEn ? 'Tracking System' : 'نظام المتابعة';
  const userCounts = useMemo(
    () => countDashboardUserRows(userWorkspaces, syncOnlyUsers),
    [userWorkspaces, syncOnlyUsers]
  );
  const filteredUsers = useMemo(
    () => filterDashboardUserRows(userWorkspaces, {
      search: userSearchFilter,
      status: userStatusFilter,
      program: userProgramFilter,
      defaultProgram: defaultUserProgram,
    }),
    [userWorkspaces, userSearchFilter, userStatusFilter, userProgramFilter, defaultUserProgram]
  );
  const filteredSyncOnlyUsers = useMemo(
    () => filterDashboardUserRows(syncOnlyUsers, {
      search: userSearchFilter,
      status: userStatusFilter,
      program: userProgramFilter,
      defaultProgram: defaultUserProgram,
    }),
    [syncOnlyUsers, userSearchFilter, userStatusFilter, userProgramFilter, defaultUserProgram]
  );
  const matchSyncRequest = (u: UserWorkspaceSummaryItem) =>
    syncRequests.find(
      (r) =>
        r.userKey === u.userKey ||
        (dashboardPhoneDigits(r.operatorPhone) && dashboardPhoneDigits(r.operatorPhone) === dashboardPhoneDigits(u.operatorPhone))
    );

  const renderSyncControls = (reqItem: (typeof syncRequests)[number]) => (
    <div className="space-y-2" data-testid={`sync-controls-${reqItem.userKey}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${reqItem.status === 'approved' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : reqItem.status === 'suspended' ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
          {reqItem.status === 'approved' ? (isEn ? 'Sync approved' : 'المزامنة مقبولة') : reqItem.status === 'suspended' ? (isEn ? 'Sync suspended' : 'المزامنة موقوفة') : (isEn ? 'Sync pending review' : 'المزامنة قيد المراجعة')}
        </span>
        <span data-testid={`user-password-state-${reqItem.userKey}`} className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${reqItem.hasPassword ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'bg-slate-500/15 text-slate-600 dark:text-slate-300'}`}>
          {reqItem.hasPassword ? (isEn ? 'Password registered' : 'كلمة السر مسجلة') : (isEn ? 'Password not registered' : 'كلمة السر غير مسجلة')}
        </span>
        {reqItem.passwordResetRequired && (
          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
            {isEn ? 'Password change required' : 'يلزم تغيير كلمة السر'}
          </span>
        )}
        <span className="text-[10px] font-mono text-slate-500">{isEn ? 'Devices:' : 'الأجهزة:'} {reqItem.deviceCount ?? 1}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={syncRequestBusyId === reqItem.userKey || reqItem.status === 'approved'} data-testid={`approve-sync-request-${reqItem.userKey}`} onClick={() => void handleApproveSyncRequest(reqItem.userKey)} className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold disabled:opacity-45 cursor-pointer">
          {isEn ? 'Approve sync' : 'موافقة على المزامنة'}
        </button>
        <button type="button" disabled={syncRequestBusyId === reqItem.userKey || reqItem.status === 'suspended'} data-testid={`suspend-sync-request-${reqItem.userKey}`} onClick={() => void handleSuspendSyncRequest(reqItem.userKey)} className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold disabled:opacity-45 cursor-pointer">
          {isEn ? 'Suspend sync' : 'إيقاف المزامنة'}
        </button>
        <button type="button" disabled={syncRequestBusyId === reqItem.userKey || !reqItem.hasPassword} data-testid={`force-password-change-${reqItem.userKey}`} onClick={() => void handleResetUserPassword(reqItem.userKey, 'force-change')} className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold disabled:opacity-45 cursor-pointer">
          {isEn ? 'Force password change' : 'إلزام تغيير كلمة السر'}
        </button>
        <button type="button" disabled={syncRequestBusyId === reqItem.userKey || !reqItem.hasPassword} data-testid={`reset-user-password-${reqItem.userKey}`} onClick={() => void handleResetUserPassword(reqItem.userKey, 'reset')} className="px-2.5 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-[11px] font-bold disabled:opacity-45 cursor-pointer">
          {isEn ? 'Reset password' : 'إعادة تعيين كلمة السر'}
        </button>
        <button type="button" disabled={syncRequestBusyId === reqItem.userKey || reqItem.status !== 'approved'} data-testid={`generate-recovery-code-${reqItem.userKey}`} onClick={() => void handleGenerateRecoveryCode(reqItem)} className="px-2.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-[11px] font-bold disabled:opacity-45 cursor-pointer">
          {isEn ? 'Generate recovery code' : 'إنشاء رمز استعادة'}
        </button>
        {reqItem.isBanned ? (
          <button type="button" disabled={syncRequestBusyId === reqItem.userKey} data-testid={`unblock-sync-user-${reqItem.userKey}`} onClick={() => void handleUnblockSyncUser(reqItem)} className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold disabled:opacity-45 cursor-pointer">
            {isEn ? 'Unblock' : 'فك الحظر'}
          </button>
        ) : (
          <button type="button" disabled={syncRequestBusyId === reqItem.userKey} data-testid={`block-sync-user-${reqItem.userKey}`} onClick={() => void handleBlockSyncUser(reqItem)} className="px-2.5 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 text-white text-[11px] font-bold disabled:opacity-45 cursor-pointer">
            {isEn ? 'Block' : 'حظر'}
          </button>
        )}
        <button type="button" disabled={syncRequestBusyId === reqItem.userKey} data-testid={`delete-sync-user-${reqItem.userKey}`} onClick={() => void handleDeleteSyncUser(reqItem)} className="px-2.5 py-1.5 rounded-lg border border-rose-500 text-rose-700 dark:text-rose-300 text-[11px] font-bold disabled:opacity-45 cursor-pointer">
          {isEn ? 'Delete user' : 'حذف المستخدم'}
        </button>
      </div>
    </div>
  );

  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q) ||
        (t.programName || '').toLowerCase().includes(q) ||
        (t.createdByName || '').toLowerCase().includes(q)
    );
  }, [templates, templateSearch]);

  const handleToggleTemplateActive = async (tpl: OwnerManagedTemplate) => {
    const res = await updateOwnerDashboardTemplate(
      tpl.id,
      { isActive: !tpl.isActive },
      buildAuthHeaders() || {}
    );
    if (res.ok && res.template) {
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? res.template! : t)));
      showToast(
        'success',
        res.template.isActive
          ? isEn
            ? `Enabled template "${tpl.name}".`
            : `تم تفعيل القالب "${tpl.name}".`
          : isEn
          ? `Disabled template "${tpl.name}".`
          : `تم تعطيل القالب "${tpl.name}".`
      );
    } else {
      showToast('error', res.error || (isEn ? 'Failed to update template status.' : 'تعذر تحديث حالة القالب.'));
    }
  };

  const handleSaveTemplateEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTemplate || !editTemplateDraft || savingTemplate) return;
    setSavingTemplate(true);
    try {
      const res = await updateOwnerDashboardTemplate(
        editingTemplate.id,
        {
          name: editTemplateDraft.name.trim(),
          description: editTemplateDraft.description.trim(),
          programName: editTemplateDraft.programName.trim(),
          category: editTemplateDraft.category,
          isActive: editTemplateDraft.isActive,
        },
        buildAuthHeaders() || {}
      );
      if (res.ok && res.template) {
        setTemplates((prev) => prev.map((t) => (t.id === res.template!.id ? res.template! : t)));
        setEditingTemplate(null);
        setEditTemplateDraft(null);
        showToast('success', isEn ? 'Template changes saved successfully.' : 'تم حفظ تعديلات القالب بنجاح.');
      } else {
        showToast('error', res.error || (isEn ? 'Could not save template changes.' : 'تعذر حفظ تعديلات القالب.'));
      }
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleSaveNewTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTemplateDraft.name.trim();
    if (!name || savingNewTemplate) return;
    setSavingNewTemplate(true);
    try {
      // Always created INACTIVE — adding a template never force-activates it
      // for anyone. The owner enables it explicitly; each user still applies
      // it themselves («كل قالب على روحه»). راجع الثبات: «كل قالب على روحه».
      const res = await createOwnerDashboardTemplate(
        {
          name,
          description: newTemplateDraft.description.trim(),
          programName:
            newTemplateDraft.programName.trim() ||
            (isEn ? 'Tracking System' : 'نظام المتابعة'),
          category: newTemplateDraft.category,
        },
        buildAuthHeaders() || {}
      );
      if (res.ok && res.template) {
        setTemplates((prev) => [res.template!, ...prev]);
        setShowAddTemplate(false);
        setNewTemplateDraft({ name: '', description: '', programName: '', category: 'custom' });
        showToast(
          'success',
          isEn
            ? `Template "${name}" added (inactive — enable it when ready).`
            : `تمت إضافة القالب "${name}" (غير مفعّل — فعّله عندما تريد).`
        );
      } else {
        showToast('error', res.error || (isEn ? 'Could not add template.' : 'تعذر إضافة القالب.'));
      }
    } finally {
      setSavingNewTemplate(false);
    }
  };


  const handleAddCodeTemplateFromDashboard = async (tpl: PublicSharedTemplate) => {
    if (!tpl.codeDefinition) return;
    const res = await createOwnerDashboardTemplate(
      {
        name: tpl.codeDefinition.name,
        description: tpl.codeDefinition.description || tpl.description,
        programName: tpl.codeDefinition.page?.title || tpl.codeDefinition.name,
        category: 'custom',
        kind: 'code',
        codeDefinition: tpl.codeDefinition,
        customColumns: tpl.codeDefinition.columns.map((c) => ({ id: c.id, name: c.name, type: c.type })),
        // Owner publishes it from the dashboard, so it appears in the program
        // gallery; each user still applies it themselves.
        isActive: true,
      },
      buildAuthHeaders() || {}
    );
    if (res.ok && res.template) {
      setTemplates((prev) => [res.template!, ...prev]);
      showToast(
        'success',
        isEn
          ? `Code template "${res.template.name}" added and visible in the program.`
          : `تمت إضافة قالب الكود «${res.template.name}» وأصبح ظاهراً في البرنامج.`
      );
    } else {
      showToast('error', res.error || (isEn ? 'Could not add code template.' : 'تعذر إضافة قالب الكود.'));
    }
  };

  const handleConfirmDeleteTemplate = async (tplId: string) => {
    const res = await deleteOwnerDashboardTemplate(tplId, buildAuthHeaders() || {});
    if (res.ok) {
      deletedTemplateIdsRef.current.add(tplId);
      setTemplates((prev) => prev.filter((t) => t.id !== tplId));
      setConfirmDeleteTplId(null);
      showToast(
        'success',
        isEn
          ? 'Template permanently deleted — it will not return to the dashboard or gallery. Users who already applied it keep their copy and data.'
          : 'تم حذف القالب نهائياً ولن يرجع في الداشبورد أو المعرض. من طبّقه بالفعل يبقى عنده ببياناته.'
      );
    } else {
      showToast('error', res.error || (isEn ? 'Could not delete template.' : 'تعذر حذف القالب.'));
    }
  };

  const handleConfirmOwnerReportDelete = async () => {
    if (!pendingReportDelete || deletingReportBusy || !isAuthenticatedRef.current) return;
    setDeletingReportBusy(true);
    try {
      const { userKey, reportId, mode } = pendingReportDelete;
      const outcome = await deleteJsonFromBackendEndpoints<{
        ok?: boolean;
        workspace?: StoredUserWorkspaceClient;
        error?: string;
      }>(
        `/api/dashboard/users/${encodeURIComponent(userKey)}/reports/${encodeURIComponent(reportId)}?mode=${encodeURIComponent(mode)}`,
        {
          headers: buildAuthHeaders(),
          timeoutMs: 15_000,
        }
      );

      if (outcome.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }

      if (!outcome.ok) {
        showToast('error', outcome.error || (isEn ? 'Could not execute delete.' : 'تعذر تنفيذ الحذف.'));
        return;
      }

      setSelectedUserWorkspace((prev) =>
        prev && prev.userKey === userKey
          ? {
              ...prev,
              reports: (prev.reports || []).filter((r) => r.id !== reportId),
              reportsCount: Math.max(0, (prev.reports?.length || 1) - 1),
            }
          : prev
      );
      setUserWorkspaces((prev) =>
        prev.map((u) =>
          u.userKey === userKey
            ? { ...u, reportsCount: Math.max(0, u.reportsCount - 1) }
            : u
        )
      );
      setPendingReportDelete(null);
      showToast(
        'success',
        mode === 'dashboard_and_user'
          ? isEn
            ? 'Deleted from dashboard and queued remote deletion on user device.'
            : 'تم حذف السجل من الداش بورد وجدولة حذفه من جهاز المستخدم فوراً.'
          : isEn
          ? 'Deleted from dashboard only; kept on user device.'
          : 'تم حذف السجل من الداش بورد فقط مع بقائه على جهاز المستخدم.'
      );
      void fetchDashboardData(sessionTokenRef.current, { silent: true, forceAuth: true });
    } finally {
      setDeletingReportBusy(false);
    }
  };

  const openBanModal = (user: UserWorkspaceSummaryItem) => {
    setBanModalTarget(user);
    setBanReasonInput(user.bannedReason || '');
  };

  const handleConfirmBanUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!banModalTarget || banBusy || !isAuthenticatedRef.current) return;
    setBanBusy(true);
    try {
      const outcome = await banDashboardUser(
        banModalTarget.userKey,
        {
          reason: banReasonInput.trim() || (isEn ? 'Field policy violation' : 'مخالفة سياسة التشغيل الميداني'),
          deviceId: banModalTarget.deviceId,
          operatorName: banModalTarget.operatorName,
          operatorPhone: banModalTarget.operatorPhone,
        },
        buildAuthHeaders()
      );
      if (outcome.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }
      if (!outcome.ok) {
        setSyncStatusBanner(outcome.error || (isEn ? 'Could not ban user.' : 'تعذر حظر المستخدم المحدد.'));
        return;
      }
      const label = banModalTarget.operatorName || banModalTarget.deviceId;
      const reasonSaved = outcome.data?.ban?.reason || banReasonInput.trim() || (isEn ? 'Banned by owner' : 'حظر من المالك');
      setUserWorkspaces((prev) =>
        prev.map((u) =>
          u.userKey === banModalTarget.userKey
            ? {
                ...u,
                isBanned: true,
                bannedAt: outcome.data?.ban?.bannedAt || new Date().toISOString(),
                bannedReason: reasonSaved,
                bannedBy: outcome.data?.ban?.bannedBy || OWNER_EMAIL,
              }
            : u
        )
      );
      setSelectedUserWorkspace((prev) =>
        prev && prev.userKey === banModalTarget.userKey
          ? {
              ...prev,
              isBanned: true,
              bannedAt: outcome.data?.ban?.bannedAt || new Date().toISOString(),
              bannedReason: reasonSaved,
            }
          : prev
      );
      setBanModalTarget(null);
      setBanReasonInput('');
      setSyncStatusBanner(
        isEn
          ? `Banned account/device (${label}) and halted sync.`
          : `تم حظر حساب/جهاز (${label}) وإيقاف مزامنته بنجاح.`
      );
      void fetchDashboardData(sessionTokenRef.current, { silent: true, forceAuth: true });
    } finally {
      setBanBusy(false);
    }
  };

  const handleUnbanUser = async (user: UserWorkspaceSummaryItem) => {
    if (banBusy || !isAuthenticatedRef.current) return;
    setBanBusy(true);
    setLoadingUserKey(user.userKey);
    try {
      const outcome = await unbanDashboardUser(user.userKey, buildAuthHeaders());
      if (outcome.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }
      if (!outcome.ok) {
        setSyncStatusBanner(outcome.error || (isEn ? 'Could not unban user.' : 'تعذر فك الحظر عن المستخدم المحدد.'));
        return;
      }
      const label = user.operatorName || user.deviceId;
      setUserWorkspaces((prev) =>
        prev.map((u) =>
          u.userKey === user.userKey
            ? { ...u, isBanned: false, bannedAt: undefined, bannedReason: undefined, bannedBy: undefined }
            : u
        )
      );
      setSelectedUserWorkspace((prev) =>
        prev && prev.userKey === user.userKey
          ? { ...prev, isBanned: false, bannedAt: undefined, bannedReason: undefined, bannedBy: undefined }
          : prev
      );
      setSyncStatusBanner(
        isEn ? `Unbanned (${label}) and restored sync.` : `تم فك الحظر عن (${label}) واستعادة صلاحية المزامنة.`
      );
      void fetchDashboardData(sessionTokenRef.current, { silent: true, forceAuth: true });
    } finally {
      setBanBusy(false);
      setLoadingUserKey(null);
    }
  };

  const applyDatePreset = (preset: 'today' | '24h' | '7d' | 'month' | 'clear') => {
    if (preset === 'clear') {
      setDateFilterFrom('');
      setDateFilterTo('');
      return;
    }
    const now = new Date();
    if (preset === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0);
      setDateFilterFrom(formatLocalDatetimeInput(start));
      setDateFilterTo(formatLocalDatetimeInput(now));
      return;
    }
    if (preset === '24h') {
      const start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      setDateFilterFrom(formatLocalDatetimeInput(start));
      setDateFilterTo(formatLocalDatetimeInput(now));
      return;
    }
    if (preset === '7d') {
      const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      setDateFilterFrom(formatLocalDatetimeInput(start));
      setDateFilterTo(formatLocalDatetimeInput(now));
      return;
    }
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0);
    setDateFilterFrom(formatLocalDatetimeInput(monthStart));
    setDateFilterTo(formatLocalDatetimeInput(now));
  };

  const fetchSingleUserWorkspace = async (
    userKey: string
  ): Promise<StoredUserWorkspaceClient | null> => {
    if (!isAuthenticated) return null;
    if (selectedUserWorkspace && selectedUserWorkspace.userKey === userKey) {
      return selectedUserWorkspace;
    }
    setLoadingUserKey(userKey);
    try {
      const outcome = await getJsonFromBackendEndpoints<{
        ok?: boolean;
        workspace?: StoredUserWorkspaceClient;
        error?: string;
      }>(`/api/dashboard/users/${encodeURIComponent(userKey)}`, {
        headers: buildAuthHeaders(),
        timeoutMs: 30_000,
      });

      if (outcome.statusCode === 401) {
        purgeLegacyClientSessionStorage();
        setSessionToken(null);
        setIsAuthenticated(false);
        setStep(loadOwnerCredential() ? 'password' : 'email');
        setErrorMsg(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return null;
      }

      if (!outcome.ok || !outcome.data?.workspace) {
        setSyncStatusBanner(outcome.error || (isEn ? 'Could not fetch user workspace.' : 'تعذر جلب بيانات المستخدم المحدد.'));
        return null;
      }
      return outcome.data.workspace;
    } finally {
      setLoadingUserKey(null);
    }
  };

  const handleInspectUser = async (userKey: string) => {
    const ws = await fetchSingleUserWorkspace(userKey);
    if (!ws) return;
    setSelectedUserWorkspace(ws);
  };

  const handlePreparePullUser = async (userKey: string) => {
    const ws = await fetchSingleUserWorkspace(userKey);
    if (!ws) return;
    setPullConfirmTarget(ws);
  };

  const handleDirectPullUser = async (userKey: string, openAfter = false) => {
    if (!isAuthenticated || directPullingKey) return;
    setDirectPullingKey(userKey);
    try {
      const outcome = await postJsonToBackendEndpoints<{
        ok?: boolean;
        pulledAt?: string;
        workspace?: StoredUserWorkspaceClient;
        error?: string;
      }>(
        `/api/dashboard/users/${encodeURIComponent(userKey)}/direct-pull`,
        {},
        { headers: buildAuthHeaders(), timeoutMs: 30_000 }
      );
      if (outcome.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }
      if (!outcome.ok || !outcome.data?.workspace) {
        showToast('error', outcome.error || (isEn ? 'Direct pull failed.' : 'تعذر السحب المباشر لبيانات المستخدم.'));
        return;
      }
      const ws = outcome.data.workspace;
      const count = Array.isArray(ws.reports) ? ws.reports.length : 0;
      setUserWorkspaces((prev) =>
        prev.map((u) =>
          u.userKey === userKey
            ? {
                ...u,
                reportsCount: count,
                lastSyncedAt: ws.lastSyncedAt || outcome.data?.pulledAt || u.lastSyncedAt,
              }
            : u
        )
      );
      if (openAfter || selectedUserWorkspace?.userKey === userKey) {
        setSelectedUserWorkspace(ws);
      }
      showToast(
        'success',
        isEn
          ? `Direct pull succeeded (${count} reports) for "${ws.operatorName || userKey}".`
          : `تم السحب المباشر (${count} بلاغ) للمستخدم "${ws.operatorName || userKey}" بنجاح.`
      );
    } finally {
      setDirectPullingKey(null);
    }
  };

  const handleApproveSyncRequest = async (userKey: string) => {
    if (!isAuthenticated || syncRequestBusyId) return;
    setSyncRequestBusyId(userKey);
    try {
      let res = await postJsonToBackendEndpoints<{ ok?: boolean; userKey?: string; status?: string; error?: string; code?: string }>(
        `/api/dashboard/users/${encodeURIComponent(userKey)}/approve`,
        {},
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (
        res.statusCode === 409 &&
        res.data?.code === 'duplicate_phone_transfer_required' &&
        window.confirm(
          isEn
            ? 'Another sync-approved device uses the same phone number. Transfer sync to this device and suspend the old one?'
            : 'يوجد جهاز آخر مزامنته معتمدة بنفس رقم الهاتف. هل تريد نقل المزامنة إلى هذا الجهاز وإيقاف القديم؟'
        )
      ) {
        res = await postJsonToBackendEndpoints<{ ok?: boolean; userKey?: string; status?: string; error?: string; code?: string }>(
          `/api/dashboard/users/${encodeURIComponent(userKey)}/approve`,
          { transfer: true },
          { headers: buildAuthHeaders(), timeoutMs: 15_000 }
        );
      }
      if (res.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.'
        );
        return;
      }
      if (res.ok && res.data?.userKey) {
        setSyncRequests((prev) =>
          prev.map((r) => (r.userKey === userKey ? { ...r, status: res.data!.status as 'approved' | 'suspended' | 'pending', updatedAt: new Date().toISOString() } : r))
        );
        showToast('success', isEn ? 'Sync approved.' : 'تمت الموافقة على المزامنة بنجاح.');
      } else {
        showToast('error', res.error || (isEn ? 'Could not approve sync.' : 'تعذر اعتماد المزامنة.')); 
      }
    } finally {
      setSyncRequestBusyId(null);
    }
  };

  const handleSuspendSyncRequest = async (userKey: string) => {
    if (!isAuthenticated || syncRequestBusyId) return;
    setSyncRequestBusyId(userKey);
    try {
      const res = await postJsonToBackendEndpoints<{ ok?: boolean; userKey?: string; status?: string; error?: string }>(
        `/api/dashboard/users/${encodeURIComponent(userKey)}/suspend`,
        {},
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (res.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.'
        );
        return;
      }
      if (res.ok && res.data?.userKey) {
        setSyncRequests((prev) =>
          prev.map((r) => (r.userKey === userKey ? { ...r, status: res.data!.status as 'approved' | 'suspended' | 'pending', updatedAt: new Date().toISOString() } : r))
        );
        showToast('info', isEn ? 'Sync suspended.' : 'تم إيقاف المزامنة.');
      } else {
        showToast('error', res.error || (isEn ? 'Could not suspend sync.' : 'تعذر إيقاف المزامنة.'));
      }
    } finally {
      setSyncRequestBusyId(null);
    }
  };

  const handleBlockSyncUser = async (reqItem: (typeof syncRequests)[number]) => {
    if (!isAuthenticated || syncRequestBusyId) return;
    const label = reqItem.operatorName || reqItem.userKey;
    const confirmed = window.confirm(
      isEn
        ? `Block (${label})? They will not be able to sync or send a new sync request until you unblock them.`
        : `حظر (${label})؟ لن يستطيع المزامنة أو إرسال طلب مزامنة جديد حتى تفك الحظر عنه.`
    );
    if (!confirmed) return;
    setSyncRequestBusyId(reqItem.userKey);
    try {
      const outcome = await banDashboardUser(
        reqItem.userKey,
        {
          deviceId: reqItem.deviceId,
          operatorName: reqItem.operatorName,
          operatorPhone: reqItem.operatorPhone,
          reason: isEn ? 'Blocked by owner from dashboard' : 'حظر من المالك من الداشبورد',
        },
        buildAuthHeaders()
      );
      if (outcome.statusCode === 401) {
        resetAuthToLoginGuard(isEn ? 'Session ended.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
        return;
      }
      if (outcome.ok) {
        setSyncRequests((prev) =>
          prev.map((r) => (r.userKey === reqItem.userKey ? { ...r, isBanned: true } : r))
        );
        showToast('success', isEn ? `Blocked (${label}).` : `تم حظر (${label}) ومنعه من المزامنة.`);
      } else {
        showToast('error', outcome.error || (isEn ? 'Could not block user.' : 'تعذر حظر المستخدم.'));
      }
    } finally {
      setSyncRequestBusyId(null);
    }
  };

  const handleUnblockSyncUser = async (reqItem: (typeof syncRequests)[number]) => {
    if (!isAuthenticated || syncRequestBusyId) return;
    const label = reqItem.operatorName || reqItem.userKey;
    setSyncRequestBusyId(reqItem.userKey);
    try {
      const outcome = await unbanDashboardUser(reqItem.userKey, buildAuthHeaders());
      if (outcome.statusCode === 401) {
        resetAuthToLoginGuard(isEn ? 'Session ended.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
        return;
      }
      if (outcome.ok) {
        setSyncRequests((prev) =>
          prev.map((r) =>
            r.userKey === reqItem.userKey
              ? { ...r, isBanned: false, bannedAt: undefined, bannedReason: undefined }
              : r
          )
        );
        showToast('success', isEn ? `Unblocked (${label}).` : `تم فك الحظر عن (${label}).`);
      } else {
        showToast('error', outcome.error || (isEn ? 'Could not unblock user.' : 'تعذر فك الحظر.'));
      }
    } finally {
      setSyncRequestBusyId(null);
    }
  };

  const handleDeleteSyncUser = async (reqItem: (typeof syncRequests)[number]) => {
    if (!isAuthenticated || syncRequestBusyId) return;
    const label = reqItem.operatorName || reqItem.userKey;
    const confirmed = window.confirm(
      isEn
        ? `Delete (${label}) completely? Their sync identity and server data are removed and they are blocked, so re-syncing cannot bring them back. Only unblocking + a new sync request you approve can restore them.`
        : `حذف (${label}) نهائياً؟ تُحذف هويته للمزامنة وبياناته من الخادم ويُحظر، فلا يرجع تلقائياً حتى لو حاولت بياناته التزامن. لا يعود إلا بفك الحظر ثم طلب مزامنة جديد توافق عليه.`
    );
    if (!confirmed) return;
    setSyncRequestBusyId(reqItem.userKey);
    try {
      const outcome = await deleteJsonFromBackendEndpoints<{ ok?: boolean; error?: string }>(
        `/api/dashboard/users/${encodeURIComponent(reqItem.userKey)}`,
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (outcome.statusCode === 401) {
        resetAuthToLoginGuard(isEn ? 'Session ended.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
        return;
      }
      if (outcome.ok) {
        setSyncRequests((prev) => prev.filter((r) => r.userKey !== reqItem.userKey));
        setUserWorkspaces((prev) => prev.filter((u) => u.userKey !== reqItem.userKey));
        showToast(
          'success',
          isEn ? `Deleted and blocked (${label}).` : `تم حذف وحظر (${label}) ولن يرجع تلقائياً.`
        );
      } else {
        showToast('error', outcome.error || (isEn ? 'Could not delete user.' : 'تعذر حذف المستخدم.'));
      }
    } finally {
      setSyncRequestBusyId(null);
    }
  };

  const handleResetUserPassword = async (
    userKey: string,
    mode: 'reset' | 'force-change'
  ) => {
    if (!isAuthenticated || syncRequestBusyId) return;
    const confirmed = window.confirm(
      mode === 'reset'
        ? isEn
          ? 'Reset this sync password? They must set a new one on their sync-approved device before syncing. The current password cannot be viewed.'
          : 'إعادة تعيين كلمة سر المزامنة؟ سيعيّن كلمة جديدة على جهازه المعتمد للمزامنة قبل المزامنة. لا يمكن عرض كلمة السر الحالية.'
        : isEn
          ? 'Force this user to change their password at next login?'
          : 'إلزام هذا المستخدم بتغيير كلمة السر عند الدخول التالي؟'
    );
    if (!confirmed) return;
    setSyncRequestBusyId(userKey);
    try {
      const res = await postJsonToBackendEndpoints<{
        ok?: boolean;
        error?: string;
        user?: { hasPassword?: boolean; passwordResetRequired?: boolean };
      }>(
        `/api/dashboard/users/${encodeURIComponent(userKey)}/password/reset`,
        { mode },
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (res.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.'
        );
        return;
      }
      if (res.ok) {
        setSyncRequests((prev) =>
          prev.map((r) =>
            r.userKey === userKey
              ? {
                  ...r,
                  hasPassword: res.data?.user?.hasPassword ?? (mode === 'force-change' ? r.hasPassword : false),
                  passwordResetRequired: true,
                }
              : r
          )
        );
        showToast(
          'success',
          mode === 'reset'
            ? isEn
              ? 'Password reset. The user will set a new one at login.'
              : 'تمت إعادة تعيين كلمة السر. سيعيّن المستخدم كلمة جديدة عند الدخول.'
            : isEn
              ? 'User must change password at next login.'
              : 'سيُلزم المستخدم بتغيير كلمة السر عند الدخول التالي.'
        );
      } else {
        showToast('error', res.error || (isEn ? 'Could not reset password.' : 'تعذر إعادة تعيين كلمة السر.'));
      }
    } finally {
      setSyncRequestBusyId(null);
    }
  };

  const handleGenerateRecoveryCode = async (reqItem: (typeof syncRequests)[number]) => {
    if (!isAuthenticated || syncRequestBusyId || reqItem.status !== 'approved') return;
    setSyncRequestBusyId(reqItem.userKey);
    try {
      const res = await postJsonToBackendEndpoints<{
        ok?: boolean;
        code?: string;
        expiresAt?: string;
        error?: string;
      }>(
        `/api/dashboard/users/${encodeURIComponent(reqItem.userKey)}/password/recovery-code`,
        {},
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (res.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.'
        );
        return;
      }
      if (res.ok && res.data?.code && res.data.expiresAt) {
        setRecoveryCodeReveal({ userKey: reqItem.userKey, code: res.data.code, expiresAt: res.data.expiresAt });
      } else {
        showToast('error', res.error || (isEn ? 'Could not generate recovery code.' : 'تعذر إنشاء رمز الاستعادة.'));
      }
    } finally {
      setSyncRequestBusyId(null);
    }
  };

  const handleSaveScopedProfanityRules = async (nextRules: ScopedProfanityRulesConfig) => {
    if (!isAuthenticated || savingProfanityRules) return;
    setSavingProfanityRules(true);
    try {
      const res = await putJsonToBackendEndpoints<{
        ok?: boolean;
        posts?: ScopedProfanityRulesConfig['posts'];
        chat?: ScopedProfanityRulesConfig['chat'];
        error?: string;
      }>(
        '/api/dashboard/profanity-rules',
        { posts: nextRules.posts, chat: nextRules.chat },
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (res.statusCode === 401) {
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.'
        );
        return;
      }
      if (res.ok && res.data) {
        const synced = setScopedProfanityRules({
          posts: res.data.posts || nextRules.posts,
          chat: res.data.chat || nextRules.chat,
        });
        setScopedProfanity(synced);
        showToast(
          'success',
          isEn
            ? 'Saved and propagated Posts & Chat filter rules immediately.'
            : 'تم حفظ وتحديث قواعد فلاتر البوستات والمحادثات وتعميمها فوراً.'
        );
      } else {
        showToast('error', res.error || (isEn ? 'Could not save filter rules.' : 'تعذر حفظ قواعد الفلتر.'));
      }
    } finally {
      setSavingProfanityRules(false);
    }
  };

  const handleConfirmPullUser = (mode: 'merge' | 'replace') => {
    if (!pullConfirmTarget || !onPullUserWorkspace) return;
    const res = onPullUserWorkspace(pullConfirmTarget, mode);
    const label = pullConfirmTarget.operatorName || pullConfirmTarget.deviceId;
    setSyncStatusBanner(
      mode === 'replace'
        ? isEn
          ? `Replaced your workspace with (${label}) — ${res.totalCount} reports.`
          : `تم سحب واستبدال بياناتك ببيانات المستخدم (${label}) — ${res.totalCount} بلاغ.`
        : isEn
        ? `Merged data from (${label}): ${res.addedCount} new reports (${res.totalCount} total).`
        : `تم سحب ودمج بيانات المستخدم (${label}): ${res.addedCount} بلاغ جديد (الإجمالي ${res.totalCount}).`
    );
    setPullConfirmTarget(null);
  };

  const handleExportUserExcel = async (userKey: string) => {
    if (exportingUserKey === userKey) return;
    setExportingUserKey(userKey);
    try {
      const ws = await fetchSingleUserWorkspace(userKey);
      if (!ws) return;
      const cols: CustomColumn[] = Array.isArray(ws.customColumns)
        ? ws.customColumns.map((c) => ({
            id: c.id,
            name: c.name,
            type: normalizeCustomColumnType(c.type),
          }))
        : [];
      const blob = await exportReportsToExcelBlob(ws.reports || [], cols, {
        mode: 'all_single_sheet',
        columnTitles: ws.columnTitles || {},
        programName: ws.programName,
      });
      const safeName = (ws.operatorName || ws.deviceId || 'user')
        .replace(/[^\w\u0600-\u06FF-]/g, '_')
        .slice(0, 32);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(blob, `user_${safeName}_reports_${stamp}.xlsx`);
      setSyncStatusBanner(
        isEn
          ? `Exported ${ws.reports?.length || 0} reports for (${ws.operatorName}) to Excel.`
          : `تم تصدير ${ws.reports?.length || 0} بلاغ للمستخدم (${ws.operatorName}) إلى Excel.`
      );
    } catch (err) {
      setSyncStatusBanner(
        err instanceof Error
          ? err.message
          : isEn
          ? 'Could not export Excel file for user.'
          : 'تعذر تصدير ملف Excel للمستخدم.'
      );
    } finally {
      setExportingUserKey(null);
    }
  };

  const handleExportUserJson = async (userKey: string) => {
    const ws = await fetchSingleUserWorkspace(userKey);
    if (!ws) return;
    const blob = new Blob([JSON.stringify(ws, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const safeName = (ws.operatorName || ws.deviceId || 'user')
      .replace(/[^\w\u0600-\u06FF-]/g, '_')
      .slice(0, 32);
    triggerBlobDownload(blob, `user_${safeName}_workspace_${new Date().toISOString().slice(0, 10)}.json`);
  };

  const handleExportAllUsersExcel = async () => {
    if (isExportingAllUsers || userWorkspaces.length === 0) return;
    setIsExportingAllUsers(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = isEn ? 'Follow-Up System' : 'نظام المتابعة';
      workbook.created = new Date();

      let exportedCount = 0;
      for (const summary of userWorkspaces) {
        const ws = await fetchSingleUserWorkspace(summary.userKey);
        if (!ws || !Array.isArray(ws.reports) || ws.reports.length === 0) continue;

        let sheetName = (ws.operatorName || ws.deviceId || `User_${exportedCount + 1}`)
          .replace(/[:\\\/\?\*\[\]]/g, '_')
          .slice(0, 31);

        let uniqueName = sheetName;
        let suffix = 1;
        while (workbook.getWorksheet(uniqueName)) {
          uniqueName = `${sheetName.slice(0, 27)}_${suffix++}`;
        }

        const wsSheet = workbook.addWorksheet(uniqueName, {
          views: [{ rightToLeft: !isEn }],
        });

        const headers = isEn
          ? [
              '#',
              'Report ID',
              'Contractor',
              'Report Type',
              'Location',
              'Work Order',
              'Operation Date',
              'Operation Start Time',
              'WhatsApp Received Time',
              'Assignment Date',
              'Assignment Time',
              'Assignment Delay (minutes)',
              'Report Issue',
              'Assignment Issue',
              'Month',
            ]
          : [
          'م',
          'رقم البلاغ',
          'المقاول',
          'نوع البلاغ',
          'الموقع',
          'أمر العمل',
          'تاريخ العملية',
          'وقت بدء العملية',
          'وقت استلام واتساب',
          'تاريخ الإسناد',
          'وقت الإسناد',
          'تأخير الإسناد (دقيقة)',
          'مشكلة البلاغ',
          'مشكلة الإسناد',
          'الشهر',
        ];
        wsSheet.addRow(headers);
        const headerRow = wsSheet.getRow(1);
        headerRow.height = 28;
        headerRow.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
          cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        });

        ws.reports.forEach((r, idx) => {
          const rowData = [
            idx + 1,
            r.id || '',
            r.contractor || '',
            r.reportType || '',
            r.location || '',
            r.workOrder || '',
            r.operationDate || '',
            r.operationStartTime || '',
            r.whatsappReceivedTime || '',
            r.assignmentDate || '',
            r.assignmentTime || '',
            typeof r.assignmentDelayMinutes === 'number' ? r.assignmentDelayMinutes : '',
            r.reportIssue || '',
            r.assignmentIssue || '',
            r.monthYear || '',
          ];
          wsSheet.addRow(rowData);
        });

        exportedCount++;
      }

      if (exportedCount === 0) {
        setSyncStatusBanner(
          isEn
            ? 'No registered report data available for any user to export.'
            : 'لا توجد بيانات بلاغات مسجلة لأي من المستخدمين للتصدير.'
        );
        return;
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const stamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(blob, `all_users_workspaces_export_${stamp}.xlsx`);
      setSyncStatusBanner(
        isEn
          ? `Successfully exported ${exportedCount} user workspaces into one Excel workbook.`
          : `تم تصدير بيانات ${exportedCount} مستخدم في ملف Excel شامل بنجاح.`
      );
    } catch (err) {
      setSyncStatusBanner(
        err instanceof Error
          ? err.message
          : isEn
          ? 'Could not export all user workspaces at once.'
          : 'تعذر تصدير بيانات المستخدمين دفعة واحدة.'
      );
    } finally {
      setIsExportingAllUsers(false);
    }
  };

  const handleDeleteUserWorkspace = async (userKey: string) => {
    if (!isAuthenticated) return;
    setLoadingUserKey(userKey);
    try {
      const outcome = await deleteJsonFromBackendEndpoints<{ ok?: boolean; error?: string }>(
        `/api/dashboard/users/${encodeURIComponent(userKey)}`,
        {
          headers: buildAuthHeaders(),
          timeoutMs: 15_000,
        }
      );
      if (outcome.statusCode === 401) {
        purgeLegacyClientSessionStorage();
        setSessionToken(null);
        setIsAuthenticated(false);
        setStep(loadOwnerCredential() ? 'password' : 'email');
        setErrorMsg(
          isEn
            ? 'Session ended. Please verify via email.'
            : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }
      if (!outcome.ok) {
        setSyncStatusBanner(outcome.error || (isEn ? 'Could not delete user workspace.' : 'تعذر حذف مساحة عمل المستخدم.'));
        return;
      }
      setUserWorkspaces((prev) => prev.filter((u) => u.userKey !== userKey));
      setSyncRequests((prev) => prev.filter((r) => r.userKey !== userKey));
      if (selectedUserWorkspace?.userKey === userKey) {
        setSelectedUserWorkspace(null);
      }
      setConfirmDeleteUserKey(null);
      setSyncStatusBanner(isEn ? 'User deleted and blocked; re-syncing cannot bring them back.' : 'تم حذف وحظر المستخدم، ولن يرجع تلقائياً بالمزامنة.');
    } finally {
      setLoadingUserKey(null);
    }
  };

  const handlePushOwnSnapshot = async () => {
    if (!onPushCurrentDeviceSnapshot || isPushingSnapshot) return;
    setIsPushingSnapshot(true);
    try {
      const ok = await onPushCurrentDeviceSnapshot();
      if (ok) {
        setSyncStatusBanner(
          isEn
            ? 'Pushed latest data and reports from this device to users registry.'
            : 'تم رفع أحدث بيانات وبلاغات هذا الجهاز إلى سجل المستخدمين.'
        );
        await fetchDashboardData(sessionToken, { silent: true, forceAuth: true });
      } else {
        setSyncStatusBanner(
          isEn
            ? 'Could not upload device snapshot now; check connection.'
            : 'تعذر رفع بيانات الجهاز حالياً، تأكد من الاتصال.'
        );
      }
    } finally {
      setIsPushingSnapshot(false);
    }
  };

  // User management handlers — same backend-origins helpers as every
  // other dashboard call (raw relative fetch broke on native/file
  // origins), and failures are shown to the owner, never swallowed.
  const fetchRegisteredUsers = async () => {
    const token = sessionTokenRef.current;
    if (!token) return;
    const res = await getJsonFromBackendEndpoints<{ users?: typeof registeredUsers }>(
      '/api/dashboard/registered-users',
      { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 15_000 }
    );
    if (res.ok && res.data) {
      setRegisteredUsers(res.data.users || []);
      setRegisteredUsersError(null);
    } else {
      setRegisteredUsersError(
        res.error || (isEn ? 'Could not load registered users.' : 'تعذّر تحميل المستخدمين المسجلين.')
      );
    }
  };

  useEffect(() => {
    fetchRegisteredUsers();
  }, [sessionToken]);

  const handleAddUser = async () => {
    const token = sessionTokenRef.current;
    if (!newUserEmail.trim() || !token) return;
    setIsAddingUser(true);
    try {
      const res = await postJsonToBackendEndpoints<{ error?: string }>(
        '/api/dashboard/registered-users',
        { email: newUserEmail.trim(), name: newUserName.trim() },
        { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 15_000 }
      );
      if (res.ok) {
        setNewUserEmail('');
        setNewUserName('');
        setRegisteredUsersError(null);
        fetchRegisteredUsers();
      } else {
        const msg = res.data?.error || res.error || (isEn ? 'Failed to add user' : 'تعذر إضافة المستخدم');
        setRegisteredUsersError(msg);
        alert(msg);
      }
    } finally {
      setIsAddingUser(false);
    }
  };

  const handleRemoveUser = async (email: string) => {
    const token = sessionTokenRef.current;
    if (!token) return;
    if (!confirm(isEn ? 'Remove this user?' : 'حذف هذا المستخدم؟')) return;
    const res = await deleteJsonFromBackendEndpoints<{ error?: string }>(
      `/api/dashboard/registered-users/${encodeURIComponent(email)}`,
      { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 15_000 }
    );
    if (res.ok) {
      setRegisteredUsersError(null);
      fetchRegisteredUsers();
    } else {
      const msg = res.data?.error || res.error || (isEn ? 'Failed to remove user' : 'تعذر حذف المستخدم');
      setRegisteredUsersError(msg);
      alert(msg);
    }
  };

  const handleToggleUserStatus = async (email: string) => {
    const token = sessionTokenRef.current;
    if (!token) return;
    const user = registeredUsers.find((u) => u.email === email);
    if (!user) return;
    const action = user.status === 'active' ? 'suspend' : 'activate';
    const res = await postJsonToBackendEndpoints<{ error?: string }>(
      `/api/dashboard/registered-users/${encodeURIComponent(email)}/${action}`,
      {},
      { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 15_000 }
    );
    if (res.ok) {
      setRegisteredUsersError(null);
      fetchRegisteredUsers();
    } else {
      const msg = res.data?.error || res.error || (isEn ? 'Failed to update user status' : 'تعذر تحديث حالة المستخدم');
      setRegisteredUsersError(msg);
      alert(msg);
    }
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<ActionCategory, number> = {
      ALL: events.length,
      CREATE: 0,
      UPDATE: 0,
      DELETE: 0,
      LOGIN: 0,
      EXPORT: 0,
      SETTINGS: 0,
      SECURITY: 0,
    };
    for (const ev of events) {
      counts[resolveActionCategory(ev.actionType)] += 1;
    }
    return counts;
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    const fromMs = parseDateTimeFilterMs(dateFilterFrom, 'from');
    const toMs = parseDateTimeFilterMs(dateFilterTo, 'to');

    const matches = events.filter((ev) => {
      if (typeFilter !== 'ALL' && resolveActionCategory(ev.actionType) !== typeFilter) {
        return false;
      }
      if (fromMs !== null || toMs !== null) {
        const evMs = new Date(ev.timestamp).getTime();
        if (!Number.isFinite(evMs)) return false;
        if (fromMs !== null && evMs < fromMs) return false;
        if (toMs !== null && evMs > toMs) return false;
      }
      if (!q) return true;
      return (
        (ev.operatorName || '').toLowerCase().includes(q) ||
        (ev.operatorPhone || '').toLowerCase().includes(q) ||
        (ev.actionSummary || '').toLowerCase().includes(q) ||
        (ev.deviceId || '').toLowerCase().includes(q) ||
        (ev.actionType || '').toLowerCase().includes(q) ||
        (ev.workOrder || '').toLowerCase().includes(q) ||
        (ev.report?.contractor || '').toLowerCase().includes(q) ||
        (ev.report?.location || '').toLowerCase().includes(q) ||
        (ev.ownerNotes || '').toLowerCase().includes(q)
      );
    });

    return [...matches].sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      }
      if (sortBy === 'action') {
        const cmp = getActionCategoryMeta(a.actionType, isEn).label.localeCompare(
          getActionCategoryMeta(b.actionType, isEn).label,
          isEn ? 'en' : 'ar'
        );
        if (cmp !== 0) return cmp;
      }
      if (sortBy === 'operator') {
        const cmp = (a.operatorName || '').localeCompare(b.operatorName || '', isEn ? 'en' : 'ar');
        if (cmp !== 0) return cmp;
      }
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });
  }, [events, searchFilter, typeFilter, dateFilterFrom, dateFilterTo, sortBy, isEn]);

  const hasActiveEventFilters = Boolean(
    searchFilter.trim() || typeFilter !== 'ALL' || dateFilterFrom || dateFilterTo || sortBy !== 'newest'
  );

  const handleClearEventFilters = () => {
    setSearchFilter('');
    setTypeFilter('ALL');
    setDateFilterFrom('');
    setDateFilterTo('');
    setSortBy('newest');
    showToast(
      'info',
      isEn ? 'Cleared all filters and reset sorting to newest.' : 'تم مسح جميع الفلاتر وإعادة الترتيب للأحدث.'
    );
  };

  const requestArchivePage = async (
    page: number,
    snapshotMaxId?: number
  ): Promise<NonNullable<typeof archiveData> | null> => {
    const token = sessionTokenRef.current;
    if (!token) return null;
    const params = new URLSearchParams({
      search: archiveSearch.trim(),
      category: archiveCategory,
      sort: archiveSort,
      page: String(page),
      pageSize: '50',
    });
    if (archiveFrom) {
      const fromDate = new Date(archiveFrom);
      if (Number.isFinite(fromDate.getTime())) params.set('from', fromDate.toISOString());
    }
    if (archiveTo) {
      const toDate = new Date(archiveTo);
      if (Number.isFinite(toDate.getTime())) params.set('to', toDate.toISOString());
    }
    if (snapshotMaxId !== undefined) params.set('snapshotMaxId', String(snapshotMaxId));
    const result = await getJsonFromBackendEndpoints<NonNullable<typeof archiveData> & { ok?: boolean; error?: string }>(
      `/api/dashboard/events/archive?${params.toString()}`,
      { headers: buildAuthHeaders(token), timeoutMs: 30_000 }
    );
    if (!result.ok || !result.data || !Array.isArray(result.data.events)) {
      throw new Error(result.data?.error || result.error || (isEn ? 'Could not load event archive.' : 'تعذر تحميل أرشيف الأحداث.'));
    }
    return result.data;
  };

  const loadArchivePage = async (page: number, snapshotMaxId?: number) => {
    if (archiveBusy) return;
    setArchiveBusy('load');
    setArchiveError(null);
    try {
      const result = await requestArchivePage(page, snapshotMaxId);
      if (result) {
        if (snapshotMaxId !== undefined && result.snapshotMaxId !== snapshotMaxId) {
          throw new Error(isEn ? 'The archive snapshot expired or changed; search again to start a new snapshot.' : 'انتهت لقطة الأرشيف أو تغيّرت؛ أعد البحث لبدء لقطة جديدة.');
        }
        if (page > 1 && archiveData && result.source !== archiveData.source) {
          throw new Error(isEn ? 'The archive source changed; search again before continuing.' : 'تغيّر مصدر الأرشيف؛ أعد البحث قبل المتابعة.');
        }
        setArchiveData(result);
      }
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : (isEn ? 'Could not load event archive.' : 'تعذر تحميل أرشيف الأحداث.'));
    } finally {
      setArchiveBusy(null);
    }
  };

  const exportArchive = async () => {
    if (archiveBusy) return;
    setArchiveBusy('export');
    setArchiveError(null);
    try {
      const first = await requestArchivePage(1);
      if (!first) return;
      const all = [...first.events];
      for (let page = 2; page <= first.totalPages; page += 1) {
        const next = await requestArchivePage(page, first.snapshotMaxId);
        if (!next || next.source !== first.source || next.snapshotMaxId !== first.snapshotMaxId) {
          throw new Error(isEn ? 'Archive snapshot changed or expired; export stopped before creating a partial file.' : 'تغيّرت لقطة الأرشيف أو انتهت؛ أُوقف التصدير قبل إنشاء ملف جزئي.');
        }
        all.push(...next.events);
      }
      if (all.length !== first.total) {
        throw new Error(isEn ? `Export incomplete: retrieved ${all.length} of ${first.total} rows.` : `التصدير غير مكتمل: جُلب ${all.length} من أصل ${first.total} سجلًا.`);
      }
      const blob = createTelemetryEventsCsvBlob(toTelemetryExportItems(all), isEn);
      triggerBlobDownload(blob, `wfm_event_archive_${new Date().toISOString().slice(0, 10)}.csv`);
      showToast(
        first.historyComplete ? 'success' : 'info',
        first.historyComplete
          ? (isEn ? `Exported all ${all.length} matching archive events.` : `تم تصدير جميع ${all.length} حركة مطابقة من الأرشيف.`)
          : (isEn ? `Exported ${all.length} local events; the local archive is limited to 300.` : `تم تصدير ${all.length} حدث محلي؛ الأرشيف المحلي محدود بأحدث 300 حدث.`)
      );
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : (isEn ? 'Could not export archive.' : 'تعذر تصدير الأرشيف.'));
    } finally {
      setArchiveBusy(null);
    }
  };

  const handleQuickCopy = async (text: string, label: string, keyId: string) => {
    const clean = text.trim();
    if (!clean || clean === '—') return;
    const ok = await copyTextToClipboard(clean);
    if (ok) {
      setCopiedValueKey(keyId);
      window.setTimeout(() => {
        setCopiedValueKey((prev) => (prev === keyId ? null : prev));
      }, 1800);
      showToast('success', isEn ? `Copied ${label}.` : `تم نسخ ${label} بنجاح.`);
    } else {
      showToast('error', isEn ? `Could not copy ${label}.` : `تعذر نسخ ${label} إلى الحافظة.`);
    }
  };

  const selectedEventsList = useMemo(
    () => events.filter((ev) => selectedEventIds.has(resolveEventKeyId(ev))),
    [events, selectedEventIds]
  );

  const toggleSelectEventId = (keyId: string) => {
    if (!keyId) return;
    setSelectedEventIds((prev) => {
      const next = new Set(prev);
      if (next.has(keyId)) next.delete(keyId);
      else next.add(keyId);
      return next;
    });
  };

  const toggleSelectAllDisplayedEvents = (displayedList: TelemetryEventItem[]) => {
    const keys = displayedList.map(resolveEventKeyId).filter(Boolean);
    if (keys.length === 0) return;
    const allSelected = keys.every((k) => selectedEventIds.has(k));
    setSelectedEventIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const k of keys) next.delete(k);
      } else {
        for (const k of keys) next.add(k);
      }
      return next;
    });
  };

  const handleBulkExportSelectedExcel = async () => {
    if (selectedEventsList.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const blob = await createTelemetryEventsExcelBlob(
        toTelemetryExportItems(selectedEventsList),
        isEn
      );
      const stamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(
        blob,
        `owner_selected_events_${selectedEventsList.length}_${stamp}.xlsx`
      );
      showToast(
        'success',
        isEn
          ? `Exported ${selectedEventsList.length} selected actions to Excel.`
          : `تم تصدير ${selectedEventsList.length} حركة محددة إلى ملف Excel بنجاح.`
      );
    } catch {
      showToast('error', isEn ? 'Could not export selected actions to Excel.' : 'تعذر تصدير الحركات المحددة إلى ملف Excel.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkExportSelectedCsv = () => {
    if (selectedEventsList.length === 0) return;
    const blob = createTelemetryEventsCsvBlob(toTelemetryExportItems(selectedEventsList), isEn);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      blob,
      `owner_selected_events_${selectedEventsList.length}_${stamp}.csv`
    );
    showToast(
      'success',
      isEn
        ? `Exported ${selectedEventsList.length} selected actions to CSV.`
        : `تم تصدير ${selectedEventsList.length} حركة محددة إلى ملف CSV بنجاح.`
    );
  };

  const handleConfirmBulkDelete = async () => {
    if (!isAuthenticated || bulkBusy) return;
    const ids = Array.from(selectedEventIds).filter(Boolean);
    if (ids.length === 0) {
      setBulkDeleteConfirmOpen(false);
      return;
    }
    setBulkBusy(true);
    try {
      const outcome = await postJsonToBackendEndpoints<{
        ok?: boolean;
        deletedCount?: number;
        error?: string;
      }>(
        '/api/dashboard/events/bulk-delete',
        { ids },
        {
          headers: buildAuthHeaders(),
          timeoutMs: 20_000,
        }
      );

      if (outcome.statusCode === 401) {
        setBulkDeleteConfirmOpen(false);
        resetAuthToLoginGuard(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }

      if (!outcome.ok) {
        throw new Error(outcome.error || (isEn ? 'Could not delete selected actions.' : 'تعذر حذف الحركات المحددة.'));
      }

      const idSet = new Set(ids);
      setEvents((prev) => {
        const next = prev.filter((item) => !idSet.has(resolveEventKeyId(item)));
        setTotalActions(next.length);
        setUniqueDevices(new Set(next.map((c) => c.deviceId)).size);
        return next;
      });
      if (selectedEvent && idSet.has(resolveEventKeyId(selectedEvent))) {
        closeEventDetailsModal();
      }
      setSelectedEventIds(new Set());
      setBulkDeleteConfirmOpen(false);
      const countLabel = outcome.data?.deletedCount ?? ids.length;
      showToast(
        'success',
        isEn ? `Deleted ${countLabel} selected actions.` : `تم حذف ${countLabel} حركة محددة من لوحة التحكم بنجاح.`
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : isEn
          ? 'Bulk delete failed.'
          : 'تعذر تنفيذ الحذف الجماعي للحركات.'
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const openEventDetailsModal = (
    ev: TelemetryEventItem,
    options?: { startInEditMode?: boolean }
  ) => {
    setSelectedEvent(ev);
    setEditDraft(buildEditDraftFromEvent(ev));
    setIsEditMode(Boolean(options?.startInEditMode));
    setModalFeedback(null);
    setConfirmDeleteId(null);
  };

  const closeEventDetailsModal = () => {
    setSelectedEvent(null);
    setIsEditMode(false);
    setEditDraft(null);
    setModalFeedback(null);
    setConfirmDeleteId(null);
  };

  const handleSaveEventEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated || !selectedEvent || !editDraft) return;
    const targetId = resolveEventKeyId(selectedEvent);
    if (!targetId) {
      setModalFeedback({
        type: 'error',
        text: isEn ? 'No valid ID for this record.' : 'لا يوجد معرّف صالح لهذا السجل.',
      });
      return;
    }
    if (!editDraft.actionSummary.trim()) {
      setModalFeedback({
        type: 'error',
        text: isEn ? 'Please enter an action description.' : 'يرجى كتابة وصف أو ملخص الإجراء.',
      });
      return;
    }

    setModalBusy(true);
    setModalFeedback(null);

    try {
      const payload = {
        operatorName: editDraft.operatorName.trim() || (isEn ? 'Operator' : 'مستخدم_عام'),
        operatorPhone: editDraft.operatorPhone.trim(),
        actionType: editDraft.actionType,
        workOrder: editDraft.workOrder.trim(),
        actionSummary: editDraft.actionSummary.trim(),
        ownerNotes: editDraft.ownerNotes.trim(),
        ...(selectedEvent.report ||
        editDraft.contractor.trim() ||
        editDraft.reportType.trim() ||
        editDraft.location.trim() ||
        editDraft.reportIssue.trim() ||
        editDraft.assignmentIssue.trim()
          ? {
              report: {
                contractor: editDraft.contractor.trim(),
                reportType: editDraft.reportType.trim(),
                location: editDraft.location.trim(),
                workOrder: editDraft.workOrder.trim(),
                reportIssue: editDraft.reportIssue.trim(),
                assignmentIssue: editDraft.assignmentIssue.trim(),
              },
            }
          : {}),
      };

      const outcome = await patchJsonToBackendEndpoints<{
        ok?: boolean;
        event?: TelemetryEventItem;
        error?: string;
      }>(`/api/dashboard/events/${encodeURIComponent(targetId)}`, payload, {
        headers: buildAuthHeaders(),
        timeoutMs: 15_000,
      });

      if (outcome.statusCode === 401) {
        closeEventDetailsModal();
        purgeLegacyClientSessionStorage();
        setSessionToken(null);
        setIsAuthenticated(false);
        setStep(loadOwnerCredential() ? 'password' : 'email');
        setErrorMsg(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }

      if (!outcome.ok || !outcome.data?.event) {
        throw new Error(outcome.error || (isEn ? 'Could not save event changes.' : 'تعذر حفظ التعديلات على الحركة.'));
      }

      const updatedEv = outcome.data.event;
      setEvents((prev) =>
        prev.map((item) => (resolveEventKeyId(item) === targetId ? updatedEv : item))
      );
      setSelectedEvent(updatedEv);
      setEditDraft(buildEditDraftFromEvent(updatedEv));
      setIsEditMode(false);
      setModalFeedback({
        type: 'success',
        text: isEn ? 'Changes saved and record updated.' : 'تم حفظ التعديلات بنجاح وتحديث السجل.',
      });
      setSyncStatusBanner(isEn ? 'Saved event edits.' : 'تم حفظ التعديلات على الحركة المحددة بنجاح.');
    } catch (err) {
      setModalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : isEn ? 'Failed to save edits.' : 'فشل حفظ التعديلات.',
      });
    } finally {
      setModalBusy(false);
    }
  };

  const handleDeleteEvent = async (ev: TelemetryEventItem) => {
    if (!isAuthenticated) return;
    const targetId = resolveEventKeyId(ev);
    if (!targetId) return;

    setModalBusy(true);
    setModalFeedback(null);

    try {
      const outcome = await deleteJsonFromBackendEndpoints<{
        ok?: boolean;
        deletedId?: string;
        error?: string;
      }>(`/api/dashboard/events/${encodeURIComponent(targetId)}`, {
        headers: buildAuthHeaders(),
        timeoutMs: 15_000,
      });

      if (outcome.statusCode === 401) {
        closeEventDetailsModal();
        purgeLegacyClientSessionStorage();
        setSessionToken(null);
        setIsAuthenticated(false);
        setStep(loadOwnerCredential() ? 'password' : 'email');
        setErrorMsg(
          isEn ? 'Session ended. Please verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.'
        );
        return;
      }

      if (!outcome.ok) {
        throw new Error(outcome.error || (isEn ? 'Could not delete record.' : 'تعذر حذف السجل المطلوب.'));
      }

      setEvents((prev) => {
        const next = prev.filter((item) => resolveEventKeyId(item) !== targetId);
        setTotalActions(next.length);
        setUniqueDevices(new Set(next.map((c) => c.deviceId)).size);
        return next;
      });
      setConfirmDeleteId(null);
      if (selectedEvent && resolveEventKeyId(selectedEvent) === targetId) {
        closeEventDetailsModal();
      }
      setSyncStatusBanner(isEn ? 'Event deleted from dashboard.' : 'تم حذف الحركة من لوحة التحكم بنجاح.');
    } catch (err) {
      setModalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : isEn ? 'Failed to delete event.' : 'فشل حذف الحركة.',
      });
    } finally {
      setModalBusy(false);
    }
  };

  const handleExportExcel = async () => {
    if (filteredEvents.length === 0 || isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      const blob = await exportDashboardEventsToExcelBlob(filteredEvents, isEn);
      triggerBlobDownload(
        blob,
        `owner_dashboard_actions_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      setSyncStatusBanner(
        isEn
          ? `Exported ${filteredEvents.length} actions to Excel (.xlsx).`
          : `تم تصدير ${filteredEvents.length} حركة إلى ملف Excel (.xlsx) بنجاح.`
      );
    } catch (err) {
      setSyncStatusBanner(
        err instanceof Error ? err.message : isEn ? 'Could not build Excel file.' : 'تعذر إنشاء ملف Excel المطلوب.'
      );
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportSingleExcel = async (ev: TelemetryEventItem) => {
    const key = resolveEventKeyId(ev);
    if (!key || exportingEventKey === key) return;
    setExportingEventKey(key);
    try {
      const blob = await exportSingleDashboardEventToExcelBlob(ev, isEn);
      const wo = (ev.workOrder || ev.report?.workOrder || '').replace(/[^\w\u0600-\u06FF-]/g, '_');
      const stamp = new Date(ev.timestamp).toISOString().slice(0, 10);
      triggerBlobDownload(
        blob,
        `action_details_${wo || 'event'}_${stamp}.xlsx`
      );
      setSyncStatusBanner(
        isEn
          ? `Exported action details${wo ? ` (${wo})` : ''} to Excel.`
          : `تم تصدير تفاصيل الحركة${wo ? ` (${wo})` : ''} إلى ملف Excel (.xlsx) بنجاح.`
      );
    } catch (err) {
      setModalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : isEn ? 'Could not export action Excel.' : 'تعذر تصدير ملف Excel للحركة.',
      });
    } finally {
      setExportingEventKey(null);
    }
  };

  const handleExportCsv = () => {
    if (filteredEvents.length === 0) return;
    const headers = isEn
      ? ['Operator Name', 'Phone', 'Action', 'Work Order', 'Details', 'Owner Notes', 'Device ID', 'Version', 'Timestamp']
      : ['اسم المشغل', 'رقم الجوال', 'الإجراء', 'أمر العمل', 'التفاصيل', 'ملاحظات المالك', 'الجهاز', 'الإصدار', 'الوقت'];
    const rows = filteredEvents.map((ev) => [
      neutralizeCsvCell(ev.operatorName || (isEn ? 'Operator' : 'مستخدم عام')),
      neutralizeCsvCell(ev.operatorPhone || ''),
      neutralizeCsvCell(getActionCategoryMeta(ev.actionType, isEn).label),
      neutralizeCsvCell(ev.workOrder || ev.report?.workOrder || ''),
      neutralizeCsvCell(ev.actionSummary),
      neutralizeCsvCell(ev.ownerNotes || ''),
      neutralizeCsvCell(ev.deviceId),
      neutralizeCsvCell(ev.version || CURRENT_APP_VERSION),
      neutralizeCsvCell(new Date(ev.timestamp).toLocaleString(dateLocale)),
    ]);
    const csvContent =
      '\uFEFF' + [headers.map(neutralizeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(
      blob,
      `owner_dashboard_events_${new Date().toISOString().slice(0, 10)}.csv`
    );
    setSyncStatusBanner(
      isEn
        ? `Exported ${filteredEvents.length} actions to CSV.`
        : `تم تصدير ${filteredEvents.length} حركة إلى ملف CSV بنجاح.`
    );
  };

  const handleDownloadEventJson = (ev: TelemetryEventItem) => {
    const jsonText = JSON.stringify(ev, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8;' });
    const stamp = new Date(ev.timestamp).getTime() || Date.now();
    triggerBlobDownload(blob, `event_${stamp}.json`);
  };

  if (isCheckingSession) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          className="min-h-dvh app-ambient-canvas text-slate-900 dark:text-slate-100 flex items-center justify-center p-6"
          dir={isRtl ? 'rtl' : 'ltr'}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2 }}
            className="w-full max-w-sm rounded-2xl glass-surface p-6 text-center space-y-3"
          >
            <RefreshCw className="w-6 h-6 text-emerald-500 animate-spin mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {isEn ? 'Checking active session...' : 'جارِ التحقق من الجلسة النشطة...'}
            </p>
          </motion.div>
        </div>
      </MotionConfig>
    );
  }


  if (isAuthenticated && !isOwnerSession) {
    return (
      <div className="min-h-dvh app-ambient-canvas flex items-center justify-center p-6" dir={isRtl ? 'rtl' : 'ltr'}>
        <div className="w-full max-w-md rounded-2xl glass-surface p-6 text-center space-y-4" data-testid="dashboard-owner-only-guard">
          <Lock className="w-8 h-8 text-rose-500 mx-auto" />
          <h1 className="text-base font-bold text-slate-900 dark:text-white">
            {isEn ? 'Owner dashboard only' : 'الداش بورد للمالك فقط'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isEn
              ? 'Your registered account does not have owner dashboard permissions, including deleting community posts or messages.'
              : 'حسابك المسجّل ليس له صلاحيات الداش بورد، بما فيها حذف بوستات أو رسائل المجتمع.'}
          </p>
          <button type="button" onClick={handleLogout} className="accent-btn rounded-xl px-4 py-2 text-xs font-bold text-white">
            {isEn ? 'Sign out' : 'تسجيل الخروج'}
          </button>
        </div>
      </div>
    );
  }

  // Authentication Guard: ALWAYS shown first and alone until OTP succeeds
  if (!isAuthenticated) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          className="min-h-dvh app-ambient-canvas text-slate-900 dark:text-slate-100 flex flex-col justify-center px-4 py-6 sm:p-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-x-hidden selection:bg-emerald-500 selection:text-white transition-colors"
          dir={isRtl ? 'rtl' : 'ltr'}
        >
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            data-testid="owner-dashboard-login-guard"
            className="w-full max-w-md mx-auto rounded-2xl glass-surface p-5 sm:p-8 relative overflow-hidden"
          >

          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pt-1">
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{isEn ? 'Protected Owner Access' : 'دخول المالك المحمي'}</span>
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="dashboard-lang-toggle-btn"
                onClick={toggleLanguage}
                title={isEn ? 'Switch to Arabic' : 'التبديل إلى الإنجليزية'}
                aria-label={isEn ? 'Switch to Arabic' : 'التبديل إلى الإنجليزية'}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl glass-subtle text-xs font-bold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-colors cursor-pointer"
              >
                <Languages className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400" />
                <span>{isEn ? 'العربية' : 'English'}</span>
              </button>
              <AppearanceTriggerButton
                appearance={appearance}
                compact
                onClick={() => setAppearanceModalOpen(true)}
                testId="dashboard-login-appearance-btn"
              />
              {onBackToApp && (
                <button
                  type="button"
                  onClick={onBackToApp}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-subtle text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-colors"
                >
                  <ArrowLeft className={`w-4 h-4 shrink-0 ${isEn ? 'rotate-180' : ''}`} />
                  <span>{isEn ? 'Main App' : 'البرنامج الرئيسي'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center mx-auto mb-4">
            <BrandLogoIcon
              iconId={appearance.brandIcon}
              accentColor={appearance.accentColor}
              size="lg"
            />
          </div>

          <h1 className="text-lg sm:text-xl font-bold text-center text-slate-900 dark:text-white mb-2">
            {isEn ? 'Central Operations & Monitoring Dashboard' : 'لوحة المتابعة والتحكم المركزية'}
          </h1>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 text-center mb-4 leading-relaxed">
            {isEn
              ? 'Routine owner sign-in uses the password. Email OTP is only for first setup on a device or explicit owner password recovery.'
              : 'الدخول المعتاد للمالك بكلمة المرور. يُستخدم OTP بالبريد لإعداد الجهاز أول مرة أو لاستعادة كلمة مرور المالك فقط.'}
          </p>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-xs sm:text-sm text-rose-700 dark:text-rose-300 mb-4 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 mb-4 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {step === 'password' ? (
            <form onSubmit={handleOwnerPasswordLogin} className="space-y-4" data-testid="owner-password-login-form">
              <div className="rounded-xl glass-subtle p-3 text-xs text-slate-700 dark:text-slate-300" dir="ltr">
                {OWNER_EMAIL}
              </div>
              <label htmlFor="owner-dashboard-password" className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">
                {isEn ? 'Owner password' : 'كلمة مرور المالك'}
              </label>
              <input
                id="owner-dashboard-password"
                data-testid="owner-dashboard-password-input"
                type="password"
                required
                minLength={6}
                maxLength={128}
                autoComplete="current-password"
                dir="ltr"
                value={ownerPasswordInput}
                onChange={(event) => setOwnerPasswordInput(event.target.value)}
                className="w-full min-h-[44px] rounded-xl glass-subtle px-3.5 py-2.5 text-sm text-left text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
              />
              <div className="rounded-xl glass-subtle p-3 space-y-2">
                <label htmlFor="owner-password-stay-days" className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">{isEn ? 'Keep Dashboard Signed In For' : 'مدة بقاء جلسة الداشبورد مفتوحة تلقائياً'}</label>
                <select id="owner-password-stay-days" value={sessionStayDays} onChange={(event) => setSessionStayDays(Number(event.target.value) as DashboardSessionStayDays)} className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <option value={7}>{isEn ? '7 Days (Recommended)' : '7 أيام متواصلة (موصى به)'}</option>
                  <option value={4}>{isEn ? '4 Days' : '4 أيام متواصلة'}</option>
                  <option value={30}>{isEn ? '30 Days' : '30 يوماً متواصلة'}</option>
                  <option value={0}>{isEn ? 'Continuous (Until Manual Sign Out)' : 'مفتوحة باستمرار (حتى تسجيل الخروج)'}</option>
                </select>
              </div>
              <button type="submit" disabled={busy} data-testid="owner-dashboard-password-login-btn" className="accent-btn w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl text-white font-bold px-4 py-2.5 text-sm disabled:opacity-50">
                {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{isEn ? 'Sign in with password' : 'الدخول بكلمة المرور'}</span>
              </button>
              <button type="button" data-testid="owner-dashboard-otp-setup-btn" onClick={() => { setStep('email'); setErrorMsg(null); setInfoMsg(null); }} className="w-full text-start text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                {isEn ? 'First-time device setup or owner password recovery with OTP' : 'إعداد جهاز المالك أول مرة أو استعادة كلمة مروره عبر OTP'}
              </button>
            </form>
          ) : step === 'email' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4" data-testid="owner-dashboard-otp-request-form">
              <p className="text-xs text-slate-600 dark:text-slate-300">{isEn ? 'This one-time email code is for the owner only. After verifying, set a password for this device.' : 'رمز البريد لمرة واحدة خاص بالمالك. بعد التحقق، عيّن كلمة مرور لهذا الجهاز.'}</p>
              <div>
                <label htmlFor="owner-dashboard-email" className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{isEn ? 'Owner Email Address' : 'البريد الإلكتروني للمالك'}</label>
                <div className="relative">
                  <span className={`absolute inset-y-0 flex items-center pointer-events-none text-slate-400 ${isRtl ? 'right-0 pr-3.5' : 'left-0 pl-3.5'}`}><Mail className="w-4 h-4" /></span>
                  <input id="owner-dashboard-email" data-testid="owner-dashboard-email-input" type="email" readOnly required dir="ltr" value={OWNER_EMAIL} className={`w-full min-h-[44px] rounded-xl glass-subtle py-2.5 text-base sm:text-sm text-left text-slate-900 dark:text-white ${isRtl ? 'pr-10 pl-3.5' : 'pl-10 pr-3.5'}`} />
                </div>
              </div>
              <button type="submit" disabled={busy} data-testid="owner-dashboard-send-otp-btn" className="accent-btn w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl text-white font-bold px-4 py-2.5 text-sm disabled:opacity-50">
                {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRight className={`w-4 h-4 ${isEn ? '' : 'rotate-180'}`} />}
                <span>{isEn ? 'Send owner verification code' : 'إرسال رمز تحقق المالك'}</span>
              </button>
              <button type="button" onClick={() => { setStep('password'); setErrorMsg(null); setInfoMsg(null); }} className="w-full text-start text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                {isEn ? 'Back to owner password sign-in' : 'العودة إلى دخول المالك بكلمة المرور'}
              </button>
            </form>
          ) : step === 'otp' ? (
            <form onSubmit={handleVerifyOtp} className="space-y-4" data-testid="owner-dashboard-otp-verify-form">
              <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 glass-subtle p-3 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <span className="truncate font-mono text-xs" dir="ltr">{OWNER_EMAIL}</span>
                <button type="button" onClick={() => { setStep('email'); setErrorMsg(null); setInfoMsg(null); }} className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline py-1 px-2">{isEn ? 'Back' : 'رجوع'}</button>
              </div>
              <div>
                <label htmlFor="owner-dashboard-otp" className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{isEn ? '6-Digit Owner Verification Code' : 'رمز تحقق المالك المكوّن من 6 أرقام'}</label>
                <div className="relative">
                  <span className={`absolute inset-y-0 flex items-center pointer-events-none text-slate-400 ${isRtl ? 'right-0 pr-3.5' : 'left-0 pl-3.5'}`}><KeyRound className="w-4 h-4" /></span>
                  <input id="owner-dashboard-otp" data-testid="owner-dashboard-otp-input" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" required maxLength={6} dir="ltr" value={otpCode} onChange={(event) => { setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6)); if (errorMsg) setErrorMsg(null); }} placeholder="••••••" className={`w-full min-h-[48px] rounded-xl glass-subtle py-2.5 text-lg font-mono tabular-nums tracking-[0.3em] text-center text-slate-900 dark:text-white ${isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'}`} />
                </div>
              </div>
              <div className="rounded-xl glass-subtle p-3 space-y-2">
                <label htmlFor="owner-otp-stay-days" className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">{isEn ? 'Keep Dashboard Signed In For' : 'مدة بقاء جلسة الداشبورد مفتوحة تلقائياً'}</label>
                <select id="owner-otp-stay-days" data-testid="owner-otp-stay-days" value={sessionStayDays} onChange={(event) => setSessionStayDays(Number(event.target.value) as DashboardSessionStayDays)} className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <option value={7}>{isEn ? '7 Days (Recommended)' : '7 أيام متواصلة (موصى به)'}</option><option value={4}>{isEn ? '4 Days' : '4 أيام متواصلة'}</option><option value={30}>{isEn ? '30 Days' : '30 يوماً متواصلة'}</option><option value={0}>{isEn ? 'Continuous (Until Manual Sign Out)' : 'مفتوحة باستمرار (حتى تسجيل الخروج)'}</option>
                </select>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button type="submit" disabled={busy} className="accent-btn flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl text-white font-bold px-4 py-2.5 text-sm disabled:opacity-50">{busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}<span>{isEn ? 'Verify owner code' : 'التحقق من رمز المالك'}</span></button>
                <button type="button" disabled={busy || resendCooldownSec > 0} onClick={() => void submitOtpRequest(OWNER_EMAIL)} className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl glass-subtle px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"><RotateCw className="w-3.5 h-3.5" /><span>{resendCooldownSec > 0 ? isEn ? `Resend (${resendCooldownSec}s)` : `إعادة الإرسال (${resendCooldownSec}ث)` : isEn ? 'Resend Code' : 'إعادة إرسال الكود'}</span></button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSetOwnerPassword} className="space-y-4" data-testid="owner-dashboard-set-password-form">
              <p className="text-xs text-slate-600 dark:text-slate-300">{isEn ? 'Set the password for this owner device. Future routine sign-ins use the password without OTP.' : 'عيّن كلمة مرور لهذا الجهاز الخاص بالمالك. سيكون الدخول المعتاد لاحقًا بكلمة المرور دون OTP.'}</p>
              <label htmlFor="owner-dashboard-new-password" className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">{isEn ? 'New owner password' : 'كلمة مرور المالك الجديدة'}</label>
              <input id="owner-dashboard-new-password" data-testid="owner-dashboard-new-password-input" type="password" required minLength={6} maxLength={128} autoComplete="new-password" dir="ltr" value={ownerPasswordInput} onChange={(event) => setOwnerPasswordInput(event.target.value)} className="w-full min-h-[44px] rounded-xl glass-subtle px-3.5 py-2.5 text-sm text-left text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none" />
              <button type="submit" disabled={busy} data-testid="owner-dashboard-set-password-btn" className="accent-btn w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl text-white font-bold px-4 py-2.5 text-sm disabled:opacity-50">{busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}<span>{isEn ? 'Save password and open Dashboard' : 'حفظ كلمة المرور وفتح الداشبورد'}</span></button>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-slate-200/70 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-mono font-semibold" data-testid="dashboard-login-version">v{CURRENT_APP_VERSION}</span>
            <span>{isEn ? 'Reports System · Protected Session' : 'نظام المتابعة · جلسة محمية'}</span>
          </div>
        </motion.div>

        <AppearanceModal
          isOpen={appearanceModalOpen}
          appearance={appearance}
          isDarkMode={appearanceDarkMode}
          onSelectPreset={(presetId) => selectPreset(presetId)}
          onUpdateAppearance={(patch) => updateAppearance(patch)}
          onToggleLightDark={() => toggleLightDark()}
          onReset={() => resetAppearance()}
          onClose={() => setAppearanceModalOpen(false)}
          onNotify={(msg) => showToast('success', msg)}
        />
      </div>
      </MotionConfig>
    );
  }

  const categoryTabs: Array<{ key: ActionCategory; label: string }> = [
    { key: 'ALL', label: isEn ? 'All' : 'الكل' },
    { key: 'CREATE', label: isEn ? 'Add' : 'إضافة' },
    { key: 'UPDATE', label: isEn ? 'Edit' : 'تعديل' },
    { key: 'DELETE', label: isEn ? 'Delete' : 'حذف' },
    { key: 'EXPORT', label: isEn ? 'Import / Export' : 'تصدير / استيراد' },
    { key: 'LOGIN', label: isEn ? 'Sign In' : 'دخول' },
    { key: 'SETTINGS', label: isEn ? 'Settings' : 'إعدادات' },
    { key: 'SECURITY', label: isEn ? 'Ban / Unban' : 'حظر / فك حظر' },
  ];

  const dashboardNavItems: Array<{
    key: typeof activeView;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    badge: string;
  }> = [
    { key: 'events', icon: ClipboardList, label: isEn ? 'Operations Log' : 'سجل الحركات', badge: String(events.length) },
    {
      key: 'users',
      icon: Users,
      label: isEn ? 'User Workspaces' : 'بيانات المستخدمين',
      badge:
        syncRequests.filter((r) => r.status === 'pending').length > 0
          ? `${userWorkspaces.length} (+${syncRequests.filter((r) => r.status === 'pending').length})`
          : String(userWorkspaces.length),
    },
    { key: 'templates', icon: LayoutTemplate, label: isEn ? 'Templates' : 'القوالب', badge: String(templates.length + 1) },
    { key: 'analytics', icon: Activity, label: isEn ? 'Employee Performance' : 'أداء الموظفين', badge: String(employeePerformance.length) },
    { key: 'posts', icon: Layers, label: isEn ? 'Manage Posts' : 'إدارة البوستات', badge: String(posts.length) },
    { key: 'chats', icon: Mail, label: isEn ? 'Manage Chats' : 'إدارة الشاتات', badge: String(chats.length) },
    {
      key: 'profanity',
      icon: ShieldAlert,
      label: isEn ? 'Posts & Chat Filters' : 'فلاتر المحتوى',
      badge: `${scopedProfanity.posts.enabled ? '✓' : '×'} / ${scopedProfanity.chat.enabled ? '✓' : '×'}`,
    },
    {
      key: 'backup',
      icon: Database,
      label: isEn ? 'Persistence & Backup' : 'الحفظ الدائم والنسخ الاحتياطي',
      badge: systemStatus?.durableStorageConfigured ? '✓' : '!',
    },
    {
      key: 'security',
      icon: ShieldAlert,
      label: isEn ? 'Security & Attack Sources' : 'الأمان ومصدر الهجوم',
      badge: String((securityStatus ?? systemStatus?.security)?.sources?.reduce((sum, x) => sum + x.count, 0) ?? (securityStatus ?? systemStatus?.security)?.totalSuspicious ?? 0),
    },
    { key: 'access', icon: ShieldCheck, label: isEn ? 'Roles & Permissions' : 'الأدوار والصلاحيات', badge: 'RBAC' },
  ];

  // Authenticated Dashboard View (strictly mobile + APK responsive)
  return (
    <MotionConfig reducedMotion="user">
    <div
      className="owner-dashboard min-h-dvh app-ambient-canvas app-window-enter text-slate-900 dark:text-slate-100 px-3 py-4 sm:p-6 lg:p-8 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-x-hidden transition-colors"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div className="dash-container space-y-4 sm:space-y-6">
        {/* Top Navbar */}
        <header className="dash-header flex flex-wrap items-center justify-between gap-3 glass-surface rounded-2xl px-4 py-3 sm:px-5">
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1 basis-64">
            <div className="flex items-center gap-2">
              <BrandLogoIcon
                iconId={appearance.brandIcon}
                accentColor={appearance.accentColor}
                size="md"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
                  {isEn ? 'Dashboard' : 'لوحة التحكم'}
                </h1>
                <span
                  data-testid="dashboard-header-version"
                  className="rounded-md glass-subtle px-2 py-0.5 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 shrink-0"
                >
                  v{CURRENT_APP_VERSION}
                </span>
              </div>
              <p
                className="text-xs text-slate-600 dark:text-slate-400 mt-0.5"
                title={OWNER_EMAIL}
              >
                {isEn ? 'Owner:' : 'المالك:'}{' '}
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {isEn ? 'Youssef Ahmed' : 'يوسف أحمد'}
                </span>
              </p>
            </div>
          </div>

          <div
            data-testid="dashboard-clock-panel"
            className="min-w-[205px] rounded-xl border border-slate-200/70 dark:border-white/10 bg-white/50 dark:bg-slate-950/25 px-3 py-2 text-[10px] sm:text-[11px]"
            title={isEn ? 'The backend clock is the shared timestamp reference; the device clock is shown for comparison.' : 'ساعة الخادم هي مرجع التوقيت المشترك بين الأجهزة، وتُعرض ساعة الجهاز للمقارنة.'}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400">{isEn ? 'Dashboard clock' : 'ساعة الداشبورد'}</span>
              <time className="font-mono font-bold text-slate-800 dark:text-slate-100" data-testid="dashboard-clock-server-time">
                {dashboardClock.dashboardNow.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </time>
            </div>
            <div className="mt-1 flex items-center justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400">{isEn ? 'Device clock' : 'ساعة الجهاز'}</span>
              <time className="font-mono font-semibold text-slate-700 dark:text-slate-200" data-testid="dashboard-clock-device-time">
                {dashboardClock.deviceNow.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </time>
            </div>
            <div className={`mt-1 text-[9px] ${dashboardClock.synchronized ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`} data-testid="dashboard-clock-sync-status">
              {dashboardClock.synchronized
                ? Math.abs(dashboardClock.offsetMs || 0) < 2500
                  ? isEn ? 'Clocks aligned' : 'الساعتان متوافقتان'
                  : isEn
                    ? `Server is sync reference · device differs ${Math.round(Math.abs(dashboardClock.offsetMs || 0) / 1000)}s`
                    : `الخادم مرجع المزامنة · فرق الجهاز ${Math.round(Math.abs(dashboardClock.offsetMs || 0) / 1000)} ث`
                : isEn ? 'Using device time until online sync' : 'يُستخدم وقت الجهاز حتى الاتصال بالخادم'}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 ms-auto">
            <button
              type="button"
              data-testid="dashboard-lang-toggle-btn"
              onClick={toggleLanguage}
              title={isEn ? 'Switch to Arabic' : 'التبديل إلى الإنجليزية'}
              aria-label={isEn ? 'Switch to Arabic' : 'التبديل إلى الإنجليزية'}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl glass-subtle px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 hover:opacity-90 transition-colors cursor-pointer"
            >
              <Languages className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>{isEn ? 'العربية' : 'English'}</span>
            </button>

            <button
              type="button"
              data-testid="dashboard-sound-toggle-btn"
              onClick={() => {
                setNotifSoundEnabled((prev) => {
                  const next = !prev;
                  saveNotifSoundEnabled(next);
                  if (next) playCommunityNotificationChime('message', true);
                  return next;
                });
              }}
              title={
                notifSoundEnabled
                  ? isEn
                    ? 'Community notifications sound: On'
                    : 'صوت إشعارات المجتمع: مُفعّل'
                  : isEn
                  ? 'Community notifications sound: Muted'
                  : 'صوت إشعارات المجتمع: صامت'
              }
              aria-label={
                notifSoundEnabled
                  ? isEn
                    ? 'Community notifications sound: On'
                    : 'صوت إشعارات المجتمع: مُفعّل'
                  : isEn
                  ? 'Community notifications sound: Muted'
                  : 'صوت إشعارات المجتمع: صامت'
              }
              className={`h-[42px] w-[42px] inline-flex items-center justify-center rounded-xl glass-subtle transition-colors cursor-pointer ${
                notifSoundEnabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-400'
              }`}
            >
              {notifSoundEnabled ? <Volume2 className="w-4.5 h-4.5 shrink-0" /> : <VolumeX className="w-4.5 h-4.5 shrink-0" />}
            </button>

            <button
              type="button"
              data-testid="dashboard-theme-toggle-btn"
              onClick={() => toggleLightDark()}
              title={appearanceDarkMode ? (isEn ? 'Switch to light mode' : 'التبديل إلى الوضع الفاتح') : isEn ? 'Switch to dark mode' : 'التبديل إلى الوضع الداكن'}
              aria-label={appearanceDarkMode ? (isEn ? 'Switch to light mode' : 'التبديل إلى الوضع الفاتح') : isEn ? 'Switch to dark mode' : 'التبديل إلى الوضع الداكن'}
              className="h-[42px] w-[42px] inline-flex items-center justify-center rounded-xl glass-subtle text-slate-800 dark:text-slate-200 hover:opacity-90 transition-colors cursor-pointer"
            >
              {appearanceDarkMode ? (
                <Sun className="w-4.5 h-4.5 shrink-0 text-amber-500" />
              ) : (
                <Moon className="w-4.5 h-4.5 shrink-0 text-indigo-500" />
              )}
            </button>

            <AppearanceTriggerButton
              appearance={appearance}
              onClick={() => setAppearanceModalOpen(true)}
              testId="dashboard-appearance-btn"
              compact
            />

            {(() => {
              const syncNeedsAttention =
                isLoadingData ||
                unsyncedLocalLogs.length > 0 ||
                systemStatus?.durableStorageConfigured === false;
              const syncLabel = isLoadingData
                ? isEn
                  ? 'Syncing…'
                  : 'جارِ المزامنة…'
                : unsyncedLocalLogs.length > 0
                  ? isEn
                    ? `${unsyncedLocalLogs.length} local log(s) not synced yet — click to sync & refresh`
                    : `${unsyncedLocalLogs.length} سجل محلي لم يُزامن بعد — اضغط للمزامنة والتحديث`
                  : systemStatus?.durableStorageConfigured === false
                    ? isEn
                      ? 'No permanent database — click to sync & refresh'
                      : 'لا قاعدة بيانات دائمة — اضغط للمزامنة والتحديث'
                    : isEn
                      ? 'Synced — click to sync & refresh'
                      : 'متزامن — اضغط للمزامنة والتحديث';
              return (
                <button
                  type="button"
                  data-testid="dashboard-sync-dot-btn"
                  onClick={() => void fetchDashboardData(sessionToken)}
                  disabled={isLoadingData}
                  className="h-[42px] w-[42px] inline-flex items-center justify-center rounded-xl glass-subtle hover:opacity-90 transition-colors cursor-pointer"
                  title={syncLabel}
                  aria-label={syncLabel}
                >
                  <span
                    data-testid="dashboard-sync-dot"
                    data-sync-state={syncNeedsAttention ? 'attention' : 'synced'}
                    className={`h-3 w-3 rounded-full ring-4 ${
                      syncNeedsAttention
                        ? 'bg-amber-400 ring-amber-400/25 animate-pulse'
                        : 'bg-emerald-500 ring-emerald-500/25'
                    }`}
                  />
                </button>
              );
            })()}

            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={filteredEvents.length === 0 || isExportingExcel}
              data-testid="dashboard-export-excel"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-bold shadow-sm transition-colors disabled:opacity-45"
              title={isEn ? 'Export displayed actions to Excel (.xlsx)' : 'تصدير الحركات المعروضة إلى ملف إكسل منسق (.xlsx)'}
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>
                {isExportingExcel
                  ? isEn
                    ? 'Exporting...'
                    : 'جاري التصدير...'
                  : isEn
                  ? `Export Excel (${filteredEvents.length})`
                  : `تصدير Excel (${filteredEvents.length})`}
              </span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredEvents.length === 0}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl glass-subtle px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80 transition-colors disabled:opacity-45"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>CSV ({filteredEvents.length})</span>
            </button>

            {unsyncedLocalLogs.length > 0 && (
              <button
                type="button"
                onClick={() => void handlePushLocalLogs()}
                disabled={isPushingLocalLogs}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/80 dark:bg-indigo-950/50 px-3 py-2 text-xs font-semibold text-indigo-800 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
                title={isEn ? 'Push local device logs to dashboard' : 'مزامنة الإجراءات المسجلة محلياً على هذا الجهاز إلى الداشبورد'}
              >
                <UploadCloud className="w-4 h-4 shrink-0" />
                <span>
                  {isEn ? `Push Local Logs (${unsyncedLocalLogs.length})` : `جلب السجل المحلي (${unsyncedLocalLogs.length})`}
                </span>
              </button>
            )}

            {onBackToApp && (
              <button
                type="button"
                onClick={onBackToApp}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-300 dark:border-sky-800/60 bg-sky-50/80 dark:bg-sky-950/40 px-3 py-2 text-xs font-semibold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors"
              >
                <ArrowLeft className={`w-4 h-4 shrink-0 ${isEn ? 'rotate-180' : ''}`} />
                <span>{isEn ? 'Main App' : 'البرنامج الرئيسي'}</span>
              </button>
            )}

            <div
              className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 rounded-xl glass-subtle px-2.5 py-1.5"
              title={
                sessionExpiresAt && sessionStayDays !== 0
                  ? `${isEn ? 'Expires:' : 'صالح حتى:'} ${new Date(sessionExpiresAt).toLocaleDateString(dateLocale)}`
                  : isEn
                  ? 'Continuous protected session'
                  : 'جلسة محمية مستمرة'
              }
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <select
                aria-label={isEn ? 'Session duration' : 'مدة الجلسة'}
                data-testid="dashboard-session-ttl-select"
                disabled={extendingSession}
                value={sessionStayDays}
                onChange={(e) => void handleUpdateSessionStayDays(Number(e.target.value) as DashboardSessionStayDays)}
                className="bg-transparent text-[11px] font-bold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                <option className="bg-white dark:bg-slate-900" value={7}>
                  {isEn ? 'Session: 7 Days' : 'الجلسة: 7 أيام'}
                </option>
                <option className="bg-white dark:bg-slate-900" value={4}>
                  {isEn ? 'Session: 4 Days' : 'الجلسة: 4 أيام'}
                </option>
                <option className="bg-white dark:bg-slate-900" value={30}>
                  {isEn ? 'Session: 30 Days' : 'الجلسة: 30 يوماً'}
                </option>
                <option className="bg-white dark:bg-slate-900" value={0}>
                  {isEn ? 'Session: Continuous' : 'الجلسة: مفتوحة باستمرار'}
                </option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors"
              title={isEn ? 'Sign out from dashboard' : 'تسجيل الخروج من لوحة التحكم'}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'Logout' : 'خروج'}</span>
            </button>
          </div>
        </header>

        {syncStatusBanner && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2"
          >
            <span>{syncStatusBanner}</span>
            <button
              type="button"
              onClick={() => setSyncStatusBanner(null)}
              className="p-1 text-emerald-700 dark:text-emerald-300 hover:opacity-75"
              aria-label={isEn ? 'Dismiss notice' : 'إغلاق الإشعار'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {systemStatus && (!systemStatus.durableStorageConfigured || systemStatus.durableStorageReachable === false) && (
          <div
            role="alert"
            data-testid="dashboard-persistence-warning"
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2 ${
              systemStatus.durableStorageConfigured && systemStatus.durableStorageReachable === false
                ? 'border-red-500/45 bg-red-500/10 text-red-900 dark:text-red-200'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
            }`}
          >
            <span className="min-w-0">
              {systemStatus.durableStorageConfigured && systemStatus.durableStorageReachable === false ? (
                <>
                  <strong>{isEn ? 'Database configured but unreachable.' : 'قاعدة البيانات مهيأة لكنها غير قابلة للوصول.'}</strong>{' '}
                  {systemStatus.durableStorageError ||
                    (isEn
                      ? 'Reads/writes are falling back to temporary local storage until the database recovers.'
                      : 'القراءة والكتابة تعمل مؤقتاً على تخزين الخادم المحلي حتى تستعيد القاعدة الاتصال.')}
                </>
              ) : (
                <>
                  <strong>{isEn ? 'No permanent database (DATABASE_URL / SQL_*).' : 'لا توجد قاعدة بيانات دائمة (DATABASE_URL / SQL_*).'}</strong>{' '}
                  {isEn
                    ? 'Sync data, posts, messages, notes and templates may be lost on every update/republish. Download a backup before updating, or set up free Neon once.'
                    : 'بيانات المزامنة والمنشورات والرسائل والملاحظات والقوالب قد تُفقد عند كل تحديث/إعادة نشر. نزّل نسخة احتياطية قبل التحديث، أو فعّل Neon المجاني مرة واحدة.'}
                </>
              )}
            </span>
            <button
              type="button"
              data-testid="dashboard-persistence-warning-btn"
              onClick={() => setActiveView('backup')}
              className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold text-white cursor-pointer ${
                systemStatus.durableStorageConfigured && systemStatus.durableStorageReachable === false
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-amber-600 hover:bg-amber-500'
              }`}
            >
              {isEn ? 'Backup & setup' : 'النسخة الاحتياطية والإعداد'}
            </button>
          </div>
        )}


        {systemStatus?.dbUsage && (
          <div data-testid="dashboard-db-quota-meter"
            className="rounded-xl border border-slate-300/60 dark:border-slate-600/60 px-4 py-3 text-xs sm:text-sm space-y-1.5">
            <div className="flex flex-wrap justify-between gap-2 font-bold">
              <span>{isEn ? 'Neon Free storage reference (if applicable) — not transfer' : 'مرجع مساحة Neon Free (إن انطبق)، وليس نقل البيانات'}</span>
              <span dir="ltr">{(systemStatus.dbUsage.bytes / 1048576).toFixed(1)} MB / 1024 MB · {systemStatus.dbUsage.percent}%</span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div className={`h-full transition-all ${systemStatus.dbUsage.level === 'critical' ? 'bg-red-500' : systemStatus.dbUsage.level === 'warning' ? 'bg-amber-500' : systemStatus.dbUsage.level === 'notice' ? 'bg-sky-500' : 'bg-emerald-500'}`}
                style={{ width: `${Math.min(100, systemStatus.dbUsage.percent)}%` }} />
            </div>
            <p className="text-[11px] leading-5 opacity-80">
              {isEn
                ? `Measured with pg_database_size(current_database()); it covers this database only, not other databases/branches or the account-wide total. Neon Free reference: 1 GB per project and 20 GB across the account's free projects. JSON payload shown here is only wfm_social_store. Alerts use the 1 GB reference at 50% / 70% / 90%; verify actual plan usage in Neon Console.`
                : `القياس عبر pg_database_size(current_database()) ويخص قاعدة البيانات الحالية فقط، لا قواعد/فروع أخرى ولا إجمالي الحساب. مرجع Neon Free هو 1 غيغابايت لكل مشروع و20 غيغابايت لمشاريع الحساب المجانية. حمولة JSON المعروضة هنا تخص wfm_social_store فقط. تعتمد تنبيهات 50% و70% و90% على مرجع 1 غيغابايت؛ تحقّق من الاستهلاك الفعلي في لوحة Neon.`}
            </p>
            {systemStatus.dbUsage.egressEstimate && (
              <p className="text-[11px] leading-5 font-semibold" data-testid="dashboard-db-egress-estimate">
                {isEn
                  ? `Unmeasured estimate based only on the JSON payload in wfm_social_store: one payload download ≈ ${(systemStatus.dbUsage.egressEstimate.estimatedFullDownloadBytes / 1048576).toFixed(1)} MB (about ${systemStatus.dbUsage.egressEstimate.fullDownloadsToLimit ?? '—'} such payloads per 5 GB). It excludes telemetry_events and other Neon services; Free-plan transfer is shared across Postgres, Storage and Functions. Check actual transfer in Neon Console.${systemStatus.dbUsage.egressEstimate.level === 'warning' ? ' Payload is large; this is not an account usage reading.' : ''}`
                  : `تقدير غير مقاس يعتمد فقط على حمولة JSON في wfm_social_store: تنزيل حمولة واحدة نحو ${(systemStatus.dbUsage.egressEstimate.estimatedFullDownloadBytes / 1048576).toFixed(1)} ميغابايت (نحو ${systemStatus.dbUsage.egressEstimate.fullDownloadsToLimit ?? '—'} حمولة من مرجع 5 غيغابايت). لا يشمل telemetry_events أو خدمات Neon الأخرى؛ نقل Free مشترك بين Postgres وStorage وFunctions. تحقّق من النقل الفعلي في لوحة Neon.${systemStatus.dbUsage.egressEstimate.level === 'warning' ? ' الحمولة كبيرة؛ هذا ليس قياسًا لاستهلاك الحساب.' : ''}`}
              </p>
            )}
            {systemStatus.localHttpTransferMetrics && (
              <div className="mt-3 border-t border-slate-300/50 dark:border-slate-600/50 pt-3 space-y-2" data-testid="dashboard-local-transfer-metrics">
                <div className="font-bold">
                  {isEn ? 'Observed API payload transfer on this server process' : 'نقل حمولة API المرصود على عملية الخادم هذه'}
                  <span className="ms-2 font-normal" dir="ltr">
                    {systemStatus.localHttpTransferMetrics.totals.requests} {isEn ? 'requests' : 'طلب'} ·
                    {' '}{(systemStatus.localHttpTransferMetrics.totals.requestBytes / 1048576).toFixed(2)} MB {isEn ? 'in' : 'داخل'} /
                    {' '}{(systemStatus.localHttpTransferMetrics.totals.responseBytes / 1048576).toFixed(2)} MB {isEn ? 'out' : 'خارج'}
                  </span>
                </div>
                <p className="text-[11px] leading-5 opacity-80">
                  {isEn
                    ? 'Process-local counters since this instance started; measures HTTP payload Content-Length when available and excludes headers. Chunked or unknown lengths are counted separately. This is not fleet-wide traffic or Neon account transfer.'
                    : 'عدادات محلية لهذه العملية منذ تشغيلها؛ تقيس Content-Length لحمولة HTTP عند توفره ولا تشمل الترويسات. تُحصى الأطوال المقطّعة أو غير المعروفة منفصلة. هذا ليس إجمالي حركة كل النسخ أو نقل حساب Neon.'}
                </p>
                <div className="space-y-1">
                  {Object.entries(systemStatus.localHttpTransferMetrics.byRoute).slice(0, 8).map(([route, metric]) => (
                    <div key={route} className="flex flex-wrap justify-between gap-x-3 text-[11px]" dir="ltr">
                      <span className="break-all">{route}</span>
                      <span className="font-mono whitespace-nowrap">
                        {metric.requests} req · {((metric.requestBytes + metric.responseBytes) / 1024).toFixed(1)} KiB
                        {(metric.unmeasuredRequestBytes + metric.unmeasuredResponseBytes) > 0
                          ? ` · ${metric.unmeasuredRequestBytes + metric.unmeasuredResponseBytes} ${isEn ? 'unmeasured' : 'غير مقاس'}`
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
                {systemStatus.durableTransferMetrics && (
                  <div className="border-t border-slate-300/40 dark:border-slate-600/40 pt-2">
                    <div className="font-semibold">
                      {isEn ? 'Observed durable JSON payloads (this process)' : 'حمولات JSON الدائمة المرصودة (هذه العملية)'}
                    </div>
                    <p className="text-[11px] leading-5 opacity-80">
                      {isEn
                        ? 'Payload byte estimates from rows read/written by the adapter; version-only checks transfer no JSON payload. Counters reset on restart and do not include PostgreSQL protocol overhead or other server instances.'
                        : 'تقدير بايتات الحمولة من الصفوف التي قرأها/كتبها المحوّل؛ فحص الإصدار وحده لا ينقل JSON. تُصفّر العدادات عند إعادة التشغيل ولا تشمل بروتوكول PostgreSQL أو نسخ الخادم الأخرى.'}
                    </p>
                    <div className="space-y-1">
                      {Object.entries(systemStatus.durableTransferMetrics.byCollection)
                        .sort((a, b) => (b[1].payloadBytes + b[1].writeBytes) - (a[1].payloadBytes + a[1].writeBytes))
                        .slice(0, 6)
                        .map(([collection, metric]) => (
                          <div key={collection} className="flex flex-wrap justify-between gap-x-3 text-[11px]" dir="ltr">
                            <span>{collection}</span>
                            <span className="font-mono whitespace-nowrap">
                              {metric.versionChecks} {isEn ? 'version checks' : 'فحص إصدار'} ·
                              {' '}{(metric.payloadBytes / 1024).toFixed(1)} KiB read ·
                              {' '}{(metric.writeBytes / 1024).toFixed(1)} KiB written ·
                              {' '}{metric.casConflicts} CAS conflicts
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {systemStatus?.dbUsage && systemStatus.dbUsage.level !== 'ok' && (
          <div role="alert" data-testid="dashboard-db-quota-warning"
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm ${systemStatus.dbUsage.level === 'critical'
              ? 'border-red-500/50 bg-red-500/10 text-red-900 dark:text-red-200'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'}`}>
            <strong>{isEn ? 'Database storage warning: ' : 'تنبيه مساحة قاعدة البيانات: '}</strong>
            {isEn
              ? `using ${systemStatus.dbUsage.percent}% of the 1 GB Neon Free reference (${(systemStatus.dbUsage.bytes / 1048576).toFixed(1)} MB). Before cleanup, make and verify a separate database backup with Neon tools or pg_dump; confirm the actual quota in Neon Console.`
              : `استُخدم ${systemStatus.dbUsage.percent}% من مرجع Neon Free البالغ 1 غيغابايت (${(systemStatus.dbUsage.bytes / 1048576).toFixed(1)} ميغابايت). قبل أي تنظيف، أنشئ نسخة مستقلة من قاعدة البيانات وتحقق منها بأدوات Neon أو pg_dump، وراجع الحصة الفعلية في لوحة Neon.`}
          </div>
        )}

        {systemStatus?.security && (
          <div
            role={systemStatus.security.threatLevel === 'high' || systemStatus.security.threatLevel === 'medium' ? 'alert' : 'status'}
            data-testid="dashboard-security-monitor"
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm ${
              systemStatus.security.threatLevel === 'high'
                ? 'border-red-500/50 bg-red-500/10 text-red-900 dark:text-red-200'
                : systemStatus.security.threatLevel === 'medium'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <strong>
              {isEn ? 'Protection program: ' : 'برنامج الحماية: '}
              {systemStatus.security.threatLevel === 'none'
                ? isEn ? 'no attack signs in the last 15 minutes ✓' : 'لا علامات هجوم في آخر 15 دقيقة ✓'
                : systemStatus.security.threatLevel === 'high'
                  ? isEn ? 'HIGH threat — possible attack now' : 'تهديد عالٍ — هجوم محتمل الآن'
                  : systemStatus.security.threatLevel === 'medium'
                    ? isEn ? 'medium threat — suspicious activity' : 'تهديد متوسط — نشاط مشبوه'
                    : isEn ? 'low — minor suspicious activity' : 'منخفض — نشاط مشبوه بسيط'}
            </strong>
            <span className="opacity-80">
              {' '}· {isEn ? 'suspicious events' : 'أحداث مشبوهة'}: {systemStatus.security.totalSuspicious}
              {' '}· {isEn ? 'sources' : 'مصادر'}: {systemStatus.security.distinctIps}
            </span>
            {systemStatus.security.findings.length > 0 && (
              <ul className="mt-1.5 list-disc ps-5 space-y-0.5">
                {systemStatus.security.findings.map((f, i) => (
                  <li key={i}><strong>{isEn ? f.titleEn : f.titleAr}:</strong> {isEn ? f.detailEn : f.detailAr}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="dash-layout">
          <aside className="dash-sidebar" aria-label={isEn ? 'Dashboard sections' : 'أقسام لوحة التحكم'}>
            <div className="dash-sidebar-title flex items-center gap-1.5">
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
              <span>{isEn ? 'Dashboard' : 'لوحة التحكم'}</span>
            </div>
            <nav className="flex flex-col gap-1">
              {dashboardNavItems.map((item) => {
                const NavIcon = item.icon;
                const isActive = activeView === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-testid={`dashboard-side-${item.key}`}
                    data-active={isActive}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => setActiveView(item.key)}
                    className="dash-nav-item"
                  >
                    <NavIcon className="w-4 h-4 shrink-0" />
                    <span className="leading-snug">{item.label}</span>
                    <span className="dash-nav-badge">{item.badge}</span>
                  </button>
                );
              })}
            </nav>
            <div className="dash-sidebar-footer">
              <div className="font-mono" dir="ltr">
                {OWNER_EMAIL}
              </div>
              <div>
                {isEn ? 'Version' : 'الإصدار'} v{CURRENT_APP_VERSION}
                {lastUpdated
                  ? ` · ${isEn ? 'Updated' : 'آخر تحديث'} ${lastUpdated.toLocaleTimeString(dateLocale)}`
                  : ''}
              </div>
              {systemStatus && (
                <div data-testid="dashboard-system-status">
                  {isEn ? 'System' : 'النظام'}: SQL {systemStatus.sqlConfigured ? '✓' : '—'} · {isEn ? 'Email' : 'البريد'} {systemStatus.emailConfigured ? '✓' : '—'} · Gemini {systemStatus.geminiConfigured ? '✓' : '—'} · {isEn ? 'Session secret' : 'سر الجلسة'} {systemStatus.dashboardSecretConfigured ? '✓' : '—'}
                </div>
              )}
            </div>
          </aside>

          <div className="dash-main">
        {/* Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="dash-kpi rounded-2xl glass-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                {isEn ? 'Connected Devices' : 'الأجهزة المتصلة'}
              </span>
              <Smartphone className="w-4 h-4 text-emerald-500 shrink-0" />
            </div>
            <div className="dash-kpi-value font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {uniqueDevices}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate">
              {isEn ? 'Active field devices' : 'أجهزة ميدانية نشطة'}
            </div>
            <DashboardSparkline
              values={dailyActivitySeries.map((d) => d.devices)}
              stroke="#10b981"
              label={isEn ? 'Active devices, last 14 days' : 'الأجهزة النشطة خلال آخر 14 يوماً'}
            />
          </div>

          <div className="dash-kpi rounded-2xl glass-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                {isEn ? 'Total Actions' : 'إجمالي الحركات'}
              </span>
              <Activity className="w-4 h-4 text-sky-500 shrink-0" />
            </div>
            <div className="dash-kpi-value font-mono tabular-nums text-slate-900 dark:text-white">
              {totalActions}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 flex items-center gap-1.5 flex-wrap">
              <span className="truncate">{isEn ? 'Creates, updates & deletes' : 'إضافات وتعديلات وحذف'}</span>
              {actionsDeltaPct !== null && (
                <span className="dash-delta" data-dir={actionsDeltaPct >= 0 ? 'up' : 'down'}>
                  {actionsDeltaPct >= 0 ? '▲' : '▼'} {Math.abs(actionsDeltaPct)}%
                  <span className="font-semibold opacity-80">{isEn ? 'vs prev. week' : 'مقارنة بالأسبوع السابق'}</span>
                </span>
              )}
            </div>
            <DashboardSparkline
              values={dailyActivitySeries.map((d) => d.actions)}
              stroke="#0284c7"
              label={isEn ? 'Actions, last 14 days' : 'الحركات خلال آخر 14 يوماً'}
            />
          </div>

          <div className="dash-kpi rounded-2xl glass-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                {isEn ? 'Central Database' : 'حالة القاعدة المركزية'}
              </span>
              <Database className="w-4 h-4 text-indigo-500 shrink-0" />
            </div>
            <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="truncate">{isEn ? 'Online & Synced' : 'متصل ومستقر'}</span>
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate">
              {isEn ? 'Auto-refresh every 15s' : 'تحديث تلقائي كل 15 ثانية'}
            </div>
            <DashboardSparkline
              values={dailyActivitySeries.map((d) => d.devices)}
              stroke="#6366f1"
              label={isEn ? 'Active devices, last 14 days' : 'الأجهزة النشطة خلال آخر 14 يوماً'}
            />
          </div>

          <div className="dash-kpi rounded-2xl glass-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                {isEn ? 'System Version' : 'إصدار النظام'}
              </span>
              <Shield className="w-4 h-4 text-amber-500 shrink-0" />
            </div>
            <div className="dash-kpi-value font-mono tabular-nums text-amber-600 dark:text-amber-300">
              v{CURRENT_APP_VERSION}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate font-mono tabular-nums">
              {lastUpdated ? lastUpdated.toLocaleTimeString(dateLocale) : isEn ? 'Just now' : 'الآن'}
            </div>
          </div>
        </div>

        {activeView === 'events' && (
          <div className="dash-overview">
            <section className="rounded-2xl glass-surface p-4 sm:p-5" aria-label={isEn ? 'Activity chart' : 'رسم النشاط'}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="dash-card-title">{isEn ? 'Operations activity' : 'نشاط العمليات'}</h2>
                  <p className="dash-card-subtitle">
                    {isEn ? 'Actions per day · last 14 days' : 'عدد الحركات يومياً · آخر 14 يوماً'}
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                  {dailyActivitySeries.reduce((sum, d) => sum + d.actions, 0)}{' '}
                  {isEn ? 'actions' : 'حركة'}
                </span>
              </div>
              <div className="w-full h-56 sm:h-64 mt-3" dir="ltr">
                {events.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    {isEn ? 'No activity data yet' : 'لا توجد بيانات نشاط بعد'}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailyActivitySeries} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.18} vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                      <Tooltip
                        formatter={(value: any) => [value, isEn ? 'Actions' : 'الحركات']}
                        contentStyle={{ borderRadius: 10, fontSize: 12 }}
                      />
                      <Bar dataKey="actions" fill={appearanceDarkMode ? '#38bdf8' : '#1E3A5F'} radius={[5, 5, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>

            <section className="rounded-2xl glass-surface p-4 sm:p-5" aria-label={isEn ? 'Recent activity' : 'أحدث النشاط'}>
              <h2 className="dash-card-title">{isEn ? 'Recent activity' : 'أحدث النشاط'}</h2>
              <p className="dash-card-subtitle">{isEn ? 'Latest recorded actions' : 'آخر الحركات المسجلة'}</p>
              {recentActivity.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">
                  {isEn ? 'No recent activity' : 'لا يوجد نشاط حديث'}
                </p>
              ) : (
                <div className="mt-2">
                  {recentActivity.map((ev, idx) => (
                    <div key={ev.eventId || ev.id || `${ev.timestamp}-${idx}`} className="dash-activity-item">
                      <span className="dash-activity-dot" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                          {ev.operatorName || (isEn ? 'Unknown operator' : 'مشغّل غير معروف')}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {ev.actionSummary || ev.actionType}
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0 whitespace-nowrap">
                        {formatRelativeTimeLocalized(ev.timestamp, isEn)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* View Mode Switcher: Telemetry Events vs Per-User Data Pull */}
        <div
          data-testid="dashboard-view-switcher"
          className="flex flex-wrap items-center gap-2 glass-surface rounded-2xl p-2"
        >
          <button
            type="button"
            data-testid="dashboard-tab-events"
            onClick={() => setActiveView('events')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'events'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <ClipboardList className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'Operations Log' : 'سجل الحركات والإجراءات'}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {events.length}
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-users"
            data-action="users-management"
            onClick={() => setActiveView('users')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'users'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'User Workspaces (Pull)' : 'بيانات المستخدمين (سحب حسب اليوزر)'}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {userWorkspaces.length}
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-templates"
            data-action="dashboard-templates"
            onClick={() => setActiveView('templates')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'templates'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <LayoutTemplate className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'Templates' : 'القوالب'}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {templates.length}
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-analytics"
            onClick={() => setActiveView('analytics')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'analytics'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <Activity className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'Employee Performance' : 'أداء الموظفين'}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {employeePerformance.length}
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-posts"
            onClick={() => setActiveView('posts')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'posts'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'Manage Posts' : 'إدارة البوستات'}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {posts.length}
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-chats"
            onClick={() => setActiveView('chats')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'chats'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <Mail className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'Manage Chats' : 'إدارة الشاتات'}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {chats.length}
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-profanity"
            onClick={() => setActiveView('profanity')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'profanity'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'Posts & Chat Filters' : 'فلاتر البوستات والمحادثات'}</span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[10px] font-mono text-emerald-700 dark:text-emerald-300">
              {scopedProfanity.posts.enabled ? '✓' : '×'} / {scopedProfanity.chat.enabled ? '✓' : '×'}
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-backup"
            onClick={() => setActiveView('backup')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'backup'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <Database className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'Persistence & Backup' : 'الحفظ الدائم والنسخ الاحتياطي'}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {systemStatus?.durableStorageConfigured ? '✓' : '!'}
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-security"
            onClick={() => { setActiveView('security'); void loadSecurityStatus(); void loadOwnerAiKeyMetadata(); }}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'security'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{isEn ? 'Security & Attack Sources' : 'الأمان ومصدر الهجوم'}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {(securityStatus ?? systemStatus?.security)?.sources?.reduce((sum, x) => sum + x.count, 0) ?? (securityStatus ?? systemStatus?.security)?.totalSuspicious ?? 0}
            </span>
          </button>

        </div>

        {activeView === 'security' ? (
          <>
          <SecuritySourcesSection security={securityStatus ?? systemStatus?.security} loadError={securityLoadError} onRetry={() => void loadSecurityStatus()} isEn={isEn} onUnbanIp={(ip) => {
            void postJsonToBackendEndpoints('/api/dashboard/security/unban', { ip }, { headers: buildAuthHeaders(), timeoutMs: 15_000 })
              .then((res) => {
                if (res.ok) {
                  setSecurityStatus((prev: any) => prev ? { ...prev, bannedIps: (res.data as any)?.bannedIps ?? [] } : prev);
                  setSystemStatus((prev: any) => prev ? { ...prev, security: { ...prev.security, bannedIps: (res.data as any)?.bannedIps ?? [] } } : prev);
                  showToast('success', isEn ? 'IP unbanned.' : 'تم فك حظر العنوان.');
                } else {
                  showToast('error', isEn ? 'Unban failed.' : 'تعذّر فك الحظر.');
                }
              });
          }} />
          <GeminiKeySettings isEn={isEn} authHeaders={buildAuthHeaders} showToast={showToast} />
          <section data-testid="owner-user-ai-key-metadata" className="rounded-2xl glass-surface p-4 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {isEn ? 'User-added AI keys (metadata only)' : 'مفاتيح الذكاء المضافة من المستخدمين (بيانات وصفية فقط)'}
              </h2>
              <button type="button" onClick={() => void loadOwnerAiKeyMetadata()} disabled={ownerAiKeyMetadataLoading} className="rounded-lg glass-subtle px-3 py-1.5 text-xs font-bold disabled:opacity-50">
                {ownerAiKeyMetadataLoading ? (isEn ? 'Loading…' : 'جارٍ التحميل…') : (isEn ? 'Refresh' : 'تحديث')}
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              {isEn
                ? 'The API secrets and ciphertext are never returned here. Shared use is paused until the 70%/80% threshold meaning, total-quota unit and period are defined. No local usage counters are currently tracked. The current integration cannot verify provider usage or remaining quota; provider limits may be model- or project-scoped and may include use outside WFM, so no balance is shown or estimated.'
                : 'لا تُعرض أسرار API أو النصوص المشفّرة هنا. الاستخدام المشترك متوقف حتى يتحدد معنى عتبتي 70% و80% ووحدة الحصة الإجمالية وفترتها. لا تُسجل عدادات استخدام محلية حاليًا. لا يستطيع التكامل الحالي التحقق من استهلاك المزوّد أو المتبقي؛ وقد تكون حدود المزوّد حسب الموديل أو المشروع وتشمل استخدامًا خارج WFM، لذلك لا يُعرض أو يُقدّر أي رصيد.'}
            </p>
            {ownerAiKeyMetadataError && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{ownerAiKeyMetadataError}</p>}
            {ownerAiKeyMetadataLoading && ownerAiKeyMetadata === null ? (
              <p className="text-xs text-slate-500">{isEn ? 'Loading metadata…' : 'جارٍ تحميل البيانات الوصفية…'}</p>
            ) : ownerAiKeyMetadata && ownerAiKeyMetadata.length === 0 ? (
              <p className="text-xs text-slate-500">{isEn ? 'No user-added keys.' : 'لا توجد مفاتيح مضافة من المستخدمين.'}</p>
            ) : ownerAiKeyMetadata && (
              <div className="space-y-2">
                {ownerAiKeyMetadata.map((key) => (
                  <div key={key.id} className="flex flex-wrap items-center gap-2 rounded-xl glass-subtle px-3 py-2 text-[11px]">
                    <strong className="text-slate-900 dark:text-slate-100">{key.userName === 'غير معروف' && isEn ? 'Unknown user' : key.userName}</strong>
                    <span>{key.provider}{key.label ? ` — ${key.label}` : ''}</span>
                    {key.model && <span dir="ltr" className="text-slate-500">{key.model}</span>}
                    {key.last4 && <span dir="ltr" className="font-mono text-slate-500">••••{key.last4}</span>}
                    <span className={key.enabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500'}>{key.enabled ? (isEn ? 'Enabled' : 'مفعّل') : (isEn ? 'Disabled' : 'معطّل')}</span>
                    <time className="text-slate-500">{new Date(key.addedAt).toLocaleDateString(isEn ? 'en-GB' : 'ar-SA')}</time>
                  </div>
                ))}
              </div>
            )}
          </section>
          </>
        ) : activeView === 'access' ? (
          <DashboardRbacPanel isEn={isEn} />
        ) : activeView === 'backup' ? (
          <section data-testid="dashboard-backup-section" className="space-y-4">
            <div className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Database className="w-5 h-5 text-sky-500" />
                <span>{isEn ? 'Permanent storage & full backup' : 'الحفظ الدائم والنسخة الاحتياطية الكاملة'}</span>
              </h2>
              {systemStatus?.durableStorageConfigured && systemStatus.durableStorageReachable !== false ? (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200" data-testid="dashboard-persistence-ok">
                  {isEn
                    ? 'Permanent database is active and reachable: sync records, community, notes and templates survive updates and republishes. A backup download is still a good habit before big changes.'
                    : 'قاعدة البيانات الدائمة مفعّلة ومتصلة: بيانات المزامنة والمجتمع والملاحظات والقوالب تبقى بعد التحديثات وإعادة النشر. ومع ذلك يُفضّل تنزيل نسخة احتياطية قبل التغييرات الكبيرة.'}
                </div>
              ) : systemStatus?.durableStorageConfigured && systemStatus.durableStorageReachable === false ? (
                <div className="rounded-xl border border-red-500/45 bg-red-500/10 px-4 py-3 text-xs sm:text-sm text-red-900 dark:text-red-200" data-testid="dashboard-persistence-unreachable">
                  <strong>{isEn ? 'Warning: database unreachable.' : 'تحذير: قاعدة البيانات غير قابلة للوصول.'}</strong>{' '}
                  {systemStatus.durableStorageError ||
                    (isEn
                      ? 'The database connection failed; downloads/backups are strongly recommended.'
                      : 'فشل الاتصال بقاعدة البيانات؛ يُنصح بتنزيل نسخة احتياطية فوراً.')}
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200" data-testid="dashboard-persistence-missing">
                  <strong>{isEn ? 'Warning: no DATABASE_URL / SQL_*.' : 'تحذير: لا يوجد DATABASE_URL / SQL_*.'}</strong>{' '}
                  {isEn
                    ? 'Right now data lives in temporary server storage and may be lost on every update: users would need sync re-registration and the pinned post would reset.'
                    : 'البيانات الآن في تخزين خادم مؤقت وقد تُفقد عند كل تحديث: قد تحتاج البيانات للنسخة الاحتياطية بالأسفل أو تفعيل Neon/Cloud SQL.'}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="glass-subtle rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    {isEn ? '1) Backup before updating' : '١) نسخة احتياطية قبل التحديث'}
                  </h3>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    {isEn
                      ? 'One file with sync approvals (incl. credential hashes), bans, posts, comments, messages, notes and templates. Ordinary restore keeps deletion markers; only items you explicitly select can be recovered.'
                      : 'ملف واحد فيه موافقات المزامنة (مع هاشات الاعتمادات) والحظر والمنشورات والتعليقات والرسائل والملاحظات والقوالب. الاستعادة العادية تحترم علامات الحذف؛ ولا تعيد إلا العناصر التي تحددها صراحة.'}
                  </p>
                  <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                    {isEn
                      ? 'Sensitive file: keep it private, never share it.'
                      : 'ملف حساس: احفظه في مكان آمن ولا تشاركه مع أحد أبداً.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="dashboard-full-backup-download-btn"
                      disabled={backupBusy !== null}
                      onClick={() => void handleDownloadFullBackup()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50 cursor-pointer"
                    >
                      {backupBusy === 'download' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                      {isEn ? 'Download full backup' : 'تنزيل النسخة الاحتياطية الكاملة'}
                    </button>
                    <button
                      type="button"
                      data-testid="dashboard-full-backup-restore-btn"
                      disabled={backupBusy !== null}
                      onClick={() => backupFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl glass-subtle px-4 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      {backupBusy === 'restore' ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                      {isEn ? 'Restore from file' : 'استعادة من ملف'}
                    </button>
                    <input
                      ref={backupFileInputRef}
                      type="file"
                      accept="application/json,.json"
                      data-testid="dashboard-full-backup-file-input"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void handleRestoreFullBackupFile(file);
                      }}
                    />
                  </div>
                  {backupResult && (
                    <p role="status" data-testid="dashboard-backup-result" className="rounded-xl bg-emerald-500/12 px-3 py-2 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                      {backupResult}
                    </p>
                  )}
                  {restoreDraft && (
                    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/65 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="backup-restore-title" data-testid="backup-restore-selection-dialog">
                      <div className="glass-surface flex max-h-[90vh] w-full max-w-3xl flex-col gap-3 rounded-2xl p-4 sm:p-6">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 id="backup-restore-title" className="text-base font-bold text-slate-900 dark:text-white">
                              {isEn ? 'Choose deleted items to recover' : 'اختر العناصر المحذوفة التي تريد استعادتها'}
                            </h3>
                            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                              {isEn
                                ? 'Leave everything unchecked for an ordinary restore. Only checked items are explicitly recovered; unchecked items, including deletions, remain untouched, and newer server edits win.'
                                : 'اترك الاختيارات فارغة للاستعادة العادية. لا يُستعاد إلا العنصر المحدد صراحةً؛ وتظل العناصر غير المحددة، بما فيها المحذوفة، كما هي، ولا يُستبدل التعديل الأحدث على الخادم.'}
                            </p>
                          </div>
                          <button type="button" aria-label={isEn ? 'Close' : 'إغلاق'} onClick={() => setRestoreDraft(null)} className="rounded-lg p-2 hover:bg-slate-500/10"><X className="h-4 w-4" /></button>
                        </div>
                        <input
                          type="search"
                          value={restoreSearch}
                          onChange={(event) => setRestoreSearch(event.target.value)}
                          placeholder={isEn ? 'Filter by item text or ID' : 'ابحث بنص العنصر أو معرّفه'}
                          className="w-full rounded-xl border border-slate-300/50 bg-white/60 px-3 py-2 text-sm dark:bg-slate-900/40"
                          data-testid="backup-restore-selection-search"
                        />
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>{isEn ? `${restoreDraft.candidates.length} recoverable backup items` : `${restoreDraft.candidates.length} عنصرًا موجودًا في النسخة`}</span>
                          <span>{isEn ? `${restoreSelectedKeys.size} selected` : `المحدد: ${restoreSelectedKeys.size}`}</span>
                        </div>
                        <div className="min-h-24 flex-1 space-y-1 overflow-y-auto rounded-xl border border-slate-300/30 p-2" data-testid="backup-restore-selection-list">
                          {restoreDraft.candidates
                            .filter((candidate) => `${candidate.label} ${candidate.id} ${candidate.userKey || ''}`.toLocaleLowerCase().includes(restoreSearch.trim().toLocaleLowerCase()))
                            .slice(0, 250)
                            .map((candidate) => {
                              const kindLabel = restoreCandidateKindLabel(candidate.kind, isEn);
                              return (
                                <label key={candidate.key} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-xs hover:bg-sky-500/10">
                                  <input
                                    type="checkbox"
                                    checked={restoreSelectedKeys.has(candidate.key)}
                                    onChange={(event) => setRestoreSelectedKeys((previous) => {
                                      const next = new Set(previous);
                                      if (event.target.checked) next.add(candidate.key);
                                      else next.delete(candidate.key);
                                      return next;
                                    })}
                                    data-testid={`backup-restore-select-${candidate.kind}`}
                                    className="mt-0.5"
                                  />
                                  <span className="min-w-0 flex-1">
                                  <span className="me-2 rounded bg-slate-500/10 px-1.5 py-0.5 font-semibold">{kindLabel}</span>
                                  <span className="break-words">{candidate.label}</span>
                                  {candidate.kind !== 'userAiKeys' && <span className="ms-2 break-all font-mono text-[10px] text-slate-500">{candidate.id}</span>}
                                  {candidate.userKey && candidate.kind !== 'userAiKeys' && <span className="ms-2 break-all text-[10px] text-slate-500">{candidate.userKey}</span>}
                                  </span>
                                </label>
                              );
                            })}
                          {restoreDraft.candidates.length === 0 && <p className="p-3 text-xs text-slate-500">{isEn ? 'No active backup items can be selected.' : 'لا توجد عناصر نشطة في النسخة للاختيار.'}</p>}
                        </div>
                        <p className="text-[10px] text-slate-500">
                          {isEn ? 'At most 250 filtered rows are shown at once; use search to find more.' : 'يُعرض حتى ٢٥٠ صفًا مطابقًا في المرة؛ استخدم البحث للوصول إلى بقية العناصر.'}
                        </p>
                        <div className="flex flex-wrap justify-end gap-2">
                          <button type="button" onClick={() => setRestoreDraft(null)} className="rounded-xl glass-subtle px-4 py-2 text-xs font-bold">{isEn ? 'Cancel' : 'إلغاء'}</button>
                          <button type="button" disabled={backupBusy !== null} onClick={() => void handleConfirmFullBackupRestore()} className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                            {backupBusy === 'restore' && <Loader2 className="h-4 w-4 animate-spin" />}
                            {isEn ? 'Restore backup' : 'استعادة النسخة'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="glass-subtle rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    {isEn ? '2) Permanent fix once: free Neon database' : '٢) الحل الدائم مرة واحدة: قاعدة Neon مجانية'}
                  </h3>
                  <ol className="list-decimal space-y-1.5 ps-5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    <li>{isEn ? 'First download the full backup above (before updating).' : 'أولاً نزّل النسخة الاحتياطية الكاملة من الأعلى (قبل التحديث).'}</li>
                    <li>
                      {isEn ? 'Open ' : 'افتح '}
                      <a href="https://neon.tech" target="_blank" rel="noreferrer" className="font-bold text-sky-600 underline dark:text-sky-300">neon.tech</a>
                      {isEn ? ', create a free account and a new project (Postgres).' : ' وأنشئ حساباً مجانياً ومشروعاً جديداً (Postgres).'}
                    </li>
                    <li>{isEn ? 'Copy the connection string that starts with postgresql:// (the pooled one is fine).' : 'انسخ رابط الاتصال الذي يبدأ بـ postgresql:// (الرابط المجمّع pooled مناسب).'}</li>
                    <li>{isEn ? 'In the publish settings (AI Studio / Cloud Run environment variables) add a variable named DATABASE_URL and paste the link as its value. Do not put it in code or chat.' : 'في إعدادات النشر (متغيرات البيئة في AI Studio / Cloud Run) أضف متغيراً اسمه DATABASE_URL والصق الرابط قيمةً له. لا تضعه في الكود أو المحادثة.'}</li>
                    <li>{isEn ? 'Republish, then open this page: the warning should turn green. If sync approvals were already lost, restore the backup file here once.' : 'أعد النشر ثم افتح هذه الصفحة: يجب أن يتحول التحذير للأخضر. ولو كانت موافقات المزامنة فُقدت بالفعل، استعد ملف النسخة الاحتياطية هنا مرة واحدة.'}</li>
                  </ol>
                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {isEn
                      ? 'Why not Google Drive/Sheets via Composio? Those need a per-user connected account + API key and would park credential hashes in a personal file — not a safe server store. Neon Postgres is the right free home.'
                      : 'لماذا لا نستخدم Google Drive/Sheets عبر Composio؟ لأنها تحتاج حساباً متصلاً ومفتاحاً لكل مستخدم، وستضع هاشات الاعتمادات في ملف شخصي — ليست مخزناً خادمياً آمناً. Neon Postgres هو المكان المجاني الصحيح.'}
                  </p>
                </div>
              </div>
            </div>
          </section>
        ) : activeView === 'posts' ? (
          <section data-testid="dashboard-posts-section" className="space-y-5">
            <div className="rounded-2xl glass-surface p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Layers className="w-4.5 h-4.5 text-sky-500" />
                  <span>
                    {isEn
                      ? 'Posts Management (Publish Full Posts, Edit Text & Photos)'
                      : 'إدارة البوستات (نشر بوستات كاملة + تعديل النص والصور)'}
                  </span>
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'Publish new announcements or edit/remove post photos and content — synced live to the Community feed.'
                    : 'انشر بوستات كاملة مباشرة أو عدّل الصور والنصوص والتثبيت على البوستات الموجودة لتظهر فوراً في قسم المجتمع.'}
                </p>
              </div>
              <input
                type="text"
                value={postSearchFilter}
                onChange={(e) => setPostSearchFilter(e.target.value)}
                placeholder={isEn ? 'Search posts...' : 'بحث داخل البوستات...'}
                className="sm:w-64 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Publish Full Post Form directly inside Dashboard */}
            <form
              data-testid="dashboard-create-post-form"
              onSubmit={async (e) => {
                e.preventDefault();
                if (newPostBusy || newPostCompressing) return;
                if (!newPostTitle.trim() && !newPostText.trim() && !newPostImage) {
                  showToast('error', isEn ? 'Add a title, text, or image first.' : 'يرجى إضافة عنوان أو نص أو صورة قبل النشر.');
                  return;
                }
                setNewPostBusy(true);
                const res = await postJsonToBackendEndpoints<{ ok: boolean; post?: any; error?: string }>(
                  '/api/dashboard/posts',
                  {
                    title: newPostTitle.trim(),
                    authorName:
                      newPostAuthor.trim() ||
                      (isEn ? 'Follow-Up System Management' : 'إدارة نظام المتابعة'),
                    text: newPostText.trim(),
                    ...(newPostImage ? { imageDataUrl: newPostImage } : {}),
                    isPinned: newPostPinned,
                  },
                  { headers: buildAuthHeaders(), timeoutMs: 20_000 }
                );
                setNewPostBusy(false);
                if (res.statusCode === 401) {
                  resetAuthToLoginGuard(
                    isEn ? 'Session expired. Verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.'
                  );
                  return;
                }
                if (res.ok && res.data?.post) {
                  const created = res.data.post;
                  setPosts((prev) => {
                    const next = [created, ...prev.filter((item) => item.id !== created.id)];
                    return next.sort((a, b) => {
                      const ap = a.isPinned ? 1 : 0;
                      const bp = b.isPinned ? 1 : 0;
                      if (ap !== bp) return bp - ap;
                      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
                    });
                  });
                  setNewPostTitle('');
                  setNewPostText('');
                  setNewPostImage(undefined);
                  setNewPostPinned(false);
                  showToast('success', isEn ? 'Post published to Community!' : 'تم نشر البوست بنجاح وظهوره فوراً في قسم المجتمع.');
                } else {
                  showToast('error', res.error || (isEn ? 'Failed to publish post.' : 'تعذر نشر البوست من الداشبورد.'));
                }
              }}
              className="glass-subtle rounded-2xl p-4 border border-sky-400/35 dark:border-sky-600/35 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-sky-500" />
                  <span>{isEn ? 'Publish New Post to Community' : 'نشر بوست جديد متكامل في المجتمع'}</span>
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="dashboard-new-post-pinned"
                    checked={newPostPinned}
                    onChange={(e) => setNewPostPinned(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-sky-600"
                  />
                  <Pin className="w-3.5 h-3.5 text-sky-500" />
                  <span>{isEn ? 'Pin Post at Top' : 'تثبيت البوست بالأعلى'}</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  data-testid="dashboard-new-post-title"
                  value={newPostTitle}
                  onChange={(e) => setNewPostTitle(e.target.value)}
                  maxLength={120}
                  placeholder={isEn ? 'Post title (optional)...' : 'عنوان البوست (مثال: تنويه هام للفريق)...'}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <input
                  type="text"
                  data-testid="dashboard-new-post-author"
                  value={newPostAuthor}
                  onChange={(e) => setNewPostAuthor(e.target.value)}
                  maxLength={100}
                  placeholder={isEn ? 'Publisher / Author name...' : 'اسم الناشر / الإدارة...'}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <textarea
                rows={3}
                data-testid="dashboard-new-post-text"
                value={newPostText}
                onChange={(e) => setNewPostText(e.target.value)}
                maxLength={1500}
                placeholder={isEn ? 'Write post content here...' : 'اكتب نص ومحتوى البوست الكامل هنا...'}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />

              {newPostImage && (
                <div className="relative inline-block">
                  <img
                    src={newPostImage}
                    alt={isEn ? 'Post attachment preview' : 'معاينة مرفق البوست'}
                    data-testid="dashboard-new-post-image-preview"
                    className="max-h-48 rounded-xl border border-slate-300 dark:border-slate-700 object-contain bg-slate-950/15"
                  />
                  <button
                    type="button"
                    onClick={() => setNewPostImage(undefined)}
                    aria-label={isEn ? 'Remove image' : 'إزالة الصورة'}
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-rose-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <button
                    type="button"
                    data-testid="dashboard-new-post-image-btn"
                    disabled={newPostCompressing}
                    onClick={() => newPostImageInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:brightness-95 cursor-pointer"
                  >
                    {newPostCompressing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5 text-sky-500" />
                    )}
                    <span>{newPostImage ? (isEn ? 'Change Photo' : 'تغيير الصورة') : (isEn ? 'Attach Photo' : 'إرفاق صورة للبوست')}</span>
                  </button>
                  <input
                    ref={newPostImageInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    data-testid="dashboard-new-post-image-input"
                    className="hidden"
                    onChange={async (ev) => {
                      const file = ev.target.files?.[0];
                      ev.target.value = '';
                      if (!file) return;
                      setNewPostCompressing(true);
                      try {
                        const dataUrl = await compressImageFileToDataUrl(file, {
                          maxSide: 960,
                          maxDataUrlLength: 230_000,
                        });
                        setNewPostImage(dataUrl);
                      } catch (err) {
                        showToast('error', toProviderFacingError(err, isEn ? 'Could not compress the image.' : 'تعذر ضغط الصورة.', isEn));
                      } finally {
                        setNewPostCompressing(false);
                      }
                    }}
                  />
                </div>

                <button
                  type="submit"
                  data-testid="dashboard-publish-post-btn"
                  disabled={newPostBusy || newPostCompressing || (!newPostTitle.trim() && !newPostText.trim() && !newPostImage)}
                  className="inline-flex items-center gap-1.5 rounded-xl accent-btn px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {newPostBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{isEn ? 'Publish Post Now' : 'نشر البوست الآن في المجتمع'}</span>
                </button>
              </div>
            </form>

            <div className="space-y-3">
              {(() => {
                const pq = postSearchFilter.trim().toLowerCase();
                const visiblePosts = posts.filter((p) => {
                  if (!pq) return true;
                  const author = (p.authorName || p.operatorName || '').toLowerCase();
                  return (
                    (p.title || '').toLowerCase().includes(pq) ||
                    (p.text || '').toLowerCase().includes(pq) ||
                    author.includes(pq) ||
                    (p.operatorPhone || '').toLowerCase().includes(pq)
                  );
                });
                return visiblePosts.length > 0 ? (
                  visiblePosts.map((p) => {
                    const displayAuthor = p.authorName || p.operatorName || (isEn ? 'User' : 'مستخدم');
                    return (
                      <div
                        key={p.id}
                        data-testid={`dashboard-post-card-${p.id}`}
                        className={`glass-subtle rounded-xl p-4 space-y-2.5 border ${
                          p.isPinned
                            ? 'border-sky-400/60 dark:border-sky-500/45'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-800 dark:text-slate-200">
                              {displayAuthor}
                              {p.operatorPhone ? ` (${p.operatorPhone})` : ''}
                            </span>
                            {p.isPinned && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 border border-sky-400/40 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                                <Pin className="w-3 h-3" />
                                <span>{isEn ? 'Pinned' : 'مثبت'}</span>
                              </span>
                            )}
                          </div>
                          <span className="font-mono">{new Date(p.createdAt).toLocaleString(dateLocale)}</span>
                        </div>
                        {p.title && (
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">{p.title}</h4>
                        )}
                        {p.text && (
                          <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap">{p.text}</p>
                        )}
                        {p.imageDataUrl && (
                          <div className="pt-1">
                            <img
                              src={p.imageDataUrl}
                              alt={p.title || displayAuthor}
                              data-testid={`dashboard-post-img-${p.id}`}
                              className="max-h-56 rounded-xl border border-slate-200 dark:border-slate-700 object-contain bg-slate-950/15"
                            />
                          </div>
                        )}
                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                          <button
                            type="button"
                            data-testid={`dashboard-edit-post-${p.id}`}
                            onClick={() => {
                              setEditingPostTarget({
                                id: p.id,
                                authorName: displayAuthor,
                                title: p.title || '',
                                text: p.text || '',
                                imageDataUrl: p.imageDataUrl,
                                isPinned: Boolean(p.isPinned),
                              });
                              setEditingPostTitle(p.title || '');
                              setEditingPostDraft(p.text || '');
                              setEditingPostImage(p.imageDataUrl);
                              setEditingPostRemoveImage(false);
                              setEditingPostPinned(Boolean(p.isPinned));
                            }}
                            className="px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 text-xs font-semibold hover:bg-sky-500/25 cursor-pointer"
                          >
                            {isEn ? 'Edit Post & Photo' : 'تعديل البوست والصورة'}
                          </button>
                          <button
                            type="button"
                            data-testid={`dashboard-delete-post-${p.id}`}
                            onClick={() => {
                              setConfirmDeletePostTarget({
                                id: p.id,
                                operatorName: displayAuthor,
                                preview: (p.title || p.text || '').slice(0, 120),
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/25 cursor-pointer"
                          >
                            {isEn ? 'Delete Permanently (Both Sides)' : 'حذف نهائي بالكامل (من الطرفين)'}
                          </button>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-slate-500 italic py-6 text-center">
                    {isEn ? 'No matching posts found right now.' : 'لا توجد بوستات مطابقة للبحث حالياً.'}
                  </p>
                );
              })()}
            </div>
            <div className="space-y-3 border-t border-slate-200/70 dark:border-slate-700/70 pt-4" data-testid="dashboard-comments-section">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isEn ? `Post Comments (${postComments.length})` : `تعليقات البوستات (${postComments.length})`}
              </h3>
              {postComments.length === 0 ? (
                <p className="text-xs text-slate-500 italic">{isEn ? 'No comments yet.' : 'لا توجد تعليقات بعد.'}</p>
              ) : postComments.map((c) => (
                <div key={c.id} className="glass-subtle rounded-xl p-3 flex items-start justify-between gap-3 border border-slate-200 dark:border-slate-800">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">{c.authorName || (isEn ? 'User' : 'مستخدم')} · {new Date(c.createdAt).toLocaleString(dateLocale)}</p>
                    <p className="text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap">{c.text}</p>
                  </div>
                  <button
                    type="button"
                    data-testid={`dashboard-delete-comment-${c.id}`}
                    disabled={moderationBusy}
                    onClick={async () => {
                      if (!window.confirm(isEn ? 'Delete this comment permanently?' : 'حذف هذا التعليق نهائياً؟')) return;
                      setModerationBusy(true);
                      const res = await deleteJsonFromBackendEndpoints<{ ok: boolean; error?: string }>(
                        `/api/dashboard/posts/${encodeURIComponent(c.postId)}/comments/${encodeURIComponent(c.id)}`,
                        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
                      );
                      setModerationBusy(false);
                      if (res.ok) {
                        setPostComments((prev) => prev.filter((x) => x.id !== c.id));
                        showToast('success', isEn ? 'Comment deleted.' : 'تم حذف التعليق نهائياً.');
                      } else {
                        showToast('error', res.error || (isEn ? 'Could not delete comment.' : 'تعذر حذف التعليق.'));
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/25 cursor-pointer shrink-0"
                  >
                    {isEn ? 'Delete' : 'حذف نهائي'}
                  </button>
                </div>
              ))}
            </div>
            </div>
          </section>
        ) : activeView === 'chats' ? (
          <section data-testid="dashboard-chats-section" className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-4.5 h-4.5 text-emerald-500" />
                  <span>
                    {isEn
                      ? 'User Chats & Conversations Moderation (View, Edit & Delete)'
                      : 'رؤية وإدارة شاتات ومحادثات الناس (عرض، تعديل، وحذف)'}
                  </span>
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'Monitor community groups, member activity, and direct messages; hidden messages remain recoverable here.'
                    : 'متابعة مجموعات المجتمع وأعضائها ورسائلهم، مع إبقاء الرسائل المخفية قابلة للاستعادة هنا.'}
                </p>
              </div>
              <input
                type="text"
                value={chatSearchFilter}
                onChange={(e) => setChatSearchFilter(e.target.value)}
                placeholder={isEn ? 'Search sender, recipient, or message...' : 'بحث بالمرسل أو المستلم أو نص الرسالة...'}
                aria-label={isEn ? 'Search sender, recipient, or message' : 'البحث بالمرسل أو المستلم أو نص الرسالة'}
                className="sm:w-64 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div data-testid="dashboard-community-groups" className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isEn ? 'Community groups & activity' : 'مجموعات المجتمع ونشاطها'}
                </h3>
                <span className="text-xs text-slate-500">{groups.length}</span>
              </div>
              {groups.length === 0 ? (
                <p className="text-xs text-slate-500 py-3 text-center">
                  {isEn ? 'No community groups yet.' : 'لا توجد مجموعات مجتمع حتى الآن.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {groups.map((group: any) => {
                    const groupMessages = chats.filter((message) => message.groupId === group.id);
                    const participants = Array.isArray(group.participants) ? group.participants : [];
                    return (
                      <details key={group.id} className="glass-subtle rounded-xl border border-slate-200 dark:border-slate-800">
                        <summary className="cursor-pointer list-none p-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-white">
                            {group.name || group.title || (isEn ? 'Untitled group' : 'مجموعة بلا اسم')}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {isEn ? `${participants.length} members · ${group.messageCount ?? groupMessages.length} messages` : `${participants.length} أعضاء · ${group.messageCount ?? groupMessages.length} رسالة`}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {isEn ? 'Last activity: ' : 'آخر نشاط: '}{new Date(group.lastActivityAt || group.createdAt).toLocaleString(dateLocale)}
                          </span>
                        </summary>
                        <div className="border-t border-slate-200/70 dark:border-slate-700/70 p-3 space-y-3">
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">{isEn ? 'Members: ' : 'الأعضاء: '}</span>
                            {participants.length
                              ? participants.map((participant: any) => `${participant.name || participant.userKey}${participant.status && participant.status !== 'active' ? ` (${participant.status})` : ''}`).join(isEn ? ', ' : '، ')
                              : (isEn ? 'No members listed.' : 'لا توجد عضويات مسجلة.')}
                          </div>
                          <div className="space-y-2">
                            {groupMessages.length ? groupMessages.map((message: any) => {
                              const personalHideCount = Array.isArray(message.hiddenForMeBy) ? message.hiddenForMeBy.length : 0;
                              const hiddenForEveryone = Boolean(message.hiddenForEveryoneAt);
                              const isArchived = hiddenForEveryone || personalHideCount > 0;
                              return (
                                <div key={message.id} data-testid={`dashboard-group-message-${message.id}`} className={`rounded-lg border p-3 space-y-1.5 ${isArchived ? 'border-amber-400/70 bg-amber-50/70 dark:bg-amber-950/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                                    <span className="font-semibold text-slate-700 dark:text-slate-200">{message.senderName || message.senderKey}</span>
                                    <span>{new Date(message.createdAt).toLocaleString(dateLocale)}</span>
                                  </div>
                                  <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap">{message.text}</p>
                                  {isArchived && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                        {hiddenForEveryone
                                          ? (isEn ? 'Hidden from everyone' : 'مخفية عن الجميع')
                                          : (isEn ? `Hidden personally for ${personalHideCount} member(s)` : `إخفاءات شخصية لدى ${personalHideCount} عضو/أعضاء`)}
                                      </span>
                                      <button type="button" data-testid={`dashboard-restore-group-chat-${message.id}`} disabled={moderationBusy} onClick={() => void restoreArchivedChatMessage(message.id)} className="px-3 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer">
                                        {isEn ? 'Restore for participants' : 'استعادة للمشاركين'}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            }) : (
                              <p className="text-xs text-slate-500">{isEn ? 'No messages in this group.' : 'لا توجد رسائل في هذه المجموعة.'}</p>
                            )}
                          </div>
                        </div>
                      </details>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="space-y-3">
              {(() => {
                const cq = chatSearchFilter.trim().toLowerCase();
                const visibleChats = chats.filter((m) => {
                  if (m.groupId) return false;
                  if (!cq) return true;
                  return (
                    (m.text || '').toLowerCase().includes(cq) ||
                    (m.senderName || m.senderKey || '').toLowerCase().includes(cq) ||
                    (m.recipientName || m.recipientKey || '').toLowerCase().includes(cq)
                  );
                });
                return visibleChats.length > 0 ? (
                  visibleChats.map((m) => (
                    <div key={m.id} className="glass-subtle rounded-xl p-4 space-y-2 border border-slate-200 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {m.senderName || m.senderKey} ➔ {m.recipientName || m.recipientKey}
                        </span>
                        <span className="font-mono">{new Date(m.createdAt).toLocaleString(dateLocale)}</span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap">{m.text}</p>
                      {(m.hiddenForEveryoneAt || (Array.isArray(m.hiddenForMeBy) && m.hiddenForMeBy.length > 0)) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/20 px-3 py-2">
                          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            {m.hiddenForEveryoneAt
                              ? (isEn ? 'Hidden from everyone' : 'مخفية عن الجميع')
                              : (isEn ? `Hidden personally for ${m.hiddenForMeBy.length} participant(s)` : `إخفاءات شخصية لدى ${m.hiddenForMeBy.length} مشارك/مشاركين`)}
                          </span>
                          <button type="button" data-testid={`dashboard-restore-chat-${m.id}`} disabled={moderationBusy} onClick={() => void restoreArchivedChatMessage(m.id)} className="px-3 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer">
                            {isEn ? 'Restore for participants' : 'استعادة للمشاركين'}
                          </button>
                        </div>
                      )}
                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                        <button
                          type="button"
                          data-testid={`dashboard-edit-chat-${m.id}`}
                          onClick={() => {
                            setEditingChatTarget({
                              id: m.id,
                              senderName: m.senderName || m.senderKey,
                              recipientKey: m.recipientName || m.recipientKey,
                              text: m.text || '',
                            });
                            setEditingChatDraft(m.text || '');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 text-xs font-semibold hover:bg-sky-500/25 cursor-pointer"
                        >
                          {isEn ? 'Edit Message' : 'تعديل الرسالة'}
                        </button>
                        <button
                          type="button"
                          data-testid={`dashboard-delete-chat-${m.id}`}
                          onClick={() => {
                            setConfirmDeleteChatTarget({
                              id: m.id,
                              senderName: m.senderName || m.senderKey,
                              preview: (m.text || '').slice(0, 120),
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/25 cursor-pointer"
                        >
                          {isEn ? 'Hide (recoverable)' : 'إخفاء مع إمكانية الاستعادة'}
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500 italic py-6 text-center">
                    {isEn ? 'No matching chat messages found.' : 'لا توجد رسائل شات مطابقة للبحث حالياً.'}
                  </p>
                );
              })()}
            </div>
          </section>
        ) : activeView === 'profanity' ? (
          <section data-testid="dashboard-profanity-section" className="rounded-2xl glass-surface p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldAlert className="w-4.5 h-4.5 text-amber-500 shrink-0" />
                  <span>
                    {isEn
                      ? 'Posts & Chat Filters (Independent, Editable & Live)'
                      : 'إدارة فلاتر البوستات والمحادثات (منفصلة، قابلة للتعديل والتعطيل)'}
                  </span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  {isEn
                    ? 'Control Posts and Chat filters independently: toggle active status, add/edit/remove blocked or allowed words, and live-test.'
                    : 'يمكنك التحكم بشكل مستقل في فلتر البوستات وفلتر المحادثات: تفعيل/إيقاف كل فلتر، إضافة كلمات محظورة أو استثناءات، تعديل أي كلمة أو حذفها، واختبارها حياً.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {(
                [
                  {
                    scope: 'posts' as ProfanityScope,
                    title: isEn ? 'Posts Filter' : 'فلتر البوستات (Posts Filter)',
                    subtitle: isEn
                      ? 'Automatically enforced when creating or editing community posts.'
                      : 'يُطبّق تلقائياً على نشر وتعديل البوستات في الخادم والبرنامج.',
                    blockedInput: postsBlockedInput,
                    setBlockedInput: setPostsBlockedInput,
                    allowedInput: postsAllowedInput,
                    setAllowedInput: setPostsAllowedInput,
                    testInput: postsTestInput,
                    setTestInput: setPostsTestInput,
                    accentBorder: 'border-sky-300/70 dark:border-sky-800/70',
                    testIdPrefix: 'posts-filter',
                  },
                  {
                    scope: 'chat' as ProfanityScope,
                    title: isEn ? 'Chat Filter' : 'فلتر المحادثات (Chat Filter)',
                    subtitle: isEn
                      ? 'Automatically enforced when sending or editing direct chat messages.'
                      : 'يُطبّق تلقائياً على إرسال وتعديل رسائل الشات بين المستخدمين.',
                    blockedInput: chatBlockedInput,
                    setBlockedInput: setChatBlockedInput,
                    allowedInput: chatAllowedInput,
                    setAllowedInput: setChatAllowedInput,
                    testInput: chatTestInput,
                    setTestInput: setChatTestInput,
                    accentBorder: 'border-indigo-300/70 dark:border-indigo-800/70',
                    testIdPrefix: 'chat-filter',
                  },
                ] as const
              ).map((panel) => {
                const ruleSet = scopedProfanity[panel.scope];

                const updateScopeList = (
                  kind: 'blockedWords' | 'allowedWords',
                  nextList: string[]
                ) => {
                  const nextRules: ScopedProfanityRulesConfig = {
                    ...scopedProfanity,
                    [panel.scope]: {
                      ...ruleSet,
                      [kind]: nextList,
                    },
                  };
                  void handleSaveScopedProfanityRules(nextRules);
                };

                const renderWordBadges = (
                  kind: 'blockedWords' | 'allowedWords',
                  items: string[],
                  emptyText: string,
                  badgeColor: string
                ) => {
                  if (items.length === 0) {
                    return <span className="text-[11px] text-slate-400">{emptyText}</span>;
                  }
                  return items.map((word) => {
                    const isEditingThis =
                      editingRuleWord?.scope === panel.scope &&
                      editingRuleWord?.kind === kind &&
                      editingRuleWord?.original === word;
                    if (isEditingThis) {
                      return (
                        <form
                          key={word}
                          onSubmit={(e) => {
                            e.preventDefault();
                            const trimmed = editingRuleValue.trim();
                            if (!trimmed) return;
                            const nextList = Array.from(
                              new Set(items.map((w) => (w === word ? trimmed : w)))
                            );
                            setEditingRuleWord(null);
                            setEditingRuleValue('');
                            updateScopeList(kind, nextList);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-950 border border-sky-500 px-1.5 py-0.5"
                        >
                          <input
                            type="text"
                            value={editingRuleValue}
                            onChange={(e) => setEditingRuleValue(e.target.value)}
                            data-testid={`${panel.testIdPrefix}-${kind}-edit-input`}
                            className="w-24 bg-transparent text-[11px] text-slate-900 dark:text-white focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="submit"
                            aria-label={isEn ? 'Save edit' : 'حفظ التعديل'}
                            data-testid={`${panel.testIdPrefix}-${kind}-edit-save`}
                            className="text-emerald-600 hover:text-emerald-500 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={isEn ? 'Cancel edit' : 'إلغاء التعديل'}
                            onClick={() => {
                              setEditingRuleWord(null);
                              setEditingRuleValue('');
                            }}
                            className="text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      );
                    }
                    return (
                      <span
                        key={word}
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badgeColor}`}
                      >
                        <span>{word}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRuleWord({ scope: panel.scope, kind, original: word });
                            setEditingRuleValue(word);
                          }}
                          aria-label={isEn ? `Edit ${word}` : `تعديل ${word}`}
                          data-testid={`${panel.testIdPrefix}-edit-${word}`}
                          className="opacity-75 hover:opacity-100 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateScopeList(
                              kind,
                              items.filter((w) => w !== word)
                            )
                          }
                          aria-label={isEn ? `Remove ${word}` : `إزالة ${word}`}
                          data-testid={`${panel.testIdPrefix}-remove-${word}`}
                          className="opacity-75 hover:opacity-100 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  });
                };

                return (
                  <div
                    key={panel.scope}
                    data-testid={`profanity-panel-${panel.scope}`}
                    className={`glass-subtle rounded-2xl p-4 space-y-4 border ${panel.accentBorder}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                          {panel.title}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {panel.subtitle}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={savingProfanityRules}
                        data-testid={`${panel.testIdPrefix}-toggle-btn`}
                        onClick={() =>
                          void handleSaveScopedProfanityRules({
                            ...scopedProfanity,
                            [panel.scope]: {
                              ...ruleSet,
                              enabled: !ruleSet.enabled,
                            },
                          })
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer ${
                          ruleSet.enabled
                            ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35'
                            : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700'
                        }`}
                      >
                        {ruleSet.enabled ? (
                          <ToggleRight className="w-4 h-4 text-emerald-500" />
                        ) : (
                          <ToggleLeft className="w-4 h-4" />
                        )}
                        <span>
                          {ruleSet.enabled ? (isEn ? 'Enabled' : 'مُفعّل') : isEn ? 'Disabled' : 'معطّل'}
                        </span>
                      </button>
                    </div>

                    {/* Blocked Words */}
                    <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/75 border border-rose-300/60 dark:border-rose-800/60 space-y-2.5">
                      <div className="font-bold text-xs text-rose-700 dark:text-rose-300">
                        {isEn ? `Blocked Words (${ruleSet.blockedWords.length})` : `الكلمات المحظورة (${ruleSet.blockedWords.length})`}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={panel.blockedInput}
                          onChange={(e) => panel.setBlockedInput(e.target.value)}
                          data-testid={`${panel.testIdPrefix}-add-blocked-input`}
                          placeholder={isEn ? 'Add word to block...' : 'أضف كلمة لحظرها...'}
                          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={savingProfanityRules || !panel.blockedInput.trim()}
                          data-testid={`${panel.testIdPrefix}-add-blocked-btn`}
                          onClick={() => {
                            const word = panel.blockedInput.trim();
                            if (!word) return;
                            const next = Array.from(new Set([...ruleSet.blockedWords, word]));
                            panel.setBlockedInput('');
                            updateScopeList('blockedWords', next);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-45 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Block' : 'حظر'}</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {renderWordBadges(
                          'blockedWords',
                          ruleSet.blockedWords,
                          isEn ? 'No custom words (base filter active)' : 'لا توجد كلمات مضافة (القائمة الأساسية مفعّلة)',
                          'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                        )}
                      </div>
                    </div>

                    {/* Allowed Exceptions */}
                    <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/75 border border-emerald-300/60 dark:border-emerald-800/60 space-y-2.5">
                      <div className="font-bold text-xs text-emerald-700 dark:text-emerald-300">
                        {isEn ? `Allowed Exceptions (${ruleSet.allowedWords.length})` : `الكلمات المستثناة المسموحة (${ruleSet.allowedWords.length})`}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={panel.allowedInput}
                          onChange={(e) => panel.setAllowedInput(e.target.value)}
                          data-testid={`${panel.testIdPrefix}-add-allowed-input`}
                          placeholder={isEn ? 'Add allowed exception...' : 'أضف استثناءً مسموحاً...'}
                          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={savingProfanityRules || !panel.allowedInput.trim()}
                          data-testid={`${panel.testIdPrefix}-add-allowed-btn`}
                          onClick={() => {
                            const word = panel.allowedInput.trim();
                            if (!word) return;
                            const next = Array.from(new Set([...ruleSet.allowedWords, word]));
                            panel.setAllowedInput('');
                            updateScopeList('allowedWords', next);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-45 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Allow' : 'سماح'}</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {renderWordBadges(
                          'allowedWords',
                          ruleSet.allowedWords,
                          isEn ? 'No custom exceptions' : 'لا توجد استثناءات مضافة',
                          'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        )}
                      </div>
                    </div>

                    {/* Scoped Live Tester */}
                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-2">
                      <label className="block font-bold text-xs text-slate-800 dark:text-slate-200">
                        {panel.scope === 'posts'
                          ? isEn
                            ? 'Live test for Posts Filter:'
                            : 'اختبار فوري لـ فلتر البوستات:'
                          : isEn
                          ? 'Live test for Chat Filter:'
                          : 'اختبار فوري لـ فلتر المحادثات:'}
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={panel.testInput}
                          onChange={(e) => panel.setTestInput(e.target.value)}
                          placeholder={isEn ? 'Type text to test live...' : 'اكتب نصاً للاختبار الفوري...'}
                          data-testid={`${panel.testIdPrefix}-test-input`}
                          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                        {panel.testInput.trim() && (
                          <div
                            data-testid={`${panel.testIdPrefix}-test-result`}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold shrink-0 ${
                              containsProfanity(panel.testInput, panel.scope)
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            }`}
                          >
                            {containsProfanity(panel.testInput, panel.scope)
                              ? isEn
                                ? `Blocked (${censorProfanity(panel.testInput, panel.scope)})`
                                : `محظور (${censorProfanity(panel.testInput, panel.scope)})`
                              : ruleSet.enabled
                              ? isEn
                                ? 'Clean & Allowed ✓'
                                : 'نص سليم ومسموح به ✓'
                              : isEn
                              ? 'Filter Disabled — Allowed'
                              : 'الفلتر معطّل — مسموح'}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : activeView === 'analytics' ? (
          <section
            data-testid="dashboard-analytics-section"
            className="rounded-2xl glass-surface p-4 sm:p-6 space-y-6"
          >
            <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{isEn ? 'Employee Performance' : 'أداء الموظفين'}</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'Choose an existing employee to see their real productivity from recorded actions.'
                    : 'اختر موظفاً موجوداً لعرض إنتاجيته الحقيقية من الحركات المسجلة، لا أرقاماً تقديرية.'}
                </p>
              </div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                {isEn ? 'Employee' : 'الموظف'}
                <select
                  data-testid="employee-performance-select"
                  value={selectedEmployee?.key || ''}
                  onChange={(e) => setSelectedEmployeeKey(e.target.value)}
                  className="mt-1 block min-w-[240px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                >
                  {employeePerformance.length === 0 && (
                    <option value="">{isEn ? 'No employees yet' : 'لا يوجد موظفون بعد'}</option>
                  )}
                  {employeePerformance.map((e) => (
                    <option key={e.key} value={e.key}>
                      {e.name}{e.phone ? ` — ${e.phone}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {!selectedEmployee ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                {isEn ? 'No employee activity has been recorded yet.' : 'لم تُسجَّل أي حركة موظف بعد.'}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="employee-performance-kpis">
                  {[
                    [isEn ? 'Reports created' : 'بلاغات أنشأها', selectedEmployee.createdReports],
                    [isEn ? 'Reports updated' : 'بلاغات عدّلها', selectedEmployee.updatedReports],
                    [isEn ? 'Total actions' : 'كل الحركات', selectedEmployee.totalActions],
                    [isEn ? 'Active days' : 'أيام نشطة', selectedEmployee.activeDays],
                    [isEn ? 'Unique reports touched' : 'بلاغات مختلفة تعامل معها', selectedEmployee.uniqueReports],
                    [isEn ? 'Reports in workspace' : 'بلاغات في مساحته', selectedEmployee.workspaceReports],
                    [isEn ? 'Exports' : 'مرات التصدير', selectedEmployee.exports],
                    [isEn ? 'Deleted reports' : 'بلاغات حذفها', selectedEmployee.deletedReports],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-2xl glass-subtle p-3.5 border border-slate-200/80 dark:border-white/10">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{label}</div>
                      <div className="mt-1 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">{value}</div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'Last activity:' : 'آخر نشاط:'}{' '}
                  {selectedEmployee.lastActivityAt
                    ? new Date(selectedEmployee.lastActivityAt).toLocaleString(dateLocale)
                    : isEn ? 'Not recorded' : 'غير مسجل'}
                </p>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="rounded-2xl glass-subtle p-4 sm:p-5 border border-slate-200/80 dark:border-white/10 space-y-4">
                    <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                      {isEn ? 'Last 14 days' : 'آخر 14 يوماً'}
                    </h3>
                    <div className="w-full h-72" dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={selectedEmployee.daily} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                          <XAxis dataKey="label" tick={{ fontSize: 11 }} angle={-25} textAnchor="end" interval={0} />
                          <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                          <Tooltip />
                          <Legend />
                          <Bar dataKey="actions" name={isEn ? 'Actions' : 'الحركات'} fill="#0F766E" radius={[6, 6, 0, 0]} />
                          <Bar dataKey="created" name={isEn ? 'Created' : 'أُنشئ'} fill="#38BDF8" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div className="rounded-2xl glass-subtle p-4 sm:p-5 border border-slate-200/80 dark:border-white/10 space-y-4">
                    <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                      {isEn ? 'What they did' : 'ماذا فعل'}
                    </h3>
                    <div className="w-full h-72" dir="ltr">
                      {selectedEmployee.actionBreakdown.length === 0 ? (
                        <div className="h-full flex items-center justify-center text-xs text-slate-400">
                          {isEn ? 'No recorded actions yet' : 'لا توجد حركات مسجلة بعد'}
                        </div>
                      ) : (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={selectedEmployee.actionBreakdown} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                            <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-25} textAnchor="end" interval={0} />
                            <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                            <Tooltip />
                            <Bar dataKey="value" fill="#7C3AED" radius={[6, 6, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      )}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-white/10">
                  <table className="w-full text-xs" data-testid="employee-performance-table">
                    <thead className="bg-slate-500/10 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="p-2.5 text-start">{isEn ? 'Employee' : 'الموظف'}</th>
                        <th className="p-2.5">{isEn ? 'Created' : 'أنشأ'}</th>
                        <th className="p-2.5">{isEn ? 'Updated' : 'عدّل'}</th>
                        <th className="p-2.5">{isEn ? 'Actions' : 'الحركات'}</th>
                        <th className="p-2.5">{isEn ? 'Active days' : 'أيام نشطة'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {employeePerformance.map((e) => (
                        <tr
                          key={e.key}
                          onClick={() => setSelectedEmployeeKey(e.key)}
                          className={`cursor-pointer border-t border-slate-200/60 dark:border-white/5 ${e.key === selectedEmployee.key ? 'bg-emerald-500/10 font-bold' : ''}`}
                        >
                          <td className="p-2.5">{e.name}{e.phone ? ` — ${e.phone}` : ''}</td>
                          <td className="p-2.5 text-center tabular-nums">{e.createdReports}</td>
                          <td className="p-2.5 text-center tabular-nums">{e.updatedReports}</td>
                          <td className="p-2.5 text-center tabular-nums">{e.totalActions}</td>
                          <td className="p-2.5 text-center tabular-nums">{e.activeDays}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        ) : activeView === 'templates' ? (
          <section
            data-testid="dashboard-templates-section"
            className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4"
          >
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <LayoutTemplate className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>{isEn ? 'Shared System Templates Management' : 'إدارة القوالب المشتركة للنظام'}</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'Review, edit, enable/disable shared templates and inspect trial counts. Permanent deletion removes a template from the dashboard and gallery for good; users who already applied it keep their copy and data.'
                    : 'استعراض وتعديل وتفعيل/تعطيل القوالب ومتابعة من جرّبها. الحذف النهائي يشيل القالب من الداشبورد والمعرض ولا يرجع تلقائياً، ومن طبّقه بالفعل يبقى عنده ببياناته دون حذف.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="dashboard-add-template-button"
                  onClick={() => setShowAddTemplate((v) => !v)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white px-3.5 py-2 text-xs font-bold"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isEn ? 'Add template' : 'إضافة قالب'}</span>
                </button>
                <div className="relative sm:min-w-[260px] flex-1">
                <Search
                  className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 pointer-events-none ${
                    isRtl ? 'right-3' : 'left-3'
                  }`}
                />
                <input
                  type="text"
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder={isEn ? 'Search template, author, or program...' : 'بحث باسم القالب، المنشئ، أو نوع البرنامج...'}
                  className={`w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 text-xs text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none ${
                    isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                  }`}
                />
                </div>
              </div>
            </div>

            {showAddTemplate && (
              <form
                onSubmit={handleSaveNewTemplate}
                className="rounded-2xl glass-subtle p-4 space-y-3 border border-sky-300/50 dark:border-sky-700/40"
              >
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <LayoutTemplate className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>{isEn ? 'New shared template' : 'قالب مشاركة جديد'}</span>
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {isEn
                    ? 'Added inactive: nobody\'s app changes. Enable it explicitly when ready, and each user still applies it themselves.'
                    : 'يُضاف غير مفعّل: لا تتغير شاشة أي مستخدم. فعّله أنت صراحةً عندما تريد، وكل مستخدم يطبّقه بنفسه («كل قالب على روحه»).'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">{isEn ? 'Template name *' : 'اسم القالب *'}</label>
                    <input
                      type="text"
                      required
                      maxLength={90}
                      value={newTemplateDraft.name}
                      onChange={(e) => setNewTemplateDraft({ ...newTemplateDraft, name: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                      placeholder={isEn ? 'e.g. Pump quantities template' : 'مثال: قالب كميات الضخ'}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">{isEn ? 'Category' : 'التصنيف'}</label>
                    <select
                      value={newTemplateDraft.category}
                      onChange={(e) =>
                        setNewTemplateDraft({
                          ...newTemplateDraft,
                          category: e.target.value as SharedTemplateCategory,
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    >
                      <option value="custom">{isEn ? 'Custom' : 'مخصص'}</option>
                      <option value="complaints">{isEn ? 'Complaints' : 'بلاغات'}</option>
                      <option value="pumping">{isEn ? 'Pumping' : 'ضخ'}</option>
                      <option value="levels">{isEn ? 'Levels' : 'مناسيب'}</option>
                      <option value="excel_style">{isEn ? 'Excel style' : 'تنسيق إكسيل'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">{isEn ? 'Program name' : 'اسم البرنامج'}</label>
                    <input
                      type="text"
                      maxLength={90}
                      value={newTemplateDraft.programName}
                      onChange={(e) =>
                        setNewTemplateDraft({ ...newTemplateDraft, programName: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                      placeholder={isEn ? 'Default: Tracking System' : 'الافتراضي: نظام المتابعة'}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">{isEn ? 'Description' : 'الوصف'}</label>
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={newTemplateDraft.description}
                      onChange={(e) =>
                        setNewTemplateDraft({ ...newTemplateDraft, description: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs resize-none"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowAddTemplate(false)}
                    className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold"
                  >
                    {isEn ? 'Cancel' : 'إلغاء'}
                  </button>
                  <button
                    type="submit"
                    disabled={savingNewTemplate || !newTemplateDraft.name.trim()}
                    className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {savingNewTemplate
                      ? isEn
                        ? 'Adding...'
                        : 'جاري الإضافة...'
                      : isEn
                      ? 'Add (inactive)'
                      : 'إضافة (غير مفعّل)'}
                  </button>
                </div>
              </form>
            )}

            <Suspense fallback={<div className="text-xs">…</div>}>
              <CodeTemplateDesigner isEn={isEn} onApplyTemplate={handleAddCodeTemplateFromDashboard} />
            </Suspense>

            {/* اللوحة الأساسية للبرنامج: ليست قالبًا مشتركًا مخزنًا، لكنها
                تظهر هنا حتى لا تبدو القائمة ناقصة (طلب يوسف 2026-12-18).
                عرض فقط: لا حذف ولا تعطيل من الداشبورد، وحماية عدم حذف
                آخر لوحة في التطبيق كما هي. */}
            <article
              data-testid="dashboard-template-card-main-workspace"
              className="rounded-2xl glass-subtle p-4 space-y-2 border border-sky-500/40 dark:border-sky-700/50"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                    {isEn ? 'Reports board — Tracking System' : 'لوحة البلاغات — نظام المتابعة'}
                  </h3>
                  <p className="text-[11px] text-sky-700 dark:text-sky-300 font-semibold mt-0.5">
                    {isEn ? 'The program\'s main board, always present in the app' : 'اللوحة الأساسية للبرنامج، موجودة دائمًا في التطبيق'}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">
                  {isEn ? 'Main board' : 'اللوحة الأساسية'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {isEn
                  ? 'This is not a shared template, so it cannot be disabled or deleted here. It can only be hidden inside the app after another board exists, and the last board can never be deleted.'
                  : 'دي مش قالب مشترك، فلا تُعطَّل ولا تُحذف من هنا. إخفاؤها ممكن داخل التطبيق فقط بعد وجود لوحة أخرى، وآخر لوحة لا تُحذف أبدًا.'}
              </p>
            </article>

            {filteredTemplates.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-slate-500 dark:text-slate-400 space-y-1.5">
                <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">
                  {isEn ? 'No shared templates registered yet' : 'لا توجد قوالب مشتركة مسجلة بعد'}
                </p>
                <p className="text-xs">
                  {isEn
                    ? 'When users share a theme, Excel format, or program template, it will appear here immediately.'
                    : 'عند قيام المستخدمين بمشاركة قالب شكل أو تنسيق جدول إكسيل أو مسميات برنامج، سيظهر هنا فوراً للمتابعة والتحكم.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredTemplates.map((tpl) => (
                  <article
                    key={tpl.id}
                    data-testid={`dashboard-template-card-${tpl.id}`}
                    className={`rounded-2xl glass-subtle p-4 space-y-3 flex flex-col justify-between border ${
                      tpl.isActive
                        ? 'border-emerald-500/30 dark:border-emerald-700/40'
                        : 'border-slate-300/60 dark:border-slate-700/60 opacity-80'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                            {tpl.name}
                          </h3>
                          <p className="text-[11px] text-sky-700 dark:text-sky-300 font-semibold truncate mt-0.5">
                            {tpl.programName || (isEn ? 'Tracking System' : 'نظام المتابعة')}
                          </p>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            tpl.isActive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                              : 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-400/30'
                          }`}
                        >
                          {tpl.isActive ? (isEn ? 'Active' : 'مفعل') : isEn ? 'Disabled' : 'معطل'}
                        </span>
                      </div>

                      {tpl.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                          {tpl.description}
                        </p>
                      )}

                      <div className="flex flex-wrap gap-1.5 text-[10px]">
                        <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                          {isEn ? 'Author:' : 'المنشئ:'} <strong>{tpl.createdByName}</strong>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/25 font-mono-num">
                          {isEn ? 'Trials:' : 'التجارب:'} <strong>{tpl.trialsCount || 0}</strong>
                        </span>
                        {tpl.excelStyle?.headerColor && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block"
                              style={{ backgroundColor: tpl.excelStyle.headerColor }}
                            />
                            <span>
                              {(
                                {
                                  formal: isEn ? 'Formal' : 'رسمي',
                                  zebra: isEn ? 'Zebra stripes' : 'تظليل متناوب',
                                  summary_totals: isEn
                                    ? 'Summary + totals'
                                    : 'جدول ملخص مع الإجمالي',
                                  clean_minimal: isEn ? 'Clean minimal' : 'هادئ ومبسّط',
                                } as Record<string, string>
                              )[tpl.excelStyle.presetId || ''] ||
                                (isEn ? 'Custom style' : 'تنسيق مخصص')}
                            </span>
                          </span>
                        )}
                      </div>

                      {tpl.triedBy && tpl.triedBy.length > 0 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTriedById((cur) => (cur === tpl.id ? null : tpl.id))
                            }
                            className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline"
                          >
                            {expandedTriedById === tpl.id
                              ? isEn
                                ? 'Hide trial users'
                                : 'إخفاء من جربوا القالب'
                              : isEn
                              ? `Show trial users (${tpl.triedBy.length})`
                              : `عرض من جربوا القالب (${tpl.triedBy.length})`}
                          </button>
                          {expandedTriedById === tpl.id && (
                            <div className="mt-1.5 max-h-28 overflow-y-auto space-y-1 text-[10px] rounded-lg bg-white/75 dark:bg-slate-900/75 p-2 border border-slate-200 dark:border-slate-800">
                              {tpl.triedBy.map((tb, i) => (
                                <div key={`${tb.deviceId}-${i}`} className="flex justify-between gap-2">
                                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                    {tb.operatorName}
                                  </span>
                                  <span className="text-slate-400 font-mono shrink-0">
                                    {new Date(tb.triedAt).toLocaleDateString(dateLocale)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTemplate(tpl);
                            setEditTemplateDraft({
                              name: tpl.name,
                              description: tpl.description || '',
                              programName: tpl.programName || '',
                              category: tpl.category,
                              isActive: tpl.isActive,
                            });
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Edit' : 'تعديل'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleTemplateActive(tpl)}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/90 dark:bg-slate-900/80 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                        >
                          {tpl.isActive ? (
                            <ToggleRight className="w-4 h-4 text-emerald-500" />
                          ) : (
                            <ToggleLeft className="w-4 h-4 text-slate-400" />
                          )}
                          <span>{tpl.isActive ? (isEn ? 'Disable' : 'تعطيل') : isEn ? 'Enable' : 'تفعيل'}</span>
                        </button>
                      </div>

                      {confirmDeleteTplId === tpl.id ? (
                        <div className="inline-flex flex-wrap items-center gap-1 text-[11px] bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 px-2 py-1 rounded-lg">
                          <span className="font-semibold text-rose-700 dark:text-rose-300">
                            {isEn
                              ? 'Delete permanently? It will not return; users who applied it keep their data.'
                              : 'حذف نهائي؟ لن يرجع تلقائياً، ومن طبّقه يبقى عنده ببياناته.'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleConfirmDeleteTemplate(tpl.id)}
                            className="font-bold text-rose-700 dark:text-rose-300"
                          >
                            {isEn ? 'Delete' : 'حذف نهائي'}
                          </button>
                          <span>|</span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTplId(null)}
                            className="text-slate-500"
                          >
                            {isEn ? 'Cancel' : 'إلغاء'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTplId(tpl.id)}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-700/60 px-2 py-1 text-[11px] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title={isEn ? 'Delete Template' : 'حذف القالب'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : activeView === 'users' ? (
          <section
            data-testid="dashboard-users-section"
            className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4"
          >
            {/* User Management Section */}
            <div data-testid="user-management-section" className="rounded-xl glass-subtle p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>{isEn ? 'User Access Management' : 'إدارة صلاحيات المستخدمين'}</span>
                </h3>
                <span className="text-xs text-slate-600 dark:text-slate-400">
                  {isEn ? 'Add users who can log in to the dashboard' : 'أضف مستخدمين يمكنهم تسجيل الدخول للوحة التحكم'}
                </span>
              </div>
              
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder={isEn ? 'user@example.com' : 'user@example.com'}
                  className="flex-1 min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400"
                />
                <input
                  type="text"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder={isEn ? 'Name (optional)' : 'الاسم (اختياري)'}
                  className="sm:w-48 min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400"
                />
                <button
                  type="button"
                  onClick={() => void handleAddUser()}
                  disabled={isAddingUser || !newUserEmail.trim()}
                  data-testid="add-registered-user"
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white px-4 py-2 text-xs font-bold shadow-sm transition-colors disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isAddingUser ? (isEn ? 'Adding...' : 'جارِ الإضافة...') : (isEn ? 'Add User' : 'إضافة مستخدم')}</span>
                </button>
              </div>
              
              {registeredUsersError && (
                <div role="alert" data-testid="registered-users-error" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-800 dark:text-red-200">
                  <span>{registeredUsersError}</span>
                  <button type="button" onClick={() => void fetchRegisteredUsers()} className="rounded-lg bg-red-600 px-3 py-1.5 font-bold text-white hover:bg-red-500 cursor-pointer">
                    {isEn ? 'Retry' : 'إعادة المحاولة'}
                  </button>
                </div>
              )}
              {registeredUsers.length > 0 ? (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {registeredUsers.map((user) => (
                    <div key={user.email} className="flex items-center justify-between rounded-lg glass-subtle px-3 py-2">
                      <div className="flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">{user.email}</p>
                        {user.name && <p className="text-[10px] text-slate-600 dark:text-slate-400">{user.name}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                          user.status === 'active' 
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-400' 
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400'
                        }`}>
                          {user.status === 'active' ? (isEn ? 'Active' : 'نشط') : (isEn ? 'Suspended' : 'موقوف')}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleToggleUserStatus(user.email)}
                          className="min-h-[28px] px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600"
                        >
                          {user.status === 'active' ? (isEn ? 'Suspend' : 'إيقاف') : (isEn ? 'Activate' : 'تفعيل')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveUser(user.email)}
                          className="min-h-[28px] px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-400 hover:bg-rose-200 dark:hover:bg-rose-900"
                        >
                          {isEn ? 'Remove' : 'حذف'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {isEn ? 'No registered users yet. Add users above to grant them dashboard access.' : 'لا يوجد مستخدمين مسجلين بعد. أضف مستخدمين بالأعلى لمنحهم صلاحية الوصول للوحة التحكم.'}
                </p>
              )}
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{isEn ? 'Users — sync, permissions & data pull (one list)' : 'المستخدمون: المزامنة والصلاحيات وسحب البيانات (قائمة واحدة)'}</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'One card per user: name, phone, password state, sync approval/block, and pulling their data — no duplicate lists.'
                    : 'بطاقة واحدة لكل مستخدم: الاسم والجوال وحالة كلمة السر وموافقة/حظر المزامنة وسحب بياناته — بدون قائمتين متعارضتين.'}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1 sm:min-w-[220px]">
                  <Search
                    className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 pointer-events-none ${
                      isRtl ? 'right-3' : 'left-3'
                    }`}
                  />
                  <input
                    type="text"
                    value={userSearchFilter}
                    onChange={(e) => setUserSearchFilter(e.target.value)}
                    placeholder={isEn ? 'Search user, phone, or program...' : 'بحث باسم اليوزر، الجوال، أو البرنامج...'}
                    aria-label={isEn ? 'Search user, phone, or program' : 'البحث باسم المستخدم أو الجوال أو البرنامج'}
                    className={`w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none ${
                      isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                    }`}
                  />
                </div>

                {availablePrograms.length > 0 && (
                  <select
                    value={userProgramFilter}
                    onChange={(e) => setUserProgramFilter(e.target.value)}
                    aria-label={isEn ? 'Filter by program name' : 'تصفية حسب اسم البرنامج'}
                    className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    <option value="ALL">
                      {isEn ? `All Programs (${userWorkspaces.length})` : `جميع البرامج (${userWorkspaces.length})`}
                    </option>
                    {availablePrograms.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                )}

                {onPushCurrentDeviceSnapshot && (
                  <button
                    type="button"
                    onClick={() => void handlePushOwnSnapshot()}
                    disabled={isPushingSnapshot}
                    data-testid="dashboard-push-own-snapshot"
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 text-xs font-bold shadow-sm transition-colors disabled:opacity-50"
                  >
                    <UploadCloud
                      className={`w-4 h-4 shrink-0 ${isPushingSnapshot ? 'animate-pulse' : ''}`}
                    />
                    <span>
                      {isPushingSnapshot
                        ? isEn
                          ? 'Uploading...'
                          : 'جارِ الرفع...'
                        : isEn
                        ? 'Upload This Device Data'
                        : 'رفع بيانات جهازي الحالي'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleExportAllUsersExcel()}
                  disabled={isExportingAllUsers || userWorkspaces.length === 0}
                  data-testid="dashboard-export-all-users"
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-bold shadow-sm transition-colors disabled:opacity-50"
                >
                  <Download className={`w-4 h-4 shrink-0 ${isExportingAllUsers ? 'animate-spin' : ''}`} />
                  <span>
                    {isExportingAllUsers
                      ? isEn
                        ? 'Exporting...'
                        : 'جارِ التصدير...'
                      : isEn
                      ? 'Export All Users Excel'
                      : 'تصدير كافة بيانات جميع اليوزرات دفعة واحدة'}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: isEn ? 'All' : 'الكل', count: userCounts.all },
                  { id: 'active', label: isEn ? 'Active' : 'النشطون', count: userCounts.active },
                  { id: 'banned', label: isEn ? 'Banned' : 'المحظورون', count: userCounts.banned },
                ] as const
              ).map((tab) => {
                const isActive = userStatusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`users-status-filter-${tab.id}`}
                    onClick={() => setUserStatusFilter(tab.id)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors border ${
                      isActive
                        ? tab.id === 'banned'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-[#1E3A5F] text-white border-[#1E3A5F] dark:bg-emerald-600 dark:border-emerald-600'
                        : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {filteredUsers.length === 0 && filteredSyncOnlyUsers.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-slate-500 dark:text-slate-400 space-y-2">
                <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">
                  {userStatusFilter === 'banned'
                    ? isEn
                      ? 'No banned users currently'
                      : 'لا يوجد مستخدمون محظورون حالياً'
                    : userSearchFilter.trim() || userProgramFilter !== 'ALL' || userStatusFilter !== 'all'
                    ? isEn
                      ? 'No users match the selected filters'
                      : 'لا يوجد مستخدمون يطابقون عوامل التصفية المحددة'
                    : isEn
                    ? 'No users or synced workspaces yet'
                    : 'لا يوجد مستخدمون أو مساحات عمل متزامنة بعد'}
                </p>
                <p className="text-xs">
                  {isEn
                    ? 'As soon as a report is added or updated on any device, its workspace snapshot appears here.'
                    : 'بمجرد إضافة أو تعديل بلاغ على أي جهاز، يتم حفظ لقطة بيانات المستخدم تلقائياً هنا لسحبها عند الحاجة.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredSyncOnlyUsers.map((reqItem) => (
                  <article key={`sync-${reqItem.userKey}`} data-testid={`dashboard-user-card-${reqItem.userKey}`} className={`rounded-2xl glass-subtle p-4 space-y-3 min-w-0 ${reqItem.isBanned ? 'border-rose-400/60 dark:border-rose-700/60' : ''}`}>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white">{reqItem.operatorName || (isEn ? 'Unnamed user' : 'مستخدم بدون اسم')}</h3>
                        {reqItem.isBanned && <span data-testid={`user-banned-badge-${reqItem.userKey}`} className="rounded-md border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">{isEn ? 'Banned' : 'محظور'}</span>}
                      </div>
                      {reqItem.operatorPhone && <span className="font-mono text-xs text-sky-700 dark:text-sky-300" dir="ltr">{reqItem.operatorPhone}</span>}
                      <p className="text-[11px] text-slate-500 mt-1">{isEn ? 'No synced data yet — approval controls below.' : 'لا بيانات متزامنة بعد — أزرار الموافقة بالأسفل.'}</p>
                    </div>
                    {renderSyncControls(reqItem)}
                  </article>
                ))}
                {filteredUsers.map((user) => {
                  const isOwnDevice = user.deviceId === localDeviceId;
                  const isBusyUser = loadingUserKey === user.userKey || banBusy;
                  const safeTel = user.operatorPhone ? sanitizeTelHref(user.operatorPhone) : '';
                  const isBanned = Boolean(user.isBanned);
                  return (
                    <article
                      key={user.userKey}
                      data-testid={`dashboard-user-card-${user.userKey}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => void handleInspectUser(user.userKey)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleInspectUser(user.userKey);
                        }
                      }}
                      title={isEn ? 'Click to open user Excel sheet workspace' : 'اضغط لفتح لوحة الإكسيل الكاملة لبيانات هذا المستخدم'}
                      className={`rounded-2xl glass-subtle p-4 space-y-3 flex flex-col justify-between min-w-0 transition-colors cursor-pointer hover:border-emerald-400/70 focus:outline-none focus:ring-2 focus:ring-emerald-500/60 ${
                        isBanned ? 'border-rose-400/60 dark:border-rose-700/60' : ''
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 max-w-[calc(100%-80px)]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                {user.operatorName || (isEn ? 'Operator' : 'مستخدم_عام')}
                              </h3>
                              {isOwnDevice && (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                                  {isEn ? 'This Device' : 'هذا الجهاز'}
                                </span>
                              )}
                              {isBanned && (
                                <span
                                  data-testid={`user-banned-badge-${user.userKey}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30"
                                >
                                  <Ban className="w-3 h-3 shrink-0" />
                                  {isEn ? 'Banned' : 'محظور'}
                                </span>
                              )}
                            </div>
                            <div className="mt-1">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20 max-w-full truncate">
                                <SlidersHorizontal className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">
                                  {user.programName || (isEn ? 'Tracking System' : 'نظام المتابعة')}
                                </span>
                              </span>
                            </div>
                            {safeTel ? (
                              <a
                                href={`tel:${safeTel}`}
                                dir="ltr"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400 hover:underline mt-0.5"
                              >
                                <Phone className="w-3 h-3 shrink-0" />
                                <span>{user.operatorPhone}</span>
                              </a>
                            ) : (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                                {isEn ? 'No phone registered' : 'بدون رقم جوال مسجل'}
                              </span>
                            )}
                          </div>
                          <span className="px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px] font-mono text-slate-700 dark:text-slate-300 shrink-0">
                            v{user.version || CURRENT_APP_VERSION}
                          </span>
                        </div>

                        {isBanned && user.bannedReason && (
                          <div className="rounded-lg border border-rose-300/60 dark:border-rose-800/60 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-800 dark:text-rose-200">
                            {isEn ? 'Reason:' : 'السبب:'} {user.bannedReason}
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-2 text-center pt-1">
                          <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-white/10 py-2 px-1">
                            <div className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                              {isOwnDevice
                                ? Math.max(user.reportsCount || 0, localDeviceReportsCount || 0)
                                : user.reportsCount}
                            </div>
                            <div className="text-[10px] text-slate-600 dark:text-slate-400">{isEn ? 'Reports' : 'بلاغ'}</div>
                          </div>
                          <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-white/10 py-2 px-1">
                            <div className="text-base font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400">
                              {isOwnDevice
                                ? Math.max(
                                    user.activityLogsCount || 0,
                                    localDeviceActivityLogsCount || 0
                                  )
                                : user.activityLogsCount}
                            </div>
                            <div className="text-[10px] text-slate-600 dark:text-slate-400">{isEn ? 'Actions' : 'سجل حركة'}</div>
                          </div>
                          <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-white/10 py-2 px-1">
                            <div className="text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                              {isOwnDevice
                                ? Math.max(
                                    user.customColumnsCount || 0,
                                    localDeviceCustomColumnsCount || 0
                                  )
                                : user.customColumnsCount}
                            </div>
                            <div className="text-[10px] text-slate-600 dark:text-slate-400">{isEn ? 'Custom Cols' : 'أعمدة مخصصة'}</div>
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2 font-mono">
                          <span className="truncate" title={user.deviceId}>
                            {user.deviceId.slice(0, 18)}
                          </span>
                          <span className="shrink-0">
                            {new Date(user.lastSyncedAt).toLocaleString(dateLocale, {
                              month: 'numeric',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-2" onClick={(e) => e.stopPropagation()}>
                        {(() => { const reqItem = matchSyncRequest(user); return reqItem ? renderSyncControls(reqItem) : null; })()}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            disabled={isBusyUser}
                            onClick={() => void handleInspectUser(user.userKey)}
                            data-testid={`inspect-user-btn-${user.userKey}`}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-300/80 dark:border-white/10 px-2.5 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>{isEn ? 'View Reports' : 'عرض البلاغات'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusyUser || directPullingKey === user.userKey}
                            onClick={() => void handleDirectPullUser(user.userKey, true)}
                            data-testid={`direct-pull-user-btn-${user.userKey}`}
                            title={
                              isEn
                                ? 'Direct pull full latest workspace snapshot from server (supports up to 10,000 reports)'
                                : 'سحب مباشر لأحدث لقطة بيانات كاملة من الخادم (يدعم الأعداد الكبيرة حتى 10,000 بلاغ)'
                            }
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-2 text-xs font-bold transition-colors disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${directPullingKey === user.userKey ? 'animate-spin' : ''}`} />
                            <span>{isEn ? 'Direct Pull' : 'سحب مباشر'}</span>
                          </button>

                          {onPullUserWorkspace && (
                            <button
                              type="button"
                              disabled={isBusyUser}
                              onClick={() => void handlePreparePullUser(user.userKey)}
                              data-testid={`pull-user-btn-${user.userKey}`}
                              className="col-span-2 sm:col-span-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1E3A5F] hover:bg-[#162d4b] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white px-2.5 py-2 text-xs font-bold transition-colors disabled:opacity-50"
                            >
                              <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                              <span>{isEn ? 'Pull to Device' : 'سحب لجهازي'}</span>
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusyUser || user.reportsCount === 0}
                              onClick={() => void handleExportUserExcel(user.userKey)}
                              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 text-[11px] font-bold disabled:opacity-45"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              <span>Excel</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusyUser}
                              onClick={() => void handleExportUserJson(user.userKey)}
                              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>JSON</span>
                            </button>
                            {isBanned ? (
                              <button
                                type="button"
                                disabled={isBusyUser}
                                data-testid={`unban-user-btn-${user.userKey}`}
                                onClick={() => void handleUnbanUser(user)}
                                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-45"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>{isEn ? 'Unban' : 'فك الحظر'}</span>
                              </button>
                            ) : (
                              !isOwnDevice && (
                                <button
                                  type="button"
                                  disabled={isBusyUser}
                                  data-testid={`ban-user-btn-${user.userKey}`}
                                  onClick={() => openBanModal(user)}
                                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-700/70 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-2.5 py-1 text-[11px] font-bold hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-45"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>{isEn ? 'Ban' : 'حظر'}</span>
                                </button>
                              )
                            )}
                          </div>

                          {confirmDeleteUserKey === user.userKey ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 rounded-lg px-2 py-1 text-[11px]">
                              <button
                                type="button"
                                disabled={isBusyUser}
                                onClick={() => void handleDeleteUserWorkspace(user.userKey)}
                                className="font-bold text-rose-700 dark:text-rose-300"
                              >
                                {isEn ? 'Confirm Delete' : 'تأكيد الحذف'}
                              </button>
                              <span className="text-slate-400">|</span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserKey(null)}
                                className="text-slate-600 dark:text-slate-300"
                              >
                                {isEn ? 'Cancel' : 'إلغاء'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUserKey(user.userKey)}
                              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-700/60 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              title={isEn ? 'Delete and block this user (cannot return by re-syncing)' : 'حذف وحظر هذا المستخدم نهائياً (لا يرجع بالمزامنة)'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          /* Live Operations Feed Section */
          <section className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{isEn ? 'Detailed Operator Actions & Activity Log' : 'سجل الإجراءات وحركات المشغلين التفصيلي'}</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'Click any action to open its full details and changes, or use the report actions table to export a specific report as an Excel file.'
                    : 'اضغط على أي حركة لفتح كامل التفاصيل والتغييرات، أو استخدم جدول إجراءات البلاغات لتصدير بيانات أي بلاغ تحديداً كملف Excel.'}
                </p>
              </div>

              {/* Sub-View Switcher: General Events vs Report Actions Table */}
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                <button
                  type="button"
                  data-testid="sub-tab-general-events"
                  onClick={() => setActiveEventSubView('all_events')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    activeEventSubView === 'all_events'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isEn ? 'All Actions' : 'جميع الحركات'}
                </button>
                <button
                  type="button"
                  data-testid="sub-tab-report-actions-table"
                  onClick={() => setActiveEventSubView('report_actions_table')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    activeEventSubView === 'report_actions_table'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isEn ? 'Report Actions Table (Edit/Delete/Add)' : 'جدول إجراءات البلاغات (تعديل/حذف/إضافة)'}
                </button>
                <button
                  type="button"
                  data-testid="sub-tab-event-archive"
                  onClick={() => {
                    setActiveEventSubView('archive');
                    if (!archiveData) void loadArchivePage(1);
                  }}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    activeEventSubView === 'archive'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isEn ? 'Event archive' : 'أرشيف الأحداث'}
                </button>
              </div>
            </div>

            {activeEventSubView === 'archive' ? (
              <section data-testid="dashboard-event-archive" className="space-y-3">
                <div className="flex flex-col lg:flex-row gap-2.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={archiveSearch}
                      onChange={(e) => setArchiveSearch(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') void loadArchivePage(1); }}
                      placeholder={isEn ? 'Search operator, phone, device, action, or IP...' : 'ابحث باسم المشغل أو الهاتف أو الجهاز أو الإجراء أو عنوان IP...'}
                      aria-label={isEn ? 'Search event archive' : 'البحث في أرشيف الأحداث'}
                      className="w-full min-h-[42px] rounded-xl glass-subtle ps-9 pe-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={archiveCategory}
                      onChange={(e) => setArchiveCategory(e.target.value as ActionCategory)}
                      aria-label={isEn ? 'Filter archive by category' : 'تصفية الأرشيف حسب الفئة'}
                      className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                    >
                      {(['ALL', 'CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'EXPORT', 'SETTINGS', 'SECURITY'] as ActionCategory[]).map((category) => (
                        <option key={category} value={category}>{category === 'ALL' ? (isEn ? 'All categories' : 'كل الفئات') : getActionCategoryMeta(category, isEn).label}</option>
                      ))}
                    </select>
                    <select
                      value={archiveSort}
                      onChange={(e) => setArchiveSort(e.target.value as DashboardSortOption)}
                      aria-label={isEn ? 'Sort event archive' : 'ترتيب أرشيف الأحداث'}
                      className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                    >
                      <option value="newest">{isEn ? 'Newest first' : 'الأحدث أولاً'}</option>
                      <option value="oldest">{isEn ? 'Oldest first' : 'الأقدم أولاً'}</option>
                      <option value="action">{isEn ? 'By action type' : 'حسب نوع الإجراء'}</option>
                      <option value="operator">{isEn ? 'By operator' : 'حسب المشغل'}</option>
                    </select>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                      <span>{isEn ? 'From' : 'من'}</span>
                      <input type="datetime-local" value={archiveFrom} onChange={(e) => setArchiveFrom(e.target.value)} className="min-h-[40px] max-w-[190px] rounded-xl glass-subtle px-2 py-1.5 font-mono text-[11px]" />
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                      <span>{isEn ? 'To' : 'إلى'}</span>
                      <input type="datetime-local" value={archiveTo} onChange={(e) => setArchiveTo(e.target.value)} className="min-h-[40px] max-w-[190px] rounded-xl glass-subtle px-2 py-1.5 font-mono text-[11px]" />
                    </label>
                    <button
                      type="button"
                      data-testid="archive-search-submit"
                      disabled={archiveBusy !== null}
                      onClick={() => void loadArchivePage(1)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                    >
                      <Search className="w-3.5 h-3.5" />
                      {isEn ? 'Search' : 'بحث'}
                    </button>
                    <button
                      type="button"
                      data-testid="archive-export"
                      disabled={archiveBusy !== null}
                      onClick={() => void exportArchive()}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl glass-subtle px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {archiveBusy === 'export' ? (isEn ? 'Exporting…' : 'جارٍ التصدير…') : (isEn ? 'Export all results' : 'تصدير كل النتائج')}
                    </button>
                  </div>
                </div>

                {archiveError && (
                  <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">{archiveError}</div>
                )}
                {archiveData && (
                  <div className={`rounded-xl border px-3 py-2 text-xs ${archiveData.historyComplete ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200' : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {archiveData.historyComplete
                          ? (isEn ? `SQL archive · ${archiveData.total} matching events · snapshot ≤ ${archiveData.snapshotMaxId ?? '—'}` : `أرشيف SQL · ${archiveData.total} حدث مطابق · لقطة حتى ${archiveData.snapshotMaxId ?? '—'}`)
                          : (isEn ? `Local history · only the latest 300 events are retained; ${archiveData.total} match the filters.` : `سجل محلي · المحفوظ هو أحدث 300 حدث فقط؛ يطابق الفلاتر ${archiveData.total} حدثًا.`)}
                      </span>
                      <span>{isEn ? `Page ${archiveData.page} of ${archiveData.totalPages || 1}` : `الصفحة ${archiveData.page} من ${archiveData.totalPages || 1}`}</span>
                    </div>
                    {archiveData.notice && <div className="mt-1">{archiveData.notice}</div>}
                  </div>
                )}

                {archiveBusy === 'load' && <div className="py-4 text-center text-xs text-slate-500">{isEn ? 'Loading archive page…' : 'جارٍ تحميل صفحة الأرشيف…'}</div>}
                {archiveData && archiveData.events.length > 0 ? (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                    <table className="w-full min-w-[760px] text-start text-xs">
                      <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-semibold">{isEn ? 'Time' : 'الوقت'}</th>
                          <th className="px-3 py-2 font-semibold">{isEn ? 'Action' : 'الإجراء'}</th>
                          <th className="px-3 py-2 font-semibold">{isEn ? 'Operator' : 'المشغل'}</th>
                          <th className="px-3 py-2 font-semibold">{isEn ? 'Summary / work order' : 'التفاصيل / أمر العمل'}</th>
                          <th className="px-3 py-2 font-semibold">{isEn ? 'Device' : 'الجهاز'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                        {archiveData.events.map((ev, index) => (
                          <tr
                            key={resolveEventKeyId(ev) || `${ev.timestamp}-${index}`}
                            onClick={() => openEventDetailsModal(ev)}
                            className="cursor-pointer hover:bg-emerald-50/70 dark:hover:bg-emerald-950/20"
                          >
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-600 dark:text-slate-300" dir="ltr">{new Date(ev.timestamp).toLocaleString(isEn ? 'en-GB' : 'ar')}</td>
                            <td className="px-3 py-2"><span className={`rounded border px-1.5 py-0.5 ${getActionCategoryMeta(ev.actionType, isEn).badgeClass}`}>{getActionCategoryMeta(ev.actionType, isEn).label}</span></td>
                            <td className="px-3 py-2"><div className="font-semibold text-slate-900 dark:text-white">{ev.operatorName || '—'}</div><div className="text-[10px] text-slate-500" dir="ltr">{ev.operatorPhone || ''}</div></td>
                            <td className="px-3 py-2"><div className="max-w-[420px] truncate text-slate-800 dark:text-slate-200">{ev.actionSummary || '—'}</div><div className="text-[10px] text-slate-500" dir="auto">{ev.workOrder || ev.report?.workOrder || ''}</div></td>
                            <td className="px-3 py-2 font-mono text-[10px] text-slate-500" dir="ltr">{ev.deviceId || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : archiveData && archiveBusy !== 'load' ? (
                  <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500 dark:border-slate-700">{isEn ? 'No events match these filters.' : 'لا توجد أحداث تطابق هذه الفلاتر.'}</div>
                ) : !archiveData && archiveBusy !== 'load' ? (
                  <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500 dark:border-slate-700">{isEn ? 'Open the archive or run a search to load historical pages.' : 'افتح الأرشيف أو نفّذ بحثًا لتحميل صفحات السجل التاريخي.'}</div>
                ) : null}

                {archiveData && (
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={archiveBusy !== null || archiveData.page <= 1}
                      onClick={() => void loadArchivePage(archiveData.page - 1, archiveData.snapshotMaxId)}
                      className="min-h-[38px] rounded-lg glass-subtle px-3 text-xs font-semibold disabled:opacity-40"
                    >{isEn ? 'Previous page' : 'الصفحة السابقة'}</button>
                    <span className="text-[11px] text-slate-500">{archiveData.total} {isEn ? 'matching events' : 'حدث مطابق'}</span>
                    <button
                      type="button"
                      disabled={archiveBusy !== null || archiveData.page >= archiveData.totalPages}
                      onClick={() => void loadArchivePage(archiveData.page + 1, archiveData.snapshotMaxId)}
                      className="min-h-[38px] rounded-lg glass-subtle px-3 text-xs font-semibold disabled:opacity-40"
                    >{isEn ? 'Next page' : 'الصفحة التالية'}</button>
                  </div>
                )}
              </section>
            ) : activeEventSubView === 'report_actions_table' ? (
              <div className="space-y-3">
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      placeholder={
                        isEn
                          ? 'Search report actions (work order, contractor, location, operator)...'
                          : 'بحث في إجراءات البلاغات (أمر العمل، المقاول، الموقع، المشغل)...'
                      }
                      className="w-full min-h-[44px] rounded-xl glass-subtle ps-9 pe-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1.5 glass-subtle rounded-xl px-2.5 min-h-[40px]">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as DashboardSortOption)}
                        aria-label={isEn ? 'Sort report actions' : 'ترتيب إجراءات البلاغات'}
                        className="bg-transparent py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none"
                      >
                        <option value="newest">{isEn ? 'Newest first' : 'الأحدث أولاً'}</option>
                        <option value="oldest">{isEn ? 'Oldest first' : 'الأقدم أولاً'}</option>
                        <option value="action">{isEn ? 'By action type' : 'حسب نوع الإجراء'}</option>
                        <option value="operator">{isEn ? 'By operator name' : 'حسب اسم المشغل'}</option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{isEn ? 'From:' : 'من:'}</span>
                      <input
                        type="datetime-local"
                        value={dateFilterFrom}
                        onChange={(e) => setDateFilterFrom(e.target.value)}
                        aria-label={isEn ? 'From date and time' : 'من تاريخ ووقت'}
                        className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <span>{isEn ? 'To:' : 'إلى:'}</span>
                      <input
                        type="datetime-local"
                        value={dateFilterTo}
                        onChange={(e) => setDateFilterTo(e.target.value)}
                        aria-label={isEn ? 'To date and time' : 'إلى تاريخ ووقت'}
                        className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => applyDatePreset('today')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        {isEn ? 'Today' : 'اليوم'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('24h')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        {isEn ? 'Last 24 hours' : 'آخر 24 ساعة'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('7d')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        {isEn ? 'Last 7 days' : 'آخر 7 أيام'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('month')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        {isEn ? 'This month' : 'هذا الشهر'}
                      </button>
                      {hasActiveEventFilters && (
                        <button
                          type="button"
                          onClick={handleClearEventFilters}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-300/70 dark:border-rose-700/70 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                        >
                          <X className="w-3 h-3" />
                          <span>{isEn ? 'Clear filters' : 'مسح الفلاتر'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {(() => {
                  const reportActionEvents = filteredEvents.filter(
                    (ev) =>
                      ev.workOrder ||
                      ev.report ||
                      ev.actionType.includes('REPORT') ||
                      ev.actionType.includes('CREATE') ||
                      ev.actionType.includes('UPDATE') ||
                      ev.actionType.includes('DELETE')
                  );

                  if (reportActionEvents.length === 0) {
                    return (
                      <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-xs text-slate-500">
                        {isEn
                          ? 'No recorded report actions (add, edit, delete) match the current search.'
                          : 'لا توجد إجراءات بلاغات (إضافة، تعديل، حذف) مسجلة مطابقة للبحث الحالي.'}
                      </div>
                    );
                  }

                  const displayedKeys = reportActionEvents.map(resolveEventKeyId).filter(Boolean);
                  const allDisplayedSelected =
                    displayedKeys.length > 0 && displayedKeys.every((k) => selectedEventIds.has(k));

                  return (
                    <>
                      {/* Multi-Select & Counter Toolbar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 glass-subtle rounded-xl px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-testid="dashboard-toggle-select-all"
                            onClick={() => toggleSelectAllDisplayedEvents(reportActionEvents)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-white/15 px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90"
                          >
                            {allDisplayedSelected ? (
                              <CheckSquare className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Square className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {allDisplayedSelected
                                ? isEn ? 'Deselect displayed' : 'إلغاء تحديد المعروض'
                                : isEn
                                  ? `Select all displayed (${reportActionEvents.length})`
                                  : `تحديد الكل المعروض (${reportActionEvents.length})`}
                            </span>
                          </button>
                          <span className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400">
                            {isEn
                              ? `Showing ${reportActionEvents.length} of ${events.length} actions`
                              : `عرض ${reportActionEvents.length} من أصل ${events.length} حركة`}
                          </span>
                        </div>
                      </div>

                      {selectedEventsList.length > 0 && (
                        <div
                          data-testid="dashboard-bulk-action-bar"
                          className="glass-surface rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border border-sky-400/40 dark:border-sky-500/30"
                        >
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-slate-900 dark:text-white font-mono-num">
                              {isEn ? `${selectedEventsList.length} actions selected` : `تم تحديد ${selectedEventsList.length} حركة`}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedEventIds(new Set())}
                              className="rounded-lg border border-slate-300 dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              {isEn ? 'Clear selection' : 'إلغاء التحديد'}
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={bulkBusy}
                              onClick={() => void handleBulkExportSelectedExcel()}
                              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              <span>{isEn ? 'Export selected to Excel' : 'تصدير المحدد Excel'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={bulkBusy}
                              onClick={handleBulkExportSelectedCsv}
                              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg glass-subtle px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:opacity-90 disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>CSV</span>
                            </button>
                            <button
                              type="button"
                              disabled={bulkBusy}
                              data-testid="dashboard-bulk-delete-btn"
                              onClick={() => setBulkDeleteConfirmOpen(true)}
                              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{isEn ? `Delete selected (${selectedEventsList.length})` : `حذف المحدد (${selectedEventsList.length})`}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Mobile Cards View for Report Actions */}
                      <div className="md:hidden space-y-3">
                        {reportActionEvents.map((ev, idx) => {
                          const meta = getActionCategoryMeta(ev.actionType, isEn);
                          const wo = ev.workOrder || ev.report?.workOrder || '—';
                          const contractor = ev.report?.contractor || '—';
                          const location = ev.report?.location || '—';
                          const evKey = resolveEventKeyId(ev) || `mob-rep-${idx}`;
                          const isSelected = Boolean(resolveEventKeyId(ev) && selectedEventIds.has(resolveEventKeyId(ev)));
                          return (
                            <article
                              key={evKey}
                              onClick={() => openEventDetailsModal(ev)}
                              className={`rounded-xl glass-subtle p-3.5 space-y-2.5 cursor-pointer transition-colors ${
                                isSelected
                                  ? 'ring-2 ring-sky-500 border-sky-400 dark:border-sky-500'
                                  : 'hover:border-emerald-400'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <button
                                    type="button"
                                    aria-label={isEn ? 'Select action' : 'تحديد الحركة'}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleSelectEventId(resolveEventKeyId(ev));
                                    }}
                                    className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white shrink-0 mt-0.5"
                                  >
                                    {isSelected ? (
                                      <CheckSquare className="w-4 h-4 text-sky-500" />
                                    ) : (
                                      <Square className="w-4 h-4" />
                                    )}
                                  </button>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-white" dir="ltr">
                                        {wo}
                                      </span>
                                      {wo !== '—' && (
                                        <button
                                          type="button"
                                          aria-label={isEn ? `Copy work order ${wo}` : `نسخ أمر العمل ${wo}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void handleQuickCopy(wo, isEn ? 'Work order number' : 'رقم أمر العمل', `mob-rep-wo-${evKey}`);
                                          }}
                                          className="p-1 rounded text-slate-500 hover:bg-black/5 dark:hover:bg-white/10"
                                        >
                                          {copiedValueKey === `mob-rep-wo-${evKey}` ? (
                                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                                          ) : (
                                            <Copy className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                    <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                                      {contractor} · {location}
                                    </div>
                                  </div>
                                </div>
                                <span className={`shrink-0 px-2 py-0.5 rounded text-[11px] font-semibold border ${meta.badgeClass}`}>
                                  {meta.label}
                                </span>
                              </div>

                              <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed break-words">
                                {ev.actionSummary}
                              </p>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10" onClick={(e) => e.stopPropagation()}>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  <span className="font-semibold">{ev.operatorName || (isEn ? 'General user' : 'مستخدم عام')}</span>
                                  <span className="mx-1">·</span>
                                  <span>{formatRelativeTimeLocalized(ev.timestamp, isEn)}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEventDetailsModal(ev)}
                                    className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-sky-700 dark:text-sky-300 font-semibold text-xs"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>{isEn ? 'Details' : 'التفاصيل'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEventDetailsModal(ev, { startInEditMode: true })}
                                    className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-amber-700 dark:text-amber-300 font-semibold text-xs"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>{isEn ? 'Edit' : 'تعديل'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={exportingEventKey === resolveEventKeyId(ev)}
                                    onClick={() => void handleExportSingleExcel(ev)}
                                    className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-xs disabled:opacity-50"
                                  >
                                    <FileSpreadsheet className="w-3.5 h-3.5" />
                                    <span>Excel</span>
                                  </button>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>

                      {/* Desktop Table View for Report Actions */}
                      <div className="hidden md:block w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth touch-pan-x [-webkit-overflow-scrolling:touch] rounded-xl border border-slate-200/80 dark:border-white/10">
                        <table className="w-full min-w-max text-start text-xs border-collapse">
                          <thead className="glass-subtle text-slate-600 dark:text-slate-300 border-b border-slate-200/80 dark:border-white/10">
                            <tr>
                              <th className="py-3 px-3 text-center">
                                <button
                                  type="button"
                                  aria-label={allDisplayedSelected ? (isEn ? 'Deselect all' : 'إلغاء تحديد الكل') : isEn ? 'Select all' : 'تحديد الكل'}
                                  onClick={() => toggleSelectAllDisplayedEvents(reportActionEvents)}
                                  className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                                >
                                  {allDisplayedSelected ? (
                                    <CheckSquare className="w-4 h-4 text-sky-500" />
                                  ) : (
                                    <Square className="w-4 h-4" />
                                  )}
                                </button>
                              </th>
                              <th className="py-3 px-3.5 font-semibold">{isEn ? 'Report Actions' : 'إجراءات البلاغ'}</th>
                              <th className="py-3 px-3.5 font-semibold">{isEn ? 'Action Type' : 'نوع الإجراء'}</th>
                              <th className="py-3 px-3.5 font-semibold">{isEn ? 'Work Order' : 'أمر العمل'}</th>
                              <th className="py-3 px-3.5 font-semibold">{isEn ? 'Contractor' : 'المقاول'}</th>
                              <th className="py-3 px-3.5 font-semibold">{isEn ? 'Location' : 'الموقع'}</th>
                              <th className="py-3 px-3.5 font-semibold">{isEn ? 'Operator / Phone' : 'المشغل / الجوال'}</th>
                              <th className="py-3 px-3.5 font-semibold">{isEn ? 'Edit / Action Details' : 'تفاصيل التعديل / الحركة'}</th>
                              <th className="py-3 px-3.5 font-semibold">{isEn ? 'Date & Time' : 'الوقت والتاريخ'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                            {reportActionEvents.map((ev, idx) => {
                              const meta = getActionCategoryMeta(ev.actionType, isEn);
                              const wo = ev.workOrder || ev.report?.workOrder || '—';
                              const contractor = ev.report?.contractor || '—';
                              const location = ev.report?.location || '—';
                              const changesCount = ev.changes?.length || 0;
                              const evKey = resolveEventKeyId(ev);
                              const isExportingRow = exportingEventKey === evKey;
                              const isSelected = Boolean(evKey && selectedEventIds.has(evKey));
                              return (
                                <tr
                                  key={evKey || `rep-act-${idx}`}
                                  onClick={() => openEventDetailsModal(ev)}
                                  className={`transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-sky-50/70 dark:bg-sky-950/35'
                                      : 'hover:bg-white/50 dark:hover:bg-slate-800/45'
                                  }`}
                                >
                                  <td
                                    className="py-3 px-3 text-center whitespace-nowrap"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      aria-label={isEn ? 'Select action' : 'تحديد الحركة'}
                                      onClick={() => toggleSelectEventId(evKey)}
                                      className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                                    >
                                      {isSelected ? (
                                        <CheckSquare className="w-4 h-4 text-sky-500" />
                                      ) : (
                                        <Square className="w-4 h-4 text-slate-400" />
                                      )}
                                    </button>
                                  </td>
                                  <td
                                    className="py-3 px-3.5 whitespace-nowrap"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => openEventDetailsModal(ev)}
                                        className="min-h-[34px] inline-flex items-center gap-1 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-slate-800 px-2 py-1 rounded-lg font-semibold transition-colors"
                                        title={isEn ? 'Open full details' : 'فتح التفاصيل الكاملة'}
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>{isEn ? 'Details' : 'التفاصيل'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openEventDetailsModal(ev, { startInEditMode: true })}
                                        className="min-h-[34px] inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-slate-800 px-2 py-1 rounded-lg font-semibold transition-colors"
                                        title={isEn ? 'Edit report or action data' : 'تعديل بيانات البلاغ أو الحركة'}
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                        <span>{isEn ? 'Edit' : 'تعديل'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isExportingRow}
                                        onClick={() => void handleExportSingleExcel(ev)}
                                        className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 text-xs font-bold shadow-xs transition-colors disabled:opacity-50"
                                        title={isEn ? 'Export this report and action as an Excel file (.xlsx)' : 'تصدير بيانات هذا البلاغ والإجراء كملف Excel (.xlsx)'}
                                      >
                                        <FileSpreadsheet className="w-3.5 h-3.5" />
                                        <span>{isExportingRow ? '...' : 'Excel'}</span>
                                      </button>
                                    </div>
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold border ${meta.badgeClass}`}>
                                      {meta.label}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap" dir="ltr">
                                    <div className="inline-flex items-center gap-1.5">
                                      <span>{wo}</span>
                                      {wo !== '—' && (
                                        <button
                                          type="button"
                                          aria-label={isEn ? `Copy work order ${wo}` : `نسخ أمر العمل ${wo}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void handleQuickCopy(wo, isEn ? 'Work order number' : 'رقم أمر العمل', `dt-rep-wo-${evKey || idx}`);
                                          }}
                                          className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10"
                                        >
                                          {copiedValueKey === `dt-rep-wo-${evKey || idx}` ? (
                                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                                          ) : (
                                            <Copy className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3.5 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                    {contractor}
                                  </td>
                                  <td className="py-3 px-3.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                    {location}
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    {(() => {
                                      const matchedWs = userWorkspaces.find(
                                        (u) =>
                                          (ev.deviceId && u.deviceId === ev.deviceId) ||
                                          (ev.operatorPhone &&
                                            u.operatorPhone &&
                                            u.operatorPhone === ev.operatorPhone) ||
                                          (ev.operatorName &&
                                            u.operatorName &&
                                            u.operatorName === ev.operatorName)
                                      );
                                      if (matchedWs) {
                                        return (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              void handleInspectUser(matchedWs.userKey);
                                            }}
                                            title={isEn ? 'Open user Excel workspace' : 'عرض بيانات المستخدم كلوحة إكسيل'}
                                            className="font-semibold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer text-start"
                                          >
                                            {ev.operatorName || (isEn ? 'General user' : 'مستخدم عام')}
                                          </button>
                                        );
                                      }
                                      return (
                                        <div className="font-semibold text-slate-900 dark:text-white">
                                          {ev.operatorName || (isEn ? 'General user' : 'مستخدم عام')}
                                        </div>
                                      );
                                    })()}
                                    {ev.editedAt && (
                                      <span className="inline-block mt-0.5 text-[10px] font-normal text-amber-700 dark:text-amber-300">
                                        {isEn ? 'Edited by owner' : 'معدّل من المالك'}
                                      </span>
                                    )}
                                    {ev.operatorPhone && (
                                      <div className="font-mono text-[11px] text-slate-500" dir="ltr">
                                        {ev.operatorPhone}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-3.5 text-slate-700 dark:text-slate-200 max-w-sm break-words">
                                    <div>{ev.actionSummary}</div>
                                    {changesCount > 0 && (
                                      <div className="text-[10px] text-sky-600 dark:text-sky-400 mt-0.5">
                                        {isEn ? `${changesCount} edited fields (click for details)` : `${changesCount} حقول معدلة (اضغط للتفاصيل)`}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                      {formatRelativeTimeLocalized(ev.timestamp, isEn)}
                                    </div>
                                    <div className="font-mono tabular-nums text-[10px] text-slate-500">
                                      {new Date(ev.timestamp).toLocaleString(dateLocale)}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
                    <div className="relative flex-1 sm:min-w-[220px]">
                      <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchFilter}
                        onChange={(e) => setSearchFilter(e.target.value)}
                        placeholder={
                        isEn
                          ? 'Search by name, work order, contractor, location...'
                          : 'بحث بالاسم، أمر العمل، المقاول، الموقع...'
                      }
                        className="w-full min-h-[44px] rounded-xl glass-subtle ps-9 pe-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <select
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value as ActionCategory)}
                      aria-label={isEn ? 'Filter by action type' : 'تصفية حسب نوع الإجراء'}
                      className="min-h-[44px] rounded-xl glass-subtle px-3 py-2 text-sm sm:text-xs text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="ALL">{isEn ? 'All actions' : 'جميع الإجراءات'} ({categoryCounts.ALL})</option>
                      <option value="CREATE">{isEn ? 'Add Report' : 'إضافة بلاغ'} ({categoryCounts.CREATE})</option>
                      <option value="UPDATE">{isEn ? 'Edit / Follow-up' : 'تعديل / متابعة'} ({categoryCounts.UPDATE})</option>
                      <option value="DELETE">{isEn ? 'Delete Report' : 'حذف بلاغ'} ({categoryCounts.DELETE})</option>
                      <option value="EXPORT">{isEn ? 'Import / Export' : 'استيراد / تصدير'} ({categoryCounts.EXPORT})</option>
                      <option value="LOGIN">{isEn ? 'Sign In' : 'تسجيل دخول'} ({categoryCounts.LOGIN})</option>
                      <option value="SETTINGS">{isEn ? 'Settings Update' : 'تعديل إعدادات'} ({categoryCounts.SETTINGS})</option>
                      <option value="SECURITY">{isEn ? 'Ban / Unban' : 'حظر / فك حظر'} ({categoryCounts.SECURITY})</option>
                    </select>

                    <div className="inline-flex items-center gap-1.5 glass-subtle rounded-xl px-2.5 min-h-[44px]">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as DashboardSortOption)}
                        aria-label={isEn ? 'Sort actions' : 'ترتيب الحركات'}
                        className="bg-transparent py-2 text-sm sm:text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none"
                      >
                        <option value="newest">{isEn ? 'Newest first' : 'الأحدث أولاً'}</option>
                        <option value="oldest">{isEn ? 'Oldest first' : 'الأقدم أولاً'}</option>
                        <option value="action">{isEn ? 'By action type' : 'حسب نوع الإجراء'}</option>
                        <option value="operator">{isEn ? 'By operator name' : 'حسب اسم المشغل'}</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{isEn ? 'From:' : 'من:'}</span>
                      <input
                        type="datetime-local"
                        value={dateFilterFrom}
                        onChange={(e) => setDateFilterFrom(e.target.value)}
                        aria-label={isEn ? 'From date and time' : 'من تاريخ ووقت'}
                        className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <span>{isEn ? 'To:' : 'إلى:'}</span>
                      <input
                        type="datetime-local"
                        value={dateFilterTo}
                        onChange={(e) => setDateFilterTo(e.target.value)}
                        aria-label={isEn ? 'To date and time' : 'إلى تاريخ ووقت'}
                        className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => applyDatePreset('today')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        {isEn ? 'Today' : 'اليوم'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('24h')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        {isEn ? 'Last 24 hours' : 'آخر 24 ساعة'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('7d')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        {isEn ? 'Last 7 days' : 'آخر 7 أيام'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('month')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        {isEn ? 'This month' : 'هذا الشهر'}
                      </button>
                      {hasActiveEventFilters && (
                        <button
                          type="button"
                          onClick={handleClearEventFilters}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-300/70 dark:border-rose-700/70 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                        >
                          <X className="w-3 h-3" />
                          <span>{isEn ? 'Clear all' : 'مسح الكل'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

          {/* Interactive Category Tabs */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {categoryTabs.map((tab) => {
              const active = typeFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setTypeFilter(tab.key)}
                  className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] dark:bg-emerald-600 dark:border-emerald-600'
                      : 'glass-subtle text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {categoryCounts[tab.key]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Multi-Select & Result Counter Bar */}
          {filteredEvents.length > 0 && (() => {
            const displayedKeys = filteredEvents.map(resolveEventKeyId).filter(Boolean);
            const allDisplayedSelected =
              displayedKeys.length > 0 && displayedKeys.every((k) => selectedEventIds.has(k));
            return (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 glass-subtle rounded-xl px-3 py-2 text-xs">
                  <button
                    type="button"
                    data-testid="dashboard-toggle-select-all"
                    onClick={() => toggleSelectAllDisplayedEvents(filteredEvents)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-white/15 px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90"
                  >
                    {allDisplayedSelected ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {allDisplayedSelected
                        ? isEn ? 'Deselect displayed' : 'إلغاء تحديد المعروض'
                        : isEn
                          ? `Select all displayed (${filteredEvents.length})`
                          : `تحديد الكل المعروض (${filteredEvents.length})`}
                    </span>
                  </button>
                  <span className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400">
                    {isEn
                    ? `Showing ${filteredEvents.length} of ${events.length} actions`
                    : `عرض ${filteredEvents.length} من أصل ${events.length} حركة`}
                  </span>
                </div>

                {selectedEventsList.length > 0 && (
                  <div
                    data-testid="dashboard-bulk-action-bar"
                    className="glass-surface rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border border-sky-400/40 dark:border-sky-500/30"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white font-mono-num">
                        {isEn ? `${selectedEventsList.length} actions selected` : `تم تحديد ${selectedEventsList.length} حركة`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedEventIds(new Set())}
                        className="rounded-lg border border-slate-300 dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {isEn ? 'Clear selection' : 'إلغاء التحديد'}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={() => void handleBulkExportSelectedExcel()}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Export selected to Excel' : 'تصدير المحدد Excel'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={handleBulkExportSelectedCsv}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg glass-subtle px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:opacity-90 disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>CSV</span>
                      </button>
                      <button
                        type="button"
                        disabled={bulkBusy}
                        data-testid="dashboard-bulk-delete-btn"
                        onClick={() => setBulkDeleteConfirmOpen(true)}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isEn ? `Delete selected (${selectedEventsList.length})` : `حذف المحدد (${selectedEventsList.length})`}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {filteredEvents.length === 0 ? (
            <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              {isLoadingData ? (
                <div className="inline-flex items-center gap-2 text-xs sm:text-sm">
                  <RefreshCw className="w-4 h-4 animate-spin text-emerald-500" />
                  <span>{isEn ? 'Syncing and importing the latest field actions...' : 'جارِ مزامنة واستيراد أحدث الحركات الميدانية...'}</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">
                    {isEn ? 'No matching actions yet' : 'لا توجد حركات مطابقة حتى الآن'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-500">
                    {isEn
                      ? 'As soon as an operator signs in or adds/edits/deletes a report on any device, the action will appear here instantly.'
                      : 'بمجرد تسجيل دخول مشغل أو إضافة/تعديل/حذف بلاغ على أي جهاز، ستصل الحركة هنا فوراً.'}
                  </p>
                  {unsyncedLocalLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handlePushLocalLogs()}
                      disabled={isPushingLocalLogs}
                      className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-xs font-bold"
                    >
                      <UploadCloud className="w-4 h-4" />
                      <span>{isEn ? `Import local device log (${unsyncedLocalLogs.length})` : `استيراد سجل الجهاز المحلي (${unsyncedLocalLogs.length})`}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Mobile & APK Cards View (tap card or buttons to view/edit) */}
              <div className="md:hidden space-y-3">
                {filteredEvents.map((ev, idx) => {
                  const meta = getActionCategoryMeta(ev.actionType, isEn);
                  const resolvedKey = resolveEventKeyId(ev);
                  const evKey = resolvedKey || `mob-${ev.deviceId}-${ev.timestamp}-${idx}`;
                  const workOrderVal = ev.workOrder || ev.report?.workOrder;
                  const changesCount = ev.changes?.length || 0;
                  const isSelected = Boolean(resolvedKey && selectedEventIds.has(resolvedKey));
                  return (
                    <article
                      key={`mob-${evKey}`}
                      onClick={() => openEventDetailsModal(ev)}
                      className={`rounded-xl glass-subtle p-3.5 space-y-2.5 cursor-pointer transition-colors ${
                        isSelected
                          ? 'ring-2 ring-sky-500 border-sky-400 dark:border-sky-500'
                          : 'hover:border-emerald-400 dark:hover:border-emerald-600'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <button
                            type="button"
                            aria-label={isEn ? 'Select action' : 'تحديد الحركة'}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSelectEventId(resolvedKey);
                            }}
                            className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white shrink-0 mt-0.5"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-sky-500" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                              {ev.operatorName || (isEn ? 'General user' : 'مستخدم عام')}
                            </div>
                            {ev.operatorPhone ? (
                              (() => {
                                const safeTel = sanitizeTelHref(ev.operatorPhone);
                                return safeTel ? (
                                  <a
                                    href={`tel:${safeTel}`}
                                    dir="ltr"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400 hover:underline mt-0.5"
                                  >
                                    <Phone className="w-3 h-3 shrink-0" />
                                    <span>{ev.operatorPhone}</span>
                                  </a>
                                ) : (
                                  <span
                                    className="text-xs font-mono text-slate-600 dark:text-slate-400 block mt-0.5"
                                    dir="ltr"
                                  >
                                    {ev.operatorPhone}
                                  </span>
                                );
                              })()
                            ) : (
                              <span className="text-[11px] text-slate-400 block mt-0.5">
                                {isEn ? 'No phone number' : 'بدون رقم جوال'}
                              </span>
                            )}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </div>

                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed break-words">
                        {ev.actionSummary}
                      </p>

                      {(workOrderVal || changesCount > 0 || ev.ownerNotes || ev.editedAt) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {workOrderVal && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                              <span>{isEn ? `Work order: ${workOrderVal}` : `أمر عمل: ${workOrderVal}`}</span>
                              <button
                                type="button"
                                aria-label={isEn ? `Copy work order ${workOrderVal}` : `نسخ أمر العمل ${workOrderVal}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleQuickCopy(workOrderVal, isEn ? 'Work order number' : 'رقم أمر العمل', `mob-wo-${evKey}`);
                                }}
                                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                              >
                                {copiedValueKey === `mob-wo-${evKey}` ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </span>
                          )}
                          {changesCount > 0 && (
                            <span className="px-2 py-0.5 rounded bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                              {isEn ? `${changesCount} changes` : `${changesCount} تغييرات`}
                            </span>
                          )}
                          {ev.editedAt && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                              {isEn ? 'Edited' : 'معدّل'}
                            </span>
                          )}
                        </div>
                      )}

                      <div
                        className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div>
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {formatRelativeTimeLocalized(ev.timestamp, isEn)}
                          </span>
                          <span className="mx-1">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(ev.timestamp).toLocaleString(dateLocale, {
                              month: 'numeric',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEventDetailsModal(ev)}
                            className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-sky-700 dark:text-sky-300 font-semibold text-xs"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Details' : 'التفاصيل'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEventDetailsModal(ev, { startInEditMode: true })}
                            className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-amber-700 dark:text-amber-300 font-semibold text-xs"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Edit' : 'تعديل'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExportSingleExcel(ev)}
                            className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 font-semibold text-xs"
                            aria-label={isEn ? 'Export action to Excel' : 'تصدير الحركة إلى إكسل'}
                            title={isEn ? 'Export action to Excel' : 'تصدير الحركة Excel'}
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Tablet & Desktop Dense Table (Smooth horizontal scrolling) */}
              {(() => {
                const desktopKeys = filteredEvents.map(resolveEventKeyId).filter(Boolean);
                const allDesktopSelected =
                  desktopKeys.length > 0 && desktopKeys.every((k) => selectedEventIds.has(k));
                return (
              <div className="hidden md:block w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth touch-pan-x [-webkit-overflow-scrolling:touch] rounded-xl border border-slate-200/80 dark:border-white/10">
                <table className="w-full min-w-max text-start text-xs">
                  <thead className="glass-subtle text-slate-600 dark:text-slate-300 border-b border-slate-200/80 dark:border-white/10">
                    <tr>
                      <th className="py-3 px-3 text-center">
                        <button
                          type="button"
                          aria-label={allDesktopSelected ? (isEn ? 'Deselect all' : 'إلغاء تحديد الكل') : isEn ? 'Select all' : 'تحديد الكل'}
                          onClick={() => toggleSelectAllDisplayedEvents(filteredEvents)}
                          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          {allDesktopSelected ? (
                            <CheckSquare className="w-4 h-4 text-sky-500" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-4 font-semibold">{isEn ? 'Actions' : 'إجراءات'}</th>
                      <th className="py-3 px-4 font-semibold">{isEn ? 'Operator Name' : 'اسم المشغل'}</th>
                      <th className="py-3 px-4 font-semibold">{isEn ? 'Phone Number' : 'رقم الجوال'}</th>
                      <th className="py-3 px-4 font-semibold">{isEn ? 'Action Type' : 'نوع الإجراء'}</th>
                      <th className="py-3 px-4 font-semibold">{isEn ? 'Field Action Details' : 'تفاصيل الحركة الميدانية'}</th>
                      <th className="py-3 px-4 font-semibold">{isEn ? 'Device ID' : 'معرّف الجهاز'}</th>
                      <th className="py-3 px-4 font-semibold">{isEn ? 'Action Time' : 'وقت الحركة'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                    {filteredEvents.map((ev, idx) => {
                      const meta = getActionCategoryMeta(ev.actionType, isEn);
                      const resolvedKey = resolveEventKeyId(ev);
                      const evKey = resolvedKey || `dt-${ev.deviceId}-${ev.timestamp}-${idx}`;
                      const workOrderVal = ev.workOrder || ev.report?.workOrder;
                      const changesCount = ev.changes?.length || 0;
                      const isSelected = Boolean(resolvedKey && selectedEventIds.has(resolvedKey));
                      return (
                        <tr
                          key={`dt-${evKey}`}
                          onClick={() => openEventDetailsModal(ev)}
                          className={`transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-sky-50/70 dark:bg-sky-950/35'
                              : 'hover:bg-white/50 dark:hover:bg-slate-800/45'
                          }`}
                          title={isEn ? 'Click to view full details or edit' : 'اضغط لعرض التفاصيل الكاملة أو التعديل'}
                        >
                          <td
                            className="py-3 px-3 text-center whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              aria-label={isEn ? 'Select action' : 'تحديد الحركة'}
                              onClick={() => toggleSelectEventId(resolvedKey)}
                              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-sky-500" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400" />
                              )}
                            </button>
                          </td>
                          <td
                            className="py-3 px-4 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEventDetailsModal(ev)}
                                className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-slate-800 px-2 py-1.5 rounded-lg font-semibold transition-colors"
                                title={isEn ? 'Open full details' : 'فتح التفاصيل الكاملة'}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{isEn ? 'Details' : 'التفاصيل'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEventDetailsModal(ev, { startInEditMode: true })}
                                className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-slate-800 px-2 py-1.5 rounded-lg font-semibold transition-colors"
                                title={isEn ? 'Edit data' : 'تعديل البيانات'}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{isEn ? 'Edit' : 'تعديل'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleExportSingleExcel(ev)}
                                className="text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-slate-800 p-1.5 rounded-lg transition-colors"
                                title={isEn ? 'Export this action details as an Excel file (.xlsx)' : 'تصدير تفاصيل هذه الحركة كملف Excel (.xlsx)'}
                              >
                                <FileSpreadsheet className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            <div>{ev.operatorName || (isEn ? 'General user' : 'مستخدم عام')}</div>
                            {ev.editedAt && (
                              <span className="inline-block mt-0.5 text-[10px] font-normal text-amber-700 dark:text-amber-300">
                                {isEn ? 'Edited by owner' : 'معدّل من المالك'}
                              </span>
                            )}
                          </td>
                          <td
                            className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300 text-left whitespace-nowrap"
                            dir="ltr"
                          >
                            {ev.operatorPhone || '—'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold border ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-700 dark:text-slate-200 max-w-md break-words">
                            <div>{ev.actionSummary}</div>
                            {(workOrderVal || changesCount > 0 || ev.ownerNotes) && (
                              <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                                {workOrderVal && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                                    <span>{isEn ? `WO: ${workOrderVal}` : `أمر: ${workOrderVal}`}</span>
                                    <button
                                      type="button"
                                      aria-label={isEn ? `Copy work order ${workOrderVal}` : `نسخ أمر العمل ${workOrderVal}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleQuickCopy(workOrderVal, isEn ? 'Work order number' : 'رقم أمر العمل', `dt-wo-${evKey}`);
                                      }}
                                      className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                                    >
                                      {copiedValueKey === `dt-wo-${evKey}` ? (
                                        <Check className="w-3 h-3 text-emerald-500" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                    </button>
                                  </span>
                                )}
                                {changesCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-700 dark:text-sky-300">
                                    {isEn ? `${changesCount} edited fields` : `${changesCount} حقول معدلة`}
                                  </span>
                                )}
                                {ev.ownerNotes && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 truncate max-w-[180px]">
                                    {isEn ? `Note: ${ev.ownerNotes}` : `ملاحظة: ${ev.ownerNotes}`}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <span>
                                {(ev.deviceId || 'unknown').slice(0, 14)} · v{ev.version || CURRENT_APP_VERSION}
                              </span>
                              {ev.deviceId && (
                                <button
                                  type="button"
                                  aria-label={isEn ? 'Copy device ID' : 'نسخ معرف الجهاز'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleQuickCopy(ev.deviceId, isEn ? 'Device ID' : 'معرّف الجهاز', `dt-dev-${evKey}`);
                                  }}
                                  className="p-0.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10"
                                >
                                  {copiedValueKey === `dt-dev-${evKey}` ? (
                                    <Check className="w-3 h-3 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                              {formatRelativeTimeLocalized(ev.timestamp, isEn)}
                            </div>
                            <div className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                              {new Date(ev.timestamp).toLocaleString(dateLocale, {
                                year: 'numeric',
                                month: 'numeric',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
                );
              })()}
            </>
          )}
              </div>
            )}
          </section>
        )}
          </div>
        </div>
      </div>

      {/* Event Details & Edit Modal (Scrollable & Responsive) */}
      <AnimatePresence>
      {selectedEvent && (
        <motion.div
          key="event-details-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          data-testid="dashboard-event-details-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-md p-3 sm:p-4"
          onClick={closeEventDetailsModal}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl glass-surface p-4 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 dark:border-white/10 pb-3 sticky top-0 glass-subtle rounded-xl px-3 py-2 z-10">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {isEditMode
                    ? isEn
                      ? 'Edit Action & Record Details'
                      : 'تعديل تفاصيل الحركة والسجل'
                    : isEn
                    ? 'Recorded Action & Procedure Details'
                    : 'تفاصيل الحركة والإجراء المسجل'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  {resolveEventKeyId(selectedEvent) || selectedEvent.deviceId}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!isEditMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditDraft(buildEditDraftFromEvent(selectedEvent));
                      setIsEditMode(true);
                      setModalFeedback(null);
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Edit' : 'تعديل'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeEventDetailsModal}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label={isEn ? 'Close details' : 'إغلاق التفاصيل'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {modalFeedback && (
              <div
                role={modalFeedback.type === 'error' ? 'alert' : 'status'}
                className={`rounded-xl px-3.5 py-2.5 text-xs sm:text-sm border flex items-center gap-2 ${
                  modalFeedback.type === 'error'
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                }`}
              >
                {modalFeedback.type === 'error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{modalFeedback.text}</span>
              </div>
            )}

            {isEditMode && editDraft ? (
              <form onSubmit={handleSaveEventEdit} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isEn ? 'Operator Name' : 'اسم المشغل'}
                    </label>
                    <input
                      type="text"
                      value={editDraft.operatorName}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, operatorName: e.target.value })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isEn ? 'Phone Number' : 'رقم الجوال'}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={editDraft.operatorPhone}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, operatorPhone: e.target.value })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-left font-mono text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isEn ? 'Action Type' : 'نوع الإجراء'}
                    </label>
                    <select
                      value={editDraft.actionType}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, actionType: e.target.value })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="CREATE_REPORT">{isEn ? 'Add Report' : 'إضافة بلاغ'}</option>
                      <option value="UPDATE_REPORT">{isEn ? 'Edit / Follow-up' : 'تعديل / متابعة'}</option>
                      <option value="DELETE_REPORT">{isEn ? 'Delete Report' : 'حذف بلاغ'}</option>
                      <option value="EXPORT_DATA">{isEn ? 'Import / Export' : 'استيراد / تصدير'}</option>
                      <option value="SETTINGS_CHANGE">{isEn ? 'Settings Update' : 'تعديل إعدادات'}</option>
                      <option value="LOGIN">{isEn ? 'Sign In' : 'تسجيل دخول'}</option>
                      <option value="BAN_USER">{isEn ? 'Ban User' : 'حظر مستخدم'}</option>
                      <option value="UNBAN_USER">{isEn ? 'Unban User' : 'فك حظر مستخدم'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isEn ? 'Work Order Number' : 'رقم أمر العمل'}
                    </label>
                    <input
                      type="text"
                      value={editDraft.workOrder}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, workOrder: e.target.value })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isEn ? 'Action Description & Details' : 'وصف وتفاصيل الإجراء'}
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={editDraft.actionSummary}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, actionSummary: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isEn ? 'Owner Notes / Review Status' : 'ملاحظات المالك / حالة المراجعة'}
                  </label>
                  <textarea
                    rows={2}
                    placeholder={isEn ? 'Add an admin note or follow-up status for this action...' : 'أضف ملاحظة إدارية أو حالة متابعة لهذه الحركة...'}
                    value={editDraft.ownerNotes}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, ownerNotes: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {/* Editable Report Snapshot Fields */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 bg-slate-50/70 dark:bg-slate-950/60">
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    {isEn ? 'Linked Report Data (optional)' : 'بيانات البلاغ المرتبط (اختياري)'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">{isEn ? 'Contractor' : 'المقاول'}</label>
                      <input
                        type="text"
                        value={editDraft.contractor}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, contractor: e.target.value })
                        }
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">{isEn ? 'Report Type' : 'نوع البلاغ'}</label>
                      <input
                        type="text"
                        value={editDraft.reportType}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, reportType: e.target.value })
                        }
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">{isEn ? 'Location' : 'الموقع'}</label>
                      <input
                        type="text"
                        value={editDraft.location}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, location: e.target.value })
                        }
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">{isEn ? 'Report Issue' : 'مشكلة البلاغ'}</label>
                      <input
                        type="text"
                        value={editDraft.reportIssue}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, reportIssue: e.target.value })
                        }
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">{isEn ? 'Assignment Issue' : 'مشكلة الإسناد'}</label>
                      <input
                        type="text"
                        value={editDraft.assignmentIssue}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, assignmentIssue: e.target.value })
                        }
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    {confirmDeleteId === resolveEventKeyId(selectedEvent) ? (
                      <div className="inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 rounded-xl px-2.5 py-1.5">
                        <span className="text-rose-700 dark:text-rose-300 font-semibold">
                          {isEn ? 'Confirm deleting this record?' : 'تأكيد حذف السجل؟'}
                        </span>
                        <button
                          type="button"
                          disabled={modalBusy}
                          onClick={() => void handleDeleteEvent(selectedEvent)}
                          className="rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-2.5 py-1 font-bold"
                        >
                          {isEn ? 'Yes, delete' : 'نعم، حذف'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg px-2 py-1 text-slate-600 dark:text-slate-300"
                        >
                          {isEn ? 'Cancel' : 'إلغاء'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(resolveEventKeyId(selectedEvent))}
                        className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-700 px-3 py-2 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>{isEn ? 'Delete action' : 'حذف الحركة'}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditMode(false);
                        setEditDraft(buildEditDraftFromEvent(selectedEvent));
                      }}
                      className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold text-slate-700 dark:text-slate-300"
                    >
                      {isEn ? 'Cancel' : 'إلغاء'}
                    </button>
                    <button
                      type="submit"
                      disabled={modalBusy}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 font-bold disabled:opacity-50"
                    >
                      {modalBusy ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      <span>{isEn ? 'Save changes' : 'حفظ التعديلات'}</span>
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">{isEn ? 'Operator Name' : 'اسم المشغل'}</dt>
                    <dd className="font-bold text-slate-900 dark:text-white">
                      {selectedEvent.operatorName || (isEn ? 'General user' : 'مستخدم عام')}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">{isEn ? 'Phone Number' : 'رقم الجوال'}</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-white" dir="ltr">
                      {selectedEvent.operatorPhone || '—'}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">{isEn ? 'Action Type' : 'نوع الإجراء'}</dt>
                    <dd className="font-semibold text-slate-900 dark:text-white">
                      {getActionCategoryMeta(selectedEvent.actionType, isEn).label} ({selectedEvent.actionType})
                    </dd>
                  </div>
                  <div className="rounded-xl glass-subtle p-3">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">{isEn ? 'Time & Version' : 'الوقت والإصدار'}</dt>
                    <dd className="text-slate-900 dark:text-white space-y-0.5">
                      <div className="font-semibold">{formatRelativeTimeLocalized(selectedEvent.timestamp, isEn)}</div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                        {new Date(selectedEvent.timestamp).toLocaleString(dateLocale)} · v
                        {selectedEvent.version || CURRENT_APP_VERSION}
                      </div>
                    </dd>
                  </div>

                  {(selectedEvent.workOrder || selectedEvent.report?.workOrder) && (
                    <div className="rounded-xl glass-subtle p-3">
                      <dt className="text-slate-500 dark:text-slate-400 mb-1">{isEn ? 'Work Order Number' : 'رقم أمر العمل'}</dt>
                      <dd className="font-mono font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                        <span>{selectedEvent.workOrder || selectedEvent.report?.workOrder}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickCopy(
                              selectedEvent.workOrder || selectedEvent.report?.workOrder || '',
                              isEn ? 'Work order number' : 'رقم أمر العمل',
                              'modal-wo'
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-sans font-semibold bg-white/80 dark:bg-slate-800 border border-slate-300/70 dark:border-white/10"
                        >
                          {copiedValueKey === 'modal-wo' ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{isEn ? 'Copy' : 'نسخ'}</span>
                        </button>
                      </dd>
                    </div>
                  )}

                  <div className="rounded-xl glass-subtle p-3">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">{isEn ? 'Device ID' : 'معرّف الجهاز'}</dt>
                    <dd className="font-mono text-[11px] text-slate-700 dark:text-slate-300 flex items-center justify-between gap-2">
                      <span className="break-all">{selectedEvent.deviceId}</span>
                      {selectedEvent.deviceId && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickCopy(selectedEvent.deviceId, isEn ? 'Device ID' : 'معرّف الجهاز', 'modal-dev')
                          }
                          className="shrink-0 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-sans font-semibold bg-white/80 dark:bg-slate-800 border border-slate-300/70 dark:border-white/10"
                        >
                          {copiedValueKey === 'modal-dev' ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{isEn ? 'Copy' : 'نسخ'}</span>
                        </button>
                      )}
                    </dd>
                  </div>

                  <div className="sm:col-span-2 rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">{isEn ? 'Full Action Description' : 'الوصف الكامل للإجراء'}</dt>
                    <dd className="text-slate-800 dark:text-slate-200 leading-relaxed break-words">
                      {selectedEvent.actionSummary}
                    </dd>
                  </div>

                  {selectedEvent.ownerNotes && (
                    <div className="sm:col-span-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 p-3 border border-amber-200 dark:border-amber-800/50">
                      <dt className="text-amber-700 dark:text-amber-300 font-semibold mb-1">
                        {isEn ? 'Owner Notes' : 'ملاحظات المالك'}
                      </dt>
                      <dd className="text-slate-800 dark:text-slate-200 leading-relaxed break-words">
                        {selectedEvent.ownerNotes}
                      </dd>
                    </div>
                  )}
                </dl>

                {/* Field Changes Section */}
                {selectedEvent.changes && selectedEvent.changes.length > 0 && (
                  <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-3.5 space-y-2">
                    <h4 className="text-xs font-bold text-sky-900 dark:text-sky-300">
                      {isEn
                        ? `Field changes made (${selectedEvent.changes.length})`
                        : `التعديلات الحقلية المنفذة (${selectedEvent.changes.length})`}
                    </h4>
                    <div className="space-y-1.5 text-xs">
                      {selectedEvent.changes.map((ch, i) => (
                        <div
                          key={`${ch.field}-${i}`}
                          className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                        >
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {ch.label || ch.field}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 line-through">
                              {ch.oldValue || '—'}
                            </span>
                            <span className="text-slate-400">{isEn ? '→' : '←'}</span>
                            <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold">
                              {ch.newValue || '—'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Attached Report Snapshot Section */}
                {selectedEvent.report && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2">
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {isEn ? 'Linked Report Details' : 'تفاصيل البلاغ المرتبط'}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {selectedEvent.report.contractor && (
                        <div>
                          <span className="text-slate-500">{isEn ? 'Contractor: ' : 'المقاول: '}</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {selectedEvent.report.contractor}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.reportType && (
                        <div>
                          <span className="text-slate-500">{isEn ? 'Report type: ' : 'نوع البلاغ: '}</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {selectedEvent.report.reportType}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.location && (
                        <div>
                          <span className="text-slate-500">{isEn ? 'Location: ' : 'الموقع: '}</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {selectedEvent.report.location}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.operationDate && (
                        <div>
                          <span className="text-slate-500">{isEn ? 'Operation time: ' : 'وقت العملية: '}</span>
                          <span className="font-mono text-slate-900 dark:text-white">
                            {selectedEvent.report.operationDate}{' '}
                            {selectedEvent.report.operationStartTime || ''}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.assignmentDate && (
                        <div>
                          <span className="text-slate-500">{isEn ? 'Assignment time: ' : 'وقت الإسناد: '}</span>
                          <span className="font-mono text-slate-900 dark:text-white">
                            {selectedEvent.report.assignmentDate}{' '}
                            {selectedEvent.report.assignmentTime || ''}
                          </span>
                        </div>
                      )}
                      {typeof selectedEvent.report.assignmentDelayMinutes === 'number' && (
                        <div>
                          <span className="text-slate-500">{isEn ? 'Delay duration: ' : 'مدة التأخير: '}</span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {isEn ? `${selectedEvent.report.assignmentDelayMinutes} minutes` : `${selectedEvent.report.assignmentDelayMinutes} دقيقة`}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.reportIssue && (
                        <div className="sm:col-span-2">
                          <span className="text-slate-500">{isEn ? 'Report issue: ' : 'مشكلة البلاغ: '}</span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {selectedEvent.report.reportIssue}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.assignmentIssue && (
                        <div className="sm:col-span-2">
                          <span className="text-slate-500">{isEn ? 'Assignment issue: ' : 'مشكلة الإسناد: '}</span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {selectedEvent.report.assignmentIssue}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Metadata Section */}
                {selectedEvent.metadata && Object.keys(selectedEvent.metadata).length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 text-xs space-y-1">
                    <h4 className="font-bold text-slate-700 dark:text-slate-300">
                      {isEn ? 'Additional Technical Info' : 'معلومات تقنية إضافية'}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                      {Object.entries(selectedEvent.metadata).map(([k, v]) => (
                        <div key={k} className="truncate">
                          <span className="font-mono text-slate-500">{k}: </span>
                          <span className="text-slate-800 dark:text-slate-200">{String(v)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleExportSingleExcel(selectedEvent)}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 text-xs font-bold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>{isEn ? 'Export Excel (.xlsx)' : 'تصدير Excel (.xlsx)'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadEventJson(selectedEvent)}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Download className="w-4 h-4" />
                      <span>JSON</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={closeEventDetailsModal}
                    className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {isEn ? 'Close' : 'إغلاق'}
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Inspect Individual User Workspace Excel-Sheet Panel */}
      <AnimatePresence>
        {selectedUserWorkspace && (
          <UserExcelSheetPanel
            key={selectedUserWorkspace.userKey}
            workspace={{
              ...selectedUserWorkspace,
              customTemplates: Array.isArray(selectedUserWorkspace.customTemplates)
                ? (selectedUserWorkspace.customTemplates as Array<{ id?: string; name?: string }>)
                : [],
              templateSchemas:
                selectedUserWorkspace.templateSchemas &&
                typeof selectedUserWorkspace.templateSchemas === 'object' &&
                !Array.isArray(selectedUserWorkspace.templateSchemas)
                  ? (selectedUserWorkspace.templateSchemas as Record<string, unknown>)
                  : undefined,
            }}
            lowSpecMode={appearance.lowSpecMode}
            localDeviceId={localDeviceId}
            directPulling={directPullingKey === selectedUserWorkspace.userKey}
            banBusy={banBusy}
            isEn={isEn}
            hasPullToDevice={Boolean(onPullUserWorkspace)}
            onClose={() => setSelectedUserWorkspace(null)}
            onDirectPull={(k) => void handleDirectPullUser(k, true)}
            onPullToDevice={(ws) =>
              setPullConfirmTarget(ws as StoredUserWorkspaceClient)
            }
            onExportExcel={(k) => void handleExportUserExcel(k)}
            onBanUser={(ws) => openBanModal(ws as StoredUserWorkspaceClient)}
            onUnbanUser={(ws) =>
              void handleUnbanUser(ws as StoredUserWorkspaceClient)
            }
            onRequestDeleteReport={(payload) => setPendingReportDelete(payload)}
          />
        )}
      </AnimatePresence>

      {/* Pull Mode Choice Modal (Merge vs Replace) */}
      <AnimatePresence>
      {pullConfirmTarget && onPullUserWorkspace && (
        <motion.div
          key="pull-mode-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          data-testid="dashboard-pull-mode-modal"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4"
          onClick={() => setPullConfirmTarget(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-md rounded-2xl glass-surface p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {isEn ? 'Pull User Data to My Device' : 'سحب بيانات المستخدم إلى جهازي'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  {isEn ? 'User:' : 'المستخدم:'}{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {pullConfirmTarget.operatorName}
                  </strong>{' '}
                  ({pullConfirmTarget.reports?.length || 0} {isEn ? 'reports' : 'بلاغ'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPullConfirmTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label={isEn ? 'Cancel pull' : 'إلغاء السحب'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                data-testid="pull-mode-merge-btn"
                onClick={() => handleConfirmPullUser('merge')}
                className="w-full text-start rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 p-3.5 transition-colors space-y-1"
              >
                <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-emerald-800 dark:text-emerald-300">
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>{isEn ? 'Merge with my current data (recommended)' : 'دمج مع بياناتي الحالية (موصى به)'}</span>
                </div>
                <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80 leading-relaxed">
                  {isEn
                    ? "Adds this user's new reports and columns to your workspace without deleting any of your existing reports."
                    : 'يضيف بلاغات وأعمدة هذا المستخدم الجديدة إلى مساحة عملك دون حذف أي بلاغ موجود لديك.'}
                </p>
              </button>

              <button
                type="button"
                data-testid="pull-mode-replace-btn"
                onClick={() => handleConfirmPullUser('replace')}
                className="w-full text-start rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 p-3.5 transition-colors space-y-1"
              >
                <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-amber-800 dark:text-amber-300">
                  <Replace className="w-4 h-4 shrink-0" />
                  <span>{isEn ? "Replace my data with this user's data" : 'استبدال بياناتي ببيانات هذا المستخدم'}</span>
                </div>
                <p className="text-[11px] text-amber-700/90 dark:text-amber-300/80 leading-relaxed">
                  {isEn
                    ? `Makes your workspace exactly match this user's reports (${pullConfirmTarget.reports?.length || 0} reports).`
                    : `يجعل مساحة عملك مطابقة تماماً لبلاغات هذا المستخدم (${pullConfirmTarget.reports?.length || 0} بلاغ).`}
                </p>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Ban User Confirmation Modal */}
      <AnimatePresence>
      {banModalTarget && (
        <motion.div
          key="ban-user-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          data-testid="dashboard-ban-user-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4"
          onClick={() => {
            if (!banBusy) setBanModalTarget(null);
          }}
        >
          <motion.form
            onSubmit={handleConfirmBanUser}
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-md rounded-2xl glass-surface p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    {isEn ? 'Confirm Banning User / Device' : 'تأكيد حظر المستخدم / الجهاز'}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {banModalTarget.operatorName || (isEn ? 'general_user' : 'مستخدم_عام')} ({banModalTarget.deviceId})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={banBusy}
                onClick={() => setBanModalTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label={isEn ? 'Close ban dialog' : 'إغلاق نافذة الحظر'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isEn
                ? 'This device and user will immediately be blocked from sending actions or syncing the workspace with the server. You can unban them later at any time.'
                : 'سيتم منع هذا الجهاز والمستخدم من إرسال الحركات أو مزامنة مساحة العمل مع الخادم فوراً، مع إمكانية فك الحظر لاحقاً في أي وقت.'}
            </p>

            <div>
              <label
                htmlFor="ban-reason-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {isEn ? 'Ban reason (optional)' : 'سبب الحظر (اختياري)'}
              </label>
              <input
                id="ban-reason-input"
                data-testid="ban-reason-input"
                type="text"
                value={banReasonInput}
                onChange={(e) => setBanReasonInput(e.target.value)}
                placeholder={isEn ? 'e.g. Unauthorized account or end of work period' : 'مثال: حساب غير مصرح له أو انتهاء فترة العمل'}
                className="w-full min-h-[42px] rounded-xl glass-subtle px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10">
              <button
                type="button"
                disabled={banBusy}
                onClick={() => setBanModalTarget(null)}
                className="min-h-[40px] rounded-xl glass-subtle px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {isEn ? 'Cancel' : 'إلغاء'}
              </button>
              <button
                type="submit"
                disabled={banBusy}
                data-testid="confirm-ban-user-btn"
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
              >
                {banBusy ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Ban className="w-3.5 h-3.5" />
                )}
                <span>{isEn ? 'Confirm ban now' : 'تأكيد الحظر الآن'}</span>
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Bulk Delete Confirmation Modal */}
      <AnimatePresence>
      {bulkDeleteConfirmOpen && (
        <motion.div
          key="bulk-delete-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          data-testid="dashboard-bulk-delete-modal"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4"
          onClick={() => {
            if (!bulkBusy) setBulkDeleteConfirmOpen(false);
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-md rounded-2xl glass-surface p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    {isEn ? 'Confirm Bulk Delete of Actions' : 'تأكيد الحذف الجماعي للحركات'}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {isEn ? `Selected records: ${selectedEventsList.length} actions` : `عدد السجلات المحددة: ${selectedEventsList.length} حركة`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkDeleteConfirmOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label={isEn ? 'Close delete confirmation' : 'إغلاق تأكيد الحذف'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {isEn ? 'Are you sure you want to permanently delete ' : 'هل أنت متأكد من حذف '}
              <strong className="font-mono-num text-rose-600 dark:text-rose-400">
                {selectedEventsList.length}
              </strong>{' '}
              {isEn
                ? 'selected actions from the dashboard database? This cannot be undone.'
                : 'حركة محددة نهائياً من قاعدة لوحة التحكم؟ لا يمكن التراجع عن هذا الإجراء.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkDeleteConfirmOpen(false)}
                className="min-h-[40px] rounded-xl glass-subtle px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {isEn ? 'Cancel' : 'إلغاء'}
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                data-testid="dashboard-confirm-bulk-delete-btn"
                onClick={() => void handleConfirmBulkDelete()}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
              >
                {bulkBusy ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{isEn ? `Confirm delete (${selectedEventsList.length})` : `تأكيد حذف (${selectedEventsList.length})`}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Edit Shared Template Modal */}
      <AnimatePresence>
        {editingTemplate && editTemplateDraft && (
          <motion.div
            key="edit-tpl-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4"
            onClick={() => !savingTemplate && setEditingTemplate(null)}
          >
            <motion.form
              onSubmit={handleSaveTemplateEdit}
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="w-full max-w-md rounded-2xl glass-surface p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isEn ? 'Edit Shared Template' : 'تعديل القالب المشترك'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingTemplate(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold mb-1">{isEn ? 'Template name' : 'اسم القالب'}</label>
                  <input
                    type="text"
                    required
                    value={editTemplateDraft.name}
                    onChange={(e) =>
                      setEditTemplateDraft({ ...editTemplateDraft, name: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">{isEn ? 'Linked program name' : 'اسم البرنامج المرتبط'}</label>
                  <input
                    type="text"
                    value={editTemplateDraft.programName}
                    onChange={(e) =>
                      setEditTemplateDraft({ ...editTemplateDraft, programName: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">{isEn ? 'Description' : 'الوصف'}</label>
                  <textarea
                    rows={2}
                    value={editTemplateDraft.description}
                    onChange={(e) =>
                      setEditTemplateDraft({ ...editTemplateDraft, description: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs resize-none"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editTemplateDraft.isActive}
                    onChange={(e) =>
                      setEditTemplateDraft({ ...editTemplateDraft, isActive: e.target.checked })
                    }
                    className="w-4 h-4 rounded"
                  />
                  <span>{isEn ? 'Template is active and available for use' : 'القالب مفعل ومتاح للاستخدام'}</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingTemplate(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
                <button
                  type="submit"
                  disabled={savingTemplate}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
                >
                  {savingTemplate ? (isEn ? 'Saving...' : 'جاري الحفظ...') : isEn ? 'Save changes' : 'حفظ التعديلات'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Owner Two-Mode Report Delete Confirmation Modal */}
      <AnimatePresence>
        {pendingReportDelete && (
          <motion.div
            key="owner-report-del-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4"
            onClick={() => !deletingReportBusy && setPendingReportDelete(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="w-full max-w-md rounded-2xl glass-surface p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {pendingReportDelete.mode === 'dashboard_and_user'
                    ? isEn
                      ? 'Confirm deletion from dashboard and user device'
                      : 'تأكيد الحذف من الداش بورد وجهاز المستخدم'
                    : isEn
                    ? 'Confirm deletion from dashboard only'
                    : 'تأكيد الحذف من الداش بورد فقط'}
                </h3>
                <button
                  type="button"
                  disabled={deletingReportBusy}
                  onClick={() => setPendingReportDelete(null)}
                  className="p-1 rounded-lg text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {pendingReportDelete.mode === 'dashboard_and_user'
                  ? isEn
                    ? `Record (${pendingReportDelete.workOrder || pendingReportDelete.reportId}) will be deleted from the dashboard, and an immediate delete command will be sent to the user's device on the next sync.`
                    : `سيتم حذف السجل (${pendingReportDelete.workOrder || pendingReportDelete.reportId}) من لوحة التحكم، وإرسال أمر حذف فوري لجهاز المستخدم في المزامنة القادمة.`
                  : isEn
                  ? `Record (${pendingReportDelete.workOrder || pendingReportDelete.reportId}) will be deleted from the dashboard only and will not be deleted from the user's device.`
                  : `سيتم حذف السجل (${pendingReportDelete.workOrder || pendingReportDelete.reportId}) من الداش بورد فقط ولن يُحذف من جهاز المستخدم.`}
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={deletingReportBusy}
                  onClick={() => setPendingReportDelete(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
                <button
                  type="button"
                  disabled={deletingReportBusy}
                  onClick={() => void handleConfirmOwnerReportDelete()}
                  className={`px-4 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-50 ${
                    pendingReportDelete.mode === 'dashboard_and_user'
                      ? 'bg-rose-600 hover:bg-rose-500'
                      : 'bg-amber-600 hover:bg-amber-500'
                  }`}
                >
                  {deletingReportBusy ? (isEn ? 'Deleting...' : 'جاري التنفيذ...') : isEn ? 'Confirm delete' : 'تأكيد الحذف'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Post Edit Moderation Modal */}
      <AnimatePresence>
        {editingPostTarget && (
          <motion.div
            key="dashboard-edit-post-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[82] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl glass-surface border border-white/20 dark:border-white/10 p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isEn ? 'Edit Post' : 'تعديل البوست'} ({editingPostTarget.authorName || (isEn ? 'User' : 'مستخدم')})
                </h3>
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setEditingPostTarget(null)}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-200/50 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {isEn ? 'Post Title (Optional):' : 'عنوان البوست (اختياري):'}
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="dashboard-edit-post-pinned"
                      checked={editingPostPinned}
                      onChange={(e) => setEditingPostPinned(e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-sky-600"
                    />
                    <Pin className="w-3.5 h-3.5 text-sky-500" />
                    <span>{isEn ? 'Pin Post' : 'تثبيت البوست'}</span>
                  </label>
                </div>
                <input
                  type="text"
                  data-testid="dashboard-edit-post-title"
                  value={editingPostTitle}
                  onChange={(e) => setEditingPostTitle(e.target.value)}
                  maxLength={120}
                  placeholder={isEn ? 'Post title...' : 'عنوان البوست...'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <textarea
                rows={4}
                value={editingPostDraft}
                onChange={(e) => setEditingPostDraft(e.target.value)}
                data-testid="dashboard-edit-post-textarea"
                placeholder={isEn ? 'Post body text...' : 'نص البوست...'}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />

              {/* Image Add / Change / Remove Controls */}
              <div className="rounded-xl glass-subtle border border-slate-200/70 dark:border-slate-700/70 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {isEn ? 'Post Image Attachment' : 'صورة البوست المرفقة'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="dashboard-edit-post-image-btn"
                      disabled={editingPostCompressing || moderationBusy}
                      onClick={() => editPostImageInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                    >
                      {editingPostCompressing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {editingPostImage && !editingPostRemoveImage
                          ? isEn
                            ? 'Replace Image'
                            : 'تغيير الصورة'
                          : isEn
                          ? 'Add Image'
                          : 'إضافة صورة'}
                      </span>
                    </button>
                    {editingPostImage && !editingPostRemoveImage && (
                      <button
                        type="button"
                        data-testid="dashboard-edit-post-remove-image-btn"
                        disabled={moderationBusy}
                        onClick={() => {
                          setEditingPostImage(undefined);
                          setEditingPostRemoveImage(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Remove Image' : 'إزالة الصورة'}</span>
                      </button>
                    )}
                  </div>
                  <input
                    ref={editPostImageInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    data-testid="dashboard-edit-post-image-input"
                    className="hidden"
                    onChange={async (ev) => {
                      const file = ev.target.files?.[0];
                      ev.target.value = '';
                      if (!file) return;
                      setEditingPostCompressing(true);
                      try {
                        const dataUrl = await compressImageFileToDataUrl(file, {
                          maxSide: 960,
                          maxDataUrlLength: 230_000,
                        });
                        setEditingPostImage(dataUrl);
                        setEditingPostRemoveImage(false);
                      } catch (err) {
                        showToast('error', toProviderFacingError(err, isEn ? 'Could not compress the image.' : 'تعذر ضغط الصورة.', isEn));
                      } finally {
                        setEditingPostCompressing(false);
                      }
                    }}
                  />
                </div>

                {editingPostImage && !editingPostRemoveImage ? (
                  <img
                    src={editingPostImage}
                    alt={isEn ? 'Post image preview' : 'معاينة صورة البوست'}
                    data-testid="dashboard-edit-post-image-preview"
                    className="max-h-48 rounded-xl border border-slate-300 dark:border-slate-700 object-contain bg-slate-950/15"
                  />
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {editingPostRemoveImage
                      ? isEn
                        ? 'Current image will be removed when you save.'
                        : 'سيتم حذف الصورة الحالية عند حفظ التعديل.'
                      : isEn
                      ? 'No image attached to this post.'
                      : 'لا توجد صورة مرفقة حالياً — يمكنك إضافة صورة جديدة.'}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setEditingPostTarget(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
                <button
                  type="button"
                  disabled={
                    moderationBusy ||
                    editingPostCompressing ||
                    (!editingPostTitle.trim() &&
                      !editingPostDraft.trim() &&
                      !(editingPostImage && !editingPostRemoveImage))
                  }
                  data-testid="dashboard-edit-post-save-btn"
                  onClick={async () => {
                    if (!editingPostTarget) return;
                    const trimmedTitle = editingPostTitle.trim();
                    const trimmed = editingPostDraft.trim();
                    const hasFinalImage = Boolean(editingPostImage && !editingPostRemoveImage);
                    if (!trimmedTitle && !trimmed && !hasFinalImage) return;
                    setModerationBusy(true);
                    const payload: Record<string, unknown> = {
                      title: trimmedTitle,
                      text: trimmed,
                      isPinned: editingPostPinned,
                    };
                    if (editingPostRemoveImage) {
                      payload.removeImage = true;
                    } else if (editingPostImage && editingPostImage !== editingPostTarget.imageDataUrl) {
                      payload.imageDataUrl = editingPostImage;
                    }
                    const res = await patchJsonToBackendEndpoints<{ ok: boolean; post?: any; error?: string }>(
                      `/api/dashboard/posts/${editingPostTarget.id}`,
                      payload,
                      { headers: buildAuthHeaders(), timeoutMs: 20_000 }
                    );
                    setModerationBusy(false);
                    if (res.statusCode === 401) {
                      setEditingPostTarget(null);
                      resetAuthToLoginGuard(isEn ? 'Session expired. Verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
                      return;
                    }
                    if (res.ok) {
                      const updatedPost = res.data?.post;
                      setPosts((prev) =>
                        prev
                          .map((x) =>
                            x.id === editingPostTarget.id
                              ? updatedPost
                                ? { ...x, ...updatedPost }
                                : {
                                    ...x,
                                    title: trimmedTitle || undefined,
                                    text: trimmed,
                                    isPinned: editingPostPinned || undefined,
                                    imageDataUrl: editingPostRemoveImage ? undefined : editingPostImage,
                                  }
                              : x
                          )
                          .sort((a, b) => {
                            const ap = a.isPinned ? 1 : 0;
                            const bp = b.isPinned ? 1 : 0;
                            if (ap !== bp) return bp - ap;
                            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
                          })
                      );
                      if (editingPostTarget.id === WELCOME_PINNED_POST_ID) {
                        void rememberPinnedPostEdit({
                          id: editingPostTarget.id,
                          title: trimmedTitle,
                          text: trimmed,
                          imageDataUrl: editingPostRemoveImage ? undefined : editingPostImage,
                          authorName: updatedPost?.authorName || editingPostTarget.authorName,
                          isPinned: editingPostPinned,
                        });
                      }
                      setEditingPostTarget(null);
                      showToast('success', isEn ? 'Post and image changes saved successfully.' : 'تم حفظ تعديلات البوست والصورة بنجاح.');
                    } else {
                      showToast('error', res.error || (isEn ? 'Could not edit the post.' : 'تعذر تعديل البوست.'));
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {moderationBusy ? (isEn ? 'Saving...' : 'جاري الحفظ...') : isEn ? 'Save edit' : 'حفظ التعديل'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {confirmDeletePostTarget && (
          <motion.div
            key="dashboard-delete-post-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[82] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="w-full max-w-md rounded-2xl glass-surface border border-white/20 dark:border-white/10 p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-rose-700 dark:text-rose-300">
                  {isEn ? 'Confirm Permanent Post Deletion' : 'تأكيد حذف البوست نهائياً'}
                </h3>
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setConfirmDeletePostTarget(null)}
                  className="p-1 rounded-lg text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {isEn
                  ? `The post by "${confirmDeletePostTarget.operatorName || 'User'}" will be permanently deleted from the dashboard and from users' screens:`
                  : `سيتم حذف منشور «${confirmDeletePostTarget.operatorName || 'مستخدم'}» نهائياً من الداشبورد ومن شاشة المستخدمين:`}
                {confirmDeletePostTarget.preview ? ` «${confirmDeletePostTarget.preview}»` : ''}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setConfirmDeletePostTarget(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
                <button
                  type="button"
                  disabled={moderationBusy}
                  data-testid="dashboard-confirm-delete-post-btn"
                  onClick={async () => {
                    if (!confirmDeletePostTarget) return;
                    setModerationBusy(true);
                    const res = await deleteJsonFromBackendEndpoints<{ ok: boolean; error?: string }>(
                      `/api/dashboard/posts/${confirmDeletePostTarget.id}`,
                      { headers: buildAuthHeaders(), timeoutMs: 15_000 }
                    );
                    setModerationBusy(false);
                    if (res.statusCode === 401) {
                      setConfirmDeletePostTarget(null);
                      resetAuthToLoginGuard(isEn ? 'Session expired. Verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
                      return;
                    }
                    if (res.ok) {
                      if (confirmDeletePostTarget.id === WELCOME_PINNED_POST_ID) {
                        void rememberPinnedPostDeletion();
                      }
                      setPosts((prev) => prev.filter((x) => x.id !== confirmDeletePostTarget.id));
                      setConfirmDeletePostTarget(null);
                      showToast('success', isEn ? 'Post permanently deleted from both sides.' : 'تم الحذف النهائي للبوست من الطرفين بنجاح.');
                    } else {
                      showToast('error', res.error || (isEn ? 'Could not delete the post.' : 'تعذر حذف البوست.'));
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {moderationBusy ? (isEn ? 'Deleting...' : 'جاري الحذف...') : isEn ? 'Confirm permanent delete' : 'تأكيد الحذف النهائي'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {editingChatTarget && (
          <motion.div
            key="dashboard-edit-chat-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[82] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="w-full max-w-lg rounded-2xl glass-surface border border-white/20 dark:border-white/10 p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isEn ? 'Edit Chat Message' : 'تعديل رسالة الشات'} ({editingChatTarget.senderName || (isEn ? 'User' : 'مستخدم')})
                </h3>
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setEditingChatTarget(null)}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-200/50 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <textarea
                rows={4}
                value={editingChatDraft}
                onChange={(e) => setEditingChatDraft(e.target.value)}
                data-testid="dashboard-edit-chat-textarea"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setEditingChatTarget(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
                <button
                  type="button"
                  disabled={moderationBusy || !editingChatDraft.trim()}
                  data-testid="dashboard-edit-chat-save-btn"
                  onClick={async () => {
                    if (!editingChatTarget) return;
                    const trimmed = editingChatDraft.trim();
                    if (!trimmed) return;
                    setModerationBusy(true);
                    const res = await patchJsonToBackendEndpoints<{ ok: boolean; message?: any; error?: string }>(
                      `/api/dashboard/chats/${editingChatTarget.id}`,
                      { text: trimmed },
                      { headers: buildAuthHeaders(), timeoutMs: 15_000 }
                    );
                    setModerationBusy(false);
                    if (res.statusCode === 401) {
                      setEditingChatTarget(null);
                      resetAuthToLoginGuard(isEn ? 'Session expired. Verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
                      return;
                    }
                    if (res.ok) {
                      setChats((prev) =>
                        prev.map((x) => (x.id === editingChatTarget.id ? { ...x, text: trimmed } : x))
                      );
                      setEditingChatTarget(null);
                      showToast('success', isEn ? 'Chat message updated successfully.' : 'تم تعديل رسالة الشات بنجاح.');
                    } else {
                      showToast('error', res.error || (isEn ? 'Could not edit the message.' : 'تعذر تعديل الرسالة.'));
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {moderationBusy ? (isEn ? 'Saving...' : 'جاري الحفظ...') : isEn ? 'Save edit' : 'حفظ التعديل'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {confirmDeleteChatTarget && (
          <motion.div
            key="dashboard-delete-chat-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[82] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="w-full max-w-md rounded-2xl glass-surface border border-white/20 dark:border-white/10 p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-rose-700 dark:text-rose-300">
                  {isEn ? 'Hide Chat Message' : 'إخفاء رسالة الشات'}
                </h3>
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setConfirmDeleteChatTarget(null)}
                  className="p-1 rounded-lg text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {isEn
                  ? `Hide the message by "${confirmDeleteChatTarget.senderName || 'User'}" from participants? It will remain in the owner dashboard and can be restored.`
                  : `إخفاء رسالة «${confirmDeleteChatTarget.senderName || 'مستخدم'}» عن المشاركين؟ ستبقى في لوحة المالك ويمكن استعادتها.`}
                {confirmDeleteChatTarget.preview ? ` «${confirmDeleteChatTarget.preview}»` : ''}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setConfirmDeleteChatTarget(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
                <button
                  type="button"
                  disabled={moderationBusy}
                  data-testid="dashboard-confirm-delete-chat-btn"
                  onClick={async () => {
                    if (!confirmDeleteChatTarget) return;
                    setModerationBusy(true);
                    const res = await deleteJsonFromBackendEndpoints<{ ok: boolean; error?: string }>(
                      `/api/dashboard/chats/${confirmDeleteChatTarget.id}`,
                      { headers: buildAuthHeaders(), timeoutMs: 15_000 }
                    );
                    setModerationBusy(false);
                    if (res.statusCode === 401) {
                      setConfirmDeleteChatTarget(null);
                      resetAuthToLoginGuard(isEn ? 'Session expired. Verify via email.' : 'انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
                      return;
                    }
                    if (res.ok) {
                      setChats((prev) => prev.map((x) => x.id === confirmDeleteChatTarget.id
                        ? { ...x, hiddenForEveryoneAt: new Date().toISOString(), hiddenByKey: 'owner' }
                        : x));
                      setConfirmDeleteChatTarget(null);
                      showToast('success', isEn ? 'Message hidden and kept for recovery.' : 'أُخفيت الرسالة وبقيت محفوظة للاستعادة.');
                    } else {
                      showToast('error', res.error || (isEn ? 'Could not delete the message.' : 'تعذر حذف الرسالة.'));
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {moderationBusy ? (isEn ? 'Hiding...' : 'جاري الإخفاء...') : isEn ? 'Hide and keep recoverable' : 'إخفاء مع الاحتفاظ للاستعادة'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AppearanceModal
        isOpen={appearanceModalOpen}
        appearance={appearance}
        isDarkMode={appearanceDarkMode}
        onSelectPreset={(presetId) => selectPreset(presetId)}
        onUpdateAppearance={(patch) => updateAppearance(patch)}
        onToggleLightDark={() => toggleLightDark()}
        onReset={() => resetAppearance()}
        onClose={() => setAppearanceModalOpen(false)}
        onNotify={(msg) => showToast('success', msg)}
      />

      <AnimatePresence>
      {recoveryCodeReveal && (
        <motion.div
          key="recovery-code-reveal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="recovery-code-title"
          data-testid="recovery-code-dialog"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            className="w-full max-w-lg rounded-2xl border border-violet-200 dark:border-violet-900 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="recovery-code-title" className="text-base font-bold text-slate-900 dark:text-white">
                  {isEn ? 'Temporary account recovery code' : 'رمز استعادة الحساب المؤقت'}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {isEn
                    ? 'Deliver this code to the account owner manually. It is shown only now, works once, and expires at:'
                    : 'سلّم الرمز لصاحب الحساب يدوياً. يظهر الآن فقط، ويُستخدم مرة واحدة وينتهي في:'}
                  {' '}{new Date(recoveryCodeReveal.expiresAt).toLocaleString(dateLocale)}
                </p>
              </div>
              <button type="button" aria-label={isEn ? 'Close recovery code' : 'إغلاق رمز الاستعادة'} onClick={() => setRecoveryCodeReveal(null)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div dir="ltr" className="select-all break-all rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-center font-mono text-sm font-bold tracking-wide text-slate-900 dark:text-white" data-testid="recovery-code-value">
              {recoveryCodeReveal.code}
            </div>
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              {isEn ? 'Keep this code private; generating another code invalidates this one.' : 'احتفظ بالرمز سرياً؛ إنشاء رمز آخر يلغي هذا الرمز.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(recoveryCodeReveal.code).then(
                  () => showToast('success', isEn ? 'Recovery code copied.' : 'تم نسخ رمز الاستعادة.'),
                  () => showToast('error', isEn ? 'Could not copy the code.' : 'تعذر نسخ الرمز.')
                )}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-violet-700 px-3 py-2 text-xs font-bold text-white hover:bg-violet-600"
              >
                <Copy className="w-3.5 h-3.5" />
                {isEn ? 'Copy code' : 'نسخ الرمز'}
              </button>
              <button type="button" onClick={() => setRecoveryCodeReveal(null)} className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                {isEn ? 'Done' : 'تم'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      {toast && (
        <motion.div
          key="dashboard-live-toast"
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          transition={{ duration: 0.2 }}
          role="status"
          data-testid="dashboard-live-toast"
          className={`fixed bottom-5 left-5 z-[85] max-w-md flex items-center gap-2.5 rounded-xl border px-4 py-3 shadow-xl text-xs font-semibold backdrop-blur-md ${
            toast.type === 'success'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/95 dark:bg-emerald-950/95 text-emerald-900 dark:text-emerald-100'
              : toast.type === 'error'
              ? 'border-rose-300 dark:border-rose-800 bg-rose-50/95 dark:bg-rose-950/95 text-rose-900 dark:text-rose-100'
              : 'border-sky-300 dark:border-sky-800 bg-sky-50/95 dark:bg-sky-950/95 text-sky-900 dark:text-sky-100'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : toast.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
          ) : (
            <Activity className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400" />
          )}
          <span className="leading-relaxed">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label={isEn ? 'Dismiss notification' : 'إغلاق الإشعار'}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
};
