import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAndroidBackupFilename,
  buildAutoBackupFilename,
  buildAutoBackupSnapshot,
  buildSQLiteBackupSql,
  mergeRestoredCustomColumns,
  mergeRestoredReports,
  parseAutoBackupJsonPayload,
  selectBackupFilesToPrune,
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

test('parseAutoBackupJsonPayload validates and filters junk rows', () => {
  assert.equal(parseAutoBackupJsonPayload('not json'), null);
  assert.equal(parseAutoBackupJsonPayload('{"reports":{}}'), null);
  const parsed = parseAutoBackupJsonPayload(
    JSON.stringify({
      backupDate: '2026-12-15',
      reports: [
        { id: 'r1', workOrder: '100' },
        { id: '  ' },
        null,
        { workOrder: 'no-id' },
      ],
      customColumns: [{ id: 'c1', name: 'ملاحظات' }, { id: 5, name: 'x' }],
      activityLogs: [],
    })
  );
  assert.ok(parsed);
  assert.equal(parsed.backupDate, '2026-12-15');
  assert.equal(parsed.reports.length, 1);
  assert.equal(parsed.customColumns.length, 1);
});

test('mergeRestoredReports adds missing only and never deletes or overwrites', () => {
  const current = [{ ...INITIAL_SEED_REPORTS[0], id: 'keep', location: 'جديد' }];
  const restored = [
    { ...INITIAL_SEED_REPORTS[0], id: 'keep', location: 'قديم' },
    { ...INITIAL_SEED_REPORTS[0], id: 'back', location: 'مسترجع' },
    { ...INITIAL_SEED_REPORTS[0], id: 'back', location: 'مكرر' },
  ];
  const { merged, addedCount, skippedCount } = mergeRestoredReports(current, restored);
  assert.equal(addedCount, 1);
  assert.equal(skippedCount, 2);
  assert.equal(merged.length, 2);
  // Existing (newer) copy wins; restored copy does not overwrite it.
  assert.equal(merged.find((r) => r.id === 'keep')?.location, 'جديد');
  assert.equal(merged.find((r) => r.id === 'back')?.location, 'مسترجع');

  const cols = mergeRestoredCustomColumns(
    [{ id: 'a', name: 'أ' }],
    [
      { id: 'a', name: 'أ قديم' },
      { id: 'b', name: 'ب' },
    ]
  );
  assert.equal(cols.addedCount, 1);
  assert.equal(cols.merged.length, 2);
});

test('android backup rotation keeps newest N and ignores other files', () => {
  const files = [
    'balaghat_backup_2026-12-10.json',
    'balaghat_backup_2026-12-16.json',
    'balaghat_backup_2026-12-12.json',
    'balaghat_backup_2026-12-11.json',
    'notes.txt',
    'balaghat_sqlite_backup_2026-12-09.sql',
  ];
  assert.deepEqual(selectBackupFilesToPrune(files, 2), [
    'balaghat_backup_2026-12-10.json',
    'balaghat_backup_2026-12-11.json',
  ]);
  assert.deepEqual(selectBackupFilesToPrune(files, 7), []);
  assert.equal(
    buildAndroidBackupFilename('2026-12-16'),
    'balaghat_backup_2026-12-16.json'
  );
});
