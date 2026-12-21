import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  communityPostTranslationCacheIdentity,
  createCommunityPostTranslationCacheStore,
  type CommunityPostTranslationCacheRecord,
  type CommunityPostTranslationDurableAdapter,
} from './communityPostTranslationCache.js';

function tempFile(name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-post-translation-cache-'));
  return { dir, filePath: path.join(dir, `${name}.json`) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const identity = (text = 'Source 1045', language: 'ar' | 'en' = 'ar', editedAt?: string) =>
  communityPostTranslationCacheIdentity('post-1', 'Post title', text, language, editedAt);

 test('cache hit reuses the saved translation without calling the AI computation again', async () => {
  const tmp = tempFile('local');
  try {
    const store = createCommunityPostTranslationCacheStore({ filePath: tmp.filePath });
    let calls = 0;
    const compute = async () => {
      calls += 1;
      return { title: 'عنوان', text: 'النص 1045' };
    };
    const first = await store.getOrCreate(identity(), compute);
    const second = await store.getOrCreate(identity(), compute);
    assert.equal(first.cacheHit, false);
    assert.equal(second.cacheHit, true);
    assert.equal(calls, 1);
    assert.equal(second.record.text, 'النص 1045');
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test('cache identity changes for a different target language and for edited source text', async () => {
  const tmp = tempFile('identity');
  try {
    const store = createCommunityPostTranslationCacheStore({ filePath: tmp.filePath });
    let calls = 0;
    const compute = async () => ({ title: '', text: `translated-${++calls}` });
    const arabic = await store.getOrCreate(identity('Source 1045', 'ar'), compute);
    const english = await store.getOrCreate(identity('Source 1045', 'en'), compute);
    const edited = await store.getOrCreate(identity('Source 1046', 'ar'), compute);
    assert.equal(calls, 3);
    assert.notEqual(arabic.record.cacheKey, english.record.cacheKey);
    assert.notEqual(arabic.record.cacheKey, edited.record.cacheKey);
    assert.notEqual(arabic.record.sourceHash, edited.record.sourceHash);
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test('edited post timestamp creates a new translation revision, then reuses that revision from cache', async () => {
  const tmp = tempFile('edited-at');
  try {
    const store = createCommunityPostTranslationCacheStore({ filePath: tmp.filePath });
    let calls = 0;
    const compute = async () => ({ title: '', text: `translated-${++calls}` });
    const original = await store.getOrCreate(identity('Source 1045', 'ar', '2026-01-10T08:00:00.000Z'), compute);
    const edited = await store.getOrCreate(identity('Source 1046', 'ar', '2026-01-15T08:00:00.000Z'), compute);
    const repeatedEdit = await store.getOrCreate(identity('Source 1046', 'ar', '2026-01-15T08:00:00.000Z'), compute);

    assert.equal(calls, 2);
    assert.notEqual(original.record.cacheKey, edited.record.cacheKey);
    assert.equal(edited.record.sourceEditedAt, '2026-01-15T08:00:00.000Z');
    assert.equal(edited.cacheHit, false);
    assert.equal(repeatedEdit.cacheHit, true);
    assert.equal(repeatedEdit.record.text, edited.record.text);
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test('simultaneous requests for the same cache identity share one AI computation', async () => {
  const tmp = tempFile('single-flight');
  try {
    const store = createCommunityPostTranslationCacheStore({ filePath: tmp.filePath });
    const gate = deferred<{ title: string; text: string }>();
    let calls = 0;
    const compute = () => {
      calls += 1;
      return gate.promise;
    };
    const firstPromise = store.getOrCreate(identity(), compute);
    const secondPromise = store.getOrCreate(identity(), compute);
    await Promise.resolve();
    assert.equal(calls, 1);
    gate.resolve({ title: 'عنوان مترجم', text: 'نص مترجم 1045' });
    const [first, second] = await Promise.all([firstPromise, secondPromise]);
    assert.equal(first.record.text, second.record.text);
    assert.equal(calls, 1);
  } finally {
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test('durable atomic claim prevents separate server instances from translating the same post twice', async () => {
  const tmpOne = tempFile('instance-one');
  const tmpTwo = tempFile('instance-two');
  try {
    const ready = new Map<string, CommunityPostTranslationCacheRecord>();
    const pending = new Map<string, string>();
    const durable: CommunityPostTranslationDurableAdapter = {
      async get(key) { return ready.get(key) ?? null; },
      async claim(record, _leaseMs, claimToken) {
        if (ready.has(record.cacheKey) || pending.has(record.cacheKey)) return false;
        pending.set(record.cacheKey, claimToken);
        return true;
      },
      async save(record, claimToken) {
        if (pending.get(record.cacheKey) !== claimToken) throw new Error('claim lost');
        ready.set(record.cacheKey, record);
        pending.delete(record.cacheKey);
      },
      async release(key, claimToken) { if (pending.get(key) === claimToken) pending.delete(key); },
    };
    const one = createCommunityPostTranslationCacheStore({ filePath: tmpOne.filePath, durableAdapter: durable, pollIntervalMs: 50, waitMs: 2_000 });
    const two = createCommunityPostTranslationCacheStore({ filePath: tmpTwo.filePath, durableAdapter: durable, pollIntervalMs: 50, waitMs: 2_000 });
    const gate = deferred<{ title: string; text: string }>();
    const computeStarted = deferred<void>();
    const duplicateClaimSeen = deferred<void>();
    let calls = 0;
    let claimCalls = 0;
    const baseClaim = durable.claim;
    durable.claim = async (record, leaseMs, claimToken) => {
      claimCalls += 1;
      const claimed = await baseClaim(record, leaseMs, claimToken);
      if (claimCalls > 1) duplicateClaimSeen.resolve();
      return claimed;
    };
    const compute = () => {
      calls += 1;
      computeStarted.resolve();
      return gate.promise;
    };
    const firstPromise = one.getOrCreate(identity(), compute);
    const secondPromise = two.getOrCreate(identity(), compute);
    await Promise.all([computeStarted.promise, duplicateClaimSeen.promise]);
    assert.equal(calls, 1);
    gate.resolve({ title: 'Titre traduit', text: 'Texte traduit 1045' });
    const [first, second] = await Promise.all([firstPromise, secondPromise]);
    assert.equal(calls, 1);
    assert.equal(first.record.text, second.record.text);
    assert.equal(second.cacheHit, true);
  } finally {
    fs.rmSync(tmpOne.dir, { recursive: true, force: true });
    fs.rmSync(tmpTwo.dir, { recursive: true, force: true });
  }
});

test('an expired claim takeover fences the old worker from saving or releasing the new claim', async () => {
  const oldTmp = tempFile('old-claim');
  const newTmp = tempFile('new-claim');
  try {
    const ready = new Map<string, CommunityPostTranslationCacheRecord>();
    const claims = new Map<string, string>();
    const durable: CommunityPostTranslationDurableAdapter = {
      async get(key) { return ready.get(key) ?? null; },
      async claim(record, _leaseMs, claimToken) {
        if (ready.has(record.cacheKey)) return false;
        claims.set(record.cacheKey, claimToken); // simulate an expired lease being taken over
        return true;
      },
      async save(record, claimToken) {
        if (claims.get(record.cacheKey) !== claimToken) throw new Error('claim lost');
        ready.set(record.cacheKey, record);
        claims.delete(record.cacheKey);
      },
      async release(key, claimToken) {
        if (claims.get(key) === claimToken) claims.delete(key);
      },
    };
    const oldStore = createCommunityPostTranslationCacheStore({ filePath: oldTmp.filePath, durableAdapter: durable });
    const newStore = createCommunityPostTranslationCacheStore({ filePath: newTmp.filePath, durableAdapter: durable });
    const oldCompute = deferred<{ title: string; text: string }>();
    const oldStarted = deferred<void>();
    const stalePromise = oldStore.getOrCreate(identity(), () => {
      oldStarted.resolve();
      return oldCompute.promise;
    });
    await oldStarted.promise;

    const fresh = await newStore.getOrCreate(identity(), async () => ({ title: 'حديث', text: 'النتيجة الجديدة' }));
    assert.equal(fresh.record.text, 'النتيجة الجديدة');
    oldCompute.resolve({ title: 'قديم', text: 'النتيجة القديمة' });
    await assert.rejects(stalePromise, /claim lost/);

    assert.equal(ready.get(identity().cacheKey)?.text, 'النتيجة الجديدة');
    assert.equal(claims.has(identity().cacheKey), false);
  } finally {
    fs.rmSync(oldTmp.dir, { recursive: true, force: true });
    fs.rmSync(newTmp.dir, { recursive: true, force: true });
  }
});
