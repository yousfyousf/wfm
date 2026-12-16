import assert from 'node:assert/strict';
import test from 'node:test';
import { createOwnerSessionStore } from './securityUtils.ts';
import {
  createUserApprovalStore,
  createUserWorkspacesStore,
  hashDeviceSecret,
} from './telemetryStore.ts';
import { createSocialStore, toPublicPost } from './socialStore.ts';

const SECRET_A = 'a'.repeat(64);
const SECRET_B = 'b'.repeat(64);

function approvedStore() {
  const store = createUserApprovalStore();
  const entry = store.requestAccess({
    userKey: 'dev_a',
    deviceId: 'dev_a',
    operatorName: 'Operator A',
    operatorPhone: '0551111111',
    deviceSecretHash: hashDeviceSecret(SECRET_A),
  });
  const approved = store.approveUser(entry.userKey, 'owner@example.com');
  assert.ok(approved?.publicId?.startsWith('usr_'));
  return { store, approved: approved! };
}

test('approval binds device secret and never exposes its hash', () => {
  const { store, approved } = approvedStore();
  assert.equal(store.verifyDeviceSecret(approved, SECRET_A), true);
  assert.equal(store.verifyDeviceSecret(approved, SECRET_B), false);
  assert.equal(store.verifyDeviceSecret(approved, 'short'), false);
  const listed = store.listRequests();
  assert.equal(JSON.stringify(listed).includes('deviceSecretHash'), false);
  assert.equal(JSON.stringify(store.getStatus('dev_a')).includes('deviceSecretHash'), false);
});

test('rebind request does not overwrite approved secret before owner approval', () => {
  const { store, approved } = approvedStore();
  const epochBefore = approved.epoch || 0;
  const rebind = store.requestAccess({
    userKey: 'dev_a',
    deviceId: 'dev_a',
    operatorName: 'Operator A',
    operatorPhone: '0551111111',
    deviceSecretHash: hashDeviceSecret(SECRET_B),
  });
  assert.equal(rebind.status, 'pending');
  assert.notEqual(rebind.userKey, 'dev_a');
  const original = store.getByDeviceId('dev_a')!;
  assert.equal(original.status, 'approved');
  assert.equal(store.verifyDeviceSecret(original, SECRET_A), true);
  assert.equal(store.verifyDeviceSecret(original, SECRET_B), false);

  const result = store.approveUserResult(rebind.userKey, 'owner@example.com');
  assert.ok(result.entry);
  const after = store.getByDeviceId('dev_a')!;
  assert.equal(after.publicId, approved.publicId);
  assert.equal(store.verifyDeviceSecret(after, SECRET_B), true);
  assert.ok((after.epoch || 0) > epochBefore);
});

test('duplicate phone approval conflicts until explicit transfer', () => {
  const { store, approved } = approvedStore();
  const second = store.requestAccess({
    userKey: 'dev_b',
    deviceId: 'dev_b',
    operatorName: 'Operator A new phone',
    operatorPhone: '+966551111111',
    deviceSecretHash: hashDeviceSecret(SECRET_B),
  });
  const conflict = store.approveUserResult(second.userKey, 'owner@example.com');
  assert.ok(conflict.conflict);
  assert.equal(store.getByDeviceId('dev_b')?.status, 'pending');

  const transferred = store.approveUserResult(second.userKey, 'owner@example.com', {
    transfer: true,
  });
  assert.ok(transferred.entry);
  assert.equal(transferred.entry!.publicId, approved.publicId);
  assert.equal(store.getByDeviceId('dev_a')?.status, 'suspended');
  assert.equal(store.getByDeviceId('dev_b')?.status, 'approved');
});

test('suspend bumps epoch so issued operator tokens are revoked', () => {
  const { store, approved } = approvedStore();
  const epochBefore = approved.epoch || 0;
  const suspended = store.suspendUser('dev_a', 'owner@example.com');
  assert.equal(suspended?.status, 'suspended');
  assert.ok((suspended?.epoch || 0) > epochBefore);
});

test('workspace restore is scoped to owner key, not name plus phone', () => {
  const store = createUserWorkspacesStore();
  store.upsertWorkspace({
    deviceId: 'dev_a',
    ownerKey: 'usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    operatorName: 'Operator A',
    operatorPhone: '0551111111',
    reports: [{ id: 'r1' }],
  });
  const stolen = store.restoreByIdentity({
    operatorName: 'Operator A',
    operatorPhone: '0551111111',
    ownerKey: 'usr_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    deviceId: 'dev_b',
  });
  assert.equal(stolen.matched, false);
  const own = store.restoreByIdentity({
    operatorName: 'Operator A',
    operatorPhone: '0551111111',
    ownerKey: 'usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    deviceId: 'dev_a',
  });
  assert.equal(own.matched, true);
});

test('public social payloads strip phone and device identifiers', () => {
  const social = createSocialStore();
  const post = social.createPost({
    callerKey: 'usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    deviceId: 'dev_a',
    operatorName: 'Operator A',
    operatorPhone: '0551111111',
    text: 'hello',
  });
  const pub = toPublicPost(post);
  const serialized = JSON.stringify(pub);
  assert.equal(serialized.includes('0551111111'), false);
  assert.equal(serialized.includes('authorPhone'), false);
  assert.equal(serialized.includes('authorDeviceId'), false);
  const comment = social.addComment({
    postId: post.id,
    callerKey: 'usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    callerName: 'Operator A',
    callerDeviceId: 'dev_a',
    callerPhone: '0551111111',
    text: 'comment',
  });
  assert.equal(JSON.stringify(comment).includes('0551111111'), false);
  assert.equal(comment.authorName, 'Operator A');
});

test('continuous dashboard session survives registered-user session flooding', () => {
  const store = createOwnerSessionStore();
  const ownerToken = store.createSession('owner@example.com', {
    ttlMs: 0,
    isOwner: true,
  });
  for (let i = 0; i < 200; i += 1) {
    store.createSession(`user${i}@example.com`, { ttlMs: 86_400_000, isOwner: false });
  }
  const session = store.getSession(ownerToken);
  assert.ok(session);
  assert.equal(session!.isContinuous, true);
});
