import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCommunityPostReadStateStore } from './communityPostReadState.js';

function createMemoryDurableAdapter() {
  const collections = new Map<string, unknown>();
  const queues = new Map<string, Promise<void>>();
  return {
    async loadCollection(collection: string): Promise<unknown> {
      return structuredClone(collections.get(collection));
    },
    async save(collection: string, data: unknown): Promise<unknown> {
      collections.set(collection, structuredClone(data));
      return data;
    },
    async atomicUpdateCollection(
      collection: string,
      update: (current: unknown) => unknown,
    ): Promise<unknown> {
      const previous = queues.get(collection) ?? Promise.resolve();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const tail = previous.then(() => gate);
      queues.set(collection, tail);
      await previous;
      try {
        await Promise.resolve();
        const next = update(collections.get(collection));
        collections.set(collection, structuredClone(next));
        return structuredClone(next);
      } finally {
        release();
        if (queues.get(collection) === tail) queues.delete(collection);
      }
    },
  };
}

test('community post read state survives a new store instance reading the same JSON file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-post-read-state-'));
  const filePath = path.join(dir, 'read-state.json');
  try {
    const firstRun = createCommunityPostReadStateStore({ filePath });
    const saved = await firstRun.markSeen('account-a', {
      postIds: ['post-1', 'post-2'],
      lastSeenPostAt: '2026-12-20T10:00:00.000Z',
      initialized: true,
    });
    assert.equal(saved.initialized, true);

    const afterRestart = createCommunityPostReadStateStore({ filePath });
    assert.deepEqual(await afterRestart.get('account-a'), saved);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('concurrent devices for one account merge read IDs atomically without leaking to another account', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-post-read-shared-'));
  const durableAdapter = createMemoryDurableAdapter();
  const storeOne = createCommunityPostReadStateStore({
    filePath: path.join(dir, 'device-one.json'),
    durableAdapter,
  });
  const storeTwo = createCommunityPostReadStateStore({
    filePath: path.join(dir, 'device-two.json'),
    durableAdapter,
  });
  try {
    await Promise.all([
      storeOne.markSeen('same-account-public-id', { postIds: ['seen-on-device-one'], initialized: true }),
      storeTwo.markSeen('same-account-public-id', { postIds: ['seen-on-device-two'], initialized: true }),
    ]);
    const merged = await storeOne.get('same-account-public-id');
    assert.deepEqual(new Set(merged.seenPostIds), new Set(['seen-on-device-one', 'seen-on-device-two']));
    assert.equal(merged.initialized, true);

    const otherAccount = await storeTwo.get('different-account-public-id');
    assert.deepEqual(otherAccount.seenPostIds, []);
    assert.equal(otherAccount.initialized, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
