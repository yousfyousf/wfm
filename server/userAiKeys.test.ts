import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createUserAiKeyStore,
  MAX_USER_AI_KEYS,
  toPublicUserAiKey,
  type StoredUserAiKey,
} from './userAiKeys.js';

const timestamp = '2026-12-20T12:00:00.000Z';

function entry(
  id: string,
  overrides: Partial<StoredUserAiKey> & Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    ownerName: 'Verified Test Operator',
    provider: 'gemini',
    label: `Key ${id}`,
    model: 'gemini-2.5-pro',
    enabled: true,
    addedAt: timestamp,
    last4: '1234',
    keyEnc: `enc1.ciphertext-${id}`,
    ...overrides,
  };
}

function temporaryFile(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'user-ai-keys-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'keys.json');
}

test('isolates accounts in distinct hashed durable collections', async (t) => {
  const filePath = temporaryFile(t);
  const saved = new Map<string, unknown>();
  const loadedCollections: string[] = [];
  const store = createUserAiKeyStore({
    filePath,
    durableAdapter: {
      async loadCollection(collection) {
        loadedCollections.push(collection);
        return saved.get(collection) ?? null;
      },
      async save(collection, data) {
        saved.set(collection, structuredClone(data));
      },
    },
  });

  const callerA = 'phone:966500000001';
  const callerB = 'phone:966500000002';
  await store.replace(callerA, [entry('a1')]);
  await store.replace(callerB, [entry('b1', { provider: 'groq' })]);

  assert.equal(store.durable, true);
  assert.deepEqual((await store.list(callerA)).map((item) => item.id), ['a1']);
  assert.deepEqual((await store.list(callerB)).map((item) => item.id), ['b1']);
  assert.equal(saved.size, 2);
  assert.equal(new Set(loadedCollections).size, 2);
  for (const collection of [...saved.keys(), ...loadedCollections]) {
    assert.match(collection, /^userAiKeys:[a-f0-9]{64}$/);
    assert.equal(collection.includes(callerA), false);
    assert.equal(collection.includes(callerB), false);
  }
});

test('filters disallowed providers and raw-key-only entries, and caps at 12 entries', async (t) => {
  const filePath = temporaryFile(t);
  const store = createUserAiKeyStore({ filePath });
  const entries = Array.from({ length: MAX_USER_AI_KEYS + 3 }, (_, index) => entry(`key-${index}`));
  entries.push({ ...entry('bad-provider'), provider: 'unknown-provider' });
  entries.push({ id: 'raw-only', provider: 'gemini', key: 'not-ciphertext' });
  entries.push(entry('with-raw-field', { key: 'must-not-be-stored' }));

  await store.replace('account-sanitize', entries);
  const result = await store.list('account-sanitize');
  assert.equal(result.length, MAX_USER_AI_KEYS);
  assert.equal(result.some((item) => item.provider === ('unknown-provider' as StoredUserAiKey['provider'])), false);
  assert.equal(result.some((item) => item.id === 'raw-only'), false);
  assert.equal(result.every((item) => !('key' in item)), true);
});

test('persists ciphertext entries across store instances through the durable adapter', async (t) => {
  const filePath = temporaryFile(t);
  const durable = new Map<string, unknown>();
  const adapter = {
    async loadCollection(collection: string) {
      return durable.get(collection) ?? null;
    },
    async save(collection: string, data: unknown) {
      durable.set(collection, structuredClone(data));
    },
  };
  const first = createUserAiKeyStore({ filePath, durableAdapter: adapter });
  await first.replace('account-persist', [entry('persisted', { provider: 'mistral' })]);

  const second = createUserAiKeyStore({ filePath, durableAdapter: adapter });
  assert.deepEqual(await second.list('account-persist'), [entry('persisted', { provider: 'mistral' })]);
});

test('uses JSON file fallback when durable is absent or a durable load fails', async (t) => {
  const filePath = temporaryFile(t);
  const localOnly = createUserAiKeyStore({ filePath });
  await localOnly.replace('account-file', [entry('file-entry')]);
  assert.deepEqual((await localOnly.list('account-file')).map((item) => item.id), ['file-entry']);

  const failingLoad = createUserAiKeyStore({
    filePath,
    durableAdapter: {
      async loadCollection() {
        throw new Error('database unavailable');
      },
      async save() {},
    },
  });
  assert.deepEqual((await failingLoad.list('account-file')).map((item) => item.id), ['file-entry']);

  const raw = fs.readFileSync(filePath, 'utf8');
  assert.equal(raw.includes('account-file'), false);
  assert.equal(raw.includes('not-stored'), false);
  assert.match(raw, /enc1\.ciphertext-file-entry/);
});

test('persists the file fallback and rethrows a durable save failure', async (t) => {
  const filePath = temporaryFile(t);
  const store = createUserAiKeyStore({
    filePath,
    durableAdapter: {
      async loadCollection() {
        throw new Error('database read unavailable');
      },
      async save() {
        throw new Error('database write unavailable');
      },
    },
  });

  await assert.rejects(
    store.replace('account-db-failure', [entry('fallback-entry')]),
    /database write unavailable/,
  );
  assert.deepEqual((await store.list('account-db-failure')).map((item) => item.id), ['fallback-entry']);
});

test('serializes concurrent durable mutations across store instances', async (t) => {
  const filePath = temporaryFile(t);
  const data = new Map<string, unknown>();
  const tails = new Map<string, Promise<void>>();
  const adapter = {
    async loadCollection(collection: string) {
      return data.get(collection) ?? null;
    },
    async save(collection: string, value: unknown) {
      data.set(collection, structuredClone(value));
    },
    async atomicUpdateCollection(collection: string, update: (current: unknown) => unknown) {
      const previous = tails.get(collection) ?? Promise.resolve();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const tail = previous.then(() => gate);
      tails.set(collection, tail);
      await previous;
      try {
        const next = update(structuredClone(data.get(collection) ?? null));
        data.set(collection, structuredClone(next));
        return next;
      } finally {
        release();
        if (tails.get(collection) === tail) tails.delete(collection);
      }
    },
  };
  const storeA = createUserAiKeyStore({ filePath, durableAdapter: adapter });
  const storeB = createUserAiKeyStore({ filePath, durableAdapter: adapter });
  const adds = [0, 1, 2, 3, 4, 5].map((index) =>
    (index % 2 ? storeA : storeB).update('concurrent-account', (current) => [
      ...current,
      entry(`parallel-${index}`),
    ]),
  );

  await Promise.all(adds);
  const final = await storeA.list('concurrent-account');
  assert.deepEqual(new Set(final.map((item) => item.id)), new Set(adds.map((_, i) => `parallel-${i}`)));
  assert.equal(final.length, 6);
});

test('refuses a configured durable mutation adapter without atomic update support', async (t) => {
  const store = createUserAiKeyStore({
    filePath: temporaryFile(t),
    durableAdapter: { async save() {} },
  });
  await assert.rejects(
    store.update('no-atomic-adapter', (current) => [...current, entry('must-not-fallback')]),
    /Atomic durable updates are required/,
  );
  assert.deepEqual(await store.list('no-atomic-adapter'), []);
});

test('public key metadata never includes encrypted or raw key material', () => {
  const publicEntry = toPublicUserAiKey(
    entry('private-key', { key: 'raw-secret' }) as unknown as StoredUserAiKey,
  );
  assert.equal('keyEnc' in publicEntry, false);
  assert.equal('key' in publicEntry, false);
  assert.equal(JSON.stringify(publicEntry).includes('ciphertext'), false);
  assert.equal(JSON.stringify(publicEntry).includes('raw-secret'), false);
  assert.equal('ownerName' in publicEntry, false);
});

test('owner metadata listing includes contributor identity but excludes credentials and account references', async (t) => {
  const store = createUserAiKeyStore({ filePath: temporaryFile(t) });
  await store.replace('private-caller-identifier', [entry('visible-id', { key: 'raw-secret' })]);

  const listed = await store.listOwnerMetadata();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].userName, 'Verified Test Operator');
  assert.equal(listed[0].id, 'visible-id');
  assert.equal('keyEnc' in listed[0], false);
  assert.equal('key' in listed[0], false);
  assert.equal(JSON.stringify(listed).includes('ciphertext'), false);
  assert.equal(JSON.stringify(listed).includes('raw-secret'), false);
  assert.equal(JSON.stringify(listed).includes('private-caller-identifier'), false);
});

test('durable owner metadata listing uses only hashed user-key collections', async (t) => {
  const store = createUserAiKeyStore({
    filePath: temporaryFile(t),
    durableAdapter: {
      async save() {},
      async listCollections(prefix) {
        return [
          { collection: `${prefix}${'a'.repeat(64)}`, data: [entry('durable-key', { ownerName: 'Mona' })] },
          { collection: `${prefix}not-a-hash`, data: [entry('ignored-key')] },
        ];
      },
    },
  });
  const listed = await store.listOwnerMetadata();
  assert.deepEqual(listed.map((item) => item.userName), ['Mona']);
  assert.deepEqual(listed.map((item) => item.id), ['durable-key']);
  assert.equal(JSON.stringify(listed).includes('ciphertext'), false);
});

test('backup exports every account collection and restores only selected keys without replacing existing keys', async (t) => {
  const store = createUserAiKeyStore({ filePath: temporaryFile(t) });
  await store.replace('account-a', [entry('existing', { keyEnc: 'current-ciphertext', label: 'Current' })]);
  await store.replace('account-b', [entry('other-account')]);

  const snapshot = await store.exportBackupSnapshot();
  assert.equal(Object.keys(snapshot).length, 2);
  const callerCollection = (caller: string) => `userAiKeys:${crypto.createHash('sha256').update(caller, 'utf8').digest('hex')}`;
  const accountACollection = callerCollection('account-a');
  const accountBCollection = callerCollection('account-b');
  assert.deepEqual(Object.keys(snapshot).sort(), [accountACollection, accountBCollection].sort());

  const backupSnapshot = {
    [accountACollection]: [
      entry('existing', { keyEnc: 'older-backup-ciphertext', label: 'Older backup' }),
      entry('restore-only', { keyEnc: 'selected-backup-ciphertext' }),
    ],
    [accountBCollection]: [entry('not-selected')],
  };
  const restored = await store.importBackupMerge(backupSnapshot, [
    { collection: accountACollection, id: 'existing' },
    { collection: accountACollection, id: 'restore-only' },
  ]);

  assert.equal(restored, 1);
  assert.deepEqual((await store.list('account-a')).map((item) => [item.id, item.keyEnc]), [
    ['existing', 'current-ciphertext'],
    ['restore-only', 'selected-backup-ciphertext'],
  ]);
  assert.deepEqual((await store.list('account-b')).map((item) => item.id), ['other-account']);
});
