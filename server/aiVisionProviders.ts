import { GoogleGenAI } from '@google/genai';

/**
 * Multi-provider free vision tier (Youssef 2026-12-18 13:43).
 * Owner enters several free API keys in the dashboard (Gemini,
 * OpenRouter, Groq, Mistral — all have free tiers with vision models).
 * Keys live encrypted in server secrets only and are never returned.
 * Reading tries providers in the owner's order and switches
 * automatically on free-limit (429/quota), auth or any failure, with a
 * cooldown so an exhausted key is skipped for a while instead of
 * slowing every photo. The prompt given to every provider explains
 * exactly what to take from the photo and where it goes (meter number
 * 8 digits / flowmeter cumulative total / stamped GPS).
 */
export type AiVisionProvider = 'gemini' | 'openrouter' | 'groq' | 'mistral';

export const AI_VISION_PROVIDERS: Record<
  AiVisionProvider,
  { labelAr: string; defaultModel: string; envKey: string; baseUrl?: string }
> = {
  gemini: {
    labelAr: 'Gemini (Google AI Studio)',
    defaultModel: 'gemini-2.5-flash',
    envKey: 'GEMINI_API_KEY',
  },
  openrouter: {
    labelAr: 'OpenRouter (نماذج مجانية)',
    defaultModel: 'qwen/qwen2.5-vl-72b-instruct:free',
    envKey: 'OPENROUTER_API_KEY',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
  },
  groq: {
    labelAr: 'Groq (مجاني)',
    defaultModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    envKey: 'GROQ_API_KEY',
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
  },
  mistral: {
    labelAr: 'Mistral (مجاني)',
    defaultModel: 'pixtral-12b-2409',
    envKey: 'MISTRAL_API_KEY',
    baseUrl: 'https://api.mistral.ai/v1/chat/completions',
  },
};

export function isAiVisionProvider(v: unknown): v is AiVisionProvider {
  return typeof v === 'string' && v in AI_VISION_PROVIDERS;
}

export interface AiVisionKeyEntry {
  id: string;
  provider: AiVisionProvider;
  apiKey: string;
  model?: string;
  label?: string;
  /** Lower numbers are tried first; equal-priority keys rotate among themselves. */
  priority?: number;
}

export type AiVisionFailureKind = 'quota' | 'auth' | 'other';

export class AiVisionError extends Error {
  kind: AiVisionFailureKind;
  attempts: number;
  constructor(message: string, kind: AiVisionFailureKind, attempts: number) {
    super(message);
    this.kind = kind;
    this.attempts = attempts;
  }
}

export function classifyAiVisionFailure(raw: string): AiVisionFailureKind {
  if (/quota|rate|429|resource_exhausted|too many|limit/i.test(raw)) return 'quota';
  if (/api[_\\s-]?key|unauthorized|permission|403|401|invalid.*key/i.test(raw)) return 'auth';
  return 'other';
}

// Cooldown per key id: quota → 10 min, auth → 60 min, other → 1 min.
const cooldownUntil = new Map<string, number>();
const COOLDOWN_MS: Record<AiVisionFailureKind, number> = {
  quota: 10 * 60 * 1000,
  auth: 60 * 60 * 1000,
  other: 60 * 1000,
};
let rotationCursor = 0;
export function resetAiVisionCooldowns(): void {
  cooldownUntil.clear();
  rotationCursor = 0;
}
export function aiVisionKeyCoolingDown(id: string, now = Date.now()): boolean {
  return (cooldownUntil.get(id) ?? 0) > now;
}

export interface AiVisionCallParams {
  providers: AiVisionKeyEntry[];
  systemInstruction: string;
  userText: string;
  /** JSON shape description appended for OpenAI-compatible providers. */
  jsonShape: string;
  mimeType?: string;
  base64Data?: string;
  /** Gemini structured-output schema (optional). */
  geminiSchema?: Record<string, unknown>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  createGeminiClient?: (apiKey: string) => {
    models: {
      generateContent: (args: Record<string, unknown>) => Promise<{ text?: string }>;
    };
  };
}

export interface AiVisionCallResult {
  text: string;
  provider: AiVisionProvider;
  model: string;
  attempts: number;
}

async function callGemini(
  entry: AiVisionKeyEntry,
  p: AiVisionCallParams,
  model: string
): Promise<string> {
  const ai = p.createGeminiClient
    ? p.createGeminiClient(entry.apiKey)
    : new GoogleGenAI({
        apiKey: entry.apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
  const timeoutMs = p.timeoutMs ?? 25_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`gemini timeout after ${timeoutMs}ms`)), timeoutMs);
  });
  let response: { text?: string };
  try {
    response = await Promise.race([
      ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              ...(p.base64Data && p.mimeType
                ? [{ inlineData: { mimeType: p.mimeType, data: p.base64Data } }]
                : []),
              { text: p.userText },
            ],
          },
        ],
        config: {
          systemInstruction: p.systemInstruction,
          responseMimeType: 'application/json',
          ...(p.geminiSchema ? { responseSchema: p.geminiSchema } : {}),
        },
      }),
      timeoutPromise,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  return response.text || '';
}

async function callOpenAiCompatible(
  entry: AiVisionKeyEntry,
  p: AiVisionCallParams,
  model: string
): Promise<string> {
  const baseUrl = AI_VISION_PROVIDERS[entry.provider].baseUrl;
  if (!baseUrl) throw new Error(`no baseUrl for ${entry.provider}`);
  const doFetch = p.fetchImpl ?? fetch;
  const res = await doFetch(baseUrl, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(p.timeoutMs ?? 25_000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${entry.apiKey}`,
      ...(entry.provider === 'openrouter'
        ? { 'HTTP-Referer': 'https://service-99999999999999999.ai.studio', 'X-Title': 'wfm' }
        : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: p.systemInstruction },
        {
          role: 'user',
          content: [
            { type: 'text', text: `${p.userText}\nأعد JSON فقط بهذا الشكل بالضبط: ${p.jsonShape}` },
            ...(p.base64Data && p.mimeType
              ? [{ type: 'image_url', image_url: { url: `data:${p.mimeType};base64,${p.base64Data}` } }]
              : []),
          ],
        },
      ],
    }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(
      `${res.status} ${payload.error?.message || res.statusText || 'provider error'}`
    );
  }
  return payload.choices?.[0]?.message?.content || '';
}

/**
 * Try each configured key in order; switch automatically on failure.
 * Throws AiVisionError only when every key failed (or none configured).
 */
export async function callAiVisionJson(p: AiVisionCallParams): Promise<AiVisionCallResult> {
  const usable = p.providers.filter(
    (e) => e.apiKey && e.apiKey !== 'MY_GEMINI_API_KEY' && isAiVisionProvider(e.provider)
  );
  if (!usable.length) {
    throw new AiVisionError('no-ai-vision-key', 'auth', 0);
  }
  const now = Date.now();
  // Keep priority groups in order (personal before shared fallback), while
  // rotating keys inside each group to spread provider quotas.
  const groups = new Map<number, AiVisionKeyEntry[]>();
  for (const entry of usable) {
    const priority = Number.isFinite(entry.priority) ? Number(entry.priority) : 0;
    const group = groups.get(priority) ?? [];
    group.push(entry);
    groups.set(priority, group);
  }
  const rotation = rotationCursor++;
  const ordered = [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([, group]) => {
      const start = rotation % group.length;
      const rotated = [...group.slice(start), ...group.slice(0, start)];
      return [
        ...rotated.filter((entry) => !aiVisionKeyCoolingDown(entry.id, now)),
        ...rotated.filter((entry) => aiVisionKeyCoolingDown(entry.id, now)),
      ];
    });
  let attempts = 0;
  let lastKind: AiVisionFailureKind = 'other';
  let lastMsg = '';
  for (const entry of ordered) {
    // If every key is cooling down, still try the first rather than fail fast.
    if (attempts > 0 && aiVisionKeyCoolingDown(entry.id)) continue;
    attempts += 1;
    const model =
      (entry.model || '').trim() ||
      (entry.provider === 'gemini'
        ? (process.env.GEMINI_VISION_MODEL || '').trim() ||
          AI_VISION_PROVIDERS.gemini.defaultModel
        : AI_VISION_PROVIDERS[entry.provider].defaultModel);
    try {
      const text =
        entry.provider === 'gemini'
          ? await callGemini(entry, p, model)
          : await callOpenAiCompatible(entry, p, model);
      if (!text.trim()) throw new Error('empty provider response');
      cooldownUntil.delete(entry.id);
      return { text, provider: entry.provider, model, attempts };
    } catch (err) {
      lastMsg = err instanceof Error ? err.message : String(err);
      lastKind = classifyAiVisionFailure(lastMsg);
      cooldownUntil.set(entry.id, Date.now() + COOLDOWN_MS[lastKind]);
      // switch to next key automatically
    }
  }
  throw new AiVisionError(lastMsg || 'all providers failed', lastKind, attempts);
}

export function aiVisionErrorAr(err: unknown): { statusCode: number; errorCode: string; error: string } {
  if (err instanceof AiVisionError && err.attempts === 0) {
    return {
      statusCode: 503,
      errorCode: 'MISSING_AI_API_KEY',
      error:
        'لا يوجد مفتاح ذكاء مضبوط على الخادم. أدخل مفتاحًا مجانيًا (Gemini أو OpenRouter أو Groq أو Mistral) من الداشبورد (قسم الأمان) لتفعيل القراءة الذكية، أو أكمل بالقراءة المحلية.',
    };
  }
  const kind = err instanceof AiVisionError ? err.kind : 'other';
  if (kind === 'auth') {
    return {
      statusCode: 401,
      errorCode: 'AI_AUTH_ERROR',
      error: 'مفاتيح الذكاء المضبوطة غير صالحة أو تفتقد الصلاحيات — راجعها من الداشبورد (قسم الأمان). القراءة المحلية تعمل.',
    };
  }
  if (kind === 'quota') {
    return {
      statusCode: 429,
      errorCode: 'AI_QUOTA',
      error: 'بلغت كل المفاتيح المجانية حد الاستخدام مؤقتًا — القراءة المحلية تعمل، وحاول لاحقًا أو أضف مفتاحًا آخر من الداشبورد.',
    };
  }
  return {
    statusCode: 502,
    errorCode: 'AI_VISION_ERROR',
    error: 'تعذرت القراءة الذكية حالياً — القراءة المحلية تعمل.',
  };
}

/** Text-only JSON call over the same rotating free keys (AI template creation). */
export async function callAiTextJson(p: Omit<AiVisionCallParams, 'mimeType' | 'base64Data'>): Promise<AiVisionCallResult> {
  return callAiVisionJson(p);
}
