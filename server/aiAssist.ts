import {
  aiVisionErrorAr,
  callAiTextJson,
  type AiVisionKeyEntry,
} from './aiVisionProviders.js';
import { extractMeterFromImageServer } from './meterVision.js';

/**
 * AI مساعد (طلب يوسف 2026-12-18 16:58): ضبط البيانات والملخصات
 * بالمفاتيح المجانية الدوّارة، واختبار تحليل الصور لكل مفتاح.
 * المفاتيح في الخادم فقط ولا تظهر أبدًا؛ النتائج تُتحقق محليًا.
 */

export const AI_MAPPABLE_FIELDS = [
  'accountId', 'meterId', 'customerName', 'district', 'street', 'branch',
  'meterStatus', 'waterSaStatus', 'sewerSaStatus', 'customerClass', 'premiseType',
  'smartMeter', 'currentBalance', 'dueAmount', 'dailyAverage',
  'lastMeterRead', 'lastMeterReadDate', 'nationalId', 'mobile', 'birthDate',
  'latitude', 'longitude',
] as const;

type TextCaller = typeof callAiTextJson;

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** Ask AI to map unknown Excel columns to customer fields (validated). */
export async function aiMapColumns(params: {
  headers: unknown;
  samples?: unknown;
  getAiVisionKeys: () => AiVisionKeyEntry[];
  callText?: TextCaller;
}): Promise<{ ok: boolean; statusCode: number; error?: string; mapping?: Record<string, number>; provider?: string }> {
  const headers = (Array.isArray(params.headers) ? params.headers : [])
    .slice(0, 60).map((h) => clean(h, 80));
  if (headers.filter(Boolean).length < 2) {
    return { ok: false, statusCode: 400, error: 'أرسل عناوين الأعمدة أولًا.' };
  }
  const samples = (Array.isArray(params.samples) ? params.samples : [])
    .slice(0, 5).map((r) => (Array.isArray(r) ? r.slice(0, 60).map((c) => clean(c, 40)) : []));
  try {
    const result = await (params.callText ?? callAiTextJson)({
      providers: params.getAiVisionKeys(),
      systemInstruction:
        'أنت خبير بيانات عملاء وعدادات مياه. طابِق أعمدة ملف Excel (أي تصميم) مع حقول العملاء المعروفة. أعد فقط الأعمدة الواثق منها، برقم العمود (يبدأ من 0). لا تخمّن.',
      userText: [
        `الحقول المسموحة: ${AI_MAPPABLE_FIELDS.join(', ')}`,
        `الأعمدة: ${headers.map((h, i) => `${i}: ${h || '(فارغ)'}`).join(' | ')}`,
        samples.length ? `عينة صفوف:\n${samples.map((r) => r.join(' | ')).join('\n')}` : '',
      ].filter(Boolean).join('\n'),
      jsonShape: '{"mapping":{"accountId":0,"meterId":1,"customerName":2}}',
      timeoutMs: 30_000,
    });
    let parsed: Record<string, unknown>;
    try { parsed = JSON.parse(result.text) as Record<string, unknown>; }
    catch { return { ok: false, statusCode: 502, error: 'رد الذكاء غير مفهوم؛ جرّب الاستيراد المحلي.' }; }
    const rawMap = (parsed.mapping && typeof parsed.mapping === 'object' ? parsed.mapping : {}) as Record<string, unknown>;
    const mapping: Record<string, number> = {};
    const used = new Set<number>();
    for (const field of AI_MAPPABLE_FIELDS) {
      const idx = Number(rawMap[field]);
      if (Number.isInteger(idx) && idx >= 0 && idx < headers.length && !used.has(idx)) {
        mapping[field] = idx;
        used.add(idx);
      }
    }
    if (!mapping.accountId && mapping.accountId !== 0 && mapping.meterId === undefined && mapping.customerName === undefined) {
      return { ok: false, statusCode: 422, error: 'لم يتعرف الذكاء على أعمدة حساب/عداد/اسم في هذا الملف.' };
    }
    return { ok: true, statusCode: 200, mapping, provider: result.provider };
  } catch (e) {
    const f = aiVisionErrorAr(e); return { ok: false, statusCode: f.statusCode, error: f.error };
  }
}

/** Arabic executive summary from stats via rotating keys. */
export async function aiSummarize(params: {
  title?: unknown;
  stats: unknown;
  getAiVisionKeys: () => AiVisionKeyEntry[];
  callText?: TextCaller;
}): Promise<{ ok: boolean; statusCode: number; error?: string; summary?: string; provider?: string }> {
  const stats = clean(typeof params.stats === 'string' ? params.stats : JSON.stringify(params.stats ?? {}), 6000);
  if (stats.length < 10) return { ok: false, statusCode: 400, error: 'لا توجد إحصائيات للتلخيص.' };
  try {
    const result = await (params.callText ?? callAiTextJson)({
      providers: params.getAiVisionKeys(),
      systemInstruction:
        'أنت محلل بيانات ميدانية لشركة مياه. اكتب ملخصًا عربيًا مظبوطًا وقصيرًا من الأرقام المعطاة فقط: أهم المؤشرات، ما يستحق المتابعة، وأي تغيّر لافت. لا تخترع أرقامًا ولا تضف بيانات غير موجودة.',
      userText: `${clean(params.title, 120) || 'ملخص البيانات'}\n${stats}`,
      jsonShape: '{"summary":"الملخص بالعربية في فقرات قصيرة"}',
      timeoutMs: 30_000,
    });
    let summary = '';
    try { summary = clean((JSON.parse(result.text) as Record<string, unknown>).summary, 4000); }
    catch { summary = clean(result.text, 4000); }
    if (!summary) return { ok: false, statusCode: 502, error: 'رد الذكاء فارغ؛ الملخص المحلي متاح.' };
    return { ok: true, statusCode: 200, summary, provider: result.provider };
  } catch (e) {
    const f = aiVisionErrorAr(e); return { ok: false, statusCode: f.statusCode, error: f.error };
  }
}

export interface AiVisionKeyTestResult {
  label: string;
  provider: string;
  last4: string;
  ok: boolean;
  readNumber: string | null;
  expected: string;
  latencyMs: number;
  error?: string;
}

/**
 * Test every configured key on the same synthetic meter image
 * (digits generated by the client, expected number known) — proves
 * image analysis per key without exposing any key value.
 */
export async function testAiVisionKeys(params: {
  imageDataUrl: unknown;
  expected: unknown;
  getAiVisionKeys: () => AiVisionKeyEntry[];
  extract?: typeof extractMeterFromImageServer;
}): Promise<{ ok: boolean; statusCode: number; error?: string; results?: AiVisionKeyTestResult[] }> {
  const expected = clean(params.expected, 8).replace(/\D/g, '');
  if (!/^\d{8}$/.test(expected)) return { ok: false, statusCode: 400, error: 'رقم الاختبار لازم 8 أرقام.' };
  const keys = params.getAiVisionKeys();
  if (!keys.length) return { ok: false, statusCode: 422, error: 'لا توجد مفاتيح ذكاء مضافة بعد — أضف مفتاحًا مجانيًا من هنا أولًا، والمدمج المحلي يعمل بدون مفاتيح.' };
  const extract = params.extract ?? extractMeterFromImageServer;
  const results: AiVisionKeyTestResult[] = [];
  for (const key of keys.slice(0, 12)) {
    const started = Date.now();
    const res = await extract({ imageDataUrl: params.imageDataUrl, getAiVisionKeys: () => [key] });
    const read = res.extraction?.meterNumber ?? null;
    results.push({
      label: clean(key.label, 40) || key.provider,
      provider: key.provider,
      last4: key.apiKey.slice(-4),
      ok: res.ok && read === expected,
      readNumber: read,
      expected,
      latencyMs: Date.now() - started,
      ...(res.ok ? (read === expected ? {} : { error: read ? `قرأ ${read} بدل ${expected}` : 'لم يقرأ الرقم من صورة الاختبار' }) : { error: res.error || 'فشل الاتصال بالمزود' }),
    });
  }
  return { ok: true, statusCode: 200, results };
}
