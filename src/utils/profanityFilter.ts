/**
 * src/utils/profanityFilter.ts
 *
 * Comprehensive Arabic & English profanity and abusive terms filter.
 * Normalizes Arabic letters (BiDi/zero-width marks, tatweel, diacritics,
 * hamza variants, punctuation/spaced single-letter evasion, leetspeak)
 * while avoiding false positives on everyday words such as "دخول" or "زبون".
 */

// Unambiguous Arabic roots that are safe for substring/stem matching
const SUBSTRING_AR_ROOTS = [
  'كسم',
  'شرموط',
  'شرمطه',
  'قحب',
  'متناك',
  'منيك',
  'منيكه',
  'ديوث',
  'طيز',
  'كسك',
  'كسها',
  'كسي',
  'ابن الكلب',
  'ابن الحرام',
  'ابن القحبه',
  'ابن الشرموطه',
  'يلعن',
  'انيكك',
  'انيك',
  'ينيك',
  'تناك',
  'بزاز',
  'بورن',
  'عاهره',
  'شاذ جنسيا',
  'يا كلب',
  'يا حمار',
  'يا خنزير',
  'يا حيوان',
  'يا واطي',
  'يا زباله',
  'يا سافل',
  'يا حقير',
];

// Ambiguous short/contextual Arabic terms checked as whole-word (with optional common prefixes like و/ب/ل/ف/ال/يا)
const WORD_AR_ROOTS = [
  'عرص',
  'عرصه',
  'خول',
  'خولات',
  'زب',
  'زبي',
  'زبك',
  'كس',
  'سكس',
  'سافل',
  'حقير',
  'منحط',
  'وسخ',
  'نجس',
  'قذر',
  'لعنه',
  'كلب',
  'حمار',
  'خنزير',
  'شهوه',
  'نيك',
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

const AR_WORD_PREFIX_RE = '(?:و|ف|ب|ك|ل|ال|وال|بال|لل|يا)?';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips invisible BiDi / zero-width characters often used to evade filters.
 */
function stripInvisibleChars(text: string): string {
  return text.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '');
}

/**
 * Joins sequences of 2+ single-letter tokens (e.g. "ك س م" -> "كسم", "f u c k" -> "fuck").
 */
export function collapseSpacedSingleLetters(text: string): string {
  const tokens = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let singleRun: string[] = [];

  const flushRun = () => {
    if (singleRun.length >= 2) {
      out.push(singleRun.join(''));
    } else if (singleRun.length === 1) {
      out.push(singleRun[0]);
    }
    singleRun = [];
  };

  for (const tok of tokens) {
    if ([...tok].length === 1 && /[\p{L}\p{N}]/u.test(tok)) {
      singleRun.push(tok);
    } else {
      flushRun();
      out.push(tok);
    }
  }
  flushRun();
  return out.join(' ');
}

function normalizeLatinLeet(text: string): string {
  return text
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[._\-*~#/\\+]/g, '');
}

/**
 * Normalizes text for robust matching by removing invisible BiDi chars, diacritics,
 * tatweel, obfuscation punctuation, and harmonizing Arabic character variants.
 */
export function normalizeArabicText(text: string): string {
  if (!text || typeof text !== 'string') return '';

  return stripInvisibleChars(text)
    // Remove diacritics / Tashkeel & Quranic marks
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
    // Collapse 3+ repeated duplicate characters (e.g. كككككسسس -> ككسس) or 2+ inside Arabic/Latin
    .replace(/(.)\1{2,}/g, '$1$1')
    // Lowercase English
    .toLowerCase()
    // Remove punctuation/symbols inserted mid-word to disguise terms (e.g. ك.س.م -> كسم)
    .replace(/[._\-*~#@$!/\\|+،؛؟,:"'`()[\]{}]/g, '')
    // Normalize whitespace
    .replace(/\s+/g, ' ')
    .trim();
}

export type ProfanityScope = 'posts' | 'chat';

export interface ScopedProfanityRuleSet {
  enabled: boolean;
  blockedWords: string[];
  allowedWords: string[];
}

export interface ScopedProfanityRulesConfig {
  posts: ScopedProfanityRuleSet;
  chat: ScopedProfanityRuleSet;
}

const DEFAULT_SCOPE_RULE_SET = (): ScopedProfanityRuleSet => ({
  enabled: true,
  blockedWords: [],
  allowedWords: [],
});

let scopedProfanityRules: ScopedProfanityRulesConfig = {
  posts: DEFAULT_SCOPE_RULE_SET(),
  chat: DEFAULT_SCOPE_RULE_SET(),
};

function normalizeRuleWordList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const unique = new Set<string>();
  const seenLower = new Set<string>();
  for (const item of list) {
    const clean = String(item || '').trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenLower.has(key)) continue;
    seenLower.add(key);
    unique.add(clean);
  }
  return Array.from(unique).slice(0, 500);
}

function normalizeScopeRuleSet(
  raw: Partial<ScopedProfanityRuleSet> | undefined,
  fallback: ScopedProfanityRuleSet
): ScopedProfanityRuleSet {
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    blockedWords:
      raw?.blockedWords !== undefined
        ? normalizeRuleWordList(raw.blockedWords)
        : [...fallback.blockedWords],
    allowedWords:
      raw?.allowedWords !== undefined
        ? normalizeRuleWordList(raw.allowedWords)
        : [...fallback.allowedWords],
  };
}

function normalizeWhitelistToken(raw: string): string {
  return normalizeArabicText(raw || '');
}

export function getScopedProfanityRules(): ScopedProfanityRulesConfig {
  return {
    posts: {
      enabled: scopedProfanityRules.posts.enabled,
      blockedWords: [...scopedProfanityRules.posts.blockedWords],
      allowedWords: [...scopedProfanityRules.posts.allowedWords],
    },
    chat: {
      enabled: scopedProfanityRules.chat.enabled,
      blockedWords: [...scopedProfanityRules.chat.blockedWords],
      allowedWords: [...scopedProfanityRules.chat.allowedWords],
    },
  };
}

export function setScopedProfanityRules(
  next: Partial<{
    posts: Partial<ScopedProfanityRuleSet>;
    chat: Partial<ScopedProfanityRuleSet>;
    blockedWords: string[];
    allowedWords: string[];
  }>
): ScopedProfanityRulesConfig {
  if (next.posts || next.chat) {
    scopedProfanityRules = {
      posts: normalizeScopeRuleSet(next.posts, scopedProfanityRules.posts),
      chat: normalizeScopeRuleSet(next.chat, scopedProfanityRules.chat),
    };
  } else {
    const blocked =
      next.blockedWords !== undefined ? normalizeRuleWordList(next.blockedWords) : undefined;
    const allowed =
      next.allowedWords !== undefined ? normalizeRuleWordList(next.allowedWords) : undefined;
    scopedProfanityRules = {
      posts: {
        enabled: scopedProfanityRules.posts.enabled,
        blockedWords: blocked ?? [...scopedProfanityRules.posts.blockedWords],
        allowedWords: allowed ?? [...scopedProfanityRules.posts.allowedWords],
      },
      chat: {
        enabled: scopedProfanityRules.chat.enabled,
        blockedWords: blocked ?? [...scopedProfanityRules.chat.blockedWords],
        allowedWords: allowed ?? [...scopedProfanityRules.chat.allowedWords],
      },
    };
  }
  return getScopedProfanityRules();
}

export function getCustomProfanityRules(): {
  blockedWords: string[];
  allowedWords: string[];
} {
  return {
    blockedWords: normalizeRuleWordList([
      ...scopedProfanityRules.posts.blockedWords,
      ...scopedProfanityRules.chat.blockedWords,
    ]),
    allowedWords: normalizeRuleWordList([
      ...scopedProfanityRules.posts.allowedWords,
      ...scopedProfanityRules.chat.allowedWords,
    ]),
  };
}

export function setCustomProfanityRules(rules: {
  blockedWords?: string[];
  allowedWords?: string[];
  posts?: Partial<ScopedProfanityRuleSet>;
  chat?: Partial<ScopedProfanityRuleSet>;
}): { blockedWords: string[]; allowedWords: string[] } {
  setScopedProfanityRules(rules);
  return getCustomProfanityRules();
}

function stripAllowedWordsFromNormalized(
  normalizedText: string,
  allowedWords: string[]
): string {
  if (!normalizedText || allowedWords.length === 0) return normalizedText;
  let masked = normalizedText;
  for (const allowed of allowedWords) {
    const normAllowed = normalizeWhitelistToken(allowed);
    if (!normAllowed) continue;
    const re = new RegExp(escapeRegExp(normAllowed), 'giu');
    masked = masked.replace(re, ' ');
  }
  return masked.replace(/\s+/g, ' ').trim();
}

function matchesNormalizedCandidate(
  candidate: string,
  customBlockedWords: string[]
): boolean {
  if (!candidate) return false;
  const words = candidate.split(/\s+/).filter(Boolean);
  const singleDedupe = candidate.replace(/(.)\1+/g, '$1');

  for (const root of SUBSTRING_AR_ROOTS) {
    const normalizedRoot = normalizeArabicText(root);
    if (!normalizedRoot) continue;
    if (
      candidate.includes(normalizedRoot) ||
      singleDedupe.includes(normalizedRoot.replace(/(.)\1+/g, '$1'))
    ) {
      return true;
    }
  }

  for (const root of WORD_AR_ROOTS) {
    const normalizedRoot = normalizeArabicText(root);
    if (!normalizedRoot) continue;
    const wordRe = new RegExp(`^${AR_WORD_PREFIX_RE}${escapeRegExp(normalizedRoot)}$`, 'u');
    if (words.some((w) => wordRe.test(w))) {
      return true;
    }
  }

  for (const customWord of customBlockedWords) {
    const normalizedCustom = normalizeArabicText(customWord);
    if (!normalizedCustom) continue;
    if (normalizedCustom.length <= 2) {
      if (words.some((w) => w === normalizedCustom)) return true;
    } else if (
      candidate.includes(normalizedCustom) ||
      singleDedupe.includes(normalizedCustom.replace(/(.)\1+/g, '$1'))
    ) {
      return true;
    }
  }

  return false;
}

function containsProfanityForRuleSet(
  text: string,
  ruleSet: ScopedProfanityRuleSet
): boolean {
  if (!ruleSet.enabled) return false;

  const normalized = stripAllowedWordsFromNormalized(
    normalizeArabicText(text),
    ruleSet.allowedWords
  );
  const collapsedSpaces = stripAllowedWordsFromNormalized(
    collapseSpacedSingleLetters(normalizeArabicText(text)),
    ruleSet.allowedWords
  );

  if (
    matchesNormalizedCandidate(normalized, ruleSet.blockedWords) ||
    matchesNormalizedCandidate(collapsedSpaces, ruleSet.blockedWords)
  ) {
    return true;
  }

  // English + Leetspeak + Spaced Latin + custom Latin check
  let strippedRaw = stripInvisibleChars(text).toLowerCase();
  for (const allowed of ruleSet.allowedWords) {
    const cleanAllowed = stripInvisibleChars(allowed).trim().toLowerCase();
    if (!cleanAllowed) continue;
    strippedRaw = strippedRaw.replace(new RegExp(escapeRegExp(cleanAllowed), 'gi'), ' ');
  }
  const collapsedLatin = collapseSpacedSingleLetters(
    strippedRaw.replace(/[._\-*~#/\\+]/g, ' ')
  );
  const leetNormalized = normalizeLatinLeet(strippedRaw);
  const leetCollapsed = normalizeLatinLeet(collapsedLatin);

  const latinCandidates = [strippedRaw, collapsedLatin, leetNormalized, leetCollapsed];

  for (const word of PROFANITY_ROOTS_EN) {
    const wordBoundaryRe = new RegExp(`\\b${escapeRegExp(word)}\\b`, 'i');
    for (const cand of latinCandidates) {
      if (wordBoundaryRe.test(cand) || (word.length >= 4 && cand.includes(word))) {
        return true;
      }
    }
  }

  for (const customWord of ruleSet.blockedWords) {
    const cleanLatin = stripInvisibleChars(customWord).trim().toLowerCase();
    if (!cleanLatin || !/[a-z]/.test(cleanLatin)) continue;
    const re = new RegExp(`\\b${escapeRegExp(cleanLatin)}\\b`, 'i');
    for (const cand of latinCandidates) {
      if (re.test(cand) || (cleanLatin.length >= 4 && cand.includes(cleanLatin))) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks whether the given text contains any forbidden abusive or profanity term
 * for a given scope ('posts' | 'chat' | 'all').
 */
export function containsProfanity(
  text: string,
  scope: ProfanityScope | 'all' = 'all'
): boolean {
  if (!text || typeof text !== 'string') return false;
  if (scope === 'posts') {
    return containsProfanityForRuleSet(text, scopedProfanityRules.posts);
  }
  if (scope === 'chat') {
    return containsProfanityForRuleSet(text, scopedProfanityRules.chat);
  }
  return (
    containsProfanityForRuleSet(text, scopedProfanityRules.posts) ||
    containsProfanityForRuleSet(text, scopedProfanityRules.chat)
  );
}

/**
 * Replaces any detected profanity in text with asterisks (***) for a given scope.
 */
export function censorProfanity(
  text: string,
  scope: ProfanityScope | 'all' = 'all'
): string {
  if (!text || typeof text !== 'string') return '';

  const activeRuleSets: ScopedProfanityRuleSet[] =
    scope === 'posts'
      ? [scopedProfanityRules.posts]
      : scope === 'chat'
      ? [scopedProfanityRules.chat]
      : [scopedProfanityRules.posts, scopedProfanityRules.chat];

  const enabledSets = activeRuleSets.filter((r) => r.enabled);
  if (enabledSets.length === 0) return text;

  let result = stripInvisibleChars(text);
  const blockedCustom = normalizeRuleWordList(enabledSets.flatMap((r) => r.blockedWords));
  const allowedList = normalizeRuleWordList(enabledSets.flatMap((r) => r.allowedWords));
  const allowedNorms = new Set(allowedList.map((w) => normalizeArabicText(w)).filter(Boolean));

  for (const root of SUBSTRING_AR_ROOTS) {
    if (allowedNorms.has(normalizeArabicText(root))) continue;
    const re = new RegExp(escapeRegExp(root), 'gi');
    result = result.replace(re, '***');
  }

  for (const root of WORD_AR_ROOTS) {
    if (allowedNorms.has(normalizeArabicText(root))) continue;
    const re = new RegExp(`(^|\\s)(${AR_WORD_PREFIX_RE}${escapeRegExp(root)})(?=$|\\s|[.!؟،])`, 'giu');
    result = result.replace(re, '$1***');
  }

  for (const word of PROFANITY_ROOTS_EN) {
    if (allowedNorms.has(word.toLowerCase())) continue;
    const re = new RegExp(`\\b${escapeRegExp(word)}\\b`, 'gi');
    result = result.replace(re, '***');
  }

  for (const customWord of blockedCustom) {
    const clean = customWord.trim();
    if (!clean || allowedNorms.has(normalizeArabicText(clean))) continue;
    const re = new RegExp(escapeRegExp(clean), 'giu');
    result = result.replace(re, '***');
  }

  return result;
}

export const PROFANITY_CATEGORIES_INFO = [
  { id: 'curses', ar: 'الشتائم والسباب الصريح', en: 'Direct curses & slurs' },
  { id: 'insults', ar: 'الإساءات والتحقير اللفظي', en: 'Verbal harassment & insults' },
  { id: 'inappropriate', ar: 'المحتوى الإباحي وغير اللائق', en: 'Vulgar & explicit terms' },
  { id: 'evasion', ar: 'أنماط التحايل والتنقيط والحروف المخفية', en: 'Obfuscation, zero-width & spaced evasion' },
];
