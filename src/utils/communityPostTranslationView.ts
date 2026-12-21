export type CommunityTranslationLanguage = 'ar' | 'en';

export interface CachedCommunityPostTranslation {
  sourceTitle: string;
  sourceText: string;
  sourceEditedAt: string;
  title: string;
  text: string;
}

function normalizeEditedAt(value?: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Date(value).toISOString();
}

export type CommunityPostTranslationCache = Record<
  string,
  Partial<Record<CommunityTranslationLanguage, CachedCommunityPostTranslation>>
>;

export interface CommunityPostTranslationDisplay {
  originalTitle: string;
  originalText: string;
  cachedTranslation?: CachedCommunityPostTranslation;
  visibleTranslation?: CachedCommunityPostTranslation;
}

/** Return a translation only when it matches both the requested language and the current source. */
export function resolveCommunityPostTranslationDisplay(params: {
  postId: string;
  title?: string;
  text: string;
  editedAt?: string;
  language: CommunityTranslationLanguage;
  showTranslation: boolean;
  cache: CommunityPostTranslationCache;
}): CommunityPostTranslationDisplay {
  const originalTitle = params.title || '';
  const candidate = params.cache[params.postId]?.[params.language];
  const matchesSource =
    candidate?.sourceTitle === originalTitle &&
    candidate.sourceText === params.text &&
    candidate.sourceEditedAt === normalizeEditedAt(params.editedAt);
  const cachedTranslation = matchesSource ? candidate : undefined;
  return {
    originalTitle,
    originalText: params.text,
    ...(cachedTranslation ? { cachedTranslation } : {}),
    ...(cachedTranslation && params.showTranslation ? { visibleTranslation: cachedTranslation } : {}),
  };
}

/** Store only in the caller's in-memory state; no persistence or source mutation. */
export function withCommunityPostTranslation(
  cache: CommunityPostTranslationCache,
  postId: string,
  language: CommunityTranslationLanguage,
  sourceTitle: string,
  sourceText: string,
  translatedTitle: string,
  translatedText: string,
  editedAt?: string
): CommunityPostTranslationCache {
  return {
    ...cache,
    [postId]: {
      ...cache[postId],
      [language]: {
        sourceTitle,
        sourceText,
        sourceEditedAt: normalizeEditedAt(editedAt),
        title: translatedTitle,
        text: translatedText,
      },
    },
  };
}
