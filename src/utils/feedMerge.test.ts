import test from 'node:test';
import assert from 'node:assert/strict';
import { isAuthoritativeEmptyFirstPage, mergeFirstPage } from './feedMerge';

type P = { id: string; isPinned?: boolean; text?: string };
const ids = (list: P[]) => list.map((p) => p.id);

test('mergeFirstPage prepends new, updates edited, drops deleted, keeps older pages', () => {
  const current: P[] = [
    { id: 'pin', isPinned: true },
    { id: 'a', text: 'old' },
    { id: 'b' },
    { id: 'c' },
    { id: 'd' },
    { id: 'e' },
  ];
  const fresh: P[] = [
    { id: 'pin', isPinned: true },
    { id: 'new1' },
    { id: 'a', text: 'edited' },
    { id: 'c' },
  ];
  const merged = mergeFirstPage(current, fresh);
  assert.deepEqual(ids(merged), ['pin', 'new1', 'a', 'c', 'd', 'e']);
  assert.equal(merged.find((p) => p.id === 'a')?.text, 'edited');
});

test('mergeFirstPage clears cached posts only for an explicitly authoritative empty response', () => {
  assert.deepEqual(ids(mergeFirstPage([], [{ id: 'x' }])), ['x']);
  assert.deepEqual(ids(mergeFirstPage([{ id: 'x' }], [])), ['x']);
  assert.deepEqual(ids(mergeFirstPage([{ id: 'x' }], [], { authoritativeEmpty: true })), []);
});

test('an empty first feed page is authoritative only with complete final-page metadata', () => {
  const emptyFinalPage = { posts: [], total: 0, hasMore: false, nextCursor: null };
  assert.equal(isAuthoritativeEmptyFirstPage(emptyFinalPage), true);
  assert.equal(isAuthoritativeEmptyFirstPage(emptyFinalPage, 'page-cursor'), false);
  assert.equal(isAuthoritativeEmptyFirstPage({ posts: [], total: 0, hasMore: false }), false);
  assert.equal(
    isAuthoritativeEmptyFirstPage({ posts: [], total: 0, hasMore: true, nextCursor: 'next' }),
    false
  );
  assert.equal(
    isAuthoritativeEmptyFirstPage({ posts: [], total: 1, hasMore: false, nextCursor: null }),
    false
  );
});

test('refreshing a paginated feed keeps older pages and inserts refreshed first-page posts', () => {
  const alreadyLoaded: P[] = [
    { id: 'pin', isPinned: true },
    { id: 'a', text: 'before edit' },
    { id: 'b' },
    { id: 'older-1' },
    { id: 'older-2' },
    { id: 'older-3' },
  ];
  const refreshedFirstPage: P[] = [
    { id: 'new-pin', isPinned: true },
    { id: 'pin', isPinned: true },
    { id: 'new-post' },
    { id: 'a', text: 'edited on server' },
    { id: 'b' },
  ];

  const refreshed = mergeFirstPage(alreadyLoaded, refreshedFirstPage);

  assert.deepEqual(ids(refreshed), [
    'new-pin', 'pin', 'new-post', 'a', 'b', 'older-1', 'older-2', 'older-3',
  ]);
  assert.equal(refreshed.find((post) => post.id === 'a')?.text, 'edited on server');
});
