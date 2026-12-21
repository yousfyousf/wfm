export function communityTranslationErrorMessage(code: unknown, isEn: boolean): string {
  const key = typeof code === 'string' ? code : '';
  const messages: Record<string, { ar: string; en: string }> = {
    INVALID_LANGUAGE: { ar: 'لغة الترجمة غير مدعومة.', en: 'The selected translation language is not supported.' },
    POST_NOT_FOUND: { ar: 'هذا المنشور غير متاح للترجمة أو لم تعد تملك صلاحية رؤيته.', en: 'This post is unavailable for translation or you no longer have permission to view it.' },
    POST_CHANGED: { ar: 'تغيّر المنشور أثناء الترجمة؛ أعد المحاولة على النص الحالي.', en: 'The post changed during translation. Try again with the current text.' },
    EMPTY_POST: { ar: 'لا يوجد نص في هذا المنشور لترجمته.', en: 'This post has no text to translate.' },
    POST_TOO_LONG: { ar: 'هذا المنشور أطول من الحد المسموح للترجمة.', en: 'This post is longer than the translation limit.' },
    NO_AI_KEYS: { ar: 'أضف مفتاح AI خاصًا بحسابك في الإعدادات لتفعيل الترجمة.', en: 'Add an AI key to your account in Settings to enable translation.' },
    AI_QUOTA: { ar: 'بلغ مفتاح AI حد الاستخدام؛ حاول لاحقًا أو استخدم مفتاحًا آخر.', en: 'The AI key reached its usage limit. Try later or use another key.' },
    AI_AUTH: { ar: 'رفض مزود AI المفتاح؛ تحقّق من إعداداته.', en: 'The AI provider rejected the key. Check its configuration.' },
    AI_RESPONSE_INVALID: { ar: 'أعاد مزود AI نتيجة غير صالحة؛ حاول مرة أخرى.', en: 'The AI provider returned an invalid result. Please try again.' },
    AI_UNAVAILABLE: { ar: 'خدمة الترجمة غير متاحة حاليًا؛ حاول لاحقًا.', en: 'The translation service is unavailable right now. Try again later.' },
    TRANSLATION_PENDING: { ar: 'تُجهّز ترجمة هذا المنشور الآن؛ انتظر قليلًا ثم أعد المحاولة.', en: 'This post is being translated now. Wait briefly, then try again.' },
    TRANSLATION_CACHE_UNAVAILABLE: { ar: 'تعذر الوصول إلى مخزن الترجمات؛ حاول لاحقًا.', en: 'The translation cache is unavailable. Please try again later.' },
    RATE_LIMITED: { ar: 'تجاوزت عدد طلبات الترجمة المؤقت؛ انتظر قليلًا.', en: 'You have made too many translation requests. Please wait a bit.' },
  };
  const message = messages[key];
  if (message) return message[isEn ? 'en' : 'ar'];
  return isEn ? 'Could not translate this post right now.' : 'تعذرت ترجمة هذا المنشور الآن.';
}
