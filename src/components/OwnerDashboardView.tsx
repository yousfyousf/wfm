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
  Plus,
  MessageSquare,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CURRENT_APP_VERSION, loadOperatorProfile } from '../utils/operatorProfile';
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
import { FlameCharacter, type FlameCharacterState } from './FlameCharacter';
import { loadActivityLogs } from '../utils/activityLog';
import {
  flushSyncQueue,
  loadSyncQueue,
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
import { banDashboardUser, unbanDashboardUser } from '../utils/accessControl';
import {
  fetchOwnerDashboardTemplates,
  updateOwnerDashboardTemplate,
  deleteOwnerDashboardTemplate,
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
import {
  normalizeCustomColumnType,
  type CustomColumn,
  type ReportRecord,
} from '../utils/reportLogic';
import { useAppearance } from '../utils/appearance';
import { AppearanceModal, AppearanceTriggerButton } from './AppearanceModal';
import { BrandLogoIcon } from './BrandLogoIcon';
import {
  copyTextToClipboard,
  createTelemetryEventsCsvBlob,
  createTelemetryEventsExcelBlob,
  type TelemetryExportItem,
} from '../utils/bulkExport';
import { formatArabicRelativeTime } from '../utils/relativeTime';
import {
  censorProfanity,
  containsProfanity,
  getCustomProfanityRules,
  setCustomProfanityRules,
} from '../utils/profanityFilter';
import { useLanguage } from '../utils/i18n';
import {
  loadNotifSoundEnabled,
  playCommunityNotificationChime,
  saveNotifSoundEnabled,
} from '../utils/communityNotifications';

interface TelemetryEventItem {
  id?: string;
  eventId?: string;
  sqlRowId?: number;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  actionSummary: string;
  actionType: string;
  version: string;
  timestamp: string;
  workOrder?: string;
  reportId?: string;
  changes?: DashboardEventChange[];
  report?: DashboardReportSnapshot;
  metadata?: Record<string, string | number | boolean>;
  ownerNotes?: string;
  editedAt?: string;
}

interface EventEditDraft {
  operatorName: string;
  operatorPhone: string;
  actionType: string;
  workOrder: string;
  actionSummary: string;
  ownerNotes: string;
  contractor: string;
  reportType: string;
  location: string;
  reportIssue: string;
  assignmentIssue: string;
}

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

const OWNER_EMAIL = 'youssef.i.ahmed.dev@gmail.com';
const LEGACY_STORAGE_SESSION_KEY = 'balaghat_owner_session_token_v1';
const VERIFIED_SESSION_STORAGE_KEY = 'balaghat_owner_dashboard_session_v2';

function purgeLegacyClientSessionStorage(): void {
  if (typeof window === 'undefined') return;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      storage.removeItem(LEGACY_STORAGE_SESSION_KEY);
      storage.removeItem(VERIFIED_SESSION_STORAGE_KEY);
    } catch {
      // ignore storage access issues
    }
  }
}

type ActionCategory =
  | 'ALL'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'LOGIN'
  | 'EXPORT'
  | 'SETTINGS'
  | 'SECURITY';

function formatLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function parseDateTimeFilterMs(value: string, bound: 'from' | 'to'): number | null {
  const clean = value.trim();
  if (!clean) return null;
  if (clean.includes('T')) {
    const ms = new Date(clean).getTime();
    if (!Number.isFinite(ms)) return null;
    if (bound === 'to' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(clean)) {
      return ms + 59_999;
    }
    return ms;
  }
  const suffix = bound === 'from' ? 'T00:00:00' : 'T23:59:59.999';
  const ms = new Date(`${clean}${suffix}`).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** يحدد ما إذا كان المستخدم متصلاً بناءً على آخر مزامنة (خلال آخر 10 دقائق) */
function isUserOnline(lastSyncedAt: string): boolean {
  if (!lastSyncedAt) return false;
  const diffMinutes = (Date.now() - new Date(lastSyncedAt).getTime()) / 60_000;
  return diffMinutes <= 10;
}

function resolveActionCategory(actionType: string): Exclude<ActionCategory, 'ALL'> {
  const raw = (actionType || '').toLowerCase();
  if (raw.includes('ban') || raw.includes('unban')) return 'SECURITY';
  if (raw.includes('delete') || raw.includes('remove')) return 'DELETE';
  if (raw.includes('create') || raw === 'add' || raw.includes('report_add')) return 'CREATE';
  if (
    raw.includes('update') ||
    raw.includes('assignment') ||
    raw.includes('status')
  ) {
    return raw.includes('setting') ? 'SETTINGS' : 'UPDATE';
  }
  if (raw.includes('setting')) return 'SETTINGS';
  if (raw.includes('export') || raw.includes('import') || raw.includes('excel')) return 'EXPORT';
  if (raw.includes('login') || raw.includes('startup')) return 'LOGIN';
  return 'UPDATE';
}

function getActionCategoryMeta(actionType: string): {
  label: string;
  badgeClass: string;
} {
  const cat = resolveActionCategory(actionType);
  switch (cat) {
    case 'CREATE':
      return {
        label: 'إضافة بلاغ',
        badgeClass:
          'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      };
    case 'UPDATE':
      return {
        label: 'تعديل / متابعة',
        badgeClass:
          'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
      };
    case 'DELETE':
      return {
        label: 'حذف',
        badgeClass:
          'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
    case 'LOGIN':
      return {
        label: 'تسجيل دخول',
        badgeClass:
          'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
      };
    case 'EXPORT':
      return {
        label: 'استيراد / تصدير',
        badgeClass:
          'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'SETTINGS':
      return {
        label: 'تحديث إعدادات',
        badgeClass:
          'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
      };
    case 'SECURITY':
      return {
        label: 'حظر / فك حظر',
        badgeClass:
          'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
  }
}

function buildEditDraftFromEvent(ev: TelemetryEventItem): EventEditDraft {
  return {
    operatorName: ev.operatorName || '',
    operatorPhone: ev.operatorPhone || '',
    actionType: ev.actionType || 'UPDATE_REPORT',
    workOrder: ev.workOrder || ev.report?.workOrder || '',
    actionSummary: ev.actionSummary || '',
    ownerNotes: ev.ownerNotes || '',
    contractor: ev.report?.contractor || '',
    reportType: ev.report?.reportType || '',
    location: ev.report?.location || '',
    reportIssue: ev.report?.reportIssue || '',
    assignmentIssue: ev.report?.assignmentIssue || '',
  };
}

function resolveEventKeyId(ev: TelemetryEventItem): string {
  if (ev.id) return ev.id;
  if (ev.eventId) return ev.eventId;
  if (ev.sqlRowId) return `sql_${ev.sqlRowId}`;
  return '';
}

type DashboardSortOption = 'newest' | 'oldest' | 'action' | 'operator';

function toTelemetryExportItems(list: TelemetryEventItem[]): TelemetryExportItem[] {
  return list.map((ev) => ({
    id: resolveEventKeyId(ev) || ev.deviceId || 'event',
    deviceId: ev.deviceId,
    operatorName: ev.operatorName,
    operatorPhone: ev.operatorPhone,
    actionSummary: ev.actionSummary,
    actionType: ev.actionType,
    version: ev.version,
    timestamp: ev.timestamp,
    editedAt: ev.editedAt,
    ownerNotes: ev.ownerNotes,
    workOrder: ev.workOrder,
    report: ev.report,
  }));
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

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
  const { isRtl } = useLanguage();
  const [appearanceModalOpen, setAppearanceModalOpen] = useState<boolean>(false);
  const [notifSoundEnabled, setNotifSoundEnabled] = useState<boolean>(() =>
    loadNotifSoundEnabled()
  );
  const seenDashPostIdsRef = useRef<Set<string> | null>(null);
  const seenDashChatIdsRef = useRef<Set<string> | null>(null);

  // Authentication Guard: server-verified HttpOnly cookie + optional in-memory Bearer token for packaged apps.
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isCheckingSession, setIsCheckingSession] = useState<boolean>(true);

  // Login form state
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [loginMode, setLoginMode] = useState<'otp' | 'request'>('otp');
  const [reqName, setReqName] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqStatusInfo, setReqStatusInfo] = useState<{
    status: string;
    message: string;
  } | null>(null);
  const [joinRequests, setJoinRequests] = useState<
    Array<{
      id: string;
      name: string;
      phone: string;
      status: 'pending' | 'approved' | 'rejected';
      createdAt: string;
      reviewedAt?: string;
    }>
  >([]);
  const [joinRequestBusyId, setJoinRequestBusyId] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);

  // Dashboard navigation & live data state
  const [activeView, setActiveView] = useState<
    'events' | 'users' | 'templates' | 'analytics' | 'posts' | 'chats' | 'profanity' | 'requests'
  >('events');
  const [activeEventSubView, setActiveEventSubView] = useState<'all_events' | 'report_actions_table'>('all_events');
  const [events, setEvents] = useState<TelemetryEventItem[]>([]);
  const [totalActions, setTotalActions] = useState(0);
  const [uniqueDevices, setUniqueDevices] = useState(0);
  const [userWorkspaces, setUserWorkspaces] = useState<UserWorkspaceSummaryItem[]>([]);
  const [posts, setPosts] = useState<any[]>([]);
  const [chats, setChats] = useState<any[]>([]);

  const allAggregatedReports = useMemo(() => {
    const map = new Map<string, { id: string; contractor: string; monthYear: string }>();
    for (const ev of events) {
      if (ev.report && ev.report.id) {
        map.set(ev.report.id, {
          id: ev.report.id,
          contractor: ev.report.contractor || 'غير محدد',
          monthYear: ev.report.monthYear || new Date().toISOString().slice(0, 7),
        });
      }
    }
    return Array.from(map.values());
  }, [events]);

  const contractorChartData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of allAggregatedReports) {
      const c = r.contractor.trim() || 'غير محدد';
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [allAggregatedReports]);

  const monthlyChartData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of allAggregatedReports) {
      const m = r.monthYear.trim() || new Date().toISOString().slice(0, 7);
      counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allAggregatedReports]);
  const [userSearchFilter, setUserSearchFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'banned'>('all');
  const [userProgramFilter, setUserProgramFilter] = useState<string>('ALL');
  const [templates, setTemplates] = useState<OwnerManagedTemplate[]>([]);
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
  const [userModalSearch, setUserModalSearch] = useState('');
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
    operatorName?: string;
    text: string;
  } | null>(null);
  const [editingPostDraft, setEditingPostDraft] = useState('');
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
  const [profanityTestInput, setProfanityTestInput] = useState('');
  const [profanityBlockedWords, setProfanityBlockedWords] = useState<string[]>(
    () => getCustomProfanityRules().blockedWords
  );
  const [profanityAllowedWords, setProfanityAllowedWords] = useState<string[]>(
    () => getCustomProfanityRules().allowedWords
  );
  const [newBlockedWordInput, setNewBlockedWordInput] = useState('');
  const [newAllowedWordInput, setNewAllowedWordInput] = useState('');
  const [savingProfanityRules, setSavingProfanityRules] = useState(false);
  const [directPullingKey, setDirectPullingKey] = useState<string | null>(null);

  const fetchInFlightRef = useRef(false);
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

  // Purge any legacy client-side session tokens and verify server-managed HttpOnly cookie session on mount
  useEffect(() => {
    purgeLegacyClientSessionStorage();
    let cancelled = false;
    (async () => {
      try {
        const outcome = await getJsonFromBackendEndpoints<{
          ok?: boolean;
          authenticated?: boolean;
          email?: string;
          expiresAt?: number;
        }>('/api/dashboard/session', { timeoutMs: 8_000 });
        if (!cancelled && outcome.ok && outcome.data?.authenticated) {
          isAuthenticatedRef.current = true;
          setIsAuthenticated(true);
        }
      } catch {
        // stay on login guard if no active server cookie session
      } finally {
        if (!cancelled) {
          setIsCheckingSession(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldownSec]);

  // Request OTP
  const submitOtpRequest = async (cleanEmail: string) => {
    if (!cleanEmail) {
      setErrorMsg('يرجى كتابة البريد الإلكتروني الخاص بك.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const outcome = await postJsonToBackendEndpoints<{
        ok?: boolean;
        message?: string;
        error?: string;
      }>('/api/dashboard/request-otp', { email: cleanEmail }, { timeoutMs: 15_000 });

      if (!outcome.ok) {
        throw new Error(outcome.error || 'تعذر إرسال كود التحقق.');
      }

      setInfoMsg(
        outcome.data?.message ||
          'تم إرسال كود التحقق إلى بريدك الإلكتروني. يرجى مراجعة صندوق الوارد أو الرسائل غير المرغوب فيها.'
      );
      setStep('otp');
      setResendCooldownSec(45);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ غير متوقع أثناء إرسال الكود.');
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
    const cleanCode = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length < 6) {
      setErrorMsg('يرجى إدخال كود التحقق المكون من 6 أرقام.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);

    try {
      const outcome = await postJsonToBackendEndpoints<{
        ok?: boolean;
        sessionToken?: string;
        token?: string;
        error?: string;
      }>(
        '/api/dashboard/verify-otp',
        {
          email: emailInput.trim().toLowerCase(),
          code: cleanCode,
        },
        { timeoutMs: 15_000 }
      );

      const token = outcome.data?.sessionToken || outcome.data?.token || null;
      if (!outcome.ok) {
        throw new Error(outcome.error || 'كود التحقق غير صحيح أو انتهت صلاحيته.');
      }

      purgeLegacyClientSessionStorage();
      setOtpCode('');
      setInfoMsg(null);
      sessionTokenRef.current = token;
      isAuthenticatedRef.current = true;
      setSessionToken(token);
      setIsAuthenticated(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل التحقق من الكود.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitJoinRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = reqName.trim();
    const cleanPhone = reqPhone.trim();
    if (!cleanName || !cleanPhone) {
      setErrorMsg('يرجى إدخال الاسم ورقم التليفون بدقة.');
      return;
    }
    setReqBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setReqStatusInfo(null);
    try {
      const outcome = await postJsonToBackendEndpoints<{
        ok?: boolean;
        status?: string;
        message?: string;
        error?: string;
      }>(
        '/api/dashboard/join-requests',
        { name: cleanName, phone: cleanPhone },
        { timeoutMs: 15_000 }
      );
      if (!outcome.ok) {
        throw new Error(outcome.error || 'تعذر إرسال طلب الدخول.');
      }
      setReqStatusInfo({
        status: outcome.data?.status || 'pending',
        message:
          outcome.data?.message ||
          'تم إرسال طلب الدخول بنجاح. طلبك قيد المراجعة وعليه الانتظار لمدة 24 ساعة حتى اعتماد المالك.',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال طلب الدخول.');
    } finally {
      setReqBusy(false);
    }
  };

  const handleCheckJoinRequestStatus = async () => {
    const cleanPhone = reqPhone.trim();
    if (!cleanPhone) {
      setErrorMsg('أدخل رقم التليفون أولاً للتحقق من حالة الطلب.');
      return;
    }
    setReqBusy(true);
    setErrorMsg(null);
    try {
      const outcome = await postJsonToBackendEndpoints<{
        ok?: boolean;
        found?: boolean;
        status?: string;
        sessionToken?: string;
        message?: string;
        error?: string;
      }>('/api/dashboard/check-request-status', { phone: cleanPhone }, { timeoutMs: 15_000 });
      if (!outcome.ok) {
        throw new Error(outcome.error || 'تعذر فحص حالة الطلب.');
      }
      if (outcome.data?.status === 'approved' && outcome.data?.sessionToken) {
        sessionTokenRef.current = outcome.data.sessionToken;
        isAuthenticatedRef.current = true;
        setSessionToken(outcome.data.sessionToken);
        setIsAuthenticated(true);
        return;
      }
      setReqStatusInfo({
        status: outcome.data?.status || 'pending',
        message:
          outcome.data?.message ||
          'الطلب ما زال قيد المراجعة — يرجى الانتظار خلال نافذة الـ 24 ساعة.',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر التحقق من حالة الطلب.');
    } finally {
      setReqBusy(false);
    }
  };

  const buildAuthHeaders = (tokenOverride?: string | null): Record<string, string> | undefined => {
    const activeToken = tokenOverride !== undefined ? tokenOverride : sessionTokenRef.current;
    return activeToken ? { Authorization: `Bearer ${activeToken}` } : undefined;
  };

  const resetAuthToLoginGuard = (message: string) => {
    purgeLegacyClientSessionStorage();
    sessionTokenRef.current = null;
    isAuthenticatedRef.current = false;
    setSessionToken(null);
    setIsAuthenticated(false);
    setEvents([]);
    setUserWorkspaces([]);
    setSelectedUserWorkspace(null);
    setPullConfirmTarget(null);
    setBanModalTarget(null);
    setTotalActions(0);
    setUniqueDevices(0);
    setSelectedEvent(null);
    setStep('email');
    setErrorMsg(message);
  };

  // Flush pending syncQueue events then fetch live Dashboard data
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
            `تمت مزامنة وإرسال ${flushResult.flushedCount} حركة معلّقة للوحة التحكم الآن.`
          );
        }
      }

      const authHeaders = buildAuthHeaders(token);
      const [
        outcome,
        usersOutcome,
        templatesOutcome,
        postsOutcome,
        chatsOutcome,
        joinRequestsOutcome,
        profanityOutcome,
      ] = await Promise.all([
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          events?: TelemetryEventItem[];
          totalActionsCount?: number;
          uniqueDevicesCount?: number;
          error?: string;
        }>('/api/dashboard/data', {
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
          requests?: any[];
        }>('/api/dashboard/join-requests', {
          headers: authHeaders,
          timeoutMs: 15_000,
        }),
        getJsonFromBackendEndpoints<{
          ok?: boolean;
          blockedWords?: string[];
          allowedWords?: string[];
        }>('/api/dashboard/profanity-rules', {
          headers: authHeaders,
          timeoutMs: 15_000,
        }),
      ]);

      if (
        outcome.statusCode === 401 ||
        usersOutcome.statusCode === 401 ||
        templatesOutcome.statusCode === 401
      ) {
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }

      if (outcome.ok && outcome.data && Array.isArray(outcome.data.events)) {
        const nextEvents = outcome.data.events;
        setEvents(nextEvents);
        setTotalActions(outcome.data.totalActionsCount ?? nextEvents.length);
        setUniqueDevices(outcome.data.uniqueDevicesCount ?? 0);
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
        setTemplates(templatesOutcome.templates);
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
      if (joinRequestsOutcome?.ok && Array.isArray(joinRequestsOutcome.data?.requests)) {
        setJoinRequests(joinRequestsOutcome.data!.requests);
      }
      if (profanityOutcome?.ok && profanityOutcome.data) {
        const nextBlocked = Array.isArray(profanityOutcome.data.blockedWords)
          ? profanityOutcome.data.blockedWords
          : [];
        const nextAllowed = Array.isArray(profanityOutcome.data.allowedWords)
          ? profanityOutcome.data.allowedWords
          : [];
        setProfanityBlockedWords(nextBlocked);
        setProfanityAllowedWords(nextAllowed);
        setCustomProfanityRules({ blockedWords: nextBlocked, allowedWords: nextAllowed });
      }
    } catch (err) {
      if (!options?.silent) {
        setSyncStatusBanner('تعذر الوصول إلى الخادم مؤقتاً؛ جاري الاحتفاظ بالجلسة الحالية.');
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
      if (!isModalOpenRef.current) {
        void fetchDashboardData(sessionTokenRef.current, { silent: true, forceAuth: true });
      }
    }, 5000);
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
          operatorName: log.operatorName || profile.name || 'مشغل_محلي',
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
        setSyncStatusBanner(`تمت مزامنة ${pushed} حركة من سجل هذا الجهاز إلى لوحة التحكم.`);
        await fetchDashboardData(sessionToken, { forceAuth: true });
      } else {
        setSyncStatusBanner('تعذر رفع السجل المحلي حالياً، يرجى المحاولة لاحقاً.');
      }
    } finally {
      setIsPushingLocalLogs(false);
    }
  };

  const handleLogout = () => {
    const activeToken = sessionTokenRef.current;
    purgeLegacyClientSessionStorage();
    sessionTokenRef.current = null;
    isAuthenticatedRef.current = false;
    setSessionToken(null);
    setIsAuthenticated(false);
    setEvents([]);
    setUserWorkspaces([]);
    setSelectedUserWorkspace(null);
    setPullConfirmTarget(null);
    setBanModalTarget(null);
    setTotalActions(0);
    setUniqueDevices(0);
    setSelectedEvent(null);
    setIsEditMode(false);
    setEditDraft(null);
    setStep('email');
    setOtpCode('');
    setInfoMsg(null);
    setErrorMsg(null);
    void postJsonToBackendEndpoints(
      '/api/dashboard/logout',
      {},
      {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : undefined,
        timeoutMs: 8_000,
      }
    ).catch(() => undefined);
  };

  const availablePrograms = useMemo(() => {
    const set = new Set<string>();
    for (const u of userWorkspaces) {
      set.add((u.programName || '').trim() || 'نظام متابعة البلاغات');
    }
    return Array.from(set);
  }, [userWorkspaces]);

  const userCounts = useMemo(() => {
    let banned = 0;
    let active = 0;
    for (const u of userWorkspaces) {
      if (u.isBanned) banned += 1;
      else active += 1;
    }
    return { all: userWorkspaces.length, active, banned };
  }, [userWorkspaces]);

  const filteredUsers = useMemo(() => {
    const q = userSearchFilter.trim().toLowerCase();
    return userWorkspaces.filter((u) => {
      if (userStatusFilter === 'active' && u.isBanned) return false;
      if (userStatusFilter === 'banned' && !u.isBanned) return false;
      const prog = (u.programName || '').trim() || 'نظام متابعة البلاغات';
      if (userProgramFilter !== 'ALL' && prog !== userProgramFilter) return false;
      if (!q) return true;
      return (
        (u.operatorName || '').toLowerCase().includes(q) ||
        (u.operatorPhone || '').toLowerCase().includes(q) ||
        (u.deviceId || '').toLowerCase().includes(q) ||
        (u.userKey || '').toLowerCase().includes(q) ||
        prog.toLowerCase().includes(q)
      );
    });
  }, [userWorkspaces, userSearchFilter, userStatusFilter, userProgramFilter]);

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
        res.template.isActive ? `تم تفعيل القالب "${tpl.name}".` : `تم تعطيل القالب "${tpl.name}".`
      );
    } else {
      showToast('error', res.error || 'تعذر تحديث حالة القالب.');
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
        showToast('success', 'تم حفظ تعديلات القالب بنجاح.');
      } else {
        showToast('error', res.error || 'تعذر حفظ تعديلات القالب.');
      }
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleConfirmDeleteTemplate = async (tplId: string) => {
    const res = await deleteOwnerDashboardTemplate(tplId, buildAuthHeaders() || {});
    if (res.ok) {
      setTemplates((prev) => prev.filter((t) => t.id !== tplId));
      setConfirmDeleteTplId(null);
      showToast('success', 'تم حذف القالب من النظام.');
    } else {
      showToast('error', res.error || 'تعذر حذف القالب.');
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
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }

      if (!outcome.ok) {
        showToast('error', outcome.error || 'تعذر تنفيذ الحذف.');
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
          ? 'تم حذف السجل من الداش بورد وجدولة حذفه من جهاز المستخدم فوراً.'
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
          reason: banReasonInput.trim() || 'مخالفة سياسة التشغيل الميداني',
          deviceId: banModalTarget.deviceId,
          operatorName: banModalTarget.operatorName,
          operatorPhone: banModalTarget.operatorPhone,
        },
        buildAuthHeaders()
      );
      if (outcome.statusCode === 401) {
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }
      if (!outcome.ok) {
        setSyncStatusBanner(outcome.error || 'تعذر حظر المستخدم المحدد.');
        return;
      }
      const label = banModalTarget.operatorName || banModalTarget.deviceId;
      const reasonSaved = outcome.data?.ban?.reason || banReasonInput.trim() || 'حظر من المالك';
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
      setSyncStatusBanner(`تم حظر حساب/جهاز (${label}) وإيقاف مزامنته بنجاح.`);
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
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }
      if (!outcome.ok) {
        setSyncStatusBanner(outcome.error || 'تعذر فك الحظر عن المستخدم المحدد.');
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
      setSyncStatusBanner(`تم فك الحظر عن (${label}) واستعادة صلاحية المزامنة.`);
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
        setStep('email');
        setErrorMsg('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return null;
      }

      if (!outcome.ok || !outcome.data?.workspace) {
        setSyncStatusBanner(outcome.error || 'تعذر جلب بيانات المستخدم المحدد.');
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
    setUserModalSearch('');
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
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }
      if (!outcome.ok || !outcome.data?.workspace) {
        showToast('error', outcome.error || 'تعذر السحب المباشر لبيانات المستخدم.');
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
        setUserModalSearch('');
      }
      showToast('success', `تم السحب المباشر (${count} بلاغ) للمستخدم "${ws.operatorName || userKey}" بنجاح.`);
    } finally {
      setDirectPullingKey(null);
    }
  };

  const handleApproveJoinRequest = async (id: string) => {
    if (!isAuthenticated || joinRequestBusyId) return;
    setJoinRequestBusyId(id);
    try {
      const res = await postJsonToBackendEndpoints<{ ok?: boolean; request?: any; error?: string }>(
        `/api/dashboard/join-requests/${encodeURIComponent(id)}/approve`,
        {},
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (res.statusCode === 401) {
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
        return;
      }
      if (res.ok && res.data?.request) {
        setJoinRequests((prev) => prev.map((r) => (r.id === id ? res.data!.request : r)));
        showToast('success', 'تم اعتماد طلب الدخول بنجاح.');
      } else {
        showToast('error', res.error || 'تعذر اعتماد الطلب.');
      }
    } finally {
      setJoinRequestBusyId(null);
    }
  };

  const handleRejectJoinRequest = async (id: string) => {
    if (!isAuthenticated || joinRequestBusyId) return;
    setJoinRequestBusyId(id);
    try {
      const res = await postJsonToBackendEndpoints<{ ok?: boolean; request?: any; error?: string }>(
        `/api/dashboard/join-requests/${encodeURIComponent(id)}/reject`,
        {},
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (res.statusCode === 401) {
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
        return;
      }
      if (res.ok && res.data?.request) {
        setJoinRequests((prev) => prev.map((r) => (r.id === id ? res.data!.request : r)));
        showToast('info', 'تم رفض طلب الدخول.');
      } else {
        showToast('error', res.error || 'تعذر رفض الطلب.');
      }
    } finally {
      setJoinRequestBusyId(null);
    }
  };

  const handleSaveProfanityRules = async (nextBlocked: string[], nextAllowed: string[]) => {
    if (!isAuthenticated || savingProfanityRules) return;
    setSavingProfanityRules(true);
    try {
      const res = await putJsonToBackendEndpoints<{
        ok?: boolean;
        blockedWords?: string[];
        allowedWords?: string[];
        error?: string;
      }>(
        '/api/dashboard/profanity-rules',
        { blockedWords: nextBlocked, allowedWords: nextAllowed },
        { headers: buildAuthHeaders(), timeoutMs: 15_000 }
      );
      if (res.statusCode === 401) {
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
        return;
      }
      if (res.ok && res.data) {
        const updatedBlocked = Array.isArray(res.data.blockedWords) ? res.data.blockedWords : nextBlocked;
        const updatedAllowed = Array.isArray(res.data.allowedWords) ? res.data.allowedWords : nextAllowed;
        setProfanityBlockedWords(updatedBlocked);
        setProfanityAllowedWords(updatedAllowed);
        setCustomProfanityRules({ blockedWords: updatedBlocked, allowedWords: updatedAllowed });
        showToast('success', 'تم تحديث وحفظ قواعد الفلتر وتعميمها فوراً.');
      } else {
        showToast('error', res.error || 'تعذر حفظ قواعد الفلتر.');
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
        ? `تم سحب واستبدال بياناتك ببيانات المستخدم (${label}) — ${res.totalCount} بلاغ.`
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
        `تم تصدير ${ws.reports?.length || 0} بلاغ للمستخدم (${ws.operatorName}) إلى Excel.`
      );
    } catch (err) {
      setSyncStatusBanner(
        err instanceof Error ? err.message : 'تعذر تصدير ملف Excel للمستخدم.'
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
      workbook.creator = 'نظام متابعة البلاغات';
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
          views: [{ rightToLeft: true }],
        });

        const headers = [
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
        setSyncStatusBanner('لا توجد بيانات بلاغات مسجلة لأي من المستخدمين للتصدير.');
        return;
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const stamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(blob, `all_users_workspaces_export_${stamp}.xlsx`);
      setSyncStatusBanner(`تم تصدير بيانات ${exportedCount} مستخدم في ملف Excel شامل بنجاح.`);
    } catch (err) {
      setSyncStatusBanner(
        err instanceof Error ? err.message : 'تعذر تصدير بيانات المستخدمين دفعة واحدة.'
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
        setStep('email');
        setErrorMsg('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }
      if (!outcome.ok) {
        setSyncStatusBanner(outcome.error || 'تعذر حذف مساحة عمل المستخدم.');
        return;
      }
      setUserWorkspaces((prev) => prev.filter((u) => u.userKey !== userKey));
      if (selectedUserWorkspace?.userKey === userKey) {
        setSelectedUserWorkspace(null);
      }
      setConfirmDeleteUserKey(null);
      setSyncStatusBanner('تم حذف نسخة المستخدم من الخادم بنجاح.');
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
        setSyncStatusBanner('تم رفع أحدث بيانات وبلاغات هذا الجهاز إلى سجل المستخدمين.');
        await fetchDashboardData(sessionToken, { silent: true, forceAuth: true });
      } else {
        setSyncStatusBanner('تعذر رفع بيانات الجهاز حالياً، تأكد من الاتصال.');
      }
    } finally {
      setIsPushingSnapshot(false);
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
        const cmp = getActionCategoryMeta(a.actionType).label.localeCompare(
          getActionCategoryMeta(b.actionType).label,
          'ar'
        );
        if (cmp !== 0) return cmp;
      }
      if (sortBy === 'operator') {
        const cmp = (a.operatorName || '').localeCompare(b.operatorName || '', 'ar');
        if (cmp !== 0) return cmp;
      }
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });
  }, [events, searchFilter, typeFilter, dateFilterFrom, dateFilterTo, sortBy]);

  const hasActiveEventFilters = Boolean(
    searchFilter.trim() || typeFilter !== 'ALL' || dateFilterFrom || dateFilterTo || sortBy !== 'newest'
  );

  const handleClearEventFilters = () => {
    setSearchFilter('');
    setTypeFilter('ALL');
    setDateFilterFrom('');
    setDateFilterTo('');
    setSortBy('newest');
    showToast('info', 'تم مسح جميع الفلاتر وإعادة الترتيب للأحدث.');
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
      showToast('success', `تم نسخ ${label} بنجاح.`);
    } else {
      showToast('error', `تعذر نسخ ${label} إلى الحافظة.`);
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
        toTelemetryExportItems(selectedEventsList)
      );
      const stamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(
        blob,
        `owner_selected_events_${selectedEventsList.length}_${stamp}.xlsx`
      );
      showToast(
        'success',
        `تم تصدير ${selectedEventsList.length} حركة محددة إلى ملف Excel بنجاح.`
      );
    } catch {
      showToast('error', 'تعذر تصدير الحركات المحددة إلى ملف Excel.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkExportSelectedCsv = () => {
    if (selectedEventsList.length === 0) return;
    const blob = createTelemetryEventsCsvBlob(toTelemetryExportItems(selectedEventsList));
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      blob,
      `owner_selected_events_${selectedEventsList.length}_${stamp}.csv`
    );
    showToast(
      'success',
      `تم تصدير ${selectedEventsList.length} حركة محددة إلى ملف CSV بنجاح.`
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
        resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }

      if (!outcome.ok) {
        throw new Error(outcome.error || 'تعذر حذف الحركات المحددة.');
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
      showToast('success', `تم حذف ${countLabel} حركة محددة من لوحة التحكم بنجاح.`);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'تعذر تنفيذ الحذف الجماعي للحركات.'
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
      setModalFeedback({ type: 'error', text: 'لا يوجد معرّف صالح لهذا السجل.' });
      return;
    }
    if (!editDraft.actionSummary.trim()) {
      setModalFeedback({ type: 'error', text: 'يرجى كتابة وصف أو ملخص الإجراء.' });
      return;
    }

    setModalBusy(true);
    setModalFeedback(null);

    try {
      const payload = {
        operatorName: editDraft.operatorName.trim() || 'مستخدم_عام',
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
        setStep('email');
        setErrorMsg('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }

      if (!outcome.ok || !outcome.data?.event) {
        throw new Error(outcome.error || 'تعذر حفظ التعديلات على الحركة.');
      }

      const updatedEv = outcome.data.event;
      setEvents((prev) =>
        prev.map((item) => (resolveEventKeyId(item) === targetId ? updatedEv : item))
      );
      setSelectedEvent(updatedEv);
      setEditDraft(buildEditDraftFromEvent(updatedEv));
      setIsEditMode(false);
      setModalFeedback({ type: 'success', text: 'تم حفظ التعديلات بنجاح وتحديث السجل.' });
      setSyncStatusBanner('تم حفظ التعديلات على الحركة المحددة بنجاح.');
    } catch (err) {
      setModalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'فشل حفظ التعديلات.',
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
        setStep('email');
        setErrorMsg('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني لإعادة ربط الجلسة.');
        return;
      }

      if (!outcome.ok) {
        throw new Error(outcome.error || 'تعذر حذف السجل المطلوب.');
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
      setSyncStatusBanner('تم حذف الحركة من لوحة التحكم بنجاح.');
    } catch (err) {
      setModalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'فشل حذف الحركة.',
      });
    } finally {
      setModalBusy(false);
    }
  };

  const handleExportExcel = async () => {
    if (filteredEvents.length === 0 || isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      const blob = await exportDashboardEventsToExcelBlob(filteredEvents);
      triggerBlobDownload(
        blob,
        `owner_dashboard_actions_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      setSyncStatusBanner(`تم تصدير ${filteredEvents.length} حركة إلى ملف Excel (.xlsx) بنجاح.`);
    } catch (err) {
      setSyncStatusBanner(
        err instanceof Error ? err.message : 'تعذر إنشاء ملف Excel المطلوب.'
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
      const blob = await exportSingleDashboardEventToExcelBlob(ev);
      const wo = (ev.workOrder || ev.report?.workOrder || '').replace(/[^\w\u0600-\u06FF-]/g, '_');
      const stamp = new Date(ev.timestamp).toISOString().slice(0, 10);
      triggerBlobDownload(
        blob,
        `action_details_${wo || 'event'}_${stamp}.xlsx`
      );
      setSyncStatusBanner(
        `تم تصدير تفاصيل الحركة${wo ? ` (${wo})` : ''} إلى ملف Excel (.xlsx) بنجاح.`
      );
    } catch (err) {
      setModalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تصدير ملف Excel للحركة.',
      });
    } finally {
      setExportingEventKey(null);
    }
  };

  const handleExportCsv = () => {
    if (filteredEvents.length === 0) return;
    const headers = [
      'اسم المشغل',
      'رقم الجوال',
      'الإجراء',
      'أمر العمل',
      'التفاصيل',
      'ملاحظات المالك',
      'الجهاز',
      'الإصدار',
      'الوقت',
    ];
    const rows = filteredEvents.map((ev) => [
      neutralizeCsvCell(ev.operatorName || 'مستخدم عام'),
      neutralizeCsvCell(ev.operatorPhone || ''),
      neutralizeCsvCell(getActionCategoryMeta(ev.actionType).label),
      neutralizeCsvCell(ev.workOrder || ev.report?.workOrder || ''),
      neutralizeCsvCell(ev.actionSummary),
      neutralizeCsvCell(ev.ownerNotes || ''),
      neutralizeCsvCell(ev.deviceId),
      neutralizeCsvCell(ev.version || CURRENT_APP_VERSION),
      neutralizeCsvCell(new Date(ev.timestamp).toLocaleString('ar-SA')),
    ]);
    const csvContent =
      '\uFEFF' + [headers.map(neutralizeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(
      blob,
      `owner_dashboard_events_${new Date().toISOString().slice(0, 10)}.csv`
    );
    setSyncStatusBanner(`تم تصدير ${filteredEvents.length} حركة إلى ملف CSV بنجاح.`);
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
              جارِ التحقق من الجلسة النشطة...
            </p>
          </motion.div>
        </div>
      </MotionConfig>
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
              <span>دخول المالك المحمي</span>
            </span>

            <div className="flex items-center gap-1.5">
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
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>البرنامج الرئيسي</span>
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
            لوحة المتابعة والتحكم المركزية
          </h1>

          {/* Mode Toggle: Owner OTP vs User Join Request */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 mb-4">
            <button
              type="button"
              data-testid="login-mode-otp-btn"
              onClick={() => {
                setLoginMode('otp');
                setErrorMsg(null);
              }}
              className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                loginMode === 'otp'
                  ? 'bg-[#1E3A5F] text-white shadow-xs dark:bg-emerald-600'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              دخول المالك (OTP)
            </button>
            <button
              type="button"
              data-testid="login-mode-request-btn"
              onClick={() => {
                setLoginMode('request');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                loginMode === 'request'
                  ? 'bg-[#1E3A5F] text-white shadow-xs dark:bg-emerald-600'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              طلب دخول (الاسم والتليفون)
            </button>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 text-center mb-4 leading-relaxed">
            {loginMode === 'otp'
              ? 'التحقق عبر البريد الإلكتروني مطلوب قبل عرض أي بيانات أو حركات. أدخل البريد المعتمد لإرسال كود التفعيل (OTP).'
              : 'أدخل الاسم ورقم التليفون لتقديم طلب صلاحية الدخول؛ يراجع المالك الطلب خلال مدة أقصاها 24 ساعة.'}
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

          {loginMode === 'request' ? (
            <form onSubmit={handleSubmitJoinRequest} className="space-y-3.5" data-testid="dashboard-join-request-form">
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 leading-relaxed">
                تنبيه المراجعة: بعد إرسال الطلب يُرجى الانتظار حتى مراجعة المالك والموافقة خلال 24 ساعة.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  الاسم الكامل *
                </label>
                <input
                  type="text"
                  required
                  data-testid="join-request-name-input"
                  value={reqName}
                  onChange={(e) => setReqName(e.target.value)}
                  placeholder="مثال: أحمد محمد"
                  className="w-full min-h-[42px] rounded-xl glass-subtle px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  رقم التليفون *
                </label>
                <input
                  type="tel"
                  required
                  dir="ltr"
                  data-testid="join-request-phone-input"
                  value={reqPhone}
                  onChange={(e) => setReqPhone(e.target.value)}
                  placeholder="05xxxxxxxx"
                  className="w-full min-h-[42px] rounded-xl glass-subtle px-3 py-2 text-xs text-left font-mono text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {reqStatusInfo && (
                <div
                  data-testid="join-request-status-banner"
                  className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                    reqStatusInfo.status === 'rejected'
                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  }`}
                >
                  {reqStatusInfo.message}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="submit"
                  disabled={reqBusy}
                  data-testid="join-request-submit-btn"
                  className="accent-btn flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl text-white font-bold px-4 py-2 text-xs disabled:opacity-50 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{reqBusy ? 'جاري الإرسال...' : 'إرسال طلب الدخول'}</span>
                </button>
                <button
                  type="button"
                  disabled={reqBusy}
                  data-testid="join-request-check-btn"
                  onClick={() => void handleCheckJoinRequestStatus()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl glass-subtle px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reqBusy ? 'animate-spin' : ''}`} />
                  <span>تحقق من الحالة</span>
                </button>
              </div>
            </form>
          ) : step === 'email' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label
                  htmlFor="owner-dashboard-email"
                  className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  البريد الإلكتروني للمالك
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-slate-400">
                    <Mail className="w-4 h-4" />
                  </span>
                  <input
                    id="owner-dashboard-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    dir="ltr"
                    value={emailInput}
                    onChange={(e) => {
                      setEmailInput(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="name@example.com"
                    className="w-full min-h-[44px] rounded-xl glass-subtle pr-10 pl-3.5 py-2.5 text-base sm:text-sm text-left text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="accent-btn w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl active:scale-[0.99] text-white font-bold px-4 py-2.5 text-sm transition-all disabled:opacity-50 shadow-md"
              >
                {busy ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
                <span>إرسال كود التحقق (OTP)</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 glass-subtle p-3 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <span className="truncate font-mono text-xs" dir="ltr">
                  {emailInput.trim().toLowerCase()}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline py-1 px-2"
                >
                  تغيير البريد
                </button>
              </div>

              <div>
                <label
                  htmlFor="owner-dashboard-otp"
                  className="block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  كود التحقق المكون من 6 أرقام
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-slate-400">
                    <KeyRound className="w-4 h-4" />
                  </span>
                  <input
                    id="owner-dashboard-otp"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    dir="ltr"
                    value={otpCode}
                    onChange={(e) => {
                      setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="••••••"
                    className="w-full min-h-[48px] rounded-xl glass-subtle pr-10 pl-4 py-2.5 text-lg font-mono tabular-nums tracking-[0.3em] text-center text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="submit"
                  disabled={busy}
                  className="accent-btn flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl active:scale-[0.99] text-white font-bold px-4 py-2.5 text-sm transition-all disabled:opacity-50"
                >
                  {busy ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>تحقق وفتح الداشبورد</span>
                </button>
                <button
                  type="button"
                  disabled={busy || resendCooldownSec > 0}
                  onClick={() => void submitOtpRequest(emailInput.trim().toLowerCase())}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl glass-subtle px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-colors disabled:opacity-50"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>
                    {resendCooldownSec > 0
                      ? `إعادة الإرسال (${resendCooldownSec}ث)`
                      : 'إعادة إرسال الكود'}
                  </span>
                </button>
              </div>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-slate-200/70 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-mono font-semibold" data-testid="dashboard-login-version">v{CURRENT_APP_VERSION}</span>
            <span>نظام متابعة البلاغات · جلسة محمية</span>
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
    { key: 'ALL', label: 'الكل' },
    { key: 'CREATE', label: 'إضافة' },
    { key: 'UPDATE', label: 'تعديل' },
    { key: 'DELETE', label: 'حذف' },
    { key: 'EXPORT', label: 'تصدير / استيراد' },
    { key: 'LOGIN', label: 'دخول' },
    { key: 'SETTINGS', label: 'إعدادات' },
    { key: 'SECURITY', label: 'حظر / فك حظر' },
  ];

  // Authenticated Dashboard View (strictly mobile + APK responsive)
  return (
    <MotionConfig reducedMotion="user">
    <div
      className="min-h-dvh app-ambient-canvas app-window-enter text-slate-900 dark:text-slate-100 px-3 py-4 sm:p-6 lg:p-8 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-x-hidden transition-colors"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6">
        {/* Top Navbar */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 glass-surface rounded-2xl p-4 sm:px-6 sm:py-4">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="flex items-center gap-2">
              <BrandLogoIcon
                iconId={appearance.brandIcon}
                accentColor={appearance.accentColor}
                size="md"
              />
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl glass-subtle border border-emerald-500/25 shadow-sm" title="الشخصية التفاعلية «وميض» نشطة">
                <FlameCharacter
                  archetype="wameed"
                  state="idle"
                  size={36}
                  lowSpecMode={appearance.lowSpecMode}
                />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                  لوحة التحكم والمتابعة المركزية
                </h1>
                <span
                  data-testid="dashboard-header-version"
                  className="rounded-md glass-subtle px-2 py-0.5 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 shrink-0"
                >
                  v{CURRENT_APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate mt-0.5">
                المالك المعتمد:{' '}
                <span className="font-mono text-slate-800 dark:text-slate-300" dir="ltr">
                  {OWNER_EMAIL}
                </span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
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
              title={notifSoundEnabled ? 'صوت إشعارات المجتمع: مُفعّل' : 'صوت إشعارات المجتمع: صامت'}
              className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl glass-subtle px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                notifSoundEnabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-400'
              }`}
            >
              {notifSoundEnabled ? <Volume2 className="w-4 h-4 shrink-0" /> : <VolumeX className="w-4 h-4 shrink-0" />}
              <span>{notifSoundEnabled ? 'الصوت مُفعّل' : 'صامت'}</span>
            </button>

            <AppearanceTriggerButton
              appearance={appearance}
              onClick={() => setAppearanceModalOpen(true)}
              testId="dashboard-appearance-btn"
            />

            <button
              type="button"
              onClick={() => void fetchDashboardData(sessionToken)}
              disabled={isLoadingData}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl glass-subtle px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:opacity-90 transition-colors"
              title="مزامنة الصف المحلي وتحديث البيانات لحظياً"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${
                  isLoadingData ? 'animate-spin text-emerald-500' : ''
                }`}
              />
              <span>مزامنة وتحديث</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={filteredEvents.length === 0 || isExportingExcel}
              data-testid="dashboard-export-excel"
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-bold shadow-sm transition-colors disabled:opacity-45"
              title="تصدير الحركات المعروضة إلى ملف إكسل منسق (.xlsx)"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>
                {isExportingExcel
                  ? 'جاري التصدير...'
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
                title="مزامنة الإجراءات المسجلة محلياً على هذا الجهاز إلى الداشبورد"
              >
                <UploadCloud className="w-4 h-4 shrink-0" />
                <span>جلب السجل المحلي ({unsyncedLocalLogs.length})</span>
              </button>
            )}

            {onBackToApp && (
              <button
                type="button"
                onClick={onBackToApp}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-300 dark:border-sky-800/60 bg-sky-50/80 dark:bg-sky-950/40 px-3 py-2 text-xs font-semibold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>البرنامج الرئيسي</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors"
              title="تسجيل الخروج من لوحة التحكم"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>خروج</span>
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
              aria-label="إغلاق الإشعار"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-2xl glass-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                الأجهزة المتصلة
              </span>
              <Smartphone className="w-4 h-4 text-emerald-500 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {uniqueDevices}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate">
              أجهزة ميدانية نشطة
            </div>
          </div>

          <div className="rounded-2xl glass-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                إجمالي الحركات
              </span>
              <Activity className="w-4 h-4 text-sky-500 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {totalActions}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate">
              إضافات وتعديلات وحذف
            </div>
          </div>

          <div className="rounded-2xl glass-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                حالة القاعدة المركزية
              </span>
              <Database className="w-4 h-4 text-indigo-500 shrink-0" />
            </div>
            <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="truncate">متصل ومستقر</span>
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate">
              تحديث تلقائي كل 5 ثوانٍ
            </div>
          </div>

          <div className="rounded-2xl glass-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                إصدار النظام
              </span>
              <Shield className="w-4 h-4 text-amber-500 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-300">
              v{CURRENT_APP_VERSION}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate font-mono tabular-nums">
              {lastUpdated ? lastUpdated.toLocaleTimeString('ar-SA') : 'الآن'}
            </div>
          </div>
        </div>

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
            <span>سجل الحركات والإجراءات</span>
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
            <span>بيانات المستخدمين (سحب حسب اليوزر)</span>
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
            <span>القوالب</span>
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
            <span>التحليلات والرسوم البيانية</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {allAggregatedReports.length}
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
            <span>إدارة البوستات</span>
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
            <span>إدارة الشاتات</span>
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
            <span>فلتر الألفاظ المسيئة</span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[10px] font-mono text-emerald-400">
              نشط
            </span>
          </button>

          <button
            type="button"
            data-testid="dashboard-tab-requests"
            onClick={() => setActiveView('requests')}
            className={`min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeView === 'requests'
                ? 'bg-[#1E3A5F] text-white dark:bg-emerald-600 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
            }`}
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            <span>طلبات الدخول</span>
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono tabular-nums">
              {joinRequests.filter((r) => r.status === 'pending').length}
            </span>
          </button>
        </div>

        {activeView === 'requests' ? (
          <section data-testid="dashboard-requests-section" className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UserPlus className="w-4.5 h-4.5 text-sky-500" />
                  <span>طلبات دخول المستخدمين بالاسم ورقم التليفون (مراجعة حتى 24 ساعة)</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  يمكنك قبول أو رفض أي طلب دخول قيد الانتظار ليتمكن صاحبه من الدخول عند فحص الحالة.
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300">
                الإجمالي: {joinRequests.length} | قيد الانتظار: {joinRequests.filter((r) => r.status === 'pending').length}
              </span>
            </div>

            {joinRequests.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-8 text-center">لا توجد طلبات دخول مسجلة حالياً.</p>
            ) : (
              <div className="space-y-2.5">
                {joinRequests.map((reqItem) => (
                  <div
                    key={reqItem.id}
                    data-testid={`join-request-row-${reqItem.id}`}
                    className="glass-subtle rounded-xl p-3.5 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{reqItem.name}</span>
                        <span className="font-mono text-xs text-sky-700 dark:text-sky-300" dir="ltr">
                          {reqItem.phone}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            reqItem.status === 'approved'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : reqItem.status === 'rejected'
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {reqItem.status === 'approved'
                            ? 'مقبول'
                            : reqItem.status === 'rejected'
                            ? 'مرفوض'
                            : 'قيد المراجعة (24س)'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        تاريخ الطلب: {new Date(reqItem.createdAt).toLocaleString('ar-SA')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={joinRequestBusyId === reqItem.id || reqItem.status === 'approved'}
                        data-testid={`approve-join-request-${reqItem.id}`}
                        onClick={() => void handleApproveJoinRequest(reqItem.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
                      >
                        موافقة
                      </button>
                      <button
                        type="button"
                        disabled={joinRequestBusyId === reqItem.id || reqItem.status === 'rejected'}
                        data-testid={`reject-join-request-${reqItem.id}`}
                        onClick={() => void handleRejectJoinRequest(reqItem.id)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
                      >
                        رفض
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : activeView === 'posts' ? (
          <section data-testid="dashboard-posts-section" className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Layers className="w-4.5 h-4.5 text-sky-500" />
                  <span>إدارة ومراجعة بوستات المستخدمين (عرض، تعديل، وحذف من الطرفين)</span>
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  أي تعديل أو حذف هنا يحدّث البوست في الداشبورد ويسري على أجهزة جميع المستخدمين في المزامنة.
                </p>
              </div>
              <input
                type="text"
                value={postSearchFilter}
                onChange={(e) => setPostSearchFilter(e.target.value)}
                placeholder="بحث داخل البوستات..."
                className="sm:w-64 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="space-y-3">
              {(() => {
                const pq = postSearchFilter.trim().toLowerCase();
                const visiblePosts = posts.filter((p) => {
                  if (!pq) return true;
                  return (
                    (p.text || '').toLowerCase().includes(pq) ||
                    (p.operatorName || '').toLowerCase().includes(pq) ||
                    (p.operatorPhone || '').toLowerCase().includes(pq)
                  );
                });
                return visiblePosts.length > 0 ? (
                  visiblePosts.map((p) => (
                    <div key={p.id} className="glass-subtle rounded-xl p-4 space-y-2 border border-slate-200 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-bold text-slate-800 dark:text-slate-200">{p.operatorName || 'مستخدم'} ({p.operatorPhone || 'بدون هاتف'})</span>
                        <span className="font-mono">{new Date(p.createdAt).toLocaleString('ar-SA')}</span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap">{p.text}</p>
                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                        <button
                          type="button"
                          data-testid={`dashboard-edit-post-${p.id}`}
                          onClick={() => {
                            setEditingPostTarget({
                              id: p.id,
                              operatorName: p.operatorName,
                              text: p.text || '',
                            });
                            setEditingPostDraft(p.text || '');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 text-xs font-semibold hover:bg-sky-500/25 cursor-pointer"
                        >
                          تعديل البوست
                        </button>
                        <button
                          type="button"
                          data-testid={`dashboard-delete-post-${p.id}`}
                          onClick={() => {
                            setConfirmDeletePostTarget({
                              id: p.id,
                              operatorName: p.operatorName,
                              preview: (p.text || '').slice(0, 120),
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/25 cursor-pointer"
                        >
                          حذف نهائي بالكامل (من الطرفين)
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500 italic py-6 text-center">لا توجد بوستات مطابقة للبحث حالياً.</p>
                );
              })()}
            </div>
          </section>
        ) : activeView === 'chats' ? (
          <section data-testid="dashboard-chats-section" className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-4.5 h-4.5 text-emerald-500" />
                  <span>رؤية وإدارة شاتات ومحادثات الناس (عرض، تعديل، وحذف)</span>
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  متابعة شاتات المستخدمين المباشرة مع إمكانية تعديل نص الرسالة أو حذفها نهائياً.
                </p>
              </div>
              <input
                type="text"
                value={chatSearchFilter}
                onChange={(e) => setChatSearchFilter(e.target.value)}
                placeholder="بحث بالمرسل أو المستلم أو نص الرسالة..."
                className="sm:w-64 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="space-y-3">
              {(() => {
                const cq = chatSearchFilter.trim().toLowerCase();
                const visibleChats = chats.filter((m) => {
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
                        <span className="font-mono">{new Date(m.createdAt).toLocaleString('ar-SA')}</span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap">{m.text}</p>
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
                          تعديل الرسالة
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
                          حذف الرسالة نهائياً
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500 italic py-6 text-center">لا توجد رسائل شات مطابقة للبحث حالياً.</p>
                );
              })()}
            </div>
          </section>
        ) : activeView === 'profanity' ? (
          <section data-testid="dashboard-profanity-section" className="rounded-2xl glass-surface p-4 sm:p-6 space-y-4">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-4.5 h-4.5 text-amber-500" />
              <span>إدارة وتخصيص فلتر الألفاظ المسيئة والنابية</span>
            </h2>
            <div className="glass-subtle rounded-xl p-4 space-y-4 text-xs text-slate-700 dark:text-slate-300">
              <p className="leading-relaxed">
                فلتر الألفاظ يعمل تلقائياً على مستوى الخادم والعميل، ويمكنك هنا إضافة كلمات محظورة جديدة أو استثناء كلمات مسموحة تُطبق فوراً على البوستات والشاتات.
              </p>

              {/* Editable Blocked & Allowed Word Rules */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-white/75 dark:bg-slate-900/75 border border-rose-300/60 dark:border-rose-800/60 space-y-2.5">
                  <div className="font-bold text-rose-700 dark:text-rose-300">
                    الكلمات المحظورة المخصصة ({profanityBlockedWords.length})
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newBlockedWordInput}
                      onChange={(e) => setNewBlockedWordInput(e.target.value)}
                      data-testid="profanity-add-blocked-input"
                      placeholder="أضف كلمة لحظـرها فوراً..."
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={savingProfanityRules || !newBlockedWordInput.trim()}
                      data-testid="profanity-add-blocked-btn"
                      onClick={() => {
                        const word = newBlockedWordInput.trim();
                        if (!word) return;
                        const nextBlocked = Array.from(new Set([...profanityBlockedWords, word]));
                        setNewBlockedWordInput('');
                        void handleSaveProfanityRules(nextBlocked, profanityAllowedWords);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-45 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>حظر</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {profanityBlockedWords.length === 0 ? (
                      <span className="text-[11px] text-slate-400">لا توجد كلمات إضافية حالياً (القائمة الافتراضية مفعّلة)</span>
                    ) : (
                      profanityBlockedWords.map((word) => (
                        <span
                          key={word}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[11px] font-semibold"
                        >
                          <span>{word}</span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSaveProfanityRules(
                                profanityBlockedWords.filter((w) => w !== word),
                                profanityAllowedWords
                              )
                            }
                            aria-label={`إزالة ${word}`}
                            className="hover:text-rose-900 dark:hover:text-white cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-white/75 dark:bg-slate-900/75 border border-emerald-300/60 dark:border-emerald-800/60 space-y-2.5">
                  <div className="font-bold text-emerald-700 dark:text-emerald-300">
                    الكلمات المسموحة المستثناة ({profanityAllowedWords.length})
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newAllowedWordInput}
                      onChange={(e) => setNewAllowedWordInput(e.target.value)}
                      data-testid="profanity-add-allowed-input"
                      placeholder="أضف كلمة طبيعية للسماح بها..."
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={savingProfanityRules || !newAllowedWordInput.trim()}
                      data-testid="profanity-add-allowed-btn"
                      onClick={() => {
                        const word = newAllowedWordInput.trim();
                        if (!word) return;
                        const nextAllowed = Array.from(new Set([...profanityAllowedWords, word]));
                        setNewAllowedWordInput('');
                        void handleSaveProfanityRules(profanityBlockedWords, nextAllowed);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-45 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>سماح</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {profanityAllowedWords.length === 0 ? (
                      <span className="text-[11px] text-slate-400">لا توجد استثناءات مضافة بعد</span>
                    ) : (
                      profanityAllowedWords.map((word) => (
                        <span
                          key={word}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold"
                        >
                          <span>{word}</span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSaveProfanityRules(
                                profanityBlockedWords,
                                profanityAllowedWords.filter((w) => w !== word)
                              )
                            }
                            aria-label={`إزالة ${word}`}
                            className="hover:text-emerald-900 dark:hover:text-white cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/70 space-y-2">
                <label className="block font-bold text-slate-800 dark:text-slate-200">
                  مختبر فحص الفلتر الفوري (يطبق القواعد النشطة الآن):
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={profanityTestInput}
                    onChange={(e) => setProfanityTestInput(e.target.value)}
                    placeholder="أدخل أي نص أو محاولة تحايل لاختبار الاستجابة..."
                    data-testid="dashboard-profanity-test-input"
                    className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  {profanityTestInput.trim() && (
                    <div
                      data-testid="dashboard-profanity-test-result"
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold shrink-0 ${
                        containsProfanity(profanityTestInput)
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {containsProfanity(profanityTestInput)
                        ? `محظور (${censorProfanity(profanityTestInput)})`
                        : 'نص سليم ومسموح به ✓'}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        ) : activeView === 'analytics' ? (
          <section
            data-testid="dashboard-analytics-section"
            className="rounded-2xl glass-surface p-4 sm:p-6 space-y-6"
          >
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>تحليلات أداء البلاغات والرسوم البيانية (Recharts)</span>
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                توزيع البلاغات والعمليات حسب المقاول وحسب الشهر لتحليل الأداء الإداري والتشغيلي بدقة.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Contractor Distribution Chart */}
              <div className="rounded-2xl glass-subtle p-4 sm:p-5 border border-slate-200/80 dark:border-white/10 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                    توزيع البلاغات حسب المقاول
                  </h3>
                  <span className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                    {contractorChartData.length} مقاول
                  </span>
                </div>
                <div className="w-full h-72" dir="ltr">
                  {contractorChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-slate-400">
                      لا توجد بيانات بلاغات متاحة للرسم البياني
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={contractorChartData} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-25} textAnchor="end" interval={0} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="value" fill="#0F766E" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              {/* Monthly Distribution Chart */}
              <div className="rounded-2xl glass-subtle p-4 sm:p-5 border border-slate-200/80 dark:border-white/10 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                    توزيع البلاغات حسب الشهر
                  </h3>
                  <span className="text-[11px] font-mono font-semibold text-sky-700 dark:text-sky-300">
                    {monthlyChartData.length} شهر
                  </span>
                </div>
                <div className="w-full h-72" dir="ltr">
                  {monthlyChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-slate-400">
                      لا توجد بيانات شهرية متاحة للرسم البياني
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyChartData} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-25} textAnchor="end" interval={0} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="value" fill="#1E3A5F" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </div>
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
                  <span>إدارة القوالب المشتركة للنظام</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  استعراض وتعديل وتفعيل/تعطيل القوالب التي أنشأها المستخدمون ومتابعة عدد ومن قام بتجربتها (بدون أي سجلات تشغيلية أو بيانات شخصية).
                </p>
              </div>

              <div className="relative sm:min-w-[260px]">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder="بحث باسم القالب، المنشئ، أو نوع البرنامج..."
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 py-2 text-xs text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {filteredTemplates.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-slate-500 dark:text-slate-400 space-y-1.5">
                <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">
                  لا توجد قوالب مشتركة مسجلة بعد
                </p>
                <p className="text-xs">
                  عند قيام المستخدمين بمشاركة قالب شكل أو تنسيق جدول إكسيل أو مسميات برنامج، سيظهر هنا فوراً للمتابعة والتحكم.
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
                            {tpl.programName || 'نظام متابعة البلاغات'}
                          </p>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            tpl.isActive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                              : 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-400/30'
                          }`}
                        >
                          {tpl.isActive ? 'مفعل' : 'معطل'}
                        </span>
                      </div>

                      {tpl.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                          {tpl.description}
                        </p>
                      )}

                      <div className="flex flex-wrap gap-1.5 text-[10px]">
                        <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                          المنشئ: <strong>{tpl.createdByName}</strong>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/25 font-mono-num">
                          التجارب: <strong>{tpl.trialsCount || 0}</strong>
                        </span>
                        {tpl.excelStyle?.headerColor && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block"
                              style={{ backgroundColor: tpl.excelStyle.headerColor }}
                            />
                            <span className="font-mono">{tpl.excelStyle.presetId || 'custom'}</span>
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
                              ? 'إخفاء من جربوا القالب'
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
                                    {new Date(tb.triedAt).toLocaleDateString('ar-SA')}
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
                          <span>تعديل</span>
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
                          <span>{tpl.isActive ? 'تعطيل' : 'تفعيل'}</span>
                        </button>
                      </div>

                      {confirmDeleteTplId === tpl.id ? (
                        <div className="inline-flex items-center gap-1 text-[11px] bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 px-2 py-1 rounded-lg">
                          <button
                            type="button"
                            onClick={() => void handleConfirmDeleteTemplate(tpl.id)}
                            className="font-bold text-rose-700 dark:text-rose-300"
                          >
                            حذف نهائي
                          </button>
                          <span>|</span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTplId(null)}
                            className="text-slate-500"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTplId(tpl.id)}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-700/60 px-2 py-1 text-[11px] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title="حذف القالب"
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
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>سحب وعرض بيانات كل مستخدم على حدة</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  تستطيع استعراض بلاغات وتعديلات أي مستخدم منفرداً (بما في ذلك حسابك الشخصي) وفرزهم حسب البرنامج وتصديرها Excel أو حذف أي سجل بوضعين.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1 sm:min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={userSearchFilter}
                    onChange={(e) => setUserSearchFilter(e.target.value)}
                    placeholder="بحث باسم اليوزر، الجوال، أو البرنامج..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {availablePrograms.length > 0 && (
                  <select
                    value={userProgramFilter}
                    onChange={(e) => setUserProgramFilter(e.target.value)}
                    aria-label="تصفية حسب اسم البرنامج"
                    className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    <option value="ALL">جميع البرامج ({userWorkspaces.length})</option>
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
                    <span>{isPushingSnapshot ? 'جارِ الرفع...' : 'رفع بيانات جهازي الحالي'}</span>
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
                  <span>{isExportingAllUsers ? 'جارِ التصدير...' : 'تصدير كافة بيانات جميع اليوزرات دفعة واحدة'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'الكل', count: userCounts.all },
                  { id: 'active', label: 'النشطون', count: userCounts.active },
                  { id: 'banned', label: 'المحظورون', count: userCounts.banned },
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

            {filteredUsers.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-slate-500 dark:text-slate-400 space-y-2">
                <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">
                  {userStatusFilter === 'banned'
                    ? 'لا يوجد مستخدمون محظورون حالياً'
                    : 'لا توجد بيانات مستخدمين متزامنة بعد'}
                </p>
                <p className="text-xs">
                  بمجرد إضافة أو تعديل بلاغ على أي جهاز، يتم حفظ لقطة بيانات المستخدم تلقائياً هنا لسحبها عند الحاجة.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredUsers.map((user) => {
                  const isOwnDevice = user.deviceId === localDeviceId;
                  const isBusyUser = loadingUserKey === user.userKey || banBusy;
                  const safeTel = user.operatorPhone ? sanitizeTelHref(user.operatorPhone) : '';
                  const isBanned = Boolean(user.isBanned);
                  return (
                    <article
                      key={user.userKey}
                      data-testid={`dashboard-user-card-${user.userKey}`}
                      className={`rounded-2xl glass-subtle p-4 space-y-3 flex flex-col justify-between min-w-0 transition-colors ${
                        isBanned ? 'border-rose-400/60 dark:border-rose-700/60' : ''
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 max-w-[calc(100%-80px)]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                {user.operatorName || 'مستخدم_عام'}
                              </h3>
                              {isOwnDevice && (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                                  هذا الجهاز
                                </span>
                              )}
                              {isBanned && (
                                <span
                                  data-testid={`user-banned-badge-${user.userKey}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30"
                                >
                                  <Ban className="w-3 h-3 shrink-0" />
                                  محظور
                                </span>
                              )}
                            </div>
                            <div className="mt-1">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20 max-w-full truncate">
                                <SlidersHorizontal className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">
                                  {user.programName || 'نظام متابعة البلاغات'}
                                </span>
                              </span>
                            </div>
                            {safeTel ? (
                              <a
                                href={`tel:${safeTel}`}
                                dir="ltr"
                                className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400 hover:underline mt-0.5"
                              >
                                <Phone className="w-3 h-3 shrink-0" />
                                <span>{user.operatorPhone}</span>
                              </a>
                            ) : (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                                بدون رقم جوال مسجل
                              </span>
                            )}
                          </div>
                          <span className="px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px] font-mono text-slate-700 dark:text-slate-300 shrink-0">
                            v{user.version || CURRENT_APP_VERSION}
                          </span>
                        </div>

                        {isBanned && user.bannedReason && (
                          <div className="rounded-lg border border-rose-300/60 dark:border-rose-800/60 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-800 dark:text-rose-200">
                            السبب: {user.bannedReason}
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-2 text-center pt-1">
                          <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-white/10 py-2 px-1">
                            <div className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                              {isOwnDevice
                                ? Math.max(user.reportsCount || 0, localDeviceReportsCount || 0)
                                : user.reportsCount}
                            </div>
                            <div className="text-[10px] text-slate-600 dark:text-slate-400">بلاغ</div>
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
                            <div className="text-[10px] text-slate-600 dark:text-slate-400">سجل حركة</div>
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
                            <div className="text-[10px] text-slate-600 dark:text-slate-400">أعمدة مخصصة</div>
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2 font-mono">
                          <span className="truncate" title={user.deviceId}>
                            {user.deviceId.slice(0, 18)}
                          </span>
                          <span className="shrink-0">
                            {new Date(user.lastSyncedAt).toLocaleString('ar-SA', {
                              month: 'numeric',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-2">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            disabled={isBusyUser}
                            onClick={() => void handleInspectUser(user.userKey)}
                            data-testid={`inspect-user-btn-${user.userKey}`}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-300/80 dark:border-white/10 px-2.5 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>عرض البلاغات</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusyUser || directPullingKey === user.userKey}
                            onClick={() => void handleDirectPullUser(user.userKey, true)}
                            data-testid={`direct-pull-user-btn-${user.userKey}`}
                            title="سحب مباشر لأحدث لقطة بيانات كاملة من الخادم (يدعم الأعداد الكبيرة حتى 10,000 بلاغ)"
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-2 text-xs font-bold transition-colors disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${directPullingKey === user.userKey ? 'animate-spin' : ''}`} />
                            <span>سحب مباشر</span>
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
                              <span>سحب لجهازي</span>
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
                                <span>فك الحظر</span>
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
                                  <span>حظر</span>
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
                                تأكيد الحذف
                              </button>
                              <span className="text-slate-400">|</span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserKey(null)}
                                className="text-slate-600 dark:text-slate-300"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUserKey(user.userKey)}
                              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-700/60 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              title="حذف بيانات هذا المستخدم من الخادم"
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
                  <span>سجل الإجراءات وحركات المشغلين التفصيلي</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  اضغط على أي حركة لفتح كامل التفاصيل والتغييرات، أو استخدم جدول إجراءات البلاغات لتصدير بيانات أي بلاغ تحديداً كملف Excel.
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
                  جميع الحركات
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
                  جدول إجراءات البلاغات (تعديل/حذف/إضافة)
                </button>
              </div>
            </div>

            {activeEventSubView === 'report_actions_table' ? (
              <div className="space-y-3">
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      placeholder="بحث في إجراءات البلاغات (أمر العمل، المقاول، الموقع، المشغل)..."
                      className="w-full min-h-[44px] rounded-xl glass-subtle pr-9 pl-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1.5 glass-subtle rounded-xl px-2.5 min-h-[40px]">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as DashboardSortOption)}
                        aria-label="ترتيب إجراءات البلاغات"
                        className="bg-transparent py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none"
                      >
                        <option value="newest">الأحدث أولاً</option>
                        <option value="oldest">الأقدم أولاً</option>
                        <option value="action">حسب نوع الإجراء</option>
                        <option value="operator">حسب اسم المشغل</option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>من:</span>
                      <input
                        type="datetime-local"
                        value={dateFilterFrom}
                        onChange={(e) => setDateFilterFrom(e.target.value)}
                        aria-label="من تاريخ ووقت"
                        className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <span>إلى:</span>
                      <input
                        type="datetime-local"
                        value={dateFilterTo}
                        onChange={(e) => setDateFilterTo(e.target.value)}
                        aria-label="إلى تاريخ ووقت"
                        className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => applyDatePreset('today')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        اليوم
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('24h')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        آخر 24 ساعة
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('7d')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        آخر 7 أيام
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('month')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        هذا الشهر
                      </button>
                      {hasActiveEventFilters && (
                        <button
                          type="button"
                          onClick={handleClearEventFilters}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-300/70 dark:border-rose-700/70 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                        >
                          <X className="w-3 h-3" />
                          <span>مسح الفلاتر</span>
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
                        لا توجد إجراءات بلاغات (إضافة، تعديل، حذف) مسجلة مطابقة للبحث الحالي.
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
                                ? 'إلغاء تحديد المعروض'
                                : `تحديد الكل المعروض (${reportActionEvents.length})`}
                            </span>
                          </button>
                          <span className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400">
                            عرض {reportActionEvents.length} من أصل {events.length} حركة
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
                              تم تحديد {selectedEventsList.length} حركة
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedEventIds(new Set())}
                              className="rounded-lg border border-slate-300 dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              إلغاء التحديد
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
                              <span>تصدير المحدد Excel</span>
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
                              <span>حذف المحدد ({selectedEventsList.length})</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Mobile Cards View for Report Actions */}
                      <div className="md:hidden space-y-3">
                        {reportActionEvents.map((ev, idx) => {
                          const meta = getActionCategoryMeta(ev.actionType);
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
                                    aria-label="تحديد الحركة"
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
                                          aria-label={`نسخ أمر العمل ${wo}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void handleQuickCopy(wo, 'رقم أمر العمل', `mob-rep-wo-${evKey}`);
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
                                  <span className="font-semibold">{ev.operatorName || 'مستخدم عام'}</span>
                                  <span className="mx-1">·</span>
                                  <span>{formatArabicRelativeTime(ev.timestamp)}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEventDetailsModal(ev)}
                                    className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-sky-700 dark:text-sky-300 font-semibold text-xs"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>التفاصيل</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEventDetailsModal(ev, { startInEditMode: true })}
                                    className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-amber-700 dark:text-amber-300 font-semibold text-xs"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>تعديل</span>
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
                        <table className="w-full min-w-max text-right text-xs border-collapse">
                          <thead className="glass-subtle text-slate-600 dark:text-slate-300 border-b border-slate-200/80 dark:border-white/10">
                            <tr>
                              <th className="py-3 px-3 text-center">
                                <button
                                  type="button"
                                  aria-label={allDisplayedSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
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
                              <th className="py-3 px-3.5 font-semibold">إجراءات البلاغ</th>
                              <th className="py-3 px-3.5 font-semibold">نوع الإجراء</th>
                              <th className="py-3 px-3.5 font-semibold">أمر العمل</th>
                              <th className="py-3 px-3.5 font-semibold">المقاول</th>
                              <th className="py-3 px-3.5 font-semibold">الموقع</th>
                              <th className="py-3 px-3.5 font-semibold">المشغل / الجوال</th>
                              <th className="py-3 px-3.5 font-semibold">تفاصيل التعديل / الحركة</th>
                              <th className="py-3 px-3.5 font-semibold">الوقت والتاريخ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                            {reportActionEvents.map((ev, idx) => {
                              const meta = getActionCategoryMeta(ev.actionType);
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
                                      aria-label="تحديد الحركة"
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
                                        title="فتح التفاصيل الكاملة"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>التفاصيل</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openEventDetailsModal(ev, { startInEditMode: true })}
                                        className="min-h-[34px] inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-slate-800 px-2 py-1 rounded-lg font-semibold transition-colors"
                                        title="تعديل بيانات البلاغ أو الحركة"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                        <span>تعديل</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isExportingRow}
                                        onClick={() => void handleExportSingleExcel(ev)}
                                        className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 text-xs font-bold shadow-xs transition-colors disabled:opacity-50"
                                        title="تصدير بيانات هذا البلاغ والإجراء كملف Excel (.xlsx)"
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
                                          aria-label={`نسخ أمر العمل ${wo}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void handleQuickCopy(wo, 'رقم أمر العمل', `dt-rep-wo-${evKey || idx}`);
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
                                    <div className="font-semibold text-slate-900 dark:text-white">
                                      {ev.operatorName || 'مستخدم عام'}
                                    </div>
                                    {ev.editedAt && (
                                      <span className="inline-block mt-0.5 text-[10px] font-normal text-amber-700 dark:text-amber-300">
                                        معدّل من المالك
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
                                        {changesCount} حقول معدلة (اضغط للتفاصيل)
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                      {formatArabicRelativeTime(ev.timestamp)}
                                    </div>
                                    <div className="font-mono tabular-nums text-[10px] text-slate-500">
                                      {new Date(ev.timestamp).toLocaleString('ar-SA')}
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
                      <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchFilter}
                        onChange={(e) => setSearchFilter(e.target.value)}
                        placeholder="بحث بالاسم، أمر العمل، المقاول، الموقع..."
                        className="w-full min-h-[44px] rounded-xl glass-subtle pr-9 pl-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <select
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value as ActionCategory)}
                      aria-label="تصفية حسب نوع الإجراء"
                      className="min-h-[44px] rounded-xl glass-subtle px-3 py-2 text-sm sm:text-xs text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="ALL">جميع الإجراءات ({categoryCounts.ALL})</option>
                      <option value="CREATE">إضافة بلاغ ({categoryCounts.CREATE})</option>
                      <option value="UPDATE">تعديل / متابعة ({categoryCounts.UPDATE})</option>
                      <option value="DELETE">حذف بلاغ ({categoryCounts.DELETE})</option>
                      <option value="EXPORT">استيراد / تصدير ({categoryCounts.EXPORT})</option>
                      <option value="LOGIN">تسجيل دخول ({categoryCounts.LOGIN})</option>
                      <option value="SETTINGS">تعديل إعدادات ({categoryCounts.SETTINGS})</option>
                      <option value="SECURITY">حظر / فك حظر ({categoryCounts.SECURITY})</option>
                    </select>

                    <div className="inline-flex items-center gap-1.5 glass-subtle rounded-xl px-2.5 min-h-[44px]">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as DashboardSortOption)}
                        aria-label="ترتيب الحركات"
                        className="bg-transparent py-2 text-sm sm:text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none"
                      >
                        <option value="newest">الأحدث أولاً</option>
                        <option value="oldest">الأقدم أولاً</option>
                        <option value="action">حسب نوع الإجراء</option>
                        <option value="operator">حسب اسم المشغل</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>من:</span>
                      <input
                        type="datetime-local"
                        value={dateFilterFrom}
                        onChange={(e) => setDateFilterFrom(e.target.value)}
                        aria-label="من تاريخ ووقت"
                        className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <span>إلى:</span>
                      <input
                        type="datetime-local"
                        value={dateFilterTo}
                        onChange={(e) => setDateFilterTo(e.target.value)}
                        aria-label="إلى تاريخ ووقت"
                        className="min-h-[40px] rounded-xl glass-subtle px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => applyDatePreset('today')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        اليوم
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('24h')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        آخر 24 ساعة
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('7d')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        آخر 7 أيام
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDatePreset('month')}
                        className="min-h-[34px] rounded-lg glass-subtle px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/80"
                      >
                        هذا الشهر
                      </button>
                      {hasActiveEventFilters && (
                        <button
                          type="button"
                          onClick={handleClearEventFilters}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-300/70 dark:border-rose-700/70 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                        >
                          <X className="w-3 h-3" />
                          <span>مسح الكل</span>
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
                        ? 'إلغاء تحديد المعروض'
                        : `تحديد الكل المعروض (${filteredEvents.length})`}
                    </span>
                  </button>
                  <span className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400">
                    عرض {filteredEvents.length} من أصل {events.length} حركة
                  </span>
                </div>

                {selectedEventsList.length > 0 && (
                  <div
                    data-testid="dashboard-bulk-action-bar"
                    className="glass-surface rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border border-sky-400/40 dark:border-sky-500/30"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white font-mono-num">
                        تم تحديد {selectedEventsList.length} حركة
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedEventIds(new Set())}
                        className="rounded-lg border border-slate-300 dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        إلغاء التحديد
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
                        <span>تصدير المحدد Excel</span>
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
                        <span>حذف المحدد ({selectedEventsList.length})</span>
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
                  <span>جارِ مزامنة واستيراد أحدث الحركات الميدانية...</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">
                    لا توجد حركات مطابقة حتى الآن
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-500">
                    بمجرد تسجيل دخول مشغل أو إضافة/تعديل/حذف بلاغ على أي جهاز، ستصل الحركة هنا فوراً.
                  </p>
                  {unsyncedLocalLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handlePushLocalLogs()}
                      disabled={isPushingLocalLogs}
                      className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-xs font-bold"
                    >
                      <UploadCloud className="w-4 h-4" />
                      <span>استيراد سجل الجهاز المحلي ({unsyncedLocalLogs.length})</span>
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
                  const meta = getActionCategoryMeta(ev.actionType);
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
                            aria-label="تحديد الحركة"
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
                              {ev.operatorName || 'مستخدم عام'}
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
                                بدون رقم جوال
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
                              <span>أمر عمل: {workOrderVal}</span>
                              <button
                                type="button"
                                aria-label={`نسخ أمر العمل ${workOrderVal}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleQuickCopy(workOrderVal, 'رقم أمر العمل', `mob-wo-${evKey}`);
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
                              {changesCount} تغييرات
                            </span>
                          )}
                          {ev.editedAt && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                              معدّل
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
                            {formatArabicRelativeTime(ev.timestamp)}
                          </span>
                          <span className="mx-1">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(ev.timestamp).toLocaleString('ar-SA', {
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
                            <span>التفاصيل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEventDetailsModal(ev, { startInEditMode: true })}
                            className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-amber-700 dark:text-amber-300 font-semibold text-xs"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>تعديل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExportSingleExcel(ev)}
                            className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 font-semibold text-xs"
                            aria-label="تصدير الحركة إلى إكسل"
                            title="تصدير الحركة Excel"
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
                <table className="w-full min-w-max text-right text-xs">
                  <thead className="glass-subtle text-slate-600 dark:text-slate-300 border-b border-slate-200/80 dark:border-white/10">
                    <tr>
                      <th className="py-3 px-3 text-center">
                        <button
                          type="button"
                          aria-label={allDesktopSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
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
                      <th className="py-3 px-4 font-semibold">إجراءات</th>
                      <th className="py-3 px-4 font-semibold">اسم المشغل</th>
                      <th className="py-3 px-4 font-semibold">رقم الجوال</th>
                      <th className="py-3 px-4 font-semibold">نوع الإجراء</th>
                      <th className="py-3 px-4 font-semibold">تفاصيل الحركة الميدانية</th>
                      <th className="py-3 px-4 font-semibold">معرّف الجهاز</th>
                      <th className="py-3 px-4 font-semibold">وقت الحركة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                    {filteredEvents.map((ev, idx) => {
                      const meta = getActionCategoryMeta(ev.actionType);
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
                          title="اضغط لعرض التفاصيل الكاملة أو التعديل"
                        >
                          <td
                            className="py-3 px-3 text-center whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              aria-label="تحديد الحركة"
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
                                title="فتح التفاصيل الكاملة"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>التفاصيل</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEventDetailsModal(ev, { startInEditMode: true })}
                                className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-slate-800 px-2 py-1.5 rounded-lg font-semibold transition-colors"
                                title="تعديل البيانات"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>تعديل</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleExportSingleExcel(ev)}
                                className="text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-slate-800 p-1.5 rounded-lg transition-colors"
                                title="تصدير تفاصيل هذه الحركة كملف Excel (.xlsx)"
                              >
                                <FileSpreadsheet className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            <div>{ev.operatorName || 'مستخدم عام'}</div>
                            {ev.editedAt && (
                              <span className="inline-block mt-0.5 text-[10px] font-normal text-amber-700 dark:text-amber-300">
                                معدّل من المالك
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
                                    <span>أمر: {workOrderVal}</span>
                                    <button
                                      type="button"
                                      aria-label={`نسخ أمر العمل ${workOrderVal}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleQuickCopy(workOrderVal, 'رقم أمر العمل', `dt-wo-${evKey}`);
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
                                    {changesCount} حقول معدلة
                                  </span>
                                )}
                                {ev.ownerNotes && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 truncate max-w-[180px]">
                                    ملاحظة: {ev.ownerNotes}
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
                                  aria-label="نسخ معرف الجهاز"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleQuickCopy(ev.deviceId, 'معرّف الجهاز', `dt-dev-${evKey}`);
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
                              {formatArabicRelativeTime(ev.timestamp)}
                            </div>
                            <div className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                              {new Date(ev.timestamp).toLocaleString('ar-SA', {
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
                  {isEditMode ? 'تعديل تفاصيل الحركة والسجل' : 'تفاصيل الحركة والإجراء المسجل'}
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
                    <span>تعديل</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeEventDetailsModal}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="إغلاق التفاصيل"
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
                      اسم المشغل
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
                      رقم الجوال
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
                      نوع الإجراء
                    </label>
                    <select
                      value={editDraft.actionType}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, actionType: e.target.value })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="CREATE_REPORT">إضافة بلاغ</option>
                      <option value="UPDATE_REPORT">تعديل / متابعة</option>
                      <option value="DELETE_REPORT">حذف بلاغ</option>
                      <option value="EXPORT_DATA">استيراد / تصدير</option>
                      <option value="SETTINGS_CHANGE">تعديل إعدادات</option>
                      <option value="LOGIN">تسجيل دخول</option>
                      <option value="BAN_USER">حظر مستخدم</option>
                      <option value="UNBAN_USER">فك حظر مستخدم</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      رقم أمر العمل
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
                    وصف وتفاصيل الإجراء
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
                    ملاحظات المالك / حالة المراجعة
                  </label>
                  <textarea
                    rows={2}
                    placeholder="أضف ملاحظة إدارية أو حالة متابعة لهذه الحركة..."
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
                    بيانات البلاغ المرتبط (اختياري)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">المقاول</label>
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
                      <label className="block text-[11px] text-slate-500 mb-1">نوع البلاغ</label>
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
                      <label className="block text-[11px] text-slate-500 mb-1">الموقع</label>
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
                      <label className="block text-[11px] text-slate-500 mb-1">مشكلة البلاغ</label>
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
                      <label className="block text-[11px] text-slate-500 mb-1">مشكلة الإسناد</label>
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
                          تأكيد حذف السجل؟
                        </span>
                        <button
                          type="button"
                          disabled={modalBusy}
                          onClick={() => void handleDeleteEvent(selectedEvent)}
                          className="rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-2.5 py-1 font-bold"
                        >
                          نعم، حذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg px-2 py-1 text-slate-600 dark:text-slate-300"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(resolveEventKeyId(selectedEvent))}
                        className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-700 px-3 py-2 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>حذف الحركة</span>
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
                      إلغاء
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
                      <span>حفظ التعديلات</span>
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">اسم المشغل</dt>
                    <dd className="font-bold text-slate-900 dark:text-white">
                      {selectedEvent.operatorName || 'مستخدم عام'}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">رقم الجوال</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-white" dir="ltr">
                      {selectedEvent.operatorPhone || '—'}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">نوع الإجراء</dt>
                    <dd className="font-semibold text-slate-900 dark:text-white">
                      {getActionCategoryMeta(selectedEvent.actionType).label} ({selectedEvent.actionType})
                    </dd>
                  </div>
                  <div className="rounded-xl glass-subtle p-3">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">الوقت والإصدار</dt>
                    <dd className="text-slate-900 dark:text-white space-y-0.5">
                      <div className="font-semibold">{formatArabicRelativeTime(selectedEvent.timestamp)}</div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                        {new Date(selectedEvent.timestamp).toLocaleString('ar-SA')} · v
                        {selectedEvent.version || CURRENT_APP_VERSION}
                      </div>
                    </dd>
                  </div>

                  {(selectedEvent.workOrder || selectedEvent.report?.workOrder) && (
                    <div className="rounded-xl glass-subtle p-3">
                      <dt className="text-slate-500 dark:text-slate-400 mb-1">رقم أمر العمل</dt>
                      <dd className="font-mono font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                        <span>{selectedEvent.workOrder || selectedEvent.report?.workOrder}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickCopy(
                              selectedEvent.workOrder || selectedEvent.report?.workOrder || '',
                              'رقم أمر العمل',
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
                          <span>نسخ</span>
                        </button>
                      </dd>
                    </div>
                  )}

                  <div className="rounded-xl glass-subtle p-3">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">معرّف الجهاز</dt>
                    <dd className="font-mono text-[11px] text-slate-700 dark:text-slate-300 flex items-center justify-between gap-2">
                      <span className="break-all">{selectedEvent.deviceId}</span>
                      {selectedEvent.deviceId && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickCopy(selectedEvent.deviceId, 'معرّف الجهاز', 'modal-dev')
                          }
                          className="shrink-0 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-sans font-semibold bg-white/80 dark:bg-slate-800 border border-slate-300/70 dark:border-white/10"
                        >
                          {copiedValueKey === 'modal-dev' ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>نسخ</span>
                        </button>
                      )}
                    </dd>
                  </div>

                  <div className="sm:col-span-2 rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">الوصف الكامل للإجراء</dt>
                    <dd className="text-slate-800 dark:text-slate-200 leading-relaxed break-words">
                      {selectedEvent.actionSummary}
                    </dd>
                  </div>

                  {selectedEvent.ownerNotes && (
                    <div className="sm:col-span-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 p-3 border border-amber-200 dark:border-amber-800/50">
                      <dt className="text-amber-700 dark:text-amber-300 font-semibold mb-1">
                        ملاحظات المالك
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
                      التعديلات الحقلية المنفذة ({selectedEvent.changes.length})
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
                            <span className="text-slate-400">←</span>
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
                      تفاصيل البلاغ المرتبط
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {selectedEvent.report.contractor && (
                        <div>
                          <span className="text-slate-500">المقاول: </span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {selectedEvent.report.contractor}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.reportType && (
                        <div>
                          <span className="text-slate-500">نوع البلاغ: </span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {selectedEvent.report.reportType}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.location && (
                        <div>
                          <span className="text-slate-500">الموقع: </span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {selectedEvent.report.location}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.operationDate && (
                        <div>
                          <span className="text-slate-500">وقت العملية: </span>
                          <span className="font-mono text-slate-900 dark:text-white">
                            {selectedEvent.report.operationDate}{' '}
                            {selectedEvent.report.operationStartTime || ''}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.assignmentDate && (
                        <div>
                          <span className="text-slate-500">وقت الإسناد: </span>
                          <span className="font-mono text-slate-900 dark:text-white">
                            {selectedEvent.report.assignmentDate}{' '}
                            {selectedEvent.report.assignmentTime || ''}
                          </span>
                        </div>
                      )}
                      {typeof selectedEvent.report.assignmentDelayMinutes === 'number' && (
                        <div>
                          <span className="text-slate-500">مدة التأخير: </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {selectedEvent.report.assignmentDelayMinutes} دقيقة
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.reportIssue && (
                        <div className="sm:col-span-2">
                          <span className="text-slate-500">مشكلة البلاغ: </span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {selectedEvent.report.reportIssue}
                          </span>
                        </div>
                      )}
                      {selectedEvent.report.assignmentIssue && (
                        <div className="sm:col-span-2">
                          <span className="text-slate-500">مشكلة الإسناد: </span>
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
                      معلومات تقنية إضافية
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
                      <span>تصدير Excel (.xlsx)</span>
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
                    إغلاق
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Inspect Individual User Workspace Modal */}
      <AnimatePresence>
      {selectedUserWorkspace && (
        <motion.div
          key="user-workspace-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          data-testid="dashboard-user-workspace-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-3 sm:p-4"
          onClick={() => setSelectedUserWorkspace(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-5xl max-h-[90dvh] overflow-y-auto rounded-2xl glass-surface p-4 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 dark:border-white/10 pb-3 sticky top-0 glass-subtle rounded-xl px-3 py-2 z-10">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                    بيانات وبلاغات المستخدم: {selectedUserWorkspace.operatorName || 'مستخدم_عام'}
                  </h3>
                  {selectedUserWorkspace.isBanned && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                      <Ban className="w-3 h-3" />
                      محظور
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  {selectedUserWorkspace.operatorPhone ? `${selectedUserWorkspace.operatorPhone} · ` : ''}
                  {selectedUserWorkspace.deviceId} · {selectedUserWorkspace.reports?.length || 0} بلاغ
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedUserWorkspace.isBanned ? (
                  <button
                    type="button"
                    disabled={banBusy}
                    onClick={() => void handleUnbanUser(selectedUserWorkspace)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 px-3 py-1.5 text-xs font-bold"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>فك الحظر</span>
                  </button>
                ) : (
                  selectedUserWorkspace.deviceId !== localDeviceId && (
                    <button
                      type="button"
                      disabled={banBusy}
                      onClick={() => openBanModal(selectedUserWorkspace)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 px-3 py-1.5 text-xs font-bold"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>حظر</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  disabled={directPullingKey === selectedUserWorkspace.userKey}
                  data-testid="direct-pull-modal-btn"
                  onClick={() => void handleDirectPullUser(selectedUserWorkspace.userKey, true)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${directPullingKey === selectedUserWorkspace.userKey ? 'animate-spin' : ''}`} />
                  <span>سحب مباشر</span>
                </button>
                {onPullUserWorkspace && (
                  <button
                    type="button"
                    onClick={() => setPullConfirmTarget(selectedUserWorkspace)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A5F] hover:bg-[#162d4b] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    <span>سحب لجهازي</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={!selectedUserWorkspace.reports?.length}
                  onClick={() => void handleExportUserExcel(selectedUserWorkspace.userKey)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-45"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUserWorkspace(null)}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="إغلاق بيانات المستخدم"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={userModalSearch}
                onChange={(e) => setUserModalSearch(e.target.value)}
                placeholder="بحث داخل بلاغات هذا المستخدم (أمر العمل، المقاول، الموقع، المشكلة)..."
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {(() => {
              const uq = userModalSearch.trim().toLowerCase();
              const userReports = (selectedUserWorkspace.reports || []).filter((r) => {
                if (!uq) return true;
                return (
                  (r.workOrder || '').toLowerCase().includes(uq) ||
                  (r.contractor || '').toLowerCase().includes(uq) ||
                  (r.location || '').toLowerCase().includes(uq) ||
                  (r.reportType || '').toLowerCase().includes(uq) ||
                  (r.reportIssue || '').toLowerCase().includes(uq) ||
                  (r.assignmentIssue || '').toLowerCase().includes(uq)
                );
              });

              if (userReports.length === 0) {
                return (
                  <div className="py-10 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-xs text-slate-500">
                    لا توجد بلاغات مطابقة لدى هذا المستخدم حالياً.
                  </div>
                );
              }

              const colMap = selectedUserWorkspace.columnTitles || {};
              const lblContractor = colMap['المقاول'] || 'المقاول';
              const lblType = colMap['نوع البلاغ'] || 'نوع البلاغ';
              const lblLocation = colMap['الموقع'] || 'الموقع';
              const lblWorkOrder = colMap['أمر العمل \\ العملية'] || 'أمر العمل';
              const lblIssue = colMap['مشكلة البلاغ'] || 'مشكلة البلاغ';
              const lblAssign = colMap['مشكلة الإسناد'] || 'مشكلة الإسناد';

              return (
                <div className="w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth touch-pan-x [-webkit-overflow-scrolling:touch] rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full min-w-max text-right text-xs border-collapse">
                    <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">#</th>
                        <th className="py-2.5 px-3 font-semibold">{lblContractor}</th>
                        <th className="py-2.5 px-3 font-semibold">{lblType}</th>
                        <th className="py-2.5 px-3 font-semibold">{lblLocation}</th>
                        <th className="py-2.5 px-3 font-semibold">{lblWorkOrder}</th>
                        <th className="py-2.5 px-3 font-semibold">تاريخ العملية</th>
                        <th className="py-2.5 px-3 font-semibold">تاريخ الإسناد</th>
                        <th className="py-2.5 px-3 font-semibold">التأخير (د)</th>
                        <th className="py-2.5 px-3 font-semibold">{lblIssue}</th>
                        <th className="py-2.5 px-3 font-semibold">{lblAssign}</th>
                        <th className="py-2.5 px-3 font-semibold">إدارة الداش بورد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                      {userReports.map((rep, idx) => (
                        <tr
                          key={rep.id || `${idx}`}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                        >
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {rep.contractor || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {rep.reportType || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {rep.location || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {rep.workOrder || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {rep.operationDate || '—'} {rep.operationStartTime || ''}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {rep.assignmentDate || '—'} {rep.assignmentTime || ''}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold tabular-nums whitespace-nowrap">
                            {rep.assignmentDelayMinutes ?? 0}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 max-w-xs break-words">
                            {rep.reportIssue || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 max-w-xs break-words">
                            {rep.assignmentIssue || '—'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingReportDelete({
                                    userKey: selectedUserWorkspace.userKey,
                                    reportId: rep.id,
                                    workOrder: rep.workOrder,
                                    mode: 'dashboard_only',
                                  })
                                }
                                title="حذف من الداش بورد فقط دون المساس بجهاز المستخدم"
                                className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold"
                              >
                                حذف هنا فقط
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingReportDelete({
                                    userKey: selectedUserWorkspace.userKey,
                                    reportId: rep.id,
                                    workOrder: rep.workOrder,
                                    mode: 'dashboard_and_user',
                                  })
                                }
                                title="حذف من الداش بورد ومن جهاز المستخدم معاً"
                                className="px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[10px] font-bold"
                              >
                                حذف من الجهتين
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {selectedUserWorkspace.activityLogs && selectedUserWorkspace.activityLogs.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  آخر حركات هذا المستخدم ({selectedUserWorkspace.activityLogs.length})
                </h4>
                <div className="max-h-48 overflow-y-auto space-y-1.5 text-xs">
                  {selectedUserWorkspace.activityLogs.slice(0, 30).map((log, i) => (
                    <div
                      key={log.id || `${i}`}
                      className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                    >
                      <span className="text-slate-800 dark:text-slate-200 font-medium break-words">
                        {log.summary || log.title}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">
                        {new Date(log.timestamp).toLocaleString('ar-SA', {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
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
                  سحب بيانات المستخدم إلى جهازي
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  المستخدم:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {pullConfirmTarget.operatorName}
                  </strong>{' '}
                  ({pullConfirmTarget.reports?.length || 0} بلاغ)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPullConfirmTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="إلغاء السحب"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                data-testid="pull-mode-merge-btn"
                onClick={() => handleConfirmPullUser('merge')}
                className="w-full text-right rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 p-3.5 transition-colors space-y-1"
              >
                <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-emerald-800 dark:text-emerald-300">
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>دمج مع بياناتي الحالية (موصى به)</span>
                </div>
                <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80 leading-relaxed">
                  يضيف بلاغات وأعمدة هذا المستخدم الجديدة إلى مساحة عملك دون حذف أي بلاغ موجود لديك.
                </p>
              </button>

              <button
                type="button"
                data-testid="pull-mode-replace-btn"
                onClick={() => handleConfirmPullUser('replace')}
                className="w-full text-right rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 p-3.5 transition-colors space-y-1"
              >
                <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-amber-800 dark:text-amber-300">
                  <Replace className="w-4 h-4 shrink-0" />
                  <span>استبدال بياناتي ببيانات هذا المستخدم</span>
                </div>
                <p className="text-[11px] text-amber-700/90 dark:text-amber-300/80 leading-relaxed">
                  يجعل مساحة عملك مطابقة تماماً لبلاغات هذا المستخدم ({pullConfirmTarget.reports?.length || 0} بلاغ).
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
                    تأكيد حظر المستخدم / الجهاز
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {banModalTarget.operatorName || 'مستخدم_عام'} ({banModalTarget.deviceId})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={banBusy}
                onClick={() => setBanModalTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="إغلاق نافذة الحظر"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              سيتم منع هذا الجهاز والمستخدم من إرسال الحركات أو مزامنة مساحة العمل مع الخادم فوراً، مع إمكانية فك الحظر لاحقاً في أي وقت.
            </p>

            <div>
              <label
                htmlFor="ban-reason-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                سبب الحظر (اختياري)
              </label>
              <input
                id="ban-reason-input"
                data-testid="ban-reason-input"
                type="text"
                value={banReasonInput}
                onChange={(e) => setBanReasonInput(e.target.value)}
                placeholder="مثال: حساب غير مصرح له أو انتهاء فترة العمل"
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
                إلغاء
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
                <span>تأكيد الحظر الآن</span>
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
                    تأكيد الحذف الجماعي للحركات
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    عدد السجلات المحددة: {selectedEventsList.length} حركة
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkDeleteConfirmOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="إغلاق تأكيد الحذف"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              هل أنت متأكد من حذف{' '}
              <strong className="font-mono-num text-rose-600 dark:text-rose-400">
                {selectedEventsList.length}
              </strong>{' '}
              حركة محددة نهائياً من قاعدة لوحة التحكم؟ لا يمكن التراجع عن هذا الإجراء.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkDeleteConfirmOpen(false)}
                className="min-h-[40px] rounded-xl glass-subtle px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                إلغاء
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
                <span>تأكيد حذف ({selectedEventsList.length})</span>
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
                  تعديل القالب المشترك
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
                  <label className="block text-xs font-bold mb-1">اسم القالب</label>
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
                  <label className="block text-xs font-bold mb-1">اسم البرنامج المرتبط</label>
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
                  <label className="block text-xs font-bold mb-1">الوصف</label>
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
                  <span>القالب مفعل ومتاح للاستخدام</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingTemplate(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingTemplate}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
                >
                  {savingTemplate ? 'جاري الحفظ...' : 'حفظ التعديلات'}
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
                    ? 'تأكيد الحذف من الداش بورد وجهاز المستخدم'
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
                  ? `سيتم حذف السجل (${pendingReportDelete.workOrder || pendingReportDelete.reportId}) من لوحة التحكم، وإرسال أمر حذف فوري لجهاز المستخدم في المزامنة القادمة.`
                  : `سيتم حذف السجل (${pendingReportDelete.workOrder || pendingReportDelete.reportId}) من الداش بورد فقط ولن يُحذف من جهاز المستخدم.`}
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={deletingReportBusy}
                  onClick={() => setPendingReportDelete(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold"
                >
                  إلغاء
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
                  {deletingReportBusy ? 'جاري التنفيذ...' : 'تأكيد الحذف'}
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
              className="w-full max-w-lg rounded-2xl glass-surface border border-white/20 dark:border-white/10 p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  تعديل البوست ({editingPostTarget.operatorName || 'مستخدم'})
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
              <textarea
                rows={4}
                value={editingPostDraft}
                onChange={(e) => setEditingPostDraft(e.target.value)}
                data-testid="dashboard-edit-post-textarea"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setEditingPostTarget(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={moderationBusy || !editingPostDraft.trim()}
                  data-testid="dashboard-edit-post-save-btn"
                  onClick={async () => {
                    if (!editingPostTarget) return;
                    const trimmed = editingPostDraft.trim();
                    if (!trimmed) return;
                    setModerationBusy(true);
                    const res = await patchJsonToBackendEndpoints<{ ok: boolean; post?: any; error?: string }>(
                      `/api/dashboard/posts/${editingPostTarget.id}`,
                      { text: trimmed },
                      { headers: buildAuthHeaders(), timeoutMs: 15_000 }
                    );
                    setModerationBusy(false);
                    if (res.statusCode === 401) {
                      setEditingPostTarget(null);
                      resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
                      return;
                    }
                    if (res.ok) {
                      setPosts((prev) =>
                        prev.map((x) => (x.id === editingPostTarget.id ? { ...x, text: trimmed } : x))
                      );
                      setEditingPostTarget(null);
                      showToast('success', 'تم تعديل البوست بنجاح.');
                    } else {
                      showToast('error', res.error || 'تعذر تعديل البوست.');
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {moderationBusy ? 'جاري الحفظ...' : 'حفظ التعديل'}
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
                  تأكيد حذف البوست نهائياً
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
                سيتم حذف منشور «{confirmDeletePostTarget.operatorName || 'مستخدم'}» نهائياً من الداشبورد ومن شاشة المستخدمين:
                {confirmDeletePostTarget.preview ? ` «${confirmDeletePostTarget.preview}»` : ''}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setConfirmDeletePostTarget(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold cursor-pointer"
                >
                  إلغاء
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
                      resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
                      return;
                    }
                    if (res.ok) {
                      setPosts((prev) => prev.filter((x) => x.id !== confirmDeletePostTarget.id));
                      setConfirmDeletePostTarget(null);
                      showToast('success', 'تم الحذف النهائي للبوست من الطرفين بنجاح.');
                    } else {
                      showToast('error', res.error || 'تعذر حذف البوست.');
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {moderationBusy ? 'جاري الحذف...' : 'تأكيد الحذف النهائي'}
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
                  تعديل رسالة الشات ({editingChatTarget.senderName || 'مستخدم'})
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
                  إلغاء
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
                      resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
                      return;
                    }
                    if (res.ok) {
                      setChats((prev) =>
                        prev.map((x) => (x.id === editingChatTarget.id ? { ...x, text: trimmed } : x))
                      );
                      setEditingChatTarget(null);
                      showToast('success', 'تم تعديل رسالة الشات بنجاح.');
                    } else {
                      showToast('error', res.error || 'تعذر تعديل الرسالة.');
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {moderationBusy ? 'جاري الحفظ...' : 'حفظ التعديل'}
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
                  تأكيد حذف رسالة الشات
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
                هل أنت متأكد من حذف رسالة «{confirmDeleteChatTarget.senderName || 'مستخدم'}» نهائياً من الشات؟
                {confirmDeleteChatTarget.preview ? ` «${confirmDeleteChatTarget.preview}»` : ''}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={moderationBusy}
                  onClick={() => setConfirmDeleteChatTarget(null)}
                  className="px-4 py-2 rounded-xl glass-subtle text-xs font-semibold cursor-pointer"
                >
                  إلغاء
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
                      resetAuthToLoginGuard('انتهت الجلسة. يرجى التحقق عبر البريد الإلكتروني.');
                      return;
                    }
                    if (res.ok) {
                      setChats((prev) => prev.filter((x) => x.id !== confirmDeleteChatTarget.id));
                      setConfirmDeleteChatTarget(null);
                      showToast('success', 'تم حذف الرسالة بنجاح.');
                    } else {
                      showToast('error', res.error || 'تعذر حذف الرسالة.');
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {moderationBusy ? 'جاري الحذف...' : 'حذف الرسالة نهائياً'}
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
            aria-label="إغلاق الإشعار"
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
