import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X,
  Link2,
  Unlink,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Copy,
  Check,
  PlugZap,
  Sparkles,
  Wrench,
  Search,
} from 'lucide-react';
import type { ReportRecord } from '../utils/reportLogic';
import type { OperatorProfile } from '../utils/operatorProfile';
import {
  disconnectComposioAccount,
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
  type ComposioClientStatus,
  type ComposioNaturalLanguageResponse,
  type ComposioToolCatalogItem,
  type ComposioToolkitItem,
} from '../utils/composioService';
import { useLanguage } from '../utils/i18n';
import { toProviderFacingError } from '../utils/providerError';

interface ComposioModalProps {
  isOpen: boolean;
  onClose: () => void;
  reports: ReportRecord[];
  thresholdMinutes: number;
  selectedMonth?: string;
  operatorProfile?: OperatorProfile;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

type ModalTab = 'nl_query' | 'tools' | 'apps';

const isGoogleToolkitSlug = (slug: string) => /^(?:google|gmail)/i.test(slug.trim().replace(/[^a-z0-9]/gi, ''));
const TOOL_CATEGORIES = [
  { id: 'all', ar: 'الكل', en: 'All' },
  { id: 'email', ar: 'البريد الإلكتروني', en: 'Email' },
  { id: 'calendar', ar: 'التقويم', en: 'Calendar' },
  { id: 'storage', ar: 'التخزين', en: 'Storage' },
  { id: 'communication', ar: 'التواصل', en: 'Communication' },
  { id: 'productivity', ar: 'الإنتاجية', en: 'Productivity' },
  { id: 'dev', ar: 'المطورين', en: 'Developer' },
] as const;

const NL_PROMPT_PRESETS = {
  ar: [
    'تلخيص بلاغات مقاول الخريف لهذا الشهر',
    'ما هي البلاغات المتجاوزة لمدة 15 دقيقة وأكثر المواقع تأخيراً؟',
    'أعد تقريراً موجزاً لأحدث البلاغات المتأخرة مع الإفادة',
  ],
  en: [
    'Summarize contractor Al-Khorayef reports for this month',
    'Which reports exceeded 15 minutes and what are the most delayed locations?',
    'Prepare a brief summary of the latest delayed reports with remarks',
  ],
} as const;

export function isComposioAuthFailureMessage(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const message = data as { type?: unknown; status?: unknown };
  const status = typeof message.status === 'string' ? message.status.toLowerCase() : '';
  return message.type === 'COMPOSIO_AUTH_FAILURE' || ['failed', 'failure', 'error'].includes(status);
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
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const safeError = (raw: unknown, fallback: string) =>
    toProviderFacingError(raw, fallback, isEn);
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
  const [nlQuery, setNlQuery] = useState<string>(() =>
    isEn ? NL_PROMPT_PRESETS.en[0] : NL_PROMPT_PRESETS.ar[0]
  );
  const [nlBusy, setNlBusy] = useState<boolean>(false);
  const [nlResult, setNlResult] = useState<ComposioNaturalLanguageResponse | null>(null);

  const wasOpenRef = React.useRef<boolean>(false);

  useEffect(() => {
    const resolved = getOrCreateUserCloudId(operatorProfile);
    setCloudUserId(resolved);
    setCloudUserIdDraft(resolved);
    setEnabledToolSlugs(loadEnabledComposioTools(resolved));
  }, [operatorProfile]);



  const loadStatus = useCallback(
    async (targetUserId: string = cloudUserId) => {
      setLoading(true);
      try {
        const next = await fetchComposioStatus(targetUserId, language);
        setStatus(next);
        if (next.error) {
          setFeedback({ type: 'error', message: safeError(next.error, isEn ? 'Could not load Composio integration status.' : 'تعذر تحميل حالة تكامل Composio.') });
        }
      } catch (err) {
        setFeedback({
          type: 'error',
          message:
            safeError(err, isEn ? 'Could not load Composio integration status.' : 'تعذر تحميل حالة تكامل Composio.'),
        });
      } finally {
        setLoading(false);
      }
    },
    [cloudUserId, isEn, language]
  );

  const loadToolsCatalog = useCallback(async () => {
    setToolsLoading(true);
    try {
      const res = await fetchComposioTools({ limit: 50, lang: language });
      setToolsCatalog(res.tools || []);
    } catch {
      // keep existing catalog on transient error
    } finally {
      setToolsLoading(false);
    }
  }, [language]);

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
    void loadStatusRef.current();
    void loadToolsCatalogRef.current();
  }, [isOpen, language]);

  useEffect(() => {
    if (!isOpen) return;
    const handleMessage = (event: MessageEvent) => {
      if (!isAllowedComposioMessageOrigin(event.origin)) return;
      const data = event.data as {
        type?: string;
        status?: string;
        connectedAccountId?: string;
      } | null;
      if (isComposioAuthFailureMessage(data)) {
        setFeedback({
          type: 'error',
          message: isEn
            ? 'Account linking failed. Please try again and refresh the integration status.'
            : 'تعذر ربط الحساب. يرجى المحاولة مرة أخرى ثم تحديث حالة التكامل.',
        });
        return;
      }
      if (data && data.type === 'COMPOSIO_AUTH_SUCCESS') {
        const msg = isEn
          ? 'Your account was linked via Composio and status refreshed.'
          : 'تم ربط حسابك بنجاح عبر Composio وتحديث حالة التكامل.';
        setFeedback({ type: 'success', message: msg });
        onNotify?.('success', msg);
        void loadStatus();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isOpen, isEn, loadStatus, onNotify]);

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    return toolsCatalog.filter((tool) => {
      if (toolCategory !== 'all' && tool.category !== toolCategory) return false;
      if (!q) return true;
      return (
        tool.slug.toLowerCase().includes(q) ||
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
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
      message: isEn
        ? `Switched to cloud identity (${next}) — linked accounts are isolated to this ID.`
        : `تم التبديل إلى هوية المستخدم السحابية (${next}) — كل الحسابات المربوطة الآن خاصة بهذا المعرف.`,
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
        lang: language,
      });
      setNlResult(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message:
            safeError(res.error, isEn ? 'Could not run the AI query.' : 'تعذر تنفيذ الاستعلام الذكي.'),
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          safeError(err, isEn ? 'Could not reach the AI assistant service.' : 'تعذر الاتصال بخدمة المساعد الذكي.'),
      });
    } finally {
      setNlBusy(false);
    }
  };

  const handleConnectToolkit = async (slug: string, authConfigId?: string) => {
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanSlug) return;
    if (isGoogleToolkitSlug(cleanSlug)) {
      setFeedback({
        type: 'error',
        message: isEn ? 'Google integrations are temporarily unavailable.' : 'تكاملات Google متوقفة مؤقتًا.',
      });
      return;
    }

    setBusyToolkit(cleanSlug);
    setFeedback(null);
    try {
      const res = await requestComposioConnectLink({
        toolkitSlug: cleanSlug,
        userId: status?.userId || cloudUserId,
        authConfigId,
        lang: language,
      });
      if (!res.ok || !res.redirectUrl) {
        setFeedback({
          type: 'error',
          message:
            safeError(res.error, isEn
            ? `Could not generate an authorization link for ${cleanSlug}.`
            : `تعذر إنشاء رابط تفويض للتطبيق ${cleanSlug}.` ),
        });
        return;
      }

      const popupRes = openComposioAuthPopup(res.redirectUrl);
      if (!popupRes.opened) {
        setFeedback({
          type: 'info',
          message: isEn
            ? 'Popup blocked by browser — open the authorization link manually and refresh status.'
            : 'حظر المتصفح النافذة المنبثقة — افتح رابط التفويض يدوياً ثم حدّث الحالة.',
          fallbackUrl: res.redirectUrl,
        });
      } else {
        setFeedback({
          type: 'info',
          message: isEn
            ? `Authorization window opened for (${cleanSlug}) under user (${cloudUserId}). Status updates automatically once finished.`
            : `تم فتح نافذة التفويض لتطبيق (${cleanSlug}) بحساب المستخدم (${cloudUserId}). أكمل الربط ليتم التحديث تلقائياً.`,
          fallbackUrl: res.redirectUrl,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          safeError(err, isEn ? 'Could not connect to the Composio service.' : 'تعذر الاتصال بخدمة Composio.'),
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
        setFeedback({
          type: 'error',
          message: safeError(res.error, isEn ? 'Could not disconnect the account.' : 'تعذر فصل الحساب.'),
        });
        return;
      }
      const msg = isEn
        ? `Disconnected (${toolkit.name}) account successfully.`
        : `تم فصل حساب (${toolkit.name}) بنجاح.`;
      setFeedback({ type: 'success', message: msg });
      onNotify?.('info', msg);
      await loadStatus();
    } catch {
      setFeedback({
        type: 'error',
        message: isEn ? 'Error disconnecting account.' : 'حدث خطأ أثناء فصل الحساب.',
      });
    } finally {
      setDisconnectingId(null);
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

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="composio-modal-title"
      dir={isRtl ? 'rtl' : 'ltr'}
      data-testid="composio-modal"
    >
      <div className="bg-white dark:bg-slate-900 rounded-none sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full sm:max-w-5xl h-[100dvh] sm:h-auto max-h-[100dvh] sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1E3A5F] text-white flex items-center justify-center shrink-0">
              <PlugZap className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="composio-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {isEn
                  ? 'Cloud Integrations & AI Hub (Composio)'
                  : 'مركز التكاملات السحابية والذكاء الاصطناعي (Composio)'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Connect supported apps, enable automation tools, and run natural-language queries'
                  : 'ربط التطبيقات المتاحة وتفعيل أدوات الأتمتة والاستعلام باللغة الطبيعية'}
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
              <span>{isEn ? 'Refresh' : 'تحديث'}</span>
            </button>
            <button
              type="button"
              aria-label={isEn ? 'Close Composio dialog' : 'إغلاق نافذة Composio'}
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="shrink-0 grid grid-cols-2 gap-1.5 px-3 py-2.5 sm:flex sm:flex-wrap sm:px-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
          {(
            [
              {
                id: 'nl_query',
                label: isEn ? 'AI Assistant (Natural Language)' : 'المساعد الذكي (لغة طبيعية)',
                icon: Sparkles,
              },
              {
                id: 'tools',
                label: isEn
                  ? `Composio Tools (${enabledToolSlugs.length})`
                  : `أدوات Composio (${enabledToolSlugs.length})`,
                icon: Wrench,
              },
              {
                id: 'apps',
                label: isEn
                  ? `Connect Apps (${status?.connectedCount ?? 0})`
                  : `ربط التطبيقات (${status?.connectedCount ?? 0})`,
                icon: Link2,
              },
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
                className={`inline-flex min-w-0 w-full sm:w-auto items-center justify-start sm:justify-center gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-2 min-h-[40px] text-[11px] sm:text-xs leading-snug text-start transition-colors ${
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
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5 space-y-4 sm:space-y-5">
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
                <span dir="auto">{feedback.message}</span>
              </div>
              <div className="flex items-center gap-2">
                {feedback.resultUrl && (
                  <a
                    href={feedback.resultUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                  >
                    <span>{isEn ? 'Open File / Event' : 'فتح الملف / الحدث'}</span>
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
                    <span>{isEn ? 'Open Auth Link' : 'فتح رابط التفويض'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* TAB 1: Natural Language AI Query */}
          {activeTab === 'nl_query' && (
            <div className="space-y-4" data-testid="composio-nl-panel">
              <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    <Sparkles className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
                    <span>
                      {isEn
                        ? 'Natural Language Query & Automation'
                        : 'واجهة الاستعلام والأتمتة باللغة الطبيعية'}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    {isEn ? 'Enabled tools:' : 'الأدوات المفعّلة حالياً:'}{' '}
                    <strong className="font-mono-num">{enabledToolSlugs.length}</strong>
                  </span>
                </div>

                <form onSubmit={handleRunNlQuery} className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      data-testid="composio-nl-input"
                      value={nlQuery}
                      dir="auto"
                      onChange={(e) => setNlQuery(e.target.value)}
                      placeholder={
                        isEn
                          ? 'Example: Summarize contractor reports for this month...'
                          : 'مثال: تلخيص بلاغات مقاول الخريف لهذا الشهر...'
                      }
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20"
                    />
                    <button
                      type="submit"
                      data-testid="composio-nl-submit"
                      disabled={nlBusy || !nlQuery.trim()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E3A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#162D4A] disabled:opacity-50 shrink-0"
                    >
                      <Sparkles className={`w-4 h-4 ${nlBusy ? 'animate-pulse' : ''}`} />
                      <span>
                        {nlBusy
                          ? isEn
                            ? 'Analyzing & Running...'
                            : 'جاري التحليل والتنفيذ...'
                          : isEn
                          ? 'Run AI Request'
                          : 'تنفيذ الطلب الذكي'}
                      </span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 me-1">
                      {isEn ? 'Quick prompts:' : 'أمثلة سريعة:'}
                    </span>
                    {(isEn ? NL_PROMPT_PRESETS.en : NL_PROMPT_PRESETS.ar).map((preset) => (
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
                        <span className="text-[10px] text-slate-500 block">
                          {isEn ? 'Matching Reports' : 'إجمالي البلاغات المطابقة'}
                        </span>
                        <strong className="font-mono-num text-base text-slate-900 dark:text-white">
                          {nlResult.stats.total}
                        </strong>
                      </div>
                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-300 block">
                          {isEn
                            ? `Within Limit (<= ${thresholdMinutes}m)`
                            : `ضمن الحد (≤ ${thresholdMinutes} د)`}
                        </span>
                        <strong className="font-mono-num text-base text-emerald-800 dark:text-emerald-200">
                          {nlResult.stats.onTime}
                        </strong>
                      </div>
                      <div className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 p-3">
                        <span className="text-[10px] text-red-700 dark:text-red-300 block">
                          {isEn
                            ? `Exceeded (> ${thresholdMinutes}m)`
                            : `متجاوزة (> ${thresholdMinutes} د)`}
                        </span>
                        <strong className="font-mono-num text-base text-red-800 dark:text-red-200">
                          {nlResult.stats.delayed}
                        </strong>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                        <span className="text-[10px] text-slate-500 block">
                          {isEn ? 'Avg Assignment Delay' : 'متوسط تأخير الإسناد'}
                        </span>
                        <strong className="font-mono-num text-base text-[#1E3A5F] dark:text-sky-300">
                          {nlResult.stats.avgDelayMinutes} {isEn ? 'm' : 'د'}
                        </strong>
                      </div>
                    </div>
                  )}

                  {nlResult.answer && (
                    <div dir="auto" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-3.5 text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
                      {nlResult.answer}
                    </div>
                  )}

                  {nlResult.executedTools && nlResult.executedTools.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                        {isEn ? 'Executed Tools:' : 'الأدوات المنفذة:'}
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

          {/* TAB 3: Composio AI Tools Browser & Activator */}
          {activeTab === 'tools' && (
            <div className="space-y-4" data-testid="composio-tools-browser-panel">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
                <div className="relative flex-1 min-w-[220px]">
                  <Search
                    className={`w-4 h-4 text-slate-400 absolute ${
                      isRtl ? 'right-3' : 'left-3'
                    } top-1/2 -translate-y-1/2`}
                  />
                  <input
                    type="text"
                    data-testid="composio-tools-search-input"
                    value={toolSearch}
                    dir="auto"
                    onChange={(e) => setToolSearch(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Search supported tools (Slack, Notion, GitHub...)'
                        : 'ابحث عن الأدوات المتاحة (Slack، Notion، GitHub...)'
                    }
                    className={`w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 ${
                      isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                    } py-2 text-xs text-slate-900 dark:text-slate-100`}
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
                      {isEn ? cat.en : cat.ar}
                    </button>
                  ))}
                </div>
              </div>

              {toolsLoading ? (
                <div className="text-center py-8 text-xs text-slate-500">
                  {isEn ? 'Loading available Composio tools...' : 'جاري تحميل أدوات Composio المتاحة...'}
                </div>
              ) : filteredTools.length === 0 ? (
                <div
                  data-testid="composio-no-allowlisted-tools"
                  className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  {isEn
                    ? 'No Composio tools are enabled by the server allowlist.'
                    : 'لا توجد أدوات Composio مفعّلة في قائمة السماح على الخادم.'}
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
                      <div dir="auto" className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {isEn ? tool.name : tool.nameAr}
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
                              {isConnected
                                ? `${tool.toolkitSlug} ${isEn ? 'Connected' : 'متصل'}`
                                : `${tool.toolkitSlug} ${isEn ? 'Not Linked' : 'غير مربوط'}`}
                            </span>
                          </div>
                          <p dir="auto" className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {isEn ? tool.description : tool.descriptionAr || tool.description}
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
                                <span>{isEn ? 'Enabled' : 'مفعّلة للأتمتة'}</span>
                              </>
                            ) : (
                              <>
                                <Wrench className="w-3.5 h-3.5" />
                                <span>{isEn ? 'Enable Tool' : 'تفعيل الأداة'}</span>
                              </>
                            )}
                          </button>

                          {!isConnected && status?.configured && (
                            <button
                              type="button"
                              onClick={() => void handleConnectToolkit(tool.toolkitSlug)}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                            >
                              {isEn ? 'Connect' : 'ربط'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

            </div>
          )}

          {/* TAB 4: Connected Apps via Composio OAuth */}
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
                    {status?.configured
                      ? isEn
                        ? 'Composio Enabled'
                        : 'خدمة Composio مفعّلة'
                      : isEn
                      ? 'Awaiting COMPOSIO_API_KEY'
                      : 'بانتظار ضبط COMPOSIO_API_KEY'}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">
                    {isEn ? 'Your Cloud ID:' : 'معرّف حسابك الخاص:'}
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
                    {isEn ? 'Save ID' : 'حفظ المعرّف'}
                  </button>
                </div>

                {status?.callbackUrl && (
                  <div className="flex items-center gap-1.5 max-w-full">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {isEn ? 'Callback URL:' : 'رابط العودة:'}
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
                      title={isEn ? 'Copy Callback URL' : 'نسخ رابط العودة'}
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
                    <span>
                      {isEn
                        ? 'To enable Composio app linking, configure COMPOSIO_API_KEY in server environment secrets.'
                        : 'لتفعيل ربط التطبيقات عبر Composio أضف COMPOSIO_API_KEY في Secrets'}
                    </span>
                  </div>
                  <p className="leading-relaxed opacity-90">
                    {isEn ? (
                      <>
                        Google account features are temporarily hidden while account linking is being reviewed.
                      </>
                    ) : (
                      <>
                        أُخفيت ميزات حساب Google مؤقتًا إلى حين مراجعة مسار ربط الحساب.
                      </>
                    )}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isEn
                    ? `Available Apps for (${cloudUserId})`
                    : `التطبيقات المتاحة للربط لحسابك (${cloudUserId})`}
                </h3>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={customSlug}
                    onChange={(e) => setCustomSlug(e.target.value)}
                    placeholder={isEn ? 'Custom slug: trello, linear...' : 'تطبيق مخصص: trello, linear...'}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 w-52"
                  />
                  <button
                    type="button"
                    disabled={!status?.configured || !customSlug.trim() || busyToolkit !== null}
                    onClick={() => void handleConnectToolkit(customSlug)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 dark:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Connect App' : 'ربط تطبيق'}</span>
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
                            <div dir="auto" className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {isEn ? toolkit.name : toolkit.nameAr || toolkit.name}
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
                            {toolkit.connected
                              ? isEn
                                ? 'Connected'
                                : 'متصل'
                              : isEn
                              ? 'Not Linked'
                              : 'غير مربوط'}
                          </span>
                        </div>
                        <p dir="auto" className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                          {isEn
                            ? `Connect your ${toolkit.name} account.`
                            : toolkit.descriptionAr || `اربط حساب ${toolkit.nameAr || toolkit.name}.`}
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
                              ? isEn
                                ? 'Opening...'
                                : 'جاري الفتح...'
                              : toolkit.connected
                              ? isEn
                                ? 'Reconnect'
                                : 'إعادة الربط'
                              : isEn
                              ? 'Connect Now'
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
                            <span>{isDisconnecting ? '...' : isEn ? 'Unlink' : 'فصل'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>


            </div>
          )}
        </div>
      </div>
    </div>
  );
};
