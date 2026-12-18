/**
 * Client for the server-side Gemini vision tier. The API key lives
 * only in server secrets (owner-entered from the dashboard); this
 * client sends a downscaled copy of the photo to our own server,
 * which calls Gemini. Never throws and never blocks for long:
 * a 20s timeout returns null and the on-device OCR result stands.
 */
import {
  ensureOperatorSessionToken,
  getCachedOperatorTokenHeader,
  resolveApiEndpoints,
} from './telemetrySync';

export interface GeminiMeterReading {
  meterNumber: string | null;
  latitude: number | null;
  longitude: number | null;
  isClear: boolean;
  confidence: number;
}

export interface GeminiFlowmeterReading {
  reading: number | null;
  isClear: boolean;
  confidence: number;
}

let lastGeminiError: string | null = null;
/** Last Gemini-tier failure reason (Arabic), for honest batch reports. */
export function geminiVisionError(): string | null {
  return lastGeminiError;
}

async function downscaledDataUrl(file: File | Blob, maxSide = 1280): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}

async function postVision<T>(apiPath: string, file: File | Blob): Promise<T | null> {
  const imageDataUrl = await downscaledDataUrl(file);
  if (!imageDataUrl) return null;
  await ensureOperatorSessionToken().catch(() => null);
  for (const endpoint of resolveApiEndpoints(apiPath)) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...getCachedOperatorTokenHeader(),
        },
        body: JSON.stringify({ imageDataUrl }),
        signal: AbortSignal.timeout(20_000),
      });
      const data = (await resp.json().catch(() => null)) as
        | { ok?: boolean; error?: string; extraction?: T }
        | null;
      if (resp.ok && data?.ok && data.extraction) {
        lastGeminiError = null;
        return data.extraction;
      }
      if (data?.error) lastGeminiError = data.error;
      // Auth/quota/missing-key answers will not change per endpoint.
      if (resp.status === 401 || resp.status === 429 || resp.status === 503) return null;
    } catch (err) {
      lastGeminiError =
        err instanceof Error && err.name === 'TimeoutError'
          ? 'انتهت مهلة القراءة الذكية (20 ثانية) — اعتمدنا على القراءة المحلية.'
          : 'تعذر الاتصال بخدمة القراءة الذكية — اعتمدنا على القراءة المحلية.';
    }
  }
  return null;
}

/** Meter number (8 digits) + stamped GPS via server Gemini, or null. */
export async function readMeterWithGemini(
  file: File | Blob
): Promise<GeminiMeterReading | null> {
  const ex = await postVision<GeminiMeterReading>('/api/meter/extract-number', file);
  if (!ex) return null;
  const digits = String(ex.meterNumber ?? '').replace(/\D/g, '');
  return { ...ex, meterNumber: /^\d{8}$/.test(digits) ? digits : null };
}

/** Flowmeter cumulative total via server Gemini, or null. */
export async function readFlowmeterWithGemini(
  file: File | Blob
): Promise<GeminiFlowmeterReading | null> {
  const ex = await postVision<GeminiFlowmeterReading & { reading: number | null }>(
    '/api/flowmeter/extract-reading',
    file
  );
  if (!ex) return null;
  return {
    reading: typeof ex.reading === 'number' && Number.isFinite(ex.reading) ? ex.reading : null,
    isClear: ex.isClear === true,
    confidence: Math.min(1, Math.max(0, Number(ex.confidence) || 0)),
  };
}
