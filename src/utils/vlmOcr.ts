/**
 * Light on-device vision model tier (Youssef 2026-12-18 13:08-13:09:
 * «وكيل ذكاء داخل البرنامج يستخدم إمكانيات الجهاز» + «النموذج خفيف،
 * لا يجعل حجم البرنامج فلكيًا، يقرأ النصوص والأرقام»).
 *
 * Evaluation (2026-12-18):
 *  - SmolVLM-256M-Instruct via Transformers.js + WebGPU: ~180MB
 *    one-time download (q4f16), cached by the browser afterwards,
 *    free, no API key, runs on the device GPU. Digit accuracy is
 *    NOT proven on Youssef's samples, and VLMs can hallucinate a
 *    plausible digit — so this tier is a LAST resort after
 *    PaddleOCR/Tesseract, and its answer is validated strictly
 *    (exact 8 digits / plausible total / Saudi GPS) and surfaced
 *    as a candidate or an editable pre-fill, never silently filed.
 *  - Qwen2.5-VL-3B: ~2.9GB download — rejected, astronomical.
 *  - PaddleOCR remains primary; real-image accuracy must be validated
 *    independently for each supported meter family.
 *
 * The prompt is the light "training": it tells the model exactly
 * what to take from the photo and where it goes, with his real
 * meter models as examples. Nothing downloads until this tier is
 * actually needed and WebGPU is available.
 */
import { enhanceImageFile } from './imageEnhance';

export type VlmTask = 'meter' | 'flowmeter' | 'gps';

const MODEL_ID = 'HuggingFaceTB/SmolVLM-256M-Instruct';

export const VLM_PROMPTS: Record<VlmTask, string> = {
  meter:
    'This is a water meter photo. Find the meter serial number: exactly 8 digits, ' +
    'printed next to or below a barcode (models SEN01, HYDRUS/DIEHL, QC PASSED; ' +
    'SEN01 numbers may be split like "1078 5052" and start with 10, 31 or 88). ' +
    'Ignore GPS coordinates, dates, times and any other numbers. ' +
    'Answer with ONLY the 8 digits, no spaces, nothing else. If unreadable answer NONE.',
  flowmeter:
    'This is a flowmeter display photo (ModMAG, Siemens SITRANS, ABB, green LCD, ' +
    'or a mechanical counter such as R100HV). Read the CUMULATIVE total volume in m3 ' +
    '(e.g. 0012937), NOT the instantaneous flow rate in m3/h, NOT dates, times, ' +
    'GPS coordinates or model codes. Apply x10 only when the x10 marking on the meter face ' +
    'is clearly visible, regardless of the model; never infer x10 from the model name alone. ' +
    'Answer with ONLY the total number, nothing else. If unreadable answer NONE.',
  gps:
    'This photo may have a GPS stamp in a corner (latitude N, longitude E, ' +
    'inside Saudi Arabia: latitude 16-32.5, longitude 34.5-55.7). ' +
    'Answer with ONLY "lat,lng" as decimal numbers, nothing else. If absent answer NONE.',
};

/** Strict validation of a VLM answer — hallucinated digits die here. */
export function parseVlmAnswer(task: VlmTask, answer: string): string | null {
  const text = String(answer ?? '').trim();
  if (!text || /^none\b/i.test(text)) return null;
  if (task === 'meter') {
    const digits = text.replace(/\D/g, '');
    return /^\d{8}$/.test(digits) ? digits : null;
  }
  if (task === 'gps') {
    const m = text.match(/(\d{1,2}\.\d{3,})\s*[, ]\s*(\d{1,3}\.\d{3,})/);
    if (!m) return null;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (lat >= 16 && lat <= 32.5 && lng >= 34.5 && lng <= 55.7) return `${lat},${lng}`;
    return null;
  }
  const m = text.replace(/,/g, '.').match(/\d+(?:\.\d{1,3})?/);
  if (!m) return null;
  const value = Number(m[0]);
  return Number.isFinite(value) && value > 0 ? String(value) : null;
}

let vlmError = '';
export function vlmOcrError(): string {
  return vlmError;
}

let modelPromise: Promise<{ processor: any; model: any; RawImage: any }> | null = null;
let failedAt = 0;

/** Avoid downloading/loading a GPU model when device capacity is uncertain. */
export function shouldRunLocalVlm(params: {
  hasWebGpu: boolean;
  lowSpecMode: boolean;
  memoryGb?: number;
  cores?: number;
}): boolean {
  return Boolean(
    params.hasWebGpu &&
    !params.lowSpecMode &&
    Number.isFinite(params.memoryGb) &&
    (params.memoryGb ?? 0) >= 8 &&
    Number.isFinite(params.cores) &&
    (params.cores ?? 0) >= 4
  );
}

async function loadModel() {
  if (!modelPromise) {
    if (Date.now() - failedAt < 5 * 60_000) throw new Error(vlmError || 'VLM unavailable');
    modelPromise = (async () => {
      const gpu = (navigator as any).gpu;
      if (!gpu) throw new Error('WebGPU غير متاح على هذا الجهاز/المتصفح');
      const adapter = await gpu.requestAdapter().catch(() => null);
      if (!adapter) throw new Error('WebGPU غير متاح على هذا الجهاز/المتصفح');
      const { AutoProcessor, AutoModelForVision2Seq, RawImage } =
        await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm' as any);
      const processor = await AutoProcessor.from_pretrained(MODEL_ID);
      const model = await AutoModelForVision2Seq.from_pretrained(MODEL_ID, {
        dtype: { embed_tokens: 'fp16', vision_encoder: 'fp16', decoder_model_merged: 'q4' },
        device: 'webgpu',
      } as any);
      vlmError = '';
      return { processor, model, RawImage };
    })().catch((err) => {
      failedAt = Date.now();
      vlmError = `تعذّر تشغيل نموذج الرؤية المحلي (${err instanceof Error ? err.message : 'خطأ'})`;
      modelPromise = null;
      throw err;
    });
  }
  return modelPromise;
}

/**
 * Ask the local vision model one extraction question about a photo.
 * Returns the validated answer string, or null (unavailable /
 * unreadable / failed validation). Never throws.
 */
export async function vlmReadPhoto(file: File | Blob, task: VlmTask): Promise<string | null> {
  const nav = typeof navigator === 'undefined'
    ? undefined
    : navigator as Navigator & { gpu?: unknown; deviceMemory?: number };
  const lowSpecMode = typeof document !== 'undefined' &&
    document.documentElement.classList.contains('low-spec-mode');
  if (!shouldRunLocalVlm({
    hasWebGpu: Boolean(nav?.gpu),
    lowSpecMode,
    memoryGb: nav?.deviceMemory,
    cores: nav?.hardwareConcurrency,
  })) {
    vlmError = 'نموذج الرؤية المحلي غير مفعّل لأن قدرات الجهاز غير كافية أو غير معروفة';
    return null;
  }
  try {
    const { processor, model, RawImage } = await loadModel();
    const url = URL.createObjectURL(await enhanceImageFile(file));
    try {
      const image = await RawImage.fromURL(url);
      const messages = [{
        role: 'user',
        content: [{ type: 'image' }, { type: 'text', text: VLM_PROMPTS[task] }],
      }];
      const prompt = processor.apply_chat_template(messages, { add_generation_prompt: true });
      const inputs = await processor(prompt, image);
      const outputs = await model.generate({
        ...inputs,
        max_new_tokens: 32,
        do_sample: false,
      });
      const promptLength = inputs.input_ids.dims.at(-1);
      const decoded = processor.batch_decode(
        outputs.slice(null, [promptLength, null]),
        { skip_special_tokens: true },
      );
      return parseVlmAnswer(task, decoded?.[0] ?? '');
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}
