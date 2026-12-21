import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFullBackupRestoreCandidates, restoreCandidateKindLabel, selectionFromRestoreCandidates } from './fullBackupRestore.ts';

test('restore chooser lists active backup items, excludes backup tombstones, and builds exact item selections', () => {
  const backup = {
    kind: 'wfm-full-server-backup',
    data: {
      posts: [{ id: 'post_keep', text: 'منشور موجود' }, { id: 'post_dead', text: 'محذوف بالنسخة' }],
      comments: [{ id: 'comment_1', text: 'تعليق' }],
      chats: [{ id: 'chat_1', text: 'رسالة خاصة' }],
      tombstones: { posts: ['post_dead'], comments: [], chats: [] },
      templates: { templates: [{ id: 'tpl_1', name: 'قالب' }], deletedTemplateIds: [] },
      customerSync: { entries: { customer_1: { record: { name: 'عميل' }, seq: 1 } } },
      userWorkspaces: [{ userKey: 'usr_account', reports: [{ id: 'report_1', workOrder: 'WO-1' }], templateReports: {}, ownerDeletedReportIds: [] }],
      telemetryEvents: { events: [{ id: 'event_1', actionSummary: 'تحديث' }], deletedIds: [] },
      media: [
        { id: 'media_1', postId: 'post_keep', mimeType: 'video/webm', label: '480p', sizeBytes: 4, dataBase64: 'AQIDBA==' },
        { id: 'media_2', postId: 'post_keep', mimeType: 'video/mp4', label: '720p', sizeBytes: 4, dataBase64: 'BQYHCA==' },
      ],
      notes: { usr_account: [{ id: 'note_1', title: 'ملاحظة' }] },
      notesTombstones: { usr_account: [{ id: 'note_dead', deletedAt: '2026-12-20T00:00:00.000Z' }] },
      aiKeyBackupEncryption: 'wfm-backup-aes-256-gcm-v1',
      userAiKeys: {
        [`userAiKeys:${'a'.repeat(64)}`]: [
          { id: 'key_1', ownerName: 'مساهم 1', provider: 'gemini', label: 'عدادات', last4: '9abc', keyEnc: 'wfm-bak1.nonce.tag.cipher' },
          { id: 'key_2', ownerName: 'مساهم 2', provider: 'groq', label: 'تجربة', last4: '1234', keyEnc: 'wfm-bak1.nonce.tag.cipher2' },
          { id: 'key_plain', ownerName: 'مساهم 3', provider: 'mistral', label: 'غير مشفر', last4: '0000', keyEnc: 'sk-secret-plaintext' },
        ],
      },
    },
  };
  const candidates = buildFullBackupRestoreCandidates(backup);
  const ids = candidates.map((candidate) => candidate.id);
  assert.ok(ids.includes('post_keep'));
  assert.ok(!ids.includes('post_dead'));
  assert.ok(!ids.includes('note_dead'));
  assert.deepEqual(selectionFromRestoreCandidates(candidates).posts, ['post_keep']);
  const mediaCandidates = candidates.filter((candidate) => candidate.kind === 'media');
  assert.deepEqual(mediaCandidates.map((candidate) => candidate.id), ['media_1', 'media_2']);
  assert.match(mediaCandidates[0].label, /480p.*post post_keep.*4 B/);
  assert.deepEqual(selectionFromRestoreCandidates([mediaCandidates[1]]).media, ['media_2']);
  assert.equal(restoreCandidateKindLabel('media', false), 'فيديو');
  assert.equal(restoreCandidateKindLabel('media', true), 'Video');
  assert.deepEqual(selectionFromRestoreCandidates(candidates).workspaceReports, [{ userKey: 'usr_account', id: 'report_1' }]);
  assert.deepEqual(selectionFromRestoreCandidates(candidates).notes, [{ userKey: 'usr_account', id: 'note_1' }]);
  const keyCandidates = candidates.filter((candidate) => candidate.kind === 'userAiKeys');
  assert.deepEqual(keyCandidates.map((candidate) => candidate.id), ['key_1', 'key_2']);
  assert.match(keyCandidates[0].label, /مساهم 1.*gemini.*عدادات.*9abc/);
  assert.doesNotMatch(keyCandidates[0].label, /wfm-bak1|secret/);
  assert.deepEqual(selectionFromRestoreCandidates([keyCandidates[1]]).userAiKeys, [
    { collection: `userAiKeys:${'a'.repeat(64)}`, id: 'key_2' },
  ]);
});
