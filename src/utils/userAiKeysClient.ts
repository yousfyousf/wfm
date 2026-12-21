import {
  ensureOperatorSessionToken,
  getCachedOperatorTokenHeader,
  getJsonFromBackendEndpoints,
  patchJsonToBackendEndpoints,
} from './telemetrySync';

export interface UserAiKeyMetadata {
  id: string;
  provider: 'gemini' | 'openrouter' | 'groq' | 'mistral';
  label: string;
  model: string;
  enabled: boolean;
  addedAt: string;
  last4: string;
}

export interface UserAiKeysResponse {
  ok: boolean;
  keys?: UserAiKeyMetadata[];
  durable?: boolean;
  error?: string;
}

export interface UserAiKeysRequestResult {
  ok: boolean;
  data?: UserAiKeysResponse;
  error: string;
}

const authHeaders = () => ({
  'X-Requested-With': 'XMLHttpRequest',
  ...getCachedOperatorTokenHeader(),
});

export async function getUserAiKeys(): Promise<UserAiKeysRequestResult> {
  await ensureOperatorSessionToken().catch(() => null);
  const result = await getJsonFromBackendEndpoints<UserAiKeysResponse>(
    '/api/user/ai-keys',
    { headers: authHeaders(), timeoutMs: 15_000 },
  );
  if (!result.ok || !result.data?.ok) {
    return { ok: false, error: result.error || result.data?.error || 'تعذر تحميل المفاتيح.' };
  }
  return { ok: true, data: result.data, error: '' };
}

export async function patchUserAiKeys(
  payload: Record<string, unknown>,
): Promise<UserAiKeysRequestResult> {
  await ensureOperatorSessionToken().catch(() => null);
  const result = await patchJsonToBackendEndpoints<UserAiKeysResponse>(
    '/api/user/ai-keys',
    payload,
    { headers: authHeaders(), timeoutMs: 20_000 },
  );
  if (!result.ok || !result.data?.ok) {
    return { ok: false, error: result.error || result.data?.error || 'تعذر حفظ المفاتيح.' };
  }
  return { ok: true, data: result.data, error: '' };
}
