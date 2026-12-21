import type { AiVisionKeyEntry } from './aiVisionProviders.js';
import {
  CommunityPostTranslationPendingError,
  communityPostTranslationCacheIdentity,
  type CommunityPostTranslationCacheRecord,
} from './communityPostTranslationCache.js';
import {
  translateCommunityPost,
  type CommunityTranslationLanguage,
} from './communityTranslation.js';
import type { PublicPost } from './socialStore.js';

type TranslationCache = {
  getOrCreate(
    identity: Pick<CommunityPostTranslationCacheRecord, 'cacheKey' | 'postId' | 'sourceHash' | 'sourceEditedAt' | 'targetLanguage'>,
    compute: () => Promise<{ title: string; text: string }>
  ): Promise<{ record: CommunityPostTranslationCacheRecord; cacheHit: boolean }>;
};

type TranslationService = typeof translateCommunityPost;

export type CommunityPostTranslationControllerResult =
  | {
      ok: true;
      postId: string;
      targetLanguage: CommunityTranslationLanguage;
      sourceHash: string;
      translation: { title: string; text: string };
      cacheHit: boolean;
    }
  | { ok: false; statusCode: number; code: string };

class TranslationOperationError extends Error {
  constructor(readonly statusCode: number, readonly code: string) {
    super(code);
  }
}

/**
 * Orchestrates the optional translation without accepting caller-supplied
 * source text: it always reads from the authenticated feed's visible posts.
 */
export async function translateVisibleCommunityPost(params: {
  postId: unknown;
  targetLanguage: unknown;
  listVisiblePosts: () => PublicPost[];
  cache: TranslationCache;
  getAiVisionKeys: () => AiVisionKeyEntry[] | Promise<AiVisionKeyEntry[]>;
  translate?: TranslationService;
}): Promise<CommunityPostTranslationControllerResult> {
  if (params.targetLanguage !== 'ar' && params.targetLanguage !== 'en') {
    return { ok: false, statusCode: 400, code: 'INVALID_LANGUAGE' };
  }
  const postId = typeof params.postId === 'string' ? params.postId.trim() : '';
  if (!postId || postId.length > 64) {
    return { ok: false, statusCode: 400, code: 'INVALID_POST_ID' };
  }
  const targetLanguage = params.targetLanguage as CommunityTranslationLanguage;
  const post = params.listVisiblePosts().find((candidate) => candidate.id === postId);
  if (!post) return { ok: false, statusCode: 404, code: 'POST_NOT_FOUND' };

  const identity = communityPostTranslationCacheIdentity(
    post.id,
    post.title || '',
    post.text,
    targetLanguage,
    post.editedAt
  );
  try {
    const result = await params.cache.getOrCreate(identity, async () => {
      const aiKeys = await params.getAiVisionKeys();
      const translated = await (params.translate ?? translateCommunityPost)({
        title: post.title || '',
        text: post.text,
        targetLanguage,
        getAiVisionKeys: () => aiKeys,
      });
      if (!translated.ok || !translated.translation) {
        throw new TranslationOperationError(translated.statusCode, translated.errorCode || 'AI_UNAVAILABLE');
      }
      return translated.translation;
    });

    // If an edit/delete happened while the provider was working, do not return
    // a translation against a stale revision. The old hash remains isolated.
    const currentPost = params.listVisiblePosts().find((candidate) => candidate.id === postId);
    if (!currentPost) return { ok: false, statusCode: 404, code: 'POST_NOT_FOUND' };
    const currentIdentity = communityPostTranslationCacheIdentity(
      currentPost.id,
      currentPost.title || '',
      currentPost.text,
      targetLanguage,
      currentPost.editedAt
    );
    if (
      currentIdentity.sourceHash !== identity.sourceHash ||
      currentIdentity.sourceEditedAt !== identity.sourceEditedAt
    ) {
      return { ok: false, statusCode: 409, code: 'POST_CHANGED' };
    }
    return {
      ok: true,
      postId,
      targetLanguage,
      sourceHash: identity.sourceHash,
      translation: { title: result.record.title, text: result.record.text },
      cacheHit: result.cacheHit,
    };
  } catch (error) {
    if (error instanceof TranslationOperationError) {
      return { ok: false, statusCode: error.statusCode, code: error.code };
    }
    if (error instanceof CommunityPostTranslationPendingError) {
      return { ok: false, statusCode: error.statusCode, code: error.errorCode };
    }
    // Keep database/provider internals and credentials out of the API response.
    return { ok: false, statusCode: 503, code: 'TRANSLATION_CACHE_UNAVAILABLE' };
  }
}
