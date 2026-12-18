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
  type MeterRegistryEntry, type MeterRegistryState,
} from './meterBarcode';
import { readMeterPhotoByOcr, meterOcrEngineError } from './meterOcr';
import {
  startBackgroundJob, updateBackgroundJob, finishBackgroundJob,
  isBackgroundJobRunning,
} from './backgroundJobs';

export const REGISTRY_KEY = 'balaghat_idb_meter_registry_v1';
/** Permanent confirmations: photo hash -> meter number Youssef
 *  confirmed (or auto-registered). Never ask about the same
 *  photo/meter again, even after re-upload or reopening the app. */
export const CONFIRMATIONS_KEY = 'balaghat_idb_meter_confirmations_v1';
export type MeterConfirmations = Record<string, { meterNumber: string; fileName: string; confirmedAt: string }>;

export async function loadMeterConfirmations(): Promise<MeterConfirmations> {
  return (await loadIdbValue<MeterConfirmations>(CONFIRMATIONS_KEY).catch(() => null)) ?? {};
}

export async function saveMeterConfirmation(
  photoHash: string,
  meterNumber: string,
  fileName: string
): Promise<void> {
  if (!photoHash || !/^\d{8}$/.test(meterNumber.replace(/\D/g, ''))) return;
  const all = await loadMeterConfirmations();
  all[photoHash] = { meterNumber, fileName, confirmedAt: new Date().toISOString() };
  await saveIdbValue(CONFIRMATIONS_KEY, all).catch(() => false);
}
const CHECKPOINT_KEY = 'balaghat_idb_meter_bulk_checkpoint_v1';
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

  for (let i = cp.index; i < cp.queue.length; i++) {
    const { name, blob } = cp.queue[i];
    const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
    try {
      const blobHash = await blobContentHash(blob).catch(() => '');
      const confirmed = blobHash ? confirmations[blobHash] : undefined;
      if (confirmed?.meterNumber) {
        // Confirmed before: register instantly, never ask again.
        confirmedReused += 1;
        const photo = await compressImageFileToDataUrl(file, photoCompressionBudget());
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
      const code = await decodeMeterBarcode(file).catch(() => null);
      const ocr = code
        ? { number: '', hasMeterSignal: true, gps: null, candidates: [] as string[] }
        : await readMeterPhotoByOcr(file).catch(() => ({
            number: '', hasMeterSignal: false, gps: null, candidates: [] as string[],
          }));
      const decision = classifyBulkPhoto(code, name, ocr.number, ocr.candidates);
      if (decision.action === 'manual' && !ocr.hasMeterSignal) {
        cp.excluded.push(name);
      } else if (decision.action !== 'auto') {
        const options = [...decision.options];
        // Uncertain OCR rivals (one digit unsure) become choices too.
        for (const cand of ocr.candidates ?? []) {
          if (!options.some((o) => o.value === cand)) {
            options.push({ value: cand, source: 'ocr' });
          }
        }
        cp.unclear.push({
          fileName: name,
          photo: await compressImageFileToDataUrl(file, photoCompressionBudget()),
          kind: decision.action,
          options,
          gps: ocr.gps ?? null,
          blobHash,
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
        const photo = await compressImageFileToDataUrl(file, photoCompressionBudget());
        if (blobHash) {
          confirmations[blobHash] = { meterNumber: best.value, fileName: name, confirmedAt: new Date().toISOString() };
        }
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
    if (i % 5 === 4) await saveIdbValue(CHECKPOINT_KEY, cp).catch(() => false);
    await new Promise((r) => setTimeout(r, 0));
  }

  await saveIdbValue(CONFIRMATIONS_KEY, confirmations).catch(() => false);
  const saved = await loadIdbValue<MeterRegistryState>(REGISTRY_KEY);
  const merged = mergeMeterRegistry(saved?.entries ? saved : EMPTY_METER_REGISTRY, cp.incoming);
  await saveIdbValue(REGISTRY_KEY, merged.state);
  await deleteIdbValue(CHECKPOINT_KEY).catch(() => false);
  const duplicatePhotoAlerts = merged.duplicatePhotos.map(
    (d) => `تنبيه: نفس الصورة مسجلة لعدادين مختلفين: ${d.meters.join(' و ')} — راجعها.`
  );
  const report =
    `معالجة ${cp.total} صورة: سُجّل في قائمة العدادات ${merged.added} ` +
    `(باركود ${cp.counts.barcode} · قراءة الرقم من الصورة ${cp.counts.ocr} · اسم ملف ${cp.counts.filename}) · ` +
    `مكرر ${merged.duplicates} · تحتاج تأكيدك/توضيحك ${cp.unclear.length} · مستثناة بلا عداد ${cp.excluded.length}.` +
    (confirmedReused ? ` · ${confirmedReused} صورة مؤكدة من قبل سُجّلت فورًا دون سؤال` : '') +
    (meterOcrEngineError() ? ` تنبيه: ${meterOcrEngineError()}` : '') +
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
export async function startMeterBulkJob(files: FileList | File[]): Promise<void> {
  if (isBackgroundJobRunning(JOB_ID) || state.running) return;
  const list = Array.from(files as ArrayLike<File>);
  const cp: Checkpoint = {
    queue: list.map((f) => ({ name: f.name, blob: f })),
    index: 0, incoming: [], unclear: [], excluded: [],
    counts: { barcode: 0, ocr: 0, filename: 0 },
    total: list.length,
  };
  await saveIdbValue(CHECKPOINT_KEY, cp).catch(() => false);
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
  if (!cp || !Array.isArray(cp.queue) || cp.index >= cp.queue.length) return false;
  void runCheckpoint(cp).catch(() => {
    state = { ...state, running: false };
    emit();
  });
  return true;
}
