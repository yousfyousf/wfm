import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFullBackupEnvelope,
  parseFullBackupEnvelope,
} from './fullBackup.ts';

test('full backup carries account-keyed workspaces and customer-sync deletion markers', () => {
  const envelope = buildFullBackupEnvelope({
    appVersion: '2.0.36',
    exportedAt: '2026-12-20T12:00:00.000Z',
    data: {
      userWorkspaces: [{ userKey: 'account_public_id', deviceId: 'device_1', reports: [{ id: 'report_1' }] }],
      customerSync: {
        seq: 9,
        entries: {
          customer_1: { record: { key: 'customer_1', name: 'عميل' }, seq: 8 },
          customer_deleted: { record: { key: 'customer_deleted' }, seq: 9, deleted: true },
        },
      },
      voiceSearchHistory: {
        account_public_id: [
          { id: 'voice_1', text: 'ابحث عن العداد', createdAt: '2026-12-20T10:00:00.000Z' },
          { id: 'bad', text: '', createdAt: 'invalid' },
        ],
      },
    },
  });

  assert.equal(envelope.counts.userWorkspaces, 1);
  assert.equal(envelope.counts.customerSyncEntries, 2);
  assert.equal(envelope.counts.voiceSearchHistoryUsers, 1);
  const parsed = parseFullBackupEnvelope(envelope);
  assert.ok('envelope' in parsed);
  if (!('envelope' in parsed)) return;
  assert.equal(parsed.envelope.data.userWorkspaces[0] && (parsed.envelope.data.userWorkspaces[0] as { userKey: string }).userKey, 'account_public_id');
  assert.deepEqual(parsed.envelope.data.customerSync?.entries.customer_deleted, {
    record: { key: 'customer_deleted' },
    seq: 9,
    deleted: true,
  });
  assert.deepEqual(parsed.envelope.data.voiceSearchHistory.account_public_id, [
    { id: 'voice_1', text: 'ابحث عن العداد', createdAt: '2026-12-20T10:00:00.000Z' },
  ]);
});

test('full backup carries video bytes and telemetry deletion markers', () => {
  const envelope = buildFullBackupEnvelope({
    appVersion: '2.0.36',
    data: {
      media: [{ id: 'med_1', sizeBytes: 3, dataBase64: 'BwcH', mimeType: 'video/webm' }],
      telemetryEvents: {
        events: [{ id: 'evt_1', actionSummary: 'تحديث' }],
        deletedIds: ['evt_deleted'],
      },
    },
  });
  assert.equal(envelope.counts.mediaItems, 1);
  assert.equal(envelope.counts.telemetryEvents, 1);
  const parsed = parseFullBackupEnvelope(envelope);
  assert.ok('envelope' in parsed);
  if (!('envelope' in parsed)) return;
  assert.deepEqual(parsed.envelope.data.media[0], {
    id: 'med_1', sizeBytes: 3, dataBase64: 'BwcH', mimeType: 'video/webm',
  });
  assert.deepEqual(parsed.envelope.data.telemetryEvents.deletedIds, ['evt_deleted']);
});

test('legacy full-backup files still normalize with empty account data collections', () => {
  const parsed = parseFullBackupEnvelope({
    kind: 'wfm-full-server-backup',
    version: 1,
    data: { userApprovals: [] },
  });
  assert.ok('envelope' in parsed);
  if (!('envelope' in parsed)) return;
  assert.deepEqual(parsed.envelope.data.userWorkspaces, []);
  assert.equal(parsed.envelope.data.customerSync, null);
  assert.deepEqual(parsed.envelope.data.voiceSearchHistory, {});
});
