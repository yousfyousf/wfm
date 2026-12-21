import {
  AiVisionError,
  callAiTextJson,
  type AiVisionKeyEntry,
} from './aiVisionProviders.js';

export type CommunityTranslationLanguage = 'ar' | 'en';

type TextCaller = typeof callAiTextJson;

export interface CommunityPostTranslation {
  title: string;
  text: string;
}

export interface CommunityPostTranslationResult {
  ok: boolean;
  statusCode: number;
  errorCode?: 'INVALID_LANGUAGE' | 'EMPTY_POST' | 'POST_TOO_LONG' | 'NO_AI_KEYS' | 'AI_QUOTA' | 'AI_AUTH' | 'AI_UNAVAILABLE' | 'AI_RESPONSE_INVALID';
  translation?: CommunityPostTranslation;
}

const TITLE_INPUT_LIMIT = 120;
const TEXT_INPUT_LIMIT = 1500;
const TITLE_OUTPUT_LIMIT = 600;
const TEXT_OUTPUT_LIMIT = 6000;

function readTranslation(raw: unknown): CommunityPostTranslation | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(raw ?? ''));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;
  if (typeof value.title !== 'string' || typeof value.text !== 'string') return null;
  const title = value.title.trim();
  const text = value.text.trim();
  if (title.length > TITLE_OUTPUT_LIMIT || text.length > TEXT_OUTPUT_LIMIT) return null;
  return { title, text };
}

/**
 * Translate only a selected, already-stored community post. This function is
 * intentionally stateless: it returns a view-only result and never persists
 * the source text or translation itself. The authenticated endpoint wraps it
 * with the shared translation cache. Only caller-supplied AI keys are used by
 * regular accounts; the owner may also use owner-configured keys.
 */
export async function translateCommunityPost(params: {
  title?: unknown;
  text?: unknown;
  targetLanguage: unknown;
  getAiVisionKeys: () => AiVisionKeyEntry[];
  callText?: TextCaller;
}): Promise<CommunityPostTranslationResult> {
  const targetLanguage = params.targetLanguage;
  if (targetLanguage !== 'ar' && targetLanguage !== 'en') {
    return { ok: false, statusCode: 400, errorCode: 'INVALID_LANGUAGE' };
  }
  const title = typeof params.title === 'string' ? params.title.trim() : '';
  const text = typeof params.text === 'string' ? params.text.trim() : '';
  if (!title && !text) return { ok: false, statusCode: 400, errorCode: 'EMPTY_POST' };
  if (title.length > TITLE_INPUT_LIMIT || text.length > TEXT_INPUT_LIMIT) {
    return { ok: false, statusCode: 413, errorCode: 'POST_TOO_LONG' };
  }
  const providers = params.getAiVisionKeys();
  if (providers.length === 0) {
    return { ok: false, statusCode: 503, errorCode: 'NO_AI_KEYS' };
  }

  try {
    const result = await (params.callText ?? callAiTextJson)({
      providers,
      systemInstruction: [
        'Translate the supplied community post faithfully into the requested target language.',
        'Return only a JSON object with string fields "title" and "text".',
        'Keep the title empty if the source title is empty. Never add claims or omit meaning.',
        'Preserve names, usernames, numbers, dates, meter/account identifiers, URLs, email addresses, hashtags, emojis, and line breaks as much as possible.',
        'Do not translate or modify user-provided identifiers, URLs, or hashtags.',
      ].join(' '),
      userText: JSON.stringify({ targetLanguage, title, text }),
      jsonShape: '{"title":"translated title, or empty string","text":"translated post body"}',
      timeoutMs: 30_000,
    });
    const translation = readTranslation(result.text);
    if (!translation || (text && !translation.text) || (title && !translation.title)) {
      return { ok: false, statusCode: 502, errorCode: 'AI_RESPONSE_INVALID' };
    }
    return { ok: true, statusCode: 200, translation };
  } catch (error) {
    if (error instanceof AiVisionError) {
      if (error.attempts === 0) return { ok: false, statusCode: 503, errorCode: 'NO_AI_KEYS' };
      if (error.kind === 'quota') return { ok: false, statusCode: 429, errorCode: 'AI_QUOTA' };
      if (error.kind === 'auth') return { ok: false, statusCode: 401, errorCode: 'AI_AUTH' };
    }
    // Do not send provider response text, URLs, or credentials to the client.
    return { ok: false, statusCode: 502, errorCode: 'AI_UNAVAILABLE' };
  }
}
