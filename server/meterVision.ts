import { GoogleGenAI, Type } from '@google/genai';
import { parseFlowmeterImageDataUrl } from './flowmeterVision.js';

/**
 * Server-side Gemini reading of a water-meter photo: the 8-digit meter
 * number printed beside/below the barcode plus the stamped GPS
 * coordinates. The API key lives only in server secrets (owner-entered
 * from the dashboard, AES-GCM ciphertext, or publish-env GEMINI_API_KEY)
 * and is never sent to the client. Used as a fast parallel tier beside
 * the on-device OCR; strict validation below rejects anything that is
 * not exactly 8 digits / inside Saudi Arabia.
 */
export const GEMINI_VISION_MODEL =
  (process.env.GEMINI_VISION_MODEL || '').trim() || 'gemini-2.5-flash';

export interface MeterVisionExtraction {
  meterNumber: string | null;
  latitude: number | null;
  longitude: number | null;
  isClear: boolean;
  confidence: number;
  warningAr: string;
}

export interface ExtractMeterResult {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  error?: string;
  model?: string;
  extraction?: MeterVisionExtraction;
}

export const METER_OCR_SYSTEM_INSTRUCTION = `أنت خبير قراءة عدادات مياه منزلية من الصور بدقة صارمة دون تخمين.
المطلوب من الصورة شيئان فقط:
1. رقم العداد: 8 أرقام بالضبط مطبوعة بجوار الباركود أو أسفله على ملصق/جسم العداد (موديلات مثل SEN01 وHYDRUS/DIEHL وملصق QC PASSED). قد يكون الرقم مقسوماً (مثال: 1078 5052) أو عمودياً بجانب باركود عمودي — اجمعه بترتيب القراءة الصحيح من اليسار لليمين ولا تعكسه أبداً. أرقام SEN01 تبدأ غالباً بـ 10 أو 31 أو 98. تجاهل أرقام التاريخ والوقت والإحداثيات وأي أرقام أخرى على الصورة.
2. إحداثيات GPS المختومة على الصورة في أي ركن (خط عرض وخط طول داخل المملكة العربية السعودية: العرض بين 16 و32.5 والطول بين 34.5 و55.7) إن وجدت.
قاعدة صارمة: إذا لم تكن الأرقام الثمانية واضحة تماماً فلا تخمّن — ضع meterNumber = null وisClear = false واشرح السبب بالعربية في warningAr.`;

export function parseMeterVisionJson(rawText: string): MeterVisionExtraction {
  const fallback: MeterVisionExtraction = {
    meterNumber: null,
    latitude: null,
    longitude: null,
    isClear: false,
    confidence: 0,
    warningAr: 'لم يتم استلام نتيجة واضحة من قراءة الصورة.',
  };
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(String(rawText || '').trim()) as Record<string, unknown>;
  } catch {
    return fallback;
  }
  const digits = String(parsed.meterNumber ?? '').replace(/\D/g, '');
  const meterNumber = /^\d{8}$/.test(digits) ? digits : null;
  const lat = Number(parsed.latitude);
  const lng = Number(parsed.longitude);
  const gpsOk =
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= 16 && lat <= 32.5 && lng >= 34.5 && lng <= 55.7;
  const confidence = Math.min(1, Math.max(0, Number(parsed.confidence) || 0));
  return {
    meterNumber,
    latitude: gpsOk ? lat : null,
    longitude: gpsOk ? lng : null,
    isClear: parsed.isClear === true && meterNumber !== null,
    confidence,
    warningAr: typeof parsed.warningAr === 'string' ? parsed.warningAr : '',
  };
}

export async function extractMeterFromImageServer(params: {
  imageDataUrl: unknown;
  getGeminiKey?: () => string;
  createAiClient?: (apiKey: string) => {
    models: {
      generateContent: (args: Record<string, unknown>) => Promise<{ text?: string }>;
    };
  };
}): Promise<ExtractMeterResult> {
  const parsedImg = parseFlowmeterImageDataUrl(params.imageDataUrl);
  if (!parsedImg.ok) {
    return { ok: false, statusCode: 400, errorCode: 'INVALID_IMAGE', error: parsedImg.error };
  }
  const apiKey = (params.getGeminiKey ?? (() => (process.env.GEMINI_API_KEY || '').trim()))();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'MISSING_GEMINI_API_KEY',
      error:
        'مفتاح Gemini غير مضبوط على الخادم. أدخله من الداشبورد (قسم الأمان) لتفعيل القراءة الذكية، أو أكمل بالقراءة المحلية.',
    };
  }
  const ai = params.createAiClient
    ? params.createAiClient(apiKey)
    : new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
  try {
    const response = await ai.models.generateContent({
      model: GEMINI_VISION_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: parsedImg.mimeType, data: parsedImg.base64Data } },
            {
              text: 'اقرأ رقم العداد (8 أرقام) وإحداثيات GPS المختومة إن وجدت من هذه الصورة بدقة تامة دون أي تخمين.',
            },
          ],
        },
      ],
      config: {
        systemInstruction: METER_OCR_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            meterNumber: {
              type: Type.STRING,
              nullable: true,
              description: 'رقم العداد: 8 أرقام بالضبط، أو null إذا لم يكن واضحاً تماماً.',
            },
            latitude: { type: Type.NUMBER, nullable: true, description: 'خط العرض المختوم أو null.' },
            longitude: { type: Type.NUMBER, nullable: true, description: 'خط الطول المختوم أو null.' },
            isClear: { type: Type.BOOLEAN, description: 'true فقط إذا كانت الأرقام الثمانية واضحة بثقة.' },
            confidence: { type: Type.NUMBER, description: 'درجة الثقة من 0 إلى 1.' },
            warningAr: { type: Type.STRING, description: 'تنبيه عربي عند عدم الوضوح.' },
          },
          required: ['meterNumber', 'latitude', 'longitude', 'isClear', 'confidence', 'warningAr'],
        },
      },
    });
    return {
      ok: true,
      statusCode: 200,
      model: GEMINI_VISION_MODEL,
      extraction: parseMeterVisionJson(response.text || ''),
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isAuthErr = /api[_\s-]?key|unauthorized|permission|403|401/i.test(rawMsg);
    const isQuota = /quota|rate|429|resource_exhausted/i.test(rawMsg);
    return {
      ok: false,
      statusCode: isAuthErr ? 401 : isQuota ? 429 : 502,
      errorCode: isAuthErr ? 'GEMINI_AUTH_ERROR' : isQuota ? 'GEMINI_QUOTA' : 'GEMINI_VISION_ERROR',
      error: isAuthErr
        ? 'مفتاح Gemini غير صالح أو يفتقد الصلاحيات — غيّره من الداشبورد (قسم الأمان).'
        : isQuota
          ? 'بلغ مفتاح Gemini حد الاستخدام المجاني مؤقتاً — القراءة المحلية تعمل، وحاول لاحقاً.'
          : 'تعذرت القراءة الذكية حالياً — القراءة المحلية تعمل.',
    };
  }
}
