import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AiVisionKeyEntry } from './aiVisionProviders.js';
import {
  createCommunityPostTranslationCacheStore,
} from './communityPostTranslationCache.js';
import {
  translateVisibleCommunityPost,
} from './communityPostTranslationController.js';
import type { PublicPost } from './socialStore.js';
import type { translateCommunityPost } from './communityTranslation.js';

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-post-translation-controller-'));
  return { dir, filePath: path.join(dir, 'cache.json') };
}

function post(text = 'Stored source text', editedAt = '2026-01-01T00:00:00.000Z'): PublicPost {
  return {
    id: 'post-1',
    authorKey: 'usr_author',
    authorName: 'Author',
    title: 'Stored title',
    text,
    createdAt: '2026-01-01T00:00:00.000Z',
    editedAt,
  };
}

const fakeKeys: AiVisionKeyEntry[] = [
  { id: 'test-key', provider: 'gemini', apiKey: 'not-a-real-api-key' },
];

test('controller translates only the stored visible post and shares cached output without loading keys again', async () => {
  const tmp = fixture();
  try {
    const cache = createCommunityPostTranslationCacheStore({ filePath: tmp.filePath });
    const posts = [post()];
    let keyLoads = 0;
    let aiCalls = 0;
    const translate = async (params: Parameters<typeof translateCommunityPost>[0]) => {
      aiCalls += 1;
      assert.equal(params.title, 'Stored title');
      assert.equal(params.text, 'Stored source text');
      assert.equal(params.targetLanguage, 'en');
      params.getAiVisionKeys();
      return { ok: true as const, statusCode: 200, translation: { title: 'Translated title', text: 'Translated text' } };
    };
    const request = () => translateVisibleCommunityPost({
      postId: 'post-1',
      targetLanguage: 'en',
      listVisiblePosts: () => posts,
      cache,
      getAiVisionKeys: () => { keyLoads += 1; return fakeKeys; },
      translate,
    });

    // Extra source text is deliberately not part of the controller contract and is ignored.
    const maliciousRequest = request as unknown as (extra?: Record<string, unknown>) => ReturnType<typeof request>;
    const first = await maliciousRequest({ text: 'Attacker-supplied text' });
    const second = await request();

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;
    assert.deepEqual(first.translation, { title: 'Translated title', text: 'Translated text' });
    assert.equal(first.cacheHit, false);
    assert.equal(second.cacheHit, true);
    assert.equal(aiCalls, 1);
    assert.equal(keyLoads, 1, 'cache hits should not even load user API keys');
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test('controller denies posts outside the visible feed before loading AI keys', async () => {
  const tmp = fixture();
  try {
    const cache = createCommunityPostTranslationCacheStore({ filePath: tmp.filePath });
    let keyLoads = 0;
    const result = await translateVisibleCommunityPost({
      postId: 'hidden-post',
      targetLanguage: 'ar',
      listVisiblePosts: () => [],
      cache,
      getAiVisionKeys: () => { keyLoads += 1; return fakeKeys; },
    });
    assert.deepEqual(result, { ok: false, statusCode: 404, code: 'POST_NOT_FOUND' });
    assert.equal(keyLoads, 0);
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test('controller refuses a result if the source post changes while AI is working and keys cache by revision', async () => {
  const tmp = fixture();
  try {
    const cache = createCommunityPostTranslationCacheStore({ filePath: tmp.filePath });
    const posts = [post('Old source')];
    let aiCalls = 0;
    const result = await translateVisibleCommunityPost({
      postId: 'post-1',
      targetLanguage: 'ar',
      listVisiblePosts: () => posts,
      cache,
      getAiVisionKeys: () => fakeKeys,
      translate: async () => {
        aiCalls += 1;
        posts[0] = post('New source', '2026-01-02T00:00:00.000Z');
        return { ok: true, statusCode: 200, translation: { title: 'عنوان', text: 'ترجمة المصدر القديم' } };
      },
    });
    assert.deepEqual(result, { ok: false, statusCode: 409, code: 'POST_CHANGED' });

    const next = await translateVisibleCommunityPost({
      postId: 'post-1',
      targetLanguage: 'ar',
      listVisiblePosts: () => posts,
      cache,
      getAiVisionKeys: () => fakeKeys,
      translate: async (params) => {
        aiCalls += 1;
        assert.equal(params.text, 'New source');
        return { ok: true, statusCode: 200, translation: { title: 'عنوان جديد', text: 'ترجمة المصدر الجديد' } };
      },
    });
    assert.equal(next.ok, true);
    if (next.ok) assert.equal(next.translation.text, 'ترجمة المصدر الجديد');
    assert.equal(aiCalls, 2);
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test('controller treats editedAt as a translation revision even when the text is unchanged', async () => {
  const tmp = fixture();
  try {
    const cache = createCommunityPostTranslationCacheStore({ filePath: tmp.filePath });
    const posts = [post('Same text', '2026-01-01T00:00:00.000Z')];
    let aiCalls = 0;
    const request = () => translateVisibleCommunityPost({
      postId: 'post-1',
      targetLanguage: 'ar',
      listVisiblePosts: () => posts,
      cache,
      getAiVisionKeys: () => fakeKeys,
      translate: async () => ({
        ok: true,
        statusCode: 200,
        translation: { title: '', text: `translation-${++aiCalls}` },
      }),
    });

    const original = await request();
    posts[0] = post('Same text', '2026-01-15T00:00:00.000Z');
    const edited = await request();
    const repeated = await request();

    assert.equal(original.ok, true);
    assert.equal(edited.ok, true);
    assert.equal(repeated.ok, true);
    if (edited.ok && repeated.ok) {
      assert.equal(edited.cacheHit, false);
      assert.equal(repeated.cacheHit, true);
      assert.equal(repeated.translation.text, edited.translation.text);
    }
    assert.equal(aiCalls, 2);
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});
