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
import { parseCustomerSheets, parseCustomerWorkbookFast } from './customerWorkbookParse';
import { estimateXlsxXmlUncompressedBytes } from './xlsxZipEstimate';
import {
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
 * Bound Excel workers by both CPU and memory. Parsing retains expanded
 * workbook structures, so a single-core/2GB device must not be forced to
 * run two concurrent parses. Missing memory telemetry is treated
 * conservatively because several mobile browsers do not expose it.
 */
export function importWorkerCount(cores?: number, deviceMemoryGb?: number): number {
  const c = typeof cores === 'number' && Number.isFinite(cores) && cores > 0
    ? Math.max(1, Math.floor(cores))
    : 4;
  const memoryKnown = typeof deviceMemoryGb === 'number' && Number.isFinite(deviceMemoryGb) && deviceMemoryGb > 0;
  // Leave capacity for the UI thread; never force more workers than cores.
  let count = Math.min(8, c, Math.max(1, Math.ceil(c / 2)));
  if (!memoryKnown) count = Math.min(count, 2);
  else if (deviceMemoryGb! <= 2) count = Math.min(count, 1);
  else if (deviceMemoryGb! <= 4) count = Math.min(count, 2);
  else if (deviceMemoryGb! <= 8) count = Math.min(count, 6);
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
    if (req.kind === 'customerFile') {
      return await parseCustomerWorkbookFast(req.buffer, req.name) as T;
    }
    const sheets = await readXlsxFast(req.buffer);
    if (req.kind === 'sheets') return sheets as T;
    return await applySupplementarySheets(sheets, req.records ?? []) as T;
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
 * Select safe parallel lanes from both compressed file sizes and exact XML
 * uncompressed sizes read from standard XLSX ZIP Central Directory metadata.
 * The 16 MiB XML guardrail is below the measured ~21.9 MiB 9k×57 workload:
 * allow at most two lanes only when the browser reports >=8 GiB; otherwise
 * process one file at a time. This is a concurrency cap, not an RSS estimate
 * or expansion-ratio model. Unknown/invalid metadata always falls back to one
 * lane; compressed-size tiers remain an additional cap for smaller XML sets.
 */
export function customerImportLanes(
  sizes: number[],
  cores?: number,
  deviceMemoryGb?: number,
  expandedXmlBytes?: Array<number | null>,
): number {
  if (!sizes.length) return 1;
  if (!sizes.every((size) => Number.isSafeInteger(size) && size >= 0)) return 1;
  const biggest = Math.max(...sizes);
  let cap = 6;
  if (biggest > 15 * 1024 * 1024) cap = 2;
  else if (biggest > 6 * 1024 * 1024) cap = 3;
  else if (biggest > 3 * 1024 * 1024) cap = 4;

  const xmlMetadataKnown = expandedXmlBytes?.length === sizes.length &&
    expandedXmlBytes.every((size) => Number.isSafeInteger(size) && size! >= 0);
  if (!xmlMetadataKnown) {
    cap = 1;
  } else {
    const biggestXml = Math.max(...expandedXmlBytes as number[]);
    if (biggestXml >= 16 * 1024 * 1024) {
      const highMemoryKnown = typeof deviceMemoryGb === 'number' && Number.isFinite(deviceMemoryGb) && deviceMemoryGb >= 8;
      cap = Math.min(cap, highMemoryKnown ? 2 : 1);
    }
  }
  return Math.max(1, Math.min(importWorkerCount(cores, deviceMemoryGb), sizes.length, cap));
}

const ZIP_PREFLIGHT_CONCURRENCY = 4;

async function estimateImportXmlSizes(files: File[]): Promise<Array<number | null>> {
  const estimates: Array<number | null> = [];
  // Bound metadata reads so a large selection cannot allocate many directory
  // buffers simultaneously. Promise.all preserves the source file ordering.
  for (let start = 0; start < files.length; start += ZIP_PREFLIGHT_CONCURRENCY) {
    const batch = files.slice(start, start + ZIP_PREFLIGHT_CONCURRENCY);
    estimates.push(...await Promise.all(batch.map((file) => estimateXlsxXmlUncompressedBytes(file))));
  }
  return estimates;
}

function isOleXls(buffer: ArrayBuffer): boolean {
  const b = new Uint8Array(buffer.slice(0, 8));
  return b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;
}

const cellToValue = (value: unknown): unknown => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) return v.richText.map((r: any) => r?.text ?? '').join('');
    if ('result' in v) return cellToValue(v.result);
    if ('text' in v) return String(v.text ?? '');
    return '';
  }
  return value;
};

/** ExcelJS fallback: handles xlsx variants the fast XML scan rejects. */
async function readSheetsWithExcelJs(buffer: ArrayBuffer): Promise<FastSheet[]> {
  const { loadExcelJS } = await import('./exceljsLazy');
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  await workbook.xlsx.load(buffer as Parameters<typeof workbook.xlsx.load>[0]);
  return workbook.worksheets.map((ws) => {
    const rows: unknown[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const values = (row.values as unknown[]).slice(1).map(cellToValue);
      while (rows.length < rowNumber - 1) rows.push([]);
      rows[rowNumber - 1] = values;
    });
    return { name: ws.name, rows };
  });
}

/**
 * Legacy .xls (OLE/BIFF) fallback via SheetJS, loaded lazily and only
 * for that format — the upload inputs accept .xls but the fast reader
 * and ExcelJS only understand .xlsx, so one .xls file used to fail
 * the whole batch with a cryptic zip error.
 */
async function readSheetsWithSheetJs(buffer: ArrayBuffer): Promise<FastSheet[]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true });
  return workbook.SheetNames.map((sheetName) => ({
    name: sheetName,
    rows: (XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1, raw: true, defval: '',
    }) as unknown[][]).map((row) => row.map(cellToValue)),
  }));
}

/**
 * Every worksheet through every route (coords/readings/supplementary
 * uploads accept .xls too and hit the same failure).
 */
export async function parseWorkbookSheetsWithFallbacks(
  buffer: ArrayBuffer,
  name: string,
): Promise<FastSheet[]> {
  if (isOleXls(buffer) || /\.xls$/i.test(name)) return readSheetsWithSheetJs(buffer);
  try {
    return await readXlsxFast(buffer);
  } catch {
    return readSheetsWithExcelJs(buffer);
  }
}

/**
 * One customer file through every route, cheapest first: fast XML
 * scan, then ExcelJS, then SheetJS for legacy .xls. Throws one clear
 * Arabic error naming the file only when every route fails.
 */
export async function parseCustomerBufferWithFallbacks(
  buffer: ArrayBuffer,
  name: string,
): Promise<ParsedCustomerFile> {
  if (isOleXls(buffer) || /\.xls$/i.test(name)) {
    try {
      return parseCustomerSheets(await readSheetsWithSheetJs(buffer), name);
    } catch (e) {
      throw new Error(`تعذّرت قراءة «${name}»: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  try {
    return await parseCustomerWorkbookFast(buffer, name);
  } catch (fastError) {
    try {
      return parseCustomerSheets(await readSheetsWithExcelJs(buffer), name);
    } catch {
      const reason = fastError instanceof Error ? fastError.message : String(fastError);
      throw new Error(`تعذّرت قراءة «${name}»: ${reason}`);
    }
  }
}

export interface CustomerFileFailure {
  index: number;
  name: string;
  error: string;
}

export interface CustomerFilesOutcome {
  snapshots: Array<{ index: number; snapshot: ParsedCustomerFile }>;
  failures: CustomerFileFailure[];
}

/**
 * Parse customer Excel files in parallel, isolated per file
 * (Youssef 2026-12-18: 3 files, 2 done, the third failed everything
 * and resume looped on the same failure). One bad file never kills
 * the batch: it is retried once on the main thread through every
 * fallback route, and only then reported by name while the rest
 * proceed. `onFileDone` fires per success (checkpoint point).
 */
export async function parseCustomerFilesFast(
  files: Array<File | { index: number; file: File }>,
  onFileDone?: (done: number, total: number, snapshot: ParsedCustomerFile, index: number) => void | Promise<void>,
  onFileRetry?: (name: string) => void,
): Promise<CustomerFilesOutcome> {
  const pool = new Pool();
  activePool = pool;
  let done = 0;
  const entries = files.map((f, i) => ('file' in f ? f : { index: i, file: f }));
  const snapshots: CustomerFilesOutcome['snapshots'] = [];
  const failures: CustomerFileFailure[] = [];
  let cursor = 0;
  // Main-thread retries run one at a time: parallel heavy parses on
  // the UI thread are exactly the freeze/OOM this pool exists to avoid.
  let retryChain: Promise<unknown> = Promise.resolve();
  const retryOnMainThread = (file: File): Promise<ParsedCustomerFile> => {
    const run = retryChain.then(async () => {
      onFileRetry?.(file.name);
      // Re-read: the worker buffer was transferred (detached) away.
      return parseCustomerBufferWithFallbacks(await file.arrayBuffer(), file.name);
    });
    retryChain = run.catch(() => undefined);
    return run;
  };
  try {
    // Bounded dispatch: a file's buffer is read only when a worker
    // slot is free. Loading all 63 buffers at once hung the app.
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : undefined;
    const expandedXmlBytes = await estimateImportXmlSizes(entries.map((entry) => entry.file));
    const lanes = customerImportLanes(
      entries.map((e) => e.file.size), nav?.hardwareConcurrency, nav?.deviceMemory, expandedXmlBytes,
    );
    await Promise.all(Array.from({ length: lanes }, async () => {
      for (;;) {
        const slot = cursor++;
        if (slot >= entries.length) return;
        const { index, file } = entries[slot];
        let snapshot: ParsedCustomerFile;
        try {
          const buffer = await file.arrayBuffer();
          snapshot = await pool.run<ParsedCustomerFile>({ kind: 'customerFile', name: file.name, buffer });
        } catch (e) {
          if (e instanceof ExcelImportCancelled) throw e;
          try {
            snapshot = await retryOnMainThread(file);
          } catch (retryError) {
            failures.push({
              index,
              name: file.name,
              error: retryError instanceof Error ? retryError.message : String(retryError),
            });
            continue;
          }
        }
        snapshots.push({ index, snapshot });
        done += 1;
        await onFileDone?.(done, entries.length, snapshot, index);
      }
    }));
    snapshots.sort((a, b) => a.index - b.index);
    failures.sort((a, b) => a.index - b.index);
    return { snapshots, failures };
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
  } catch (e) {
    if (e instanceof ExcelImportCancelled) throw e;
    return parseWorkbookSheetsWithFallbacks(await file.arrayBuffer(), file.name);
  } finally {
    if (activePool === pool) activePool = null;
    pool.cancel();
  }
}

async function applySupplementarySheets(
  sheets: FastSheet[],
  initial: CustomerRecord[],
): Promise<SupplementaryOutcome> {
  let records = initial;
  let total = 0, matched = 0, filled = 0, notInCustomers = 0, conflicts = 0, matchedByName = 0;
  const ambiguousNames: Array<{ name: string; candidates: number }> = [];
  for (const sheet of sheets) {
    try {
      const applied = applySupplementaryImport(records, parseSupplementaryRows(sheet.rows));
      records = applied.records;
      total += applied.summary.total; matched += applied.summary.matched;
      filled += applied.summary.filled; notInCustomers += applied.summary.notInCustomers;
      conflicts += applied.summary.conflicts.length;
      matchedByName += applied.summary.matchedByName;
      ambiguousNames.push(...applied.summary.ambiguousNames);
    } catch { /* skip sheet */ }
    await new Promise((r) => setTimeout(r, 0));
  }
  return { records, total, matched, filled, notInCustomers, conflicts, matchedByName, ambiguousNames };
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
  } catch (e) {
    if (e instanceof ExcelImportCancelled) throw e;
    const sheets = await parseWorkbookSheetsWithFallbacks(await file.arrayBuffer(), file.name);
    return applySupplementarySheets(sheets, records);
  } finally {
    if (activePool === pool) activePool = null;
    pool.cancel();
  }
}
