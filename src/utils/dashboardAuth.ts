import {
  detectClientRuntimeKind,
  getJsonFromBackendEndpoints,
  postJsonToBackendEndpoints,
} from './telemetrySync';
import {
  deleteSecureToken,
  getSecureTokenSync,
  hydrateSecureTokenStorage,
  setSecureToken,
} from './secureTokenStorage';

export const OWNER_EMAIL = 'youssef.i.ahmed.dev@gmail.com';
export const LEGACY_DASHBOARD_SESSION_KEY = 'balaghat_owner_session_token_v1';
export const DASHBOARD_SESSION_STORAGE_KEY = 'balaghat_owner_dashboard_session_v2';
export const DASHBOARD_SESSION_CHANGED_EVENT = 'balaghat:dashboard-session-changed';

export type DashboardSessionStayDays = 0 | 4 | 7 | 30;
export type EffectiveAccessRole = 'owner_admin' | 'operator' | 'guest';

export interface PersistedOwnerSession {
  token: string;
  stayDays: DashboardSessionStayDays;
  isContinuous?: boolean;
  expiresAt?: string;
  email?: string;
}

export interface DashboardSessionChangedDetail {
  authenticated: boolean;
  isOwner?: boolean;
  email?: string;
  expiresAt?: string | null;
  stayDays?: DashboardSessionStayDays;
  isContinuous?: boolean;
  reason?: 'login' | 'restored' | 'logout' | 'expired' | 'extended';
}

export interface DashboardSessionCheckResult {
  authenticated: boolean;
  isOwner?: boolean;
  offlineOrUnreachable: boolean;
  email?: string;
  expiresAt?: string;
  isContinuous?: boolean;
  stayDays: DashboardSessionStayDays;
  token: string | null;
  error?: string;
}

export interface DashboardOtpVerifyResult {
  ok: boolean;
  isOwner?: boolean;
  token: string | null;
  email?: string;
  expiresAt?: string;
  isContinuous?: boolean;
  stayDays: DashboardSessionStayDays;
  error?: string;
}

export interface DashboardJoinRequestResult {
  ok: boolean;
  found?: boolean;
  status?: 'pending' | 'approved' | 'rejected' | 'not_found' | string;
  message: string;
  token?: string | null;
  expiresAt?: string;
  isContinuous?: boolean;
  error?: string;
}

export function normalizeDashboardStayDays(raw: unknown): DashboardSessionStayDays {
  const num = Number(raw);
  return num === 0 || num === 4 || num === 7 || num === 30 ? num : 0;
}

export function isValidEmailAddress(raw: string): boolean {
  const clean = String(raw || '').trim();
  if (!clean || clean.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export function sanitizeOtpDigits(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(0, 6);
}

export function isStrictSixDigitOtpInput(raw: string): boolean {
  return /^\d{6}$/.test(String(raw || '').trim());
}

export function isDashboardSessionExpired(
  session: { isContinuous?: boolean; stayDays?: number; expiresAt?: string } | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!session) return true;
  if (session.isContinuous || session.stayDays === 0) return false;
  if (!session.expiresAt) return false;
  const expMs = Date.parse(session.expiresAt);
  if (!Number.isFinite(expMs)) return false;
  return expMs <= nowMs;
}

/**
 * Enforces strict separation between Operator Registration / Personal Drive Sync
 * and Owner Dashboard Admin access. Only a server-verified Dashboard session
 * ever resolves to `owner_admin`.
 */
export function resolveEffectiveAccessRole(params: {
  isDashboardAuthenticated: boolean;
  operatorName?: string;
  operatorPhone?: string;
}): EffectiveAccessRole {
  if (params.isDashboardAuthenticated === true) {
    return 'owner_admin';
  }
  const hasName = Boolean(params.operatorName && params.operatorName.trim());
  const hasPhone = Boolean(params.operatorPhone && params.operatorPhone.trim());
  if (hasName || hasPhone) {
    return 'operator';
  }
  return 'guest';
}

export function buildDashboardAuthHeaders(
  tokenOverride?: string | null
): Record<string, string> | undefined {
  const token =
    tokenOverride !== undefined
      ? tokenOverride
      : loadPersistedDashboardSession()?.token ?? null;
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

export function purgeLegacyDashboardV1SessionOnly(): void {
  if (typeof window === 'undefined') return;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    if (!storage) continue;
    try {
      storage.removeItem(LEGACY_DASHBOARD_SESSION_KEY);
    } catch {
      // ignore storage restrictions
    }
  }
}

export async function hydrateDashboardSessionVault(): Promise<void> {
  await hydrateSecureTokenStorage([DASHBOARD_SESSION_STORAGE_KEY]);
}

export function clearDashboardSessionStorage(): void {
  if (typeof window === 'undefined') return;
  deleteSecureToken(LEGACY_DASHBOARD_SESSION_KEY);
  deleteSecureToken(DASHBOARD_SESSION_STORAGE_KEY);
}

export function loadPersistedDashboardSession(): PersistedOwnerSession | null {
  if (typeof window === 'undefined') return null;
  const raw = getSecureTokenSync(DASHBOARD_SESSION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const token = typeof parsed?.token === 'string' ? parsed.token.trim() : '';
    if (!token || token.length < 16) return null;
    const expiresAt = typeof parsed?.expiresAt === 'string' ? parsed.expiresAt : undefined;
    const stayDays = normalizeDashboardStayDays(parsed?.stayDays);
    const isContinuous = Boolean(parsed?.isContinuous) || stayDays === 0;
    if (isDashboardSessionExpired({ isContinuous, stayDays, expiresAt })) {
      deleteSecureToken(DASHBOARD_SESSION_STORAGE_KEY);
      return null;
    }
    return {
      token,
      stayDays,
      isContinuous,
      expiresAt,
      email: typeof parsed?.email === 'string' ? parsed.email : undefined,
    };
  } catch {
    return null;
  }
}

export function savePersistedDashboardSession(payload: PersistedOwnerSession): void {
  if (typeof window === 'undefined' || !payload.token) return;
  const serialized = JSON.stringify({
    token: payload.token,
    stayDays: payload.stayDays,
    isContinuous: Boolean(payload.isContinuous || payload.stayDays === 0),
    expiresAt: payload.expiresAt,
    email: payload.email,
    savedAt: new Date().toISOString(),
  });
  setSecureToken(DASHBOARD_SESSION_STORAGE_KEY, serialized);
}

export function emitDashboardSessionChanged(detail: DashboardSessionChangedDetail): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(DASHBOARD_SESSION_CHANGED_EVENT, { detail }));
  } catch {
    // ignore environments without CustomEvent
  }
}

export function subscribeDashboardSessionChanged(
  handler: (detail: DashboardSessionChangedDetail) => void
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const listener = (event: Event) => {
    const custom = event as CustomEvent<DashboardSessionChangedDetail>;
    if (custom.detail) {
      handler(custom.detail);
    }
  };
  window.addEventListener(DASHBOARD_SESSION_CHANGED_EVENT, listener);
  return () => window.removeEventListener(DASHBOARD_SESSION_CHANGED_EVENT, listener);
}

/**
 * Only standard web http/https pages (not Electron file:// or Capacitor native WebView)
 * can safely mutate pathname via history.replaceState without corrupting relative asset paths.
 */
export function canSafelyMutateBrowserPath(win?: Window): boolean {
  const targetWin = win || (typeof window !== 'undefined' ? window : undefined);
  if (!targetWin?.location) return false;
  const runtime = detectClientRuntimeKind();
  if (runtime !== 'web') return false;
  const proto = String(targetWin.location.protocol || '').toLowerCase();
  return proto === 'http:' || proto === 'https:';
}

export function isDashboardPathRequested(win?: Window): boolean {
  const targetWin = win || (typeof window !== 'undefined' ? window : undefined);
  if (!targetWin?.location) return false;
  const pathname = String(targetWin.location.pathname || '');
  const hash = String(targetWin.location.hash || '');
  const search = String(targetWin.location.search || '');
  return (
    pathname.startsWith('/dashboard') ||
    hash.startsWith('#dashboard') ||
    hash.startsWith('#/dashboard') ||
    search.includes('dashboard=1')
  );
}

export function syncDashboardLocationBar(open: boolean, win?: Window): void {
  const targetWin = win || (typeof window !== 'undefined' ? window : undefined);
  if (!targetWin || !targetWin.history?.replaceState || !targetWin.location) return;
  try {
    if (canSafelyMutateBrowserPath(targetWin)) {
      const targetPath = open ? '/dashboard' : '/';
      if (targetWin.location.pathname !== targetPath) {
        targetWin.history.replaceState(null, '', targetPath);
      }
      return;
    }
    const baseHref = String(targetWin.location.href || '').split('#')[0];
    if (!baseHref) return;
    targetWin.history.replaceState(null, '', open ? `${baseHref}#dashboard` : baseHref);
  } catch {
    // ignore history restriction errors in restricted webviews
  }
}

export async function checkDashboardServerSession(options?: {
  tokenOverride?: string | null;
  timeoutMs?: number;
  emitOnVerify?: boolean;
}): Promise<DashboardSessionCheckResult> {
  purgeLegacyDashboardV1SessionOnly();
  const persisted = loadPersistedDashboardSession();
  const activeToken =
    options?.tokenOverride !== undefined ? options.tokenOverride : persisted?.token ?? null;

  try {
    const outcome = await getJsonFromBackendEndpoints<{
      ok?: boolean;
      authenticated?: boolean;
      isOwner?: boolean;
      email?: string;
      sessionToken?: string;
      expiresAt?: string;
      isContinuous?: boolean;
      sessionTtlDays?: number;
    }>('/api/dashboard/session', {
      headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : undefined,
      timeoutMs: options?.timeoutMs ?? 8_000,
    });

    if (outcome.ok && outcome.data?.authenticated) {
      const resolvedToken = outcome.data.sessionToken || activeToken;
      const stayDays =
        outcome.data.isContinuous || outcome.data.sessionTtlDays === 0
          ? 0
          : normalizeDashboardStayDays(outcome.data.sessionTtlDays ?? persisted?.stayDays ?? 0);
      if (resolvedToken) {
        savePersistedDashboardSession({
          token: resolvedToken,
          stayDays,
          isContinuous: Boolean(outcome.data.isContinuous || stayDays === 0),
          expiresAt: outcome.data.expiresAt,
          email: outcome.data.email,
        });
      }
      if (options?.emitOnVerify) {
        emitDashboardSessionChanged({
          authenticated: true,
          isOwner: Boolean(outcome.data.isOwner),
          email: outcome.data.email,
          expiresAt: outcome.data.expiresAt || null,
          stayDays,
          isContinuous: Boolean(outcome.data.isContinuous || stayDays === 0),
          reason: 'restored',
        });
      }
      return {
        authenticated: true,
        isOwner: Boolean(outcome.data.isOwner),
        offlineOrUnreachable: false,
        email: outcome.data.email,
        expiresAt: outcome.data.expiresAt,
        isContinuous: Boolean(outcome.data.isContinuous || stayDays === 0),
        stayDays,
        token: resolvedToken,
      };
    }

    if (outcome.statusCode === 401 || (outcome.ok && outcome.data?.authenticated === false)) {
      // «مفتوحة باستمرار حتى تسجيل الخروج» — a continuous session must NEVER be
      // auto-logged-out. Also preserve a still-valid multi-day session if the server
      // transiently recycled (HTTP 200 authenticated: false without explicit logout).
      const isContinuousSession = Boolean(persisted?.isContinuous || persisted?.stayDays === 0);
      const isStillValidMultiDay = Boolean(
        persisted?.token &&
          !isDashboardSessionExpired(persisted) &&
          outcome.statusCode !== 401
      );
      if ((isContinuousSession || isStillValidMultiDay) && persisted?.token) {
        return {
          authenticated: true,
          isOwner: persisted.email === OWNER_EMAIL,
          offlineOrUnreachable: true,
          email: persisted.email,
          expiresAt: persisted.expiresAt,
          isContinuous: isContinuousSession,
          stayDays: persisted.stayDays,
          token: persisted.token,
        };
      }
      clearDashboardSessionStorage();
      emitDashboardSessionChanged({
        authenticated: false,
        reason: 'expired',
      });
      return {
        authenticated: false,
        offlineOrUnreachable: false,
        stayDays: 0,
        token: null,
      };
    }

    if (
      persisted?.token &&
      (persisted.isContinuous || persisted.stayDays === 0 || !isDashboardSessionExpired(persisted))
    ) {
      return {
        authenticated: true,
        offlineOrUnreachable: true,
        email: persisted.email,
        expiresAt: persisted.expiresAt,
        isContinuous: Boolean(persisted.isContinuous || persisted.stayDays === 0),
        stayDays: persisted.stayDays,
        token: persisted.token,
        error: outcome.error,
      };
    }

    return {
      authenticated: false,
      offlineOrUnreachable: true,
      stayDays: persisted?.stayDays ?? 0,
      token: activeToken,
      error: outcome.error,
    };
  } catch (err) {
    if (
      persisted?.token &&
      (persisted.isContinuous || persisted.stayDays === 0 || !isDashboardSessionExpired(persisted))
    ) {
      return {
        authenticated: true,
        offlineOrUnreachable: true,
        email: persisted.email,
        expiresAt: persisted.expiresAt,
        isContinuous: Boolean(persisted.isContinuous || persisted.stayDays === 0),
        stayDays: persisted.stayDays,
        token: persisted.token,
        error: err instanceof Error ? err.message : undefined,
      };
    }
    return {
      authenticated: false,
      offlineOrUnreachable: true,
      stayDays: persisted?.stayDays ?? 0,
      token: activeToken,
      error: err instanceof Error ? err.message : undefined,
    };
  }
}

export async function requestDashboardOtpCode(
  email: string,
  isEn = false
): Promise<{ ok: boolean; message?: string; error?: string }> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!isValidEmailAddress(cleanEmail)) {
    return {
      ok: false,
      error: isEn
        ? 'Please enter a valid email address.'
        : 'يرجى إدخال بريد إلكتروني صحيح.',
    };
  }

  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    message?: string;
    error?: string;
  }>('/api/dashboard/request-otp', { email: cleanEmail }, { timeoutMs: 15_000 });

  if (!outcome.ok) {
    return {
      ok: false,
      error:
        outcome.error ||
        (isEn ? 'Could not send verification code.' : 'تعذر إرسال كود التحقق.'),
    };
  }

  return {
    ok: true,
    message:
      outcome.data?.message ||
      (isEn
        ? 'Verification code sent to your email. Please check Inbox or Spam.'
        : 'تم إرسال كود التحقق إلى بريدك الإلكتروني. يرجى مراجعة صندوق الوارد أو الرسائل غير المرغوب فيها.'),
  };
}

export async function verifyDashboardOtpCode(params: {
  email: string;
  code: string;
  stayDays: DashboardSessionStayDays;
  isEn?: boolean;
}): Promise<DashboardOtpVerifyResult> {
  const isEn = Boolean(params.isEn);
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  const cleanCode = sanitizeOtpDigits(params.code);
  if (!isValidEmailAddress(cleanEmail)) {
    return {
      ok: false,
      token: null,
      stayDays: params.stayDays,
      error: isEn ? 'Please enter a valid email address.' : 'يرجى كتابة بريد إلكتروني صحيح.',
    };
  }
  if (!isStrictSixDigitOtpInput(cleanCode)) {
    return {
      ok: false,
      token: null,
      stayDays: params.stayDays,
      error: isEn
        ? 'Please enter the 6-digit verification code.'
        : 'يرجى إدخال كود التحقق المكون من 6 أرقام.',
    };
  }

  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    isOwner?: boolean;
    email?: string;
    sessionToken?: string;
    token?: string;
    expiresAt?: string;
    isContinuous?: boolean;
    sessionTtlDays?: number;
    error?: string;
  }>(
    '/api/dashboard/verify-otp',
    {
      email: cleanEmail,
      code: cleanCode,
      stayDays: params.stayDays,
    },
    { timeoutMs: 15_000 }
  );

  const token = outcome.data?.sessionToken || outcome.data?.token || null;
  if (!outcome.ok) {
    return {
      ok: false,
      token: null,
      stayDays: params.stayDays,
      error:
        outcome.error ||
        (isEn
          ? 'Verification code is invalid or expired.'
          : 'كود التحقق غير صحيح أو انتهت صلاحيته.'),
    };
  }

  purgeLegacyDashboardV1SessionOnly();
  const isContinuous = outcome.data?.isContinuous ?? params.stayDays === 0;
  if (token) {
    savePersistedDashboardSession({
      token,
      stayDays: params.stayDays,
      isContinuous,
      expiresAt: outcome.data?.expiresAt,
      email: outcome.data?.email || cleanEmail,
    });
  }

  emitDashboardSessionChanged({
    authenticated: true,
    isOwner: Boolean(outcome.data?.isOwner),
    email: outcome.data?.email || cleanEmail,
    expiresAt: outcome.data?.expiresAt || null,
    stayDays: params.stayDays,
    isContinuous,
    reason: 'login',
  });

  return {
    ok: true,
    isOwner: Boolean(outcome.data?.isOwner),
    token,
    email: outcome.data?.email || cleanEmail,
    expiresAt: outcome.data?.expiresAt,
    isContinuous,
    stayDays: params.stayDays,
  };
}

export async function submitDashboardAccessRequest(params: {
  name: string;
  phone: string;
  isEn?: boolean;
}): Promise<DashboardJoinRequestResult> {
  const isEn = Boolean(params.isEn);
  const cleanName = String(params.name || '').trim();
  const cleanPhone = String(params.phone || '').trim();
  if (!cleanName || !cleanPhone) {
    return {
      ok: false,
      message: '',
      error: isEn
        ? 'Please enter your full name and phone number.'
        : 'يرجى إدخال الاسم ورقم التليفون بدقة.',
    };
  }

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
    return {
      ok: false,
      message: '',
      error:
        outcome.error ||
        (isEn ? 'Could not submit access request.' : 'تعذر إرسال طلب الدخول.'),
    };
  }

  return {
    ok: true,
    status: outcome.data?.status || 'pending',
    message:
      outcome.data?.message ||
      (isEn
        ? 'Access request submitted. Your request is under review — please wait up to 24 hours for owner approval.'
        : 'تم إرسال طلب الدخول بنجاح. طلبك قيد المراجعة وعليه الانتظار لمدة تصل إلى 24 ساعة حتى اعتماد المالك.'),
  };
}

export async function checkDashboardAccessRequestStatus(params: {
  phone: string;
  stayDays: DashboardSessionStayDays;
  isEn?: boolean;
}): Promise<DashboardJoinRequestResult> {
  const isEn = Boolean(params.isEn);
  const cleanPhone = String(params.phone || '').trim();
  if (!cleanPhone) {
    return {
      ok: false,
      message: '',
      error: isEn
        ? 'Enter your phone number first to check status.'
        : 'أدخل رقم التليفون أولاً للتحقق من حالة الطلب.',
    };
  }

  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    found?: boolean;
    status?: string;
    email?: string;
    sessionToken?: string;
    expiresAt?: string;
    isContinuous?: boolean;
    message?: string;
    error?: string;
  }>(
    '/api/dashboard/check-request-status',
    { phone: cleanPhone, stayDays: params.stayDays },
    { timeoutMs: 15_000 }
  );

  if (!outcome.ok) {
    return {
      ok: false,
      message: '',
      error:
        outcome.error ||
        (isEn ? 'Could not check request status.' : 'تعذر فحص حالة الطلب.'),
    };
  }

  const token = outcome.data?.sessionToken || null;
  if (outcome.data?.status === 'approved' && token) {
    const isContinuous = outcome.data?.isContinuous ?? params.stayDays === 0;
    savePersistedDashboardSession({
      token,
      stayDays: params.stayDays,
      isContinuous,
      expiresAt: outcome.data?.expiresAt,
      email: outcome.data?.email || OWNER_EMAIL,
    });
    emitDashboardSessionChanged({
      authenticated: true,
      isOwner: false,
      email: outcome.data?.email || OWNER_EMAIL,
      expiresAt: outcome.data?.expiresAt || null,
      stayDays: params.stayDays,
      isContinuous,
      reason: 'login',
    });
  }

  return {
    ok: true,
    found: outcome.data?.found,
    status: outcome.data?.status || 'pending',
    token,
    expiresAt: outcome.data?.expiresAt,
    isContinuous: outcome.data?.isContinuous,
    message:
      outcome.data?.message ||
      (isEn
        ? 'Request is still under review — please wait within the 24-hour review window.'
        : 'الطلب ما زال قيد المراجعة — يرجى الانتظار خلال نافذة الـ 24 ساعة.'),
  };
}

export async function extendDashboardSessionDuration(params: {
  token?: string | null;
  stayDays: DashboardSessionStayDays;
}): Promise<{ ok: boolean; expiresAt?: string | null; isContinuous?: boolean }> {
  const persisted = loadPersistedDashboardSession();
  const activeToken = params.token !== undefined ? params.token : persisted?.token ?? null;
  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    email?: string;
    expiresAt?: string;
    isContinuous?: boolean;
  }>(
    '/api/dashboard/session/extend',
    { stayDays: params.stayDays },
    {
      headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : undefined,
      timeoutMs: 10_000,
    }
  );

  if (!outcome.ok || !outcome.data?.ok) {
    return { ok: false };
  }

  const isContinuous = outcome.data.isContinuous ?? params.stayDays === 0;
  const expiresAt = outcome.data.expiresAt || null;
  if (activeToken) {
    savePersistedDashboardSession({
      token: activeToken,
      stayDays: params.stayDays,
      isContinuous,
      expiresAt: expiresAt || undefined,
      email: outcome.data.email || persisted?.email,
    });
  }
  emitDashboardSessionChanged({
    authenticated: true,
    isOwner: (outcome.data.email || persisted?.email) === OWNER_EMAIL,
    email: outcome.data.email || persisted?.email,
    expiresAt,
    stayDays: params.stayDays,
    isContinuous,
    reason: 'extended',
  });
  return { ok: true, expiresAt, isContinuous };
}

export async function logoutDashboardServerSession(tokenOverride?: string | null): Promise<void> {
  const activeToken =
    tokenOverride !== undefined
      ? tokenOverride
      : loadPersistedDashboardSession()?.token ?? null;
  clearDashboardSessionStorage();
  emitDashboardSessionChanged({
    authenticated: false,
    expiresAt: null,
    reason: 'logout',
  });
  await postJsonToBackendEndpoints(
    '/api/dashboard/logout',
    {},
    {
      headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : undefined,
      timeoutMs: 8_000,
    }
  ).catch(() => undefined);
}

// ---- Owner password login (OTP first time / recovery only) ----
export const OWNER_CREDENTIAL_KEY = 'balaghat_owner_credential_v1';
export function loadOwnerCredential(): string | null {
  if (typeof window === 'undefined') return null;
  const v = getSecureTokenSync(OWNER_CREDENTIAL_KEY);
  return v && v.startsWith('cred_v1.') ? v : null;
}
export async function setOwnerDashboardPassword(password: string): Promise<{ ok: boolean; error?: string }> {
  const persisted = loadPersistedDashboardSession();
  const outcome = await postJsonToBackendEndpoints<{ ok?: boolean; credential?: string; error?: string }>(
    '/api/dashboard/set-password',
    { password },
    { headers: persisted?.token ? { Authorization: `Bearer ${persisted.token}` } : undefined, timeoutMs: 15_000 }
  );
  if (!outcome.ok || !outcome.data?.credential) return { ok: false, error: outcome.error || outcome.data?.error };
  setSecureToken(OWNER_CREDENTIAL_KEY, outcome.data.credential);
  return { ok: true };
}
export async function loginDashboardWithPassword(params: { email: string; password: string; stayDays: DashboardSessionStayDays }): Promise<DashboardOtpVerifyResult> {
  const credential = loadOwnerCredential();
  const outcome = await postJsonToBackendEndpoints<{ ok?: boolean; isOwner?: boolean; email?: string; sessionToken?: string; expiresAt?: string; isContinuous?: boolean; error?: string }>(
    '/api/dashboard/password-login',
    { email: params.email.trim().toLowerCase(), password: params.password, credential, stayDays: params.stayDays },
    { timeoutMs: 15_000 }
  );
  const token = outcome.data?.sessionToken || null;
  if (!outcome.ok || !token) return { ok: false, token: null, stayDays: params.stayDays, error: outcome.error || outcome.data?.error };
  const isContinuous = outcome.data?.isContinuous ?? params.stayDays === 0;
  savePersistedDashboardSession({ token, stayDays: params.stayDays, isContinuous, expiresAt: outcome.data?.expiresAt, email: outcome.data?.email });
  emitDashboardSessionChanged({ authenticated: true, isOwner: true, email: outcome.data?.email, expiresAt: outcome.data?.expiresAt || null, stayDays: params.stayDays, isContinuous, reason: 'login' });
  return { ok: true, isOwner: true, token, email: outcome.data?.email, expiresAt: outcome.data?.expiresAt, isContinuous, stayDays: params.stayDays };
}
