import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {
  createTelemetryStore,
  createUserWorkspacesStore,
  createBannedUsersStore,
} from './telemetryStore.js';
import { createOwnerSessionStore } from './securityUtils.js';
import {
  exportDashboardEventsToExcelBlob,
  exportSingleDashboardEventToExcelBlob,
  resolveDashboardActionLabel,
} from '../src/utils/dashboardExcelExport.ts';

test('local archive snapshot exposes stable internal sequence without leaking it publicly', () => {
  const store = createTelemetryStore();
  const record = (eventId: string) => store.recordEvent({
    eventId,
    deviceId: 'archive-device',
    operatorName: 'Archive test',
    operatorPhone: '',
    actionSummary: eventId,
    actionType: 'UPDATE_REPORT',
    version: 'test',
  });
  record('archive-one');
  const snapshot = store.listAllForArchive();
  assert.equal(snapshot.length, 1);
  assert.equal(snapshot[0]?.localSeq, 1);
  assert.equal('localSeq' in store.listAll()[0]!, false);

  record('archive-two');
  assert.equal(snapshot.length, 1, 'captured archive page source remains unchanged after a later event');
  assert.equal(store.getLocalEventsAfterCursor(snapshot[0]!.localSeq!, 10).events[0]?.eventId, 'archive-two');
  assert.deepEqual(store.listAllForArchive().map((event) => event.localSeq).sort(), [1, 2]);
});

test('telemetryStore records rich report details & field changes, strips secrets/IP, and persists edits & deletes across reloads', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-telemetry-'));
  const storePath = path.join(tmpDir, 'telemetry.json');

  try {
    const store = createTelemetryStore({ persistFilePath: storePath });
    const recorded = store.recordEvent({
      eventId: 'act-101',
      deviceId: 'dev_abc',
      operatorName: 'يوسف أحمد',
      operatorPhone: '+966 55 123 4567',
      actionSummary: 'تعديل البلاغ أمر عمل (WO-9001)',
      actionType: 'UPDATE_REPORT',
      version: '1.3.5',
      ip: '198.51.100.10',
      workOrder: 'WO-9001',
      reportId: 'rep-9001',
      changes: [
        {
          field: 'location',
          label: 'الموقع',
          oldValue: 'الشمال',
          newValue: 'الجنوب',
        },
      ],
      report: {
        id: 'rep-9001',
        contractor: 'الخريف',
        reportType: 'عطل',
        location: 'الجنوب',
        workOrder: 'WO-9001',
        assignmentDelayMinutes: 22,
      },
      metadata: {
        fileName: 'ops.xlsx',
        secretToken: 'should_be_stripped',
        apiKey: 'strip_me',
      },
    });

    assert.equal(recorded.id, 'act-101');
    assert.equal(recorded.workOrder, 'WO-9001');
    assert.equal(recorded.changes?.[0]?.newValue, 'الجنوب');
    assert.equal(recorded.metadata?.fileName, 'ops.xlsx');
    assert.equal(recorded.metadata?.secretToken, undefined);
    assert.equal(recorded.metadata?.apiKey, undefined);

    // Public list must omit IP
    const listed = store.listAll();
    assert.equal(listed.length, 1);
    assert.equal('ip' in listed[0], false);

    // Owner edit updates fields & persists
    const updated = store.updateEvent('act-101', {
      operatorName: 'يوسف المطور',
      ownerNotes: 'تمت المراجعة والاعتماد',
      actionSummary: 'تعديل البلاغ أمر عمل (WO-9001) - مراجع',
      report: {
        contractor: 'الجبر',
        location: 'الوسط',
      },
    });

    assert.ok(updated);
    assert.equal(updated.operatorName, 'يوسف المطور');
    assert.equal(updated.ownerNotes, 'تمت المراجعة والاعتماد');
    assert.equal(updated.report?.contractor, 'الجبر');
    assert.equal(updated.report?.location, 'الوسط');
    assert.ok(updated.editedAt);

    // Reload from disk verifies persistence
    const reloadedStore = createTelemetryStore({ persistFilePath: storePath });
    const reloaded = reloadedStore.listAll();
    assert.equal(reloaded.length, 1);
    assert.equal(reloaded[0].ownerNotes, 'تمت المراجعة والاعتماد');
    assert.equal(reloaded[0].changes?.[0]?.label, 'الموقع');

    // SQL tombstone delete prevents deleted SQL rows from resurfacing
    const delSql = reloadedStore.deleteEvent('sql_55');
    assert.equal(delSql.deleted, true);
    assert.equal(delSql.sqlRowId, 55);

    const merged = reloadedStore.mergeWithSqlEvents(
      [
        {
          id: 55,
          deviceId: 'dev_old',
          operatorName: 'Old Deleted',
          actionSummary: 'Should stay deleted',
          actionType: 'CREATE_REPORT',
        },
        {
          id: 56,
          deviceId: 'dev_other',
          operatorName: 'مشغل آخر',
          actionSummary: 'حركة من SQL',
          actionType: 'CREATE_REPORT',
          timestamp: '2026-12-04T10:00:00.000Z',
        },
      ],
      '1.3.5'
    );

    assert.equal(merged.some((ev) => ev.id === 'sql_55'), false);
    assert.equal(merged.some((ev) => ev.id === 'sql_56'), true);

    // Can promote and edit an SQL-only event cleanly
    const editedSql = reloadedStore.updateEvent(
      'sql_56',
      { ownerNotes: 'ملاحظة على حركة SQL' },
      {
        sqlEvents: [
          {
            id: 56,
            deviceId: 'dev_other',
            operatorName: 'مشغل آخر',
            actionSummary: 'حركة من SQL',
            actionType: 'CREATE_REPORT',
            timestamp: '2026-12-04T10:00:00.000Z',
          },
        ],
        fallbackVersion: '1.3.5',
      }
    );
    assert.ok(editedSql);
    assert.equal(editedSql.id, 'sql_56');
    assert.equal(editedSql.sqlRowId, 56);
    assert.equal(editedSql.ownerNotes, 'ملاحظة على حركة SQL');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createOwnerSessionStore issues non-expiring hashed sessions persisted across restarts until explicit revoke', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-sessions-'));
  const sessionPath = path.join(tmpDir, 'sessions.json');

  try {
    const store1 = createOwnerSessionStore({ persistFilePath: sessionPath });
    const token = store1.createSession('youssef.i.ahmed.dev@gmail.com');
    assert.ok(token.startsWith('sess_'));
    assert.ok(store1.getSession(token));

    // Disk file must NOT contain plaintext token
    const rawDisk = fs.readFileSync(sessionPath, 'utf-8');
    assert.equal(rawDisk.includes(token), false);

    // New store instance after server restart preserves session without timeout
    const store2 = createOwnerSessionStore({ persistFilePath: sessionPath });
    const session = store2.getSession(token);
    assert.equal(session?.email, 'youssef.i.ahmed.dev@gmail.com');
    assert.equal(store2.getSession('sess_invalid_token_123456'), null);

    // Explicit logout revokes session everywhere
    assert.equal(store2.revokeSession(token), true);
    assert.equal(store2.getSession(token), null);

    const store3 = createOwnerSessionStore({ persistFilePath: sessionPath });
    assert.equal(store3.getSession(token), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('dashboardExcelExport generates valid multi-sheet RTL .xlsx workbooks with formula neutralization', async () => {
  const events = [
    {
      id: 'act-1',
      deviceId: 'dev_1',
      operatorName: '=cmd|"/C calc"!A0',
      operatorPhone: '0501234567',
      actionSummary: 'تعديل أمر عمل WO-123',
      actionType: 'UPDATE_REPORT',
      version: '1.3.5',
      timestamp: '2026-12-04T10:00:00.000Z',
      workOrder: 'WO-123',
      ownerNotes: 'تمت المراجعة',
      changes: [
        { field: 'location', label: 'الموقع', oldValue: 'أ', newValue: 'ب' },
      ],
      report: {
        contractor: 'الخريف',
        location: 'ب',
        workOrder: 'WO-123',
      },
    },
  ];

  const multiBlob = await exportDashboardEventsToExcelBlob(events);
  assert.ok(multiBlob.size > 1000);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await multiBlob.arrayBuffer());
  assert.equal(wb.worksheets.length, 2);
  const logSheet = wb.getWorksheet('سجل الحركات والتفاصيل');
  assert.ok(logSheet);
  // Operator name starting with '=' must be formula-neutralized with leading apostrophe
  assert.equal(logSheet.getRow(2).getCell(2).value, `'=cmd|"/C calc"!A0`);
  assert.equal(logSheet.getRow(2).getCell(5).value, 'WO-123');

  const singleBlob = await exportSingleDashboardEventToExcelBlob(events[0]);
  const singleWb = new ExcelJS.Workbook();
  await singleWb.xlsx.load(await singleBlob.arrayBuffer());
  assert.equal(singleWb.worksheets.length, 2);
  assert.ok(singleWb.getWorksheet('تفاصيل الحركة'));
  assert.ok(singleWb.getWorksheet('التغييرات التفصيلية'));
});

test('createUserWorkspacesStore stores, sanitizes, lists, retrieves, and deletes each user workspace independently', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-workspaces-'));
  const storePath = path.join(tmpDir, 'user-workspaces.json');

  try {
    const store = createUserWorkspacesStore({ persistFilePath: storePath });
    const hugeBase64 = 'data:image/png;base64,' + 'A'.repeat(270_000);
    const normalBase64 = 'data:image/png;base64,' + 'B'.repeat(100_000);

    const s1 = store.upsertWorkspace({
      deviceId: 'dev_user_1',
      operatorName: 'أحمد العتيبي',
      operatorPhone: '0551112233',
      version: '1.3.6',
      reports: [
        {
          id: 'rep-u1-1',
          contractor: 'الخريف',
          reportType: 'تسرب عداد',
          location: 'شمال الرياض',
          workOrder: 'WO-7711',
          operationDate: '01-12-2026',
          operationStartTime: '09:00',
          whatsappReceivedTime: '09:05',
          assignmentDate: '01-12-2026',
          assignmentTime: '09:10',
          reportIssue: 'لا يوجد',
          assignmentDelayMinutes: 10,
          assignmentIssue: '',
          beforeImageDataUrl: hugeBase64,
          beforeImageName: 'before.png',
          afterImageDataUrl: normalBase64,
          afterImageName: 'after.png',
          customValues: {
            __proto__: 'evil',
            col_1: 'قيمة مخصصة',
          },
          monthYear: '12-2026',
          createdAt: '2026-12-01T09:10:00.000Z',
        },
      ],
      customColumns: [{ id: 'col_1', name: 'رقم الفني', type: 'text' }],
      activityLogs: [
        {
          id: 'log-1',
          timestamp: '2026-12-01T09:11:00.000Z',
          displayDate: '01-12-2026',
          displayTime: '09:11',
          action: 'create',
          workOrder: 'WO-7711',
          title: 'إضافة بلاغ جديد',
          summary: 'إضافة أمر عمل WO-7711',
        },
      ],
    });

    store.upsertWorkspace({
      deviceId: 'dev_user_2',
      operatorName: 'خالد السبيعي',
      operatorPhone: '0559998877',
      version: '1.3.6',
      reports: [],
      customColumns: [],
      activityLogs: [],
    });

    assert.equal(s1.userKey, 'dev_user_1');
    assert.equal(s1.reportsCount, 1);

    const summaries = store.listSummaries();
    assert.equal(summaries.length, 2);

    // Reload from disk verifies persistence & sanitization
    const reloaded = createUserWorkspacesStore({ persistFilePath: storePath });
    const u1 = reloaded.getWorkspace('dev_user_1');
    assert.ok(u1);
    assert.equal(u1.operatorName, 'أحمد العتيبي');
    assert.equal(u1.reports.length, 1);
    // Huge inline base64 >260KB must be stripped while <=260KB base64 is retained
    assert.equal(u1.reports[0].beforeImageDataUrl, '');
    assert.equal(u1.reports[0].beforeImageName, 'before.png');
    assert.equal(u1.reports[0].afterImageDataUrl, normalBase64);
    assert.equal(u1.reports[0].customValues?.col_1, 'قيمة مخصصة');
    assert.equal(Object.prototype.hasOwnProperty.call(u1.reports[0].customValues || {}, '__proto__'), false);

    assert.equal(reloaded.deleteWorkspace('dev_user_2'), true);
    assert.equal(reloaded.listSummaries().length, 1);
    assert.equal(reloaded.getWorkspace('dev_user_2'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createOwnerSessionStore supports TTL expiration and rotateSession invalidating old tokens', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-sess-ttl-'));
  const sessionPath = path.join(tmpDir, 'sessions.json');

  try {
    const store = createOwnerSessionStore({ persistFilePath: sessionPath, ttlMs: 80 });
    const token1 = store.createSession('owner@example.com');
    const rotated = store.rotateSession(token1);
    assert.ok(rotated);
    assert.notEqual(rotated.token, token1);
    assert.equal(store.getSession(token1), null);
    assert.equal(store.getSession(rotated.token, { touch: true })?.email, 'owner@example.com');

    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(store.getSession(rotated.token), null);
    assert.equal(store.size(), 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createBannedUsersStore persists every bound device and the unban tombstone without keeping the ban active', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-bans-'));
  const banPath = path.join(tmpDir, 'banned-users.json');

  try {
    const store1 = createBannedUsersStore({ persistFilePath: banPath });
    const entry = store1.banUser({
      userKey: 'dev_banned_9',
      deviceId: 'dev_banned_9',
      deviceIds: ['dev_banned_9', 'dev_banned_secondary'],
      operatorName: 'مشغل محظور',
      operatorPhone: '+966 55 444 3322',
      uid: 'uid_999',
      reason: 'مخالفة سياسات التشغيل',
      bannedBy: 'youssef.i.ahmed.dev@gmail.com',
    });

    assert.equal(entry.userKey, 'dev_banned_9');
    assert.equal(store1.listBans().length, 1);

    const store2 = createBannedUsersStore({ persistFilePath: banPath });
    assert.ok(store2.isBanned({ userKey: 'dev_banned_9' }));
    assert.ok(store2.isBanned({ deviceId: 'dev_banned_9' }));
    assert.ok(store2.isBanned({ deviceId: 'dev_banned_secondary', operatorPhone: '0559999999' }));
    assert.ok(store2.isBanned({ operatorPhone: '966554443322' }));
    assert.ok(store2.isBanned({ uid: 'uid_999' }));
    assert.equal(store2.isBanned({ deviceId: 'dev_clean_1', operatorPhone: '0500000000' }), null);

    const removed = store2.unbanUser('dev_banned_9');
    assert.ok(removed);
    assert.equal(store2.listBans().length, 0);
    assert.equal(store2.isBanned({ deviceId: 'dev_banned_secondary' }), null);
    assert.ok(store2.listUnbans()[0]?.deviceIds.includes('dev_banned_secondary'));

    const store3 = createBannedUsersStore({ persistFilePath: banPath });
    assert.equal(store3.isBanned({ deviceId: 'dev_banned_9' }), null);
    assert.ok(store3.listUnbans()[0]?.deviceIds.includes('dev_banned_secondary'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('updateEvent generates Arabic auto-diffs for changed fields and resolveDashboardActionLabel classifies BAN/UNBAN', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-autodiff-'));
  const storePath = path.join(tmpDir, 'telemetry.json');

  try {
    const store = createTelemetryStore({ persistFilePath: storePath });
    store.recordEvent({
      eventId: 'ev-diff-1',
      deviceId: 'dev_1',
      operatorName: 'فني أول',
      operatorPhone: '0500000000',
      actionSummary: 'إضافة بلاغ',
      actionType: 'CREATE_REPORT',
      version: '2.0.0',
      workOrder: 'WO-55',
      report: {
        contractor: 'الخريف',
        location: 'الشرق',
      },
    });

    const updated = store.updateEvent('ev-diff-1', {
      ownerNotes: 'ملاحظة مدققة',
      report: {
        contractor: 'اليمامة',
        location: 'الغرب',
      },
    });

    assert.ok(updated?.changes && updated.changes.length >= 3);
    assert.ok(updated.changes.some((c) => c.label === 'ملاحظات المالك' && c.newValue === 'ملاحظة مدققة'));
    assert.ok(updated.changes.some((c) => c.label === 'المقاول' && c.oldValue === 'الخريف' && c.newValue === 'اليمامة'));
    assert.ok(updated.changes.some((c) => c.label === 'الموقع' && c.oldValue === 'الشرق' && c.newValue === 'الغرب'));

    assert.equal(resolveDashboardActionLabel('BAN_USER'), 'حظر / فك حظر');
    assert.equal(resolveDashboardActionLabel('UNBAN_USER'), 'حظر / فك حظر');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('deleteEvents removes multiple telemetry and SQL events, persists tombstones, and prevents re-ingest', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-bulk-del-'));
  const storePath = path.join(tmpDir, 'telemetry.json');

  try {
    const store = createTelemetryStore({ persistFilePath: storePath });
    store.recordEvent({
      eventId: 'bulk-1',
      deviceId: 'dev_1',
      operatorName: 'فني 1',
      operatorPhone: '0501111111',
      actionSummary: 'حركة أولى',
      actionType: 'CREATE_REPORT',
      version: '2.0.0',
    });
    store.recordEvent({
      eventId: 'bulk-2',
      deviceId: 'dev_2',
      operatorName: 'فني 2',
      operatorPhone: '0502222222',
      actionSummary: 'حركة ثانية',
      actionType: 'UPDATE_REPORT',
      version: '2.0.0',
    });
    store.recordEvent({
      eventId: 'bulk-keep',
      deviceId: 'dev_3',
      operatorName: 'فني 3',
      operatorPhone: '0503333333',
      actionSummary: 'حركة باقية',
      actionType: 'CREATE_REPORT',
      version: '2.0.0',
    });

    const bulkResult = store.deleteEvents(['bulk-1', 'bulk-2', 'sql_91', 'sql_91', 'nonexistent']);
    assert.equal(bulkResult.deletedCount, 3);
    assert.deepEqual(bulkResult.sqlRowIds, [91]);

    // Remaining list has only bulk-keep
    const remaining = store.listAll();
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, 'bulk-keep');

    // Tombstone prevents deleted eventId from re-ingesting
    const reIngested = store.recordEvent({
      eventId: 'bulk-1',
      deviceId: 'dev_1',
      operatorName: 'فني 1',
      operatorPhone: '0501111111',
      actionSummary: 'إعادة إرسال محذوفة',
      actionType: 'CREATE_REPORT',
      version: '2.0.0',
    });
    assert.equal(reIngested.id, 'bulk-1');
    assert.equal(store.listAll().length, 1);

    // Reload from disk preserves deletions & tombstones
    const reloaded = createTelemetryStore({ persistFilePath: storePath });
    assert.equal(reloaded.listAll().length, 1);
    const merged = reloaded.mergeWithSqlEvents(
      [
        {
          id: 91,
          deviceId: 'dev_sql',
          operatorName: 'SQL Deleted',
          actionSummary: 'Should stay hidden',
          actionType: 'CREATE_REPORT',
        },
        {
          id: 92,
          deviceId: 'dev_sql2',
          operatorName: 'SQL Active',
          actionSummary: 'Active SQL row',
          actionType: 'CREATE_REPORT',
          timestamp: '2026-12-05T10:00:00.000Z',
        },
      ],
      '2.0.0'
    );
    assert.equal(merged.some((ev) => ev.id === 'sql_91'), false);
    assert.equal(merged.some((ev) => ev.id === 'sql_92'), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createUserWorkspacesStore folds 900+ reports across sessions/deviceIds sharing verified Name+Phone and enforces owner tombstones', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-fold-'));
  const storePath = path.join(tmpDir, 'workspaces.json');

  try {
    const store = createUserWorkspacesStore({ persistFilePath: storePath });
    const bulkReports = Array.from({ length: 900 }, (_, i) => ({
      id: `rep-bulk-${i + 1}`,
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      location: 'شمال الرياض',
      workOrder: `WO-${100000 + i}`,
      operationDate: '05-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '08:05',
      assignmentDate: '05-12-2026',
      assignmentTime: '08:10',
      reportIssue: '',
      assignmentDelayMinutes: 10,
      assignmentIssue: '',
      monthYear: '12-2026',
      createdAt: '2026-12-05T08:10:00.000Z',
    }));

    const first = store.upsertWorkspace({
      deviceId: 'dev_old_browser',
      operatorName: 'يوسف أحمد',
      operatorPhone: '0551234567',
      version: '2.0.07',
      reports: bulkReports,
    });
    assert.equal(first.reportsCount, 900);

    // Owner permanently deletes rep-bulk-1 on Dashboard
    const delRes = store.deleteWorkspaceReport({
      userKey: 'dev_old_browser',
      reportId: 'rep-bulk-1',
      mode: 'dashboard_and_user',
    });
    assert.equal(delRes.removed, true);

    // Same operator reconnects from a brand-new deviceId / cleared origin with an empty local snapshot
    const next = store.upsertWorkspace({
      deviceId: 'dev_fresh_session',
      operatorName: '  يوسف   أحمد ',
      operatorPhone: '+966 55 123 4567',
      version: '2.0.08',
      reports: [],
    });

    assert.equal(next.userKey, 'dev_fresh_session');
    assert.equal(next.reportsCount, 899);
    assert.ok(next.pendingDualDeleteIds?.includes('rep-bulk-1'));
    assert.equal(store.listSummaries().length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createUserWorkspacesStore persists and restores customTemplates, templateSchemas, templateReports, and notes across disk reloads', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-full-restore-'));
  const storePath = path.join(tmpDir, 'workspaces.json');

  try {
    const store = createUserWorkspacesStore({ persistFilePath: storePath });
    store.upsertWorkspace({
      deviceId: 'dev_orig',
      operatorName: 'خالد الميداني',
      operatorPhone: '0507778899',
      version: '2.0.17',
      reports: [
        {
          id: 'main-rep-1',
          contractor: 'الخريف',
          reportType: 'تسرب عداد',
          location: 'جدة',
          workOrder: 'WO-771',
          operationDate: '06-12-2026',
          operationStartTime: '09:00',
          whatsappReceivedTime: '09:02',
          assignmentDate: '06-12-2026',
          assignmentTime: '09:05',
          reportIssue: '',
          assignmentDelayMinutes: 5,
          assignmentIssue: '',
          monthYear: '12-2026',
          createdAt: '2026-12-06T09:05:00.000Z',
        },
      ],
      customTemplates: [
        {
          id: 'tpl_1',
          name: 'قالب صيانة مضخات',
          template: { id: 'tpl_1', name: 'قالب صيانة مضخات', customColumns: [] },
        },
      ],
      templateSchemas: {
        tpl_1: {
          templateId: 'tpl_1',
          customColumns: [{ id: 'col_pump', name: 'رقم المضخة', type: 'text' }],
        },
      },
      templateReports: {
        tpl_1: [
          {
            id: 'tpl-rep-1',
            contractor: 'الخريف',
            reportType: 'فحص مضخة',
            location: 'جنوب الرياض',
            workOrder: 'TPL-WO-1',
            operationDate: '06-12-2026',
            operationStartTime: '10:00',
            whatsappReceivedTime: '10:02',
            assignmentDate: '06-12-2026',
            assignmentTime: '10:05',
            reportIssue: '',
            assignmentDelayMinutes: 5,
            assignmentIssue: '',
            monthYear: '12-2026',
            createdAt: '2026-12-06T10:05:00.000Z',
          },
        ],
      },
      notes: [
        {
          id: 'note_1',
          title: 'ملاحظة مهمة',
          content: 'فحص الصمام الرئيسي',
          color: 'sky',
          pinned: true,
          checklist: [{ id: 'chk_1', text: 'تأكيد الإغلاق', checked: false }],
          createdAt: '2026-12-06T08:00:00.000Z',
          updatedAt: '2026-12-06T08:05:00.000Z',
        },
      ],
    });

    const reloaded = createUserWorkspacesStore({ persistFilePath: storePath });
    const restored = reloaded.restoreByIdentity({
      operatorName: 'خالد الميداني',
      operatorPhone: '+966 50 777 8899',
    });

    assert.equal(restored.matched, true);
    assert.equal(restored.reports.length, 1);
    assert.equal(restored.customTemplates.length, 1);
    assert.ok(restored.templateSchemas.tpl_1);
    assert.equal(restored.templateReports.tpl_1?.length, 1);
    assert.equal(restored.templateReports.tpl_1?.[0].id, 'tpl-rep-1');
    assert.equal(restored.notes.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('account workspace restore keeps the stable public account key and revives only records from the selected backup', () => {
  const store = createUserWorkspacesStore();
  const ownerKey = 'account_public_id_fixed';
  const identity = {
    operatorName: 'مستخدم الحساب',
    operatorPhone: '+966 55 333 4444',
  };
  store.upsertWorkspace({
    ownerKey,
    deviceId: 'device_first',
    ...identity,
    version: '2.0.36',
    reports: [{ id: 'report-from-backup', workOrder: 'WO-RESTORE-1', createdAt: '2026-12-20T10:00:00.000Z' }],
  });
  const backup = store.exportRaw();
  assert.equal(backup[0]?.userKey, ownerKey, 'workspace data is stored under the account public ID');

  store.deleteWorkspaceReport({ userKey: ownerKey, reportId: 'report-from-backup', mode: 'dashboard_and_user' });
  // Routine stale sync still cannot undo the deletion.
  store.upsertWorkspace({
    ownerKey,
    deviceId: 'device_after_password_reset',
    ...identity,
    version: '2.0.36',
    reports: [{ id: 'report-from-backup', workOrder: 'WO-RESTORE-1', createdAt: '2026-12-20T10:00:00.000Z' }],
  });
  assert.equal(store.restoreByIdentity({ ownerKey, ...identity }).reports.length, 0);

  const imported = store.importBackupMerge(backup);
  assert.equal(imported.workspaces, 1);
  assert.equal(imported.restoredReports, 0, 'ordinary restore must not clear the report tombstone');
  assert.equal(store.restoreByIdentity({ ownerKey, ...identity }).reports.length, 0);
  store.importBackupMerge(backup, {
    restoreSelection: [{ userKey: ownerKey, id: 'report-from-backup' }],
  });
  assert.equal(store.getWorkspace(ownerKey)?.ownerDeletedReportIds?.includes('report-from-backup'), false);
  const restored = store.restoreByIdentity({ ownerKey, ...identity });
  assert.equal(restored.matched, true);
  assert.equal(restored.reports[0]?.id, 'report-from-backup');
  assert.equal(store.getWorkspace(ownerKey)?.userKey, ownerKey);

  const migratedStore = createUserWorkspacesStore();
  migratedStore.importBackupMerge([{
    userKey: 'device_legacy_backup',
    deviceId: 'device_legacy_backup',
    ...identity,
    version: '2.0.20',
    lastSyncedAt: '2026-12-19T10:00:00.000Z',
    reports: [{ id: 'legacy-account-report', workOrder: 'WO-LEGACY-1' }],
    customColumns: [],
    activityLogs: [],
  }], {
    accountKeyByLegacyKey: new Map([['device_legacy_backup', ownerKey]]),
  });
  assert.equal(migratedStore.getWorkspace(ownerKey)?.reports[0]?.id, 'legacy-account-report');
  assert.equal(migratedStore.getWorkspace('device_legacy_backup'), null);
});





test('telemetry events + user workspaces survive via durable adapter (Neon)', async () => {
  const collections = new Map<string, unknown>();
  const adapter = {
    loadCollection: async (c: string) => collections.get(c) ?? null,
    save: async (c: string, v: unknown) => { collections.set(c, JSON.parse(JSON.stringify(v))); },
  };
  const { createTelemetryStore, createUserWorkspacesStore } = await import('./telemetryStore.ts');
  const tel1 = createTelemetryStore({ durableAdapter: adapter });
  tel1.recordEvent({ eventId: 'evt_durable_1', deviceId: 'dev1', operatorName: 'أحمد', operatorPhone: '0551111111', actionSummary: 'إضافة بلاغ', actionType: 'create', version: '2.0.47' });
  await tel1.flushPersistence();
  const tel2 = createTelemetryStore({ durableAdapter: adapter });
  await tel2.initDurable();
  assert.equal(tel2.listAll().length, 1);
  tel2.deleteEvent('evt_durable_1');
  await tel2.flushPersistence();
  const tel3 = createTelemetryStore({ durableAdapter: adapter });
  await tel3.initDurable();
  assert.equal(tel3.listAll().length, 0, 'deleted event must not resurrect from durable copy');

  const ws1 = createUserWorkspacesStore({ durableAdapter: adapter });
  ws1.upsertWorkspace({
    ownerKey: 'user_durable', deviceId: 'dev1', operatorName: 'أحمد', operatorPhone: '0551111111',
    version: '2.0.47',
    reports: [{ id: 'rep1', contractor: 'مقاول', reportType: 'تسرب عداد', location: 'الروضة', workOrder: 'WO-1', operationDate: '17-12-2026', operationStartTime: '08:00', assignmentDate: '17-12-2026', assignmentTime: '08:10' }],
  });
  await ws1.flushPersistence();
  const ws2 = createUserWorkspacesStore({ durableAdapter: adapter });
  await ws2.initDurable();
  assert.equal(ws2.getWorkspace('user_durable')?.reports.length, 1);
});

test('stale workspace snapshots cannot roll template schemas or custom templates back', () => {
  const store = createUserWorkspacesStore();
  const base = {
    ownerKey: 'user_versioned',
    operatorName: 'أحمد',
    operatorPhone: '0551111111',
    version: '2.0.95',
    reports: [],
  };
  store.upsertWorkspace({
    ...base,
    deviceId: 'dev_new',
    templateSchemas: {
      tpl_1: {
        templateId: 'tpl_1',
        revision: 2,
        updatedAt: '2026-12-20T12:00:00.000Z',
        columnTitles: { workOrder: 'أمر العمل المعدل' },
      },
    },
    customTemplates: [
      { id: 'tpl_1', name: 'قالب أحدث', revision: 2, updatedAt: '2026-12-20T12:00:00.000Z' },
    ],
  });

  store.upsertWorkspace({
    ...base,
    deviceId: 'dev_backup',
    templateSchemas: {
      tpl_1: {
        templateId: 'tpl_1',
        revision: 99,
        updatedAt: '2026-12-20T11:00:00.000Z',
        columnTitles: { workOrder: 'نسخة احتياطية قديمة' },
      },
    },
    customTemplates: [
      { id: 'tpl_1', name: 'نسخة احتياطية', revision: 99, updatedAt: '2026-12-20T11:00:00.000Z' },
    ],
  });
  let workspace = store.getWorkspace('user_versioned');
  assert.equal((workspace?.templateSchemas as Record<string, { columnTitles: Record<string, string> }>).tpl_1.columnTitles.workOrder, 'أمر العمل المعدل');
  assert.equal((workspace?.customTemplates?.[0] as { name: string }).name, 'قالب أحدث');

  store.upsertWorkspace({
    ...base,
    deviceId: 'dev_new',
    templateSchemas: {
      tpl_1: {
        templateId: 'tpl_1',
        revision: 3,
        updatedAt: '2026-12-20T13:00:00.000Z',
        columnTitles: { workOrder: 'أمر العمل الأحدث' },
      },
    },
  });
  workspace = store.getWorkspace('user_versioned');
  assert.equal((workspace?.templateSchemas as Record<string, { columnTitles: Record<string, string> }>).tpl_1.columnTitles.workOrder, 'أمر العمل الأحدث');
});

test('telemetry and workspace flush reject when durable persistence fails', async () => {
  const failingAdapter = {
    loadCollection: async () => null,
    save: async () => { throw new Error('database unavailable'); },
  };
  const telemetry = createTelemetryStore({ durableAdapter: failingAdapter });
  telemetry.recordEvent({
    eventId: 'evt_persist_fail',
    deviceId: 'dev1',
    operatorName: 'أحمد',
    operatorPhone: '0551111111',
    actionSummary: 'إضافة بلاغ',
    actionType: 'create',
    version: '2.0.95',
  });
  await assert.rejects(telemetry.flushPersistence(), /database unavailable/);

  const workspaces = createUserWorkspacesStore({ durableAdapter: failingAdapter });
  workspaces.upsertWorkspace({
    ownerKey: 'user_persist_fail',
    deviceId: 'dev1',
    operatorName: 'أحمد',
    operatorPhone: '0551111111',
    version: '2.0.95',
    reports: [],
  });
  await assert.rejects(workspaces.flushPersistence(), /database unavailable/);
});


test('ordinary telemetry restore preserves tombstones; exact owner selection revives only that event', () => {
  const store = createTelemetryStore();
  const activeBackup = {
    events: [{
      id: 'evt_backup_restore',
      deviceId: 'dev_backup',
      operatorName: 'مستخدم النسخة',
      operatorPhone: '0551111111',
      actionSummary: 'حدث محفوظ',
      actionType: 'update',
      version: '2.0.95',
      timestamp: '2026-12-20T12:00:00.000Z',
    }],
    deletedIds: [],
  };
  assert.equal(store.importBackupMerge(activeBackup), 1);
  assert.equal(store.deleteEvent('evt_backup_restore').deleted, true);
  assert.equal(store.listAll().length, 0);
  assert.equal(store.importBackupMerge(activeBackup), 1);
  assert.equal(store.listAll().length, 0, 'ordinary restore does not remove a current tombstone');
  assert.deepEqual(store.exportBackupSnapshot().deletedIds, ['evt_backup_restore']);
  store.importBackupMerge(activeBackup, ['evt_backup_restore']);
  assert.equal(store.listAll()[0]?.id, 'evt_backup_restore');
  store.importBackupMerge({ ...activeBackup, deletedIds: ['evt_backup_restore'] });
  assert.equal(store.listAll().length, 0);
  assert.deepEqual(store.exportBackupSnapshot().deletedIds, ['evt_backup_restore']);
});
