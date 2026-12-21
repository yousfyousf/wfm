import assert from 'node:assert/strict';
import test from 'node:test';
import {
  combineTelemetryBackupSnapshots,
  selectSqlTelemetryRowsForRestore,
  type SqlTelemetryBackupRow,
} from './telemetrySqlBackup.ts';

function sqlRow(id: number): SqlTelemetryBackupRow {
  return {
    id,
    deviceId: `device_${id}`,
    operatorName: `operator_${id}`,
    operatorPhone: null,
    actionSummary: `SQL action ${id}`,
    actionType: 'UPDATE',
    version: '2.0.95',
    timestamp: new Date(`2026-12-20T12:00:${String(id % 60).padStart(2, '0')}.000Z`),
    ip: null,
  };
}

test('full telemetry backup includes all SQL rows, keeps local-only annotations, and deduplicates the mirror', () => {
  const sqlRows = Array.from({ length: 1_205 }, (_, index) => sqlRow(index + 1));
  const snapshot = combineTelemetryBackupSnapshots(sqlRows, {
    events: [
      {
        id: 'local_mirror_2',
        eventId: 'event_2',
        sqlRowId: 2,
        deviceId: 'stale-local-device',
        operatorName: 'stale-local-name',
        actionSummary: 'stale local action',
        actionType: 'CREATE',
        timestamp: '2026-12-20T11:00:00.000Z',
        ownerNotes: 'تعليق إداري محفوظ محليًا',
      },
      { id: 'local_only_1', actionSummary: 'حدث محلي غير موجود في SQL', timestamp: '2026-12-19T12:00:00.000Z' },
    ],
    deletedIds: ['sql_9', 'sql_9', 'local_deleted_1'],
  });

  assert.equal(snapshot.events.length, 1_206);
  const mirrored = snapshot.events.find((item) => (item as { sqlRowId?: number }).sqlRowId === 2) as Record<string, unknown>;
  assert.equal(mirrored.id, 'sql_2');
  assert.equal(mirrored.actionSummary, 'SQL action 2');
  assert.equal(mirrored.ownerNotes, 'تعليق إداري محفوظ محليًا');
  assert.deepEqual(snapshot.deletedIds, ['sql_9', 'local_deleted_1']);
  assert.equal((snapshot.events.at(-1) as { id: string }).id, 'local_only_1');
});

test('SQL backup restore includes only explicitly selected active SQL rows and rejects malformed selected IDs', () => {
  const rows = [1, 2, 3].map((id) => ({
    ...sqlRow(id),
    id: `sql_${id}`,
    sqlRowId: id,
  }));
  const snapshot = {
    events: [...rows, { id: 'local_only', actionSummary: 'local' }],
    deletedIds: ['sql_3'],
  };

  assert.deepEqual(selectSqlTelemetryRowsForRestore(snapshot, []), []);
  const selected = selectSqlTelemetryRowsForRestore(snapshot, ['sql_1', 'sql_3', 'local_only']);
  assert.deepEqual(selected.map((item) => item.id), [1]);
  assert.equal(selected[0]?.actionSummary, 'SQL action 1');
  const legacySelected = selectSqlTelemetryRowsForRestore({
    events: [{ ...sqlRow(4), id: 'legacy-event-4', sqlRowId: 4 }],
    deletedIds: [],
  }, ['legacy-event-4']);
  assert.deepEqual(legacySelected.map((item) => item.id), [4]);

  assert.throws(() => selectSqlTelemetryRowsForRestore({
    events: [{ ...rows[0], sqlRowId: 7 }],
    deletedIds: [],
  }, ['sql_1']), /does not match/);
  assert.throws(() => selectSqlTelemetryRowsForRestore({
    events: [{ ...rows[0], deviceId: 'x\0y' }],
    deletedIds: [],
  }, ['sql_1']), /Invalid selected SQL telemetry field/);
});
