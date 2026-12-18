/**
 * Bulk meter-photo processing as a background job (Youssef
 * 2026-12-18): runs outside any component, so switching pages or
 * templates never stops it; progress shows in the floating
 * indicator; the queue and partial results are checkpointed in
 * IndexedDB so an interruption (reload, crash, weak device) resumes
 * where it stopped instead of starting over.
 */
import { loadIdbValue, saveIdbValue, deleteIdbValue } from './appStorage';
import { compressImageFileToDataUrl } from './socialClient';
import { photoCompressionBudget } from './customerSync';
import {
  decodeMeterBarcode, classifyBulkPhoto, mergeMeterRegistry,
  photoContentHash, blobContentHash, EMPTY_METER_REGISTRY,
  dHashFromPixels, hammingDistanceHex,
  type MeterRegistryEntry, type MeterRegistryState,
} from './meterBarcode';
import { readMeterPhotoByOcr, meterOcrEngineError } from './meterOcr';
import { geminiVisionError } from './geminiVisionClient';
import {
  startBackgroundJob, updateBackgroundJob, finishBackgroundJob,
  isBackgroundJobRunning,
} from './backgroundJobs';

export const REGISTRY_KEY = 'balaghat_idb_meter_registry_v1';
/** Permanent confirmations: photo hash -> meter number Youssef
 *  confirmed (or auto-registered). Never ask about the same
 *  photo/meter again, even after re-upload or reopening the app. */
export const CONFIRMATIONS_KEY = 'balaghat_idb_meter_confirmations_v1';
export interface MeterConfirmation {
  meterNumber: string;
  /** He skipped this photo: never ask about it again either. */
  skipped?: boolean;
  fileName: string;
  confirmedAt: string;
  /** Perceptual hash: survives recompression/resize. */
  phash?: string;
  fileSize?: number;
}
export type MeterConfirmations = Record<string, MeterConfirmation>;

export async function loadMeterConfirmations(): Promise<MeterConfirmations> {
  return (await loadIdbValue<MeterConfirmations>(CONFIRMATIONS_KEY).catch(() => null)) ?? {};
}

/**
 * Find a permanent confirmation by ANY identity of the photo: exact
 * bytes, perceptual hash (recompressed/resized copy, hamming <= 6),
 * or same file name + size. The old byte-hash-only lookup asked
 * Youssef about the same meter again whenever the photo arrived
 * recompressed (WhatsApp/camera roll) — 2026-12-18.
 */
export function findMeterConfirmation(
  confirmations: MeterConfirmations,
  identity: { blobHash?: string; phash?: string; fileName?: string; fileSize?: number },
): MeterConfirmation | undefined {
  if (identity.blobHash && confirmations[identity.blobHash]) return confirmations[identity.blobHash];
  if (identity.phash) {
    if (confirmations[`phash:${identity.phash}`]) return confirmations[`phash:${identity.phash}`];
    for (const entry of Object.values(confirmations)) {
      if (entry.phash && hammingDistanceHex(entry.phash, identity.phash) <= 6) return entry;
    }
  }
  if (identity.fileName && identity.fileSize) {
    const byName = confirmations[`name:${identity.fileName}:${identity.fileSize}`];
    if (byName) return byName;
    for (const entry of Object.values(confirmations)) {
      if (entry.fileName === identity.fileName && entry.fileSize === identity.fileSize) return entry;
    }
  }
  return undefined;
}

/** Perceptual hash of an image file (9x8 dHash), '' when undecodable. */
export async function perceptualImageHash(file: File | Blob): Promise<string> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 8;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, 9, 8);
    bitmap.close?.();
    const { data } = ctx.getImageData(0, 0, 9, 8);
    const gray = new Float32Array(72);
    for (let i = 0; i < 72; i++) {
      gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    }
    return dHashFromPixels(gray);
  } catch {
    return '';
  }
}

export async function saveMeterSkipped(
  photoHash: string, fileName: string,
  extra: { phash?: string; fileSize?: number } = {},
): Promise<void> {
  const all = await loadMeterConfirmations();
  const entry: MeterConfirmation = {
    meterNumber: '', skipped: true, fileName,
    confirmedAt: new Date().toISOString(),
    phash: extra.phash || undefined, fileSize: extra.fileSize || undefined,
  };
  if (photoHash) all[photoHash] = entry;
  if (extra.phash) all[`phash:${extra.phash}`] = entry;
  if (fileName && extra.fileSize) all[`name:${fileName}:${extra.fileSize}`] = entry;
  await saveIdbValue(CONFIRMATIONS_KEY, all).catch(() => false);
}

export async function saveMeterConfirmation(
  photoHash: string,
  meterNumber: string,
  fileName: string,
  extra: { phash?: string; fileSize?: number } = {},
): Promise<void> {
  const digits = meterNumber.replace(/\D/g, '');
  if (!/^\d{8}$/.test(digits)) return;
  // Merge with what is stored NOW: a batch-end save must never
  // overwrite confirmations Youssef made while the batch ran.
  const all = await loadMeterConfirmations();
  const entry: MeterConfirmation = {
    meterNumber: digits, fileName, confirmedAt: new Date().toISOString(),
    phash: extra.phash || undefined, fileSize: extra.fileSize || undefined,
  };
  if (photoHash) all[photoHash] = entry;
  if (extra.phash) all[`phash:${extra.phash}`] = entry;
  if (fileName && extra.fileSize) all[`name:${fileName}:${extra.fileSize}`] = entry;
  await saveIdbValue(CONFIRMATIONS_KEY, all).catch(() => false);
}
const CHECKPOINT_KEY = 'balaghat_idb_meter_bulk_checkpoint_v1';
const QUEUE_KEY = 'balaghat_idb_meter_bulk_queue_v1';
const JOB_ID = 'meter-bulk-photos';

export interface BulkUnclearPhoto {
  fileName: string;
  /** Compressed preview/data URL (also the photo kept on resolve). */
  photo: string;
  reason: string;
  kind: 'confirm-filename' | 'choose' | 'manual';
  options: Array<{ value: string; source: string }>;
  gps?: { lat: number; lng: number; corrected?: boolean } | null;
  /** Original-bytes hash: confirming saves it permanently. */
  blobHash?: string;
  phash?: string;
  fileSize?: number;
}

export interface MeterBulkJobState {
  running: boolean;
  done: number;
  total: number;
  report: string | null;
  unclear: BulkUnclearPhoto[];
  excluded: string[];
  duplicatePhotoAlerts: string[];
  finishedAt: number | null;
}

interface Checkpoint {
  queue: Array<{ name: string; blob: Blob }>;
  index: number;
  incoming: MeterRegistryEntry[];
  unclear: BulkUnclearPhoto[];
  excluded: string[];
  counts: { barcode: number; ocr: number; filename: number };
  total: number;
  /** Meter numbers already known (customers/registry): an OCR
   *  candidate matching one settles ambiguity without asking. */
  knownMeters?: string[];
}

let state: MeterBulkJobState = {
  running: false, done: 0, total: 0, report: null,
  unclear: [], excluded: [], duplicatePhotoAlerts: [], finishedAt: null,
};
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) {
    try { fn(); } catch { /* gone */ }
  }
}

export function subscribeMeterBulkJob(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function getMeterBulkJobState(): MeterBulkJobState {
  return state;
}

export function clearMeterBulkUnclear(): void {
  state = { ...state, unclear: [] };
  emit();
}

export function dropMeterBulkUnclearAt(index: number): void {
  state = { ...state, unclear: state.unclear.filter((_, i) => i !== index) };
  emit();
}

async function runCheckpoint(cp: Checkpoint): Promise<void> {
  state = {
    running: true, done: cp.index, total: cp.total, report: null,
    unclear: cp.unclear, excluded: cp.excluded,
    duplicatePhotoAlerts: [], finishedAt: null,
  };
  emit();
  startBackgroundJob(JOB_ID, 'تسجيل صور العدادات', cp.total);
  updateBackgroundJob(JOB_ID, cp.index);
  const confirmations = await loadMeterConfirmations();
  let confirmedReused = 0;
  let autosSinceSave = 0;
  let lastEmitAt = 0;
  const emitThrottled = (force = false) => {
    const now = Date.now();
    if (force || now - lastEmitAt >= 250) { lastEmitAt = now; emit(); }
  };
  const yieldUi = () => new Promise((r) => setTimeout(r, 0));
  // Already-registered meters/photos: re-uploading the same batch
  // must not ask again even if a confirmation was lost (older
  // version, skipped, cleared storage of one key).
  const registryAtStart = await loadIdbValue<MeterRegistryState>(REGISTRY_KEY).catch(() => null);
  const registeredMeters = new Set((registryAtStart?.entries ?? []).map((e) => e.meterNumber));
  const registeredFileNames = new Map((registryAtStart?.entries ?? []).filter((e) => e.fileName).map((e) => [e.fileName, e.meterNumber]));
  const knownMeters = new Set([...(cp.knownMeters ?? []), ...registeredMeters]);
  // Identities already queued as unclear in THIS batch/checkpoint:
  // the same photo twice in one batch was asked twice.
  const unclearSeen = new Set<string>();
  const identityKeys = (blobHash: string, phash: string, name: string, size: number) =>
    [blobHash && `b:${blobHash}`, phash && `p:${phash}`, name && size && `n:${name}:${size}`].filter(Boolean) as string[];
  for (const u of cp.unclear) for (const k of identityKeys(u.blobHash ?? '', u.phash ?? '', u.fileName, u.fileSize ?? 0)) unclearSeen.add(k);

  for (let i = cp.index; i < cp.queue.length; i++) {
    const { name, blob } = cp.queue[i];
    const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
    try {
      const blobHash = await blobContentHash(blob).catch(() => '');
      const phash = await perceptualImageHash(file).catch(() => '');
      const confirmed = findMeterConfirmation(confirmations, {
        blobHash, phash, fileName: name, fileSize: blob.size,
      });
      if (confirmed?.skipped) {
        cp.excluded.push(name);
        cp.index = i + 1;
        state = { ...state, done: cp.index, unclear: cp.unclear, excluded: cp.excluded };
        emit();
        updateBackgroundJob(JOB_ID, cp.index);
        continue;
      }
      const nameMeter = registeredFileNames.get(name);
      const fileNameDigits = (name.match(/\d{8}/) ?? [])[0] ?? '';
      if (!confirmed?.meterNumber && (nameMeter || (fileNameDigits && registeredMeters.has(fileNameDigits)))) {
        // Same photo/meter already registered: instant, no question.
        confirmedReused += 1;
        cp.index = i + 1;
        state = { ...state, done: cp.index, unclear: cp.unclear, excluded: cp.excluded };
        emit();
        updateBackgroundJob(JOB_ID, cp.index);
        continue;
      }
      if (confirmed?.meterNumber) {
        // Confirmed before: register instantly, never ask again.
        confirmedReused += 1;
        const photo = await compressImageFileToDataUrl(file, { ...photoCompressionBudget(), enhance: true });
        cp.incoming.push({
          meterNumber: confirmed.meterNumber,
          source: 'manual',
          photo,
          photoHash: photoContentHash(photo),
          gps: null,
          fileName: name,
          registeredAt: new Date().toISOString(),
          matchedCustomerKey: null,
        });
        cp.index = i + 1;
        state = { ...state, done: cp.index, unclear: cp.unclear, excluded: cp.excluded };
        emit();
        updateBackgroundJob(JOB_ID, cp.index);
        continue;
      }
      // Fast path (18:30 heaviness): exact 8-digit file name is
      // already decisive — running 17 barcode attempts + OCR
      // variants per photo froze navigation. Register directly;
      // GPS can still be proposed later from the stored photo.
      const exactName = (name.match(/^(\d{8})\.[a-z0-9]+$/i) ?? [])[1] ?? '';
      if (exactName) {
        cp.counts.filename += 1;
        const photo = await compressImageFileToDataUrl(file, { ...photoCompressionBudget(), enhance: true });
        const savedEntry: MeterConfirmation = {
          meterNumber: exactName, fileName: name,
          confirmedAt: new Date().toISOString(), phash: phash || undefined, fileSize: blob.size,
        };
        if (blobHash) confirmations[blobHash] = savedEntry;
        if (phash) confirmations[`phash:${phash}`] = savedEntry;
        confirmations[`name:${name}:${blob.size}`] = savedEntry;
        registeredMeters.add(exactName);
        cp.incoming.push({
          meterNumber: exactName, source: 'filename', photo,
          photoHash: photoContentHash(photo), gps: null, fileName: name,
          registeredAt: new Date().toISOString(), matchedCustomerKey: null,
        });
        cp.index = i + 1;
        state = { ...state, done: cp.index, unclear: cp.unclear, excluded: cp.excluded };
        emitThrottled();
        updateBackgroundJob(JOB_ID, cp.index);
        if (++autosSinceSave >= 25) {
          autosSinceSave = 0;
          await saveIdbValue(CONFIRMATIONS_KEY, { ...(await loadMeterConfirmations()), ...confirmations }).catch(() => false);
          await saveIdbValue(CHECKPOINT_KEY, { ...cp, queue: [] }).catch(() => false);
        }
        await yieldUi();
        continue;
      }
      const code = await decodeMeterBarcode(file).catch(() => null);
      const ocr = code
        ? { number: '', hasMeterSignal: true, gps: null, candidates: [] as string[] }
        : await readMeterPhotoByOcr(file).catch(() => ({
            number: '', hasMeterSignal: false, gps: null, candidates: [] as string[],
          }));
      let decision = classifyBulkPhoto(code, name, ocr.number, ocr.candidates);
      if (decision.action !== 'auto') {
        const knownHit = [...decision.options.map((o) => o.value), ...(ocr.candidates ?? [])]
          .find((v) => knownMeters.has(v));
        if (knownHit) decision = { action: 'auto', options: [{ value: knownHit, source: 'ocr' }] };
      }
      if (decision.action === 'manual' && !ocr.hasMeterSignal) {
        cp.excluded.push(name);
      } else if (decision.action !== 'auto') {
        const keys = identityKeys(blobHash, phash, name, blob.size);
        if (keys.some((k) => unclearSeen.has(k))) {
          // Same photo already waiting for his answer: ask once.
          cp.excluded.push(name);
          cp.index = i + 1;
          state = { ...state, done: cp.index, unclear: cp.unclear, excluded: cp.excluded };
          emit();
          updateBackgroundJob(JOB_ID, cp.index);
          continue;
        }
        for (const k of keys) unclearSeen.add(k);
        const options = [...decision.options];
        // Uncertain OCR rivals (one digit unsure) become choices too.
        for (const cand of ocr.candidates ?? []) {
          if (!options.some((o) => o.value === cand)) {
            options.push({ value: cand, source: 'ocr' });
          }
        }
        cp.unclear.push({
          fileName: name,
          photo: await compressImageFileToDataUrl(file, { ...photoCompressionBudget(), enhance: true }),
          kind: decision.action,
          options,
          gps: ocr.gps ?? null,
          blobHash,
          phash,
          fileSize: blob.size,
          reason: decision.action === 'confirm-filename'
            ? `لم تُقرأ من الصورة، واسم الملف يقترح الرقم ${decision.options[0].value} — هل هو كده صح ولا لأ؟`
            : decision.action === 'choose'
              ? 'القراءة من الصورة واسم الملف مختلفان — اختر الرقم الصحيح'
              : 'الرقم غير مؤكد من الصورة — اختر الأقرب أو اكتبه',
        });
      } else {
        const best = decision.options[0];
        if (best.source === 'barcode') cp.counts.barcode += 1;
        else if (best.source === 'ocr') cp.counts.ocr += 1;
        else cp.counts.filename += 1;
        const photo = await compressImageFileToDataUrl(file, { ...photoCompressionBudget(), enhance: true });
        // Batched confirmation saves (every 25): loading+saving the
        // whole map per photo made big batches crawl; checkpoint
        // incoming entries still protect against re-asking.
        const savedEntry: MeterConfirmation = {
          meterNumber: best.value, fileName: name,
          confirmedAt: new Date().toISOString(), phash: phash || undefined, fileSize: blob.size,
        };
        if (blobHash) confirmations[blobHash] = savedEntry;
        if (phash) confirmations[`phash:${phash}`] = savedEntry;
        if (name && blob.size) confirmations[`name:${name}:${blob.size}`] = savedEntry;
        registeredMeters.add(best.value);
        cp.incoming.push({
          meterNumber: best.value,
          source: best.source as MeterRegistryEntry['source'],
          photo,
          photoHash: photoContentHash(photo),
          gps: ocr.gps ?? null,
          fileName: name,
          registeredAt: new Date().toISOString(),
          matchedCustomerKey: null,
        });
      }
    } catch {
      cp.excluded.push(name);
    }
    cp.index = i + 1;
    state = { ...state, done: cp.index, unclear: cp.unclear, excluded: cp.excluded };
    emit();
    updateBackgroundJob(JOB_ID, cp.index);
    // Checkpoint regularly so an interruption resumes, not restarts.
    if (i % 10 === 9) await saveIdbValue(CHECKPOINT_KEY, { ...cp, queue: [] }).catch(() => false);
    await new Promise((r) => setTimeout(r, 0));
  }

  // Merge, never overwrite: confirmations made during the batch
  // (unclear-photo resolutions) must survive the batch-end save.
  const storedConfirmations = await loadMeterConfirmations();
  await saveIdbValue(CONFIRMATIONS_KEY, { ...storedConfirmations, ...confirmations }).catch(() => false);
  const saved = await loadIdbValue<MeterRegistryState>(REGISTRY_KEY);
  const merged = mergeMeterRegistry(saved?.entries ? saved : EMPTY_METER_REGISTRY, cp.incoming);
  await saveIdbValue(REGISTRY_KEY, merged.state);
  await deleteIdbValue(CHECKPOINT_KEY).catch(() => false);
  await deleteIdbValue(QUEUE_KEY).catch(() => false);
  const duplicatePhotoAlerts = merged.duplicatePhotos.map(
    (d) => `تنبيه: نفس الصورة مسجلة لعدادين مختلفين: ${d.meters.join(' و ')} — راجعها.`
  );
  const report =
    `معالجة ${cp.total} صورة: سُجّل في قائمة العدادات ${merged.added} ` +
    `(باركود ${cp.counts.barcode} · قراءة الرقم من الصورة ${cp.counts.ocr} · اسم ملف ${cp.counts.filename}) · ` +
    `مكرر ${merged.duplicates} · تحتاج تأكيدك/توضيحك ${cp.unclear.length} · مستثناة بلا عداد ${cp.excluded.length}.` +
    (confirmedReused ? ` · ${confirmedReused} صورة مؤكدة من قبل سُجّلت فورًا دون سؤال` : '') +
    (meterOcrEngineError() ? ` تنبيه: ${meterOcrEngineError()}` : '') +
    (geminiVisionError() ? ` تنبيه القراءة الذكية (API): ${geminiVisionError()}` : '') +
    (duplicatePhotoAlerts.length ? ` ${duplicatePhotoAlerts.join(' ')}` : '');
  state = {
    running: false, done: cp.total, total: cp.total, report,
    unclear: cp.unclear, excluded: cp.excluded,
    duplicatePhotoAlerts, finishedAt: Date.now(),
  };
  emit();
  finishBackgroundJob(JOB_ID, report);
}

/** Start a new bulk batch in the background. Returns immediately. */
export async function startMeterBulkJob(files: FileList | File[], knownMeters: string[] = []): Promise<void> {
  if (isBackgroundJobRunning(JOB_ID) || state.running) return;
  const list = Array.from(files as ArrayLike<File>);
  const cp: Checkpoint = {
    queue: list.map((f) => ({ name: f.name, blob: f })),
    index: 0, incoming: [], unclear: [], excluded: [],
    counts: { barcode: 0, ocr: 0, filename: 0 },
    total: list.length,
    knownMeters: [...new Set(knownMeters.map((m) => String(m).replace(/\D/g, '')).filter((m) => m.length === 8))],
  };
  await saveIdbValue(QUEUE_KEY, cp.queue).catch(() => false);
  await saveIdbValue(CHECKPOINT_KEY, { ...cp, queue: [] }).catch(() => false);
  void runCheckpoint(cp).catch(() => {
    state = { ...state, running: false };
    emit();
    finishBackgroundJob(JOB_ID, 'تعذّرت معالجة الصور — ستُستكمل من آخر نقطة عند فتح بحث العدادات.', true);
  });
}

/** Resume an interrupted batch, if a checkpoint exists. */
export async function resumeMeterBulkJobIfAny(): Promise<boolean> {
  if (state.running || isBackgroundJobRunning(JOB_ID)) return false;
  const cp = await loadIdbValue<Checkpoint>(CHECKPOINT_KEY).catch(() => null);
  if (!cp) return false;
  if (!Array.isArray(cp.queue) || cp.queue.length === 0) {
    cp.queue = (await loadIdbValue<Checkpoint['queue']>(QUEUE_KEY).catch(() => null)) ?? [];
  }
  if (!Array.isArray(cp.queue) || cp.index >= cp.queue.length) return false;
  void runCheckpoint(cp).catch(() => {
    state = { ...state, running: false };
    emit();
  });
  return true;
}
