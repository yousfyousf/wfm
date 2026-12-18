/**
 * Per-file import checkpoint (Youssef 2026-12-18, 63-file batch):
 * the old checkpoint re-saved ALL done snapshots + remaining Files on
 * every completed file — O(n²) IndexedDB serialization that hung the
 * app, and unawaited writes could land out of order so resume redid
 * finished files. Now: source files stored ONCE, each finished file
 * stored under its own key, tiny progress meta, writes serialized.
 * Resume re-parses only files with no done entry — never finished work.
 */
import { deleteIdbValue, listIdbKeys, loadIdbValue, saveIdbValue } from './appStorage';
import type { ParsedCustomerFile } from './excelImportPool';

export interface CheckpointStorage {
  save(key: string, value: unknown): Promise<unknown>;
  load<T>(key: string): Promise<T | null>;
  remove(key: string): Promise<unknown>;
  keys(): Promise<string[]>;
}

const idbStorage: CheckpointStorage = {
  save: (k, v) => saveIdbValue(k, v, { allowEmptyOverwrite: true }),
  load: (k) => loadIdbValue(k),
  remove: (k) => deleteIdbValue(k),
  keys: () => listIdbKeys(),
};

const META_KEY = 'balaghat_idb_customer_import_checkpoint_v2_meta';
const FILES_KEY = 'balaghat_idb_customer_import_checkpoint_v2_files';
const DONE_PREFIX = 'balaghat_idb_customer_import_checkpoint_v2_done_';
const LEGACY_KEY = 'balaghat_idb_customer_import_checkpoint_v1';

interface CheckpointMeta {
  total: number;
  startedAt: string;
  doneIndexes: number[];
}

export interface ResumableImport {
  /** Files still needing parsing, with their original indexes. */
  remaining: Array<{ index: number; file: File }>;
  /** Already-parsed snapshots by original index — never re-parsed. */
  done: Map<number, ParsedCustomerFile>;
  total: number;
  startedAt: string;
}

export class CustomerImportCheckpoint {
  private writeChain: Promise<unknown> = Promise.resolve();
  private doneIndexes = new Set<number>();

  constructor(
    private storage: CheckpointStorage = idbStorage,
    private total = 0,
    private startedAt = new Date().toISOString(),
  ) {}

  private enqueue(fn: () => Promise<unknown>): Promise<unknown> {
    this.writeChain = this.writeChain.then(fn, fn);
    return this.writeChain;
  }

  /** Store source files once + fresh meta. Clears any older checkpoint. */
  async begin(files: File[], alreadyDone: Map<number, ParsedCustomerFile> = new Map()): Promise<void> {
    this.total = files.length;
    this.doneIndexes = new Set(alreadyDone.keys());
    await this.clearStored();
    await this.storage.save(FILES_KEY, files);
    for (const [index, snapshot] of alreadyDone) {
      await this.storage.save(`${DONE_PREFIX}${index}`, snapshot);
    }
    await this.saveMeta();
  }

  private async saveMeta(): Promise<void> {
    const meta: CheckpointMeta = {
      total: this.total,
      startedAt: this.startedAt,
      doneIndexes: [...this.doneIndexes].sort((a, b) => a - b),
    };
    await this.storage.save(META_KEY, meta);
  }

  /** Checkpoint ONE finished file; awaited + serialized, no races. */
  markDone(index: number, snapshot: ParsedCustomerFile): Promise<unknown> {
    this.doneIndexes.add(index);
    return this.enqueue(async () => {
      await this.storage.save(`${DONE_PREFIX}${index}`, snapshot);
      await this.saveMeta();
    });
  }

  private async clearStored(): Promise<void> {
    const keys = await this.storage.keys().catch(() => [] as string[]);
    await Promise.all([
      this.storage.remove(META_KEY),
      this.storage.remove(FILES_KEY),
      this.storage.remove(LEGACY_KEY),
      ...keys.filter((k) => k.startsWith(DONE_PREFIX)).map((k) => this.storage.remove(k)),
    ]);
  }

  async clear(): Promise<void> {
    await this.writeChain.catch(() => undefined);
    await this.clearStored();
  }

  /** Load an interrupted import, or null. Done files are excluded. */
  static async load(storage: CheckpointStorage = idbStorage): Promise<ResumableImport | null> {
    const meta = await storage.load<CheckpointMeta>(META_KEY);
    if (!meta || !meta.total) return null;
    const files = await storage.load<File[]>(FILES_KEY);
    if (!Array.isArray(files) || files.length !== meta.total) return null;
    const done = new Map<number, ParsedCustomerFile>();
    for (const index of meta.doneIndexes ?? []) {
      const snapshot = await storage.load<ParsedCustomerFile>(`${DONE_PREFIX}${index}`);
      if (snapshot) done.set(index, snapshot);
    }
    if (done.size >= meta.total) return null;
    const remaining = files
      .map((file, index) => ({ index, file }))
      .filter(({ index }) => !done.has(index));
    return { remaining, done, total: meta.total, startedAt: meta.startedAt };
  }
}
