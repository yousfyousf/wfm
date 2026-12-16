import { getDeviceSecretHash, getDeviceSecretHeader, getJsonFromBackendEndpoints, getOrCreateDeviceId, postJsonToBackendEndpoints } from './telemetrySync';

export type UserApprovalStatus = 'pending' | 'approved' | 'suspended';

export interface UserApprovalRequest {
  userKey: string;
  deviceId?: string;
  operatorName?: string;
  operatorPhone?: string;
  status: UserApprovalStatus;
  requestedAt: string;
  decidedAt?: string;
  decidedBy?: string;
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
}): Promise<{ status: UserApprovalStatus | null; error?: string }> {
  const userKey = getUserApprovalKey();
  const payload: Record<string, unknown> = {
    userKey,
    deviceId: userKey,
  };
  if (params.operatorName?.trim()) payload.operatorName = params.operatorName.trim();
  if (params.operatorPhone?.trim()) payload.operatorPhone = params.operatorPhone.trim();
  payload.deviceSecretHash = await getDeviceSecretHash();
  const outcome = await postJsonToBackendEndpoints<{ ok?: boolean; status?: UserApprovalStatus; error?: string }>(
    '/api/dashboard/user-requests',
    payload,
    { timeoutMs: 15000 }
  );
  if (!outcome.ok || !outcome.data) {
    return { status: null, error: outcome.error || 'تعذر إرسال طلب الموافقة.' };
  }
  return { status: outcome.data.status ?? null };
}

export async function fetchUserApprovalStatus(): Promise<{
  status: UserApprovalStatus | null;
  approved: boolean;
  error?: string;
}> {
  const key = encodeURIComponent(getUserApprovalKey());
  const outcome = await getJsonFromBackendEndpoints<{
    ok?: boolean;
    status?: UserApprovalStatus;
    approved?: boolean;
    error?: string;
  }>(`/api/user-approval/status?userKey=${key}`, { timeoutMs: 15000, headers: getDeviceSecretHeader() });
  if (!outcome.ok || !outcome.data) {
    return { status: null, approved: false, error: outcome.error || 'تعذر التحقق من حالة الموافقة.' };
  }
  return { status: outcome.data.status ?? 'pending', approved: Boolean(outcome.data.approved) };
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
