import { GoogleGenAI, Type } from '@google/genai';

export const FLOWMETER_VISION_MODEL =
  (process.env.GEMINI_VISION_MODEL || '').trim() || 'gemini-2.5-flash';
const MAX_IMAGE_BASE64_BYTES = 12 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export interface FlowmeterVisionExtraction {
  reading: number | null;
  rawDisplayText: string;
  meterType: string;
  multiplierApplied: string;
  isClear: boolean;
  confidence: number;
  warningAr: string;
}

export interface ExtractFlowmeterReadingResult {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  error?: string;
  model?: string;
  extraction?: FlowmeterVisionExtraction;
}

export function parseFlowmeterImageDataUrl(
  raw: unknown
): { ok: true; mimeType: string; base64Data: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'يرجى إرفاق صورة صالحة لعداد الفلوميتر أولاً.' };
  }
  const trimmed = raw.trim();
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) {
    return { ok: false, error: 'صيغة الصورة غير مدعومة. يرجى استخدام JPEG أو PNG أو WEBP.' };
  }
  const mimeRaw = match[1].toLowerCase();
  const mimeType = mimeRaw === 'image/jpg' ? 'image/jpeg' : mimeRaw;
  if (!ALLOWED_MIME_TYPES.has(mimeRaw)) {
    return { ok: false, error: `نوع الصورة (${mimeRaw}) غير مدعوم.` };
  }
  const base64Data = match[2].replace(/\s+/g, '');
  if (!base64Data || base64Data.length < 32) {
    return { ok: false, error: 'ملف الصورة فارغ أو تالف.' };
  }
  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes > MAX_IMAGE_BASE64_BYTES) {
    return { ok: false, error: 'حجم صورة العداد كبير جداً (الحد الأقصى 12 ميجابايت).' };
  }
  return { ok: true, mimeType, base64Data };
}

function normalizeVisionDigits(raw: string): string {
  const map: Record<string, string> = {
    '٠': '0',
    '١': '1',
    '٢': '2',
    '٣': '3',
    '٤': '4',
    '٥': '5',
    '٦': '6',
    '٧': '7',
    '٨': '8',
    '٩': '9',
    '۰': '0',
    '۱': '1',
    '۲': '2',
    '۳': '3',
    '۴': '4',
    '۵': '5',
    '۶': '6',
    '۷': '7',
    '۸': '8',
    '۹': '9',
    '٫': '.',
    '٬': ',',
  };
  return raw.replace(/[٠-٩۰-۹٫٬]/g, (ch) => map[ch] ?? ch);
}

function normalizeParsedNumber(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 1000) / 1000 : null;
  }
  if (typeof val !== 'string') return null;
  let cleaned = normalizeVisionDigits(val)
    .replace(/m³|m3|م3|م³/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned) return null;
  // Convert single European/Arabic comma decimal separator if no dot is present
  if (/^\d+,\d{1,3}$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 1000) / 1000 : null;
}

export function parseFlowmeterVisionJson(rawText: string): FlowmeterVisionExtraction {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return {
      reading: null,
      rawDisplayText: '',
      meterType: 'غير محدد',
      multiplierApplied: 'لا يوجد',
      isClear: false,
      confidence: 0,
      warningAr: 'لم يتم استلام نتيجة من محرك قراءة العدادات. يرجى إدخال القراءة يدوياً.',
    };
  }

  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: Record<string, unknown> | null = null;
  try {
    const obj = JSON.parse(unfenced);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      parsed = obj as Record<string, unknown>;
    }
  } catch {
    // Fallback extract JSON substring if model wrapped prose around it
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const sub = JSON.parse(unfenced.slice(firstBrace, lastBrace + 1));
        if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
          parsed = sub as Record<string, unknown>;
        }
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed) {
    return {
      reading: null,
      rawDisplayText: trimmed.slice(0, 120),
      meterType: 'غير محدد',
      multiplierApplied: 'لا يوجد',
      isClear: false,
      confidence: 0,
      warningAr: 'تعذر تفسير استجابة قراءة العداد. يرجى إدخال القراءة يدوياً.',
    };
  }

  const rawConfidence = Number(parsed.confidence);
  const confidence = Number.isFinite(rawConfidence)
    ? Math.max(0, Math.min(1, rawConfidence))
    : 0;
  const isClearFlag = parsed.isClear === true;
  const candidateReading = normalizeParsedNumber(parsed.reading);
  const rawDisplayText = String(parsed.rawDisplayText ?? '').trim();
  const meterType = String(parsed.meterType ?? 'غير محدد').trim() || 'غير محدد';
  const multiplierApplied =
    String(parsed.multiplierApplied ?? 'لا يوجد').trim() || 'لا يوجد';
  const warningAr = String(parsed.warningAr ?? '').trim();

  // Strictly refuse low-confidence or unclear readings rather than inventing digits
  if (!isClearFlag || candidateReading === null || confidence < 0.35) {
    return {
      reading: null,
      rawDisplayText,
      meterType,
      multiplierApplied,
      isClear: false,
      confidence,
      warningAr:
        warningAr ||
        'الأرقام في صورة العداد غير واضحة بما يكفي للجزم بالقراءة — يرجى مراجعة الصورة وإدخال القراءة يدوياً.',
    };
  }

  return {
    reading: candidateReading,
    rawDisplayText,
    meterType,
    multiplierApplied,
    isClear: true,
    confidence,
    warningAr,
  };
}

export const FLOWMETER_OCR_SYSTEM_INSTRUCTION = `أنت خبير قراءة عدادات المياه والفلوميترات الصناعية والحقلية بدقة صارمة دون تخمين.
يجب عليك استخراج القراءة التراكمية (Cumulative Total / Totalizer) من صورة العداد وتجاهل معدل التدفق اللحظي، مع الالتزام التام بالقواعد التالية حسب نوع العداد:
1. العدادات الرقمية ذات السطرين (مثل شاشات LCD الخضراء أو الرقمية):
   - السطر العلوي غالباً يمثل التدفق اللحظي Q (مثل m³/h أو l/s).
   - السطر السفلي يمثل المجموع التراكمي ∑+ أو TOTAL أو FWD (بوحدة m³).
   - اختر دائماً القراءة التراكمية ∑+ / TOTAL ولا تختر قيمة التدفق اللحظي Q أبداً.
2. العدادات الكهرومغناطيسية الرقمية (مثل Badger Meter M5000 ModMAG و SIEMENS SITRANS FM MAG 8000):
   - ركّز على شاشة التراكمي الرئيسي (TOTAL / TOT1 / ∑+ / FWD) مع ضبط الفاصلة العشرية بدقة (سواء كانت نقطة . أو فاصلة , تُحوّل إلى نقطة عشرية في الرقم الناتج) وتجاهل علامات الحالة أو وحدات القياس.
3. العدادات الميكانيكية والهجينة (مثل R100HV ذات البكرات والميناء/العقارب الحمراء):
   - اقرأ الأرقام الرئيسية للبكرة + الكسور العشرية إذا كانت واضحة.
   - تحقّق من وجود معامل ضرب مطبوع على وجه العداد (مثل ×10 أو X10 أو X10m³ أو ×100). إذا وُجد معامل ضرب واضح، اضرب القراءة به واذكر ذلك في multiplierApplied.
4. قاعدة منع الاختراع والتأليف (صارمة جداً):
   - إذا كانت الأرقام غير واضحة أو مشوشة أو مغطاة بوهج أو ظل أو غبار بحيث يصعب قراءة خانة أو أكثر بثقة، فلا تخمّن ولا تؤلف أرقاماً!
   - في حالة عدم الوضوح، اضبط isClear = false، وreading = null، واكتب السبب بوضوح في warningAr باللغة العربية.`;

export async function extractFlowmeterReadingFromImageServer(params: {
  imageDataUrl: unknown;
  hintLocation?: string;
  getGeminiKey?: () => string;
  createAiClient?: (apiKey: string) => {
    models: {
      generateContent: (args: Record<string, unknown>) => Promise<{ text?: string }>;
    };
  };
}): Promise<ExtractFlowmeterReadingResult> {
  const parsedImg = parseFlowmeterImageDataUrl(params.imageDataUrl);
  if (!parsedImg.ok) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      error: parsedImg.error,
    };
  }

  const getKey =
    params.getGeminiKey ?? (() => (process.env.GEMINI_API_KEY || '').trim());
  const apiKey = getKey();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'MISSING_GEMINI_API_KEY',
      error:
        'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته في الإعدادات لتفعيل القراءة التلقائية، ويمكنك إدخال القراءة يدوياً الآن.',
    };
  }

  const ai = params.createAiClient
    ? params.createAiClient(apiKey)
    : new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

  const hint = params.hintLocation?.trim()
    ? `الموقع / القرية المحددة: "${params.hintLocation.trim()}". `
    : '';

  try {
    const response = await ai.models.generateContent({
      model: FLOWMETER_VISION_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: parsedImg.mimeType,
                data: parsedImg.base64Data,
              },
            },
            {
              text: `${hint}اقرأ القيمة التراكمية للفلوميتر من هذه الصورة بدقة تامة واتبع قواعد القراءة حسب نوع العداد دون أي تخمين لأرقام غير واضحة.`,
            },
          ],
        },
      ],
      config: {
        systemInstruction: FLOWMETER_OCR_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reading: {
              type: Type.NUMBER,
              nullable: true,
              description:
                'القراءة التراكمية النهائية للفلوميتر بعد تطبيق الفاصلة ومعامل الضرب إن وجد، أو null إذا لم تكن واضحة.',
            },
            rawDisplayText: {
              type: Type.STRING,
              description: 'النص والأرقام الظاهرة على الشاشة كما هي.',
            },
            meterType: {
              type: Type.STRING,
              description:
                'نوع العداد المرجح (مثل شاشة LCD سطرين Q/∑+، Badger M5000، Siemens MAG 8000، ميكانيكي R100HV، إلخ).',
            },
            multiplierApplied: {
              type: Type.STRING,
              description: 'معامل الضرب المطبق إن وجد (مثل x10 أو x100 أو لا يوجد).',
            },
            isClear: {
              type: Type.BOOLEAN,
              description: 'true فقط إذا كانت الأرقام التراكمية واضحة ومقروءة بثقة.',
            },
            confidence: {
              type: Type.NUMBER,
              description: 'درجة الثقة من 0 إلى 1.',
            },
            warningAr: {
              type: Type.STRING,
              description: 'تنبيه عربي للمشغل إذا كانت القراءة غير واضحة أو تتطلب مراجعة يدوية.',
            },
          },
          required: [
            'reading',
            'rawDisplayText',
            'meterType',
            'multiplierApplied',
            'isClear',
            'confidence',
            'warningAr',
          ],
        },
      },
    });

    const extraction = parseFlowmeterVisionJson(response.text || '');
    return {
      ok: true,
      statusCode: 200,
      model: FLOWMETER_VISION_MODEL,
      extraction,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isAuthErr =
      /api[_\s-]?key|unauthorized|permission|403|401/i.test(rawMsg);
    return {
      ok: false,
      statusCode: isAuthErr ? 401 : 502,
      errorCode: isAuthErr ? 'GEMINI_AUTH_ERROR' : 'GEMINI_VISION_ERROR',
      error: isAuthErr
        ? 'مفتاح GEMINI_API_KEY غير صالح أو يفتقد الصلاحيات — يرجى إدخال القراءة يدوياً أو فحص المفتاح.'
        : 'تعذر استخراج قراءة الفلوميتر من الصورة حالياً — يمكنك إدخال القراءة يدوياً مباشرة.',
    };
  }
}
