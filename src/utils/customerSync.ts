/**
 * Customer-data cross-device sync, diff-only (Youssef 2026-12-18):
 * only records whose hash changed since the last sync are uploaded,
 * and only records changed on the server since our version are
 * downloaded — never the full 6,440-record payload, so the free
 * Neon quota is not burned. Data-saver mode defers photo payloads.
 */

export interface CustomerSyncRecord {
  key: string;
  [field: string]: unknown;
}

export function hashCustomerRecord(record: CustomerSyncRecord, includePhotos = true): string {
  const copy: Record<string, unknown> = { ...record };
  if (!includePhotos) delete copy.photos;
  const text = JSON.stringify(copy);
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

export function diffSyncRecords(
  records: CustomerSyncRecord[],
  lastHashes: Record<string, string>,
  includePhotos = true
): { changed: CustomerSyncRecord[]; deletedKeys: string[]; hashes: Record<string, string> } {
  const hashes: Record<string, string> = {};
  const changed: CustomerSyncRecord[] = [];
  for (const record of records) {
    const hash = hashCustomerRecord(record, includePhotos);
    hashes[record.key] = hash;
    if (lastHashes[record.key] !== hash) {
      changed.push(includePhotos ? record : { ...record, photos: undefined });
    }
  }
  const currentKeys = new Set(records.map((r) => r.key));
  const deletedKeys = Object.keys(lastHashes).filter((k) => !currentKeys.has(k));
  return { changed, deletedKeys, hashes };
}

/** Merge server records into local ones; server copy wins per key,
 * local-only records and local photos (when server deferred them)
 * are preserved. Tombstones remove only their key. */
export function mergeSyncedCustomerRecords<T extends CustomerSyncRecord>(
  local: T[],
  incoming: CustomerSyncRecord[],
  deletedKeys: string[]
): T[] {
  const byKey = new Map(local.map((r) => [r.key, r]));
  for (const record of incoming) {
    const existing = byKey.get(record.key);
    const merged = { ...(existing ?? {}), ...record } as T;
    if (!record.photos && (existing as any)?.photos) (merged as any).photos = (existing as any).photos;
    byKey.set(record.key, merged);
  }
  for (const key of deletedKeys) byKey.delete(key);
  return [...byKey.values()];
}

const DATA_SAVER_KEY = 'balaghat_data_saver_v1';

export function isDataSaverOn(): boolean {
  try {
    const stored = localStorage.getItem(DATA_SAVER_KEY);
    if (stored !== null) return stored === '1';
    // Default on for metered/slow connections.
    const conn = (navigator as any)?.connection;
    return Boolean(conn?.saveData || /2g/.test(String(conn?.effectiveType ?? '')));
  } catch {
    return false;
  }
}

export function setDataSaver(on: boolean): void {
  try { localStorage.setItem(DATA_SAVER_KEY, on ? '1' : '0'); } catch { /* ignore */ }
}

/** Photo compression budget: smaller in data-saver mode. */
export function photoCompressionBudget(): { maxSide: number; maxDataUrlLength: number } {
  return isDataSaverOn()
    ? { maxSide: 560, maxDataUrlLength: 90_000 }
    : { maxSide: 800, maxDataUrlLength: 220_000 };
}
