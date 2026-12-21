import {
  getDeviceSecretHash,
  getDeviceSecretHeaderAsync,
  getJsonFromBackendEndpoints,
  getOrCreateDeviceId,
  postJsonToBackendEndpoints,
  saveOperatorSessionToken,
} from './telemetrySync';

/**
 * Sync approval only (v2.0.41): entering the app needs just name + phone.
 * A sync account always has a password. Ordinary new registrations activate
 * automatically; an account re-requested after owner unban waits for approval.
 */
export type UserApprovalStatus = 'none' | 'pending' | 'approved' | 'suspended' | 'banned';
export type SyncApprovalStatus = UserApprovalStatus;

export interface UserApprovalRequest {
  userKey: string;
  deviceId?: string;
  operatorName?: string;
  operatorPhone?: string;
  status: UserApprovalStatus;
  requestedAt: string;
  registeredAt?: string;
  lastLoginAt?: string;
  decidedAt?: string;
  decidedBy?: string;
  /** Whether a password is registered — the password/hash never leave the server. */
  hasPassword?: boolean;
  passwordResetRequired?: boolean;
  deviceCount?: number;
}

/**
 * Stable per-device sync-approval key. The backend `userApprovalStore` keys
 * sync approvals by this value, so the same device keeps the same identity
 * across app restarts and updates.
 */
export function getUserApprovalKey(): string {
  return getOrCreateDeviceId();
}

export async function requestSyncAccess(params: {
  operatorName?: string;
  operatorPhone?: string;
  /** First-registration password; sent once over HTTPS, hashed server-side. */
  password: string;
}): Promise<{ status: UserApprovalStatus | null; hasPassword?: boolean; error?: string; code?: string }> {
  if (!params.password.trim() || params.password.length < 6 || params.password.length > 128) {
    const missing = !params.password.trim();
    return {
      status: null,
      code: missing ? 'registration_password_required' : 'registration_password_invalid',
      error: missing
        ? 'يلزم تعيين كلمة سر للحساب.'
        : 'يجب أن تكون كلمة السر بين 6 و128 حرفاً.',
    };
  }
  const userKey = getUserApprovalKey();
  const payload: Record<string, unknown> = {
    userKey,
    deviceId: userKey,
  };
  if (params.operatorName?.trim()) payload.operatorName = params.operatorName.trim();
  if (params.operatorPhone?.trim()) payload.operatorPhone = params.operatorPhone.trim();
  payload.password = params.password;
  payload.deviceSecretHash = await getDeviceSecretHash();
  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    status?: UserApprovalStatus;
    hasPassword?: boolean;
    code?: string;
    error?: string;
  }>('/api/sync-requests', payload, { timeoutMs: 15000 });
  if (!outcome.ok || !outcome.data) {
    return {
      status: null,
      code: outcome.data?.code,
      error: outcome.error || 'تعذر إرسال طلب المزامنة.',
    };
  }
  return { status: outcome.data.status ?? null, hasPassword: outcome.data.hasPassword };
}

export interface UserApprovalStatusResult {
  status: UserApprovalStatus | null;
  approved: boolean;
  hasPassword?: boolean;
  passwordResetRequired?: boolean;
  error?: string;
}

export async function fetchSyncApprovalStatus(): Promise<UserApprovalStatusResult> {
  const key = encodeURIComponent(getUserApprovalKey());
  const outcome = await getJsonFromBackendEndpoints<{
    ok?: boolean;
    status?: UserApprovalStatus;
    approved?: boolean;
    hasPassword?: boolean;
    passwordResetRequired?: boolean;
    error?: string;
  }>(`/api/sync-request/status?userKey=${key}`, {
    timeoutMs: 15000,
    headers: await getDeviceSecretHeaderAsync(),
  });
  if (!outcome.ok || !outcome.data) {
    return { status: null, approved: false, error: outcome.error || 'تعذر التحقق من حالة المزامنة.' };
  }
  return {
    status: outcome.data.status ?? 'none',
    approved: Boolean(outcome.data.approved),
    hasPassword: outcome.data.hasPassword,
    passwordResetRequired: outcome.data.passwordResetRequired,
  };
}

export interface OperatorLoginResult {
  ok: boolean;
  code?: string;
  error?: string;
  operatorName?: string;
  operatorPhone?: string;
}

interface OperatorTokenResponse {
  ok?: boolean;
  operatorToken?: string;
  deviceId?: string;
  operatorName?: string;
  operatorPhone?: string;
  expiresAt?: string;
  code?: string;
  error?: string;
}

function acceptOperatorToken(
  data: OperatorTokenResponse | undefined,
  fallbackPhone?: string
): OperatorLoginResult {
  const token = typeof data?.operatorToken === 'string' ? data.operatorToken.trim() : '';
  if (!token) {
    return { ok: false, code: data?.code, error: data?.error || 'تعذر إكمال تسجيل الدخول.' };
  }
  saveOperatorSessionToken({
    token,
    deviceId: data?.deviceId || getUserApprovalKey(),
    operatorPhone: data?.operatorPhone || fallbackPhone,
    expiresAt: data?.expiresAt,
  });
  return { ok: true, operatorName: data?.operatorName, operatorPhone: data?.operatorPhone };
}

/**
 * Sync login from any device with name + phone + password. On correct data
 * the server binds this device to the already sync-approved identity — no
 * new owner approval. Wrong data gets one generic error.
 */
export async function loginWithCredentials(params: {
  operatorName: string;
  operatorPhone: string;
  password: string;
}): Promise<OperatorLoginResult> {
  const deviceId = getUserApprovalKey();
  const outcome = await postJsonToBackendEndpoints<OperatorTokenResponse>(
    '/api/operator/login',
    {
      deviceId,
      operatorName: params.operatorName.trim(),
      operatorPhone: params.operatorPhone.trim(),
      password: params.password,
      deviceSecretHash: await getDeviceSecretHash(),
    },
    { timeoutMs: 15000, headers: await getDeviceSecretHeaderAsync() }
  );
  if (!outcome.ok || !outcome.data?.operatorToken) {
    return {
      ok: false,
      code: outcome.data?.code,
      error: outcome.data?.error || outcome.error || 'بيانات الدخول غير صحيحة.',
    };
  }
  return acceptOperatorToken(outcome.data, params.operatorPhone);
}

export async function recoverOperatorPassword(params: {
  operatorName: string;
  operatorPhone: string;
  recoveryCode: string;
  newPassword: string;
}): Promise<{ ok: boolean; error?: string; code?: string }> {
  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    error?: string;
    code?: string;
  }>(
    '/api/operator/password/recover',
    {
      operatorName: params.operatorName.trim(),
      operatorPhone: params.operatorPhone.trim(),
      recoveryCode: params.recoveryCode.trim(),
      newPassword: params.newPassword,
    },
    { timeoutMs: 15_000 }
  );
  return outcome.ok
    ? { ok: true }
    : {
        ok: false,
        code: outcome.data?.code,
        error: outcome.data?.error || outcome.error || 'تعذر استعادة الحساب.',
      };
}

/** Password sync-login on an already-bound sync-approved device. */
export async function loginBoundDeviceWithPassword(params: {
  operatorPhone?: string;
  password: string;
}): Promise<OperatorLoginResult> {
  const outcome = await postJsonToBackendEndpoints<OperatorTokenResponse>(
    '/api/operator/session',
    {
      deviceId: getUserApprovalKey(),
      operatorPhone: params.operatorPhone || '',
      password: params.password,
    },
    { timeoutMs: 15000, headers: await getDeviceSecretHeaderAsync() }
  );
  if (!outcome.ok || !outcome.data?.operatorToken) {
    return {
      ok: false,
      code: outcome.data?.code,
      error: outcome.data?.error || outcome.error || 'بيانات الدخول غير صحيحة.',
    };
  }
  return acceptOperatorToken(outcome.data, params.operatorPhone);
}

/** Legacy sync-approved user sets their first password on the bound device. */
export async function setupOperatorPassword(params: {
  operatorPhone?: string;
  password: string;
}): Promise<OperatorLoginResult> {
  const outcome = await postJsonToBackendEndpoints<OperatorTokenResponse>(
    '/api/operator/password/setup',
    {
      deviceId: getUserApprovalKey(),
      operatorPhone: params.operatorPhone || '',
      password: params.password,
    },
    { timeoutMs: 15000, headers: await getDeviceSecretHeaderAsync() }
  );
  if (!outcome.ok || !outcome.data?.operatorToken) {
    return {
      ok: false,
      code: outcome.data?.code,
      error: outcome.data?.error || outcome.error || 'تعذر حفظ كلمة السر.',
    };
  }
  return acceptOperatorToken(outcome.data, params.operatorPhone);
}

export async function changeOperatorPassword(params: {
  operatorPhone?: string;
  currentPassword: string;
  newPassword: string;
}): Promise<OperatorLoginResult> {
  const outcome = await postJsonToBackendEndpoints<OperatorTokenResponse>(
    '/api/operator/password/change',
    {
      deviceId: getUserApprovalKey(),
      operatorPhone: params.operatorPhone || '',
      currentPassword: params.currentPassword,
      newPassword: params.newPassword,
    },
    { timeoutMs: 15000, headers: await getDeviceSecretHeaderAsync() }
  );
  if (!outcome.ok || !outcome.data?.operatorToken) {
    return {
      ok: false,
      code: outcome.data?.code,
      error: outcome.data?.error || outcome.error || 'تعذر تغيير كلمة السر.',
    };
  }
  return acceptOperatorToken(outcome.data, params.operatorPhone);
}

/**
 * Owner-only: list every sync request (pending / approved / suspended).
 */
export async function fetchSyncApprovalRequests(headers?: Record<string, string>): Promise<UserApprovalRequest[]> {
  const outcome = await getJsonFromBackendEndpoints<{ ok?: boolean; requests?: UserApprovalRequest[] }>(
    '/api/dashboard/sync-requests',
    { headers: headers || {}, timeoutMs: 15000 }
  );
  const requests = outcome.data?.requests;
  return Array.isArray(requests) ? requests : [];
}

export async function approveSyncAccess(
  userKey: string,
  headers?: Record<string, string>,
  opts?: { transfer?: boolean }
): Promise<{ ok: boolean; error?: string; code?: string }> {
  const outcome = await postJsonToBackendEndpoints<{ ok?: boolean; error?: string; code?: string }>(
    `/api/dashboard/users/${encodeURIComponent(userKey)}/approve`,
    opts?.transfer ? { transfer: true } : {},
    { headers: headers || {}, timeoutMs: 15000 }
  );
  return outcome.ok
    ? { ok: true }
    : { ok: false, error: outcome.error || 'تعذر اعتماد الطلب.', code: outcome.data?.code };
}

export async function suspendSyncAccess(
  userKey: string,
  headers?: Record<string, string>
): Promise<{ ok: boolean; error?: string }> {
  const outcome = await postJsonToBackendEndpoints<{ ok?: boolean; error?: string }>(
    `/api/dashboard/users/${encodeURIComponent(userKey)}/suspend`,
    {},
    { headers: headers || {}, timeoutMs: 15000 }
  );
  return outcome.ok ? { ok: true } : { ok: false, error: outcome.error || 'تعذر إيقاف الطلب.' };
}

/** Owner-only: reset (clear) or force-change a user's password. Never views it. */
export async function resetUserPassword(
  userKey: string,
  mode: 'reset' | 'force-change',
  headers?: Record<string, string>
): Promise<{ ok: boolean; error?: string; user?: UserApprovalRequest }> {
  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    error?: string;
    user?: UserApprovalRequest;
  }>(`/api/dashboard/users/${encodeURIComponent(userKey)}/password/reset`, { mode }, {
    headers: headers || {},
    timeoutMs: 15000,
  });
  return outcome.ok
    ? { ok: true, user: outcome.data?.user }
    : { ok: false, error: outcome.error || 'تعذر إعادة تعيين كلمة السر.' };
}

// Back-compat aliases for older call sites; semantics are sync-only now.
export const requestUserAccess = requestSyncAccess;
export const fetchUserApprovalStatus = fetchSyncApprovalStatus;
export const fetchUserApprovalRequests = fetchSyncApprovalRequests;
export const approveUserAccess = approveSyncAccess;
export const suspendUserAccess = suspendSyncAccess;
