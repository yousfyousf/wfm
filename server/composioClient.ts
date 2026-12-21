export interface ComposioEnv {
  COMPOSIO_API_KEY?: string;
  COMPOSIO_DEFAULT_USER_ID?: string;
  APP_URL?: string;
  COMPOSIO_AI_ENABLED_TOOL_SLUGS?: string;
}

export interface ComposioAuthConfigItem {
  id: string;
  name?: string;
  toolkitSlug: string;
  authScheme?: string;
  isComposioManaged?: boolean;
}

export interface ComposioConnectedAccountItem {
  id: string;
  toolkitSlug: string;
  status: string;
  userId?: string;
  authConfigId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ComposioToolkitSummary {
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

export interface ComposioStatusResponse {
  configured: boolean;
  userId: string;
  callbackUrl: string;
  connectedCount: number;
  connectedAccounts: ComposioConnectedAccountItem[];
  authConfigs: ComposioAuthConfigItem[];
  toolkits: ComposioToolkitSummary[];
  error?: string;
}

export interface ComposioConnectLinkResponse {
  ok: boolean;
  configured: boolean;
  toolkitSlug: string;
  authConfigId?: string;
  connectedAccountId?: string;
  redirectUrl?: string;
  expiresAt?: string;
  error?: string;
}

export interface ComposioExecuteResponse {
  ok: boolean;
  toolSlug: string;
  data?: unknown;
  error?: string;
  statusCode?: number;
}

const COMPOSIO_BASE_URL = 'https://backend.composio.dev/api/v3';
const REQUEST_TIMEOUT_MS = 12_000;
const DEFAULT_USER_ID = 'balaghat_operator';

export const CURATED_COMPOSIO_TOOLKITS: Array<
  Omit<ComposioToolkitSummary, 'connected' | 'connectedAccountId' | 'connectionStatus' | 'authConfigId'>
> = [
  {
    slug: 'slack',
    name: 'Slack',
    nameAr: 'سلاك (Slack)',
    descriptionAr: 'إرسال إشعارات فورية للبلاغات المتجاوزة والملخصات إلى قنوات الفريق.',
    category: 'communication',
    suggestedToolSlug: 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL',
  },
  {
    slug: 'notion',
    name: 'Notion',
    nameAr: 'نوشن (Notion)',
    descriptionAr: 'أرشفة البلاغات والمهام الميدانية داخل صفحات وقواعد بيانات Notion.',
    category: 'productivity',
    suggestedToolSlug: 'NOTION_CREATE_NOTION_PAGE',
  },
  {
    slug: 'github',
    name: 'GitHub',
    nameAr: 'جيت هاب (GitHub)',
    descriptionAr: 'ربط حساب المستودعات والتذاكر التقنية وتتبع الإصدارات.',
    category: 'dev',
    suggestedToolSlug: 'GITHUB_GET_THE_AUTHENTICATED_USER',
  },
];

export interface ComposioToolCatalogItem {
  slug: string;
  toolkitSlug: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  category: 'email' | 'calendar' | 'storage' | 'communication' | 'productivity' | 'dev';
}

export const CURATED_COMPOSIO_TOOLS: ComposioToolCatalogItem[] = [
  {
    slug: 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL',
    toolkitSlug: 'slack',
    name: 'Send Slack Channel Message',
    nameAr: 'إرسال تنبيه إلى قناة Slack',
    description: 'Broadcast urgent delay alerts and daily summaries to team Slack channels.',
    descriptionAr: 'إرسال تنبيهات فورية عند تجاوز مدة الإسناد إلى قنوات فريق العمل.',
    category: 'communication',
  },
  {
    slug: 'NOTION_CREATE_NOTION_PAGE',
    toolkitSlug: 'notion',
    name: 'Create Notion Report Page',
    nameAr: 'أرشفة ملخص في صفحة Notion',
    description: 'Archive monthly field operations summaries into Notion pages.',
    descriptionAr: 'أرشفة تقارير البلاغات الشهرية داخل صفحات ومستندات Notion.',
    category: 'productivity',
  },
  {
    slug: 'GITHUB_GET_THE_AUTHENTICATED_USER',
    toolkitSlug: 'github',
    name: 'Verify GitHub Account',
    nameAr: 'التحقق من حساب GitHub المتصل',
    description: 'Retrieve authenticated GitHub profile for repository checks.',
    descriptionAr: 'التحقق من هوية حساب GitHub المربوط للوصول إلى المستودعات.',
    category: 'dev',
  },
];

const APP_OWNED_TOOL_SLUGS = new Set(
  CURATED_COMPOSIO_TOOLS.map((tool) => tool.slug.trim().toUpperCase())
);

function normalizeAppOwnedToolSlugs(input: unknown): string[] {
  const values = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  return Array.from(
    new Set(
      values
        .map((value) => String(value || '').trim().toUpperCase())
        .filter((slug) => /^[A-Z0-9][A-Z0-9_]{1,127}$/.test(slug) && APP_OWNED_TOOL_SLUGS.has(slug))
    )
  );
}

/** The server allowlist is the upper bound; browser preferences can only narrow it. */
export function resolveTrustedComposioAiToolSlugs(
  serverAllowlist: unknown,
  clientSelection: unknown
): string[] {
  const serverEnabled = new Set(normalizeAppOwnedToolSlugs(serverAllowlist));
  return normalizeAppOwnedToolSlugs(clientSelection).filter((slug) => serverEnabled.has(slug));
}

export function resolveTrustedComposioToolSlug(
  serverAllowlist: unknown,
  requestedSlug: unknown
): string | null {
  return resolveTrustedComposioAiToolSlugs(serverAllowlist, [requestedSlug])[0] || null;
}

function isGoogleToolkitSlug(slug?: string): boolean {
  const normalized = String(slug || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalized.startsWith('gmail') || normalized.startsWith('google');
}

function isGoogleToolSlug(slug?: string): boolean {
  const normalized = String(slug || '').toUpperCase();
  return normalized.startsWith('GOOGLE') || normalized.startsWith('GMAIL');
}

export function sanitizeToolkitSlug(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9_-]{2,40}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function sanitizeComposioUserId(raw?: string, fallback: string = DEFAULT_USER_ID): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return fallback;
  const safe = cleaned.replace(/[^a-zA-Z0-9_.@-]/g, '_').slice(0, 80);
  return safe || fallback;
}

export function sanitizeComposioId(raw?: string): string {
  const cleaned = String(raw || '').trim();
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function sanitizeToolSlug(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z0-9_]{3,100}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function resolveComposioCallbackUrl(envAppUrl?: string, fallbackOrigin?: string): string {
  const candidate = String(envAppUrl || '').trim();
  if (/^https?:\/\/[^/\s]+/i.test(candidate) && !candidate.includes('MY_APP_URL')) {
    return `${candidate.replace(/\/+$/, '')}/api/composio/callback`;
  }
  const fallback = String(fallbackOrigin || '').trim();
  if (/^https?:\/\/[^/\s]+/i.test(fallback)) {
    return `${fallback.replace(/\/+$/, '')}/api/composio/callback`;
  }
  return '/api/composio/callback';
}

function normalizeAuthConfigItem(raw: Record<string, unknown>): ComposioAuthConfigItem | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!id) return null;
  const toolkitObj =
    raw.toolkit && typeof raw.toolkit === 'object'
      ? (raw.toolkit as Record<string, unknown>)
      : null;
  const toolkitSlug =
    (typeof toolkitObj?.slug === 'string' && toolkitObj.slug) ||
    (typeof raw.toolkit_slug === 'string' && raw.toolkit_slug) ||
    (typeof raw.appName === 'string' && raw.appName) ||
    '';
  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : undefined,
    toolkitSlug: toolkitSlug.toLowerCase(),
    authScheme: typeof raw.auth_scheme === 'string' ? raw.auth_scheme : undefined,
    isComposioManaged: Boolean(raw.is_composio_managed),
  };
}

function normalizeConnectedAccountItem(
  raw: Record<string, unknown>
): ComposioConnectedAccountItem | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!id) return null;
  const toolkitObj =
    raw.toolkit && typeof raw.toolkit === 'object'
      ? (raw.toolkit as Record<string, unknown>)
      : null;
  const authConfigObj =
    raw.auth_config && typeof raw.auth_config === 'object'
      ? (raw.auth_config as Record<string, unknown>)
      : null;

  const toolkitSlug =
    (typeof toolkitObj?.slug === 'string' && toolkitObj.slug) ||
    (typeof raw.toolkit_slug === 'string' && raw.toolkit_slug) ||
    (typeof raw.appName === 'string' && raw.appName) ||
    '';

  return {
    id,
    toolkitSlug: toolkitSlug.toLowerCase(),
    status: typeof raw.status === 'string' ? raw.status : 'UNKNOWN',
    userId: typeof raw.user_id === 'string' ? raw.user_id : undefined,
    authConfigId:
      (typeof raw.auth_config_id === 'string' && raw.auth_config_id) ||
      (typeof authConfigObj?.id === 'string' && authConfigObj.id) ||
      undefined,
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : undefined,
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  };
}

export function createComposioClient(deps?: {
  getEnv?: () => ComposioEnv;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}) {
  const getEnv = deps?.getEnv ?? (() => process.env as ComposioEnv);
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? REQUEST_TIMEOUT_MS;

  const getApiKey = (): string => (getEnv().COMPOSIO_API_KEY || '').trim();
  const getDefaultUserId = (): string =>
    sanitizeComposioUserId(getEnv().COMPOSIO_DEFAULT_USER_ID, DEFAULT_USER_ID);

  const requestJson = async (
    endpointPath: string,
    init: RequestInit = {}
  ): Promise<{ ok: boolean; status: number; data: unknown; errorText?: string }> => {
    const apiKey = getApiKey();
    if (!apiKey) {
      return { ok: false, status: 401, data: null, errorText: 'COMPOSIO_API_KEY not configured' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
        ...((init.headers as Record<string, string>) || {}),
      };
      const res = await fetchImpl(`${COMPOSIO_BASE_URL}${endpointPath}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
      const text = await res.text().catch(() => '');
      let data: unknown = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = { raw: text };
        }
      }
      if (!res.ok) {
        const msg =
          (data &&
            typeof data === 'object' &&
            ((data as { message?: string }).message ||
              (data as { error?: { message?: string } }).error?.message)) ||
          `HTTP ${res.status}`;
        return { ok: false, status: res.status, data, errorText: String(msg) };
      }
      return { ok: true, status: res.status, data };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        data: null,
        errorText: err instanceof Error ? err.message : 'Network error',
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const buildToolkitSummaries = (
    connectedAccounts: ComposioConnectedAccountItem[],
    authConfigs: ComposioAuthConfigItem[]
  ): ComposioToolkitSummary[] => {
    const summaries: ComposioToolkitSummary[] = CURATED_COMPOSIO_TOOLKITS.map((item) => {
      const activeConn =
        connectedAccounts.find(
          (c) => c.toolkitSlug === item.slug && c.status.toUpperCase() === 'ACTIVE'
        ) || connectedAccounts.find((c) => c.toolkitSlug === item.slug);
      const authCfg = authConfigs.find((a) => a.toolkitSlug === item.slug);
      return {
        ...item,
        connected: Boolean(activeConn && activeConn.status.toUpperCase() === 'ACTIVE'),
        connectedAccountId: activeConn?.id,
        connectionStatus: activeConn?.status,
        authConfigId: activeConn?.authConfigId || authCfg?.id,
      };
    });

    // Include any extra connected toolkits from user's Composio project not in curated list
    for (const conn of connectedAccounts) {
      if (!conn.toolkitSlug) continue;
      if (!summaries.some((s) => s.slug === conn.toolkitSlug)) {
        summaries.push({
          slug: conn.toolkitSlug,
          name: conn.toolkitSlug,
          nameAr: conn.toolkitSlug.toUpperCase(),
          descriptionAr: 'تطبيق مربوط عبر منصة Composio',
          category: 'productivity',
          connected: conn.status.toUpperCase() === 'ACTIVE',
          connectedAccountId: conn.id,
          connectionStatus: conn.status,
          authConfigId: conn.authConfigId,
        });
      }
    }

    return summaries;
  };

  const getStatus = async (params?: {
    userId?: string;
    fallbackOrigin?: string;
  }): Promise<ComposioStatusResponse> => {
    const env = getEnv();
    const userId = sanitizeComposioUserId(params?.userId, getDefaultUserId());
    const callbackUrl = resolveComposioCallbackUrl(env.APP_URL, params?.fallbackOrigin);
    const apiKey = getApiKey();

    if (!apiKey) {
      return {
        configured: false,
        userId,
        callbackUrl,
        connectedCount: 0,
        connectedAccounts: [],
        authConfigs: [],
        toolkits: buildToolkitSummaries([], []),
      };
    }

    const [accountsRes, configsRes] = await Promise.all([
      requestJson(`/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=100`),
      requestJson('/auth_configs?limit=100'),
    ]);

    if (!accountsRes.ok && accountsRes.status === 401) {
      return {
        configured: true,
        userId,
        callbackUrl,
        connectedCount: 0,
        connectedAccounts: [],
        authConfigs: [],
        toolkits: buildToolkitSummaries([], []),
        error: 'مفتاح COMPOSIO_API_KEY غير صالح أو منتهي الصلاحية.',
      };
    }

    const rawAccounts = Array.isArray((accountsRes.data as { items?: unknown[] })?.items)
      ? ((accountsRes.data as { items: Record<string, unknown>[] }).items)
      : [];
    const rawConfigs = Array.isArray((configsRes.data as { items?: unknown[] })?.items)
      ? ((configsRes.data as { items: Record<string, unknown>[] }).items)
      : [];

    const connectedAccounts = rawAccounts
      .map(normalizeConnectedAccountItem)
      .filter((x): x is ComposioConnectedAccountItem => Boolean(x))
      .filter((x) => !isGoogleToolkitSlug(x.toolkitSlug));
    const authConfigs = rawConfigs
      .map(normalizeAuthConfigItem)
      .filter((x): x is ComposioAuthConfigItem => Boolean(x))
      .filter((x) => !isGoogleToolkitSlug(x.toolkitSlug));

    const toolkits = buildToolkitSummaries(connectedAccounts, authConfigs);
    const connectedCount = connectedAccounts.filter(
      (a) => a.status.toUpperCase() === 'ACTIVE'
    ).length;

    return {
      configured: true,
      userId,
      callbackUrl,
      connectedCount,
      connectedAccounts,
      authConfigs,
      toolkits,
      error: !accountsRes.ok ? accountsRes.errorText : undefined,
    };
  };

  const ensureAuthConfig = async (
    toolkitSlug: string,
    explicitAuthConfigId?: string
  ): Promise<{ id?: string; error?: string }> => {
    const cleanExplicit = sanitizeComposioId(explicitAuthConfigId);
    if (cleanExplicit) {
      const explicitRes = await requestJson(
        `/auth_configs?toolkit_slug=${encodeURIComponent(toolkitSlug)}&limit=100`
      );
      if (!explicitRes.ok) {
        return { error: 'تعذر التحقق من أن إعداد المصادقة تابع للتطبيق المحدد.' };
      }
      const explicitItems = Array.isArray((explicitRes.data as { items?: unknown[] })?.items)
        ? (explicitRes.data as { items: Record<string, unknown>[] }).items
        : [];
      const matchingConfig = explicitItems
        .map(normalizeAuthConfigItem)
        .find((item) => item?.id === cleanExplicit);
      if (!matchingConfig || (matchingConfig.toolkitSlug && matchingConfig.toolkitSlug !== toolkitSlug)) {
        return { error: 'معرّف إعداد المصادقة لا يتبع للتطبيق المحدد.' };
      }
      return { id: matchingConfig.id };
    }

    const listRes = await requestJson(
      `/auth_configs?toolkit_slug=${encodeURIComponent(toolkitSlug)}&limit=20`
    );
    if (listRes.ok) {
      const items = Array.isArray((listRes.data as { items?: unknown[] })?.items)
        ? (listRes.data as { items: Record<string, unknown>[] }).items
        : [];
      const firstValid = items.map(normalizeAuthConfigItem).find((x) => Boolean(x?.id));
      if (firstValid?.id) {
        return { id: firstValid.id };
      }
    }

    // Create a Composio-managed auth config automatically for this toolkit
    const createRes = await requestJson('/auth_configs', {
      method: 'POST',
      body: JSON.stringify({
        toolkit: { slug: toolkitSlug },
        auth_config: {
          type: 'use_composio_managed_auth',
          name: `BalaghatTracker_${toolkitSlug}`,
        },
      }),
    });

    if (!createRes.ok) {
      return {
        error:
          createRes.errorText ||
          `تعذر تهيئة إعداد المصادقة للتطبيق (${toolkitSlug}) في Composio.`,
      };
    }

    const createdObj =
      createRes.data && typeof createRes.data === 'object'
        ? (createRes.data as Record<string, unknown>)
        : null;
    const nestedAuthCfg =
      createdObj?.auth_config && typeof createdObj.auth_config === 'object'
        ? (createdObj.auth_config as Record<string, unknown>)
        : null;
    const createdId =
      (typeof createdObj?.id === 'string' && createdObj.id) ||
      (typeof nestedAuthCfg?.id === 'string' && nestedAuthCfg.id) ||
      '';

    if (!createdId) {
      return { error: `لم يُرجع Composio معرف auth_config للتطبيق (${toolkitSlug}).` };
    }
    return { id: createdId };
  };

  const createConnectionLink = async (params: {
    toolkitSlug: string;
    userId?: string;
    authConfigId?: string;
    fallbackOrigin?: string;
  }): Promise<ComposioConnectLinkResponse> => {
    const apiKey = getApiKey();
    const toolkitSlug = sanitizeToolkitSlug(params.toolkitSlug);
    if (!toolkitSlug) {
      return {
        ok: false,
        configured: Boolean(apiKey),
        toolkitSlug: String(params.toolkitSlug || ''),
        error: 'معرّف التطبيق (Toolkit Slug) غير صالح.',
      };
    }
    if (isGoogleToolkitSlug(toolkitSlug)) {
      return {
        ok: false,
        configured: Boolean(getApiKey()),
        toolkitSlug,
        error: 'تكاملات Google متوقفة مؤقتاً بعد تعذر التحقق من ربط الحساب.',
      };
    }
    if (!apiKey) {
      return {
        ok: false,
        configured: false,
        toolkitSlug,
        error: 'يرجى إضافة مفتاح COMPOSIO_API_KEY في إعدادات الأسرار (Secrets) أولاً.',
      };
    }

    const env = getEnv();
    const userId = sanitizeComposioUserId(params.userId, getDefaultUserId());
    const callbackUrl = resolveComposioCallbackUrl(env.APP_URL, params.fallbackOrigin);

    const authConfig = await ensureAuthConfig(toolkitSlug, params.authConfigId);
    if (!authConfig.id) {
      return {
        ok: false,
        configured: true,
        toolkitSlug,
        error: authConfig.error || 'تعذر إنشاء إعداد المصادقة في Composio.',
      };
    }

    const linkRes = await requestJson('/connected_accounts/link', {
      method: 'POST',
      body: JSON.stringify({
        auth_config_id: authConfig.id,
        user_id: userId,
        callback_url: callbackUrl,
      }),
    });

    if (!linkRes.ok || !linkRes.data || typeof linkRes.data !== 'object') {
      return {
        ok: false,
        configured: true,
        toolkitSlug,
        authConfigId: authConfig.id,
        error: linkRes.errorText || 'تعذر إنشاء رابط الربط عبر Composio.',
      };
    }

    const payload = linkRes.data as {
      redirect_url?: string;
      connected_account_id?: string;
      link_token?: string;
      expires_at?: string;
    };

    if (!payload.redirect_url) {
      return {
        ok: false,
        configured: true,
        toolkitSlug,
        authConfigId: authConfig.id,
        error: 'استجابة Composio لم تتضمن رابط التفويض (redirect_url).',
      };
    }

    return {
      ok: true,
      configured: true,
      toolkitSlug,
      authConfigId: authConfig.id,
      connectedAccountId: payload.connected_account_id,
      redirectUrl: payload.redirect_url,
      expiresAt: payload.expires_at,
    };
  };

  const disconnectAccount = async (
    connectedAccountId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleanId = sanitizeComposioId(connectedAccountId);
    if (!cleanId) {
      return { ok: false, error: 'معرف الحساب المتصل غير صالح.' };
    }
    const res = await requestJson(`/connected_accounts/${encodeURIComponent(cleanId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      return { ok: false, error: res.errorText || 'تعذر فصل الحساب المتصل.' };
    }
    return { ok: true };
  };

  const executeTool = async (params: {
    toolSlug: string;
    userId?: string;
    connectedAccountId?: string;
    argumentsPayload?: Record<string, unknown>;
  }): Promise<ComposioExecuteResponse> => {
    const toolSlug = sanitizeToolSlug(params.toolSlug);
    if (!toolSlug) {
      return {
        ok: false,
        toolSlug: String(params.toolSlug || ''),
        statusCode: 400,
        error: 'اسم الأداة (Tool Slug) غير صالح.',
      };
    }
    if (isGoogleToolSlug(toolSlug)) {
      return {
        ok: false,
        toolSlug,
        statusCode: 403,
        error: 'أدوات Google متوقفة مؤقتاً بعد تعذر التحقق من ربط الحساب.',
      };
    }

    if (!resolveTrustedComposioToolSlug(getEnv().COMPOSIO_AI_ENABLED_TOOL_SLUGS, toolSlug)) {
      return {
        ok: false,
        toolSlug,
        statusCode: 403,
        error: 'أداة Composio غير موجودة في قائمة السماح الخادمية.',
      };
    }

    if (!getApiKey()) {
      return {
        ok: false,
        toolSlug,
        statusCode: 401,
        error: 'مفتاح COMPOSIO_API_KEY غير مضبوط على الخادم.',
      };
    }

    const userId = sanitizeComposioUserId(params.userId, getDefaultUserId());
    const body: Record<string, unknown> = {
      user_id: userId,
      arguments:
        params.argumentsPayload &&
        typeof params.argumentsPayload === 'object' &&
        !Array.isArray(params.argumentsPayload)
          ? params.argumentsPayload
          : {},
    };

    if (params.connectedAccountId) {
      const cleanConnId = sanitizeComposioId(params.connectedAccountId);
      if (!cleanConnId) {
        return {
          ok: false,
          toolSlug,
          statusCode: 400,
          error: 'معرف الحساب المتصل غير صالح.',
        };
      }
      body.connected_account_id = cleanConnId;
    }

    const res = await requestJson(`/tools/execute/${encodeURIComponent(toolSlug)}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      return {
        ok: false,
        toolSlug,
        statusCode: res.status,
        data: res.data,
        error: res.errorText || `فشل تنفيذ الأداة (${toolSlug}).`,
      };
    }

    const resObj =
      res.data && typeof res.data === 'object' ? (res.data as Record<string, unknown>) : null;
    const execSucceeded =
      resObj && 'successful' in resObj ? Boolean(resObj.successful) : true;

    return {
      ok: execSucceeded,
      toolSlug,
      statusCode: res.status,
      data: res.data,
      error: !execSucceeded
        ? String(resObj?.error || `تعذر إتمام تنفيذ الأداة (${toolSlug}).`)
        : undefined,
    };
  };

  const listTools = async (params?: {
    toolkitSlug?: string;
    search?: string;
    limit?: number;
  }): Promise<{
    ok: boolean;
    configured: boolean;
    tools: ComposioToolCatalogItem[];
    error?: string;
  }> => {
    const filterToolkit = sanitizeToolkitSlug(params?.toolkitSlug);
    const searchQ = String(params?.search || '').trim().toLowerCase();
    const limit = Math.min(Math.max(Number(params?.limit) || 30, 1), 100);
    const serverAllowedToolSlugs = new Set(
      resolveTrustedComposioAiToolSlugs(
        getEnv().COMPOSIO_AI_ENABLED_TOOL_SLUGS,
        CURATED_COMPOSIO_TOOLS.map((tool) => tool.slug)
      )
    );

    const curatedFiltered = isGoogleToolkitSlug(filterToolkit)
      ? []
      : CURATED_COMPOSIO_TOOLS.filter((t) => {
      if (!serverAllowedToolSlugs.has(t.slug)) return false;
      if (filterToolkit && t.toolkitSlug !== filterToolkit) return false;
      if (!searchQ) return true;
      return (
        t.slug.toLowerCase().includes(searchQ) ||
        t.name.toLowerCase().includes(searchQ) ||
        t.nameAr.toLowerCase().includes(searchQ) ||
        t.description.toLowerCase().includes(searchQ) ||
        t.descriptionAr.toLowerCase().includes(searchQ) ||
        t.toolkitSlug.toLowerCase().includes(searchQ)
      );
      });

    if (isGoogleToolkitSlug(filterToolkit)) {
      return { ok: true, configured: Boolean(getApiKey()), tools: [] };
    }

    if (!serverAllowedToolSlugs.size) {
      return { ok: true, configured: Boolean(getApiKey()), tools: [] };
    }

    if (!getApiKey()) {
      return {
        ok: true,
        configured: false,
        tools: curatedFiltered,
      };
    }

    const queryParams = new URLSearchParams({ limit: String(limit) });
    if (filterToolkit) queryParams.set('toolkit_slug', filterToolkit);
    if (searchQ) queryParams.set('search', searchQ);

    const res = await requestJson(`/tools?${queryParams.toString()}`);
    if (!res.ok) {
      return {
        ok: true,
        configured: true,
        tools: curatedFiltered,
        error: res.errorText,
      };
    }

    const rawItems = Array.isArray((res.data as { items?: unknown[] })?.items)
      ? ((res.data as { items: Record<string, unknown>[] }).items)
      : [];

    const merged = [...curatedFiltered];
    const seen = new Set(merged.map((t) => t.slug));

    for (const raw of rawItems) {
      const slug = sanitizeToolSlug(typeof raw.slug === 'string' ? raw.slug : '');
      if (!slug || seen.has(slug) || !serverAllowedToolSlugs.has(slug)) continue;
      seen.add(slug);
      const toolkitObj =
        raw.toolkit && typeof raw.toolkit === 'object'
          ? (raw.toolkit as Record<string, unknown>)
          : null;
      const tk = sanitizeToolkitSlug(
        (typeof toolkitObj?.slug === 'string' && toolkitObj.slug) ||
          (typeof raw.toolkit_slug === 'string' && raw.toolkit_slug) ||
          slug.split('_')[0]
      );
      if (!tk || isGoogleToolkitSlug(tk) || isGoogleToolSlug(slug)) continue;
      const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : slug;
      const desc =
        typeof raw.description === 'string' && raw.description.trim()
          ? raw.description.trim()
          : 'أداة متاحة عبر Composio';
      const category: ComposioToolCatalogItem['category'] =
        tk.includes('mail') || tk === 'gmail'
          ? 'email'
          : tk.includes('calendar')
          ? 'calendar'
          : tk.includes('drive') || tk.includes('sheet')
          ? 'storage'
          : tk === 'slack' || tk === 'discord'
          ? 'communication'
          : tk === 'github'
          ? 'dev'
          : 'productivity';

      merged.push({
        slug,
        toolkitSlug: tk,
        name,
        nameAr: name,
        description: desc,
        descriptionAr: desc,
        category,
      });
    }

    return {
      ok: true,
      configured: true,
      tools: merged.slice(0, limit),
    };
  };

  return {
    getStatus,
    createConnectionLink,
    disconnectAccount,
    executeTool,
    listTools,
  };
}
