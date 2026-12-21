import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createBannedUsersStore,
  createUserApprovalStore,
  hashDeviceSecret,
} from './telemetryStore.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

function register(store: ReturnType<typeof createUserApprovalStore>, key: string, phone: string) {
  return store.requestAccess({
    userKey: key,
    deviceId: key,
    operatorName: 'مستخدم اختبار',
    operatorPhone: phone,
    deviceSecretHash: hashDeviceSecret('c'.repeat(64)),
    password: 'sync-password-1',
  });
}

test('owner can delete a sync user whether approved or still pending', () => {
  const store = createUserApprovalStore();
  register(store, 'dev_pending', '0551111111');
  register(store, 'dev_approved', '0552222222');
  store.approveUser('dev_approved', 'owner@example.com');
  assert.equal(store.listRequests().length, 2);

  assert.equal(store.deleteUser('dev_pending')?.status, 'pending');
  assert.equal(store.deleteUser('dev_approved')?.status, 'approved');
  assert.equal(store.listRequests().length, 0);
  assert.equal(store.getStatus('dev_approved'), null);
  assert.equal(store.deleteUser('dev_approved'), null);
});

test('owner can delete a sync identity addressed by its public id', () => {
  const store = createUserApprovalStore();
  register(store, 'dev_public_id', '0557777777');
  const approved = store.approveUser('dev_public_id', 'owner@example.com');
  assert.ok(approved?.publicId);
  assert.equal(store.getStatus(approved.publicId)?.userKey, 'dev_public_id');
  assert.equal(store.deleteUser(approved.publicId)?.userKey, 'dev_public_id');
  assert.equal(store.getStatus('dev_public_id'), null);
  assert.equal(store.listRequests().length, 0);
});

test('delete+block tombstone matches every device and phone until owner unbans the identity', () => {
  const bans = createBannedUsersStore();
  bans.banUser({
    userKey: 'dev_gone',
    deviceId: 'dev_gone',
    deviceIds: ['dev_gone', 'dev_secondary'],
    operatorName: 'مستخدم اختبار',
    operatorPhone: '0553333333',
    reason: 'حُذف وحُظر من لوحة تحكم المالك — لا يرجع تلقائياً',
    bannedBy: 'owner@example.com',
  });
  // Same device with a fresh key, and a new device with the same phone.
  assert.ok(bans.isBanned({ userKey: 'dev_new_key', deviceId: 'dev_gone' }));
  assert.ok(bans.isBanned({ userKey: 'dev_fresh_key', deviceId: 'dev_secondary', operatorPhone: '0559999999' }));
  assert.ok(bans.isBanned({ userKey: 'dev_other', deviceId: 'dev_other', operatorPhone: '966553333333' }));
  assert.equal(bans.isBanned({ userKey: 'dev_clean', deviceId: 'dev_clean', operatorPhone: '0554444444' }), null);

  const reloaded = createBannedUsersStore();
  reloaded.importMerge(bans.exportSnapshot());
  assert.ok(reloaded.isBanned({ deviceId: 'dev_secondary', operatorPhone: '0559999999' }));

  assert.ok(bans.unbanUser('dev_gone'));
  assert.equal(bans.isBanned({ deviceId: 'dev_gone', operatorPhone: '0553333333' }), null);
  assert.equal(bans.isBanned({ deviceId: 'dev_secondary', operatorPhone: '0559999999' }), null);
  assert.ok(bans.listUnbans()[0]?.deviceIds.includes('dev_secondary'));
});

test('server enforces block on sync request/approve and full delete leaves tombstone', () => {
  const server = read('server.ts');
  assert.match(server, /code: 'user_banned'/);
  assert.match(server, /deviceIds,\s*operatorName/);
  assert.doesNotMatch(server, /requiresOwnerApprovalAfterUnban/);
  assert.match(server, /entry\.status === 'pending'[\s\S]*?approveUserResult\(entry\.userKey, 'auto-sync'/);
  assert.match(server, /deletedApproval: Boolean\(deletedApproval\)/);
  assert.match(server, /لا يرجع تلقائياً/);
  assert.match(server, /status: 'banned', approved: false, banned: true/);
  const dash = read('src/components/OwnerDashboardView.tsx');
  assert.match(dash, /delete-sync-user-/);
  assert.match(dash, /block-sync-user-/);
  assert.match(dash, /unblock-sync-user-/);
  assert.match(dash, /حذف المستخدم/);
  assert.match(dash, /فك الحظر/);
});

test('friend (الصديق) is removed from app, dashboard settings and server snapshots', () => {
  const app = read('src/App.tsx');
  assert.doesNotMatch(app, /InAppAssistant|handleAssistantAction/);
  const modal = read('src/components/AppearanceModal.tsx');
  assert.doesNotMatch(modal, /الصديق|settings-tab-companion|companion-settings-panel/);
  const store = read('server/telemetryStore.ts');
  assert.doesNotMatch(store, /companionPrefs|CompanionPrefs/);
});
