/**
 * شواهد الحذف الدائم (tombstones):
 * القالب أو العمود الذي يحذفه المستخدم لا يرجع بعد إعادة تشغيل البرنامج،
 * لا من نسخة IndexedDB قديمة ولا من Snapshot مزامنة أقدم من الحذف.
 * إعادة الإضافة الصريحة من المستخدم تمسح الشاهد.
 */

export const DELETED_TEMPLATE_TABS_KEY = 'balaghat_deleted_template_tabs_v1';
export const DELETED_CUSTOM_COLUMNS_KEY = 'balaghat_deleted_custom_columns_v1';

const MAX_TOMBSTONES = 500;

export interface TombstoneEntry {
  id: string;
  name?: string;
  deletedAt: string;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadTombstones(
  key: string,
  storage: StorageLike | null = defaultStorage()
): TombstoneEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is TombstoneEntry =>
        Boolean(e) &&
        typeof e === 'object' &&
        typeof (e as TombstoneEntry).id === 'string' &&
        (e as TombstoneEntry).id.trim().length > 0
    );
  } catch {
    return [];
  }
}

function saveTombstones(
  key: string,
  entries: TombstoneEntry[],
  storage: StorageLike | null
): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(entries.slice(-MAX_TOMBSTONES)));
  } catch {
    // ignore quota errors; in-memory state still reflects the deletion
  }
}

export function addTombstone(
  key: string,
  id: string,
  name?: string,
  storage: StorageLike | null = defaultStorage()
): TombstoneEntry[] {
  const cleanId = (id || '').trim();
  if (!cleanId) return loadTombstones(key, storage);
  const next = loadTombstones(key, storage).filter((e) => e.id !== cleanId);
  next.push({ id: cleanId, name, deletedAt: new Date().toISOString() });
  saveTombstones(key, next, storage);
  return next;
}

function normalizeTombstoneName(raw: string | undefined): string {
  return String(raw || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function clearTombstone(
  key: string,
  idOrName: string,
  storage: StorageLike | null = defaultStorage()
): void {
  const clean = (idOrName || '').trim();
  if (!clean) return;
  const cleanNorm = normalizeTombstoneName(clean);
  const current = loadTombstones(key, storage);
  const next = current.filter(
    (e) =>
      e.id !== clean &&
      (e.name || '').trim() !== clean &&
      (!cleanNorm || normalizeTombstoneName(e.name) !== cleanNorm)
  );
  if (next.length !== current.length) saveTombstones(key, next, storage);
}

export function tombstoneIdSet(
  key: string,
  storage: StorageLike | null = defaultStorage()
): Set<string> {
  return new Set(loadTombstones(key, storage).map((e) => e.id));
}

/** يزيل العناصر المشهودة من قائمة (قوالب/أعمدة) قادمة من IDB أو مزامنة. */
export function filterTombstoned<T extends { id: string; name?: string }>(
  items: T[],
  key: string,
  storage: StorageLike | null = defaultStorage()
): T[] {
  const entries = loadTombstones(key, storage);
  if (entries.length === 0) return items;
  const ids = new Set(entries.map((e) => e.id));
  const names = new Set(
    entries.map((e) => normalizeTombstoneName(e.name)).filter(Boolean)
  );
  return items.filter(
    (item) =>
      !ids.has(item.id) &&
      !(item.name && names.has(normalizeTombstoneName(item.name)))
  );
}

/** يزيل مخططات القوالب المشهودة من خريطة مخططات قادمة من IDB/مزامنة. */
export function filterTombstonedSchemas<T>(
  schemas: Record<string, T>,
  storage: StorageLike | null = defaultStorage()
): Record<string, T> {
  const ids = tombstoneIdSet(DELETED_TEMPLATE_TABS_KEY, storage);
  if (ids.size === 0) return schemas;
  const next: Record<string, T> = {};
  for (const [id, schema] of Object.entries(schemas)) {
    if (!ids.has(id)) next[id] = schema;
  }
  return next;
}
