/**
 * src/utils/profanityFilter.ts
 *
 * Comprehensive Arabic & English profanity and abusive terms filter.
 * Normalizes Arabic letters (tatweel, diacritics, hamza variations, alef/ya)
 * to detect obfuscated offensive words and protect social posts and chat threads.
 */

// Normalized root keywords for vulgarities, curses, and abusive terms
const PROFANITY_ROOTS_AR = [
  'كسم',
  'شرموط',
  'عرص',
  'قحب',
  'متناك',
  'منيك',
  'خول',
  'زب',
  'طيز',
  'كسك',
  'كسها',
  'كسي',
  'ديوث',
  'ابن الكلب',
  'ابن الحرام',
  'ابن القحبة',
  'ابن الشرموطة',
  'يلعن',
  'لعنة',
  'سافل',
  'حقير',
  'منحط',
  'وسخ',
  'يا كلب',
  'يا حمار',
  'يا خنزير',
  'منيكة',
  'شرمطة',
  'عرصة',
  'نجس',
  'انيكك',
  'انيك',
  'ينيك',
  'تناك',
  'بزاز',
  'فحل',
  'شهوة',
  'سكس',
  'بورن',
];

const PROFANITY_ROOTS_EN = [
  'fuck',
  'fucking',
  'fucker',
  'shit',
  'bitch',
  'asshole',
  'dick',
  'pussy',
  'cunt',
  'whore',
  'slut',
  'bastard',
  'motherfucker',
  'nigger',
  'faggot',
];

/**
 * Normalizes text for robust matching by removing diacritics, tatweel, repeated spaces,
 * and harmonizing Arabic character variants.
 */
export function normalizeArabicText(text: string): string {
  if (!text || typeof text !== 'string') return '';

  return (
    text
      // Remove diacritics / Tashkeel
      .replace(/[\u064B-\u065F\u0670]/g, '')
      // Remove Tatweel (Kashida)
      .replace(/\u0640/g, '')
      // Harmonize Alef variants
      .replace(/[إأآا]/g, 'ا')
      // Harmonize Ya and Alef Maqsura
      .replace(/[يىئ]/g, 'ي')
      // Harmonize Ta Marbuta and Ha
      .replace(/ة/g, 'ه')
      // Harmonize Waw with Hamza
      .replace(/ؤ/g, 'و')
      // Collapse repeated duplicate letters (e.g. كككككسسس -> كس)
      .replace(/(.)\1{2,}/g, '$1$1')
      // Lowercase English
      .toLowerCase()
      // Remove punctuation used to disguise words (e.g. ك.س.م -> كسم)
      .replace(/[._\-*~#@$!/\\|+]/g, '')
      // Normalize whitespace
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Checks whether the given text contains any forbidden abusive or profanity term.
 */
export function containsProfanity(text: string): boolean {
  if (!text || typeof text !== 'string') return false;

  const normalized = normalizeArabicText(text);
  const words = normalized.split(/\s+/);

  // Check Arabic roots
  for (const root of PROFANITY_ROOTS_AR) {
    const normalizedRoot = normalizeArabicText(root);
    if (!normalizedRoot) continue;
    // Check whole word or substring within word
    if (normalized.includes(normalizedRoot)) {
      return true;
    }
  }

  // Check English roots
  const lowerRaw = text.toLowerCase();
  for (const word of PROFANITY_ROOTS_EN) {
    const re = new RegExp(`\\b${word}\\b`, 'i');
    if (re.test(lowerRaw) || lowerRaw.includes(word)) {
      return true;
    }
  }

  return false;
}

/**
 * Replaces any detected profanity in text with asterisks (***).
 */
export function censorProfanity(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let result = text;

  for (const root of PROFANITY_ROOTS_AR) {
    const re = new RegExp(root, 'gi');
    result = result.replace(re, '***');
  }

  for (const word of PROFANITY_ROOTS_EN) {
    const re = new RegExp(`\\b${word}\\b`, 'gi');
    result = result.replace(re, '***');
  }

  return result;
}

export const PROFANITY_CATEGORIES_INFO = [
  { id: 'curses', ar: 'الشتائم والسباب الصريح', en: 'Direct curses & slurs' },
  { id: 'insults', ar: 'الإساءات والتحقير اللفظي', en: 'Verbal harassment & insults' },
  { id: 'inappropriate', ar: 'المحتوى الإباحي وغير اللائق', en: 'Vulgar & explicit terms' },
];
