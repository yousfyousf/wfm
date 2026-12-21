import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMediaStore,
  parseByteRange,
  MAX_MEDIA_RENDITION_BYTES,
} from './mediaStore';
import { createSocialStore } from './socialStore';

const fakeVideo = (bytes = 2048) => {
  const data = Buffer.alloc(bytes, 7);
  data.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  return data;
};

const fakeMp4 = (bytes = 2048) => {
  const data = Buffer.alloc(bytes, 7);
  data.writeUInt32BE(bytes, 0);
  data.write('ftyp', 4, 'ascii');
  data.write('isom', 8, 'ascii');
  return data;
};

test('media store enforces mime/size caps and ownership on attach', () => {
  const store = createMediaStore();
  const bad = store.addMedia({ ownerKey: 'usr_a', mimeType: 'video/avi', data: fakeVideo() });
  assert.equal(bad.ok, false);

  const huge = store.addMedia({
    ownerKey: 'usr_a',
    mimeType: 'video/webm',
    data: Buffer.alloc(MAX_MEDIA_RENDITION_BYTES + 1),
  });
  assert.equal(huge.ok, false);
  if (!huge.ok) assert.equal(huge.status, 413);

  const added = store.addMedia({
    ownerKey: 'usr_a',
    mimeType: 'video/webm;codecs=vp9',
    label: '480p',
    width: 854,
    height: 480,
    bitrateKbps: 864,
    durationSec: 12,
    data: fakeVideo(),
  });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  assert.equal(added.item.mimeType, 'video/webm');

  const mp4 = createMediaStore().addMedia({
    ownerKey: 'usr_a',
    mimeType: 'video/mp4',
    data: fakeMp4(),
  });
  assert.equal(mp4.ok, true);

  // Another user cannot attach it; the owner can; re-attach elsewhere fails.
  assert.ok(
    store.attachToPost({ postId: 'post_1', mediaIds: [added.item.id], ownerKey: 'usr_b', isOwner: false })
  );
  assert.equal(
    store.attachToPost({ postId: 'post_1', mediaIds: [added.item.id], ownerKey: 'usr_a', isOwner: false }),
    null
  );
  assert.ok(
    store.attachToPost({ postId: 'post_2', mediaIds: [added.item.id], ownerKey: 'usr_a', isOwner: false })
  );

  assert.equal(store.deleteByPostId('post_1'), 1);
  assert.equal(store.getMedia(added.item.id), undefined);
});

test('video upload rejects content whose container signature disagrees with MIME', () => {
  const store = createMediaStore();
  const webmBytesDeclaredAsMp4 = store.addMedia({
    ownerKey: 'usr_a',
    mimeType: 'video/mp4',
    data: fakeVideo(32),
  });
  const mp4BytesDeclaredAsWebm = store.addMedia({
    ownerKey: 'usr_a',
    mimeType: 'video/webm',
    data: fakeMp4(32),
  });
  assert.equal(webmBytesDeclaredAsMp4.ok, false);
  assert.equal(mp4BytesDeclaredAsWebm.ok, false);
  if (!webmBytesDeclaredAsMp4.ok) assert.equal(webmBytesDeclaredAsMp4.status, 415);
  if (!mp4BytesDeclaredAsWebm.ok) assert.equal(mp4BytesDeclaredAsWebm.status, 415);
  assert.equal(store.stats().count, 0, 'rejected files are not persisted');
});

test('backup media stays deleted unless each rendition is explicitly selected and its post is active', () => {
  const original = createMediaStore();
  const added = original.addMedia({ ownerKey: 'usr_a', mimeType: 'video/webm', data: fakeVideo(32) });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const second = original.addMedia({ ownerKey: 'usr_a', mimeType: 'video/webm', data: fakeVideo(48) });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(original.attachToPost({ postId: 'post_restore', mediaIds: [added.item.id, second.item.id], ownerKey: 'usr_a', isOwner: false }), null);
  const backup = original.exportSnapshot();
  assert.equal(original.deleteByPostId('post_restore'), 2);
  const restored = createMediaStore();
  assert.equal(restored.importBackupMerge(backup, { activePostIds: ['post_restore'] }), 0, 'an active post alone does not revive deleted video');
  assert.equal(restored.getMedia(added.item.id), undefined);
  assert.equal(restored.importBackupMerge(backup, { activePostIds: ['post_restore'], selectedMediaIds: [added.item.id] }), 1);
  assert.equal(restored.getMedia(added.item.id)?.dataBase64, added.item.dataBase64);
  assert.equal(restored.getMedia(second.item.id), undefined, 'unselected rendition remains absent');
  assert.equal(restored.importBackupMerge(backup, { activePostIds: [], selectedMediaIds: [second.item.id] }), 0, 'an explicitly selected rendition cannot revive media for a deleted post');
  assert.equal(restored.importBackupMerge(backup, { activePostIds: ['post_restore'], selectedMediaIds: [second.item.id] }), 1);
  assert.equal(restored.getMedia(second.item.id)?.dataBase64, second.item.dataBase64);
});

test('parseByteRange handles open, suffix, and unsatisfiable ranges', () => {
  assert.equal(parseByteRange(undefined, 1000), null);
  assert.deepEqual(parseByteRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseByteRange('bytes=900-', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRange('bytes=-100', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRange('bytes=0-99999', 1000), { start: 0, end: 999 });
  assert.equal(parseByteRange('bytes=1000-', 1000), 'unsatisfiable');
  assert.equal(parseByteRange('bytes=50-10', 1000), 'unsatisfiable');
});

test('posts pagination walks pinned-first feed without duplicates; shorts filters video', () => {
  const store = createSocialStore();
  store.ensureWelcomePost();
  for (let i = 0; i < 25; i += 1) {
    store.createPost({
      deviceId: `dev_${i}`,
      operatorName: `مستخدم ${i}`,
      operatorPhone: `05000000${String(i).padStart(2, '0')}`,
      text: `منشور رقم ${i}`,
      ...(i % 5 === 0
        ? {
            video: {
              durationSec: 10,
              width: 720,
              height: 1280,
              renditions: [
                {
                  mediaId: `med_${i}`,
                  label: '480p',
                  width: 270,
                  height: 480,
                  bitrateKbps: 864,
                  mimeType: 'video/webm',
                  sizeBytes: 1000,
                },
              ],
            },
          }
        : {}),
    });
  }
  const seen: string[] = [];
  let cursor: string | null = null;
  for (let pageNo = 0; pageNo < 6; pageNo += 1) {
    const page = store.listPostsPage({ limit: 10, cursor });
    seen.push(...page.posts.map((p) => p.id));
    cursor = page.nextCursor;
    if (!page.hasMore) break;
  }
  assert.equal(new Set(seen).size, seen.length, 'no duplicates across pages');
  assert.equal(seen.length, 26, '25 posts + pinned welcome');

  const shorts = store.listShortsPage({ limit: 10 });
  assert.equal(shorts.total, 5);
  assert.ok(shorts.posts.every((p) => Boolean(p.video)));

  // Video-only post (no text) is valid; empty post still rejected.
  const videoOnly = store.createPost({
    deviceId: 'dev_v',
    operatorName: 'مصور',
    operatorPhone: '0501111111',
    text: '',
    video: {
      durationSec: 8,
      width: 720,
      height: 1280,
      renditions: [
        {
          mediaId: 'med_only',
          label: '360p',
          width: 202,
          height: 360,
          bitrateKbps: 464,
          mimeType: 'video/mp4',
          sizeBytes: 900,
        },
      ],
    },
  });
  assert.ok(videoOnly.video);
  assert.throws(() =>
    store.createPost({ deviceId: 'dev_x', operatorName: 'فارغ', operatorPhone: '0502222222', text: '' })
  );
});

test('chat messages page returns latest first-load and walks older', () => {
  const store = createSocialStore();
  store.upsertProfile({ deviceId: 'dev_a', operatorName: 'أ', operatorPhone: '0501234567' });
  store.upsertProfile({ deviceId: 'dev_b', operatorName: 'ب', operatorPhone: '0507654321' });
  const a = store.getProfile({ deviceId: 'dev_a', operatorPhone: '0501234567' });
  const b = store.getProfile({ deviceId: 'dev_b', operatorPhone: '0507654321' });
  assert.ok(a && b);
  for (let i = 0; i < 55; i += 1) {
    store.sendMessage({
      callerKey: a!.userKey,
      senderName: 'أ',
      recipientKey: b!.userKey,
      recipientName: 'ب',
      text: `رسالة ${i}`,
    });
  }
  const first = store.getThreadMessagesPage({ callerKey: a!.userKey, peerKey: b!.userKey, limit: 40 });
  assert.equal(first.messages.length, 40);
  assert.equal(first.hasMore, true);
  assert.equal(first.messages[first.messages.length - 1].text, 'رسالة 54');
  const older = store.getThreadMessagesPage({
    callerKey: a!.userKey,
    peerKey: b!.userKey,
    limit: 40,
    beforeId: first.nextBeforeId,
  });
  assert.equal(older.messages.length, 15);
  assert.equal(older.hasMore, false);
  assert.equal(older.messages[0].text, 'رسالة 0');
});
