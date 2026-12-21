import assert from 'node:assert/strict';
import test from 'node:test';
import { detectNewCommunityItems } from './communityNotifications';

function detect(language: 'ar' | 'en') {
  return detectNewCommunityItems({
    posts: [{
      id: 'post-test-1',
      authorKey: 'peer-1',
      authorName: 'ليلى',
      text: 'تم إصلاح العداد',
      createdAt: '2026-01-01T12:00:00.000Z',
    }],
    threads: [],
    ownKeys: new Set(),
    seenPostIds: new Set(),
    seenThreadSignatures: new Map(),
    isBaseline: false,
    language,
  });
}

test('community notifications localize fixed labels while preserving user content and identifiers', () => {
  const ar = detect('ar');
  const en = detect('en');

  assert.equal(ar.notifications[0].title, 'منشور جديد من ليلى');
  assert.equal(en.notifications[0].title, 'New post by ليلى');
  assert.equal(ar.notifications[0].body, 'تم إصلاح العداد');
  assert.equal(en.notifications[0].body, 'تم إصلاح العداد');
  assert.equal(ar.notifications[0].id, 'notif_post_post-test-1');
  assert.equal(en.notifications[0].targetTab, 'posts');
});

test('a post already read on another run is not notified again', () => {
  const result = detectNewCommunityItems({
    posts: [{
      id: 'post-test-1',
      authorKey: 'peer-1',
      authorName: 'ليلى',
      text: 'تم إصلاح العداد',
      createdAt: '2026-01-01T12:00:00.000Z',
    }],
    threads: [],
    ownKeys: new Set(),
    seenPostIds: new Set(['post-test-1']),
    seenThreadSignatures: new Map(),
    isBaseline: false,
    isPostsBaseline: false,
    isThreadsBaseline: false,
    lastSeenPostAt: '2026-01-01T12:00:00.000Z',
    language: 'ar',
  });

  assert.deepEqual(result.notifications, []);
  assert.equal(result.unreadPostsDelta, 0);
});

test('same-timestamp post is detected by id while an already-read tie stays quiet', () => {
  const result = detectNewCommunityItems({
    posts: [
      {
        id: 'post-already-read', authorKey: 'peer-1', authorName: 'ليلى', text: 'قديم',
        createdAt: '2026-01-01T12:00:00.000Z',
      },
      {
        id: 'post-new-same-time', authorKey: 'peer-2', authorName: 'خالد', text: 'جديد',
        createdAt: '2026-01-01T12:00:00.000Z',
      },
    ],
    threads: [],
    ownKeys: new Set(),
    seenPostIds: new Set(['post-already-read']),
    seenThreadSignatures: new Map(),
    isBaseline: false,
    isPostsBaseline: false,
    isThreadsBaseline: false,
    lastSeenPostAt: '2026-01-01T12:00:00.000Z',
    language: 'ar',
  });

  assert.deepEqual(result.notifications.map((item) => item.postId), ['post-new-same-time']);
  assert.equal(result.unreadPostsDelta, 1);
});

test('post and thread baselines are independent, and older posts stay quiet after reopening', () => {
  const posts = [{
    id: 'post-before-watermark',
    authorKey: 'peer-1',
    authorName: 'ليلى',
    text: 'قديم',
    createdAt: '2026-01-01T11:59:59.000Z',
  }];
  const result = detectNewCommunityItems({
    posts,
    threads: [],
    ownKeys: new Set(),
    seenPostIds: new Set(),
    seenThreadSignatures: new Map(),
    isBaseline: false,
    isPostsBaseline: false,
    isThreadsBaseline: true,
    lastSeenPostAt: '2026-01-01T12:00:00.000Z',
    language: 'en',
  });

  assert.deepEqual(result.notifications, []);
  assert.equal(result.unreadPostsDelta, 0);
});
