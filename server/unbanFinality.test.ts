import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBannedUsersStore } from './telemetryStore.ts';
import { buildFullBackupEnvelope, parseFullBackupEnvelope } from './fullBackup.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const PHONE = '0531889459';

function fakeDurable() {
  let saved: unknown = null;
  return {
    adapter: {
      loadCollection: async () => (saved === null ? null : JSON.parse(JSON.stringify(saved))),
      save: async (_collection: string, data: unknown) => {
        saved = JSON.parse(JSON.stringify(data));
      },
    },
    read: () => saved,
    write: (data: unknown) => {
      saved = JSON.parse(JSON.stringify(data));
    },
  };
}

test('unban removes EVERY ban row of the person (approval/workspace/device/delete rows)', () => {
  const bans = createBannedUsersStore();
  // Same person, several ban rows under different keys — the old unban
  // deleted only the clicked row and the siblings kept enforcing the ban.
  bans.banUser({ userKey: 'dev_main', deviceId: 'dev_main', operatorPhone: PHONE, bannedBy: 'owner' });
  bans.banUser({ userKey: 'usr_public1', deviceId: 'dev_second', operatorPhone: '+966531889459', bannedBy: 'owner' });
  bans.banUser({
    userKey: 'dev_third',
    deviceId: 'dev_third',
    operatorPhone: PHONE,
    reason: 'حُذف وحُظر من لوحة تحكم المالك — لا يرجع تلقائياً',
    bannedBy: 'owner',
  });
  // A row linked only through a shared device id (transitive cluster).
  bans.banUser({ userKey: 'dev_fourth', deviceId: 'dev_third', bannedBy: 'owner' });
  bans.banUser({ userKey: 'dev_other_person', deviceId: 'dev_other_person', operatorPhone: '0550000000', bannedBy: 'owner' });
  assert.equal(bans.listBans().length, 5);

  const removed = bans.unbanUser('dev_main', { operatorPhone: PHONE, unbannedBy: 'owner' });
  assert.ok(removed);
  assert.equal(bans.isBanned({ userKey: 'dev_main', deviceId: 'dev_main', operatorPhone: PHONE }), null);
  assert.equal(bans.isBanned({ userKey: 'usr_public1', deviceId: 'dev_second', operatorPhone: PHONE }), null);
  assert.equal(bans.isBanned({ userKey: 'dev_third', deviceId: 'dev_third' }), null);
  assert.equal(bans.isBanned({ userKey: 'dev_fourth', deviceId: 'dev_fourth' }), null);
  assert.equal(bans.listBans().length, 1);
  // The other person stays banned.
  assert.ok(bans.isBanned({ userKey: 'dev_other_person', operatorPhone: '0550000000' }));
  // A durable unban tombstone with the whole cluster was recorded.
  const tombstones = bans.listUnbans();
  assert.equal(tombstones.length, 1);
  assert.ok(tombstones[0].userKeys.includes('usr_public1'));
  assert.ok(tombstones[0].deviceIds.includes('dev_third'));
});

test('stale instance / old backup cannot resurrect a lifted ban', async () => {
  const durable = fakeDurable();
  const instanceA = createBannedUsersStore({ durableAdapter: durable.adapter });
  const instanceB = createBannedUsersStore({ durableAdapter: durable.adapter });

  instanceA.banUser({ userKey: 'dev_main', deviceId: 'dev_main', operatorPhone: PHONE, bannedBy: 'owner' });
  await instanceA.flushPersistence();
  const staleSnapshot = instanceA.exportSnapshot(); // ban only, pre-unban

  await instanceB.initDurable();
  assert.ok(instanceB.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }));

  // Owner unbans on instance A; the tombstone is flushed to durable storage.
  assert.ok(instanceA.unbanUser('dev_main', { operatorPhone: PHONE, unbannedBy: 'owner' }));
  await instanceA.flushPersistence();
  assert.equal(instanceA.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }), null);

  // Stale instance B still bans in memory until it refreshes — then the
  // tombstone wins and B propagates the release instead of the ban.
  assert.ok(instanceB.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }));
  await instanceB.refreshFromDurable(true);
  assert.equal(instanceB.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }), null);
  await instanceB.flushPersistence();

  // Merging the pre-unban snapshot (old backup / stale save) on either
  // instance must not bring the ban back.
  instanceA.importMerge(staleSnapshot);
  instanceB.importMerge(staleSnapshot.bans); // legacy bare-array shape too
  assert.equal(instanceA.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }), null);
  assert.equal(instanceB.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }), null);
  assert.equal(instanceA.listBans().length, 0);

  // A fresh instance booting from durable storage sees the release.
  const instanceC = createBannedUsersStore({ durableAdapter: durable.adapter });
  await instanceC.initDurable();
  assert.equal(instanceC.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }), null);
});

test('unban with identity hints releases ban rows stored under a different key', () => {
  const bans = createBannedUsersStore();
  bans.banUser({ userKey: 'approval_key_1', deviceId: 'dev_x', operatorPhone: PHONE, bannedBy: 'owner' });
  // Dashboard row key differs from the ban row key; phone/device hints find it.
  const removed = bans.unbanUser('workspace_key_9', {
    deviceId: 'dev_x',
    operatorPhone: PHONE,
    unbannedBy: 'owner',
  });
  assert.ok(removed);
  assert.equal(bans.isBanned({ userKey: 'approval_key_1', deviceId: 'dev_x', operatorPhone: PHONE }), null);
  assert.equal(bans.listBans().length, 0);
});

test('a deliberate re-ban after unban works and is not blocked by the tombstone', () => {
  const bans = createBannedUsersStore();
  bans.banUser({ userKey: 'dev_main', deviceId: 'dev_main', operatorPhone: PHONE, bannedBy: 'owner' });
  const staleBan = bans.exportSnapshot();
  bans.unbanUser('dev_main', { operatorPhone: PHONE, unbannedBy: 'owner' });
  assert.equal(bans.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }), null);

  bans.banUser({
    userKey: 'dev_main',
    deviceId: 'dev_main',
    operatorPhone: PHONE,
    reason: 'حظر جديد من المالك',
    bannedBy: 'owner',
  });
  assert.ok(bans.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }));
  assert.equal(bans.listUnbans().length, 0);
  // The old snapshot must not downgrade the new ban either.
  bans.importMerge(staleBan);
  assert.ok(bans.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }));
});

test('full backup carries unban tombstones; legacy bare-array backups still parse', () => {
  const bans = createBannedUsersStore();
  bans.banUser({ userKey: 'dev_main', deviceId: 'dev_main', operatorPhone: PHONE, bannedBy: 'owner' });
  bans.unbanUser('dev_main', { operatorPhone: PHONE, unbannedBy: 'owner' });

  const envelope = buildFullBackupEnvelope({
    appVersion: '2.0.44',
    data: { bannedUsers: bans.exportSnapshot() },
  });
  assert.equal(envelope.counts.bannedUsers, 0);
  const parsed = parseFullBackupEnvelope(envelope);
  assert.ok(!('error' in parsed));
  if (!('error' in parsed)) {
    const restored = createBannedUsersStore();
    restored.importMerge(parsed.envelope.data.bannedUsers);
    assert.equal(restored.isBanned({ userKey: 'dev_main', operatorPhone: PHONE }), null);
    assert.equal(restored.listUnbans().length, 1);
  }

  const legacy = parseFullBackupEnvelope({
    kind: 'wfm-full-server-backup',
    version: 1,
    appVersion: '2.0.43',
    data: {
      bannedUsers: [
        {
          userKey: 'dev_legacy',
          deviceId: 'dev_legacy',
          operatorPhone: '0551111111',
          reason: 'حظر قديم',
          bannedBy: 'owner',
          bannedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    },
  });
  assert.ok(!('error' in legacy));
  if (!('error' in legacy)) {
    const restored = createBannedUsersStore();
    restored.importMerge(legacy.envelope.data.bannedUsers);
    assert.ok(restored.isBanned({ userKey: 'dev_legacy', operatorPhone: '0551111111' }));
  }
});

test('server refreshes ban state and flushes unban before reporting success', () => {
  const server = read('server.ts');
  assert.match(server, /bannedUsersStore\.refreshFromDurable\(true\)/);
  assert.match(server, /setInterval\(\(\) => \{\s*void bannedUsersStore\.refreshFromDurable\(true\)/);
  assert.match(server, /unbannedBy: owner\.email/);
  assert.match(server, /تعذر حفظ فك الحظر في قاعدة البيانات الدائمة/);
  const store = read('server/telemetryStore.ts');
  assert.match(store, /StoredUnbanEntry/);
  assert.match(store, /refreshFromDurable/);
});
