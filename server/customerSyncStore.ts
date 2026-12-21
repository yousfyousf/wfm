import type { DurableCollectionLoadResult, KnownDurableVersion } from './durableAdapter.js';

export type CustomerSyncEntry = {
  record: Record<string, unknown>;
  seq: number;
  deleted?: boolean;
};

export type CustomerSyncStore = {
  seq: number;
  entries: Record<string, CustomerSyncEntry>;
};

export interface CustomerSyncAdapter {
  loadCollection?(collection: string): Promise<unknown>;
  loadCollectionIfChanged?(
    collection: string,
    knownVersion: KnownDurableVersion,
  ): Promise<DurableCollectionLoadResult>;
  save(collection: string, data: unknown): Promise<string | number | void>;
  saveIfVersion?(
    collection: string,
    data: unknown,
    expectedVersion: string | null,
  ): Promise<{ saved: boolean; version: string | null }>;
}

const emptyStore = (): CustomerSyncStore => ({ seq: 0, entries: {} });
const cloneStore = (store: CustomerSyncStore): CustomerSyncStore =>
  JSON.parse(JSON.stringify(store)) as CustomerSyncStore;

export function sanitizeCustomerSyncStore(raw: unknown): CustomerSyncStore {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const rawEntries = source.entries && typeof source.entries === 'object' && !Array.isArray(source.entries)
    ? source.entries as Record<string, unknown>
    : {};
  const entries: Record<string, CustomerSyncEntry> = {};
  for (const [key, value] of Object.entries(rawEntries)) {
    if (!key || key.length > 200 || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (Object.keys(entries).length >= 10_000) break;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    if (!entry.record || typeof entry.record !== 'object' || Array.isArray(entry.record)) continue;
    entries[key] = {
      record: entry.record as Record<string, unknown>,
      seq: Math.max(0, Math.floor(Number(entry.seq) || 0)),
      ...(entry.deleted === true ? { deleted: true } : {}),
    };
  }
  return { seq: Math.max(0, Math.floor(Number(source.seq) || 0)), entries };
}

export function mergeCustomerSyncStores(...sources: CustomerSyncStore[]): CustomerSyncStore {
  const merged: CustomerSyncStore = emptyStore();
  for (const source of sources) {
    merged.seq = Math.max(merged.seq, source.seq);
    for (const [key, entry] of Object.entries(source.entries)) {
      if (!merged.entries[key] || entry.seq >= merged.entries[key].seq) {
        merged.entries[key] = entry;
      }
    }
  }
  return merged;
}

function applyChanges(
  base: CustomerSyncStore,
  changed: unknown[],
  deletedKeys: string[],
): { store: CustomerSyncStore; dirty: boolean } {
  const store = cloneStore(base);
  let dirty = false;
  for (const raw of changed) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    const key = String(record.key ?? '');
    if (!key || key.length > 200 || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    store.seq += 1;
    const prev = store.entries[key]?.record;
    store.entries[key] = { record: { ...(prev ?? {}), ...record }, seq: store.seq };
    dirty = true;
  }
  for (const key of deletedKeys) {
    if (!store.entries[key]) continue;
    store.seq += 1;
    store.entries[key] = { record: { key }, seq: store.seq, deleted: true };
    dirty = true;
  }
  return { store, dirty };
}

export function createCustomerSyncRepository(options: {
  adapter?: CustomerSyncAdapter | null;
  readLocal?: () => unknown;
  writeLocal?: (store: CustomerSyncStore) => void;
  maxCasAttempts?: number;
}) {
  const adapter = options.adapter ?? null;
  const maxCasAttempts = Math.max(2, Math.min(20, options.maxCasAttempts ?? 8));
  let cached: CustomerSyncStore | null = null;
  let knownVersion: KnownDurableVersion = undefined;
  let mutationQueue: Promise<void> = Promise.resolve();

  const readLocal = (): CustomerSyncStore => {
    try {
      return sanitizeCustomerSyncStore(options.readLocal?.());
    } catch {
      return emptyStore();
    }
  };

  const writeLocal = (store: CustomerSyncStore): void => {
    try {
      options.writeLocal?.(cloneStore(store));
    } catch (error) {
      if (!adapter) throw error;
      // With a durable adapter the local file is only a cache; Postgres remains authoritative.
    }
  };

  const loadCurrent = async (): Promise<CustomerSyncStore> => {
    if (adapter?.loadCollectionIfChanged) {
      const result = await adapter.loadCollectionIfChanged('customerSync', knownVersion);
      const normalizedVersion = result.version;
      if (!result.changed && cached) {
        if (normalizedVersion !== undefined) knownVersion = normalizedVersion;
        return cloneStore(cached);
      }
      const remote = sanitizeCustomerSyncStore(result.payload);
      const baseline = cached ?? readLocal();
      cached = mergeCustomerSyncStores(baseline, remote);
      knownVersion = normalizedVersion;
      return cloneStore(cached);
    }
    if (adapter?.loadCollection) {
      const remote = sanitizeCustomerSyncStore(await adapter.loadCollection('customerSync'));
      cached = mergeCustomerSyncStores(cached ?? readLocal(), remote);
      return cloneStore(cached);
    }
    if (!cached) cached = readLocal();
    return cloneStore(cached);
  };

  const persist = async (store: CustomerSyncStore): Promise<string | null> => {
    if (!adapter) {
      writeLocal(store);
      return null;
    }
    const version = await adapter.save('customerSync', store);
    writeLocal(store);
    return version === undefined ? null : String(version);
  };

  const enqueueMutation = <T>(task: () => Promise<T>): Promise<T> => {
    const run = mutationQueue.then(task, task);
    mutationQueue = run.then(() => undefined, () => undefined);
    return run;
  };

  const commitWithCas = async (
    build: (current: CustomerSyncStore) => { store: CustomerSyncStore; result: number },
  ): Promise<number> => enqueueMutation(async () => {
    for (let attempt = 0; attempt < maxCasAttempts; attempt += 1) {
      const current = await loadCurrent();
      const { store: next, result } = build(current);
      const serializedNext = cloneStore(next);
      if (JSON.stringify(current) === JSON.stringify(serializedNext)) return result;

      if (adapter?.saveIfVersion) {
        if (knownVersion === undefined) {
          // Establish a precise expected version before attempting a conditional write.
          await loadCurrent();
        }
        const expected = knownVersion === undefined ? null : knownVersion;
        const saved = await adapter.saveIfVersion('customerSync', next, expected);
        if (!saved.saved) {
          // Invalidate the payload/version pair; the next iteration reads the latest
          // durable payload and re-applies this request's delta rather than replacing it.
          cached = null;
          knownVersion = undefined;
          continue;
        }
        cached = serializedNext;
        knownVersion = saved.version;
        writeLocal(serializedNext);
        return result;
      }

      const nextVersion = await persist(serializedNext);
      cached = serializedNext;
      if (nextVersion !== null) knownVersion = nextVersion;
      return result;
    }
    throw new Error('Customer sync changed concurrently too many times; retry the request.');
  });

  const applyBatch = async (changed: unknown[], deletedKeys: string[]) => {
    const responseRef: { current?: { store: CustomerSyncStore; dirty: boolean } } = {};
    await commitWithCas((current) => {
      responseRef.current = applyChanges(current, changed, deletedKeys);
      return { store: responseRef.current.store, result: 0 };
    });
    const response = responseRef.current;
    const store = response?.store ?? await loadCurrent();
    return { ...store, dirty: Boolean(response?.dirty) };
  };

  const restoreBackup = async (raw: unknown, selectedDeletedKeys: readonly string[] = []): Promise<number> => {
    const backup = sanitizeCustomerSyncStore(raw);
    const selected = new Set(selectedDeletedKeys);
    let restoredCount = 0;
    await commitWithCas((currentRaw) => {
      const current = cloneStore(currentRaw);
      current.seq = Math.max(current.seq, backup.seq);
      let restored = 0;
      for (const [key, incoming] of Object.entries(backup.entries)) {
        const existing = current.entries[key];
        if (!existing) {
          current.entries[key] = incoming;
          restored += incoming.deleted ? 0 : 1;
        } else if (incoming.deleted) {
          if (existing.deleted && incoming.seq > existing.seq) current.entries[key] = incoming;
        } else if (existing.deleted && selected.has(key)) {
          // An explicit per-key owner choice may revive this row. Give the
          // revival a fresh sequence so it cannot be mistaken for the old
          // tombstoned version by other devices.
          current.seq += 1;
          current.entries[key] = { ...incoming, seq: current.seq };
          delete current.entries[key].deleted;
          restored += 1;
        } else if (incoming.seq > existing.seq) {
          current.entries[key] = incoming;
        }
      }
      current.seq = Math.max(current.seq, backup.seq);
      restoredCount = restored;
      return { store: current, result: restored };
    });
    return restoredCount;
  };

  const getDiff = async (knownSeq: number) => {
    const store = await loadCurrent();
    return {
      seq: store.seq,
      incoming: Object.values(store.entries)
        .filter((entry) => entry.seq > knownSeq && !entry.deleted)
        .map((entry) => entry.record),
      deletedKeys: Object.entries(store.entries)
        .filter(([, entry]) => entry.seq > knownSeq && entry.deleted)
        .map(([key]) => key),
    };
  };

  return { loadCurrent, applyBatch, restoreBackup, getDiff };
}
