import type { SpreadsheetSheet } from './spreadsheetEngine';

export interface SavedExcelWorkbook {
  id: string;
  fileName: string;
  uploadedAt: string;
  sheetCount: number;
  totalRows: number;
  sheetNames: string[];
  sheets: SpreadsheetSheet[];
  rawBase64?: string;
}

const DB_NAME = 'balaghat_tracker_idb_v1';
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

export async function saveIdbValue<T>(key: string, value: T): Promise<boolean> {
  const db = await openAppDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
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

export async function loadIdbValue<T>(key: string): Promise<T | null> {
  const db = await openAppDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result === undefined ? null : (req.result as T);
        db.close();
        resolve(val);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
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
  };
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
