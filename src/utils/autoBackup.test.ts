import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoBackupFilename,
  buildAutoBackupSnapshot,
  buildSQLiteBackupSql,
  shouldRunDailyAutoBackup,
} from './autoBackup';
import { INITIAL_SEED_REPORTS, type OneDriveSettings } from './reportLogic';

test('shouldRunDailyAutoBackup triggers once per calendar day when enabled', () => {
  assert.equal(shouldRunDailyAutoBackup(false, '', '2026-11-29'), false);
  assert.equal(shouldRunDailyAutoBackup(true, '', '2026-11-29'), true);
  assert.equal(shouldRunDailyAutoBackup(true, '2026-11-28', '2026-11-29'), true);
  assert.equal(shouldRunDailyAutoBackup(true, '2026-11-29', '2026-11-29'), false);
});

test('buildSQLiteBackupSql escapes values and includes schema and report rows', () => {
  const reportsWithQuote = [
    {
      ...INITIAL_SEED_REPORTS[0],
      location: "حائل 'الشمال'",
    },
  ];
  const sql = buildSQLiteBackupSql(
    reportsWithQuote,
    [{ id: 'col-1', name: 'ملاحظات' }],
    { autoBackupEnabled: true, autoBackupMode: 'local_folder' },
    []
  );

  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS reports'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS custom_columns'));
  assert.ok(sql.includes("INSERT INTO reports"));
  assert.ok(sql.includes("حائل ''الشمال''"));
  assert.ok(sql.includes('15027062015550'));
  assert.ok(sql.includes('COMMIT;'));
});

test('buildAutoBackupSnapshot creates properly named SQL and JSON payloads', () => {
  const settings: OneDriveSettings = {
    excelFilename: 'متابعة البلاغات.xlsx',
    alertsEnabled: true,
    dailyReminderEnabled: true,
    maxDelayMinutesThreshold: 15,
    approachingMinutesWindow: 5,
    autoBackupEnabled: true,
    autoBackupMode: 'local_folder',
    autoBackupLocalDir: 'C:\\Backups',
    lastAutoBackupDate: '',
  };

  const snap = buildAutoBackupSnapshot({
    reports: INITIAL_SEED_REPORTS,
    customColumns: [],
    settings,
    activityLogs: [],
    now: new Date(2026, 10, 29, 9, 15, 0),
  });

  assert.equal(snap.backupDate, '2026-11-29');
  assert.equal(snap.sqlFilename, 'balaghat_sqlite_backup_2026-11-29.sql');
  assert.equal(snap.reportCount, 3);
  assert.equal(snap.mode, 'local_folder');
  assert.equal(buildAutoBackupFilename('2026-11-29', 'db'), 'balaghat_sqlite_backup_2026-11-29.db');

  const sensitiveSettings = {
    ...settings,
    googleDriveWebhookUrl: 'https://script.google.com/macros/s/secret-id/exec',
  };
  const sanitizedSnap = buildAutoBackupSnapshot({
    reports: INITIAL_SEED_REPORTS,
    customColumns: [],
    settings: sensitiveSettings,
    activityLogs: [],
    now: new Date(2026, 10, 29, 9, 15, 0),
  });
  assert.ok(!sanitizedSnap.sqlDump.includes('secret-id'));
  assert.ok(!sanitizedSnap.jsonPayload.includes('secret-id'));
});
