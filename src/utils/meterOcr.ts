/**
 * Local OCR for the meter number printed next to/under the barcode
 * (Youssef 2026-12-18, three meter models):
 *  - SEN01: segmented number under the barcode, often upside down
 *    ("8 SEN01 1085 0003" -> 10850003).
 *  - HYDRUS/DIEHL: vertical number beside the barcode ("8857 9563").
 *  - QC PASSED sticker: number under the barcode ("99014879").
 * Verified on his three sample photos: barcode decoding alone read
 * 0/3, OCR with model-shaped crops/rotations read 3/3.
 *
 * Everything runs on-device with Tesseract.js (open source). The
 * worker/core/language files are self-hosted under ./ocr/ and loaded
 * lazily only when a photo actually needs OCR — never at app start,
 * no API key, no cloud AI.
 */

import { normalizeMeterNumber } from './meterBarcode';

/**
 * Extract a plausible meter number from raw OCR text.
 * Accepts segmented groups ("1085 0003", "8857 9563", "SEN01 1085 0003")
 * and contiguous 7-12 digit runs. Rejects coordinates (decimals),
 * dates, postal-style codes and short groups (55257, 3822...).
 */
export function extractMeterNumberFromOcrText(text: string | null | undefined): string {
  if (!text) return '';
  const clean = String(text).toUpperCase().replace(/[OQ]/g, '0').replace(/[IL|]/g, '1');

  // SEN01 segmented pattern: SEN01 1085 0003 (a leading check digit may
  // precede it: "8 SEN01 1085 0003").
  const sen = clean.match(/SEN\s*0?1\D{0,3}(\d{4})\D{0,3}(\d{4})/);
  if (sen) return normalizeMeterNumber(sen[1] + sen[2]);

  const candidates: Array<{ value: string; score: number }> = [];
  const push = (digits: string, score: number) => {
    const value = normalizeMeterNumber(digits);
    if (value.length < 7 || value.length > 12) return;
    if (/^20\d{6}$/.test(value)) return; // date-like
    candidates.push({ value, score });
  };

  // Two 4-digit groups separated by space/dash: 8857 9563, 1085 0003.
  for (const m of clean.matchAll(/(?<!\d)(\d{4})[\s-]+(\d{4})(?!\d)/g)) {
    push(m[1] + m[2], 3);
  }
  // Contiguous runs (QC sticker 99014879). Skip runs glued to a decimal
  // point (coordinates) or to letters on both sides (model codes).
  for (const m of clean.matchAll(/(?<![\d.])(\d{7,12})(?![\d.])/g)) {
    const before = clean[m.index! - 1] || '';
    const after = clean[m.index! + m[1].length] || '';
    if (/[A-Z]/.test(before) && /[A-Z]/.test(after)) continue;
    push(m[1], m[1].length === 8 ? 3 : 2);
  }
  if (!candidates.length) return '';
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].value;
}

type OcrWorker = {
  recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>;
  setParameters: (params: Record<string, string>) => Promise<unknown>;
  terminate: () => Promise<unknown>;
};

let workerPromise: Promise<OcrWorker> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

async function getWorker(): Promise<OcrWorker> {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const base = new URL('ocr/', document.baseURI).href;
      const worker = await createWorker('eng', 1, {
        workerPath: `${base}worker.min.js`,
        corePath: base.replace(/\/$/, ''),
        langPath: base.replace(/\/$/, ''),
        gzip: true,
      } as any);
      return worker as unknown as OcrWorker;
    })().catch((err) => { workerPromise = null; throw err; });
  }
  return workerPromise;
}

/** Release the OCR worker after a bulk batch so memory returns. */
export function releaseMeterOcrWorker(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    const pending = workerPromise;
    workerPromise = null;
    idleTimer = null;
    pending?.then((w) => w.terminate()).catch(() => undefined);
  }, 60_000);
}

interface OcrAttempt {
  crop: { x: number; y: number; w: number; h: number } | null;
  rotateDeg: number;
  scale: number;
  threshold: number | null;
  psm: string;
}

/**
 * Attempts shaped by the three models, cheapest/most-likely first.
 * Stops at the first plausible number, so a clear photo costs one
 * OCR pass; only stubborn photos pay for the extra variants.
 */
const OCR_ATTEMPTS: OcrAttempt[] = [
  // QC sticker / whole photo, sparse text.
  { crop: null, rotateDeg: 0, scale: 1, threshold: null, psm: '11' },
  // HYDRUS vertical number right of the display.
  { crop: { x: 0.52, y: 0.28, w: 0.28, h: 0.34 }, rotateDeg: 270, scale: 3, threshold: 180, psm: '11' },
  { crop: { x: 0.52, y: 0.24, w: 0.30, h: 0.40 }, rotateDeg: 270, scale: 3, threshold: 180, psm: '11' },
  // SEN01 segmented strip along the bottom, upside down.
  { crop: { x: 0.58, y: 0.84, w: 0.42, h: 0.13 }, rotateDeg: 180, scale: 4, threshold: null, psm: '7' },
  { crop: { x: 0.45, y: 0.78, w: 0.55, h: 0.22 }, rotateDeg: 180, scale: 3, threshold: 180, psm: '11' },
  // Generic rotations for other orientations.
  { crop: null, rotateDeg: 90, scale: 1, threshold: null, psm: '11' },
  { crop: null, rotateDeg: 270, scale: 1, threshold: null, psm: '11' },
  { crop: null, rotateDeg: 180, scale: 1, threshold: null, psm: '11' },
  // Bottom half enlarged (sticker numbers low in frame).
  { crop: { x: 0, y: 0.55, w: 1, h: 0.45 }, rotateDeg: 0, scale: 2, threshold: null, psm: '11' },
  // Try-harder pass for very large batches: thresholded whole frame and
  // tighter model strips at higher scale.
  { crop: null, rotateDeg: 0, scale: 1.5, threshold: 180, psm: '11' },
  { crop: { x: 0.45, y: 0.2, w: 0.4, h: 0.45 }, rotateDeg: 270, scale: 3, threshold: 150, psm: '11' },
  { crop: { x: 0.4, y: 0.7, w: 0.6, h: 0.3 }, rotateDeg: 180, scale: 3, threshold: 150, psm: '11' },
  { crop: { x: 0.2, y: 0.4, w: 0.6, h: 0.5 }, rotateDeg: 0, scale: 2, threshold: 180, psm: '11' },
];

function makeCanvas(bitmap: ImageBitmap, attempt: OcrAttempt): HTMLCanvasElement {
  const sx = attempt.crop ? bitmap.width * attempt.crop.x : 0;
  const sy = attempt.crop ? bitmap.height * attempt.crop.y : 0;
  const sw = attempt.crop ? bitmap.width * attempt.crop.w : bitmap.width;
  const sh = attempt.crop ? bitmap.height * attempt.crop.h : bitmap.height;
  const MAX_SIDE = 1800;
  const fit = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * fit * attempt.scale));
  const dh = Math.max(1, Math.round(sh * fit * attempt.scale));
  const sideways = attempt.rotateDeg === 90 || attempt.rotateDeg === 270;
  const canvas = document.createElement('canvas');
  canvas.width = sideways ? dh : dw;
  canvas.height = sideways ? dw : dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.filter = 'grayscale(1) contrast(1.5) brightness(1.05)';
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((attempt.rotateDeg * Math.PI) / 180);
  ctx.drawImage(bitmap, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  if (attempt.threshold !== null) {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i] > attempt.threshold ? 255 : 0;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
  }
  return canvas;
}

/**
 * Read the printed meter number from a photo via local OCR.
 * Returns '' when nothing plausible was read. Never throws.
 */
export interface MeterOcrResult {
  number: string;
  /** True when OCR saw meter-like signals (digits/keywords) at all. */
  hasMeterSignal: boolean;
}

export async function readMeterPhotoByOcr(file: File | Blob): Promise<MeterOcrResult> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { number: '', hasMeterSignal: false };
  }
  let signalText = '';
  try {
    const worker = await getWorker();
    let lastPsm = '';
    for (const attempt of OCR_ATTEMPTS) {
      try {
        if (attempt.psm !== lastPsm) {
          await worker.setParameters({
            tessedit_char_whitelist: '0123456789 SENOT',
            tessedit_pageseg_mode: attempt.psm,
            preserve_interword_spaces: '1',
          });
          lastPsm = attempt.psm;
        }
        const { data } = await worker.recognize(makeCanvas(bitmap, attempt));
        signalText += ` ${data.text}`;
        const found = extractMeterNumberFromOcrText(data.text);
        if (found) return { number: found, hasMeterSignal: true };
      } catch { /* next variant */ }
      // Yield so a 1,000-2,000 photo batch never freezes the UI.
      await new Promise((r) => setTimeout(r, 0));
    }
    const digits = signalText.replace(/\D/g, '').length;
    const keywords = /SEN|HYDRUS|DIEHL|TAWM|QC|PASSED|METER/i.test(signalText);
    return { number: '', hasMeterSignal: keywords || digits >= 8 };
  } catch {
    return { number: '', hasMeterSignal: false };
  } finally {
    bitmap.close?.();
    releaseMeterOcrWorker();
  }
}

/** Back-compat wrapper returning only the number. */
export async function readMeterNumberByOcr(file: File | Blob): Promise<string> {
  return (await readMeterPhotoByOcr(file)).number;
}
