import {
  postJsonToBackendEndpoints,
  type BackendRequestOutcome,
} from './telemetrySync.ts';

export interface UserBanInfo {
  userKey: string;
  deviceId?: string;
  operatorName?: string;
  operatorPhone?: string;
  reason: string;
  bannedBy: string;
  bannedAt: string;
}

export interface BanUserPayload {
  reason?: string;
  deviceId?: string;
  operatorName?: string;
  operatorPhone?: string;
  uid?: string;
}

export async function banDashboardUser(
  userKey: string,
  payload: BanUserPayload,
  headers?: Record<string, string>
): Promise<BackendRequestOutcome<{ ok: boolean; ban?: UserBanInfo; error?: string }>> {
  return postJsonToBackendEndpoints<{ ok: boolean; ban?: UserBanInfo; error?: string }>(
    `/api/dashboard/users/${encodeURIComponent(userKey)}/ban`,
    payload,
    { headers }
  );
}

export async function unbanDashboardUser(
  userKey: string,
  headers?: Record<string, string>
): Promise<BackendRequestOutcome<{ ok: boolean; userKey?: string; unbanned?: boolean; error?: string }>> {
  return postJsonToBackendEndpoints<{ ok: boolean; userKey?: string; unbanned?: boolean; error?: string }>(
    `/api/dashboard/users/${encodeURIComponent(userKey)}/unban`,
    {},
    { headers }
  );
}
