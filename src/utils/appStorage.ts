import type { SpreadsheetSheet } from './spreadsheetEngine';
import type { CustomColumn, ReportRecord } from './reportLogic';
import type { ActivityLogEntry } from './activityLog';

export interface SavedExcelWorkbook {
  id: string;
  fileName: string;
  uploadedAt: string;
  sheetCount: number;
  totalRows: number;
  sheetNames: string[];
  sheets: SpreadsheetSheet[];
  rawBase64?: string;
  importedByUsername?: string;
}

const DB_NAME = 'balaghat_tracker_idb_v1';

/**
 * Large payloads belong in IndexedDB (and, once synced, in the free
 * Neon/Postgres workspace store), not in the ~5-10MB localStorage quota.
 * Above this size the localStorage copy is dropped AFTER the IndexedDB
 * write succeeds; hydration merges IndexedDB back on startup.
 */
export const LARGE_LOCAL_STORAGE_DROP_BYTES = 256 * 1024;
export function shouldDropLocalStorageCopy(serialized: string): boolean {
  return typeof serialized === 'string' && serialized.length > LARGE_LOCAL_STORAGE_DROP_BYTES;
}
const STORE_NAME = 'kv';

function openAppDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Empty-overwrite guard (2026-12-18, Youssef: «كل تحديث البيانات بتختفي»):
 * a dataset whose IndexedDB copy failed to load hydrates as empty, and the
 * save effect then wrote that empty state over the full stored copy —
 * permanently. Saving an empty array/object over a non-empty stored value
 * is therefore refused unless the caller explicitly allows it (a real
 * user delete-all after a successful load, a drained queue, a checkpoint).
 */
export function isEmptyStoredValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const main = Array.isArray(rec.records)
      ? rec.records
      : Array.isArray(rec.entries)
        ? rec.entries
        : null;
    if (main) {
      if (main.length > 0) return false;
      // records empty but trash/snapshots/history still hold data: the
      // state object itself is not empty (e.g. last record deleted to trash).
      return !Object.entries(rec).some(
        ([k, v]) =>
          k !== 'records' &&
          k !== 'entries' &&
          ((Array.isArray(v) && v.length > 0) ||
            (v !== null && typeof v === 'object' && Object.keys(v as object).length > 0))
      );
    }
    return Object.keys(rec).length === 0;
  }
  return false;
}

export const SAFETY_SNAPSHOT_PREFIX = 'balaghat_safety_snapshot__';
export const SHARP_DROP_MIN_EXISTING_RECORDS = 10;
export const SHARP_DROP_MAX_DROP_RATIO = 0.2;

export function extractRecordCount(value: unknown): number | null {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.records)) return rec.records.length;
    if (Array.isArray(rec.entries)) return rec.entries.length;
  }
  return null;
}

export function sharpDropOverwriteBlocked(
  existing: unknown,
  next: unknown,
  allowSharpDrop?: boolean
): boolean {
  if (allowSharpDrop) return false;
  const prevCount = extractRecordCount(existing);
  const nextCount = extractRecordCount(next);
  if (prevCount === null || nextCount === null) return false;
  if (prevCount < SHARP_DROP_MIN_EXISTING_RECORDS) return false;
  return nextCount < Math.ceil(prevCount * (1 - SHARP_DROP_MAX_DROP_RATIO));
}

export function emptyOverwriteBlocked(
  existing: unknown,
  next: unknown,
  allowEmptyOverwrite?: boolean
): boolean {
  if (allowEmptyOverwrite) return false;
  return isEmptyStoredValue(next) && !isEmptyStoredValue(existing);
}

export interface SaveIdbOptions {
  allowEmptyOverwrite?: boolean;
  allowSharpDrop?: boolean;
}

function shouldCheckOverwriteGuard(key: string, options?: SaveIdbOptions): boolean {
  if (key.startsWith(SAFETY_SNAPSHOT_PREFIX)) return false;
  if (options?.allowEmptyOverwrite && options?.allowSharpDrop) return false;
  return true;
}

export async function loadIdbSafetySnapshot<T>(key: string): Promise<{ savedAt: string; count: number; value: T } | null> {
  return loadIdbValue<{ savedAt: string; count: number; value: T }>(`${SAFETY_SNAPSHOT_PREFIX}${key}`);
}

export async function saveIdbValue<T>(
  key: string,
  value: T,
  options?: SaveIdbOptions
): Promise<boolean> {
  const db = await openAppDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      let blocked = false;
      const write = () => {
        if (!blocked) store.put(value, key);
      };
      const allowEmpty = Boolean(options?.allowEmptyOverwrite);
      const allowDrop = Boolean(options?.allowSharpDrop || options?.allowEmptyOverwrite);
      const checkGuard =
        shouldCheckOverwriteGuard(key, options) &&
        ((isEmptyStoredValue(value) && !allowEmpty) ||
          (!allowDrop && extractRecordCount(value) !== null));

      if (checkGuard) {
        const getReq = store.get(key);
        getReq.onsuccess = () => {
          const existing = getReq.result;
          const emptyBlocked = emptyOverwriteBlocked(existing, value, allowEmpty);
          const dropBlocked = sharpDropOverwriteBlocked(existing, value, allowDrop);
          if (emptyBlocked || dropBlocked) {
            blocked = true;
            try {
              const prevCount = extractRecordCount(existing) ?? 0;
              store.put(
                { savedAt: new Date().toISOString(), count: prevCount, value: existing },
                `${SAFETY_SNAPSHOT_PREFIX}${key}`
              );
            } catch {
              // ignore snapshot write error; still refuse destructive overwrite
            }
          }
          write();
        };
        getReq.onerror = () => {
          blocked = true;
        };
      } else {
        write();
      }
      tx.oncomplete = () => {
        db.close();
        resolve(!blocked);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export type LoadIdbResult<T> =
  | { ok: true; value: T | null }
  | { ok: false; value: null };

/**
 * Load that distinguishes "absent" from "failed": callers must not persist
 * state over a key whose load failed. Retries once (a blocked open during
 * an update/restart is usually transient).
 */
export async function loadIdbValueResult<T>(key: string): Promise<LoadIdbResult<T>> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const db = await openAppDb();
    if (db) {
      const result = await new Promise<LoadIdbResult<T>>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(key);
          req.onsuccess = () => {
            const val = req.result === undefined ? null : (req.result as T);
            db.close();
            resolve({ ok: true, value: val });
          };
          req.onerror = () => {
            db.close();
            resolve({ ok: false, value: null });
          };
        } catch {
          db.close();
          resolve({ ok: false, value: null });
        }
      });
      if (result.ok) return result;
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
  }
  return { ok: false, value: null };
}

export async function loadIdbValue<T>(key: string): Promise<T | null> {
  const result = await loadIdbValueResult<T>(key);
  return result.value;
}

/**
 * Ask the browser/WebView to keep this origin's storage (localStorage +
 * IndexedDB) instead of evicting it under pressure or after inactivity.
 * Best-effort; resolves to whether storage is persisted.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = (globalThis as { navigator?: Navigator }).navigator?.storage;
    if (!storage?.persist) return false;
    if (storage.persisted && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}

export async function listIdbKeys(): Promise<string[]> {
  const db = await openAppDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => { db.close(); resolve((req.result || []).map(String)); };
      req.onerror = () => { db.close(); resolve([]); };
    } catch { db.close(); resolve([]); }
  });
}

export async function deleteIdbValue(key: string): Promise<boolean> {
  const db = await openAppDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export function encodeArrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function decodeBase64ToExcelBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function buildSavedWorkbookRecord(params: {
  fileName: string;
  sheets: SpreadsheetSheet[];
  rawBase64?: string;
  uploadedAt?: string;
  importedByUsername?: string;
}): SavedExcelWorkbook {
  const totalRows = params.sheets.reduce((acc, s) => {
    const headerIdx = s.headerRowIndex ?? 0;
    const populatedRows = new Set<number>();
    for (const key of Object.keys(s.cells)) {
      const [rStr] = key.split(':');
      const r = Number(rStr);
      if (Number.isFinite(r) && r > headerIdx && String(s.cells[key]?.raw ?? '').trim()) {
        populatedRows.add(r);
      }
    }
    return acc + populatedRows.size;
  }, 0);

  return {
    id: `wb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fileName: params.fileName,
    uploadedAt: params.uploadedAt || new Date().toISOString(),
    sheetCount: params.sheets.length,
    totalRows,
    sheetNames: params.sheets.map((s) => s.name),
    sheets: params.sheets,
    rawBase64: params.rawBase64,
    ...(params.importedByUsername?.trim()
      ? { importedByUsername: params.importedByUsername.trim() }
      : {}),
  };
}

export function mergePreservedReports(
  primary: ReportRecord[],
  secondary: ReportRecord[]
): ReportRecord[] {
  const merged: ReportRecord[] = [];
  const seenIds = new Set<string>();
  const seenWorkOrders = new Set<string>();

  const appendIfNew = (rec: ReportRecord) => {
    if (!rec || typeof rec !== 'object' || !rec.id) return;
    const wo = String(rec.workOrder || '').trim();
    if (seenIds.has(rec.id)) return;
    if (wo && seenWorkOrders.has(wo)) return;
    seenIds.add(rec.id);
    if (wo) seenWorkOrders.add(wo);
    merged.push(rec);
  };

  for (const rec of primary) appendIfNew(rec);
  for (const rec of secondary) appendIfNew(rec);
  return merged;
}

export function mergePreservedActivityLogs(
  primary: ActivityLogEntry[],
  secondary: ActivityLogEntry[],
  maxLimit = 500
): ActivityLogEntry[] {
  const byId = new Map<string, ActivityLogEntry>();
  for (const entry of [...secondary, ...primary]) {
    if (entry && typeof entry === 'object' && entry.id) {
      byId.set(entry.id, entry);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
    .slice(0, maxLimit);
}

export function mergePreservedCustomColumns(
  primary: CustomColumn[],
  secondary: CustomColumn[]
): CustomColumn[] {
  const merged: CustomColumn[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  for (const col of [...primary, ...secondary]) {
    if (!col || !col.id || !col.name) continue;
    const normName = col.name.trim().toLowerCase();
    if (seenIds.has(col.id) || seenNames.has(normName)) continue;
    seenIds.add(col.id);
    seenNames.add(normName);
    merged.push(col);
  }
  return merged;
}

export function upsertSavedWorkbook(
  existing: SavedExcelWorkbook[],
  nextWorkbook: SavedExcelWorkbook
): SavedExcelWorkbook[] {
  const normalizedName = nextWorkbook.fileName.trim().toLowerCase();
  const filtered = existing.filter(
    (wb) => wb.fileName.trim().toLowerCase() !== normalizedName
  );
  return [nextWorkbook, ...filtered].slice(0, 20);
}

export function mergeUploadedSheetsIntoWorkspace(
  existingSheets: SpreadsheetSheet[],
  uploadedSheets: SpreadsheetSheet[]
): SpreadsheetSheet[] {
  if (uploadedSheets.length === 0) return existingSheets;
  const existingIds = new Set(existingSheets.map((s) => s.id));
  const normalizedUploadedNames = new Set(
    uploadedSheets.map((s) => s.name.trim().toLowerCase())
  );

  // Keep existing sheets whose name wasn't replaced by the uploaded workbook
  const kept = existingSheets.filter(
    (s) => !normalizedUploadedNames.has(s.name.trim().toLowerCase())
  );

  const uniqueUploaded = uploadedSheets.map((s, idx) => {
    let id = s.id;
    while (existingIds.has(id)) {
      id = `${s.id}-${idx}-${Date.now().toString(36)}`;
    }
    existingIds.add(id);
    return { ...s, id };
  });

  return [...uniqueUploaded, ...kept];
}

export const STORAGE_APP_VERSION_MARKER_KEY = 'balaghat_installed_version_v1';

const PRESERVED_UPGRADE_KEYS = [
  'balaghat_reports_v1',
  'balaghat_custom_columns_v1',
  'balaghat_settings_v1',
  'balaghat_applied_template_tabs_v1',
  'balaghat_template_schemas_v1',
  'balaghat_custom_excel_col_order_v1',
  'balaghat_column_titles_override_v1',
  'balaghat_hidden_excel_columns_v1',
  'balaghat_operator_profile_v1',
  'balaghat_installed_published_at_v1',
  'balaghat_deleted_template_tabs_v1',
  'balaghat_deleted_custom_columns_v1',
  'balaghat_deleted_report_ids_v1',
  'balaghat_excel_table_style_v2',
] as const;

export interface SafeUpgradeMigrationResult {
  previousVersion: string | null;
  currentVersion: string;
  isFreshInstall: boolean;
  migrated: boolean;
  preservedKeys: string[];
  backupCreated: boolean;
  restoredKeys: string[];
}

export const PRE_UPGRADE_BACKUP_KEY = 'balaghat_pre_upgrade_backup_v1';
/** النسخة الكاملة من نسخة ما قبل الترقية في IndexedDB (حصة أكبر بكثير). */
export const IDB_PRE_UPGRADE_BACKUP_KEY = 'balaghat_idb_pre_upgrade_backup_v1';
/**
 * حد قيمة المفتاح الواحد داخل نسخة localStorage الاحتياطية. القيم الأكبر
 * (صور قراءات الفلوميتر base64، بلاغات بصور) كانت تكرر البيانات الضخمة
 * داخل نفس الحصة الضيقة فتمتلئ وتمنع أي حفظ جديد؛ تُحفظ كاملة في
 * IndexedDB بدلاً من ذلك ويُسجل اسمها في oversizedKeys.
 */
export const PRE_UPGRADE_BACKUP_MAX_VALUE_CHARS = 262_144;

/** مفاتيح لا تُستعاد تلقائياً من نسخة ما قبل الترقية (قفل/تشفير/طوابير). */
const NEVER_AUTO_RESTORE_KEYS = new Set([
  'balaghat_reports_v1',
  'balaghat_reports_encrypted_v1',
  'balaghat_data_lock_meta_v1',
  'balaghat_sync_queue_v1',
  PRE_UPGRADE_BACKUP_KEY,
  STORAGE_APP_VERSION_MARKER_KEY,
]);

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'length' | 'key'>;

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage) return storage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * نسخة احتياطية من كل مفاتيح balaghat_* قبل أي ترحيل/تحديث،
 * حتى لا يفقد المستخدم بياناته المسجلة عند تحديث البرنامج.
 * عند ضيق المساحة تُحفظ المفاتيح الأساسية فقط.
 */
export function createPreUpgradeBackup(
  fromVersion: string | null,
  toVersion: string,
  storage?: StorageLike | null
): { created: boolean; keys: string[] } {
  const store = resolveStorage(storage);
  if (!store) return { created: false, keys: [] };
  const collect = (onlyPreserved: boolean) => {
    const data: Record<string, string> = {};
    const oversizedKeys: string[] = [];
    const keys = onlyPreserved
      ? [...PRESERVED_UPGRADE_KEYS]
      : Array.from({ length: store.length }, (_, i) => store.key(i)).filter(
          (k): k is string => Boolean(k && k.startsWith('balaghat_'))
        );
    for (const key of keys) {
      if (key === PRE_UPGRADE_BACKUP_KEY) continue;
      try {
        const val = store.getItem(key);
        if (val === null) continue;
        if (val.length > PRE_UPGRADE_BACKUP_MAX_VALUE_CHARS) {
          oversizedKeys.push(key);
        } else {
          data[key] = val;
        }
      } catch {
        // ignore unreadable keys
      }
    }
    return { data, oversizedKeys };
  };
  // النسخة الكاملة (بما فيها القيم الضخمة) تذهب إلى IndexedDB حيث الحصة
  // واسعة؛ نسخة localStorage تبقى خفيفة للاستعادة المتزامنة للمفاتيح الصغيرة
  try {
    const full = collect(false);
    const fullData: Record<string, string> = { ...full.data };
    for (const key of full.oversizedKeys) {
      const val = store.getItem(key);
      if (val !== null) fullData[key] = val;
    }
    if (Object.keys(fullData).length > 0) {
      void saveIdbValue(
        IDB_PRE_UPGRADE_BACKUP_KEY,
        JSON.stringify({
          fromVersion,
          toVersion,
          createdAt: new Date().toISOString(),
          data: fullData,
        })
      );
    }
  } catch {
    // ignore: localStorage backup below still applies
  }
  for (const onlyPreserved of [false, true]) {
    const { data, oversizedKeys } = collect(onlyPreserved);
    if (Object.keys(data).length === 0 && oversizedKeys.length === 0) {
      return { created: false, keys: [] };
    }
    try {
      store.setItem(
        PRE_UPGRADE_BACKUP_KEY,
        JSON.stringify({
          fromVersion,
          toVersion,
          createdAt: new Date().toISOString(),
          data,
          ...(oversizedKeys.length > 0 ? { oversizedKeys } : {}),
        })
      );
      return { created: true, keys: [...Object.keys(data), ...oversizedKeys] };
    } catch {
      // quota: retry with preserved keys only
    }
  }
  return { created: false, keys: [] };
}

/**
 * يستعيد من نسخة ما قبل الترقية المفاتيح المفقودة فقط،
 * ولا يكتب فوق أي قيمة حالية للمستخدم أبداً.
 */
export function restoreMissingKeysFromPreUpgradeBackup(
  storage?: StorageLike | null
): string[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  let data: Record<string, string> = {};
  try {
    const raw = store.getItem(PRE_UPGRADE_BACKUP_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { data?: Record<string, string> };
    data = parsed.data || {};
  } catch {
    return [];
  }
  const restored: string[] = [];
  for (const [key, val] of Object.entries(data)) {
    if (NEVER_AUTO_RESTORE_KEYS.has(key)) continue;
    try {
      if (store.getItem(key) === null && typeof val === 'string') {
        store.setItem(key, val);
        restored.push(key);
      }
    } catch {
      // ignore quota errors
    }
  }
  return restored;
}

/**
 * Losslessly records version transitions on upgrade without ever clearing or
 * overwriting reports, templates, custom columns, or user preferences.
 * Ensures fresh installations begin completely clean with zero seed/mock data.
 */
export function runSafeUpgradeMigrationIfNeeded(
  currentVersion: string
): SafeUpgradeMigrationResult {
  const cleanCurrent = (currentVersion || '').trim() || '2.0.0';
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return {
      previousVersion: null,
      currentVersion: cleanCurrent,
      isFreshInstall: true,
      migrated: false,
      preservedKeys: [],
      backupCreated: false,
      restoredKeys: [],
    };
  }

  let previousVersion: string | null = null;
  try {
    previousVersion = localStorage.getItem(STORAGE_APP_VERSION_MARKER_KEY);
  } catch {
    previousVersion = null;
  }

  const preservedKeys: string[] = [];
  for (const key of PRESERVED_UPGRADE_KEYS) {
    try {
      const val = localStorage.getItem(key);
      if (val !== null && val.length > 0) {
        preservedKeys.push(key);
      }
    } catch {
      // ignore read errors
    }
  }

  const hasExistingData = preservedKeys.length > 0;
  const isFreshInstall = !previousVersion && !hasExistingData;
  const migrated = Boolean(previousVersion !== cleanCurrent && (previousVersion || hasExistingData));

  // قبل أي ترحيل: نسخة احتياطية كاملة، ولا حذف ولا استبدال لبيانات المستخدم
  let backupCreated = false;
  if (migrated && hasExistingData) {
    backupCreated = createPreUpgradeBackup(previousVersion, cleanCurrent).created;
  }
  // إن فقد التحديث مفاتيح، تُستعاد المفقودة فقط من النسخة دون مساس بالحالي
  const restoredKeys = restoreMissingKeysFromPreUpgradeBackup();

  try {
    localStorage.setItem(STORAGE_APP_VERSION_MARKER_KEY, cleanCurrent);
  } catch {
    // ignore storage write errors
  }

  return {
    previousVersion,
    currentVersion: cleanCurrent,
    isFreshInstall,
    migrated,
    preservedKeys,
    backupCreated,
    restoredKeys,
  };
}

export function saveReports(reports: ReportRecord[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem('balaghat_reports_v1', JSON.stringify(reports));
  } catch {
    // ignore
  }
}

export function saveSyncQueue(queue: any[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem('balaghat_sync_queue_v1', JSON.stringify(queue));
  } catch {
    // ignore
  }
}


