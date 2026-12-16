import type { ActivityLogEntry } from './activityLog';
import type { CustomColumn, OneDriveSettings, ReportRecord } from './reportLogic';

export function getTodayISO(now: Date = new Date()): string {
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function shouldRunDailyAutoBackup(
  enabled: boolean | undefined,
  lastBackupDate: string | undefined,
  todayISO: string = getTodayISO()
): boolean {
  if (!enabled) return false;
  return (lastBackupDate || '').trim() !== todayISO;
}

export function buildAutoBackupFilename(
  todayISO: string = getTodayISO(),
  ext: 'sql' | 'json' | 'db' = 'sql'
): string {
  const safeDate = todayISO.replace(/[^0-9-]/g, '') || 'backup';
  return `balaghat_sqlite_backup_${safeDate}.${ext}`;
}

function escapeSqlText(val: unknown): string {
  if (val === null || val === undefined) return "''";
  return `'${String(val).replace(/'/g, "''")}'`;
}

export function sanitizeSettingsForBackup(
  settings?: Partial<OneDriveSettings>
): Partial<OneDriveSettings> | undefined {
  if (!settings || typeof settings !== 'object') return settings;
  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(settings)) {
    if (!/(token|secret|password|apikey|webhook)/i.test(key)) {
      sanitized[key] = val;
    }
  }
  return sanitized as Partial<OneDriveSettings>;
}

/**
 * Generates an executable SQLite SQL dump containing schema + all reports,
 * custom columns, activity logs, and settings so the user can restore into
 * any SQLite database (`sqlite3 reports.db < backup.sql`).
 */
export function buildSQLiteBackupSql(
  reports: ReportRecord[],
  customColumns: CustomColumn[] = [],
  settings?: Partial<OneDriveSettings>,
  activityLogs: ActivityLogEntry[] = []
): string {
  const lines: string[] = [
    '-- نظام المتابعة — نسخة احتياطية لقاعدة بيانات SQLite',
    `-- Generated at: ${new Date().toISOString()}`,
    'PRAGMA foreign_keys=OFF;',
    'BEGIN TRANSACTION;',
    '',
    `CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_uid TEXT,
  contractor TEXT NOT NULL,
  report_type TEXT NOT NULL,
  location TEXT NOT NULL,
  work_order TEXT NOT NULL,
  operation_date TEXT NOT NULL,
  operation_start_time TEXT NOT NULL,
  whatsapp_received_time TEXT NOT NULL DEFAULT '',
  assignment_date TEXT NOT NULL,
  assignment_time TEXT NOT NULL,
  report_issue TEXT NOT NULL DEFAULT '',
  assignment_delay_minutes INTEGER NOT NULL,
  assignment_issue TEXT NOT NULL DEFAULT '',
  before_image_path TEXT NOT NULL DEFAULT '',
  after_image_path TEXT NOT NULL DEFAULT '',
  month_year TEXT NOT NULL,
  custom_values_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);`,
    'DELETE FROM reports;',
  ];

  for (const r of reports) {
    lines.push(
      `INSERT INTO reports (record_uid, contractor, report_type, location, work_order, operation_date, operation_start_time, whatsapp_received_time, assignment_date, assignment_time, report_issue, assignment_delay_minutes, assignment_issue, before_image_path, after_image_path, month_year, custom_values_json, created_at, updated_at) VALUES (${[
        escapeSqlText(r.id),
        escapeSqlText(r.contractor),
        escapeSqlText(r.reportType),
        escapeSqlText(r.location),
        escapeSqlText(r.workOrder),
        escapeSqlText(r.operationDate),
        escapeSqlText(r.operationStartTime),
        escapeSqlText(r.whatsappReceivedTime || ''),
        escapeSqlText(r.assignmentDate),
        escapeSqlText(r.assignmentTime),
        escapeSqlText(r.reportIssue || ''),
        Number.isFinite(r.assignmentDelayMinutes) ? Math.round(r.assignmentDelayMinutes) : 0,
        escapeSqlText(r.assignmentIssue || ''),
        escapeSqlText(r.beforeImageDataUrl || r.beforeImageName || ''),
        escapeSqlText(r.afterImageDataUrl || r.afterImageName || ''),
        escapeSqlText(r.monthYear),
        escapeSqlText(JSON.stringify(r.customValues || {})),
        escapeSqlText(r.createdAt || ''),
        escapeSqlText(r.createdAt || ''),
      ].join(', ')});`
    );
  }

  lines.push('');
  lines.push(`CREATE TABLE IF NOT EXISTS custom_columns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);`);
  lines.push('DELETE FROM custom_columns;');
  for (const col of customColumns) {
    lines.push(
      `INSERT INTO custom_columns (id, name) VALUES (${escapeSqlText(col.id)}, ${escapeSqlText(col.name)});`
    );
  }

  lines.push('');
  lines.push(`CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  work_order TEXT NOT NULL,
  summary TEXT NOT NULL
);`);
  lines.push('DELETE FROM activity_logs;');
  for (const log of activityLogs) {
    lines.push(
      `INSERT INTO activity_logs (id, action, timestamp, work_order, summary) VALUES (${escapeSqlText(log.id)}, ${escapeSqlText(log.action)}, ${escapeSqlText(log.timestamp)}, ${escapeSqlText(log.workOrder || '—')}, ${escapeSqlText(log.summary)});`
    );
  }

  const sanitizedSettings = sanitizeSettingsForBackup(settings);
  if (sanitizedSettings) {
    lines.push('');
    lines.push(`CREATE TABLE IF NOT EXISTS app_metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);`);
    lines.push(
      `INSERT OR REPLACE INTO app_metadata (key, value) VALUES ('app_settings', ${escapeSqlText(JSON.stringify(sanitizedSettings))});`
    );
  }

  lines.push('COMMIT;');
  return lines.join('\n');
}

export interface AutoBackupSnapshot {
  backupDate: string;
  createdAt: string;
  mode: 'local_folder';
  destinationLabel: string;
  reportCount: number;
  sqlFilename: string;
  sqlDump: string;
  jsonPayload: string;
}

export function buildAutoBackupSnapshot(params: {
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  settings: OneDriveSettings;
  activityLogs: ActivityLogEntry[];
  now?: Date;
}): AutoBackupSnapshot {
  const now = params.now || new Date();
  const backupDate = getTodayISO(now);
  const mode = 'local_folder' as const;
  const destinationLabel = params.settings.autoBackupLocalDir || 'backups/';

  const sanitizedSettings = sanitizeSettingsForBackup(params.settings);
  const sqlDump = buildSQLiteBackupSql(
    params.reports,
    params.customColumns,
    sanitizedSettings,
    params.activityLogs
  );

  const jsonPayload = JSON.stringify(
    {
      version: 1,
      backupDate,
      createdAt: now.toISOString(),
      mode,
      reports: params.reports,
      customColumns: params.customColumns,
      activityLogs: params.activityLogs,
      settings: sanitizedSettings,
    },
    null,
    2
  );

  return {
    backupDate,
    createdAt: now.toISOString(),
    mode,
    destinationLabel,
    reportCount: params.reports.length,
    sqlFilename: buildAutoBackupFilename(backupDate, 'sql'),
    sqlDump,
    jsonPayload,
  };
}

const IDB_NAME = 'balaghat_auto_backups_db';
const IDB_STORE = 'daily_snapshots';

export async function saveSnapshotToIndexedDb(
  snapshot: AutoBackupSnapshot,
  maxKeep: number = 14
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;

  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'backupDate' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(snapshot);

      const getAllKeysReq = store.getAllKeys();
      getAllKeysReq.onsuccess = () => {
        const keys = (getAllKeysReq.result as string[]).sort();
        if (keys.length > maxKeep) {
          const toDelete = keys.slice(0, keys.length - maxKeep);
          for (const k of toDelete) {
            store.delete(k);
          }
        }
      };

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
    req.onerror = () => reject(req.error);
  });
}

export interface AutoBackupExecutionResult {
  ok: boolean;
  backupDate: string;
  savedVia: 'electron' | 'android_filesystem' | 'server' | 'browser_idb' | 'none';
  targetDescription: string;
}

interface ElectronBackupBridge {
  saveAutoBackup?: (payload: {
    backupDate: string;
    mode: 'local_folder';
    localDir: string;
    sqlFilename: string;
    sqlDump: string;
    jsonPayload: string;
  }) => Promise<{ ok: boolean; savedPath?: string; error?: string }>;
}

export async function runAutoBackup(params: {
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  settings: OneDriveSettings;
  activityLogs: ActivityLogEntry[];
  now?: Date;
}): Promise<AutoBackupExecutionResult> {
  const snapshot = buildAutoBackupSnapshot(params);

  // Always retain a browser-local IndexedDB copy for resilience
  // (rotated to the newest 14 daily snapshots; restorable from settings).
  let idbSaved = false;
  try {
    await saveSnapshotToIndexedDb(snapshot);
    idbSaved = typeof indexedDB !== 'undefined';
  } catch {
    // ignore IndexedDB errors in private browsing
  }

  // 0) Android APK: app-private filesystem copy (rotated, newest 7).
  //    The WebView has no /api/auto-backup server, so without this the
  //    only copy was IndexedDB inside WebView storage.
  try {
    const androidPath = await saveSnapshotToAndroidFilesystem(snapshot);
    if (androidPath) {
      return {
        ok: true,
        backupDate: snapshot.backupDate,
        savedVia: 'android_filesystem',
        targetDescription: `تخزين التطبيق (${androidPath})`,
      };
    }
  } catch {
    // fall through to other destinations
  }

  // 1) Native Electron filesystem write
  const win = typeof window !== 'undefined'
    ? (window as unknown as { electronPlatform?: ElectronBackupBridge })
    : undefined;
  if (win?.electronPlatform?.saveAutoBackup) {
    try {
      const res = await win.electronPlatform.saveAutoBackup({
        backupDate: snapshot.backupDate,
        mode: snapshot.mode,
        localDir: params.settings.autoBackupLocalDir || '',
        sqlFilename: snapshot.sqlFilename,
        sqlDump: snapshot.sqlDump,
        jsonPayload: snapshot.jsonPayload,
      });
      if (res?.ok) {
        return {
          ok: true,
          backupDate: snapshot.backupDate,
          savedVia: 'electron',
          targetDescription: res.savedPath || snapshot.sqlFilename,
        };
      }
    } catch {
      // fall through
    }
  }

  // 2) Express backend /api/auto-backup when running on localhost/server
  if (typeof fetch === 'function') {
    try {
      const resp = await fetch('/api/auto-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          backupDate: snapshot.backupDate,
          mode: snapshot.mode,
          localDir: params.settings.autoBackupLocalDir || '',
          sqlFilename: snapshot.sqlFilename,
          sqlDump: snapshot.sqlDump,
          jsonPayload: snapshot.jsonPayload,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { savedPath?: string };
        return {
          ok: true,
          backupDate: snapshot.backupDate,
          savedVia: 'server',
          targetDescription: data.savedPath || `backups/${snapshot.sqlFilename}`,
        };
      }
    } catch {
      // Offline / static file mode — browser IndexedDB succeeded
    }
  }

  if (idbSaved) {
    return {
      ok: true,
      backupDate: snapshot.backupDate,
      savedVia: 'browser_idb',
      targetDescription: `الذاكرة المحلية (${snapshot.sqlFilename})`,
    };
  }

  // Nothing actually persisted — say so instead of marking the day done.
  return {
    ok: false,
    backupDate: snapshot.backupDate,
    savedVia: 'none',
    targetDescription: 'تعذر الحفظ محلياً',
  };
}

/* ------------------------------------------------------------------ */
/* Listing + restoring retained snapshots (never deletes user data)    */
/* ------------------------------------------------------------------ */

export interface AutoBackupSnapshotMeta {
  backupDate: string;
  createdAt: string;
  reportCount: number;
  sqlFilename: string;
}

function openAutoBackupDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'backupDate' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

/** Retained daily snapshots, newest first (metadata only). */
export async function listAutoBackupSnapshots(): Promise<AutoBackupSnapshotMeta[]> {
  const db = await openAutoBackupDb();
  if (!db) return [];
  try {
    const all = await new Promise<AutoBackupSnapshot[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result || []) as AutoBackupSnapshot[]);
      req.onerror = () => reject(req.error);
    });
    return all
      .filter((s) => s && typeof s.backupDate === 'string')
      .map((s) => ({
        backupDate: s.backupDate,
        createdAt: s.createdAt || '',
        reportCount: Number(s.reportCount) || 0,
        sqlFilename: s.sqlFilename || buildAutoBackupFilename(s.backupDate, 'sql'),
      }))
      .sort((a, b) => b.backupDate.localeCompare(a.backupDate));
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function getAutoBackupSnapshot(
  backupDate: string
): Promise<AutoBackupSnapshot | null> {
  const db = await openAutoBackupDb();
  if (!db) return null;
  try {
    return await new Promise<AutoBackupSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(backupDate);
      req.onsuccess = () => resolve((req.result as AutoBackupSnapshot) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export interface ParsedAutoBackupPayload {
  backupDate: string;
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  activityLogs: ActivityLogEntry[];
}

/** Validate a snapshot JSON payload before any restore touches live data. */
export function parseAutoBackupJsonPayload(
  jsonPayload: string
): ParsedAutoBackupPayload | null {
  try {
    const parsed = JSON.parse(jsonPayload) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.reports)) {
      return null;
    }
    const reports = (parsed.reports as unknown[]).filter(
      (r): r is ReportRecord =>
        Boolean(r) &&
        typeof r === 'object' &&
        typeof (r as { id?: unknown }).id === 'string' &&
        Boolean((r as { id: string }).id.trim())
    );
    return {
      backupDate: typeof parsed.backupDate === 'string' ? parsed.backupDate : '',
      reports,
      customColumns: Array.isArray(parsed.customColumns)
        ? (parsed.customColumns as CustomColumn[]).filter(
            (c) => c && typeof c.id === 'string' && typeof c.name === 'string'
          )
        : [],
      activityLogs: Array.isArray(parsed.activityLogs)
        ? (parsed.activityLogs as ActivityLogEntry[])
        : [],
    };
  } catch {
    return null;
  }
}

/**
 * Restore = merge only. Reports already present (same id) are kept as-is;
 * missing ones are added back. Nothing is deleted or overwritten, so a
 * restore can never lose newer work.
 */
export function mergeRestoredReports(
  current: ReportRecord[],
  restored: ReportRecord[]
): { merged: ReportRecord[]; addedCount: number; skippedCount: number } {
  const existingIds = new Set(current.map((r) => r.id));
  const toAdd: ReportRecord[] = [];
  let skippedCount = 0;
  for (const report of restored) {
    if (!report?.id || existingIds.has(report.id)) {
      skippedCount += 1;
      continue;
    }
    existingIds.add(report.id);
    toAdd.push(report);
  }
  return {
    merged: [...toAdd, ...current],
    addedCount: toAdd.length,
    skippedCount,
  };
}

export function mergeRestoredCustomColumns(
  current: CustomColumn[],
  restored: CustomColumn[]
): { merged: CustomColumn[]; addedCount: number } {
  const existingIds = new Set(current.map((c) => c.id));
  const toAdd = restored.filter((c) => c?.id && !existingIds.has(c.id));
  return { merged: [...current, ...toAdd], addedCount: toAdd.length };
}

/* ------------------------------------------------------------------ */
/* Android (Capacitor Filesystem) snapshot files with rotation         */
/* ------------------------------------------------------------------ */

export const ANDROID_BACKUP_DIR = 'backups';
export const ANDROID_BACKUP_MAX_KEEP = 7;
const ANDROID_BACKUP_FILE_RE = /^balaghat_backup_(\d{4}-\d{2}-\d{2})\.json$/;

export function buildAndroidBackupFilename(backupDate: string): string {
  const safeDate = backupDate.replace(/[^0-9-]/g, '') || 'backup';
  return `balaghat_backup_${safeDate}.json`;
}

/** Oldest backup files beyond the retention limit (pure, testable). */
export function selectBackupFilesToPrune(
  filenames: string[],
  maxKeep: number = ANDROID_BACKUP_MAX_KEEP
): string[] {
  const backups = filenames
    .filter((name) => ANDROID_BACKUP_FILE_RE.test(name))
    .sort();
  if (backups.length <= maxKeep) return [];
  return backups.slice(0, backups.length - maxKeep);
}

interface CapacitorFilesystemLike {
  writeFile: (opts: {
    path: string;
    data: string;
    directory: string;
    encoding?: string;
    recursive?: boolean;
  }) => Promise<{ uri: string }>;
  readdir: (opts: {
    path: string;
    directory: string;
  }) => Promise<{ files: Array<{ name: string } | string> }>;
  deleteFile: (opts: { path: string; directory: string }) => Promise<void>;
}

function getCapacitorFilesystem(): CapacitorFilesystemLike | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: { Filesystem?: CapacitorFilesystemLike };
      };
    }
  ).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.Filesystem ?? null;
}

/**
 * Save the JSON snapshot into the app-private DATA directory on Android
 * (survives WebView storage clears; removed only on uninstall) and rotate
 * to the newest ANDROID_BACKUP_MAX_KEEP files. Returns the saved path or
 * null when not running in the Android APK.
 */
export async function saveSnapshotToAndroidFilesystem(
  snapshot: AutoBackupSnapshot,
  maxKeep: number = ANDROID_BACKUP_MAX_KEEP
): Promise<string | null> {
  const fs = getCapacitorFilesystem();
  if (!fs) return null;
  const filename = buildAndroidBackupFilename(snapshot.backupDate);
  const path = `${ANDROID_BACKUP_DIR}/${filename}`;
  await fs.writeFile({
    path,
    data: snapshot.jsonPayload,
    directory: 'DATA',
    encoding: 'utf8',
    recursive: true,
  });
  try {
    const listing = await fs.readdir({ path: ANDROID_BACKUP_DIR, directory: 'DATA' });
    const names = (listing.files || []).map((f) =>
      typeof f === 'string' ? f : f.name
    );
    for (const stale of selectBackupFilesToPrune(names, maxKeep)) {
      await fs
        .deleteFile({ path: `${ANDROID_BACKUP_DIR}/${stale}`, directory: 'DATA' })
        .catch(() => undefined);
    }
  } catch {
    // rotation is best-effort; the new snapshot is already saved
  }
  return path;
}
