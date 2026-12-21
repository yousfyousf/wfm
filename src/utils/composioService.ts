import { classifyReportDelay, type ReportRecord } from './reportLogic';
import {
  deleteJsonFromBackendEndpoints,
  detectClientRuntimeKind,
  getJsonFromBackendEndpoints,
  postJsonToBackendEndpoints,
  resolvePrimaryCloudUrl,
} from './telemetrySync';

export interface ComposioToolkitItem {
  slug: string;
  name: string;
  nameAr: string;
  descriptionAr: string;
  category: 'storage' | 'communication' | 'productivity' | 'dev';
  connected: boolean;
  connectedAccountId?: string;
  connectionStatus?: string;
  authConfigId?: string;
  suggestedToolSlug?: string;
}

export interface ComposioConnectedAccount {
  id: string;
  toolkitSlug: string;
  status: string;
  userId?: string;
  authConfigId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ComposioClientStatus {
  configured: boolean;
  userId: string;
  callbackUrl: string;
  connectedCount: number;
  connectedAccounts: ComposioConnectedAccount[];
  toolkits: ComposioToolkitItem[];
  error?: string;
}

export interface ComposioConnectResult {
  ok: boolean;
  configured: boolean;
  toolkitSlug: string;
  authConfigId?: string;
  connectedAccountId?: string;
  redirectUrl?: string;
  expiresAt?: string;
  error?: string;
}

export interface ComposioExecuteResult {
  ok: boolean;
  toolSlug: string;
  data?: unknown;
  error?: string;
  statusCode?: number;
}

function getComposioCallbackUrl(): string {
  const runtime = detectClientRuntimeKind();
  if (runtime === 'electron' || runtime === 'capacitor') {
    return resolvePrimaryCloudUrl('/api/composio/callback');
  }
  return '/api/composio/callback';
}

async function buildComposioAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (typeof window !== 'undefined') {
    try {
      const { getCurrentFirebaseIdToken } = await import('./googleWorkspaceAuth');
      const idToken = await getCurrentFirebaseIdToken();
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }
    } catch {
      // ignore if running in pure node unit test environment
    }
  }
  return headers;
}

const COMPOSIO_REQUEST_TIMEOUT_MS = 6000;

export async function fetchComposioStatus(
  userId?: string,
  lang: 'ar' | 'en' = 'ar'
): Promise<ComposioClientStatus> {
  const isEn = lang === 'en';
  const defaultCallbackUrl = getComposioCallbackUrl();

  try {
    const q = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    const headers = await buildComposioAuthHeaders();
    const outcome = await getJsonFromBackendEndpoints<Partial<ComposioClientStatus>>(
      `/api/composio/status${q}`,
      { timeoutMs: COMPOSIO_REQUEST_TIMEOUT_MS, headers }
    );
    const raw = outcome.data || {};
    if (outcome.statusCode === 401) {
      return {
        configured: false,
        userId: userId || 'balaghat_operator',
        callbackUrl: defaultCallbackUrl,
        connectedCount: 0,
        connectedAccounts: [],
        toolkits: [],
        error:
          raw?.error ||
          (isEn
            ? 'Please sign in with the application or owner account first to view cloud integrations.'
            : 'يرجى تسجيل الدخول بحساب التطبيق أو المالك أولاً لعرض التكاملات السحابية.'),
      };
    }
    if (!outcome.ok && !raw?.error) {
      return {
        configured: false,
        userId: userId || 'balaghat_operator',
        callbackUrl: defaultCallbackUrl,
        connectedCount: 0,
        connectedAccounts: [],
        toolkits: [],
        error:
          outcome.error ||
          (isEn ? 'Could not load Composio integration status.' : 'تعذر جلب حالة التكامل مع Composio.'),
      };
    }
    return {
      configured: Boolean(raw?.configured),
      userId:
        typeof raw?.userId === 'string' && raw.userId
          ? raw.userId
          : userId || 'balaghat_operator',
      callbackUrl:
        typeof raw?.callbackUrl === 'string' && raw.callbackUrl
          ? raw.callbackUrl
          : defaultCallbackUrl,
      connectedCount: Number(raw?.connectedCount || 0),
      connectedAccounts: Array.isArray(raw?.connectedAccounts)
        ? raw.connectedAccounts
        : [],
      toolkits: Array.isArray(raw?.toolkits) ? raw.toolkits : [],
      error: raw?.error,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      configured: false,
      userId: userId || 'balaghat_operator',
      callbackUrl: defaultCallbackUrl,
      connectedCount: 0,
      connectedAccounts: [],
      toolkits: [],
        error: isAbort
          ? isEn
          ? 'Composio status request timed out. Check your connection or application session.'
          : 'انتهت مهلة فحص حالة Composio. تحقق من الاتصال أو جلسة التطبيق.'
        : isEn
        ? 'Could not reach the Composio server right now.'
        : 'تعذر الاتصال بخادم Composio حالياً.',
    };
  }
}

export async function requestComposioConnectLink(params: {
  toolkitSlug: string;
  userId?: string;
  authConfigId?: string;
  lang?: 'ar' | 'en';
}): Promise<ComposioConnectResult> {
  const headers = await buildComposioAuthHeaders();
  const outcome = await postJsonToBackendEndpoints<ComposioConnectResult>(
    '/api/composio/connect',
    {
      toolkitSlug: params.toolkitSlug,
      userId: params.userId,
      authConfigId: params.authConfigId,
    },
    { timeoutMs: 8000, headers }
  );
  if (outcome.data) return outcome.data;
  return {
    ok: false,
    configured: false,
    toolkitSlug: params.toolkitSlug,
    error: outcome.error,
  };
}

export async function disconnectComposioAccount(
  connectedAccountId: string
): Promise<{ ok: boolean; error?: string }> {
  const headers = await buildComposioAuthHeaders();
  const outcome = await deleteJsonFromBackendEndpoints<{ ok: boolean; error?: string }>(
    `/api/composio/connected-accounts/${encodeURIComponent(connectedAccountId)}`,
    { timeoutMs: 8000, headers }
  );
  return outcome.data || { ok: outcome.ok, error: outcome.error };
}

export async function executeComposioTool(params: {
  toolSlug: string;
  userId?: string;
  connectedAccountId?: string;
  argumentsPayload?: Record<string, unknown>;
}): Promise<ComposioExecuteResult> {
  const headers = await buildComposioAuthHeaders();
  const outcome = await postJsonToBackendEndpoints<ComposioExecuteResult>(
    '/api/composio/execute',
    {
      toolSlug: params.toolSlug,
      userId: params.userId,
      connectedAccountId: params.connectedAccountId,
      arguments: params.argumentsPayload || {},
    },
    { timeoutMs: 12000, headers }
  );
  return (
    outcome.data || {
      ok: outcome.ok,
      toolSlug: params.toolSlug,
      error: outcome.error,
      statusCode: outcome.statusCode,
    }
  );
}

export async function syncReportsViaComposio(params: {
  toolkitSlug: string;
  userId?: string;
  connectedAccountId?: string;
  target?: string;
  subject: string;
  summaryText: string;
}): Promise<ComposioExecuteResult> {
  const headers = await buildComposioAuthHeaders();
  const outcome = await postJsonToBackendEndpoints<ComposioExecuteResult>(
    '/api/composio/sync-reports',
    params,
    { timeoutMs: 12000, headers }
  );
  return (
    outcome.data || {
      ok: outcome.ok,
      toolSlug: params.toolkitSlug,
      error: outcome.error,
      statusCode: outcome.statusCode,
    }
  );
}

export function buildComposioReportsSummary(
  reports: ReportRecord[],
  thresholdMinutes: number = 15,
  lang: 'ar' | 'en' = 'ar'
): { subject: string; summaryText: string } {
  const isEn = lang === 'en';
  const todayStr = new Date().toISOString().slice(0, 10);
  const totalCount = reports.length;
  const delayedReports = reports.filter(
    (r) => classifyReportDelay(r, thresholdMinutes) === 'delayed'
  );
  const onTimeCount = reports.filter(
    (r) => classifyReportDelay(r, thresholdMinutes) === 'onTime'
  ).length;

  const lines: string[] = isEn
    ? [
        `Work Order Follow-up System Report — ${todayStr}`,
        `Total Registered Reports: ${totalCount}`,
        `Within Limit: ${onTimeCount} | Exceeding Delay Threshold (${thresholdMinutes} min): ${delayedReports.length}`,
        '',
      ]
    : [
        `تقرير نظام المتابعة الميدانية — ${todayStr}`,
        `إجمالي البلاغات المسجلة: ${totalCount}`,
        `ضمن الحد المسموح: ${onTimeCount} | المتجاوزة لعتبة التأخير (${thresholdMinutes} د): ${delayedReports.length}`,
        '',
      ];

  const recentSlice = reports.slice(-10).reverse();
  if (recentSlice.length > 0) {
    lines.push(isEn ? 'Latest Reports:' : 'أحدث البلاغات:');
    for (const r of recentSlice) {
      const wo = r.workOrder || r.id || '—';
      const loc = r.location || (isEn ? 'Unspecified' : 'غير محدد');
      const type = r.reportType || (isEn ? 'Field Report' : 'بلاغ ميداني');
      const delay = Number(r.assignmentDelayMinutes) || 0;
      const dateStr = r.operationDate || '—';
      const cls = classifyReportDelay(r, thresholdMinutes);
      const statusLabel = isEn
        ? cls === 'delayed'
          ? 'Delayed'
          : cls === 'onTime'
            ? 'On Time'
            : 'Undated'
        : cls === 'delayed'
          ? 'متأخر'
          : cls === 'onTime'
            ? 'ضمن الحد'
            : 'بلا تاريخ صالح';
      lines.push(
        isEn
          ? `- Work Order: ${wo} | ${type} (${loc}) | Date: ${dateStr} | Delay: ${delay}m (${statusLabel})`
          : `- أمر عمل: ${wo} | ${type} (${loc}) | التاريخ: ${dateStr} | التأخير: ${delay} د (${statusLabel})`
      );
    }
  }

  return {
    subject: isEn
      ? `Field Reports Summary (${totalCount} reports) — ${todayStr}`
      : `ملخص البلاغات الميدانية (${totalCount} بلاغ) — ${todayStr}`,
    summaryText: lines.join('\n'),
  };
}

export interface ComposioToolCatalogItem {
  slug: string;
  toolkitSlug: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  category: 'email' | 'calendar' | 'storage' | 'communication' | 'productivity' | 'dev';
}

export interface ComposioNaturalLanguageResponse {
  ok: boolean;
  statusCode?: number;
  errorCode?: string;
  error?: string;
  answer?: string;
  model?: string;
  stats?: {
    total: number;
    delayed: number;
    onTime: number;
    avgDelayMinutes: number;
    maxDelayMinutes: number;
    contractorFilter?: string;
    monthYearFilter?: string;
    topLocations: Array<{ location: string; count: number; delayed: number }>;
    sampleWorkOrders: Array<{
      workOrder: string;
      contractor: string;
      location: string;
      operationDate: string;
      delayMinutes: number;
      assignmentIssue?: string;
    }>;
  };
  executedTools: Array<{
    toolName: string;
    ok: boolean;
    details: string;
  }>;
}

const STORAGE_COMPOSIO_USER_ID_KEY = 'balaghat_composio_user_id_v1';
const STORAGE_COMPOSIO_ENABLED_TOOLS_PREFIX = 'balaghat_composio_enabled_tools_v1_';

export function getOrCreateUserCloudId(operator?: {
  name?: string;
  phone?: string;
}): string {
  const fromProfile = (operator?.phone || operator?.name || '').trim();
  if (fromProfile) {
    return fromProfile.replace(/[^a-zA-Z0-9_.@-]/g, '_').slice(0, 60) || 'user_default';
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const existing = localStorage.getItem(STORAGE_COMPOSIO_USER_ID_KEY);
      if (existing && existing.trim()) return existing.trim();
      const generated = `user_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      localStorage.setItem(STORAGE_COMPOSIO_USER_ID_KEY, generated);
      return generated;
    } catch {
      // ignore
    }
  }
  return 'user_local';
}

export function setCustomUserCloudId(nextId: string): string {
  const cleaned = nextId.trim().replace(/[^a-zA-Z0-9_.@-]/g, '_').slice(0, 60);
  if (cleaned && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_COMPOSIO_USER_ID_KEY, cleaned);
    } catch {
      // ignore
    }
  }
  return cleaned;
}

export function filterEnabledComposioToolSlugs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(String).filter((slug) => !/^(?:GOOGLE|GMAIL)/i.test(slug.trim()));
}

export function loadEnabledComposioTools(userId: string): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_COMPOSIO_ENABLED_TOOLS_PREFIX}${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      return filterEnabledComposioToolSlugs(parsed);
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveEnabledComposioTools(userId: string, toolSlugs: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      `${STORAGE_COMPOSIO_ENABLED_TOOLS_PREFIX}${userId}`,
      JSON.stringify(Array.from(new Set(toolSlugs)))
    );
  } catch {
    // ignore
  }
}

export async function fetchComposioTools(params?: {
  toolkit?: string;
  search?: string;
  limit?: number;
  lang?: 'ar' | 'en';
}): Promise<{ ok: boolean; configured: boolean; tools: ComposioToolCatalogItem[]; error?: string }> {
  const isEn = params?.lang === 'en';
  try {
    const q = new URLSearchParams();
    if (params?.toolkit) q.set('toolkit', params.toolkit);
    if (params?.search) q.set('search', params.search);
    if (params?.limit) q.set('limit', String(params.limit));
    const suffix = q.toString() ? `?${q.toString()}` : '';
    const headers = await buildComposioAuthHeaders();
    const outcome = await getJsonFromBackendEndpoints<{
      ok?: boolean;
      configured?: boolean;
      tools?: ComposioToolCatalogItem[];
      error?: string;
    }>(`/api/composio/tools${suffix}`, {
      timeoutMs: COMPOSIO_REQUEST_TIMEOUT_MS,
      headers,
    });
    const raw = outcome.data || {};
    if (outcome.statusCode === 401) {
      return {
        ok: false,
        configured: false,
        tools: [],
        error: raw?.error || (isEn ? 'Please sign in to view tools.' : 'يرجى تسجيل الدخول لعرض أدوات الربط.'),
      };
    }
    return {
      ok: Boolean(raw?.ok ?? outcome.ok),
      configured: Boolean(raw?.configured),
      tools: Array.isArray(raw?.tools) ? raw.tools : [],
      error: raw?.error ?? outcome.error,
    };
  } catch {
    return {
      ok: false,
      configured: false,
      tools: [],
      error: isEn ? 'Could not fetch Composio tools.' : 'تعذر جلب قائمة الأدوات.',
    };
  }
}

export async function runComposioNaturalLanguageQuery(params: {
  query: string;
  userId?: string;
  selectedMonth?: string;
  thresholdMinutes?: number;
  enabledToolSlugs?: string[];
  reports: ReportRecord[];
  lang?: 'ar' | 'en';
}): Promise<ComposioNaturalLanguageResponse> {
  const compactReports = params.reports.slice(-500).map((r) => ({
    id: r.id,
    workOrder: r.workOrder,
    contractor: r.contractor,
    reportType: r.reportType,
    location: r.location,
    operationDate: r.operationDate,
    assignmentDelayMinutes: r.assignmentDelayMinutes,
    reportIssue: r.reportIssue,
    assignmentIssue: r.assignmentIssue,
    monthYear: r.monthYear,
  }));

  const headers = await buildComposioAuthHeaders();
  const outcome = await postJsonToBackendEndpoints<ComposioNaturalLanguageResponse>(
    '/api/composio/nl-query',
    {
      query: params.query,
      userId: params.userId,
      selectedMonth: params.selectedMonth,
      thresholdMinutes: params.thresholdMinutes ?? 15,
      enabledToolSlugs: params.enabledToolSlugs || [],
      reports: compactReports,
    },
    { timeoutMs: 12000, headers }
  );
  return (
    outcome.data || {
      ok: false,
      error: outcome.error,
      executedTools: [],
    }
  );
}

export function isAllowedComposioMessageOrigin(origin: string): boolean {
  if (!origin) return false;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return origin === window.location.origin;
  }
  try {
    const parsed = new URL(origin);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function openComposioAuthPopup(redirectUrl: string): {
  opened: boolean;
  popupWindow: Window | null;
} {
  if (typeof window === 'undefined' || !/^https?:\/\//i.test(redirectUrl)) {
    return { opened: false, popupWindow: null };
  }
  const popup = window.open(
    redirectUrl,
    'composio_oauth_popup',
    'width=640,height=740,scrollbars=yes,resizable=yes'
  );
  return {
    opened: Boolean(popup),
    popupWindow: popup,
  };
}
