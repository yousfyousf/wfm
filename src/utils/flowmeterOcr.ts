/**
 * قراءة قراءة الفلوميتر من صورته محليًا (يوسف 2026-12-18 06:19):
 * عند إرفاق الصورة يقرأ البرنامج القراءة ويعبّي حقل «بعد» تلقائيًا
 * إن عرفها، ويضغط يوسف حفظ فقط. القراءة المقترحة قابلة للتعديل
 * قبل الحفظ، ولا تعبئة عند الغموض. OCR محلي افتراضيًا؛ الرؤية السحابية
 * لا تعمل إلا بعد موافقة صريحة تخص الصورة الحالية.
 */
import { ocrPhotoTexts, type OcrAttempt } from './meterOcr';
import { vlmReadPhoto } from './vlmOcr';
import { readFlowmeterWithGemini } from './geminiVisionClient';

export interface FlowmeterReadingCandidate {
  value: number;
  /** Higher = more trustworthy. */
  score: number;
}

const UNIT_CONTEXT = /M\s*[3³]|TOTAL|FLOW|VOLUME|READING|CUMULATIVE|متر|كمية|قراءة/i;

/**
 * Extract plausible cumulative flowmeter readings from raw OCR text.
 * A reading is a number (often with decimals, e.g. 123456.7 m3).
 * Rejects dates, times, coordinates (4+ decimals), percentages,
 * model codes and short numbers. When `before` is known, readings
 * below it are rejected (a cumulative meter does not run backwards)
 * and readings implausibly far above it are down-scored.
 */
/** Mechanical flowmeter marked ×10: recorded reading gains a
 * trailing zero (0104746 -> 1047460), Youssef 2026-12-18 06:48. */
export function detectTimesTen(text: string | null | undefined): boolean {
  return detectReadingMultiplier(text) === 10;
}

/** Multiplier printed on the meter face: ×10 or ×100 (X/x/× spellings). */
export function detectReadingMultiplier(text: string | null | undefined): 1 | 10 | 100 {
  if (!text) return 1;
  const upper = String(text).toUpperCase();
  // A trailing m is sufficient even when OCR loses the superscript 3.
  // ×10 is determined by the explicit marking on the meter face, not its model name.
  const unitBoundary = '(?=\\s*(?:M(?:\\s*[3³])?)?(?:$|[^A-Z0-9]))';
  if (new RegExp(`[X×]\\s*100${unitBoundary}`).test(upper)) return 100;
  if (new RegExp(`[X×]\\s*10${unitBoundary}`).test(upper)) return 10;
  return 1;
}

export function extractFlowmeterReadingsFromOcrText(
  text: string | null | undefined,
  before?: number | null
): FlowmeterReadingCandidate[] {
  if (!text) return [];
  const multiplier = detectReadingMultiplier(text);
  const clean = String(text).toUpperCase().replace(/[OQ]/g, '0')
    // Instantaneous flow rate (66.7 m3/h, 0.00) is never the total.
    .replace(/\d+(?:[.,]\d+)?\s*M\s*[3³]?\s*\/\s*H/g, ' ')
    .replace(/[X×]\s*(?:100|10)(?=\s*(?:M(?:\s*[3³])?)?(?:$|[^A-Z0-9]))/g, ' ');
  const byValue = new Map<number, { score: number; raw: number }>();
  const push = (rawValue: number, score: number) => {
    const value = rawValue * multiplier;
    if (!Number.isFinite(value) || value <= 0) return;
    if (before != null && Number.isFinite(before) && value < before) return;
    let s = score;
    if (before != null && Number.isFinite(before) && before > 0) {
      const delta = value - before;
      // A day's pumping far beyond the whole cumulative total is
      // almost certainly a misread digit, not a real reading.
      if (delta > before) s -= 45;
      else if (delta > before * 0.2) s -= 15;
      else s += 10;
    }
    if ((byValue.get(value)?.score ?? 0) < s) byValue.set(value, { score: s, raw: rawValue });
  };

  // Numbers with an explicit unit/total context nearby are the
  // display reading, not a stamp or a model code.
  for (const m of clean.matchAll(/(\d{2,9}(?:[.,]\d{1,3})?)\s*(?:M\s*[3³]|TOTAL|FLOW|VOLUME)/g)) {
    push(Number(m[1].replace(',', '.')), 95);
  }
  for (const m of clean.matchAll(/(?:TOTAL|FLOW|VOLUME|READING|CUMULATIVE)\D{0,12}(\d{2,9}(?:[.,]\d{1,3})?)/g)) {
    push(Number(m[1].replace(',', '.')), 92);
  }

  // Generic numbers: strip dates/times/coords/percent first so their
  // fragments never qualify.
  const stripped = clean
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ') // time
    .replace(/\b\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b/g, ' ') // date
    .replace(/\d+[.,]\d{4,}/g, ' ') // coordinates / long decimals
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ');
  for (const m of stripped.matchAll(/(?<![\d.,])(\d{3,9}(?:[.,]\d{1,3})?)(?![\d])/g)) {
    const raw = m[1];
    const value = Number(raw.replace(',', '.'));
    const intDigits = raw.split(/[.,]/)[0].length;
    // 8-digit run with no decimal is a meter number, not a reading —
    // unless it starts with 0: seven-segment LCDs drop the decimal
    // point in OCR (0034344.9 read as 00343449 -> restore /10).
    if (intDigits === 8 && !/[.,]/.test(raw)) {
      if (raw.startsWith('0')) push(value / 10, 88);
      continue;
    }
    if (/^20\d{6}$/.test(raw)) continue;
    let score = 55 + Math.min(20, intDigits * 3);
    if (/[.,]\d/.test(raw)) score += 12; // displays show decimals
    const around = stripped.slice(Math.max(0, (m.index ?? 0) - 24), (m.index ?? 0) + raw.length + 24);
    if (UNIT_CONTEXT.test(around)) score += 15;
    push(value, score);
  }

  const candidates = [...byValue.entries()]
    .map(([value, entry]) => ({ value, score: entry.score, raw: entry.raw }))
    .sort((a, b) => b.score - a.score);
  // A lone multiplier fragment («10»/«100» read as its own candidate)
  // must never outrank a real (3+ digit) reading.
  return candidates
    .filter(
      (c) =>
        !(
          (c.raw === 10 && candidates.some((o) => o !== c && o.raw >= 100)) ||
          (c.raw === 100 && candidates.some((o) => o !== c && o.raw > 100))
        )
    )
    .map(({ value, score }) => ({ value, score }));
}

export interface FlowmeterPhotoReading {
  /** Confident reading, or null when ambiguous/unreadable. */
  value: number | null;
  /** Rival values when ambiguous (shown, never auto-filled). */
  candidates: number[];
}

/**
 * Decide from candidates gathered across OCR variants: fill only
 * when one value clearly wins (repeated, or strong unit context).
 * Two rival values seen similarly often = ambiguous, no fill.
 */
export function decideFlowmeterReading(
  votes: Map<number, { count: number; best: number }>
): FlowmeterPhotoReading {
  const ranked = [...votes.entries()]
    .map(([value, v]) => ({ value, ...v }))
    .sort((a, b) => b.count - a.count || b.best - a.best);
  if (ranked.length === 0) return { value: null, candidates: [] };
  const [top, second] = ranked;
  const rivals = ranked.slice(0, 4).map((r) => r.value);
  if (top.best >= 92 && (!second || second.count < top.count)) {
    return { value: top.value, candidates: rivals };
  }
  if (top.count >= 2 && top.best >= 70 && (!second || second.count < top.count)) {
    return { value: top.value, candidates: rivals };
  }
  if (!second && top.best >= 85) return { value: top.value, candidates: rivals };
  return { value: null, candidates: rivals };
}

export interface FlowmeterReadingObservation {
  value: number;
  /** Whether this source explicitly considered its own reading clear. */
  confident: boolean;
}

/**
 * Reconcile independent vision answers with all local OCR variants.
 * A model cannot override a rival OCR value; with no local OCR, two
 * agreeing, clear model answers are required before auto-fill.
 */
export function reconcileFlowmeterReadingSources(
  localVotes: Map<number, { count: number; best: number }>,
  observations: FlowmeterReadingObservation[]
): FlowmeterPhotoReading {
  const local = decideFlowmeterReading(localVotes);
  const valid = observations.filter((item) => Number.isFinite(item.value) && item.value > 0);
  const candidates = [...new Set([...local.candidates, ...valid.map((item) => item.value)])].slice(0, 4);
  // A slim majority of correlated image variants does not make a second
  // repeated plausible reading safe to discard. Ask for review instead.
  const repeatedRivals = [...localVotes.values()].filter((vote) => vote.count >= 2 && vote.best >= 70);
  if (repeatedRivals.length > 1) return { value: null, candidates };

  if (local.value !== null) {
    if (valid.some((item) => item.value !== local.value)) return { value: null, candidates };
    return { value: local.value, candidates };
  }
  // Existing local rivals mean the photo itself is ambiguous. A model
  // suggestion, even if clear, is not enough to choose between them.
  if (local.candidates.length > 0) return { value: null, candidates };

  const clear = valid.filter((item) => item.confident);
  if (
    clear.length >= 2 &&
    clear.every((item) => item.value === clear[0].value) &&
    valid.every((item) => item.value === clear[0].value)
  ) {
    return { value: clear[0].value, candidates };
  }
  return { value: null, candidates };
}

const FLOWMETER_ATTEMPTS: OcrAttempt[] = [
  { crop: null, rotateDeg: 0, scale: 1, threshold: null, psm: '11' },
  { crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, rotateDeg: 0, scale: 2, threshold: null, psm: '11' },
  { crop: null, rotateDeg: 0, scale: 1.5, threshold: 170, psm: '11' },
  { crop: null, rotateDeg: 0, scale: 1.5, threshold: 170, invert: true, psm: '11' },
  { crop: { x: 0.15, y: 0.2, w: 0.7, h: 0.45 }, rotateDeg: 0, scale: 2.5, threshold: null, adaptive: true, psm: '11' },
  { crop: null, rotateDeg: 90, scale: 1, threshold: null, psm: '11' },
  { crop: null, rotateDeg: 270, scale: 1, threshold: null, psm: '11' },
  { crop: null, rotateDeg: 180, scale: 1, threshold: null, psm: '11' },
  { crop: { x: 0.1, y: 0.35, w: 0.8, h: 0.5 }, rotateDeg: 0, scale: 2, threshold: null, sharpen: true, denoise: true, psm: '6' },
];

/**
 * Read the flowmeter display from a photo, locally. Never throws;
 * value=null means «could not read it confidently — type it».
 */
export async function readFlowmeterPhoto(
  file: File | Blob,
  before?: number | null,
  options: { allowCloud?: boolean } = {},
): Promise<FlowmeterPhotoReading> {
  const votes = new Map<number, { count: number; best: number }>();
  // Cloud comparison is opt-in for this photo; batch/local workflows
  // remain on-device unless a caller passes an explicit approval.
  const geminiPromise = options.allowCloud
    ? readFlowmeterWithGemini(file, { approved: true }).catch(() => null)
    : Promise.resolve(null);
  const texts = await ocrPhotoTexts(file, FLOWMETER_ATTEMPTS, '0123456789.,TOTALFLOWMETERVCUMULATIVEXx× ');
  for (const text of texts) {
    for (const cand of extractFlowmeterReadingsFromOcrText(text, before)) {
      const v = votes.get(cand.value) ?? { count: 0, best: 0 };
      v.count++;
      v.best = Math.max(v.best, cand.score);
      votes.set(cand.value, v);
    }
  }

  const gemini = await geminiPromise;
  const observations: FlowmeterReadingObservation[] = [];
  if (gemini?.reading !== null && gemini?.reading !== undefined) {
    const cands = extractFlowmeterReadingsFromOcrText(`${gemini.reading} m3`, before);
    if (cands.length && cands[0].value === gemini.reading) {
      observations.push({ value: gemini.reading, confident: gemini.isClear });
    }
  }
  let reconciled = reconcileFlowmeterReadingSources(votes, observations);
  if (reconciled.value !== null) return reconciled;

  // Last resort: light on-device vision model (SmolVLM/WebGPU).
  // Its answer is evidence only; it cannot resolve OCR disagreement
  // alone or auto-fill by itself when local OCR found nothing.
  const vlm = await vlmReadPhoto(file, 'flowmeter').catch(() => null);
  if (vlm) {
    const cands = extractFlowmeterReadingsFromOcrText(`${vlm} m3`, before);
    if (cands.length && cands[0].score >= 70) {
      observations.push({ value: cands[0].value, confident: true });
    }
  }
  reconciled = reconcileFlowmeterReadingSources(votes, observations);
  return reconciled;
}
