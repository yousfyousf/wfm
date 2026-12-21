import assert from 'node:assert/strict';
import test from 'node:test';
import { createDurableVersionTracker } from './durableAdapter.ts';
import { createPostgresSocialAdapterFromPool } from './socialDurableStore.ts';
import { createSocialStore } from './socialStore.ts';
import {
  createBannedUsersStore,
  createTelemetryStore,
  createUserRegistrationStore,
  createUserWorkspacesStore,
} from './telemetryStore.ts';
import { createTemplatesStore } from './templatesStore.ts';
import { createMediaStore } from './mediaStore.ts';
import { createWhatsAppImportStore } from './whatsappImportStore.ts';
import { createWhatsAppSettingsStore } from './whatsappAlerts.ts';

/**
 * Neon egress guard: refresh paths must not re-download full JSONB payloads
 * when the durable version is unchanged, and must still merge (tombstones,
 * unbans, deletions) when it changed. The fake adapter counts payload loads
 * separately from cheap version checks.
 */
const SOCIAL_COLLECTIONS = [
  'profiles', 'posts', 'chats', 'comments', 'tombstones',
  'groups', 'groupMemberships', 'messageHides',
];
const clone = (v: unknown) =>
  v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as unknown);

function fakeVersionedAdapter() {
  const rows = new Map<string, { payload: unknown; version: number }>();
  const stats = {
    payloadLoads: 0,
    snapshotPayloadLoads: 0,
    fullLoads: 0,
    versionChecks: 0,
    saves: 0,
  };
  const adapter = {
    load: async () => {
      stats.fullLoads += 1;
      stats.payloadLoads += 1;
      return Object.fromEntries(
        [...rows.entries()].map(([k, r]) => [k, clone(r.payload)])
      );
    },
    loadIfChanged: async (known: Record<string, string | null | undefined>) => {
      stats.versionChecks += 1;
      const versions: Record<string, string | null> = {};
      for (const c of SOCIAL_COLLECTIONS) {
        versions[c] = rows.has(c) ? String(rows.get(c)!.version) : null;
      }
      if (
        SOCIAL_COLLECTIONS.every(
          (c) => known[c] !== undefined && known[c] === versions[c]
        )
      ) {
        return { changed: false, versions };
      }
      stats.snapshotPayloadLoads += 1;
      const payload: Record<string, unknown> = {};
      for (const c of SOCIAL_COLLECTIONS) {
        if (rows.has(c)) payload[c] = clone(rows.get(c)!.payload);
      }
      return { changed: true, versions, payload };
    },
    loadCollection: async (collection: string) => {
      stats.payloadLoads += 1;
      return rows.has(collection) ? clone(rows.get(collection)!.payload) : null;
    },
    loadCollectionIfChanged: async (
      collection: string,
      knownVersion: string | null | undefined
    ) => {
      stats.versionChecks += 1;
      const row = rows.get(collection);
      const version = row ? String(row.version) : null;
      if (knownVersion !== undefined && knownVersion === version) {
        return { changed: false, version };
      }
      stats.payloadLoads += 1;
      return { changed: true, version, payload: row ? clone(row.payload) : null };
    },
    save: async (collection: string, data: unknown) => {
      stats.saves += 1;
      const version = (rows.get(collection)?.version ?? 0) + 1;
      rows.set(collection, { payload: clone(data), version });
      return String(version);
    },
  };
  return { rows, stats, adapter };
}

test('postgres adapter: unchanged version selects only the version column', async () => {
  const queries: string[] = [];
  const pool = {
    query: async <T = Record<string, unknown>>(sql: string): Promise<{ rows: T[] }> => {
      if (sql.startsWith('SELECT 1 FROM wfm_social_store')) return { rows: [] as T[] };
      if (!sql.startsWith('CREATE TABLE')) queries.push(sql);
      if (sql.startsWith('CREATE TABLE')) return { rows: [] as T[] };
      if (sql.startsWith('SELECT collection, payload FROM')) return { rows: [] as T[] };
      if (sql.startsWith('SELECT version FROM')) return { rows: [{ version: '7' }] as T[] };
      if (sql.startsWith('SELECT payload, version FROM')) {
        return { rows: [{ payload: [{ id: 'x' }], version: '8' }] as T[] };
      }
      if (sql.startsWith('SELECT collection, version FROM')) {
        return {
          rows: SOCIAL_COLLECTIONS.map((collection) => ({
            collection,
            version: '3',
          })) as T[],
        };
      }
      if (sql.startsWith('SELECT collection, payload, version FROM')) {
        return {
          rows: SOCIAL_COLLECTIONS.map((collection) => ({
            collection,
            payload: [],
            version: '4',
          })) as T[],
        };
      }
      if (sql.startsWith('INSERT INTO')) return { rows: [{ version: '9' }] as T[] };
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const adapter = createPostgresSocialAdapterFromPool(pool);

  queries.length = 0;
  await adapter.load!();
  assert.ok(queries.some((query) => query.includes("collection NOT LIKE 'userAiKeys:%'")));

  // Unchanged single collection: one version-only query, no payload column.
  queries.length = 0;
  const unchanged = await adapter.loadCollectionIfChanged!('media', '7');
  assert.deepEqual(unchanged, { changed: false, version: '7' });
  assert.equal(queries.length, 1);
  assert.ok(!queries[0].includes('payload'), queries[0]);

  // Changed single collection: version check, then payload+version.
  queries.length = 0;
  const changed = await adapter.loadCollectionIfChanged!('media', '6');
  assert.equal(changed.changed, true);
  assert.equal(changed.version, '8');
  assert.deepEqual(changed.payload, [{ id: 'x' }]);
  assert.ok(queries.some((q) => q.includes('payload')));

  // Unknown version (init): straight to payload, no wasted version query.
  queries.length = 0;
  await adapter.loadCollectionIfChanged!('media', undefined);
  assert.equal(queries.length, 1);
  assert.ok(queries[0].includes('payload'));

  // Unchanged social snapshot: one version-only query for all collections.
  queries.length = 0;
  const known = Object.fromEntries(SOCIAL_COLLECTIONS.map((c) => [c, '3']));
  const snapUnchanged = await adapter.loadIfChanged!(known);
  assert.equal(snapUnchanged.changed, false);
  assert.equal(queries.length, 1);
  assert.ok(!queries[0].includes('payload'), queries[0]);

  // Changed social snapshot loads payloads and reports new versions.
  const snapChanged = await adapter.loadIfChanged!({ ...known, posts: '2' });
  assert.equal(snapChanged.changed, true);
  assert.equal(snapChanged.versions.posts, '4');

  // Save returns the new version so the saver can skip its own payload.
  assert.equal(await adapter.save('media', []), '9');
  assert.ok(queries.at(-1)!.includes('RETURNING version'));
});

test('postgres community translation cache atomically claims keys and fences stale claim tokens', async () => {
  type TranslationRow = {
    cache_key: string;
    post_id: string;
    source_hash: string;
    source_edited_at: string;
    target_language: 'ar' | 'en';
    status: 'pending' | 'ready';
    claim_token: string | null;
    title: string;
    translation_text: string;
    saved_at: Date | null;
  };
  const rows = new Map<string, TranslationRow>();
  const queries: string[] = [];
  const pool = {
    query: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<{ rows: T[] }> => {
      queries.push(sql);
      if (sql.startsWith('SELECT 1 FROM wfm_social_store')) return { rows: [] as T[] };
      if (sql.startsWith('CREATE TABLE')) return { rows: [] as T[] };
      if (sql.startsWith('ALTER TABLE wfm_community_post_translations')) return { rows: [] as T[] };
      if (sql.startsWith('INSERT INTO wfm_community_post_translations')) {
        const [cacheKey, postId, sourceHash, sourceEditedAt, targetLanguage, claimToken] = params as [string, string, string, string, 'ar' | 'en', string];
        if (rows.has(cacheKey)) return { rows: [] as T[] };
        rows.set(cacheKey, {
          cache_key: cacheKey, post_id: postId, source_hash: sourceHash, source_edited_at: sourceEditedAt,
          target_language: targetLanguage, status: 'pending', claim_token: claimToken,
          title: '', translation_text: '', saved_at: null,
        });
        return { rows: [{ cache_key: cacheKey }] as T[] };
      }
      if (sql.startsWith('SELECT cache_key, post_id')) {
        const row = rows.get(params[0] as string);
        return { rows: (row?.status === 'ready' ? [row] : []) as T[] };
      }
      if (sql.startsWith('UPDATE wfm_community_post_translations')) {
        const [cacheKey, title, text, claimToken] = params as [string, string, string, string];
        const row = rows.get(cacheKey);
        if (!row || row.status !== 'pending' || row.claim_token !== claimToken) return { rows: [] as T[] };
        Object.assign(row, { status: 'ready', title, translation_text: text, claim_token: null, saved_at: new Date() });
        return { rows: [{ cache_key: cacheKey }] as T[] };
      }
      if (sql.startsWith('DELETE FROM wfm_community_post_translations')) {
        if (sql.includes('SELECT cache_key')) return { rows: [] as T[] };
        const [cacheKey, claimToken] = params as [string, string];
        const row = rows.get(cacheKey);
        if (row?.status === 'pending' && row.claim_token === claimToken) rows.delete(cacheKey);
        return { rows: [] as T[] };
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const adapter = createPostgresSocialAdapterFromPool(pool);
  const identity = {
    cacheKey: 'cache-key', postId: 'post-1', sourceHash: 'a'.repeat(64),
    sourceEditedAt: '2026-01-15T00:00:00.000Z', targetLanguage: 'ar' as const,
  };

  assert.equal(await adapter.claimCommunityPostTranslation!(identity, 60_000, 'claim-current'), true);
  assert.equal(await adapter.claimCommunityPostTranslation!(identity, 60_000, 'claim-duplicate'), false);
  await adapter.releaseCommunityPostTranslation!('cache-key', 'claim-old');
  assert.equal(rows.get('cache-key')?.claim_token, 'claim-current', 'an old worker cannot release the current lease');

  await assert.rejects(
    adapter.saveCommunityPostTranslation!({ ...identity, title: 'Old', text: 'Old text', savedAt: new Date().toISOString() }, 'claim-old'),
    /no longer owned/
  );
  await adapter.saveCommunityPostTranslation!({ ...identity, title: 'العنوان', text: 'النص', savedAt: new Date().toISOString() }, 'claim-current');
  const cached = await adapter.getCommunityPostTranslation!('cache-key');
  assert.equal(cached?.text, 'النص');
  assert.equal(cached?.sourceEditedAt, identity.sourceEditedAt);
  assert.ok(queries.some((query) => query.includes('ADD COLUMN IF NOT EXISTS source_edited_at')));
  assert.ok(queries.some((query) => query.includes('ON CONFLICT (cache_key) DO UPDATE')));
  assert.ok(queries.some((query) => query.includes('claim_token = $4')));
});

test('version tracker: failed save forgets version so refresh retries', async () => {
  const { stats, adapter } = fakeVersionedAdapter();
  await adapter.save('templates', { templates: [] });
  const tracker = createDurableVersionTracker('templates');
  assert.equal((await tracker.load(adapter)).changed, true);
  assert.equal((await tracker.load(adapter)).changed, false);
  const loadsBefore = stats.payloadLoads;
  tracker.noteSaveFailed();
  assert.equal((await tracker.load(adapter)).changed, true);
  assert.equal(stats.payloadLoads, loadsBefore + 1);
});

test('social store: unchanged refresh transfers no payload; changed merges incl. tombstones', async () => {
  const { stats, adapter } = fakeVersionedAdapter();
  const a = createSocialStore({ durableAdapter: adapter });
  await a.initDurable();
  const post = a.createPost({ deviceId: 'd1', operatorName: 'سعد', text: 'بوست' });
  await a.flushPersistence();

  const b = createSocialStore({ durableAdapter: adapter });
  await b.initDurable();
  assert.ok(b.listPosts().some((p) => p.id === post.id));
  assert.equal(stats.fullLoads, 0, 'init uses versioned snapshot, not load()');

  const loadsAfterInit = stats.snapshotPayloadLoads;
  await b.refreshFromDurable(true);
  await b.refreshFromDurable(true);
  assert.equal(
    stats.snapshotPayloadLoads,
    loadsAfterInit,
    'unchanged versions must not re-download the social payload'
  );

  const post2 = a.createPost({ deviceId: 'd1', operatorName: 'سعد', text: 'ثاني' });
  await a.flushPersistence();
  await b.refreshFromDurable(true);
  assert.ok(stats.snapshotPayloadLoads > loadsAfterInit);
  assert.ok(b.listPosts().some((p) => p.id === post2.id));

  // Deletion tombstone still propagates through the versioned path.
  assert.equal(a.deletePost({ postId: post.id, callerKey: 'owner', isOwner: true }).ok, true);
  await a.flushPersistence();
  await b.refreshFromDurable(true);
  assert.ok(!b.listPosts().some((p) => p.id === post.id));
  // B's merge propagated via persistAllCollections; once those saves land
  // their returned versions are recorded, so the next refresh is free.
  // (A refresh racing its own in-flight saves may reload once — harmless.)
  await b.flushPersistence();
  const loadsAfterDelete = stats.snapshotPayloadLoads;
  await b.refreshFromDurable(true);
  assert.equal(stats.snapshotPayloadLoads, loadsAfterDelete);
});

test('telemetry + workspaces: 15s-timer refresh is version-only when unchanged', async () => {
  const { stats, adapter } = fakeVersionedAdapter();
  const telA = createTelemetryStore({ durableAdapter: adapter });
  telA.recordEvent({
    eventId: 'evt_1', deviceId: 'dev1', operatorName: 'أحمد',
    operatorPhone: '0551111111', actionSummary: 'إضافة', actionType: 'create',
    version: '2.0.47',
  });
  await telA.flushPersistence();

  const telB = createTelemetryStore({ durableAdapter: adapter });
  await telB.initDurable();
  assert.equal(telB.listAll().length, 1);
  const loads = stats.payloadLoads;
  const saves = stats.saves;
  await telB.refreshFromDurable();
  await telB.refreshFromDurable();
  await telB.refreshFromDurable();
  assert.equal(stats.payloadLoads, loads, 'no payload re-download when unchanged');
  assert.equal(stats.saves, saves, 'unchanged refresh must not re-save (version loop)');

  telA.recordEvent({
    eventId: 'evt_2', deviceId: 'dev1', operatorName: 'أحمد',
    operatorPhone: '0551111111', actionSummary: 'تعديل', actionType: 'update',
    version: '2.0.47',
  });
  await telA.flushPersistence();
  await telB.refreshFromDurable();
  assert.ok(stats.payloadLoads > loads);
  assert.equal(telB.listAll().length, 2);

  const wsA = createUserWorkspacesStore({ durableAdapter: adapter });
  wsA.upsertWorkspace({
    ownerKey: 'user_1', deviceId: 'dev1', operatorName: 'أحمد',
    operatorPhone: '0551111111', version: '2.0.47', reports: [],
  });
  await wsA.flushPersistence();
  const wsB = createUserWorkspacesStore({ durableAdapter: adapter });
  await wsB.initDurable();
  assert.ok(wsB.getWorkspace('user_1'));
  const wsLoads = stats.payloadLoads;
  await wsB.refreshFromDurable();
  assert.equal(stats.payloadLoads, wsLoads);
  wsA.upsertWorkspace({
    ownerKey: 'user_2', deviceId: 'dev2', operatorName: 'خالد',
    operatorPhone: '0552222222', version: '2.0.47', reports: [],
  });
  await wsA.flushPersistence();
  await wsB.refreshFromDurable();
  assert.ok(wsB.getWorkspace('user_2'));
});

test('banned users: versioned refresh still enforces ban and unban finality', async () => {
  const { stats, adapter } = fakeVersionedAdapter();
  const a = createBannedUsersStore({ durableAdapter: adapter });
  const b = createBannedUsersStore({ durableAdapter: adapter });
  await a.initDurable();
  await b.initDurable();
  const loads = stats.payloadLoads;
  await b.refreshFromDurable(true);
  assert.equal(stats.payloadLoads, loads, 'unchanged ban list not re-downloaded');

  a.banUser({ userKey: 'dev_x', deviceId: 'dev_x', operatorPhone: '0553333333', bannedBy: 'owner' });
  await a.flushPersistence();
  await b.refreshFromDurable(true);
  assert.ok(stats.payloadLoads > loads);
  assert.ok(b.isBanned({ userKey: 'dev_x', operatorPhone: '0553333333' }));

  const loadsAfterBan = stats.payloadLoads;
  await b.refreshFromDurable(true);
  assert.equal(stats.payloadLoads, loadsAfterBan);

  a.unbanUser('dev_x', { operatorPhone: '0553333333', unbannedBy: 'owner' });
  await a.flushPersistence();
  await b.refreshFromDurable(true);
  assert.equal(b.isBanned({ userKey: 'dev_x', operatorPhone: '0553333333' }), null);
});

test('templates: versioned refresh propagates permanent deletion, skips unchanged', async () => {
  const { stats, adapter } = fakeVersionedAdapter();
  const a = createTemplatesStore({ durableAdapter: adapter });
  const b = createTemplatesStore({ durableAdapter: adapter });
  await a.initDurable();
  await b.initDurable();
  const loads = stats.payloadLoads;
  await b.refreshFromDurable(true);
  assert.equal(stats.payloadLoads, loads);

  a.deleteTemplate('builtin_al_ghazalah_water_distribution');
  await a.flushPersistence();
  await b.refreshFromDurable(true);
  assert.ok(stats.payloadLoads > loads);
  assert.ok(!b.listOwnerTemplates().some((t) => t.id === 'builtin_al_ghazalah_water_distribution'));
  assert.ok(b.listDeletedTemplateIds().includes('builtin_al_ghazalah_water_distribution'));
});

test('media, whatsapp imports, whatsapp settings: versioned refresh', async () => {
  const { stats, adapter } = fakeVersionedAdapter();

  const mediaA = createMediaStore({ durableAdapter: adapter });
  const webmBytes = Buffer.alloc(2048, 7);
  webmBytes.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  const added = mediaA.addMedia({
    ownerKey: 'usr_a', mimeType: 'video/webm', data: webmBytes,
  });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  await mediaA.flushPersistence();
  const mediaB = createMediaStore({ durableAdapter: adapter });
  await mediaB.refreshFromDurable(true);
  assert.ok(mediaB.getMedia(added.item.id));
  const mediaLoads = stats.payloadLoads;
  await mediaB.refreshFromDurable(true);
  assert.equal(stats.payloadLoads, mediaLoads, 'media blobs not re-downloaded');

  const impA = createWhatsAppImportStore({ durableAdapter: adapter });
  impA.addMessages([{ messageId: 'wamid.1', from: '9665', senderName: 'أحمد', text: 'بلاغ' }]);
  await impA.flushPersistence();
  const impB = createWhatsAppImportStore({ durableAdapter: adapter });
  await impB.refreshFromDurable(true);
  assert.equal(impB.list().length, 1);
  const impLoads = stats.payloadLoads;
  await impB.refreshFromDurable(true);
  assert.equal(stats.payloadLoads, impLoads);
  impA.addMessages([{ messageId: 'wamid.2', from: '9665', senderName: 'أحمد', text: 'ثاني' }]);
  await impA.flushPersistence();
  await impB.refreshFromDurable(true);
  assert.equal(impB.list().length, 2);

  await adapter.save('whatsappSettings', {
    alertPhone: '966500000001',
    updatedAt: new Date(Date.now() + 60_000).toISOString(),
  });
  const settings = createWhatsAppSettingsStore({ durableAdapter: adapter });
  await settings.refreshFromDurable();
  assert.equal(settings.get().alertPhone, '966500000001');
  const settingsLoads = stats.payloadLoads;
  await settings.refreshFromDurable();
  assert.equal(stats.payloadLoads, settingsLoads);
});

test('registered users init still loads durable copy once', async () => {
  const { adapter } = fakeVersionedAdapter();
  const a = createUserRegistrationStore({ durableAdapter: adapter });
  a.addUser({ email: 'a@example.com', name: 'أحمد', addedBy: 'owner' });
  await a.flushPersistence();
  const b = createUserRegistrationStore({ durableAdapter: adapter });
  await b.initDurable();
  assert.equal(b.listUsers().length, 1);
});

test('registered users preserve all records beyond the former 200-user cap across durable reloads', async () => {
  const { adapter } = fakeVersionedAdapter();
  const existingUsers = Array.from({ length: 205 }, (_, index) => {
    const email = `user${index}@example.test`;
    return {
      userKey: `email_${email}`,
      email,
      name: `User ${index}`,
      status: 'active' as const,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
      addedBy: 'owner',
    };
  });
  await adapter.save('registeredUsers', existingUsers);

  const store = createUserRegistrationStore({ durableAdapter: adapter });
  await store.initDurable();
  assert.equal(store.listUsers().length, 205);
  assert.ok(store.getByEmail('user0@example.test'), 'the oldest existing record must remain');

  store.addUser({ email: 'user205@example.test', name: 'User 205', addedBy: 'owner' });
  await store.flushPersistence();

  const restarted = createUserRegistrationStore({ durableAdapter: adapter });
  await restarted.initDurable();
  assert.equal(restarted.listUsers().length, 206);
  assert.ok(restarted.getByEmail('user0@example.test'), 'adding a user must not evict the oldest record');
  assert.ok(restarted.getByEmail('user205@example.test'));
});

test('registered users converge suspension, activation and deletion across instances', async () => {
  const { adapter, stats } = fakeVersionedAdapter();
  const a = createUserRegistrationStore({ durableAdapter: adapter });
  a.addUser({ email: 'shared@example.com', name: 'مستخدم مشترك', addedBy: 'owner' });
  await a.flushPersistence();
  const b = createUserRegistrationStore({ durableAdapter: adapter });
  await b.initDurable();
  assert.equal(b.getByEmail('shared@example.com')?.status, 'active');

  a.suspendUser('shared@example.com');
  await a.flushPersistence();
  await b.refreshFromDurable(true);
  assert.equal(b.getByEmail('shared@example.com')?.status, 'suspended');

  a.activateUser('shared@example.com');
  await a.flushPersistence();
  await b.refreshFromDurable(true);
  assert.equal(b.getByEmail('shared@example.com')?.status, 'active');

  a.removeUser('shared@example.com');
  await a.flushPersistence();
  await b.refreshFromDurable(true);
  assert.equal(b.getByEmail('shared@example.com'), null);

  const payloadLoads = stats.payloadLoads;
  await b.refreshFromDurable(true);
  assert.equal(stats.payloadLoads, payloadLoads);
});

test('legacy adapter without version check keeps old load-every-refresh behavior', async () => {
  let durable: unknown = null;
  let loads = 0;
  const legacy = {
    loadCollection: async () => {
      loads += 1;
      return durable === null ? null : clone(durable);
    },
    save: async (_collection: string, data: unknown) => {
      durable = clone(data);
    },
  };
  const a = createTemplatesStore({ durableAdapter: legacy });
  const b = createTemplatesStore({ durableAdapter: legacy });
  await a.initDurable();
  await b.initDurable();
  a.deleteTemplate('builtin_al_ghazalah_water_distribution');
  await a.flushPersistence();
  const before = loads;
  await b.refreshFromDurable(true);
  assert.ok(loads > before, 'legacy adapter still loads payload on refresh');
  assert.ok(!b.listOwnerTemplates().some((t) => t.id === 'builtin_al_ghazalah_water_distribution'));
});

test('postgres recovery verifier is replaced and consumed once across concurrent callers', async () => {
  const verifiers = new Map<string, { verifier: string; expiresAt: string }>();
  const queries: string[] = [];
  const pool = {
    query: async <T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<{ rows: T[] }> => {
      queries.push(sql);
      if (sql.startsWith('SELECT 1 FROM wfm_social_store')) return { rows: [] as T[] };
      if (sql.startsWith('CREATE TABLE')) return { rows: [] as T[] };
      if (sql.startsWith('INSERT INTO wfm_password_recovery_codes')) {
        verifiers.set(String(params[0]), {
          verifier: String(params[1]),
          expiresAt: String(params[2]),
        });
        return { rows: [] as T[] };
      }
      if (sql.startsWith('DELETE FROM wfm_password_recovery_codes')) {
        const accountKey = String(params[0]);
        const stored = verifiers.get(accountKey);
        if (
          stored &&
          stored.verifier === String(params[1]) &&
          Date.parse(stored.expiresAt) > Date.now()
        ) {
          verifiers.delete(accountKey);
          return { rows: [{ account_key: accountKey }] as T[] };
        }
        return { rows: [] as T[] };
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const adapter = createPostgresSocialAdapterFromPool(pool);
  const expiry = new Date(Date.now() + 60_000).toISOString();

  await adapter.saveRecoveryCode!('account-hash', 'old-verifier', expiry);
  await adapter.saveRecoveryCode!('account-hash', 'new-verifier', expiry);
  assert.equal(await adapter.consumeRecoveryCode!('account-hash', 'old-verifier'), false);
  const results = await Promise.all([
    adapter.consumeRecoveryCode!('account-hash', 'new-verifier'),
    adapter.consumeRecoveryCode!('account-hash', 'new-verifier'),
  ]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.ok(
    queries.some((sql) => /DELETE FROM wfm_password_recovery_codes[\s\S]*RETURNING account_key/.test(sql)),
    'consumption is one conditional DELETE ... RETURNING operation, not a read-then-delete race'
  );
});
