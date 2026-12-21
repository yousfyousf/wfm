import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSocialStore } from './socialStore.js';

function fixturePost(id: string, createdAt: string) {
  return {
    id,
    authorKey: `user_${id}`,
    authorDeviceId: `device_${id}`,
    authorName: id,
    authorPhone: '0500000000',
    title: `عنوان ${id}`,
    text: `محتوى ${id}`,
    imageDataUrl: 'data:image/png;base64,AA==',
    createdAt,
  };
}

test('notification pages keep equal-time posts reachable when cursor post is deleted and expose metadata only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wfm-social-notification-'));
  const postsFilePath = join(dir, 'social-posts.json');
  const timestamp = '2026-12-20T10:00:00.000Z';
  writeFileSync(postsFilePath, JSON.stringify([
    fixturePost('post-a', timestamp),
    fixturePost('post-b', timestamp),
    fixturePost('post-c', timestamp),
    fixturePost('post-d', timestamp),
  ]));

  try {
    const store = createSocialStore({ postsFilePath });
    const first = store.listPostsNotificationPage({ limit: 2, since: timestamp });
    assert.deepEqual(first.posts.map((post) => post.id), ['post-d', 'post-c']);
    assert.equal(first.hasMore, true);
    assert.equal(first.total, 4);
    assert.ok(!('imageDataUrl' in first.posts[0]));
    assert.ok(!('video' in first.posts[0]));

    assert.equal(store.deletePost({ postId: 'post-c', callerKey: 'owner', isOwner: true }).ok, true);
    const second = store.listPostsNotificationPage({ limit: 2, since: timestamp, cursor: first.nextCursor });
    assert.deepEqual(second.posts.map((post) => post.id), ['post-b', 'post-a']);
    assert.equal(second.hasMore, false);
    assert.deepEqual([...first.posts, ...second.posts].map((post) => post.id), ['post-d', 'post-c', 'post-b', 'post-a']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
