import {
  getDeviceSecretHash,
  getDeviceSecretHeaderAsync,
  getJsonFromBackendEndpoints,
  getOrCreateDeviceId,
  postJsonToBackendEndpoints,
  saveOperatorSessionToken,
} from './telemetrySync';

export type UserApprovalStatus = 'pending' | 'approved' | 'suspended';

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
 * Stable per-device approval key. The backend `userApprovalStore` keys
 * approvals by this value, so the same device keeps the same identity
 * across app restarts and updates.
 */
export function getUserApprovalKey(): string {
  return getOrCreateDeviceId();
}

export async function requestUserAccess(params: {
  operatorName?: string;
  operatorPhone?: string;
  /** First-registration password; sent once over HTTPS, hashed server-side. */
  password?: string;
}): Promise<{ status: UserApprovalStatus | null; hasPassword?: boolean; error?: string; code?: string }> {
  const userKey = getUserApprovalKey();
  const payload: Record<string, unknown> = {
    userKey,
    deviceId: userKey,
  };
  if (params.operatorName?.trim()) payload.operatorName = params.operatorName.trim();
  if (params.operatorPhone?.trim()) payload.operatorPhone = params.operatorPhone.trim();
  if (params.password) payload.password = params.password;
  payload.deviceSecretHash = await getDeviceSecretHash();
  const outcome = await postJsonToBackendEndpoints<{
    ok?: boolean;
    status?: UserApprovalStatus;
    hasPassword?: boolean;
    code?: string;
    error?: string;
  }>('/api/dashboard/user-requests', payload, { timeoutMs: 15000 });
  if (!outcome.ok || !outcome.data) {
    return {
      status: null,
      code: outcome.data?.code,
      error: outcome.error || 'تعذر إرسال طلب الموافقة.',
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

export async function fetchUserApprovalStatus(): Promise<UserApprovalStatusResult> {
  const key = encodeURIComponent(getUserApprovalKey());
  const outcome = await getJsonFromBackendEndpoints<{
    ok?: boolean;
    status?: UserApprovalStatus;
    approved?: boolean;
    hasPassword?: boolean;
    passwordResetRequired?: boolean;
    error?: string;
  }>(`/api/user-approval/status?userKey=${key}`, {
    timeoutMs: 15000,
    headers: await getDeviceSecretHeaderAsync(),
  });
  if (!outcome.ok || !outcome.data) {
    return { status: null, approved: false, error: outcome.error || 'تعذر التحقق من حالة الموافقة.' };
  }
  return {
    status: outcome.data.status ?? 'pending',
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
 * Login from any device with name + phone + password. On correct data the
 * server binds this device to the already-approved identity — no new owner
 * approval. Wrong data gets one generic error.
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

/** Password login on an already-bound approved device. */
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

/** Legacy approved user sets their first password on the bound device. */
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
 * Owner-only: list every access request (pending / approved / suspended).
 */
export async function fetchUserApprovalRequests(headers?: Record<string, string>): Promise<UserApprovalRequest[]> {
  const outcome = await getJsonFromBackendEndpoints<{ ok?: boolean; requests?: UserApprovalRequest[] }>(
    '/api/dashboard/user-requests',
    { headers: headers || {}, timeoutMs: 15000 }
  );
  const requests = outcome.data?.requests;
  return Array.isArray(requests) ? requests : [];
}

export async function approveUserAccess(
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

export async function suspendUserAccess(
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
