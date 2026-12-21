import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullBackupEnvelope,
  normalizeFullBackupData,
  parseFullBackupEnvelope,
} from './fullBackup.js';
import { createSocialStore, WELCOME_PINNED_POST_ID } from './socialStore.js';
import { createUserApprovalStore } from './telemetryStore.js';

test('full backup envelope round-trips and rejects wrong files', () => {
  const envelope = buildFullBackupEnvelope({
    appVersion: '2.0.36',
    data: {
      userApprovals: [{ userKey: 'k1', status: 'approved' }],
      posts: [{ id: 'p1' }],
      notes: { usr_a: [{ id: 'n1' }], __proto__: [{ id: 'evil' }] },
      templates: [{ id: 't1' }],
    },
  });
  assert.equal(envelope.kind, 'wfm-full-server-backup');
  assert.ok(envelope.warning.includes('حساس'));
  assert.equal(envelope.counts.userApprovals, 1);
  assert.deepEqual(Object.keys(envelope.data.notes), ['usr_a']);
  assert.equal(envelope.data.templates.templates.length, 1);

  const parsed = parseFullBackupEnvelope({ backup: envelope });
  assert.ok('envelope' in parsed);
  assert.equal(parsed.envelope.data.posts.length, 1);

  assert.ok('error' in parseFullBackupEnvelope({ kind: 'other', version: 1, data: {} }));
  assert.ok(
    'error' in
      parseFullBackupEnvelope({ kind: 'wfm-full-server-backup', version: 99, data: {} })
  );
  assert.ok(
    'error' in parseFullBackupEnvelope({ kind: 'wfm-full-server-backup', version: 1 })
  );
  assert.ok('error' in parseFullBackupEnvelope(null));
  // Bounds: oversized arrays are truncated, never trusted as-is.
  const bounded = normalizeFullBackupData({
    posts: Array.from({ length: 1000 }, (_, i) => ({ id: `p${i}` })),
  });
  assert.equal(bounded.posts.length, 300);
});

test('pinned restore: only over factory default, never resurrects owner deletion', () => {
  const store = createSocialStore();
  store.ensureWelcomePost();
  assert.equal(store.getWelcomePostState().isDefault, true);

  const restored = store.restoreWelcomePinnedPost({
    title: 'عنوان المالك',
    text: 'نص المالك المحفوظ على الجهاز',
    authorName: 'إدارة نظام المتابعة',
  });
  assert.equal(restored.ok, true);
  assert.equal(restored.post?.text, 'نص المالك المحفوظ على الجهاز');

  // A stale device copy must not overwrite the now-edited server post.
  const overwrite = store.restoreWelcomePinnedPost({ text: 'نسخة جهاز قديمة' });
  assert.equal(overwrite.ok, false);
  assert.equal(overwrite.code, 'already_edited');
  assert.equal(store.getWelcomePostState().post?.text, 'نص المالك المحفوظ على الجهاز');

  // Owner deletion is final.
  const del = store.deletePost({
    postId: WELCOME_PINNED_POST_ID,
    callerKey: 'owner',
    isOwner: true,
  });
  assert.equal(del.ok, true);
  const resurrect = store.restoreWelcomePinnedPost({ text: 'إحياء ممنوع' });
  assert.equal(resurrect.ok, false);
  assert.equal(resurrect.code, 'deleted_by_owner');
  assert.equal(store.getWelcomePostState().post, null);
});

test('social snapshot merge: edited pinned beats newer factory default, tombstones win', () => {
  const source = createSocialStore();
  source.ensureWelcomePost();
  source.restoreWelcomePinnedPost({ title: 'مثبت المالك', text: 'نص معدل' });
  const created = source.createPost({
    deviceId: 'dev_A',
    operatorName: 'أحمد',
    operatorPhone: '0501234567',
    text: 'منشور سيُحذف',
  });
  const comment = source.addComment({
    postId: created.id,
    callerKey: 'usr_commenter',
    callerName: 'معلق',
    text: 'تعليق سيُستعاد',
  });
  const message = source.sendMessage({
    callerKey: 'usr_sender',
    senderName: 'مرسل',
    recipientKey: 'usr_recipient',
    text: 'رسالة ستُستعاد',
  });
  const snapshotBeforeDelete = source.exportSnapshot();
  source.deleteComment({ commentId: comment.id, postId: created.id, callerKey: 'owner', isOwner: true });
  source.deleteChatMessage(message.id);
  source.deletePost({ postId: created.id, callerKey: 'owner', isOwner: true });
  const snapshotAfterDelete = source.exportSnapshot();
  const archivedChats = Array.isArray(snapshotAfterDelete.chats) ? snapshotAfterDelete.chats as Array<{ id: string; hiddenForEveryoneAt?: string }> : [];
  assert.ok(archivedChats.some((item) => item.id === message.id && item.hiddenForEveryoneAt));
  const archivedTombstones = snapshotAfterDelete.tombstones as { posts?: unknown[]; comments?: unknown[]; chats?: unknown[] };
  const snapshotAfterDeleteWithChatTombstone = {
    ...snapshotAfterDelete,
    chats: archivedChats.filter((item) => item.id !== message.id),
    tombstones: {
      posts: Array.isArray(archivedTombstones?.posts) ? archivedTombstones.posts : [],
      comments: Array.isArray(archivedTombstones?.comments) ? archivedTombstones.comments : [],
      chats: [...(Array.isArray(archivedTombstones?.chats) ? archivedTombstones.chats : []), message.id],
    },
  };

  // Fresh server after storage loss: factory default with a NEWER timestamp.
  const fresh = createSocialStore();
  fresh.ensureWelcomePost();
  fresh.importSnapshotMerge(snapshotBeforeDelete);
  assert.equal(fresh.getWelcomePostState().post?.text, 'نص معدل');
  assert.ok(fresh.listPosts().some((p) => p.id === created.id));

  // Legacy hard-delete snapshots still apply their chat tombstones.
  fresh.importSnapshotMerge(snapshotAfterDeleteWithChatTombstone);
  assert.ok(!fresh.listPosts().some((p) => p.id === created.id));
  assert.ok(!fresh.listAllPostComments().some((c) => c.id === comment.id));
  assert.ok(!fresh.listAllChatMessages().some((m) => m.id === message.id));
  assert.equal(fresh.getWelcomePostState().post?.text, 'نص معدل');

  // A routine old snapshot still cannot override tombstones.
  fresh.importSnapshotMerge(snapshotBeforeDelete);
  assert.ok(!fresh.listPosts().some((p) => p.id === created.id));

  // Ordinary owner-backup restore does not clear any current deletion marker.
  fresh.importSnapshotMerge(snapshotBeforeDelete);
  assert.ok(!fresh.listPosts().some((p) => p.id === created.id));

  // Per-item selection revives only the chosen post; comment and chat
  // tombstones remain visible in the persisted snapshot.
  fresh.importSnapshotMerge(snapshotBeforeDelete, { restoreSelection: { posts: [created.id] } });
  assert.ok(fresh.listPosts().some((p) => p.id === created.id));
  assert.ok(!fresh.listAllPostComments().some((c) => c.id === comment.id));
  assert.ok(!fresh.listAllChatMessages().some((m) => m.id === message.id));
  const afterPostOnlyRestore = fresh.exportSnapshot().tombstones as { comments?: string[]; chats?: string[] };
  assert.ok(afterPostOnlyRestore.comments?.includes(comment.id));
  assert.ok(afterPostOnlyRestore.chats?.includes(message.id));

  fresh.importSnapshotMerge(snapshotBeforeDelete, {
    restoreSelection: { comments: [comment.id], chats: [message.id] },
  });
  assert.ok(fresh.listAllPostComments().some((c) => c.id === comment.id));
  assert.ok(fresh.listAllChatMessages().some((m) => m.id === message.id));

  // If the selected backup itself contains the deletion, it remains deleted.
  fresh.importSnapshotMerge(snapshotAfterDeleteWithChatTombstone);
  assert.ok(!fresh.listPosts().some((p) => p.id === created.id));
  assert.ok(!fresh.listAllPostComments().some((c) => c.id === comment.id));
  assert.ok(!fresh.listAllChatMessages().some((m) => m.id === message.id));
});

test('post likes toggle once per user and reject anonymous identity', () => {
  const store = createSocialStore();
  const post = store.createPost({
    deviceId: 'dev_A',
    operatorName: 'أحمد',
    operatorPhone: '0501234567',
    text: 'منشور للإعجاب',
  });
  const like = store.togglePostLike({ postId: post.id, callerKey: 'usr_abc' });
  assert.equal(like.ok, true);
  assert.equal(like.liked, true);
  assert.deepEqual(like.post?.likedBy, ['usr_abc']);
  const again = store.togglePostLike({ postId: post.id, callerKey: 'usr_abc' });
  assert.equal(again.liked, false);
  assert.equal(again.post?.likedBy, undefined);
  const anon = store.togglePostLike({ postId: post.id, callerKey: 'dev_A' });
  assert.equal(anon.ok, false);
  assert.equal(anon.status, 400);
});

test('approval backup merge never downgrades approved to pending', () => {
  const store = createUserApprovalStore();
  store.importMerge([
    {
      userKey: 'user-1',
      operatorName: 'مستخدم',
      operatorPhone: '0501234567',
      status: 'approved',
      requestedAt: '2026-12-01T08:00:00.000Z',
      decidedAt: '2026-12-01T09:00:00.000Z',
      epoch: 1,
    },
  ]);
  // Older/stale pending copy from another snapshot must not un-approve.
  store.importMerge([
    {
      userKey: 'user-1',
      operatorName: 'مستخدم',
      operatorPhone: '0501234567',
      status: 'pending',
      requestedAt: '2026-12-10T08:00:00.000Z',
      epoch: 0,
    },
  ]);
  const raw = store.exportRaw();
  assert.equal(raw.length, 1);
  assert.equal(raw[0].status, 'approved');
});

test('free-only: no WhatsApp Business API in UI/settings or sending paths', async () => {
  const { readFileSync } = await import('node:fs');
  // بطاقة «بلاغات الجروب وExcel اليومي — مجاناً» حُذفت من الداشبورد بطلب المستخدم
  const { existsSync } = await import('node:fs');
  assert.equal(
    existsSync(new URL('../src/components/WhatsAppSettingsCard.tsx', import.meta.url)),
    false
  );
  const dashboard = readFileSync(
    new URL('../src/components/OwnerDashboardView.tsx', import.meta.url),
    'utf8'
  );
  assert.ok(!dashboard.includes('WhatsAppSettingsCard'));
  const card = '';
  const modal = readFileSync(
    new URL('../src/components/WhatsAppImportModal.tsx', import.meta.url),
    'utf8'
  );
  const server = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  for (const source of [card, modal]) {
    assert.ok(!source.includes('WHATSAPP_CLOUD'), 'no cloud keys in UI');
    assert.ok(!source.includes('WHATSAPP_EXPORT_TEMPLATE'), 'no template keys in UI');
    assert.ok(!source.includes('WHATSAPP_WEBHOOK'), 'no webhook keys in UI');
    assert.ok(!source.includes('رقم الأعمال'), 'no business number in UI');
    assert.ok(!source.includes('receiverPhone'), 'no receiver/business field in UI');
  }
  // Paste import stays free.
  assert.ok(modal.includes('لصق / تصدير'));
  // Server sending no longer calls the Business API at all.
  assert.ok(!server.includes('sendWhatsAppAlert('), 'no business alert sends');
  assert.ok(!server.includes('sendWhatsAppDocument('), 'no business document sends');
});

test('notification defaults: posts/messages/community only; 15-minute board alert unchanged', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../src/app/appConstants.tsx', import.meta.url), 'utf8');
  // Default-off: report OS push, daily reminder, daily browser summary.
  assert.ok(app.includes('osPushNotificationsEnabled: false'));
  assert.ok(app.includes('dailyReminderEnabled: false'));
  assert.ok(app.includes('browserDailyNotificationEnabled: false'));
  // Unchanged: in-board 15-minute exceedance alert stays enabled at 15.
  assert.ok(app.includes('alertsEnabled: true'));
  assert.ok(app.includes('maxDelayMinutesThreshold: 15'));
  // Community notifications are not gated by the report OS-push toggle.
  assert.ok(!app.includes('osPushNotificationsEnabled !== false'));
  // Top sync indicator: colored dot only, tooltip explains, no text label.
  assert.ok(app.includes('data-testid="top-sync-dot"'));
  assert.ok(app.includes('حالة المزامنة: تمت المزامنة'));
  assert.ok(!app.includes("t('pendingSyncCompact')} (${pendingTotal})"));
});
