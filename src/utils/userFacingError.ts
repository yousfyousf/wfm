/**
 * src/utils/userFacingError.ts
 *
 * Converts raw transport/server errors into short, safe messages for display.
 * Raw diagnostics (backend URLs, `[web] GET https://…/api/profile?deviceId=…`,
 * `Failed to fetch`, `NET_ERR`, `HTTP 503`, snake_case codes) must never reach
 * the UI: they overflow cards and leak endpoint/device details. The full
 * diagnostic stays available to developers via the `[SyncDiag]` console
 * warnings and `getSyncDiagnostics()` in telemetrySync.
 */

export const CONNECTION_ERROR_AR = 'تعذر الاتصال بالخادم، حاول لاحقاً.';
export const CONNECTION_ERROR_EN = 'Could not connect to the server. Please try again later.';

const MAX_USER_FACING_LENGTH = 220;

const RAW_DIAGNOSTIC_PATTERN =
  /https?:\/\/|\[(?:web|electron|capacitor|node)\]\s+(?:GET|POST|PUT|PATCH|DELETE)\b|NET_ERR|auth_redirect_blocked|deviceId=/i;

const NETWORK_FAILURE_PATTERN =
  /failed to fetch|networkerror|network error|load failed|fetch failed|err_connection|err_network|err_name_not_resolved|err_timed_out|err_aborted|the operation was aborted|aborterror|timeout|timed out|انتهت مهلة الاتصال|تعذر الاتصال بالخادم المركزي|تم توجيه الطلب إلى بوابة تسجيل الدخول/i;

const RAW_CODE_PATTERN = /^(?:HTTP\s+\d{3}|[a-z][a-z0-9]*(?:_[a-z0-9]+)+)$/i;

const ARABIC_PATTERN = /[\u0600-\u06FF]/;

function extractMessage(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw instanceof Error) return raw.message.trim();
  if (raw && typeof raw === 'object' && 'message' in raw) {
    const message = (raw as { message?: unknown }).message;
    if (typeof message === 'string') return message.trim();
  }
  return '';
}

/**
 * Returns a short display-safe message.
 *
 * - Network/transport failures and anything containing a raw diagnostic or
 *   URL collapse to the generic connection message.
 * - Human server messages in the UI language pass through unchanged
 *   (e.g. Arabic validation/profanity explanations).
 * - Anything else (raw English in an Arabic UI, machine codes, empty input)
 *   falls back to the caller-provided, action-specific fallback.
 */
export function toUserFacingError(
  raw: unknown,
  fallback: string,
  isEn = false
): string {
  const message = extractMessage(raw);
  if (!message) return fallback;

  if (RAW_DIAGNOSTIC_PATTERN.test(message) || NETWORK_FAILURE_PATTERN.test(message)) {
    return isEn ? CONNECTION_ERROR_EN : CONNECTION_ERROR_AR;
  }

  if (RAW_CODE_PATTERN.test(message)) return fallback;

  const hasArabic = ARABIC_PATTERN.test(message);
  if (!isEn && !hasArabic) return fallback;
  if (isEn && hasArabic) return fallback;

  if (message.length > MAX_USER_FACING_LENGTH) {
    return `${message.slice(0, MAX_USER_FACING_LENGTH - 1).trimEnd()}…`;
  }
  return message;
}
