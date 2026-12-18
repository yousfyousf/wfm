/**
 * Parallel Excel import pool (Youssef 2026-12-18): 10-20 files must be
 * fast AND never freeze the UI. Files are parsed in up to 4 Web
 * Workers with the fast value-only reader; if Workers are unavailable
 * (old WebView, tests) it falls back to the same fast reader on the
 * main thread, yielding between files. Cancel terminates the workers
 * (checkpoint/resume lives in the caller); a worker that dies or hangs
 * past the watchdog is respawned and its file retried once.
 */
import { readXlsxFast, type FastSheet } from './fastXlsx';
import {
  parseCustomerRows,
  parseSupplementaryRows,
  applySupplementaryImport,
  type CustomerRecord,
} from './customerInfoTemplate';
import type { ExcelWorkerRequest } from '../workers/excelImportWorker';

export interface ParsedCustomerFile {
  label: string;
  executionDate: string | null;
  headers: string[];
  records: CustomerRecord[];
}

export class ExcelImportCancelled extends Error {
  constructor() { super('أُلغيت عملية الاستيراد.'); this.name = 'ExcelImportCancelled'; }
}

const FILE_WATCHDOG_MS = 180_000;

/**
 * Use the machine hard during big work (Youssef 2026-12-18): workers
 * scale with CPU cores and reported memory instead of a timid cap of
 * 4, leaving cores free so the UI stays responsive.
 */
export function importWorkerCount(cores?: number, deviceMemoryGb?: number): number {
  const c = Math.max(1, Math.floor(cores ?? 4));
  let count = Math.min(16, Math.max(2, c - 2));
  if (deviceMemoryGb !== undefined && deviceMemoryGb > 0) {
    if (deviceMemoryGb <= 2) count = Math.min(count, 2);
    else if (deviceMemoryGb <= 4) count = Math.min(count, 4);
    else if (deviceMemoryGb <= 8) count = Math.min(count, 8);
  }
  return count;
}

function deviceWorkerCount(): number {
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : undefined;
  return importWorkerCount(nav?.hardwareConcurrency, nav?.deviceMemory);
}

interface PendingTask {
  req: Omit<ExcelWorkerRequest, 'id'>;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  retried: boolean;
}

class Pool {
  private workers: Worker[] = [];
  private idle: Worker[] = [];
  private busy = new Map<Worker, { task: PendingTask; timer: ReturnType<typeof setTimeout> }>();
  private queue: PendingTask[] = [];
  private seq = 0;
  private cancelled = false;
  private workerSupported: boolean | null = null;

  private spawn(): Worker | null {
    try {
      const w = new Worker(new URL('../workers/excelImportWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent) => this.onResult(w, e.data);
      w.onerror = () => this.onWorkerDeath(w);
      this.workers.push(w);
      return w;
    } catch {
      return null;
    }
  }

  private ensureWorkers(): boolean {
    if (this.workerSupported === false) return false;
    if (typeof Worker === 'undefined') { this.workerSupported = false; return false; }
    while (this.workers.length < deviceWorkerCount()) {
      const w = this.spawn();
      if (!w) break;
      this.idle.push(w);
    }
    this.workerSupported = this.workers.length > 0;
    return this.workerSupported;
  }

  private onResult(w: Worker, data: { id: number; ok: boolean; result?: unknown; error?: string }) {
    const entry = this.busy.get(w);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.busy.delete(w);
    this.idle.push(w);
    if (data.ok) entry.task.resolve(data.result);
    else entry.task.reject(new Error(data.error || 'تعذّرت قراءة الملف.'));
    this.pump();
  }

  private onWorkerDeath(w: Worker) {
    const entry = this.busy.get(w);
    if (entry) {
      clearTimeout(entry.timer);
      this.busy.delete(w);
      // Recover automatically: retry the file once on a fresh worker.
      if (!entry.task.retried && !this.cancelled) {
        entry.task.retried = true;
        this.queue.unshift(entry.task);
      } else {
        entry.task.reject(new Error('توقفت معالجة الملف — حاول مرة أخرى.'));
      }
    }
    this.workers = this.workers.filter((x) => x !== w);
    this.idle = this.idle.filter((x) => x !== w);
    try { w.terminate(); } catch { /* already dead */ }
    if (!this.cancelled && this.queue.length) {
      const fresh = this.spawn();
      if (fresh) this.idle.push(fresh);
    }
    this.pump();
  }

  private pump() {
    while (!this.cancelled && this.idle.length && this.queue.length) {
      const w = this.idle.pop()!;
      const task = this.queue.shift()!;
      const id = ++this.seq;
      const timer = setTimeout(() => this.onWorkerDeath(w), FILE_WATCHDOG_MS);
      this.busy.set(w, { task, timer });
      const transfer: Transferable[] = task.req.buffer ? [task.req.buffer] : [];
      w.postMessage({ ...task.req, id }, transfer);
    }
  }

  run<T>(req: Omit<ExcelWorkerRequest, 'id'>): Promise<T> {
    if (this.cancelled) return Promise.reject(new ExcelImportCancelled());
    if (!this.ensureWorkers()) return this.runOnMainThread<T>(req);
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ req, resolve: resolve as (v: unknown) => void, reject, retried: false });
      this.pump();
    });
  }

  /** Same fast reader, chunked with yields so the UI breathes. */
  private async runOnMainThread<T>(req: Omit<ExcelWorkerRequest, 'id'>): Promise<T> {
    await new Promise((r) => setTimeout(r, 0));
    if (this.cancelled) throw new ExcelImportCancelled();
    const sheets = await readXlsxFast(req.buffer);
    if (req.kind === 'customerFile') {
      const parsed = parseCustomerRows(sheets[0]?.rows ?? []);
      return { label: req.name, executionDate: parsed.executionDate, headers: parsed.headers, records: parsed.records } as T;
    }
    if (req.kind === 'sheets') return sheets as T;
    let records = req.records ?? [];
    let total = 0, matched = 0, filled = 0, notInCustomers = 0, conflicts = 0;
    for (const sheet of sheets) {
      try {
        const applied = applySupplementaryImport(records, parseSupplementaryRows(sheet.rows));
        records = applied.records;
        total += applied.summary.total; matched += applied.summary.matched;
        filled += applied.summary.filled; notInCustomers += applied.summary.notInCustomers;
        conflicts += applied.summary.conflicts.length;
      } catch { /* skip sheet */ }
      await new Promise((r) => setTimeout(r, 0));
    }
    return { records, total, matched, filled, notInCustomers, conflicts } as T;
  }

  cancel() {
    this.cancelled = true;
    for (const task of this.queue) task.reject(new ExcelImportCancelled());
    this.queue = [];
    for (const [w, entry] of this.busy) {
      clearTimeout(entry.timer);
      entry.task.reject(new ExcelImportCancelled());
      try { w.terminate(); } catch { /* ignore */ }
    }
    for (const w of this.idle) { try { w.terminate(); } catch { /* ignore */ } }
    this.workers = []; this.idle = []; this.busy.clear();
  }
}

let activePool: Pool | null = null;

/** Cancel the running Excel import (workers terminated immediately). */
export function cancelExcelImport(): void {
  activePool?.cancel();
  activePool = null;
}

/**
 * Parse customer Excel files in parallel. `onFileDone` fires per file
 * (real progress + checkpoint point) with snapshots completed so far.
 */
export async function parseCustomerFilesFast(
  files: Array<File | { index: number; file: File }>,
  onFileDone?: (done: number, total: number, snapshot: ParsedCustomerFile, index: number) => void | Promise<void>,
): Promise<ParsedCustomerFile[]> {
  const pool = new Pool();
  activePool = pool;
  let done = 0;
  const entries = files.map((f, i) => ('file' in f ? f : { index: i, file: f }));
  const results: ParsedCustomerFile[] = new Array(entries.length);
  let cursor = 0;
  try {
    // Bounded dispatch: a file's buffer is read only when a worker
    // slot is free. Loading all 63 buffers at once hung the app.
    const lanes = Math.max(1, Math.min(deviceWorkerCount(), entries.length));
    await Promise.all(Array.from({ length: lanes }, async () => {
      for (;;) {
        const slot = cursor++;
        if (slot >= entries.length) return;
        const { index, file } = entries[slot];
        const buffer = await file.arrayBuffer();
        const snapshot = await pool.run<ParsedCustomerFile>({ kind: 'customerFile', name: file.name, buffer });
        results[slot] = snapshot;
        done += 1;
        await onFileDone?.(done, entries.length, snapshot, index);
      }
    }));
    return results;
  } finally {
    if (activePool === pool) activePool = null;
    pool.cancel();
  }
}

/** All worksheet rows of one file, parsed off the main thread. */
export async function readWorkbookSheetsFast(file: File): Promise<FastSheet[]> {
  const pool = new Pool();
  activePool = pool;
  try {
    return await pool.run<FastSheet[]>({ kind: 'sheets', name: file.name, buffer: await file.arrayBuffer() });
  } finally {
    if (activePool === pool) activePool = null;
    pool.cancel();
  }
}

export interface SupplementaryOutcome {
  records: CustomerRecord[];
  total: number; matched: number; filled: number; notInCustomers: number; conflicts: number;
  matchedByName: number; ambiguousNames: Array<{ name: string; candidates: number }>;
}

/** GIZA-style supplementary file: parse + match entirely in a worker. */
export async function applySupplementaryFileFast(
  file: File,
  records: CustomerRecord[],
): Promise<SupplementaryOutcome> {
  const pool = new Pool();
  activePool = pool;
  try {
    return await pool.run<SupplementaryOutcome>({
      kind: 'supplementary', name: file.name, buffer: await file.arrayBuffer(), records,
    });
  } finally {
    if (activePool === pool) activePool = null;
    pool.cancel();
  }
}
