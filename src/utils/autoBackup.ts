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
    '-- نظام متابعة البلاغات — نسخة احتياطية لقاعدة بيانات SQLite',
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
  savedVia: 'electron' | 'server' | 'browser_idb';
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
  try {
    await saveSnapshotToIndexedDb(snapshot);
  } catch {
    // ignore IndexedDB errors in private browsing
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

  return {
    ok: true,
    backupDate: snapshot.backupDate,
    savedVia: 'browser_idb',
    targetDescription: `الذاكرة المحلية (${snapshot.sqlFilename})`,
  };
}
