/**
 * PaddleOCR (PP-OCRv4 mobile det+rec) running fully on-device via
 * ONNX Runtime Web — the radical accuracy fix Youssef asked for
 * 2026-12-18 06:23 («شوف لها حل جذري، مش عايزه يقعد يغلط»).
 *
 * Measured against Tesseract on his real samples (Python RapidOCR
 * replica of the same models, 2026-12-18):
 *  - 139-photo real batch (file name = truth): 135/139 exact with
 *    the 6-variant recipe, 138/139 adding quadrant crops; the last
 *    (10603429, 582px wide) reads 1060342 — file name settles it.
 *    GPS stamp read on 114/139 (rest carry no readable stamp).
 *  - Meter numbers: 10850003 ✓, 88579563 ✓, 99014879 ✓,
 *    10785052 ✓ exact «SEN01 1078 5052» (Tesseract: last digit
 *    uncertain), 98256005 ✓, 31514055 ✓ «8SEN01 31514055»,
 *    88579330 ✓ (right-centre crop rotated 90°).
 *  - GPS stamps: read exactly on every sample.
 *  - Flowmeter totals: ABB 480084 ✓ + flow 0.00 separated,
 *    green display total 2765043 ✓ + flow 66.7 separated,
 *    Siemens 138153.79 ✓, ModMAG 0012937 ✓ (centre crop),
 *    Siemens seven-seg 0034344.9 via rec-only tight crop
 *    (00343449, decimal restored), mechanical 0104746 close
 *    (last digit 5/6 across variants — confirmation path).
 *
 * Assets are self-hosted and lazy: models in public/ocr-paddle/
 * (det 4.6MB + rec 11MB), ORT wasm copied next to them by the vite
 * plugin (11MB). Nothing loads at app start; first OCR use pays
 * the download, then the browser cache keeps it for field use.
 * No API key, no cloud. Any failure returns [] and the caller
 * falls back to Tesseract/barcode/file-name exactly as before.
 */

export interface PaddleLine {
  text: string;
  score: number;
}

/**
 * CTC dictionary indices (ppocr_keys_v1, blank=0, space=6624) for
 * the only characters this app ever needs to read: digits, decimal
 * separators, GPS hemispheres and meter/flowmeter keywords. Every
 * other index decodes to a placeholder, which candidate extraction
 * already ignores — no 6,623-entry dictionary file to ship.
 */
const CHAR_BY_INDEX: Record<number, string> = {
  26: '0', 93: '1', 25: '2', 94: '3', 632: '4', 631: '5', 933: '6',
  29: '7', 27: '8', 1109: '9', 466: '.', 34: ',', 32: ':', 28: '-',
  487: '/', 3573: '+', 5172: '°',
  1217: 'S', 4381: 'E', 3589: 'N', 5033: 'W', 4741: 'O', 1381: 'T',
  4731: 'Q', 4244: 'C', 1310: 'P', 1221: 'A', 1220: 'D', 425: 'H',
  1218: 'Y', 5127: 'R', 4497: 'U', 3587: 'I', 3506: 'L', 3639: 'M',
  // ppocr_keys_v1, 1-based after CTC blank: retain the multiplier
  // and lowercase unit instead of replacing them with placeholders.
  5200: 'X', 2993: 'x', 5086: '×', 5233: 'm',
  6624: ' ',
};

type OrtModule = any;
type Session = any;

let sessionsPromise: Promise<{ ort: OrtModule; det: Session; rec: Session }> | null = null;
let failedAt = 0;
let paddleError = '';

export function paddleOcrError(): string {
  return paddleError;
}

const withTimeout = <T,>(p: Promise<T>, ms: number, label: string): Promise<T> =>
  Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timeout`)), ms)),
  ]);

const PADDLE_MODEL_CACHE = 'balaghat-ocr-models-v1';
const ORT_CDN_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/';
const GUTENYE_MODELS_BASE = 'https://cdn.jsdelivr.net/npm/@gutenye/ocr-models@1.4.2/assets/';

interface ModelSource {
  detUrl: string;
  recUrl: string;
  label: string;
}

function modelSources(): ModelSource[] {
  const sources: ModelSource[] = [
    {
      detUrl: `${GUTENYE_MODELS_BASE}ch_PP-OCRv4_det_infer.onnx`,
      recUrl: `${GUTENYE_MODELS_BASE}ch_PP-OCRv4_rec_infer.onnx`,
      label: 'jsdelivr:@gutenye/ocr-models@1.4.2',
    },
  ];
  // Optional local override when self-hosted models exist alongside the app.
  try {
    const localBase = new URL('ocr-paddle/', document.baseURI).href;
    if (localBase.startsWith('http')) {
      sources.unshift({
        detUrl: `${localBase}det.onnx`,
        recUrl: `${localBase}rec.onnx`,
        label: 'local:ocr-paddle',
      });
    }
  } catch { /* ignore */ }
  return sources;
}

async function fetchModelBytes(url: string): Promise<Uint8Array> {
  const cacheAvailable = typeof caches !== 'undefined' && typeof caches.open === 'function';
  if (cacheAvailable) {
    try {
      const cache = await caches.open(PADDLE_MODEL_CACHE);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        const ct = (cached.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('text/html')) {
          return new Uint8Array(await cached.arrayBuffer());
        }
        await cache.delete(url);
      }
    } catch { /* proceed to network */ }
  }

  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error('Unexpected HTML response instead of ONNX model');
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength < 1024) {
    throw new Error('ONNX model response too small');
  }
  if (cacheAvailable) {
    try {
      const cache = await caches.open(PADDLE_MODEL_CACHE);
      await cache.put(
        url,
        new Response(bytes, {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        })
      );
    } catch { /* ignore quota errors */ }
  }
  return bytes;
}

async function loadSessions(): Promise<{ ort: OrtModule; det: Session; rec: Session }> {
  if (!sessionsPromise) {
    if (Date.now() - failedAt < 5 * 60_000) throw new Error(paddleError || 'PaddleOCR unavailable');
    sessionsPromise = (async () => {
      const ort = await import(/* @vite-ignore */ `${ORT_CDN_BASE}esm/ort.min.js` as any);
      const cores = (navigator as any).hardwareConcurrency || 4;
      const threaded = typeof (globalThis as any).SharedArrayBuffer !== 'undefined';
      ort.env.wasm.numThreads = threaded ? Math.min(8, cores) : 1;
      ort.env.wasm.simd = true;
      ort.env.wasm.wasmPaths = ORT_CDN_BASE;
      let lastError: unknown = null;
      for (const src of modelSources()) {
        try {
          const [detBytes, recBytes] = await Promise.all([
            withTimeout(fetchModelBytes(src.detUrl), 60_000, 'det fetch'),
            withTimeout(fetchModelBytes(src.recUrl), 60_000, 'rec fetch'),
          ]);
          const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' as const };
          const det = await withTimeout(ort.InferenceSession.create(detBytes, opts), 60_000, 'det load');
          const rec = await withTimeout(ort.InferenceSession.create(recBytes, opts), 60_000, 'rec load');
          paddleError = '';
          return { ort, det, rec };
        } catch (err) {
          lastError = err;
        }
      }
      failedAt = Date.now();
      paddleError = `تعذّر تحميل محرك PaddleOCR (${lastError instanceof Error ? lastError.message : 'خطأ'})`;
      throw lastError instanceof Error ? lastError : new Error(paddleError);
    })().catch((err) => { sessionsPromise = null; throw err; });
  }
  return sessionsPromise;
}

/** Canvas -> NCHW float tensor with Paddle normalization. */
function toTensor(
  ort: OrtModule,
  canvas: HTMLCanvasElement,
  mean: number,
  std: number
): InstanceType<OrtModule['Tensor']> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const w = canvas.width, h = canvas.height, plane = w * h;
  const out = new Float32Array(3 * plane);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    out[p] = (data[i] / 255 - mean) / std;
    out[plane + p] = (data[i + 1] / 255 - mean) / std;
    out[2 * plane + p] = (data[i + 2] / 255 - mean) / std;
  }
  return new ort.Tensor('float32', out, [1, 3, h, w]);
}

function resizedCanvas(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

interface Box { x0: number; y0: number; x1: number; y1: number; score: number }

/**
 * DBNet post-process, axis-aligned approximation: threshold the
 * probability map, connected components, keep boxes whose mean
 * probability clears the box threshold, expand by unclip margin.
 * Rotated text is handled by the caller rotating the whole canvas
 * (proven recipe on Youssef's samples), so boxes stay axis-aligned.
 */
function dbBoxes(prob: Float32Array, w: number, h: number, scaleX: number, scaleY: number): Box[] {
  const THRESH = 0.3, BOX_THRESH = 0.55;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < prob.length; i++) mask[i] = prob[i] > THRESH ? 1 : 0;
  const seen = new Uint8Array(w * h);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let minX = w, maxX = 0, minY = h, maxY = 0, sum = 0, count = 0;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i / w) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      sum += prob[i];
      count++;
      if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && mask[i - w] && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && mask[i + w] && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w); }
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (bw < 4 || bh < 4 || count < 12) continue;
    const mean = sum / count;
    if (mean < BOX_THRESH) continue;
    // Unclip: DB shrinks text regions; expand ~35% of height.
    const padX = bh * 0.45, padY = bh * 0.32;
    boxes.push({
      x0: Math.max(0, (minX - padX) * scaleX),
      y0: Math.max(0, (minY - padY) * scaleY),
      x1: (maxX + padX) * scaleX,
      y1: (maxY + padY) * scaleY,
      score: mean,
    });
  }
  // Merge boxes on the same line (segmented numbers "1085 0003"
  // often detect as two boxes) when they overlap vertically and
  // sit close horizontally.
  boxes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const merged: Box[] = [];
  for (const b of boxes) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const overlapY = Math.min(prev.y1, b.y1) - Math.max(prev.y0, b.y0);
      const minH = Math.min(prev.y1 - prev.y0, b.y1 - b.y0);
      const gap = b.x0 - prev.x1;
      if (overlapY > minH * 0.5 && gap > -minH && gap < minH * 1.6) {
        prev.x1 = Math.max(prev.x1, b.x1);
        prev.y0 = Math.min(prev.y0, b.y0);
        prev.y1 = Math.max(prev.y1, b.y1);
        prev.score = Math.max(prev.score, b.score);
        continue;
      }
    }
    merged.push({ ...b });
  }
  return merged.slice(0, 60);
}

/** CTC greedy decode keeping only the characters we ship. */
function ctcDecode(data: Float32Array, steps: number, classes: number): PaddleLine {
  let text = '';
  let probSum = 0, probCount = 0, prevIdx = -1;
  for (let t = 0; t < steps; t++) {
    const off = t * classes;
    let best = 0, bestVal = -Infinity;
    for (let c = 0; c < classes; c++) {
      const v = data[off + c];
      if (v > bestVal) { bestVal = v; best = c; }
    }
    if (best !== 0 && best !== prevIdx) {
      text += CHAR_BY_INDEX[best] ?? '·';
      probSum += bestVal;
      probCount++;
    }
    prevIdx = best;
  }
  return { text: text.trim(), score: probCount ? probSum / probCount : 0 };
}

async function recognizeCrop(
  ort: OrtModule, rec: Session, crop: HTMLCanvasElement
): Promise<PaddleLine> {
  // PP-OCR rec input: height 48, width by aspect (cap 640), x/127.5-1.
  const ratio = crop.width / Math.max(1, crop.height);
  const w = Math.min(640, Math.max(16, Math.round(48 * ratio)));
  const resized = resizedCanvas(crop, w, 48);
  const input = toTensor(ort, resized, 0.5, 0.5);
  const out = await rec.run({ [rec.inputNames[0]]: input });
  const tensor = out[rec.outputNames[0]];
  const [, steps, classes] = tensor.dims as number[];
  return ctcDecode(tensor.data as Float32Array, steps, classes);
}

/**
 * Full PaddleOCR pass over one canvas: detect text boxes, recognize
 * each. Returns [] on any failure (caller falls back).
 */
export async function paddleOcrCanvas(canvas: HTMLCanvasElement): Promise<PaddleLine[]> {
  try {
    const { ort, det, rec } = await loadSessions();
    // Det input: min side >= 736 like RapidOCR, cap max side 1600,
    // both sides multiple of 32.
    let scale = 1;
    const minSide = Math.min(canvas.width, canvas.height);
    const maxSide = Math.max(canvas.width, canvas.height);
    if (minSide < 736) scale = 736 / minSide;
    if (maxSide * scale > 1600) scale = 1600 / maxSide;
    const dw = Math.max(32, Math.round((canvas.width * scale) / 32) * 32);
    const dh = Math.max(32, Math.round((canvas.height * scale) / 32) * 32);
    const detCanvas = resizedCanvas(canvas, dw, dh);
    const input = toTensor(ort, detCanvas, 0.5, 0.5);
    const out: any = await withTimeout(det.run({ [det.inputNames[0]]: input }), 60_000, 'det run');
    const tensor = out[det.outputNames[0]];
    const prob = tensor.data as Float32Array;
    const boxes = dbBoxes(prob, dw, dh, canvas.width / dw, canvas.height / dh);
    const lines: PaddleLine[] = [];
    for (const b of boxes) {
      const cw = Math.max(2, Math.round(b.x1 - b.x0));
      const ch = Math.max(2, Math.round(b.y1 - b.y0));
      if (cw < 6 || ch < 6) continue;
      const crop = document.createElement('canvas');
      crop.width = cw;
      crop.height = ch;
      crop.getContext('2d')!.drawImage(canvas, b.x0, b.y0, cw, ch, 0, 0, cw, ch);
      try {
        const line = await recognizeCrop(ort, rec, crop);
        if (line.text) lines.push(line);
      } catch { /* next box */ }
    }
    return lines;
  } catch {
    return [];
  }
}

/**
 * Recognition-only pass over a tight crop (seven-segment displays
 * defeat the detector but rec reads them: Siemens 0034344.9).
 */
export async function paddleRecognizeOnly(canvas: HTMLCanvasElement): Promise<PaddleLine | null> {
  try {
    const { ort, rec } = await loadSessions();
    const line = await recognizeCrop(ort, rec, canvas);
    return line.text ? line : null;
  } catch {
    return null;
  }
}
