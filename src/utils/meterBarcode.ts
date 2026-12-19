/**
 * Meter-number extraction for bulk meter photos (Youssef 2026-12-18).
 *
 * Real-world failure that drove this: 132 photos, 0 linked, 130 barcodes
 * unreadable by a single ZXing pass — but the file names themselves were
 * the meter numbers (10603429.jpeg). So the number can come from three
 * sources, in this order of trust: barcode printed on the meter (QR rejected by Youssef — barcode formats only),
 * numeric file name, or Youssef typing it for the unclear ones only.
 * Everything is on-device; no API key, no AI service.
 */

import { enhanceCanvasInPlace } from './imageEnhance';

/** Barcode-only formats (QR removed everywhere, audit 17:13): the
 *  native BarcodeDetector names and the ZXing BarcodeFormat names. */
export const BARCODE_ONLY_NATIVE_FORMATS = [
  'code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'codabar',
] as const;
export const BARCODE_ONLY_ZXING_FORMATS = [
  'CODE_128', 'CODE_39', 'CODE_93', 'EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'ITF', 'CODABAR',
] as const;

/** Native detector restricted to 1D barcodes; null when unsupported. */
export async function createBarcodeOnlyDetector(): Promise<any | null> {
  const Detector = (window as any).BarcodeDetector;
  if (!Detector) return null;
  try {
    const supported: string[] = Detector.getSupportedFormats
      ? await Detector.getSupportedFormats()
      : [...BARCODE_ONLY_NATIVE_FORMATS];
    const formats = BARCODE_ONLY_NATIVE_FORMATS.filter((f) => supported.includes(f));
    if (!formats.length) return null;
    return new Detector({ formats });
  } catch {
    return null;
  }
}

/** ZXing reader restricted to 1D barcodes (no QR/DataMatrix/Aztec). */
export async function createBarcodeOnlyReader(): Promise<any> {
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ]);
  const hints = new Map();
  hints.set(
    DecodeHintType.POSSIBLE_FORMATS,
    BARCODE_ONLY_ZXING_FORMATS.map((name) => (BarcodeFormat as any)[name]).filter((v) => v !== undefined)
  );
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

export type MeterNumberSource = 'barcode' | 'ocr' | 'filename' | 'manual' | 'template';

export const METER_SOURCE_LABELS: Record<MeterNumberSource, string> = {
  barcode: 'باركود',
  ocr: 'قراءة الرقم من الصورة',
  filename: 'اسم الملف',
  manual: 'يدوي',
  template: 'جُمع من قالب آخر',
};

/** Digits only, leading zeros stripped (meter ids are compared this way). */
export function normalizeMeterNumber(value: string | null | undefined): string {
  if (!value) return '';
  return String(value).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

/** Youssef's hard rule: a meter number is EXACTLY 8 digits, in
 *  every reading/confirmation/save path. */
export function isValidMeterNumber(value: string | null | undefined): boolean {
  return /^\d{8}$/.test(String(value ?? '').replace(/\D/g, ''));
}

/**
 * Meter number hidden in a file name, e.g. "10603429.jpeg",
 * "IMG_31497997.jpg", "عداد 10630407.png". Returns '' when the name has
 * no plausible meter number (6-12 digits; camera names like
 * IMG_20261218_093015 are rejected because they hold several groups).
 */
export function meterNumberFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]+$/i, '');
  const groups = base.match(/\d+/g) || [];
  // Youssef's rule: a meter number is exactly 8 digits.
  const plausible = groups.filter((g) => g.length === 8);
  if (plausible.length !== 1) return '';
  // A date+time camera name (20261218 + 093015) yields two groups and is
  // already rejected above; a lone 8-digit date is not a meter either.
  const only = plausible[0];
  if (/^20\d{6}$/.test(only) && groups.length > 1) return '';
  // Keep all 8 digits incl. a leading zero: stripping it made
  // 0xxxxxxx meters invalid and asked about every such photo.
  return only;
}

export interface BulkPhotoResolution {
  /** Normalized meter number, '' when nothing could be read. */
  meterNumber: string;
  source: MeterNumberSource | null;
  /** True when barcode and file name disagree — needs Youssef's eye. */
  conflict: boolean;
}

/**
 * Decide a photo's meter number from its barcode reading and file name.
 * Barcode wins; file name is the fallback; disagreement is flagged
 * instead of silently picking one.
 */
export function resolveBulkPhotoMeter(
  barcodeText: string | null | undefined,
  fileName: string,
  ocrText?: string | null
): BulkPhotoResolution {
  const fromBarcode = normalizeMeterNumber(barcodeText);
  const fromOcr = normalizeMeterNumber(ocrText);
  const fromName = meterNumberFromFileName(fileName);
  const readings = [
    fromBarcode && { value: fromBarcode, source: 'barcode' as const },
    fromOcr && { value: fromOcr, source: 'ocr' as const },
    fromName && { value: fromName, source: 'filename' as const },
  ].filter(Boolean) as Array<{ value: string; source: MeterNumberSource }>;
  if (!readings.length) return { meterNumber: '', source: null, conflict: false };
  const conflict = readings.some((r) => r.value !== readings[0].value);
  return { meterNumber: readings[0].value, source: readings[0].source, conflict };
}

/** One independently-registered meter photo in «بحث العدادات». */
export interface MeterRegistryEntry {
  /** Normalized meter number (unique key). */
  meterNumber: string;
  source: MeterNumberSource;
  /** Compressed photo data URL. */
  photo: string;
  fileName: string;
  registeredAt: string;
  /** Customer record key once Youssef approves matching, else null. */
  matchedCustomerKey?: string | null;
  /** Content hash of the compressed photo: the same photo registered
   * under two different meter numbers raises a duplicate alert. */
  photoHash?: string;
  /** GPS stamped on the photo, read locally. Proposal only — applied
   * to a customer row solely after Youssef confirms it. */
  gps?: { lat: number; lng: number; corrected?: boolean } | null;
  /** Where a collected meter came from (reports/quantities/…). */
  origin?: string;
}

/** Small stable content hash (FNV-1a) for duplicate-photo detection. */
export function photoContentHash(dataUrl: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < dataUrl.length; i++) {
    const c = dataUrl.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x811c9dc5) >>> 0;
  }
  return `${dataUrl.length.toString(36)}-${h1.toString(36)}${h2.toString(36)}`;
}

/** Hash of the ORIGINAL photo bytes: the same photo re-uploaded
 *  (even renamed/recompressed) keeps the same identity, so a
 *  confirmed meter number is never asked about again. */
export async function blobContentHash(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < buf.length; i++) {
    h1 = Math.imul(h1 ^ buf[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (buf[i] + i), 0x811c9dc5) >>> 0;
  }
  return `${buf.length.toString(36)}-${h1.toString(36)}${h2.toString(36)}`;
}

export interface MeterRegistryState {
  entries: MeterRegistryEntry[];
}

export const EMPTY_METER_REGISTRY: MeterRegistryState = { entries: [] };

/**
 * Merge new registrations into the registry. Existing numbers are kept
 * (first photo wins) and reported as duplicates; nothing is overwritten.
 */
export function mergeMeterRegistry(
  state: MeterRegistryState,
  incoming: MeterRegistryEntry[]
): {
  state: MeterRegistryState; added: number; duplicates: number;
  /** Same photo found under two different meter numbers. */
  duplicatePhotos: Array<{ photoHash: string; meters: string[] }>;
} {
  const seen = new Set(state.entries.map((e) => e.meterNumber));
  const entries = [...state.entries];
  let added = 0;
  let duplicates = 0;
  for (const entry of incoming) {
    if (!entry.meterNumber || seen.has(entry.meterNumber)) { duplicates += 1; continue; }
    seen.add(entry.meterNumber);
    entries.push(entry);
    added += 1;
  }
  const byHash = new Map<string, string[]>();
  for (const e of entries) {
    if (!e.photoHash) continue;
    const list = byHash.get(e.photoHash) ?? [];
    if (!list.includes(e.meterNumber)) list.push(e.meterNumber);
    byHash.set(e.photoHash, list);
  }
  const duplicatePhotos = [...byHash.entries()]
    .filter(([, meters]) => meters.length > 1)
    .map(([photoHash, meters]) => ({ photoHash, meters }));
  return { state: { entries }, added, duplicates, duplicatePhotos };
}

/** Registry entries whose number exists among customer meter ids. */
export function matchableRegistryEntries(
  entries: MeterRegistryEntry[],
  customerMeterIds: Iterable<string>
): MeterRegistryEntry[] {
  const ids = new Set<string>();
  for (const id of customerMeterIds) {
    const n = normalizeMeterNumber(id);
    if (n) ids.add(n);
  }
  return entries.filter((e) => !e.matchedCustomerKey && ids.has(e.meterNumber));
}

/**
 * Multi-attempt barcode decode of one photo, all local: native
 * BarcodeDetector first, then ZXing over canvas variants — original,
 * rotations (meter barcodes are often vertical), contrast stretch,
 * threshold, center/right crops and 2x upscale. Returns the raw text
 * or null. Bounded: at most ~14 attempts, each on a capped canvas.
 */
export async function decodeMeterBarcode(file: File | Blob): Promise<string | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const detector = await createBarcodeOnlyDetector();
  if (detector) {
    try {
      const codes = await detector.detect(bitmap);
      if (codes?.[0]?.rawValue) return String(codes[0].rawValue);
    } catch { /* fall through to ZXing variants */ }
  }

  const reader = await createBarcodeOnlyReader();
  const MAX_SIDE = 1600;

  const makeCanvas = (
    rotateDeg: number,
    crop: { x: number; y: number; w: number; h: number } | null,
    scale: number,
    filter: string
  ): HTMLCanvasElement => {
    const sx = crop ? bitmap.width * crop.x : 0;
    const sy = crop ? bitmap.height * crop.y : 0;
    const sw = crop ? bitmap.width * crop.w : bitmap.width;
    const sh = crop ? bitmap.height * crop.h : bitmap.height;
    const fit = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const dw = Math.max(1, Math.round(sw * fit * scale));
    const dh = Math.max(1, Math.round(sh * fit * scale));
    const sideways = rotateDeg === 90 || rotateDeg === 270;
    const canvas = document.createElement('canvas');
    canvas.width = sideways ? dh : dw;
    canvas.height = sideways ? dw : dh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    ctx.filter = filter === 'enhance' ? 'none' : filter;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotateDeg * Math.PI) / 180);
    ctx.drawImage(bitmap, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
    if (filter === 'enhance') enhanceCanvasInPlace(canvas);
    return canvas;
  };

  const attempts: Array<Parameters<typeof makeCanvas>> = [
    [0, null, 1, 'none'],
    [90, null, 1, 'none'],
    [270, null, 1, 'none'],
    [180, null, 1, 'none'],
    [0, null, 1, 'enhance'],
    [90, null, 1, 'enhance'],
    [270, null, 1, 'enhance'],
    [0, null, 1, 'grayscale(1) contrast(1.6) brightness(1.05)'],
    [90, null, 1, 'grayscale(1) contrast(1.6) brightness(1.05)'],
    [270, null, 1, 'grayscale(1) contrast(1.6) brightness(1.05)'],
    [0, { x: 0.1, y: 0.2, w: 0.85, h: 0.65 }, 1.6, 'grayscale(1) contrast(1.4)'],
    [90, { x: 0.1, y: 0.2, w: 0.85, h: 0.65 }, 1.6, 'grayscale(1) contrast(1.4)'],
    [0, { x: 0.4, y: 0.2, w: 0.6, h: 0.6 }, 2, 'grayscale(1) contrast(1.8)'],
    [90, { x: 0.4, y: 0.2, w: 0.6, h: 0.6 }, 2, 'grayscale(1) contrast(1.8)'],
    [0, null, 2, 'grayscale(1) contrast(1.3)'],
    // Try-harder for very large batches: inverted and tight strips.
    [0, null, 1, 'grayscale(1) invert(1) contrast(1.6)'],
    [90, null, 1, 'grayscale(1) invert(1) contrast(1.6)'],
    [270, null, 1, 'grayscale(1) invert(1) contrast(1.6)'],
    [0, { x: 0.45, y: 0.55, w: 0.55, h: 0.45 }, 2.5, 'grayscale(1) contrast(1.8)'],
    [90, { x: 0.45, y: 0.2, w: 0.4, h: 0.45 }, 2.5, 'grayscale(1) contrast(1.8)'],
  ];

  for (const args of attempts) {
    try {
      const canvas = makeCanvas(...args);
      if (detector) {
        const codes = await detector.detect(canvas);
        if (codes?.[0]?.rawValue) return String(codes[0].rawValue);
      }
      const result = reader.decodeFromCanvas(canvas);
      if (result?.getText()) return result.getText();
    } catch { /* next variant */ }
  }
  return null;
}

export interface BulkPhotoDecision {
  action: 'auto' | 'confirm-filename' | 'choose' | 'manual';
  /** Distinct candidate numbers with their sources, best first. */
  options: Array<{ value: string; source: MeterNumberSource }>;
}

/**
 * Both methods together (Youssef 2026-12-18, revised same night:
 * he was being asked about EVERY photo). Auto-approve when two
 * sources agree or one source is high-confidence; ask only on real
 * ambiguity:
 *  - barcode/OCR/file-name agreement (incl. OCR rival candidates
 *    containing the file-name number) = auto.
 *  - an exact 8-digit file name alone = auto (his batches are named
 *    by meter number; asking per photo was the complaint).
 *  - OCR differing from the file name by ONE digit = OCR digit
 *    error, file name wins auto.
 *  - barcode disagreeing with everything, or OCR vs file name
 *    differing by 2+ digits = real ambiguity, he chooses.
 *  - nothing read and no numeric name = manual typing.
 */
export function classifyBulkPhoto(
  barcodeText: string | null | undefined,
  fileName: string,
  ocrText?: string | null,
  ocrCandidates?: string[]
): BulkPhotoDecision {
  const raw8 = (v: string | null | undefined) => {
    const d = String(v ?? '').replace(/\D/g, '');
    return d.length === 8 ? d : normalizeMeterNumber(v);
  };
  const readings = [
    raw8(barcodeText) && { value: raw8(barcodeText), source: 'barcode' as const },
    raw8(ocrText) && { value: raw8(ocrText), source: 'ocr' as const },
    meterNumberFromFileName(fileName) && { value: meterNumberFromFileName(fileName), source: 'filename' as const },
  ].filter(Boolean) as Array<{ value: string; source: MeterNumberSource }>;
  const valid = readings.filter((r) => isValidMeterNumber(r.value));
  if (!valid.length) {
    const cands = (ocrCandidates ?? []).map((c) => String(c).replace(/\D/g, '')).filter((c) => isValidMeterNumber(c));
    if (cands.length === 1) return { action: 'auto', options: [{ value: cands[0], source: 'ocr' }] };
    return { action: 'manual', options: [...new Set(cands)].map((value) => ({ value, source: 'ocr' as const })) };
  }
  readings.splice(0, readings.length, ...valid);
  const distinct = [...new Map(readings.map((r) => [r.value, r])).values()];
  if (distinct.length === 1) return { action: 'auto', options: distinct };

  const bySource = (src: MeterNumberSource) => readings.find((r) => r.source === src)?.value;
  const barcode = bySource('barcode');
  const ocr = bySource('ocr');
  const fromName = bySource('filename');
  const candidates = (ocrCandidates ?? []).map((c) => normalizeMeterNumber(c)).filter(Boolean);

  // Two sources agree (a third differing is the odd one out).
  for (const value of distinct.map((d) => d.value)) {
    const supporters = readings.filter((r) => r.value === value);
    if (supporters.length >= 2) {
      return { action: 'auto', options: [supporters[0], ...distinct.filter((d) => d.value !== value)] };
    }
  }
  // OCR rivals contain the file-name number: reading + name agree.
  if (fromName && candidates.includes(fromName)) {
    return { action: 'auto', options: [{ value: fromName, source: 'filename' }, ...distinct.filter((d) => d.value !== fromName)] };
  }
  const digitDiff = (a: string, b: string): number => {
    if (a.length !== b.length) return Infinity;
    let d = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
    return d;
  };
  // Barcode disagreeing with filename (no 2-source agreement): flag and ask user to pick.
  if (fromName && barcode && barcode !== fromName) {
    return {
      action: 'choose',
      options: [
        { value: barcode, source: 'barcode' },
        { value: fromName, source: 'filename' },
        ...distinct.filter((d) => d.value !== barcode && d.value !== fromName),
      ],
    };
  }
  // OCR differing from filename by 2+ digits: flag and ask user to pick.
  if (fromName && ocr && ocr !== fromName && digitDiff(ocr, fromName) >= 2) {
    return {
      action: 'choose',
      options: [
        { value: fromName, source: 'filename' },
        { value: ocr, source: 'ocr' },
        ...distinct.filter((d) => d.value !== fromName && d.value !== ocr),
      ],
    };
  }
  // Exact 8-digit file name alone or OCR differing by only 1 digit: filename wins.
  if (fromName) {
    return { action: 'auto', options: [{ value: fromName, source: 'filename' }, ...distinct.filter((d) => d.value !== fromName)] };
  }
  // Single OCR candidate rival with no other source: that is the
  // only reading there is — register it instead of asking.
  if (!barcode && !ocr && candidates.length === 1 && isValidMeterNumber(candidates[0])) {
    return { action: 'auto', options: [{ value: candidates[0], source: 'ocr' }] };
  }
  return { action: 'choose', options: distinct };
}

/** dHash (9x8 grayscale -> 64-bit hex): survives recompression and
 *  resizing, unlike a byte hash — a confirmed photo re-uploaded via
 *  WhatsApp/camera roll must never be asked about again. */
export function dHashFromPixels(gray: ArrayLike<number>): string {
  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      bits += gray[y * 9 + x] > gray[y * 9 + x + 1] ? '1' : '0';
    }
  }
  let hex = '';
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== b.length) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

/** Great-circle distance in meters (GPS proposal threshold). */
export function gpsDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
