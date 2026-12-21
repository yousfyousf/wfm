import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveCommunityPostTranslationDisplay,
  withCommunityPostTranslation,
  type CommunityPostTranslationCache,
} from './communityPostTranslationView.js';

const post = { id: 'post-1', title: 'Meter update', text: 'Reading is 1045.', editedAt: '2026-01-10T08:00:00.000Z' };

test('community post translation stays separate and the original remains unchanged', () => {
  const original = { ...post };
  const cache = withCommunityPostTranslation({}, post.id, 'ar', post.title, post.text, 'تحديث العداد', 'القراءة 1045.', post.editedAt);
  const shown = resolveCommunityPostTranslationDisplay({
    postId: post.id,
    title: post.title,
    text: post.text,
    editedAt: post.editedAt,
    language: 'ar',
    showTranslation: true,
    cache,
  });
  assert.equal(shown.originalTitle, 'Meter update');
  assert.equal(shown.originalText, 'Reading is 1045.');
  assert.equal(shown.visibleTranslation?.title, 'تحديث العداد');
  assert.equal(shown.visibleTranslation?.text, 'القراءة 1045.');
  assert.deepEqual(post, original);
});

test('switching the app language hides an unrequested translation and switching back can show its cached version', () => {
  const cache = withCommunityPostTranslation({}, post.id, 'ar', post.title, post.text, 'تحديث العداد', 'القراءة 1045.', post.editedAt);
  const english = resolveCommunityPostTranslationDisplay({
    postId: post.id, title: post.title, text: post.text, editedAt: post.editedAt, language: 'en', showTranslation: true, cache,
  });
  assert.equal(english.visibleTranslation, undefined);
  assert.equal(english.cachedTranslation, undefined);
  assert.equal(english.originalText, post.text);
  const arabic = resolveCommunityPostTranslationDisplay({
    postId: post.id, title: post.title, text: post.text, editedAt: post.editedAt, language: 'ar', showTranslation: true, cache,
  });
  assert.equal(arabic.visibleTranslation?.text, 'القراءة 1045.');
});

test('choosing Show original returns the unchanged source and keeps translation available to show again', () => {
  const cache = withCommunityPostTranslation({}, post.id, 'en', post.title, post.text, 'Meter update', 'Reading is 1045.', post.editedAt);
  const originalOnly = resolveCommunityPostTranslationDisplay({
    postId: post.id, title: post.title, text: post.text, editedAt: post.editedAt, language: 'en', showTranslation: false, cache,
  });
  assert.equal(originalOnly.originalTitle, post.title);
  assert.equal(originalOnly.originalText, post.text);
  assert.equal(originalOnly.visibleTranslation, undefined);
  assert.equal(originalOnly.cachedTranslation?.text, 'Reading is 1045.');
});

test('edited source or editedAt invalidates a cached translation without persisting local cache', () => {
  const cache: CommunityPostTranslationCache = withCommunityPostTranslation(
    {}, post.id, 'ar', post.title, post.text, 'تحديث العداد', 'القراءة 1045.', post.editedAt
  );
  const changedText = resolveCommunityPostTranslationDisplay({
    postId: post.id, title: post.title, text: 'Reading is now 1046.', editedAt: post.editedAt,
    language: 'ar', showTranslation: true, cache,
  });
  const changedTime = resolveCommunityPostTranslationDisplay({
    postId: post.id, title: post.title, text: post.text, editedAt: '2026-01-15T08:00:00.000Z',
    language: 'ar', showTranslation: true, cache,
  });
  assert.equal(changedText.visibleTranslation, undefined);
  assert.equal(changedText.originalText, 'Reading is now 1046.');
  assert.equal(changedTime.visibleTranslation, undefined);
  assert.equal(JSON.stringify(cache).includes('localStorage'), false);
});
