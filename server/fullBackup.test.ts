import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFullBackupEnvelope,
  parseFullBackupEnvelope,
  parseFullBackupRestoreSelection,
} from './fullBackup.ts';

test('full backup preserves the complete SQL telemetry archive and registered users beyond former caps', () => {
  const registeredUsers = Array.from({ length: 205 }, (_, i) => ({ email: `user${i}@example.com` }));
  const events = Array.from({ length: 1_501 }, (_, i) => ({
    id: `sql_${i + 1}`,
    sqlRowId: i + 1,
    deviceId: `device_${i}`,
    operatorName: `operator_${i}`,
    operatorPhone: null,
    actionSummary: `action_${i}`,
    actionType: 'UPDATE',
    version: '2.0.95',
    timestamp: `2026-12-20T12:00:${String(i % 60).padStart(2, '0')}.000Z`,
    ip: null,
  }));
  const envelope = buildFullBackupEnvelope({
    appVersion: '2.0.95',
    data: { registeredUsers, telemetryEvents: { events, deletedIds: [] } },
  });

  assert.equal(envelope.counts.registeredUsers, 205);
  assert.equal(envelope.counts.telemetryEvents, 1_501);
  const parsed = parseFullBackupEnvelope(envelope);
  assert.ok('envelope' in parsed);
  if (!('envelope' in parsed)) return;
  assert.equal(parsed.envelope.data.registeredUsers.length, 205);
  assert.equal(parsed.envelope.data.telemetryEvents.events.length, 1_501);
  assert.equal(parsed.envelope.data.telemetryEvents.events[1_500] &&
    (parsed.envelope.data.telemetryEvents.events[1_500] as { id: string }).id, 'sql_1501');
});

test('restore selection accepts only bounded exact identifiers and safe owner-item pairs', () => {
  assert.deepEqual(parseFullBackupRestoreSelection({
    posts: ['post-a', 'post-a', '__proto__', 5],
    customerSync: ['customer-1'],
    userAiKeys: [
      { collection: `userAiKeys:${'a'.repeat(64)}`, id: 'key-1' },
      { collection: 'userAiKeys:not-a-hash', id: 'key-2' },
      { collection: `userAiKeys:${'a'.repeat(64)}`, id: '__proto__' },
    ],
    notes: [
      { userKey: 'usr_owner', id: 'note-1' },
      { userKey: '__proto__', id: 'note-2' },
      { userKey: 'usr_owner', id: 'note-1' },
    ],
  }), {
    posts: ['post-a'], comments: [], chats: [], templates: [], customerSync: ['customer-1'],
    media: [], telemetryEvents: [], workspaceReports: [],
    notes: [{ userKey: 'usr_owner', id: 'note-1' }],
    userAiKeys: [{ collection: `userAiKeys:${'a'.repeat(64)}`, id: 'key-1' }],
  });
});

test('backup envelope rejects personal AI keys unless every key uses the independent backup ciphertext format', () => {
  const base = {
    appVersion: '2.0.36',
    data: {
      userAiKeys: {
        [`userAiKeys:${'a'.repeat(64)}`]: [{
          id: 'key-1', ownerName: 'Contributor', provider: 'gemini', label: 'Meter', model: 'gemini-2.5-pro',
          enabled: true, addedAt: '2026-12-20T12:00:00.000Z', last4: '1234', keyEnc: 'plaintext-secret',
        }],
      },
    },
  };
  assert.throws(() => buildFullBackupEnvelope(base), /غير مشفرة/);
  const invalidRestore = parseFullBackupEnvelope({
    kind: 'wfm-full-server-backup',
    version: 2,
    data: { ...base.data, aiKeyBackupEncryption: 'wfm-backup-aes-256-gcm-v1' },
  });
  assert.ok('error' in invalidRestore);
});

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

test('full backup preserves groups, personal hides, and every archived chat beyond the old cap', () => {
  const chats = Array.from({ length: 2_505 }, (_, i) => ({ id: `msg_${i}`, text: `message ${i}` }));
  const envelope = buildFullBackupEnvelope({
    appVersion: '2.0.95',
    data: {
      chats,
      groups: [{ id: 'grp_1', title: 'فريق العمل' }],
      groupMemberships: [{ id: 'grp_1:usr_a', groupId: 'grp_1', userKey: 'usr_a' }],
      messageHides: [{ id: 'msg_1:usr_a', messageId: 'msg_1', userKey: 'usr_a' }],
    },
  });
  assert.equal(envelope.version, 2);
  assert.equal(envelope.counts.chats, 2_505);
  assert.equal(envelope.counts.groups, 1);
  assert.equal(envelope.counts.groupMemberships, 1);
  assert.equal(envelope.counts.messageHides, 1);
  const parsed = parseFullBackupEnvelope(envelope);
  assert.ok('envelope' in parsed);
  if (!('envelope' in parsed)) return;
  assert.equal(parsed.envelope.data.chats.length, 2_505);
  assert.deepEqual(parsed.envelope.data.groups, [{ id: 'grp_1', title: 'فريق العمل' }]);
  assert.deepEqual(parsed.envelope.data.messageHides, [
    { id: 'msg_1:usr_a', messageId: 'msg_1', userKey: 'usr_a' },
  ]);
});

test('full backup preserves records and deletion markers beyond former bounds through restore parsing', () => {
  const posts = Array.from({ length: 5_001 }, (_, i) => `post_deleted_${i}`);
  posts[5_000] = `post_deleted_${'x'.repeat(130)}`;
  const customerEntries = Object.fromEntries(
    Array.from({ length: 10_001 }, (_, i) => [
      `customer_${i}`,
      { record: { key: `customer_${i}` }, seq: i, ...(i === 10_000 ? { deleted: true } : {}) },
    ]),
  );
  const noteHistory = Array.from({ length: 201 }, (_, i) => ({ id: `note_${i}` }));
  const noteUsers = Object.fromEntries(
    Array.from({ length: 1_001 }, (_, i) => [`user_${i}`, [{ id: `note_${i}` }]]),
  );
  const envelope = buildFullBackupEnvelope({
    appVersion: '2.0.95',
    data: {
      userApprovals: Array.from({ length: 5_000 }, (_, i) => ({ id: `approval_${i}` })),
      customerSync: { seq: 10_000, entries: customerEntries },
      groups: Array.from({ length: 10_000 }, (_, i) => ({ id: `group_${i}` })),
      tombstones: { posts, comments: [], chats: [] },
      telemetryEvents: { events: [], deletedIds: Array.from({ length: 501 }, (_, i) => `event_${i}`) },
      templates: { templates: [], deletedTemplateIds: Array.from({ length: 1_001 }, (_, i) => `template_${i}`) },
      notes: { user_a: noteHistory, ...noteUsers },
      notesTombstones: Object.fromEntries(
        Array.from({ length: 501 }, (_, i) => [`user_${i}`, [{ id: `deleted_note_${i}` }]]),
      ),
    },
  });

  assert.equal(envelope.data.userApprovals.length, 5_000);
  assert.equal(envelope.data.customerSync?.entries && Object.keys(envelope.data.customerSync.entries).length, 10_001);
  assert.equal(envelope.data.groups.length, 10_000);
  assert.equal(envelope.data.tombstones.posts.length, 5_001);
  assert.equal(envelope.data.tombstones.posts[5_000], posts[5_000]);
  assert.equal(envelope.data.telemetryEvents.deletedIds.length, 501);
  assert.equal(envelope.data.templates.deletedTemplateIds.length, 1_001);
  assert.equal((envelope.data.notes.user_a as unknown[]).length, 201);
  assert.equal(Object.keys(envelope.data.notes).length, 1_002);
  assert.equal(Object.keys(envelope.data.notesTombstones).length, 501);

  const parsed = parseFullBackupEnvelope(envelope);
  assert.ok('envelope' in parsed);
  if (!('envelope' in parsed)) return;
  assert.equal(parsed.envelope.data.customerSync?.entries.customer_10000 &&
    (parsed.envelope.data.customerSync.entries.customer_10000 as { deleted?: boolean }).deleted, true);
  assert.equal(parsed.envelope.data.tombstones.posts.length, 5_001);
  assert.equal(parsed.envelope.data.telemetryEvents.deletedIds.length, 501);
  assert.equal(parsed.envelope.data.templates.deletedTemplateIds.length, 1_001);
});

test('full backup and restore reject collections that would be truncated by compatibility bounds', () => {
  const tooManyPosts = Array.from({ length: 301 }, (_, i) => ({ id: `post_${i}` }));
  assert.throws(
    () => buildFullBackupEnvelope({ appVersion: '2.0.95', data: { posts: tooManyPosts } }),
    /مجموعة posts الحد المدعوم/,
  );
  const parsed = parseFullBackupEnvelope({
    kind: 'wfm-full-server-backup',
    version: 2,
    data: { posts: tooManyPosts },
  });
  assert.ok('error' in parsed);
  if ('error' in parsed) assert.match(parsed.error, /مجموعة posts الحد المدعوم/);
});

test('full backup explicitly rejects media that cannot fit and voice history beyond restore limits', () => {
  const oversizedMedia = Array.from({ length: 17 }, (_, i) => ({
    id: `media_${i}`,
    sizeBytes: 8 * 1024 * 1024,
    dataBase64: 'AAAA',
  }));
  assert.throws(
    () => buildFullBackupEnvelope({ appVersion: '2.0.95', data: { media: oversizedMedia } }),
    /حد الحجم الكلي/,
  );
  const rejectedMedia = parseFullBackupEnvelope({
    kind: 'wfm-full-server-backup',
    version: 2,
    data: { media: oversizedMedia },
  });
  assert.ok('error' in rejectedMedia);
  if ('error' in rejectedMedia) assert.match(rejectedMedia.error, /حد الحجم الكلي/);

  assert.throws(
    () => buildFullBackupEnvelope({
      appVersion: '2.0.95',
      data: { media: [{ id: 'truncated', sizeBytes: 3, dataBase64: 'AA==' }] },
    }),
    /مبتورة/,
  );

  const tooMuchVoiceHistory = {
    user_a: Array.from({ length: 21 }, (_, i) => ({
      id: `voice_${i}`,
      text: `query ${i}`,
      createdAt: '2026-12-20T10:00:00.000Z',
    })),
  };
  assert.throws(
    () => buildFullBackupEnvelope({ appVersion: '2.0.95', data: { voiceSearchHistory: tooMuchVoiceHistory } }),
    /سجلات البحث الصوتي/,
  );
  const rejectedVoiceHistory = parseFullBackupEnvelope({
    kind: 'wfm-full-server-backup',
    version: 2,
    data: { voiceSearchHistory: tooMuchVoiceHistory },
  });
  assert.ok('error' in rejectedVoiceHistory);
  if ('error' in rejectedVoiceHistory) assert.match(rejectedVoiceHistory.error, /سجلات البحث الصوتي/);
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
