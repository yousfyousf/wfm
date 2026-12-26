import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../server.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function routeBetween(startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing route marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `missing route end marker: ${endMarker}`);
  return source.slice(start, end);
}

function assertOrdered(block: string, labels: string[]): void {
  const positions = labels.map((label) => block.indexOf(label));
  for (let i = 0; i < positions.length; i += 1) {
    assert.notEqual(positions[i], -1, `missing required operation: ${labels[i]}`);
    if (i > 0) assert.ok(positions[i - 1]! < positions[i]!, `${labels[i - 1]} must precede ${labels[i]}`);
  }
}

function assertPersistenceFailureResponse(block: string): void {
  assert.match(block, /catch \(err\)/);
  assert.match(block, /res\.status\(503\)\.json\(\{ ok: false, code: 'persistence_unavailable'/);
}

test('event edit/delete endpoints wait for SQL and durable local persistence before success', () => {
  const edit = routeBetween(
    "app.patch('/api/dashboard/events/:eventId'",
    "app.delete('/api/dashboard/events/:eventId'",
  );
  assertOrdered(edit, [
    'const targetSqlEvent = await getTelemetryEventById(sqlId)',
    'await updateTelemetryEventById',
    'await telemetryStore.flushPersistence()',
    'res.json({ ok: true, event: updated })',
  ]);
  assert.match(edit, /const match = \/\^sql_\(\[1-9\]\\d\*\)\$\//);
  assertPersistenceFailureResponse(edit);

  const archive = routeBetween(
    "app.get('/api/dashboard/events/archive'",
    "app.patch('/api/dashboard/events/:eventId'",
  );
  assert.match(archive, /events: sqlPage\.events\.map\(mapSqlArchiveEvent\)/);

  const remove = routeBetween(
    "app.delete('/api/dashboard/events/:eventId'",
    "app.post('/api/dashboard/events/bulk-delete'",
  );
  assertOrdered(remove, [
    'await deleteTelemetryEventById',
    'await telemetryStore.flushPersistence()',
    'res.json({ ok: true, deletedId:',
  ]);
  assertPersistenceFailureResponse(remove);

  const bulk = routeBetween(
    "app.post('/api/dashboard/events/bulk-delete'",
    "app.get('/api/dashboard/users'",
  );
  assertOrdered(bulk, [
    'await Promise.all(',
    'await telemetryStore.flushPersistence()',
    'res.json({\n        ok: true,\n        deletedCount:',
  ]);
  assert.doesNotMatch(bulk, /Promise\.allSettled/);
  assertPersistenceFailureResponse(bulk);
});

test('user deletion persists ban, identity removal, and workspace deletion in safe order', () => {
  const removeUser = routeBetween(
    "app.delete('/api/dashboard/users/:userKey'",
    "app.delete('/api/dashboard/users/:userKey/reports/:reportId'",
  );
  assertOrdered(removeUser, [
    'await bannedUsersStore.flushPersistence()',
    'const deletedApproval = userApprovalStore.deleteUser(cleanKey)',
    'await userApprovalStore.flushPersistence()',
    'userWorkspacesStore.deleteWorkspace(key)',
    'await userWorkspacesStore.flushPersistence()',
    'res.json({\n      ok: true,\n      deletedKey:',
  ]);
  assertPersistenceFailureResponse(removeUser);
  assert.match(removeUser, /تعذر حفظ الحظر؛ لم تُحذف هوية المزامنة أو مساحة المستخدم/);
  assert.match(removeUser, /تعذر حفظ إزالة هوية المزامنة؛ لم تُحذف مساحة المستخدم/);
});

test('new-device binding, password changes, and owner approval flush before success', () => {
  const login = routeBetween(
    "app.post('/api/operator/login'",
    "app.post('/api/operator/password/setup'",
  );
  assertOrdered(login, [
    'userApprovalStore.bindDevice(',
    'await userApprovalStore.flushPersistence()',
    'issueOperatorTokenResponse(res, bound, deviceId)',
  ]);
  assert.match(login, /تعذر حفظ ربط هذا الجهاز في التخزين الدائم/);

  const approve = routeBetween(
    "app.post('/api/dashboard/users/:userKey/approve'",
    "app.post('/api/dashboard/users/:userKey/suspend'",
  );
  assertOrdered(approve, [
    'userApprovalStore.approveUserResult(',
    'await userApprovalStore.flushPersistence()',
    'res.json({ ok: true, userKey: entry.userKey, status: entry.status })',
  ]);
  assertPersistenceFailureResponse(approve);

  const passwordSetup = routeBetween(
    "app.post('/api/operator/password/setup'",
    "app.post('/api/operator/password/change'",
  );
  assertOrdered(passwordSetup, [
    'userApprovalStore.setPassword(approval.userKey, body.password)',
    'await userApprovalStore.flushPersistence()',
    'issueOperatorTokenResponse(res, updated, deviceId)',
  ]);
  assert.match(passwordSetup, /تعذر حفظ كلمة السر في التخزين الدائم/);
});

test('full backup exports SQL telemetry and restores selected SQL rows before merging other stores', () => {
  const backup = routeBetween(
    "app.get('/api/dashboard/full-backup'",
    "app.post('/api/dashboard/full-backup/restore'",
  );
  assert.match(source, /exportAllTelemetryEventsForBackup\(\)/);
  assert.match(source, /combineTelemetryBackupSnapshots\(/);
  assert.match(backup, /data: await collectFullBackupData\(\)/);
  assert.doesNotMatch(backup, /getFullBackupSqlUnsupportedResponse|res\.status\(409\)/);

  const restore = routeBetween(
    "app.post('/api/dashboard/full-backup/restore'",
    '// Live Scoped Profanity Rules Store & API',
  );
  assertOrdered(restore, [
    'const selectedSqlTelemetryRows = selectSqlTelemetryRowsForRestore(',
    'await restoreMissingTelemetryEventsFromBackup(selectedSqlTelemetryRows)',
    'لم يبدأ دمج بقية بيانات النسخة.',
    'await socialStore.refreshFromDurable()',
    'const userAiKeysRestored = await userAiKeyStore.importBackupMerge(',
    'const counts = {',
    'mediaItems: mediaStore.importBackupMerge(data.media, {',
    'selectedMediaIds: requestedRestoreSelection.media,',
  ]);
  assert.match(restore, /mediaStore\.importBackupMerge\(data\.media,\s*\{[\s\S]*?selectedMediaIds: requestedRestoreSelection\.media/);
  assert.match(restore, /code: 'telemetry_sql_restore_failed'/);
  assert.match(restore, /sqlTelemetryRowsRestored,/);
  assert.doesNotMatch(restore, /getFullBackupSqlUnsupportedResponse|res\.status\(409\)/);
});

test('template creation at capacity returns an explicit conflict on both creation routes', () => {
  const sharedCreate = routeBetween(
    "app.post('/api/templates'",
    "app.post('/api/templates/:id/try'",
  );
  const ownerCreate = routeBetween(
    "app.post('/api/dashboard/templates'",
    "app.patch('/api/dashboard/templates/:id'",
  );

  for (const route of [sharedCreate, ownerCreate]) {
    assert.match(route, /err instanceof TemplateCapacityError/);
    assert.match(route, /res\.status\(atCapacity \? 409 : 400\)/);
    assert.match(route, /code: 'template_limit_reached'/);
  }
});
