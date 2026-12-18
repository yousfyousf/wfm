import {
  aiVisionErrorAr,
  callAiTextJson,
  type AiVisionKeyEntry,
} from './aiVisionProviders.js';

/**
 * «إنشاء قالب بالذكاء» (Youssef 2026-12-18 16:23): he describes the
 * template and/or uploads an Excel file; the client sends only the
 * description + detected headers (never the whole file) and the
 * server asks his rotating free dashboard keys to design the
 * template. The result is a PREVIEW only — nothing is saved until
 * he approves it in the UI.
 */
export interface AiTemplateColumn {
  name: string;
  type: 'text' | 'number' | 'date' | 'time' | 'image';
}
export interface AiTemplateDraft {
  name: string;
  description: string;
  columns: AiTemplateColumn[];
}

const clean = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';

export function sanitizeAiTemplateDraft(raw: unknown): AiTemplateDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const columns: AiTemplateColumn[] = [];
  for (const c of Array.isArray(obj.columns) ? obj.columns : []) {
    const col = (c ?? {}) as Record<string, unknown>;
    const name = clean(col.name, 60);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const type = ['number', 'date', 'time', 'image'].includes(String(col.type))
      ? (col.type as AiTemplateColumn['type'])
      : 'text';
    columns.push({ name, type });
    if (columns.length >= 40) break;
  }
  if (!columns.length) return null;
  return {
    name: clean(obj.name, 90) || 'قالب بالذكاء',
    description: clean(obj.description, 300),
    columns,
  };
}

export async function createTemplateWithAiServer(input: {
  getAiVisionKeys: () => AiVisionKeyEntry[];
  description: unknown;
  headers: unknown;
  fileName?: unknown;
}): Promise<{
  ok: boolean;
  statusCode: number;
  draft?: AiTemplateDraft;
  provider?: string;
  errorCode?: string;
  error?: string;
}> {
  const description = clean(input.description, 2000);
  const headers = (Array.isArray(input.headers) ? input.headers : [])
    .map((h) => clean(h, 80))
    .filter(Boolean)
    .slice(0, 60);
  if (!description && !headers.length) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'EMPTY_INPUT',
      error: 'اوصف القالب أو ارفع ملف Excel أولًا.',
    };
  }
  try {
    const result = await callAiTextJson({
      providers: input.getAiVisionKeys(),
      systemInstruction:
        'أنت مصمم قوالب لبرنامج متابعة ميداني عربي. صمّم قالبًا عمليًا: اسم عربي قصير، وصف من سطر، وأعمدة بترتيب منطقي بأنواعها (text/number/date/time/image). إن أُعطيت عناوين ملف Excel فابنِ عليها وحسّن تسمياتها دون حذف أعمدة مهمة، وإن وُصف القالب نصيًا فاستخرج الأعمدة من الوصف. لا تخترع بيانات.',
      userText: [
        description ? `وصف يوسف للقالب: ${description}` : '',
        headers.length
          ? `عناوين أعمدة ملف Excel${clean(input.fileName, 80) ? ` «${clean(input.fileName, 80)}»` : ''}: ${headers.join(' | ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      jsonShape:
        '{"name":"اسم القالب","description":"وصف قصير","columns":[{"name":"اسم العمود","type":"text|number|date|time|image"}]}',
      timeoutMs: 30_000,
    });
    const jsonText = result.text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const draft = sanitizeAiTemplateDraft(JSON.parse(jsonText));
    if (!draft) {
      return {
        ok: false,
        statusCode: 502,
        errorCode: 'AI_TEMPLATE_INVALID',
        error: 'رجع الذكاء بقالب غير صالح — حاول تاني أو عدّل الوصف.',
      };
    }
    return { ok: true, statusCode: 200, draft, provider: result.provider };
  } catch (err) {
    const mapped = aiVisionErrorAr(err);
    return {
      ok: false,
      statusCode: mapped.statusCode,
      errorCode: mapped.errorCode,
      error: mapped.error.replace('القراءة المحلية تعمل', 'تقدر تنشئ القالب من عناوين الملف محليًا'),
    };
  }
}
