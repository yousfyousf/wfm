/**
 * Maps stable transport/provider failure codes to concise local UI copy.
 * Unknown provider text is never guessed or translated; it is passed to the
 * existing safe mapper, which keeps same-language human messages and uses the
 * caller's action-specific fallback for raw diagnostics or foreign-language text.
 */
import { toUserFacingError } from './userFacingError';

export type ProviderErrorReason =
  | 'connection'
  | 'timeout'
  | 'popup_blocked'
  | 'file_rejected'
  | 'usage_limit'
  | 'invalid_authentication'
  | 'permission_denied'
  | 'service_unavailable'
  | 'unknown';

function errorText(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw instanceof Error) {
    const code = (raw as Error & { code?: unknown }).code;
    return [raw.message, code].filter((part) => part !== undefined && part !== null).map(String).join(' ').trim();
  }
  if (!raw || typeof raw !== 'object') return '';
  const value = raw as Record<string, unknown>;
  const nested = value.error && typeof value.error === 'object'
    ? value.error as Record<string, unknown>
    : null;
  return [
    value.errorCode,
    value.code,
    value.statusCode,
    value.status,
    value.message,
    typeof value.error === 'string' ? value.error : undefined,
    nested?.code,
    nested?.message,
  ].filter((part) => part !== undefined && part !== null).map(String).join(' ');
}

/** Recognizes only explicit provider codes, HTTP statuses, or known phrases. */
export function classifyProviderError(raw: unknown): ProviderErrorReason {
  const text = errorText(raw);
  if (/\bauth\/popup-blocked\b|popup[_ -]?blocked/i.test(text)) return 'popup_blocked';
  if (/\b(?:timeout|timed out|etimedout|aborterror|timeout_error)\b|انتهت مهلة/i.test(text)) return 'timeout';
  if (/\b(?:network_error|failed to fetch|networkerror|network error|err_connection|econnreset|enotfound|fetch failed)\b|تعذر الاتصال/i.test(text)) return 'connection';
  if (/(?:\b429\b|too many requests|rate[ _-]?limit|quota[ _-]?(?:exceeded|limit)|resource_exhausted|usage_limit|تجاوز.{0,20}(?:الحصة|حد الاستخدام)|بلغ.{0,20}حد الاستخدام)/i.test(text)) return 'usage_limit';
  if (/(?:\b413\b|\b415\b|invalid[_ -]?(?:image|file)|unsupported[_ -]?(?:image|file|media[_ -]?type)|file[_ -]?(?:rejected|too[_ -]?large)|image[_ -]?too[_ -]?large|unsupported file|invalid image|الملف ليس صورة|الصورة كبيرة جداً|نوع الملف غير مدعوم|صيغة الملف غير مدعومة|اختيار ملف صورة صالح)/i.test(text)) return 'file_rejected';
  if (/(?:\b401\b|invalid[_ -]?(?:api[_ -]?)?key|unauthenticated|authentication[_ -]?(?:failed|expired|rejected)|unauthorized|مفتاح(?:\s+API)?\s+غير صالح|بيانات المصادقة.{0,15}(?:مرفوضة|غير صالحة|منتهية))/i.test(text)) return 'invalid_authentication';
  if (/(?:\b403\b|permission[_ -]?denied|forbidden|insufficient[_ -]?permissions?|لا تملك صلاحية|غير مخول|صلاحيات غير كافية)/i.test(text)) return 'permission_denied';
  if (/(?:\b503\b|service[_ -]?unavailable|temporarily unavailable|upstream[_ -]?unavailable)/i.test(text)) return 'service_unavailable';
  return 'unknown';
}

const LOCALIZED_REASON: Record<Exclude<ProviderErrorReason, 'unknown'>, { ar: string; en: string }> = {
  connection: {
    ar: 'تعذر الاتصال بالخدمة. تحقق من الاتصال وحاول مرة أخرى.',
    en: 'Could not connect to the service. Check your connection and try again.',
  },
  timeout: {
    ar: 'انتهت مهلة استجابة الخدمة. حاول مرة أخرى.',
    en: 'The service response timed out. Please try again.',
  },
  popup_blocked: {
    ar: 'حُظرت نافذة تسجيل Google. على الهاتف، افتح التطبيق في متصفح عادي واسمح بالنوافذ المنبثقة، ثم أعد المحاولة.',
    en: 'The Google sign-in popup was blocked. On a phone, open the app in a regular browser and allow pop-ups, then try again.',
  },
  file_rejected: {
    ar: 'رفضت الخدمة الملف. تحقق من صيغته وحجمه ثم حاول مرة أخرى.',
    en: 'The service rejected the file. Check its format and size, then try again.',
  },
  usage_limit: {
    ar: 'تم بلوغ حد الاستخدام لدى الخدمة. حاول لاحقًا أو استخدم مزودًا آخر مُعدًا.',
    en: 'The service usage limit was reached. Try later or use another configured provider.',
  },
  invalid_authentication: {
    ar: 'رفضت الخدمة بيانات المصادقة أو انتهت صلاحيتها. سجّل الدخول مجددًا أو تحقق من المفتاح المُعد.',
    en: 'The service rejected the authentication or it expired. Sign in again or check the configured key.',
  },
  permission_denied: {
    ar: 'لا تسمح صلاحيات الحساب بهذه العملية. تحقق من أذونات التكامل.',
    en: 'The account does not have permission for this operation. Check the integration permissions.',
  },
  service_unavailable: {
    ar: 'الخدمة غير متاحة حاليًا. حاول مرة أخرى لاحقًا.',
    en: 'The service is currently unavailable. Please try again later.',
  },
};

export function toProviderFacingError(raw: unknown, fallback: string, isEn = false): string {
  const reason = classifyProviderError(raw);
  if (reason !== 'unknown') return LOCALIZED_REASON[reason][isEn ? 'en' : 'ar'];
  return toUserFacingError(raw, fallback, isEn);
}
