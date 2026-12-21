export const CLOUD_OCR_CONSENT_AR =
  'هل توافق على إرسال هذه الصورة إلى خادم WFM للقراءة السحابية؟ قد يمررها الخادم إلى مزود الرؤية المهيأ (مثل Gemini أو OpenRouter أو Groq أو Mistral)، بما في ذلك التحول لمزود آخر عند تعذر الأول. موافقتك تخص هذه الصورة فقط. إذا رفضت، لن تُرسل لأغراض OCR السحابي؛ وسيظل إرفاق الصورة أو مزامنتها ضمن سير العمل المعتاد للتطبيق منفصلًا عن هذا الإذن.';

export const CLOUD_OCR_CONSENT_EN =
  'Allow this photo to be sent to the WFM server for cloud OCR? The server may forward it to configured vision providers (such as Gemini, OpenRouter, Groq, or Mistral), including fallback to another provider. This approval applies to this photo only. If you decline, it will not be sent for cloud OCR; attaching or syncing the photo through the app’s normal workflow is separate from this permission.';

/** Ask for one-photo consent. Missing browser UI means no cloud consent. */
export function confirmCloudOcrConsent(
  isEnglish: boolean,
  confirmFn?: (message: string) => boolean,
): boolean {
  if (confirmFn) return confirmFn(isEnglish ? CLOUD_OCR_CONSENT_EN : CLOUD_OCR_CONSENT_AR);
  if (typeof window === 'undefined' || typeof window.confirm !== 'function') return false;
  return window.confirm(isEnglish ? CLOUD_OCR_CONSENT_EN : CLOUD_OCR_CONSENT_AR);
}
