import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  X,
  Link2,
  Unlink,
  RefreshCw,
  Send,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Copy,
  Check,
  Terminal,
  PlugZap,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Wrench,
  Calendar,
  Mail,
  FileSpreadsheet,
  HardDrive,
  Search,
  UserCheck,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import type { ReportRecord } from '../utils/reportLogic';
import type { OperatorProfile } from '../utils/operatorProfile';
import {
  buildComposioReportsSummary,
  disconnectComposioAccount,
  executeComposioTool,
  fetchComposioStatus,
  fetchComposioTools,
  getOrCreateUserCloudId,
  isAllowedComposioMessageOrigin,
  loadEnabledComposioTools,
  openComposioAuthPopup,
  requestComposioConnectLink,
  runComposioNaturalLanguageQuery,
  saveEnabledComposioTools,
  setCustomUserCloudId,
  syncReportsViaComposio,
  type ComposioClientStatus,
  type ComposioNaturalLanguageResponse,
  type ComposioToolCatalogItem,
  type ComposioToolkitItem,
} from '../utils/composioService';
import {
  getGoogleWorkspaceAccessToken,
  initGoogleWorkspaceAuth,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
} from '../utils/googleWorkspaceAuth';
import {
  createFollowupCalendarEvent,
  exportReportsToUserSheet,
  sendSummaryViaUserGmail,
  uploadReportSummaryToUserDrive,
} from '../utils/googleWorkspaceApi';

interface ComposioModalProps {
  isOpen: boolean;
  onClose: () => void;
  reports: ReportRecord[];
  thresholdMinutes: number;
  selectedMonth?: string;
  operatorProfile?: OperatorProfile;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

type ModalTab = 'nl_query' | 'tools' | 'my_google' | 'apps';

const QUICK_SYNC_TOOLKITS = ['gmail', 'slack', 'googledrive', 'github'] as const;

const TOOL_CATEGORIES = [
  { id: 'all', label: 'الكل' },
  { id: 'email', label: 'البريد الإلكتروني' },
  { id: 'calendar', label: 'التقويم' },
  { id: 'storage', label: 'التخزين والجداول' },
  { id: 'communication', label: 'التواصل' },
  { id: 'productivity', label: 'الإنتاجية' },
  { id: 'dev', label: 'المطورين' },
] as const;

const NL_PROMPT_PRESETS = [
  'تلخيص بلاغات مقاول الخريف لهذا الشهر',
  'ما هي البلاغات المتجاوزة لمدة 15 دقيقة وأكثر المواقع تأخيراً؟',
  'أعد تقريراً موجزاً لأحدث البلاغات المتأخرة مع الإفادة',
];

interface PendingWorkspaceConfirm {
  actionType: 'drive_upload' | 'sheets_export' | 'gmail_send' | 'calendar_event';
  title: string;
  description: string;
  payloadPreview: string;
  execute: (token: string) => Promise<void>;
}

export const ComposioModal: React.FC<ComposioModalProps> = ({
  isOpen,
  onClose,
  reports,
  thresholdMinutes,
  selectedMonth,
  operatorProfile,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('nl_query');
  const [cloudUserId, setCloudUserId] = useState<string>(() =>
    getOrCreateUserCloudId(operatorProfile)
  );
  const [cloudUserIdDraft, setCloudUserIdDraft] = useState<string>(cloudUserId);

  const [status, setStatus] = useState<ComposioClientStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [busyToolkit, setBusyToolkit] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
    fallbackUrl?: string;
    resultUrl?: string;
  } | null>(null);
  const [copiedCallback, setCopiedCallback] = useState<boolean>(false);
  const [customSlug, setCustomSlug] = useState<string>('');

  // Composio AI Tools Browser state
  const [toolsCatalog, setToolsCatalog] = useState<ComposioToolCatalogItem[]>([]);
  const [toolsLoading, setToolsLoading] = useState<boolean>(false);
  const [toolSearch, setToolSearch] = useState<string>('');
  const [toolCategory, setToolCategory] = useState<string>('all');
  const [enabledToolSlugs, setEnabledToolSlugs] = useState<string[]>(() =>
    loadEnabledComposioTools(cloudUserId)
  );

  // Natural Language Query state
  const [nlQuery, setNlQuery] = useState<string>('تلخيص بلاغات مقاول الخريف لهذا الشهر');
  const [nlBusy, setNlBusy] = useState<boolean>(false);
  const [nlResult, setNlResult] = useState<ComposioNaturalLanguageResponse | null>(null);

  // Quick report sync state
  const [syncToolkit, setSyncToolkit] = useState<string>('gmail');
  const [syncTarget, setSyncTarget] = useState<string>('');
  const [syncSubject, setSyncSubject] = useState<string>('');
  const [syncBody, setSyncBody] = useState<string>('');
  const [syncing, setSyncing] = useState<boolean>(false);

  // Personal 1P Google Workspace state (in-memory access token only)
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(() =>
    getGoogleWorkspaceAccessToken()
  );
  const [googleAuthBusy, setGoogleAuthBusy] = useState<boolean>(false);
  const [workspaceActionBusy, setWorkspaceActionBusy] = useState<boolean>(false);
  const [wsEmailTo, setWsEmailTo] = useState<string>('');
  const [wsCalendarTitle, setWsCalendarTitle] = useState<string>(
    'مراجعة البلاغات المتجاوزة لمدة الإسناد'
  );
  const [wsCalendarDate, setWsCalendarDate] = useState<string>(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  );
  const [wsCalendarTime, setWsCalendarTime] = useState<string>('10:00');
  const [pendingConfirm, setPendingConfirm] = useState<PendingWorkspaceConfirm | null>(null);

  // Advanced direct tool execution
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [toolSlugInput, setToolSlugInput] = useState<string>(
    'GITHUB_GET_THE_AUTHENTICATED_USER'
  );
  const [toolArgsInput, setToolArgsInput] = useState<string>('{}');
  const [executingTool, setExecutingTool] = useState<boolean>(false);
  const [toolOutput, setToolOutput] = useState<string | null>(null);

  const wasOpenRef = React.useRef<boolean>(false);
  const reportsRef = React.useRef(reports);
  reportsRef.current = reports;
  const thresholdMinutesRef = React.useRef(thresholdMinutes);
  thresholdMinutesRef.current = thresholdMinutes;

  useEffect(() => {
    const resolved = getOrCreateUserCloudId(operatorProfile);
    setCloudUserId(resolved);
    setCloudUserIdDraft(resolved);
    setEnabledToolSlugs(loadEnabledComposioTools(resolved));
  }, [operatorProfile]);

  useEffect(() => {
    if (!isOpen) return;
    const unsubscribe = initGoogleWorkspaceAuth(
      (user, token) => {
        setGoogleUser(user);
        setGoogleToken(token);
      },
      (user) => {
        setGoogleUser(user);
        setGoogleToken(getGoogleWorkspaceAccessToken());
      }
    );
    return unsubscribe;
  }, [isOpen]);

  const loadStatus = useCallback(
    async (targetUserId: string = cloudUserId) => {
      setLoading(true);
      try {
        const next = await fetchComposioStatus(targetUserId);
        setStatus(next);
        if (next.error) {
          setFeedback({ type: 'error', message: next.error });
        }
        const nextToolkits = Array.isArray(next?.toolkits) ? next.toolkits : [];
        const connectedQuick = nextToolkits.find(
          (t) =>
            t.connected &&
            QUICK_SYNC_TOOLKITS.includes(t.slug as (typeof QUICK_SYNC_TOOLKITS)[number])
        );
        if (connectedQuick) {
          setSyncToolkit(connectedQuick.slug);
        }
      } catch (err) {
        setFeedback({
          type: 'error',
          message: err instanceof Error ? err.message : 'تعذر تحميل حالة التكامل مع Composio.',
        });
      } finally {
        setLoading(false);
      }
    },
    [cloudUserId]
  );

  const loadToolsCatalog = useCallback(async () => {
    setToolsLoading(true);
    try {
      const res = await fetchComposioTools({ limit: 50 });
      setToolsCatalog(res.tools || []);
    } catch {
      // keep existing catalog on transient error
    } finally {
      setToolsLoading(false);
    }
  }, []);

  const loadStatusRef = React.useRef(loadStatus);
  loadStatusRef.current = loadStatus;
  const loadToolsCatalogRef = React.useRef(loadToolsCatalog);
  loadToolsCatalogRef.current = loadToolsCatalog;

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setFeedback(null);
    setToolOutput(null);
    setPendingConfirm(null);
    const preview = buildComposioReportsSummary(reportsRef.current, thresholdMinutesRef.current);
    setSyncSubject(preview.subject);
    setSyncBody(preview.summaryText);
    void loadStatusRef.current();
    void loadToolsCatalogRef.current();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleMessage = (event: MessageEvent) => {
      if (!isAllowedComposioMessageOrigin(event.origin)) return;
      const data = event.data as { type?: string; connectedAccountId?: string } | null;
      if (data && data.type === 'COMPOSIO_AUTH_SUCCESS') {
        const msg = 'تم ربط حسابك بنجاح عبر Composio وتحديث حالة التكامل.';
        setFeedback({ type: 'success', message: msg });
        onNotify?.('success', msg);
        void loadStatus();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isOpen, loadStatus, onNotify]);

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    return toolsCatalog.filter((tool) => {
      if (toolCategory !== 'all' && tool.category !== toolCategory) return false;
      if (!q) return true;
      return (
        tool.slug.toLowerCase().includes(q) ||
        tool.name.toLowerCase().includes(q) ||
        tool.nameAr.toLowerCase().includes(q) ||
        tool.descriptionAr.toLowerCase().includes(q) ||
        tool.toolkitSlug.toLowerCase().includes(q)
      );
    });
  }, [toolsCatalog, toolCategory, toolSearch]);

  if (!isOpen) return null;

  const handleApplyCloudUserId = () => {
    const next = setCustomUserCloudId(cloudUserIdDraft);
    if (!next) return;
    setCloudUserId(next);
    setEnabledToolSlugs(loadEnabledComposioTools(next));
    setFeedback({
      type: 'success',
      message: `تم التبديل إلى هوية المستخدم السحابية (${next}) — كل الحسابات المربوطة الآن خاصة بهذا المعرف.`,
    });
    void loadStatus(next);
  };

  const handleToggleToolActivation = (toolSlug: string) => {
    setEnabledToolSlugs((prev) => {
      const next = prev.includes(toolSlug)
        ? prev.filter((s) => s !== toolSlug)
        : [...prev, toolSlug];
      saveEnabledComposioTools(cloudUserId, next);
      return next;
    });
  };

  const handleRunNlQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = nlQuery.trim();
    if (!q || nlBusy) return;

    setNlBusy(true);
    setFeedback(null);
    try {
      const res = await runComposioNaturalLanguageQuery({
        query: q,
        userId: status?.userId || cloudUserId,
        selectedMonth,
        thresholdMinutes,
        enabledToolSlugs,
        reports,
      });
      setNlResult(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: res.error || 'تعذر تنفيذ الاستعلام الذكي.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر الاتصال بخدمة المساعد الذكي.',
      });
    } finally {
      setNlBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleAuthBusy(true);
    setFeedback(null);
    try {
      const res = await signInWithGoogleWorkspace();
      setGoogleUser(res.user);
      setGoogleToken(res.accessToken);
      if (!wsEmailTo && res.user.email) {
        setWsEmailTo(res.user.email);
      }
      const msg = `تم ربط حساب Google الشخصي (${res.user.email || res.user.displayName || 'مستخدم'}) بنجاح.`;
      setFeedback({ type: 'success', message: msg });
      onNotify?.('success', msg);
      void loadStatus();
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر حساب Google الشخصي.',
      });
    } finally {
      setGoogleAuthBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogleWorkspace();
    setGoogleUser(null);
    setGoogleToken(null);
    setPendingConfirm(null);
    setFeedback({ type: 'info', message: 'تم تسجيل الخروج من حساب Google الشخصي ومسح الرمز المؤقت.' });
  };

  const ensureGoogleTokenOrPrompt = async (): Promise<string | null> => {
    const existing = googleToken || getGoogleWorkspaceAccessToken();
    if (existing) return existing;
    setFeedback({
      type: 'info',
      message: 'يرجى الضغط على زر تسجيل الدخول بحساب Google أولاً لمنح الإذن لحسابك الشخصي.',
    });
    return null;
  };

  const requestWorkspaceConfirm = async (config: PendingWorkspaceConfirm) => {
    const token = await ensureGoogleTokenOrPrompt();
    if (!token) return;
    setPendingConfirm(config);
  };

  const handleConfirmWorkspaceAction = async () => {
    if (!pendingConfirm) return;
    const token = await ensureGoogleTokenOrPrompt();
    if (!token) {
      setPendingConfirm(null);
      return;
    }

    setWorkspaceActionBusy(true);
    setFeedback(null);
    try {
      await pendingConfirm.execute(token);
      setPendingConfirm(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر إتمام العملية على حساب Google.',
      });
    } finally {
      setWorkspaceActionBusy(false);
    }
  };

  const handleConnectToolkit = async (slug: string, authConfigId?: string) => {
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanSlug) return;

    setBusyToolkit(cleanSlug);
    setFeedback(null);
    try {
      const res = await requestComposioConnectLink({
        toolkitSlug: cleanSlug,
        userId: status?.userId || cloudUserId,
        authConfigId,
      });
      if (!res.ok || !res.redirectUrl) {
        setFeedback({
          type: 'error',
          message: res.error || `تعذر إنشاء رابط الربط لتطبيق ${cleanSlug}.`,
        });
        return;
      }

      const popupRes = openComposioAuthPopup(res.redirectUrl);
      if (!popupRes.opened) {
        setFeedback({
          type: 'info',
          message: 'حظر المتصفح النافذة المنبثقة — افتح رابط التفويض يدوياً ثم حدّث الحالة.',
          fallbackUrl: res.redirectUrl,
        });
      } else {
        setFeedback({
          type: 'info',
          message: `تم فتح نافذة التفويض لتطبيق (${cleanSlug}) بحساب المستخدم (${cloudUserId}). أكمل الربط ليتم التحديث تلقائياً.`,
          fallbackUrl: res.redirectUrl,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'فشل الاتصال بخادم Composio.',
      });
    } finally {
      setBusyToolkit(null);
    }
  };

  const handleDisconnect = async (toolkit: ComposioToolkitItem) => {
    if (!toolkit.connectedAccountId) return;
    setDisconnectingId(toolkit.connectedAccountId);
    setFeedback(null);
    try {
      const res = await disconnectComposioAccount(toolkit.connectedAccountId);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error || 'تعذر فصل الحساب.' });
        return;
      }
      const msg = `تم فصل حساب (${toolkit.name}) بنجاح.`;
      setFeedback({ type: 'success', message: msg });
      onNotify?.('info', msg);
      await loadStatus();
    } catch {
      setFeedback({ type: 'error', message: 'حدث خطأ أثناء فصل الحساب.' });
    } finally {
      setDisconnectingId(null);
    }
  };

  const handleSendSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncing(true);
    setFeedback(null);
    try {
      const selectedItem = (status?.toolkits || []).find((t) => t.slug === syncToolkit);
      const res = await syncReportsViaComposio({
        toolkitSlug: syncToolkit,
        userId: status?.userId || cloudUserId,
        connectedAccountId: selectedItem?.connectedAccountId,
        target: syncTarget.trim() || undefined,
        subject: syncSubject.trim(),
        summaryText: syncBody,
      });
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: res.error || 'تعذر إرسال ملخص البلاغات عبر Composio.',
        });
        return;
      }
      const msg = `تم إرسال ملخص البلاغات عبر ${selectedItem?.name || syncToolkit} بنجاح.`;
      setFeedback({ type: 'success', message: msg });
      onNotify?.('success', msg);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر تنفيذ المزامنة.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleExecuteCustomTool = async () => {
    const slug = toolSlugInput.trim().toUpperCase();
    if (!slug) {
      setFeedback({ type: 'error', message: 'يرجى إدخال اسم الأداة (Tool Slug).' });
      return;
    }

    let parsedArgs: Record<string, unknown> = {};
    try {
      const raw = toolArgsInput.trim() || '{}';
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setFeedback({
          type: 'error',
          message: 'المعطيات (Arguments) يجب أن تكون بصيغة كائن JSON صالح.',
        });
        return;
      }
      parsedArgs = parsed as Record<string, unknown>;
    } catch {
      setFeedback({ type: 'error', message: 'صيغة JSON في حقل المعطيات غير صحيحة.' });
      return;
    }

    setExecutingTool(true);
    setToolOutput(null);
    setFeedback(null);
    try {
      const res = await executeComposioTool({
        toolSlug: slug,
        userId: status?.userId || cloudUserId,
        argumentsPayload: parsedArgs,
      });
      setToolOutput(JSON.stringify(res, null, 2));
      if (res.ok) {
        setFeedback({ type: 'success', message: `تم تنفيذ الأداة ${slug} بنجاح.` });
      } else {
        setFeedback({ type: 'error', message: res.error || `فشل تنفيذ الأداة ${slug}.` });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر الاتصال بخدمة تنفيذ الأدوات.',
      });
    } finally {
      setExecutingTool(false);
    }
  };

  const handleCopyCallbackUrl = async () => {
    if (!status?.callbackUrl) return;
    try {
      await navigator.clipboard.writeText(status.callbackUrl);
      setCopiedCallback(true);
      setTimeout(() => setCopiedCallback(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const connectedQuickToolkits = (status?.toolkits || []).filter((t) =>
    QUICK_SYNC_TOOLKITS.includes(t.slug as (typeof QUICK_SYNC_TOOLKITS)[number])
  );
  const selectedSyncItem = (status?.toolkits || []).find((t) => t.slug === syncToolkit);
  const previewSummary = buildComposioReportsSummary(reports, thresholdMinutes);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="composio-modal-title"
      data-testid="composio-modal"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1E3A5F] text-white flex items-center justify-center shrink-0">
              <PlugZap className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="composio-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                مركز التكاملات السحابية والذكاء الاصطناعي (Composio &amp; Google)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                ربط حساباتك الشخصية (Drive, Sheets, Gmail, Calendar)، تفعيل أدوات الأتمتة، والاستعلام باللغة الطبيعية
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="composio-refresh-btn"
              disabled={loading}
              onClick={() => void loadStatus()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              aria-label="إغلاق نافذة Composio"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
          {(
            [
              { id: 'nl_query', label: 'المساعد الذكي (لغة طبيعية)', icon: Sparkles },
              { id: 'my_google', label: 'حسابي الشخصي في Google', icon: UserCheck },
              { id: 'tools', label: `أدوات Composio (${enabledToolSlugs.length})`, icon: Wrench },
              { id: 'apps', label: `ربط التطبيقات (${status?.connectedCount ?? 0})`, icon: Link2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`composio-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#1E3A5F] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Action Feedback */}
          {feedback && (
            <div
              data-testid="composio-feedback-banner"
              className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                  : feedback.type === 'error'
                  ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                  : 'border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
              <div className="flex items-center gap-2">
                {feedback.resultUrl && (
                  <a
                    href={feedback.resultUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                  >
                    <span>فتح الملف / الحدث</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {feedback.fallbackUrl && (
                  <a
                    href={feedback.fallbackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A5F] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#162D4A]"
                  >
                    <span>فتح رابط التفويض</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          {!googleUser && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 text-amber-900 dark:text-amber-200">
              <span>
                لتنفيذ المساعد الذكي أو ربط الأدوات السحابية عبر الخادم بشكل محمي، يرجى توثيق جلستك أولاً بتسجيل الدخول بحساب Google.
              </span>
              <button
                type="button"
                disabled={googleAuthBusy}
                onClick={() => void handleGoogleSignIn()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] hover:bg-[#162D4A] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{googleAuthBusy ? 'جاري التوثيق...' : 'تسجيل الدخول بحساب Google'}</span>
              </button>
            </div>
          )}

          {/* TAB 1: Natural Language AI Query */}
          {activeTab === 'nl_query' && (
            <div className="space-y-4" data-testid="composio-nl-panel">
              <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    <Sparkles className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
                    <span>واجهة الاستعلام والأتمتة باللغة الطبيعية</span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    الأدوات المفعّلة حالياً: <strong className="font-mono-num">{enabledToolSlugs.length}</strong>
                  </span>
                </div>

                <form onSubmit={handleRunNlQuery} className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      data-testid="composio-nl-input"
                      value={nlQuery}
                      onChange={(e) => setNlQuery(e.target.value)}
                      placeholder="مثال: تلخيص بلاغات مقاول الخريف لهذا الشهر..."
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                    />
                    <button
                      type="submit"
                      data-testid="composio-nl-submit"
                      disabled={nlBusy || !nlQuery.trim()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E3A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#162D4A] disabled:opacity-50 shrink-0"
                    >
                      <Sparkles className={`w-4 h-4 ${nlBusy ? 'animate-pulse' : ''}`} />
                      <span>{nlBusy ? 'جاري التحليل والتنفيذ...' : 'تنفيذ الطلب الذكي'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1">
                      أمثلة سريعة:
                    </span>
                    {NL_PROMPT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setNlQuery(preset)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </form>
              </div>

              {nlResult && (
                <div
                  data-testid="composio-nl-result"
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4"
                >
                  {nlResult.stats && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                        <span className="text-[10px] text-slate-500 block">إجمالي البلاغات المطابقة</span>
                        <strong className="font-mono-num text-base text-slate-900 dark:text-white">
                          {nlResult.stats.total}
                        </strong>
                      </div>
                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-300 block">
                          ضمن الحد (&le; {thresholdMinutes} د)
                        </span>
                        <strong className="font-mono-num text-base text-emerald-800 dark:text-emerald-200">
                          {nlResult.stats.onTime}
                        </strong>
                      </div>
                      <div className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 p-3">
                        <span className="text-[10px] text-red-700 dark:text-red-300 block">
                          متجاوزة (&gt; {thresholdMinutes} د)
                        </span>
                        <strong className="font-mono-num text-base text-red-800 dark:text-red-200">
                          {nlResult.stats.delayed}
                        </strong>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                        <span className="text-[10px] text-slate-500 block">متوسط تأخير الإسناد</span>
                        <strong className="font-mono-num text-base text-[#1E3A5F] dark:text-sky-300">
                          {nlResult.stats.avgDelayMinutes} د
                        </strong>
                      </div>
                    </div>
                  )}

                  {nlResult.answer && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-3.5 text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
                      {nlResult.answer}
                    </div>
                  )}

                  {nlResult.executedTools && nlResult.executedTools.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                        الأدوات المنفذة:
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {nlResult.executedTools.map((trace, i) => (
                          <span
                            key={`${trace.toolName}-${i}`}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                              trace.ok
                                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                                : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                            }`}
                          >
                            <code dir="ltr" className="font-mono text-[10px] font-bold">
                              {trace.toolName}
                            </code>
                            <span>· {trace.details}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Personal 1P Google Workspace OAuth (Each user connects THEIR OWN Google account) */}
          {activeTab === 'my_google' && (
            <div className="space-y-4" data-testid="composio-my-google-panel">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>ربط حساب Google الشخصي الخاص بالمستخدم</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    سجّل بحسابك الشخصي في Google لحفظ التقارير على <strong>Google Drive</strong> وتصديرها إلى <strong>Google Sheets</strong> وإرسالها عبر <strong>Gmail</strong> وجدولة مواعيد في <strong>Google Calendar</strong> باستخدام حسابك أنت فقط.
                  </p>
                </div>

                {googleUser && googleToken ? (
                  <div className="flex items-center gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-3.5 py-2">
                    <div className="text-right">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {googleUser.displayName || 'حساب Google متصل'}
                      </div>
                      <div dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {googleUser.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="google-workspace-signout-btn"
                      onClick={() => void handleGoogleSignOut()}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-800 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>خروج</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="google-workspace-signin-btn"
                    disabled={googleAuthBusy}
                    onClick={() => void handleGoogleSignIn()}
                    className="inline-flex items-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-xs hover:bg-slate-50 disabled:opacity-50"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                    <span>{googleAuthBusy ? 'جاري الربط...' : 'Sign in with Google — ربط حسابي'}</span>
                  </button>
                )}
              </div>

              {/* Explicit Confirmation Dialog for Workspace Mutations */}
              {pendingConfirm && (
                <div
                  data-testid="google-workspace-confirm-dialog"
                  className="rounded-xl border-2 border-[#1E3A5F] dark:border-sky-500 bg-sky-50/90 dark:bg-sky-950/60 p-4 space-y-3 shadow-md"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-sm font-bold text-[#1E3A5F] dark:text-sky-200">
                        تأكيد الإجراء على حسابك: {pendingConfirm.title}
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        {pendingConfirm.description}
                      </p>
                      <div className="rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-200">
                        {pendingConfirm.payloadPreview}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={workspaceActionBusy}
                      onClick={() => setPendingConfirm(null)}
                      className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      data-testid="google-workspace-confirm-proceed-btn"
                      disabled={workspaceActionBusy}
                      onClick={() => void handleConfirmWorkspaceAction()}
                      className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {workspaceActionBusy ? 'جاري التنفيذ...' : 'تأكيد وتنفيذ الآن'}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* 1. Google Drive Upload */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <HardDrive className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
                    <span>حفظ نسخة البلاغات على Google Drive الشخصي</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    يرفع ملف ملخص البلاغات ({reports.length} بلاغ) مباشرة إلى حساب Drive الخاص بك.
                  </p>
                  <button
                    type="button"
                    disabled={!googleToken || workspaceActionBusy}
                    onClick={() => {
                      const filename = `Balaghat_Summary_${new Date().toISOString().slice(0, 10)}.txt`;
                      void requestWorkspaceConfirm({
                        actionType: 'drive_upload',
                        title: 'رفع ملف إلى Google Drive',
                        description: `سيتم إنشاء ملف جديد في حسابك (${googleUser?.email || 'Google Drive'}).`,
                        payloadPreview: `اسم الملف: ${filename} · عدد البلاغات: ${reports.length}`,
                        execute: async (token) => {
                          const uploaded = await uploadReportSummaryToUserDrive(token, {
                            filename,
                            content: `${previewSummary.subject}\n\n${previewSummary.summaryText}`,
                          });
                          const msg = `تم حفظ الملف (${uploaded.name}) على Google Drive الخاص بك بنجاح.`;
                          setFeedback({
                            type: 'success',
                            message: msg,
                            resultUrl: uploaded.webViewLink,
                          });
                          onNotify?.('success', msg);
                        },
                      });
                    }}
                    className="w-full rounded-lg bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-50"
                  >
                    حفظ الملخص في حسابي على Drive
                  </button>
                </div>

                {/* 2. Google Sheets Export */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>إنشاء جدول بيانات في Google Sheets الشخصي</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    ينشئ جدول Google Sheets جديد في حسابك يحتوي على جميع البلاغات وحالة التأخير.
                  </p>
                  <button
                    type="button"
                    disabled={!googleToken || workspaceActionBusy}
                    onClick={() => {
                      const title = `سجل البلاغات الميدانية — ${new Date().toISOString().slice(0, 10)}`;
                      void requestWorkspaceConfirm({
                        actionType: 'sheets_export',
                        title: 'تصدير إلى Google Sheets',
                        description: `سيتم إنشاء جدول جديد في حسابك (${googleUser?.email || 'Google Sheets'}).`,
                        payloadPreview: `عنوان الجدول: ${title} · عدد الصفوف: ${reports.length}`,
                        execute: async (token) => {
                          const exported = await exportReportsToUserSheet(token, {
                            title,
                            reports,
                            thresholdMinutes,
                          });
                          const msg = `تم تصدير ${exported.rowsWritten} بلاغ إلى Google Sheets الخاص بك بنجاح.`;
                          setFeedback({
                            type: 'success',
                            message: msg,
                            resultUrl: exported.spreadsheetUrl,
                          });
                          onNotify?.('success', msg);
                        },
                      });
                    }}
                    className="w-full rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    تصدير البلاغات إلى Google Sheets
                  </button>
                </div>

                {/* 3. Gmail Send */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <Mail className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    <span>إرسال ملخص عبر بريدك الشخصي (Gmail)</span>
                  </div>
                  <input
                    type="email"
                    dir="ltr"
                    value={wsEmailTo}
                    onChange={(e) => setWsEmailTo(e.target.value)}
                    placeholder="recipient@example.com"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={!googleToken || !wsEmailTo.includes('@') || workspaceActionBusy}
                    onClick={() => {
                      void requestWorkspaceConfirm({
                        actionType: 'gmail_send',
                        title: 'إرسال بريد عبر Gmail',
                        description: `سيتم إرسال رسالة من حسابك (${googleUser?.email || 'Gmail'}) إلى المستلم المحدد.`,
                        payloadPreview: `إلى: ${wsEmailTo.trim()} · الموضوع: ${previewSummary.subject}`,
                        execute: async (token) => {
                          await sendSummaryViaUserGmail(token, {
                            to: wsEmailTo.trim(),
                            subject: previewSummary.subject,
                            body: previewSummary.summaryText,
                          });
                          const msg = `تم إرسال ملخص البلاغات عبر Gmail إلى (${wsEmailTo.trim()}) بنجاح.`;
                          setFeedback({ type: 'success', message: msg });
                          onNotify?.('success', msg);
                        },
                      });
                    }}
                    className="w-full rounded-lg bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-50"
                  >
                    إرسال الملخص عبر Gmail
                  </button>
                </div>

                {/* 4. Google Calendar Follow-up Event */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>جدولة متابعة في Google Calendar الشخصي</span>
                  </div>
                  <input
                    type="text"
                    value={wsCalendarTitle}
                    onChange={(e) => setWsCalendarTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      dir="ltr"
                      value={wsCalendarDate}
                      onChange={(e) => setWsCalendarDate(e.target.value)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="time"
                      dir="ltr"
                      value={wsCalendarTime}
                      onChange={(e) => setWsCalendarTime(e.target.value)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!googleToken || !wsCalendarTitle.trim() || workspaceActionBusy}
                    onClick={() => {
                      const startDate = new Date(`${wsCalendarDate}T${wsCalendarTime}:00`);
                      const endDate = new Date(startDate.getTime() + 30 * 60 * 1000);
                      void requestWorkspaceConfirm({
                        actionType: 'calendar_event',
                        title: 'إضافة موعد في Google Calendar',
                        description: `سيتم إضافة حدث جديد في تقويم حسابك (${googleUser?.email || 'Google Calendar'}).`,
                        payloadPreview: `العنوان: ${wsCalendarTitle.trim()} · التاريخ: ${wsCalendarDate} (${wsCalendarTime})`,
                        execute: async (token) => {
                          const ev = await createFollowupCalendarEvent(token, {
                            summary: wsCalendarTitle.trim(),
                            description: previewSummary.summaryText,
                            startIso: startDate.toISOString(),
                            endIso: endDate.toISOString(),
                          });
                          const msg = 'تمت جدولة موعد المتابعة في تقويم Google الخاص بك بنجاح.';
                          setFeedback({
                            type: 'success',
                            message: msg,
                            resultUrl: ev.htmlLink,
                          });
                          onNotify?.('success', msg);
                        },
                      });
                    }}
                    className="w-full rounded-lg bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-50"
                  >
                    إضافة موعد متابعة في التقويم
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Composio AI Tools Browser & Activator */}
          {activeTab === 'tools' && (
            <div className="space-y-4" data-testid="composio-tools-browser-panel">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    data-testid="composio-tools-search-input"
                    value={toolSearch}
                    onChange={(e) => setToolSearch(e.target.value)}
                    placeholder="ابحث عن أداة (بريد، تقويم، Gmail، Calendar، Drive...)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pr-9 pl-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {TOOL_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setToolCategory(cat.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        toolCategory === cat.id
                          ? 'bg-[#1E3A5F] text-white'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {toolsLoading ? (
                <div className="text-center py-8 text-xs text-slate-500">
                  جاري تحميل أدوات Composio المتاحة...
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredTools.map((tool) => {
                    const isEnabled = enabledToolSlugs.includes(tool.slug);
                    const toolkitConn = (status?.toolkits || []).find(
                      (tk) => tk.slug === tool.toolkitSlug
                    );
                    const isConnected = Boolean(toolkitConn?.connected);
                    return (
                      <div
                        key={tool.slug}
                        data-testid={`composio-tool-card-${tool.slug}`}
                        className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                          isEnabled
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                {tool.nameAr}
                              </div>
                              <div
                                dir="ltr"
                                className="text-[10px] font-mono text-slate-500 dark:text-slate-400"
                              >
                                {tool.slug}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                isConnected
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
                              }`}
                            >
                              {isConnected ? `${tool.toolkitSlug} متصل` : `${tool.toolkitSlug} غير مربوط`}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {tool.descriptionAr}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            data-testid={`composio-toggle-tool-${tool.slug}`}
                            onClick={() => handleToggleToolActivation(tool.slug)}
                            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                              isEnabled
                                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                : 'border border-[#1E3A5F] dark:border-sky-500 text-[#1E3A5F] dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40'
                            }`}
                          >
                            {isEnabled ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>مفعّلة للأتمتة</span>
                              </>
                            ) : (
                              <>
                                <Wrench className="w-3.5 h-3.5" />
                                <span>تفعيل الأداة</span>
                              </>
                            )}
                          </button>

                          {!isConnected && status?.configured && (
                            <button
                              type="button"
                              onClick={() => void handleConnectToolkit(tool.toolkitSlug)}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                            >
                              ربط
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Advanced Direct Tool Execution */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((prev) => !prev)}
                  className="w-full flex items-center justify-between px-4 py-3 text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span className="inline-flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                    <span>تنفيذ أداة Composio مباشرة (للمطورين)</span>
                  </span>
                  {showAdvanced ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>

                {showAdvanced && (
                  <div className="p-4 space-y-3 border-t border-slate-200 dark:border-slate-800">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          معرّف الأداة (Tool Slug):
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={toolSlugInput}
                          onChange={(e) => setToolSlugInput(e.target.value)}
                          placeholder="GMAIL_FETCH_EMAILS"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          disabled={!status?.configured || executingTool}
                          onClick={() => void handleExecuteCustomTool()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-50"
                        >
                          <Terminal className="w-3.5 h-3.5" />
                          <span>{executingTool ? 'جاري التنفيذ...' : 'تنفيذ الأداة'}</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        معاملات التنفيذ (JSON Arguments):
                      </label>
                      <textarea
                        rows={3}
                        dir="ltr"
                        value={toolArgsInput}
                        onChange={(e) => setToolArgsInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    {toolOutput && (
                      <pre
                        dir="ltr"
                        className="rounded-lg bg-slate-950 text-emerald-300 p-3 text-[11px] font-mono overflow-x-auto max-h-56"
                      >
                        {toolOutput}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: Connected Apps via Composio OAuth (Per-User Isolated) */}
          {activeTab === 'apps' && (
            <div className="space-y-4" data-testid="composio-apps-panel">
              {/* Per-user Cloud ID Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold ${
                      status?.configured
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                    }`}
                  >
                    {status?.configured ? 'خدمة Composio مفعّلة' : 'بانتظار ضبط COMPOSIO_API_KEY'}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">
                    معرّف حسابك الخاص:
                  </span>
                  <input
                    type="text"
                    dir="ltr"
                    value={cloudUserIdDraft}
                    onChange={(e) => setCloudUserIdDraft(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono text-slate-900 dark:text-slate-100 w-44"
                  />
                  <button
                    type="button"
                    onClick={handleApplyCloudUserId}
                    className="rounded-lg bg-[#1E3A5F] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#162D4A]"
                  >
                    حفظ المعرّف
                  </button>
                </div>

                {status?.callbackUrl && (
                  <div className="flex items-center gap-1.5 max-w-full">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      رابط العودة:
                    </span>
                    <code
                      dir="ltr"
                      className="truncate max-w-[230px] rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10px] font-mono text-slate-700 dark:text-slate-300"
                    >
                      {status.callbackUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyCallbackUrl()}
                      title="نسخ رابط العودة"
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      {copiedCallback ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              {status && !status.configured && (
                <div
                  data-testid="composio-unconfigured-notice"
                  className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-950 dark:text-amber-100 space-y-1.5"
                >
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>لتفعيل ربط التطبيقات عبر Composio أضف COMPOSIO_API_KEY في Secrets</span>
                  </div>
                  <p className="leading-relaxed opacity-90">
                    ويمكنك الآن استخدام تبويب <strong>«حسابي الشخصي في Google»</strong> لربط Google Drive وSheets وGmail وCalendar مباشرة بحسابك الشخصي دون الحاجة لمفتاح خارجي.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  التطبيقات المتاحة للربط لحسابك ({cloudUserId})
                </h3>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={customSlug}
                    onChange={(e) => setCustomSlug(e.target.value)}
                    placeholder="تطبيق مخصص: trello, linear..."
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 w-52"
                  />
                  <button
                    type="button"
                    disabled={!status?.configured || !customSlug.trim() || busyToolkit !== null}
                    onClick={() => void handleConnectToolkit(customSlug)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 dark:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>ربط تطبيق</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {(status?.toolkits || []).map((toolkit) => {
                  const isBusy = busyToolkit === toolkit.slug;
                  const isDisconnecting = disconnectingId === toolkit.connectedAccountId;
                  return (
                    <div
                      key={toolkit.slug}
                      data-testid={`composio-toolkit-card-${toolkit.slug}`}
                      className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                        toolkit.connected
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {toolkit.nameAr}
                            </div>
                            <div
                              dir="ltr"
                              className="text-[10px] font-mono text-slate-500 dark:text-slate-400"
                            >
                              {toolkit.slug}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                              toolkit.connected
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {toolkit.connected ? 'متصل' : 'غير مربوط'}
                          </span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                          {toolkit.descriptionAr}
                        </p>
                        {toolkit.connectedAccountId && (
                          <div
                            dir="ltr"
                            className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate"
                            title={toolkit.connectedAccountId}
                          >
                            ID: {toolkit.connectedAccountId}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          data-testid={`composio-connect-${toolkit.slug}`}
                          disabled={!status?.configured || isBusy}
                          onClick={() =>
                            void handleConnectToolkit(toolkit.slug, toolkit.authConfigId)
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-50"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>
                            {isBusy
                              ? 'جاري الفتح...'
                              : toolkit.connected
                              ? 'إعادة الربط'
                              : 'ربط الآن'}
                          </span>
                        </button>

                        {toolkit.connected && toolkit.connectedAccountId && (
                          <button
                            type="button"
                            data-testid={`composio-disconnect-${toolkit.slug}`}
                            disabled={isDisconnecting}
                            onClick={() => void handleDisconnect(toolkit)}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                          >
                            <Unlink className="w-3.5 h-3.5" />
                            <span>{isDisconnecting ? '...' : 'فصل'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Quick Report Summary Sync */}
              <form
                onSubmit={handleSendSync}
                data-testid="composio-quick-sync-form"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <Send className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
                    <span>إرسال ملخص البلاغات عبر تطبيق Composio مربوط</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    عدد البلاغات المشمولة:{' '}
                    <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                      {reports.length}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      التطبيق المستهدف:
                    </label>
                    <select
                      value={syncToolkit}
                      onChange={(e) => setSyncToolkit(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {(connectedQuickToolkits.length > 0
                        ? connectedQuickToolkits
                        : QUICK_SYNC_TOOLKITS.map((slug) => ({
                            slug,
                            name: slug.toUpperCase(),
                            connected: false,
                          }))
                      ).map((item) => (
                        <option key={item.slug} value={item.slug}>
                          {item.name} {item.connected ? '(متصل)' : '(غير مربوط)'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {syncToolkit === 'gmail'
                        ? 'البريد المستلم:'
                        : syncToolkit === 'slack'
                        ? 'قناة Slack:'
                        : syncToolkit === 'googledrive'
                        ? 'اسم الملف على Drive (اختياري):'
                        : 'الهدف (اختياري):'}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={syncTarget}
                      onChange={(e) => setSyncTarget(e.target.value)}
                      placeholder={
                        syncToolkit === 'gmail'
                          ? 'supervisor@company.com'
                          : syncToolkit === 'slack'
                          ? '#field-alerts'
                          : syncToolkit === 'googledrive'
                          ? 'Balaghat_Summary.txt'
                          : ''
                      }
                      disabled={syncToolkit === 'github'}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      عنوان التقرير:
                    </label>
                    <input
                      type="text"
                      value={syncSubject}
                      onChange={(e) => setSyncSubject(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    معاينة نص الملخص:
                  </label>
                  <textarea
                    rows={3}
                    value={syncBody}
                    onChange={(e) => setSyncBody(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-200 leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedSyncItem?.connected
                      ? `الحساب مربوط وجاهز (${selectedSyncItem.name}).`
                      : `تنبيه: يرجى ربط (${syncToolkit}) أولاً قبل الإرسال الفعلي.`}
                  </span>
                  <button
                    type="submit"
                    data-testid="composio-sync-submit-btn"
                    disabled={!status?.configured || !selectedSyncItem?.connected || syncing}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{syncing ? 'جاري الإرسال...' : 'إرسال الملخص الآن'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
