/**
 * OCR for the meter number printed next to/under the barcode
 * (Youssef 2026-12-18, three meter models):
 *  - SEN01: segmented number under the barcode, often upside down
 *    ("8 SEN01 1085 0003" -> 10850003). SEN01 numbers start with
 *    "10" — a reading of the upside-down strip can come out reversed
 *    (5801...), so direction is validated against that rule.
 *  - HYDRUS/DIEHL: vertical number beside the barcode ("8857 9563").
 *  - WADDAD 280W-R (round casing): the 8-digit serial may be on the
 *    barcode/QC PASSED sticker ("9825 0649"); never treat the model
 *    text as part of the serial.
 *
 * 2026-12-18 field batch: 55 photos, 34 unread. Attempts were
 * widened a lot (more strips/quadrants around the barcode area,
 * larger upscales, adaptive threshold, inverted colours, sharpen,
 * median denoise, small-angle deskew, several PSM modes, smarter
 * candidate joining + OCR-confusion correction). Attempts are
 * tiered and stop at the first confident reading, so clear photos
 * still cost one pass and only stubborn ones pay for the variants.
 *
 * Local OCR and the existing server vision tier run concurrently. Their
 * readings are compared; a disagreement is shown for confirmation and
 * is never resolved by silently preferring either source. Keys remain server-side.
 */

import { normalizeMeterNumber } from './meterBarcode';
import { normalizeSaudiCoords } from './saudiCoords';
import { paddleOcrCanvas, paddleOcrError, paddleRecognizeOnly } from './paddleOcr';
import { vlmReadPhoto } from './vlmOcr';
import { readMeterWithGemini } from './geminiVisionClient';
import { enhanceCanvasInPlace } from './imageEnhance';

export interface MeterOcrCandidate {
  value: string;
  /** Higher = more trustworthy. >=90 confident, 60-89 plausible. */
  score: number;
}

/** Letters OCR commonly substitutes for digits inside a digit token. */
const DIGIT_CONFUSIONS: Record<string, string> = {
  O: '0', Q: '0', D: '0',
  I: '1', L: '1', '|': '1', '!': '1',
  Z: '2',
  S: '5',
  G: '6',
  T: '7',
  B: '8',
  A: '4',
};

/**
 * Correct a token that is mostly digits but contains look-alike
 * letters ("8857" / "95G3" -> "9563"). Returns null when the token
 * is not digit-like enough to trust the correction.
 */
function correctDigitToken(token: string): { digits: string; corrected: boolean } | null {
  if (!/^[0-9A-Z|!]+$/.test(token)) return null;
  const digitCount = (token.match(/\d/g) || []).length;
  if (digitCount === 0) return null;
  if (digitCount / token.length < 0.5) return null;
  let out = '';
  let corrected = false;
  for (const ch of token) {
    if (/\d/.test(ch)) { out += ch; continue; }
    const mapped = DIGIT_CONFUSIONS[ch];
    if (!mapped) return null;
    out += mapped;
    corrected = true;
  }
  return { digits: out, corrected };
}

function plausibleMeterValue(value: string): boolean {
  // Youssef's rule: a meter number is exactly 8 digits (7 here only
  // when a leading zero was stripped by normalization).
  if (value.length < 7 || value.length > 8) return false;
  if (/^20\d{6}$/.test(value)) return false; // date-like
  if (/^(\d)\1+$/.test(value)) return false; // 11111111
  if (value === '12345678' || value === '87654321') return false;
  return true;
}

/** Remove GPS text before looking for eight-digit meter candidates.
 * Photo stamps commonly contain signed coordinates; OCR may drop the
 * decimal marks and turn `+27.083107+41.814192` into two convincing
 * eight-digit runs. Keep any unrelated text on the same OCR line. */
function withoutGpsText(text: string): string {
  if (!extractGpsFromOcrText(text)) return text;
  let remaining = text
    // Signed/unsigned decimal GPS pairs, including an explicit `+`.
    .replace(/[+-]?\d{1,3}[.,]\d{4,7}\s*[,; ]\s*[+-]?\d{1,3}[.,]\d{4,7}/g, ' ')
    // Hemisphere stamps, e.g. 27,1327N 41,1424E.
    .replace(/\d{1,2}[.,]\d{3,7}\s*[NS]\D{0,4}\d{1,3}[.,]\d{3,7}\s*[EW]/g, ' ')
    // Punctuation-loss form, e.g. +27083107+41814192. Whitespace
    // handles OCR boxes that were split across line breaks.
    .replace(/[+-]\s*\d{2}\s*\d{4,7}\s*[+-]\s*\d{2}\s*\d{4,7}/g, ' ');
  // DMS stamps and any future coordinate form not covered above: only
  // discard the line(s) carrying a recognized GPS representation.
  if (remaining === text) {
    remaining = text.split(/\r?\n/).map((line) =>
      extractGpsFromOcrText(line) || /[°º].*[NSEW]/i.test(line) ? '' : line
    ).join('\n');
  }
  return remaining;
}

/**
 * Extract plausible meter numbers from raw OCR text, best first.
 * Accepts segmented groups ("1085 0003", "8857 9563", "108 500 03",
 * spaced single digits), contiguous 7-12 digit runs, and tokens with
 * corrected OCR confusions. Rejects coordinates (decimals), dates,
 * postal-style codes and short groups (55257, 3822...).
 */
export function extractMeterCandidatesFromOcrText(
  text: string | null | undefined
): MeterOcrCandidate[] {
  if (!text) return [];
  const clean = withoutGpsText(String(text)).toUpperCase();
  const byValue = new Map<string, number>();
  const push = (digits: string, score: number) => {
    if (digits.replace(/\D/g, '').length !== 8) return; // exactly 8 digits
    const value = normalizeMeterNumber(digits);
    if (!plausibleMeterValue(value)) return;
    if ((byValue.get(value) ?? 0) < score) byValue.set(value, score);
  };

  // SEN01 segmented pattern: SEN01 1085 0003 (a leading check digit
  // may precede it: "8 SEN01 1085 0003"). SEN01 numbers start with
  // "10"; if the strip was read upside down the segments can come
  // out reversed, so validate direction before accepting.
  const sen = clean.match(/SEN\s*[OQ0]?\s*1\D{0,5}(\d{4})\D{0,5}(\d{4})/);
  if (sen) {
    const forward = sen[1] + sen[2];
    const reversed = forward.split('').reverse().join('');
    if (forward.startsWith('10')) push(forward, 100);
    else if (reversed.startsWith('10')) push(reversed, 95);
    else push(forward, 80);
  }

  // Token stream: digit-like tokens with their separators, so
  // segment joining only combines neighbours separated by a single
  // space/dash (never across decimals, slashes or other text).
  interface Tok { digits: string; corrected: boolean; start: number; end: number }
  const toks: Tok[] = [];
  for (const m of clean.matchAll(/[0-9A-Z|!]+/g)) {
    const corrected = correctDigitToken(m[0]);
    if (!corrected) continue;
    // A token glued to a decimal point is a coordinate fragment.
    const before = clean[m.index! - 1] || '';
    const after = clean[m.index! + m[0].length] || '';
    if (before === '.' || after === '.') continue;
    toks.push({ ...corrected, start: m.index!, end: m.index! + m[0].length });
  }
  const adjacent = (a: Tok, b: Tok) => /^[\s-]{1,3}$/.test(clean.slice(a.end, b.start));

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    // Contiguous run inside one token.
    if (t.digits.length >= 7) {
      const base = t.digits.length === 8 ? 92 : t.digits.length <= 10 ? 70 : 55;
      push(t.digits, base - (t.corrected ? 12 : 0));
    }
    // Join 2-3 neighbouring segments totalling 7-10 digits.
    let joined = t.digits;
    let anyCorrected = t.corrected;
    for (let j = i + 1; j < Math.min(i + 3, toks.length); j++) {
      if (!adjacent(toks[j - 1], toks[j])) break;
      joined += toks[j].digits;
      anyCorrected = anyCorrected || toks[j].corrected;
      if (joined.length > 10) break;
      if (joined.length < 7) continue;
      const parts = j - i + 1;
      const evenSplit = parts === 2 && toks[i].digits.length === 4 && toks[j].digits.length === 4;
      let score = joined.length === 8 ? (evenSplit ? 94 : 84) : joined.length === 7 ? 62 : 66;
      if (anyCorrected) score -= 10;
      push(joined, score);
    }
    // Spaced single digits: "1 0 8 5 0 0 0 3".
    if (t.digits.length === 1) {
      let seq = t.digits;
      for (let j = i + 1; j < toks.length && toks[j].digits.length === 1 && adjacent(toks[j - 1], toks[j]); j++) {
        seq += toks[j].digits;
        if (seq.length === 8) { push(seq, 82); break; }
        if (seq.length > 8) break;
      }
    }
  }

  // SEN01 direction guard for plain segmented reads near the SEN
  // keyword: if the best candidate does not start with 10 but its
  // reversal does, the strip was read upside down.
  if (/SEN/.test(clean)) {
    for (const [value, score] of [...byValue.entries()]) {
      if (value.length === 8 && !value.startsWith('10')) {
        const reversed = value.split('').reverse().join('');
        if (reversed.startsWith('10')) {
          byValue.delete(value);
          push(reversed, Math.max(score - 5, 85));
        }
      }
    }
  }

  return [...byValue.entries()]
    .map(([value, score]) => ({ value, score }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Extract a plausible meter number from raw OCR text.
 * Back-compat single-value wrapper over the candidate extractor.
 */
export function extractMeterNumberFromOcrText(text: string | null | undefined): string {
  const best = extractMeterCandidatesFromOcrText(text)[0];
  return best && best.score >= 72 ? best.value : '';
}

type OcrWorker = {
  recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>;
  setParameters: (params: Record<string, string>) => Promise<unknown>;
  terminate: () => Promise<unknown>;
};

let workerPromise: Promise<OcrWorker> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let engineFailedAt = 0;
let engineError = '';

/** Why the OCR engine failed to load, for a clear user-facing note. */
export function meterOcrEngineError(): string {
  // Never silent: surface whichever engine failed (Paddle first,
  // Tesseract fallback) so the batch report names the real reason.
  return [paddleOcrError(), engineError].filter(Boolean).join(' · ');
}

const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timeout ${ms}ms`)), ms)),
  ]);

/**
 * Load the OCR engine robustly (Youssef 2026-12-18: it read NOTHING
 * in his browser and asked about every photo). Failure modes fixed:
 *  - relative 'ocr/' breaks depending on the page URL (SPA routes,
 *    AI Studio preview paths) -> try page-relative, then site-root.
 *  - createWorker could hang forever with no timeout -> 25s cap per
 *    attempt, then the next base, then a free CDN fallback.
 *  - a failed load was retried for EVERY photo (slow + memory) ->
 *    failure is cached 5 minutes; barcode/file-name still register
 *    automatically meanwhile, and the batch report says so plainly.
 */
async function getWorker(): Promise<OcrWorker> {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  if (!workerPromise) {
    if (Date.now() - engineFailedAt < 5 * 60_000) {
      throw new Error(engineError || 'OCR engine unavailable');
    }
    workerPromise = (async () => {
      const tesseract = await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js' as any);
      // The browser ESM bundle currently exposes only a default export;
      // tolerate a named export too for self-hosted builds.
      const createWorker = tesseract.createWorker ?? tesseract.default?.createWorker;
      if (typeof createWorker !== 'function') throw new Error('Tesseract createWorker unavailable');
      const bases: string[] = [];
      try { bases.push(new URL('ocr/', document.baseURI).href); } catch { /* ignore */ }
      try {
        const root = new URL('/ocr/', document.location.origin).href;
        if (!bases.includes(root)) bases.push(root);
      } catch { /* file:// etc. */ }
      // Native Windows/Android (file://): live-server copy as fallback.
      const liveBase = 'https://service-99999999999999999-171805764837.asia-southeast1.run.app/ocr/';
      if (!bases.includes(liveBase)) bases.push(liveBase);
      // Engine assets come from the free CDN (not bundled — keeps the
      // production build under AI Studio's 250MB limit); self-hosted
      // bases remain as fallback if a copy exists on the server.
      const attempts: Array<{ workerPath: string; corePath: string; langPath: string }> = [{
        workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
        corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
        langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      }, ...bases.map((base) => ({
        workerPath: `${base}worker.min.js`,
        corePath: base.replace(/\/$/, ''),
        langPath: base.replace(/\/$/, ''),
      }))];
      let lastError: unknown = null;
      for (const attempt of attempts) {
        try {
          const worker = await withTimeout(
            createWorker('eng', 1, { ...attempt, gzip: true } as any),
            25_000,
            'OCR engine load'
          );
          engineError = '';
          return worker as unknown as OcrWorker;
        } catch (err) {
          lastError = err;
        }
      }
      engineFailedAt = Date.now();
      engineError = `تعذّر تحميل محرك قراءة الأرقام من الصورة (${lastError instanceof Error ? lastError.message : 'خطأ غير معروف'}) — الاعتماد على الكود واسم الملف.`;
      throw lastError instanceof Error ? lastError : new Error(engineError);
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

export interface OcrAttempt {
  crop: { x: number; y: number; w: number; h: number } | null;
  /** May be fractional for small-angle deskew. */
  rotateDeg: number;
  scale: number;
  threshold: number | null;
  adaptive?: boolean;
  invert?: boolean;
  sharpen?: boolean;
  denoise?: boolean;
  dilate?: boolean;
  channel?: 'g';
  noStretch?: boolean;
  psm: string;
  /** digits-only whitelist for tight strips. */
  digitsOnly?: boolean;
}

/**
 * Attempts shaped by the three models, cheapest/most-likely first,
 * then widened tiers for stubborn field photos. Stops at the first
 * confident reading, so a clear photo costs one OCR pass.
 */
const OCR_ATTEMPTS: OcrAttempt[] = [
  // --- Tier A: proven on the three model photos ---
  { crop: null, rotateDeg: 0, scale: 1, threshold: null, psm: '11' },
  { crop: { x: 0.52, y: 0.28, w: 0.28, h: 0.34 }, rotateDeg: 90, scale: 3, threshold: 180, noStretch: true, psm: '11' },
  { crop: { x: 0.52, y: 0.24, w: 0.30, h: 0.40 }, rotateDeg: 90, scale: 3, threshold: 180, noStretch: true, psm: '11' },
  { crop: { x: 0.58, y: 0.84, w: 0.42, h: 0.13 }, rotateDeg: 180, scale: 4, threshold: null, psm: '7' },
  { crop: { x: 0.45, y: 0.78, w: 0.55, h: 0.22 }, rotateDeg: 180, scale: 3, threshold: 180, psm: '11' },
  // SEN01 vertical strip on the left edge beside the barcode
  // (Youssef's 10785052 sample: "8 SEN01 1078 5052" bottom-to-top),
  // and its mirror on the right edge. Tight crop excluding the
  // barcode itself reads far better than a wide one.
  { crop: { x: 0.12, y: 0.58, w: 0.12, h: 0.36 }, rotateDeg: 90, scale: 3, threshold: null, channel: 'g', psm: '7' },
  { crop: { x: 0.12, y: 0.58, w: 0.12, h: 0.36 }, rotateDeg: 90, scale: 3, threshold: null, dilate: true, psm: '7' },
  // Wider, shifted SEN01 strip validated during the 2026-12-21 local
  // photo calibration; the label position varies across enclosures.
  { crop: { x: 0.13, y: 0.40, w: 0.22, h: 0.32 }, rotateDeg: 90, scale: 3, threshold: null, psm: '7' },
  { crop: { x: 0.13, y: 0.40, w: 0.22, h: 0.32 }, rotateDeg: 270, scale: 3, threshold: null, psm: '7' },
  { crop: { x: 0.76, y: 0.58, w: 0.12, h: 0.36 }, rotateDeg: 270, scale: 3, threshold: null, channel: 'g', psm: '7' },
  { crop: { x: 0.12, y: 0.06, w: 0.12, h: 0.36 }, rotateDeg: 90, scale: 3, threshold: null, psm: '7' },
  { crop: { x: 0.76, y: 0.06, w: 0.12, h: 0.36 }, rotateDeg: 270, scale: 3, threshold: null, psm: '7' },
  // --- Tier B: other orientations and halves ---
  { crop: null, rotateDeg: 90, scale: 1, threshold: null, psm: '11' },
  { crop: null, rotateDeg: 270, scale: 1, threshold: null, psm: '11' },
  { crop: null, rotateDeg: 180, scale: 1, threshold: null, psm: '11' },
  { crop: { x: 0, y: 0.55, w: 1, h: 0.45 }, rotateDeg: 0, scale: 2, threshold: null, psm: '11' },
  { crop: { x: 0, y: 0, w: 1, h: 0.45 }, rotateDeg: 0, scale: 2, threshold: null, psm: '11' },
  { crop: { x: 0.15, y: 0.15, w: 0.7, h: 0.7 }, rotateDeg: 0, scale: 2, threshold: null, psm: '11' },
  { crop: null, rotateDeg: 0, scale: 1.5, threshold: 180, psm: '11' },
  // --- Tier C: strips around the barcode on every side, both
  // reading directions, digits-only single-line mode ---
  { crop: { x: 0.4, y: 0.15, w: 0.45, h: 0.55 }, rotateDeg: 90, scale: 3, threshold: null, adaptive: true, psm: '7', digitsOnly: true },
  { crop: { x: 0.4, y: 0.15, w: 0.45, h: 0.55 }, rotateDeg: 270, scale: 3, threshold: null, adaptive: true, psm: '11' },
  { crop: { x: 0.05, y: 0.15, w: 0.4, h: 0.55 }, rotateDeg: 90, scale: 3, threshold: 170, psm: '11' },
  { crop: { x: 0.05, y: 0.15, w: 0.4, h: 0.55 }, rotateDeg: 270, scale: 3, threshold: null, adaptive: true, psm: '7', digitsOnly: true },
  { crop: { x: 0.1, y: 0.72, w: 0.85, h: 0.26 }, rotateDeg: 0, scale: 3, threshold: null, adaptive: true, psm: '7', digitsOnly: true },
  { crop: { x: 0.1, y: 0.72, w: 0.85, h: 0.26 }, rotateDeg: 180, scale: 3, threshold: null, adaptive: true, psm: '7', digitsOnly: true },
  { crop: { x: 0.1, y: 0.02, w: 0.85, h: 0.26 }, rotateDeg: 0, scale: 3, threshold: 170, psm: '11' },
  { crop: { x: 0.1, y: 0.02, w: 0.85, h: 0.26 }, rotateDeg: 180, scale: 3, threshold: null, adaptive: true, psm: '7', digitsOnly: true },
  // Quadrants enlarged (meter off-centre in frame).
  { crop: { x: 0.45, y: 0.45, w: 0.55, h: 0.55 }, rotateDeg: 0, scale: 2.5, threshold: null, psm: '11' },
  { crop: { x: 0, y: 0.45, w: 0.55, h: 0.55 }, rotateDeg: 0, scale: 2.5, threshold: null, psm: '11' },
  { crop: { x: 0.45, y: 0, w: 0.55, h: 0.55 }, rotateDeg: 0, scale: 2.5, threshold: null, psm: '11' },
  { crop: { x: 0, y: 0, w: 0.55, h: 0.55 }, rotateDeg: 0, scale: 2.5, threshold: null, psm: '11' },
  // --- Tier D: processing variants for poor light / glare / blur ---
  { crop: null, rotateDeg: 0, scale: 1.5, threshold: null, adaptive: true, psm: '11' },
  { crop: null, rotateDeg: 0, scale: 1.5, threshold: 170, invert: true, psm: '11' },
  { crop: null, rotateDeg: 0, scale: 1.5, threshold: null, sharpen: true, denoise: true, psm: '6' },
  { crop: { x: 0, y: 0.4, w: 1, h: 0.6 }, rotateDeg: 4, scale: 2, threshold: null, adaptive: true, psm: '11' },
  { crop: { x: 0, y: 0.4, w: 1, h: 0.6 }, rotateDeg: -4, scale: 2, threshold: null, adaptive: true, psm: '11' },
  { crop: { x: 0.35, y: 0.1, w: 0.55, h: 0.65 }, rotateDeg: 266, scale: 3, threshold: null, sharpen: true, psm: '11' },
  { crop: { x: 0.35, y: 0.1, w: 0.55, h: 0.65 }, rotateDeg: 94, scale: 3, threshold: null, sharpen: true, psm: '11' },
  { crop: null, rotateDeg: 90, scale: 1.5, threshold: null, adaptive: true, psm: '4' },
  { crop: null, rotateDeg: 270, scale: 1.5, threshold: null, adaptive: true, psm: '4' },
  { crop: { x: 0.05, y: 0.6, w: 0.9, h: 0.38 }, rotateDeg: 180, scale: 3, threshold: null, sharpen: true, denoise: true, psm: '13', digitsOnly: true },
  { crop: { x: 0.05, y: 0.6, w: 0.9, h: 0.38 }, rotateDeg: 0, scale: 3, threshold: null, sharpen: true, denoise: true, psm: '13', digitsOnly: true },
];

/** Plain grayscale, no contrast stretch (proven HYDRUS threshold). */
function grayscaleRaw(d: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(d.length / 4);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    gray[p] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
  }
  return gray;
}

/** Grayscale + percentile contrast stretch, in place. */
function grayscaleStretch(d: Uint8ClampedArray, channel?: 'g'): Uint8Array {
  const n = d.length / 4;
  const gray = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const v = channel === 'g' ? d[i + 1] : (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
    gray[p] = v;
    hist[v]++;
  }
  let lo = 0, hi = 255, acc = 0;
  const cut = n * 0.01;
  while (lo < 255 && acc + hist[lo] < cut) acc += hist[lo++];
  acc = 0;
  while (hi > lo && acc + hist[hi] < cut) acc += hist[hi--];
  if (hi > lo + 10) {
    const f = 255 / (hi - lo);
    for (let p = 0; p < n; p++) {
      const v = (gray[p] - lo) * f;
      gray[p] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  return gray;
}

function median3(gray: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(gray);
  const win = new Uint8Array(9);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let k = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) win[k++] = gray[(y + dy) * w + x + dx];
      const sorted = [...win].sort((a, b) => a - b);
      out[y * w + x] = sorted[4];
    }
  }
  return out;
}

/** Thicken dark strokes (min-filter) for faint printed numbers. */
function dilateDark(gray: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(gray);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      out[i] = Math.min(gray[i], gray[i - 1], gray[i + 1], gray[i - w], gray[i + w]);
    }
  }
  return out;
}

function sharpen(gray: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(gray);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = gray[i] * 5 - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      out[i] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  return out;
}

/** Local-mean adaptive threshold via integral image. */
function adaptiveThreshold(gray: Uint8Array, w: number, h: number): Uint8Array {
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += gray[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum;
    }
  }
  const out = new Uint8Array(gray.length);
  const r = Math.max(8, Math.round(Math.min(w, h) / 24));
  const C = 12;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum =
        integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] -
        integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      out[y * w + x] = gray[y * w + x] < mean - C ? 0 : 255;
    }
  }
  return out;
}

function makeCanvas(bitmap: ImageBitmap, attempt: OcrAttempt): HTMLCanvasElement {
  const sx = attempt.crop ? bitmap.width * attempt.crop.x : 0;
  const sy = attempt.crop ? bitmap.height * attempt.crop.y : 0;
  const sw = attempt.crop ? bitmap.width * attempt.crop.w : bitmap.width;
  const sh = attempt.crop ? bitmap.height * attempt.crop.h : bitmap.height;
  // Upscale small crops so digits are big enough for OCR, but cap the
  // canvas so a huge photo never makes a pass crawl.
  const MAX_SIDE = 2000;
  let scale = attempt.scale;
  const longest = Math.max(sw, sh) * scale;
  if (longest > MAX_SIDE) scale *= MAX_SIDE / longest;
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const rad = (attempt.rotateDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(dw * cos + dh * sin));
  canvas.height = Math.max(1, Math.round(dw * sin + dh * cos));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(bitmap, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let gray = attempt.noStretch ? grayscaleRaw(img.data) : grayscaleStretch(img.data, attempt.channel);
  if (attempt.denoise) gray = median3(gray, canvas.width, canvas.height);
  if (attempt.dilate) gray = dilateDark(gray, canvas.width, canvas.height);
  if (attempt.sharpen) gray = sharpen(gray, canvas.width, canvas.height);
  if (attempt.adaptive) {
    gray = adaptiveThreshold(gray, canvas.width, canvas.height);
  } else if (attempt.threshold !== null) {
    for (let p = 0; p < gray.length; p++) gray[p] = gray[p] > attempt.threshold ? 255 : 0;
  }
  const d = img.data;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const v = attempt.invert ? 255 - gray[p] : gray[p];
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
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
  /** Rival readings when the number stayed uncertain (e.g. last
   * digit read 7/9/5 across variants) — offered for confirmation
   * instead of silently registering a possibly wrong number. */
  candidates?: string[];
  /** GPS coordinates stamped on the photo, when read. Proposal only:
   * never applied without Youssef's explicit confirmation. */
  gps?: { lat: number; lng: number; corrected?: boolean } | null;
  /** Visible source comparison; conflicting values are never auto-picked. */
  comparison?: {
    localCandidates: string[];
    cloudCandidate: string | null;
    outcome: 'agree' | 'conflict' | 'local-ambiguous' | 'local-only' | 'cloud-only' | 'unreadable';
  };
}

/**
 * Parse GPS coordinates stamped on a meter photo, in any corner:
 * "27,1327N 41,1424E", "27.1327, 41.1424", "27.1327N 41.1424E".
 * Returns null when nothing coordinate-like is present. Ranges are
 * sanity-checked so times/dates/model codes never parse as GPS.
 */
export function extractGpsFromOcrText(
  text: string | null | undefined
): { lat: number; lng: number; corrected?: boolean } | null {
  if (!text) return null;
  const clean = String(text)
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٫]/g, '.')
    .replace(/[،]/g, ',')
    .toUpperCase()
    .replace(/[OQ]/g, '0');
  const num = (raw: string) => Number(raw.replace(',', '.'));
  // DMS stamps such as 27° 8' 47.281" N, 41° 7' 40.429" E.
  // Parse by hemisphere rather than assuming latitude is printed first.
  const dms = [...clean.matchAll(/(\d{1,3})\s*[°º]\s*(\d{1,2})\s*['′’`]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″”])?\s*([NSEW])/g)];
  let dmsLat: number | null = null;
  let dmsLng: number | null = null;
  for (const match of dms) {
    const degrees = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = num(match[3]);
    if (minutes >= 60 || seconds >= 60) continue;
    let decimal = degrees + minutes / 60 + seconds / 3600;
    if (match[4] === 'S' || match[4] === 'W') decimal = -decimal;
    if (match[4] === 'N' || match[4] === 'S') dmsLat = decimal;
    else dmsLng = decimal;
  }
  if (
    dmsLat !== null && dmsLng !== null &&
    Math.abs(dmsLat) <= 90 && Math.abs(dmsLng) <= 180 &&
    dmsLat !== 0 && dmsLng !== 0
  ) {
    const n = normalizeSaudiCoords(dmsLat, dmsLng);
    return { lat: n.lat, lng: n.lng, ...(n.corrected ? { corrected: true } : {}) };
  }
  // Some OCR passes lose both decimal points and commas but preserve
  // the signs: +27083107+41814192 means +27.083107,+41.814192.
  // Two degree digits are appropriate for the Saudi GPS stamps handled
  // here; require a plausible Saudi pair to avoid treating arbitrary
  // signed serials as coordinates.
  const compact = clean.match(/([+-])\s*(\d{2})\s*(\d{4,7})\s*([+-])\s*(\d{2})\s*(\d{4,7})/);
  if (compact) {
    const signed = (sign: string, degrees: string, fraction: string) =>
      (sign === '-' ? -1 : 1) * Number(`${degrees}.${fraction}`);
    const rawLat = signed(compact[1], compact[2], compact[3]);
    const rawLng = signed(compact[4], compact[5], compact[6]);
    const n = normalizeSaudiCoords(rawLat, rawLng);
    if (n.insideSaudi) {
      return { lat: n.lat, lng: n.lng, ...(n.corrected ? { corrected: true } : {}) };
    }
  }
  // Hemisphere form: 27,1327N 41,1424E (also S/W with sign flip).
  const hemi = clean.match(
    /(\d{1,2}[.,]\d{3,7})\s*([NS])\D{0,4}(\d{1,3}[.,]\d{3,7})\s*([EW])/
  );
  if (hemi) {
    let lat = num(hemi[1]); let lng = num(hemi[3]);
    if (hemi[2] === 'S') lat = -lat;
    if (hemi[4] === 'W') lng = -lng;
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && lat !== 0 && lng !== 0) {
      const n = normalizeSaudiCoords(lat, lng);
      return { lat: n.lat, lng: n.lng, ...(n.corrected ? { corrected: true } : {}) };
    }
  }
  // Plain decimal pair: 27.1327, 41.1424 — require 4+ decimals so
  // readings/times never qualify, and lat/lng plausible for land.
  const pair = clean.match(/([+-]?\d{1,2}\.\d{4,7})\s*[,; ]\s*([+-]?\d{1,3}\.\d{4,7})/);
  if (pair) {
    const lat = Number(pair[1]); const lng = Number(pair[2]);
    if (Math.abs(lat) > 0.5 && Math.abs(lat) <= 90 && Math.abs(lng) > 0.5 && Math.abs(lng) <= 180) {
      // Stamp may print lng first: outside Saudi + swap inside =
      // reversed pair, corrected before it is proposed to Youssef.
      const n = normalizeSaudiCoords(lat, lng);
      return { lat: n.lat, lng: n.lng, ...(n.corrected ? { corrected: true } : {}) };
    }
  }
  return null;
}

/** Colour canvas variant for PaddleOCR (it wants the real photo,
 * not Tesseract's grayscale/threshold processing). */
export function colorCanvas(
  bitmap: ImageBitmap,
  crop: { x: number; y: number; w: number; h: number } | null,
  rotateDeg: number,
  scale: number,
  enhance = false
): HTMLCanvasElement {
  const sx = crop ? bitmap.width * crop.x : 0;
  const sy = crop ? bitmap.height * crop.y : 0;
  const sw = crop ? bitmap.width * crop.w : bitmap.width;
  const sh = crop ? bitmap.height * crop.h : bitmap.height;
  const MAX_SIDE = 2000;
  let s = scale;
  if (Math.max(sw, sh) * s > MAX_SIDE) s *= MAX_SIDE / (Math.max(sw, sh) * s);
  const dw = Math.max(1, Math.round(sw * s));
  const dh = Math.max(1, Math.round(sh * s));
  const rad = (rotateDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(dw * cos + dh * sin));
  canvas.height = Math.max(1, Math.round(dw * sin + dh * cos));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(bitmap, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  // نسخة محسّنة تلقائيًا (إضاءة/تباين/حدّة) للصور الصعبة بدل التنبيه عليها
  if (enhance) enhanceCanvasInPlace(canvas);
  return canvas;
}

/**
 * PaddleOCR first pass (2026-12-18 radical fix): proven recipe on
 * Youssef's samples — full frame, right-centre rotated 90° (HYDRUS
 * vertical number), bottom strip 180°/90°/270° enlarged (SEN01).
 * Stops at the first confident 8-digit reading; GPS comes free
 * from the full-frame text. Returns null to fall through to the
 * Tesseract tiers when nothing confident was read.
 */
async function paddleMeterPass(bitmap: ImageBitmap): Promise<MeterOcrResult | null> {
  const variants: Array<{ crop: { x: number; y: number; w: number; h: number } | null; rot: number; scale: number; enhance?: boolean }> = [
    { crop: null, rot: 0, scale: 1 },
    // الصورة الصعبة تتحسّن بنفسها وتتقرأ تاني قبل أي سؤال ليوسف
    { crop: null, rot: 0, scale: 1, enhance: true },
    // Shifted/wider SEN01 label strip: empirically recovered a serial
    // missed by the original narrow, fixed-position crops.
    { crop: { x: 0.13, y: 0.40, w: 0.22, h: 0.32 }, rot: 90, scale: 3 },
    { crop: { x: 0.13, y: 0.40, w: 0.22, h: 0.32 }, rot: 90, scale: 3, enhance: true },
    { crop: { x: 0.13, y: 0.40, w: 0.22, h: 0.32 }, rot: 270, scale: 3 },
    { crop: { x: 0.08, y: 0.40, w: 0.30, h: 0.36 }, rot: 90, scale: 3, enhance: true },
    { crop: { x: 0.45, y: 0.15, w: 0.5, h: 0.6 }, rot: 90, scale: 2 },
    { crop: { x: 0.45, y: 0.15, w: 0.5, h: 0.6 }, rot: 90, scale: 2, enhance: true },
    { crop: { x: 0, y: 0.6, w: 1, h: 0.4 }, rot: 180, scale: 2 },
    { crop: { x: 0, y: 0.6, w: 1, h: 0.4 }, rot: 180, scale: 2, enhance: true },
    { crop: { x: 0, y: 0.6, w: 1, h: 0.4 }, rot: 90, scale: 2 },
    { crop: { x: 0, y: 0.6, w: 1, h: 0.4 }, rot: 270, scale: 2 },
    { crop: { x: 0.3, y: 0.1, w: 0.7, h: 0.7 }, rot: 90, scale: 2 },
    // Quadrant tier: recovered 3 of the 4 failures in the 139-photo
    // batch measurement (meter off-centre / small in frame).
    { crop: { x: 0, y: 0, w: 0.6, h: 0.6 }, rot: 0, scale: 2 },
    { crop: { x: 0.4, y: 0, w: 0.6, h: 0.6 }, rot: 0, scale: 2 },
    { crop: { x: 0, y: 0.4, w: 0.6, h: 0.6 }, rot: 0, scale: 2 },
    { crop: { x: 0.4, y: 0.4, w: 0.6, h: 0.6 }, rot: 0, scale: 2 },
    { crop: { x: 0, y: 0, w: 0.5, h: 1 }, rot: 0, scale: 2 },
    { crop: { x: 0.5, y: 0, w: 0.5, h: 1 }, rot: 0, scale: 2 },
  ];
  let allText = '';
  const votes = new Map<string, { count: number; best: number }>();
  const passStarted = Date.now();
  for (const v of variants) {
    // Single-threaded WASM (no cross-origin isolation on the host)
    // makes 12 det+rec variants slow; cap the pass so one photo
    // cannot stall a batch, keeping whatever votes already landed.
    if (votes.size > 0 && Date.now() - passStarted > 25_000) break;
    const lines = await paddleOcrCanvas(colorCanvas(bitmap, v.crop, v.rot, v.scale, v.enhance));
    if (lines.length === 0 && v.crop === null && paddleOcrError()) {
      // Engine unavailable/failed: do not burn time on variants;
      // Tesseract + barcode + file name remain, error is reported.
      return null;
    }
    for (const line of lines) {
      allText += ` ${line.text}`;
      for (const cand of extractMeterCandidatesFromOcrText(line.text)) {
        const score = Math.min(100, cand.score + (line.score >= 0.95 ? 6 : 0));
        const cur = votes.get(cand.value) ?? { count: 0, best: 0 };
        cur.count++;
        cur.best = Math.max(cur.best, score);
        votes.set(cand.value, cur);
        if (score >= 96) {
          return { number: cand.value, hasMeterSignal: true, gps: extractGpsFromOcrText(allText) };
        }
      }
    }
    await new Promise((r) => setTimeout(r, 0));
  }
  const ranked = [...votes.entries()]
    .map(([value, v]) => ({ value, ...v }))
    .sort((a, b) => b.count - a.count || b.best - a.best);
  const gps = extractGpsFromOcrText(allText);
  if (ranked[0] && ranked[0].count >= 2 && ranked[0].best >= 84) {
    const rival = ranked.find((r) =>
      r.value !== ranked[0].value &&
      [...r.value].filter((ch, i) => ch !== ranked[0].value[i]).length === 1 &&
      r.count >= ranked[0].count);
    if (!rival) return { number: ranked[0].value, hasMeterSignal: true, gps };
  }
  if (ranked.length > 0 || /SEN|HYDRUS|DIEHL|QC|PASSED/i.test(allText)) {
    return {
      number: '', hasMeterSignal: true, gps,
      candidates: ranked.slice(0, 4).map((r) => r.value),
    };
  }
  return null;
}

const CONFIDENT_SCORE = 90;
const PLAUSIBLE_SCORE = 72;
/** Per-photo ceiling so one stubborn photo cannot stall a batch. */
const PHOTO_TIME_BUDGET_MS = 45_000;

async function readMeterPhotoLocally(file: File | Blob): Promise<MeterOcrResult> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { number: '', hasMeterSignal: false };
  }
  let signalText = '';
  let paddleCandidates: string[] = [];
  const votes = new Map<string, { count: number; best: number }>();
  const started = Date.now();
  try {
    // PaddleOCR first (radical accuracy fix); Tesseract tiers below
    // remain the fallback when Paddle is unavailable or unsure.
    const paddle = await paddleMeterPass(bitmap).catch(() => null);
    if (paddle?.number) return paddle;
    paddleCandidates = paddle?.candidates ?? [];
    const confidentLocalResult = (value: string, gps?: MeterOcrResult['gps']): MeterOcrResult => {
      const candidates = [...new Set([value, ...paddleCandidates])];
      return candidates.length > 1
        ? { number: '', hasMeterSignal: true, gps, candidates }
        : { number: value, hasMeterSignal: true, gps };
    };
    const worker = await getWorker();
    let lastParams = '';
    for (let idx = 0; idx < OCR_ATTEMPTS.length; idx++) {
      const attempt = OCR_ATTEMPTS[idx];
      if (idx > 0 && Date.now() - started > PHOTO_TIME_BUDGET_MS) break;
      // No digits and no keywords after the generic tiers: this is
      // almost certainly not a meter photo — stop early so bulk
      // batches stay fast and the photo lands in the excluded list.
      if (idx === 17) {
        const digits = signalText.replace(/\D/g, '').length;
        if (digits < 4 && !/SEN|HYDRUS|DIEHL|TAWM|QC|PASSED|METER/i.test(signalText)) break;
      }
      try {
        const paramsKey = `${attempt.psm}|${attempt.digitsOnly ? 'd' : 'a'}`;
        if (paramsKey !== lastParams) {
          await worker.setParameters({
            tessedit_char_whitelist: attempt.digitsOnly
              ? '0123456789 -'
              : '0123456789 SENOT',
            tessedit_pageseg_mode: attempt.psm,
            preserve_interword_spaces: '1',
          });
          lastParams = paramsKey;
        }
        const { data } = await worker.recognize(makeCanvas(bitmap, attempt));
        signalText += ` ${data.text}`;
        for (const cand of extractMeterCandidatesFromOcrText(data.text)) {
          const v = votes.get(cand.value) ?? { count: 0, best: 0 };
          v.count++;
          v.best = Math.max(v.best, cand.score);
          votes.set(cand.value, v);
          // Confident single reading, or the same plausible reading
          // seen twice from different variants: accept immediately.
          if (cand.score >= CONFIDENT_SCORE) {
            return confidentLocalResult(cand.value, extractGpsFromOcrText(signalText));
          }
          if (cand.score >= PLAUSIBLE_SCORE && v.count >= 2) {
            return confidentLocalResult(cand.value, extractGpsFromOcrText(signalText));
          }
        }
      } catch { /* next variant */ }
      // Yield so a 1,000-2,000 photo batch never freezes the UI.
      await new Promise((r) => setTimeout(r, 0));
    }
    // Nothing confident: accept the best plausible candidate that
    // was seen at least twice, else a single strong-plausible one.
    let best: { value: string; count: number; best: number } | null = null;
    for (const [value, v] of votes) {
      if (!best || v.count > best.count || (v.count === best.count && v.best > best.best)) {
        best = { value, ...v };
      }
    }
    const ranked = [...votes.entries()]
      .map(([value, v]) => ({ value, ...v }))
      .sort((a, b) => b.count - a.count || b.best - a.best);
    const gps = extractGpsFromOcrText(signalText);
    if (best && ((best.count >= 2 && best.best >= 62) || best.best >= 84)) {
      // A near-identical rival (one digit different) seen almost as
      // often means a digit is genuinely uncertain — e.g. SEN01
      // 1078505x read as ...57/...59/...50. Do not register a guess:
      // hand the rivals up for confirmation (file name / customer
      // match usually settles it instantly).
      const rival = ranked.find((r) =>
        r.value !== best!.value &&
        r.value.length === best!.value.length &&
        [...r.value].filter((ch, i) => ch !== best!.value[i]).length === 1 &&
        r.count >= best!.count - 1 && r.count >= 2);
      if (rival) {
        return {
          number: '', hasMeterSignal: true, gps,
          candidates: [...new Set([...ranked.slice(0, 4).map((r) => r.value), ...paddleCandidates])],
        };
      }
      return confidentLocalResult(best.value, gps);
    }
    const digits = signalText.replace(/\D/g, '').length;
    const keywords = /SEN|HYDRUS|DIEHL|TAWM|QC|PASSED|METER/i.test(signalText);
    const candidates = [...new Set([...ranked.slice(0, 4).map((r) => r.value), ...paddleCandidates])];
    // Last resort: light on-device vision model. Its answer is a
    // candidate for Youssef to confirm, never auto-registered —
    // a VLM can hallucinate a plausible digit.
    const vlm = await vlmReadPhoto(file, 'meter').catch(() => null);
    if (vlm && !candidates.includes(vlm)) candidates.unshift(vlm);
    return { number: '', hasMeterSignal: keywords || digits >= 8 || votes.size > 0 || Boolean(vlm) || candidates.length > 0, gps, candidates };
  } catch {
    const vlm = await vlmReadPhoto(file, 'meter').catch(() => null);
    const cands = [...new Set([...paddleCandidates, ...votes.keys(), ...(vlm ? [vlm] : [])])];
    return cands.length
      ? { number: '', hasMeterSignal: true, candidates: cands, gps: extractGpsFromOcrText(signalText) }
      : { number: '', hasMeterSignal: false };
  } finally {
    bitmap.close?.();
    releaseMeterOcrWorker();
  }
}

/**
 * Compare independent local and cloud readings. Local high-confidence
 * results and clear cloud-only results retain the existing fallback
 * behavior; any conflicting value is returned only as a candidate.
 */
export function reconcileMeterOcrSources(
  local: MeterOcrResult | null,
  cloud: Awaited<ReturnType<typeof readMeterWithGemini>>,
): MeterOcrResult {
  const validMeter = (value: unknown): value is string => /^\d{8}$/.test(String(value ?? ''));
  const localCandidates = [...new Set([
    ...(local?.number && validMeter(local.number) ? [local.number] : []),
    ...(local?.candidates ?? []).filter(validMeter),
  ])];
  const cloudCandidate = cloud?.meterNumber && validMeter(cloud.meterNumber) ? cloud.meterNumber : null;
  const values = [...new Set([...localCandidates, ...(cloudCandidate ? [cloudCandidate] : [])])];
  const localHasValue = localCandidates.length > 0;
  const cloudHasValue = Boolean(cloudCandidate);
  const outcome: NonNullable<MeterOcrResult['comparison']>['outcome'] =
    values.length > 1 ? (cloudHasValue ? 'conflict' : 'local-ambiguous')
      : localHasValue && cloudHasValue ? 'agree'
        : localCandidates.length > 1 ? 'local-ambiguous'
          : localHasValue ? 'local-only'
            : cloudHasValue ? 'cloud-only' : 'unreadable';

  const cloudIsClear = Boolean(cloudCandidate && cloud?.isClear && cloud.confidence >= 0.8);
  let number = '';
  if (values.length === 1) {
    const value = values[0];
    if (local?.number === value) number = value;
    else if (cloudCandidate === value && cloudIsClear && (localCandidates.length === 0 || localCandidates.length === 1)) number = value;
  }
  const gps = local?.gps ?? (cloud?.latitude != null && cloud.longitude != null
    ? { lat: cloud.latitude, lng: cloud.longitude }
    : undefined);
  return {
    number,
    hasMeterSignal: Boolean(local?.hasMeterSignal || localHasValue || cloudHasValue),
    ...(gps ? { gps } : {}),
    ...(!number && values.length ? { candidates: values } : {}),
    comparison: { localCandidates, cloudCandidate, outcome },
  };
}

type LocalMeterReader = (file: File | Blob) => Promise<MeterOcrResult | null>;
type CloudMeterReader = typeof readMeterWithGemini;

/** Local OCR is the default; cloud comparison is opt-in per photo. */
export async function runMeterOcrComparators(
  file: File | Blob,
  localReader: LocalMeterReader = readMeterPhotoLocally,
  cloudReader: CloudMeterReader | null = null,
): Promise<MeterOcrResult> {
  const localPromise = Promise.resolve().then(() => localReader(file)).catch(() => null);
  const cloudPromise = cloudReader
    ? Promise.resolve().then(() => cloudReader(file)).catch(() => null)
    : Promise.resolve(null);
  const [local, cloud] = await Promise.all([localPromise, cloudPromise]);
  return reconcileMeterOcrSources(local, cloud);
}

export async function readMeterPhotoByOcr(
  file: File | Blob,
  options: { allowCloud?: boolean } = {},
): Promise<MeterOcrResult> {
  const cloudReader = options.allowCloud
    ? (photo: File | Blob) => readMeterWithGemini(photo, { approved: true })
    : null;
  return runMeterOcrComparators(file, readMeterPhotoLocally, cloudReader);
}

/** Back-compat wrapper returning only the number. */
export async function readMeterNumberByOcr(file: File | Blob): Promise<string> {
  return (await readMeterPhotoByOcr(file)).number;
}

/**
 * Read GPS coordinates stamped in any corner of the photo. Scans the
 * top and bottom bands (covering all four corners) at enlarged scale
 * with a coordinate whitelist. Proposal only — the caller must ask
 * Youssef before replacing any stored coordinate, and a manual
 * coordinate stays protected until he approves.
 */
export async function readPhotoGps(
  file: File | Blob
): Promise<{ lat: number; lng: number; corrected?: boolean } | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const bands: OcrAttempt[] = [
    { crop: { x: 0, y: 0, w: 1, h: 0.28 }, rotateDeg: 0, scale: 2, threshold: null, psm: '11' },
    { crop: { x: 0, y: 0.72, w: 1, h: 0.28 }, rotateDeg: 0, scale: 2, threshold: null, psm: '11' },
    { crop: { x: 0, y: 0, w: 0.55, h: 0.3 }, rotateDeg: 0, scale: 2.5, threshold: null, invert: true, psm: '11' },
    { crop: { x: 0.45, y: 0, w: 0.55, h: 0.3 }, rotateDeg: 0, scale: 2.5, threshold: null, invert: true, psm: '11' },
    { crop: { x: 0, y: 0.7, w: 0.55, h: 0.3 }, rotateDeg: 0, scale: 2.5, threshold: null, invert: true, psm: '11' },
    { crop: { x: 0.45, y: 0.7, w: 0.55, h: 0.3 }, rotateDeg: 0, scale: 2.5, threshold: null, invert: true, psm: '11' },
  ];
  try {
    // PaddleOCR reads GPS stamps exactly on every sample photo.
    const paddleLines = await paddleOcrCanvas(colorCanvas(bitmap, null, 0, 1));
    const paddleGps = extractGpsFromOcrText(paddleLines.map((l) => l.text).join(' '));
    if (paddleGps) return paddleGps;
    const enhancedLines = await paddleOcrCanvas(colorCanvas(bitmap, null, 0, 1, true));
    const enhancedGps = extractGpsFromOcrText(enhancedLines.map((l) => l.text).join(' '));
    if (enhancedGps) return enhancedGps;
    const worker = await getWorker();
    await worker.setParameters({
      tessedit_char_whitelist: '0123456789.,NSEW ',
      tessedit_pageseg_mode: '11',
      preserve_interword_spaces: '1',
    });
    for (const band of bands) {
      try {
        const { data } = await worker.recognize(makeCanvas(bitmap, band));
        const gps = extractGpsFromOcrText(data.text);
        if (gps) return gps;
      } catch { /* next band */ }
      await new Promise((r) => setTimeout(r, 0));
    }
    return null;
  } catch {
    return null;
  } finally {
    bitmap.close?.();
    releaseMeterOcrWorker();
  }
}

/**
 * Generic local OCR over caller-shaped variants (flowmeter display
 * reading reuses the same self-hosted engine). Returns the raw text
 * of each variant that ran; never throws, [] when engine/photo fail.
 */
export async function ocrPhotoTexts(
  file: File | Blob,
  attempts: OcrAttempt[],
  whitelist: string
): Promise<string[]> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return [];
  }
  const texts: string[] = [];
  try {
    // PaddleOCR texts first (full frame + centre crop enlarged +
    // rec-only tight display band for seven-segment LCDs), then
    // the caller's Tesseract variants as fallback.
    const paddleVariants = [
      colorCanvas(bitmap, null, 0, 1),
      colorCanvas(bitmap, null, 0, 1, true),
      colorCanvas(bitmap, { x: 0.05, y: 0.05, w: 0.9, h: 0.5 }, 0, 2),
      colorCanvas(bitmap, { x: 0.05, y: 0.05, w: 0.9, h: 0.5 }, 0, 2, true),
      colorCanvas(bitmap, { x: 0, y: 0.2, w: 1, h: 0.45 }, 0, 2),
      // Upside-down display photos (recovered 0000894, 0012101).
      colorCanvas(bitmap, { x: 0, y: 0.05, w: 1, h: 0.55 }, 180, 2),
    ];
    for (const canvas of paddleVariants) {
      const lines = await paddleOcrCanvas(canvas);
      if (lines.length) texts.push(lines.map((l) => l.text).join('\n'));
    }
    const recOnly = await paddleRecognizeOnly(
      colorCanvas(bitmap, { x: 0.1, y: 0.34, w: 0.72, h: 0.13 }, 0, 2, true)
    );
    if (recOnly) texts.push(recOnly.text);
    const worker = await getWorker();
    let lastPsm = '';
    for (const attempt of attempts) {
      try {
        if (attempt.psm !== lastPsm) {
          await worker.setParameters({
            tessedit_char_whitelist: whitelist,
            tessedit_pageseg_mode: attempt.psm,
            preserve_interword_spaces: '1',
          });
          lastPsm = attempt.psm;
        }
        const { data } = await worker.recognize(makeCanvas(bitmap, attempt));
        if (data.text?.trim()) texts.push(data.text);
      } catch { /* next variant */ }
      await new Promise((r) => setTimeout(r, 0));
    }
    return texts;
  } catch {
    return texts;
  } finally {
    bitmap.close?.();
    releaseMeterOcrWorker();
  }
}
