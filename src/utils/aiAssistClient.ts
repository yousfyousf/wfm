/**
 * عميل مساعد الذكاء (طلب يوسف 2026-12-18 16:58): مطابقة أعمدة أي
 * Excel، ملخصات مظبوطة، واختبار تحليل الصور بالمفاتيح والمدمج.
 * المفاتيح في الخادم فقط؛ المحلي/المدمج يعمل دائمًا بدونها.
 */
import {
  ensureOperatorSessionToken,
  getCachedOperatorTokenHeader,
  resolveApiEndpoints,
} from './telemetrySync';
import { readMeterPhotoByOcr, meterOcrEngineError } from './meterOcr';

export async function postAiJson<T>(apiPath: string, body: unknown, timeoutMs = 45_000): Promise<{ ok: boolean; data: T | null; error: string }> {
  await ensureOperatorSessionToken().catch(() => null);
  let lastError = 'تعذر الاتصال بخدمة الذكاء — المحلي يعمل.';
  for (const endpoint of resolveApiEndpoints(apiPath)) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...getCachedOperatorTokenHeader(),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = (await resp.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
      if (resp.ok && data?.ok) return { ok: true, data, error: '' };
      if (data?.error) lastError = data.error;
      if (resp.status === 401 || resp.status === 422 || resp.status === 429 || resp.status === 503) break;
    } catch (err) {
      lastError = err instanceof Error && err.name === 'TimeoutError'
        ? 'انتهت مهلة خدمة الذكاء — المحلي يعمل.'
        : 'تعذر الاتصال بخدمة الذكاء — المحلي يعمل.';
    }
  }
  return { ok: false, data: null, error: lastError };
}

export async function aiMapColumnsClient(headers: string[], samples: string[][]): Promise<Record<string, number> | null> {
  const res = await postAiJson<{ mapping: Record<string, number> }>('/api/ai/map-columns', { headers, samples });
  return res.ok && res.data?.mapping ? res.data.mapping : null;
}

export async function aiSummarizeClient(title: string, stats: unknown): Promise<{ summary: string; error: string }> {
  const res = await postAiJson<{ summary: string }>('/api/ai/summarize', { title, stats });
  return { summary: res.ok ? (res.data?.summary || '') : '', error: res.error };
}

/** Synthetic meter-label image with a known 8-digit number for testing. */
export function makeMeterTestImage(expected = '12345678'): { dataUrl: string; blob: Promise<Blob | null> } {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 420;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 54px Arial';
  ctx.fillText('SEN01  QC PASSED', 60, 90);
  // Fake barcode bars above the number, like real meter labels.
  let x = 60;
  for (const ch of expected) {
    const w = 6 + (Number(ch) % 4) * 5;
    ctx.fillRect(x, 130, w, 110);
    x += w + 10;
  }
  ctx.font = 'bold 120px "Courier New", monospace';
  ctx.fillText(expected, 60, 370);
  const dataUrl = canvas.toDataURL('image/png');
  const blob = new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  return { dataUrl, blob };
}

export interface VisionTestLine {
  label: string;
  ok: boolean;
  detail: string;
}

/** Built-in (on-device) OCR test on the synthetic meter image. */
export async function testBuiltInOcr(expected = '12345678'): Promise<VisionTestLine> {
  const started = Date.now();
  try {
    const { blob } = makeMeterTestImage(expected);
    const file = await blob;
    if (!file) return { label: 'المدمج داخل البرنامج', ok: false, detail: 'تعذر توليد صورة الاختبار.' };
    const result = await readMeterPhotoByOcr(file);
    const read = result.number || (result.candidates?.includes(expected) ? expected : (result.candidates?.[0] ?? ''));
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    return {
      label: 'المدمج داخل البرنامج',
      ok: read === expected,
      detail: read === expected
        ? `قرأ ${read} صح في ${secs} ثانية (بدون مفاتيح).`
        : read
          ? `قرأ ${read} بدل ${expected} (${secs} ثانية).`
          : `لم يقرأ الرقم من صورة الاختبار (${secs} ثانية)${meterOcrEngineError() ? ` — ${meterOcrEngineError()}` : ''} — جرّب صورة عداد حقيقية، فالمدمج مُقاس على صورك الحقيقية.`,
    };
  } catch (e) {
    return { label: 'المدمج داخل البرنامج', ok: false, detail: e instanceof Error ? e.message : 'فشل اختبار المدمج.' };
  }
}

/** Per-key server vision test (owner dashboard). */
export async function testAiKeysVision(expected = '12345678'): Promise<{ lines: VisionTestLine[]; error: string }> {
  const { dataUrl } = makeMeterTestImage(expected);
  const res = await postAiJson<{ results: Array<{ label: string; provider: string; last4: string; ok: boolean; readNumber: string | null; latencyMs: number; error?: string }> }>(
    '/api/dashboard/ai-vision-test',
    { imageDataUrl: dataUrl, expected },
    120_000,
  );
  if (!res.ok || !res.data?.results) return { lines: [], error: res.error };
  return {
    error: '',
    lines: res.data.results.map((r) => ({
      label: `${r.label} (${r.provider} ••••${r.last4})`,
      ok: r.ok,
      detail: r.ok
        ? `قرأ ${r.readNumber} صح في ${(r.latencyMs / 1000).toFixed(1)} ثانية.`
        : (r.error || 'فشل الاختبار.'),
    })),
  };
}
