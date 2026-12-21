import assert from 'node:assert/strict';
import test from 'node:test';
import { createSocialStore } from './socialStore.js';
import { SOCIAL_SNAPSHOT_COLLECTIONS } from './socialDurableStore.js';

const clone = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as unknown;

function createCasAdapter() {
  const rows = new Map<string, { payload: unknown; version: number }>();
  const stats = { conflicts: 0, payloadReads: 0, versionChecks: 0 };
  return {
    stats,
    adapter: {
      async load() {
        return Object.fromEntries([...rows].map(([key, row]) => [key, clone(row.payload)]));
      },
      async loadIfChanged(known: Record<string, string | null | undefined>) {
        const versions: Record<string, string | null> = {};
        for (const collection of SOCIAL_SNAPSHOT_COLLECTIONS) {
          versions[collection] = rows.has(collection) ? String(rows.get(collection)!.version) : null;
        }
        if (SOCIAL_SNAPSHOT_COLLECTIONS.every((collection) =>
          known[collection] !== undefined && known[collection] === versions[collection])) {
          stats.versionChecks += 1;
          return { changed: false, versions };
        }
        stats.payloadReads += 1;
        const payload: Record<string, unknown> = {};
        for (const collection of SOCIAL_SNAPSHOT_COLLECTIONS) {
          if (rows.has(collection)) payload[collection] = clone(rows.get(collection)!.payload);
        }
        return { changed: true, versions, payload };
      },
      async loadCollection(collection: string) {
        stats.payloadReads += 1;
        return rows.has(collection) ? clone(rows.get(collection)!.payload) : null;
      },
      async loadCollectionIfChanged(collection: string, knownVersion: string | null | undefined) {
        const row = rows.get(collection);
        const version = row ? String(row.version) : null;
        if (knownVersion !== undefined) stats.versionChecks += 1;
        if (knownVersion !== undefined && knownVersion === version) return { changed: false, version };
        stats.payloadReads += 1;
        return { changed: true, version, payload: row ? clone(row.payload) : null };
      },
      async save(collection: string, data: unknown) {
        const version = (rows.get(collection)?.version ?? 0) + 1;
        rows.set(collection, { payload: clone(data), version });
        return String(version);
      },
      async saveIfVersion(collection: string, data: unknown, expectedVersion: string | null) {
        const row = rows.get(collection);
        const currentVersion = row ? String(row.version) : null;
        if (currentVersion !== expectedVersion) {
          stats.conflicts += 1;
          return { saved: false, version: null };
        }
        const version = (row?.version ?? 0) + 1;
        rows.set(collection, { payload: clone(data), version });
        return { saved: true, version: String(version) };
      },
    },
  };
}

test('concurrent community instances retain posts, messages, merged read receipts and deletion tombstones after restart', async () => {
  const { adapter, stats } = createCasAdapter();
  const a = createSocialStore({ durableAdapter: adapter });
  await a.initDurable();
  const group = a.createGroup({ callerKey: 'usr_a', title: 'فريق الاختبار', memberKeys: ['usr_b', 'usr_c'] });
  const groupMessage = a.sendGroupMessage({ callerKey: 'usr_a', groupId: group.id, text: 'رسالة المجموعة' });
  const deletedPost = a.createPost({ deviceId: 'dev_a', operatorName: 'أحمد', text: 'منشور سيُحذف' });
  await a.flushPersistence();

  const b = createSocialStore({ durableAdapter: adapter });
  await b.initDurable();
  const postA = a.createPost({ deviceId: 'dev_a', operatorName: 'أحمد', text: 'منشور من النسخة أ' });
  const postB = b.createPost({ deviceId: 'dev_b', operatorName: 'ليلى', text: 'منشور من النسخة ب' });
  const messageA = a.sendMessage({ callerKey: 'usr_a', senderName: 'أحمد', recipientKey: 'usr_b', recipientName: 'ليلى', text: 'رسالة من أ' });
  const messageB = b.sendMessage({ callerKey: 'usr_c', senderName: 'خالد', recipientKey: 'usr_b', recipientName: 'ليلى', text: 'رسالة من ب' });
  assert.equal(a.markGroupRead('usr_b', group.id), 1);
  assert.equal(b.markGroupRead('usr_c', group.id), 1);

  await Promise.all([a.flushPersistence(), b.flushPersistence()]);
  assert.ok(stats.conflicts >= 1, 'simultaneous saves use the conditional-write retry path');
  assert.equal(a.deletePost({ postId: deletedPost.id, callerKey: 'owner', isOwner: true }).ok, true);
  await a.flushPersistence();
  // B retains an old snapshot. Its next write must merge the durable tombstone
  // rather than resurrect the deleted post or discard A's other records.
  const postAfterConflict = b.createPost({ deviceId: 'dev_b', operatorName: 'ليلى', text: 'بعد التعارض' });
  await b.flushPersistence();

  const restarted = createSocialStore({ durableAdapter: adapter });
  await restarted.initDurable();
  const posts = restarted.listPosts();
  const messages = restarted.listAllChatMessages();
  assert.ok(posts.some((post) => post.id === postA.id));
  assert.ok(posts.some((post) => post.id === postB.id));
  assert.ok(posts.some((post) => post.id === postAfterConflict.id));
  assert.ok(!posts.some((post) => post.id === deletedPost.id), 'tombstoned post stays deleted');
  assert.ok(messages.some((message) => message.id === messageA.id));
  assert.ok(messages.some((message) => message.id === messageB.id));
  const receipt = messages.find((message) => message.id === groupMessage.id);
  assert.equal(receipt?.readBy?.usr_b !== undefined, true);
  assert.equal(receipt?.readBy?.usr_c !== undefined, true);
});
