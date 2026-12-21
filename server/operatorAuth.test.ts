import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createUserApprovalStore,
  hashDeviceSecret,
  hashOperatorPassword,
  verifyOperatorPasswordHash,
} from './telemetryStore.ts';

const SECRET_A = 'a'.repeat(64);
const SECRET_B = 'b'.repeat(64);
const PASSWORD = 'correct horse battery';

function registerAndApprove(store = createUserApprovalStore()) {
  const entry = store.requestAccess({
    userKey: 'dev_a',
    deviceId: 'dev_a',
    operatorName: 'أحمد محمد',
    operatorPhone: '0551111111',
    deviceSecretHash: hashDeviceSecret(SECRET_A),
    password: PASSWORD,
  });
  assert.equal(entry.status, 'pending');
  const approved = store.approveUser('dev_a', 'owner@example.com');
  assert.equal(approved?.status, 'approved');
  return { store, approved: approved! };
}

test('passwords are salted scrypt hashes, never plaintext', () => {
  const h1 = hashOperatorPassword(PASSWORD);
  const h2 = hashOperatorPassword(PASSWORD);
  assert.match(h1, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(h1, h2, 'each hash uses a fresh salt');
  assert.ok(!h1.includes(PASSWORD));
  assert.equal(verifyOperatorPasswordHash(h1, PASSWORD), true);
  assert.equal(verifyOperatorPasswordHash(h1, 'wrong password'), false);
  assert.equal(verifyOperatorPasswordHash('not-a-hash', PASSWORD), false);
});

test('approval happens once: re-request from the bound device stays approved', () => {
  const { store, approved } = registerAndApprove();
  const again = store.requestAccess({
    userKey: 'dev_a',
    deviceId: 'dev_a',
    operatorName: 'أحمد محمد',
    operatorPhone: '0551111111',
    deviceSecretHash: hashDeviceSecret(SECRET_A),
  });
  assert.equal(again.status, 'approved');
  assert.equal(again.publicId, approved.publicId);
  assert.equal(
    store.listRequests().filter((r) => r.status === 'pending').length,
    0,
    'no new pending request is created for an approved device'
  );
  // Later login proof: bound secret + password, no owner involved.
  assert.equal(store.verifyDeviceSecret(again, SECRET_A, 'dev_a'), true);
  assert.equal(store.verifyPassword(again, PASSWORD), true);
});

test('new device logs in with name + phone + password and binds without approval', () => {
  const { store, approved } = registerAndApprove();
  const matched = store.verifyCredentials({
    operatorName: 'احمد محمد', // Arabic letter-form variant still matches
    operatorPhone: '+966551111111',
    password: PASSWORD,
  });
  assert.equal(matched?.publicId, approved.publicId);

  const bound = store.bindDevice(matched!.userKey, 'dev_b', hashDeviceSecret(SECRET_B));
  assert.equal(bound?.status, 'approved');
  const byNewDevice = store.getByDeviceId('dev_b');
  assert.equal(byNewDevice?.publicId, approved.publicId);
  assert.equal(store.verifyDeviceSecret(byNewDevice!, SECRET_B, 'dev_b'), true);
  // The original device keeps working too.
  assert.equal(store.verifyDeviceSecret(store.getByDeviceId('dev_a')!, SECRET_A, 'dev_a'), true);
  assert.equal(store.toPublicApproval(bound!).deviceCount, 2);
});

test('wrong password, name or phone are all rejected identically (null)', () => {
  const { store } = registerAndApprove();
  assert.equal(
    store.verifyCredentials({
      operatorName: 'أحمد محمد',
      operatorPhone: '0551111111',
      password: 'wrong password',
    }),
    null
  );
  assert.equal(
    store.verifyCredentials({
      operatorName: 'شخص آخر',
      operatorPhone: '0551111111',
      password: PASSWORD,
    }),
    null
  );
  assert.equal(
    store.verifyCredentials({
      operatorName: 'أحمد محمد',
      operatorPhone: '0559999999',
      password: PASSWORD,
    }),
    null
  );
  // A failed attempt binds nothing.
  assert.equal(store.getByDeviceId('dev_b'), null);
});

test('empty password and missing account both run one scrypt verification', () => {
  const { store } = registerAndApprove();
  // Warm the lazy dummy hash before measuring only the verification operation.
  store.verifyCredentials({ operatorName: 'غير موجود', operatorPhone: '0559999999', password: PASSWORD });
  const mutableCrypto = crypto as any;
  const original = mutableCrypto.scryptSync;
  let calls = 0;
  mutableCrypto.scryptSync = (...args: any[]) => {
    calls += 1;
    return original(...args);
  };
  try {
    assert.equal(
      store.verifyCredentials({ operatorName: 'أحمد محمد', operatorPhone: '0551111111', password: '' }),
      null
    );
    assert.equal(calls, 1, 'a matched account with an empty password still performs scrypt');
    calls = 0;
    assert.equal(
      store.verifyCredentials({ operatorName: 'غير موجود', operatorPhone: '0559999999', password: '' }),
      null
    );
    assert.equal(calls, 1, 'an unmatched account performs the same scrypt operation');
  } finally {
    mutableCrypto.scryptSync = original;
  }
});

test('legacy approved user without password sets one on the same identity', () => {
  const store = createUserApprovalStore();
  store.requestAccess({
    userKey: 'dev_legacy',
    deviceId: 'dev_legacy',
    operatorName: 'مستخدم قديم',
    operatorPhone: '0552222222',
    deviceSecretHash: hashDeviceSecret(SECRET_A),
  });
  const approved = store.approveUser('dev_legacy', 'owner@example.com')!;
  assert.equal(approved.passwordHash, undefined);
  assert.equal(store.toPublicApproval(approved).hasPassword, false);
  // Credential login cannot bind a new device until a password exists.
  assert.equal(
    store.verifyCredentials({
      operatorName: 'مستخدم قديم',
      operatorPhone: '0552222222',
      password: PASSWORD,
    }),
    null
  );

  const updated = store.setPassword('dev_legacy', PASSWORD)!;
  assert.equal(updated.status, 'approved', 'approval is preserved');
  assert.equal(updated.publicId, approved.publicId, 'identity is preserved');
  assert.equal(updated.registeredAt, approved.registeredAt);
  assert.equal(store.verifyPassword(updated, PASSWORD), true);
  assert.equal(store.toPublicApproval(updated).hasPassword, true);
});

test('public projections never leak password, password hash or device secrets', () => {
  const { store, approved } = registerAndApprove();
  store.bindDevice(approved.userKey, 'dev_b', hashDeviceSecret(SECRET_B));
  store.markLogin(approved.userKey, 'dev_b');
  for (const projection of [
    store.toPublicApproval(store.getByDeviceId('dev_a')!),
    store.getStatus('dev_a'),
    ...store.listRequests(),
  ]) {
    const json = JSON.stringify(projection);
    assert.ok(!json.includes(PASSWORD), 'plaintext password must not appear');
    assert.ok(!json.includes(approved.passwordHash!), 'password hash must not appear');
    assert.ok(!json.includes(hashDeviceSecret(SECRET_A)), 'device secret hash must not appear');
    assert.ok(!json.includes('passwordHash'));
    assert.ok(!json.includes('deviceSecretHash'));
  }
  const listed = store.listRequests()[0];
  assert.equal(listed.operatorName, 'أحمد محمد');
  assert.equal(listed.operatorPhone, '0551111111');
  assert.equal(listed.hasPassword, true);
  assert.ok(listed.registeredAt);
  assert.ok(listed.lastLoginAt, 'last login is recorded for the dashboard');
});

test('suspending approval blocks credential login and bumps epoch', () => {
  const { store, approved } = registerAndApprove();
  const epochBefore = approved.epoch || 0;
  const suspended = store.suspendUser('dev_a', 'owner@example.com')!;
  assert.equal(suspended.status, 'suspended');
  assert.equal(suspended.epoch, epochBefore + 1, 'issued tokens are revoked');
  assert.equal(
    store.verifyCredentials({
      operatorName: 'أحمد محمد',
      operatorPhone: '0551111111',
      password: PASSWORD,
    }),
    null
  );
});

test('owner reset clears the password; force-change keeps it until changed', () => {
  const { store, approved } = registerAndApprove();
  const forced = store.ownerResetPassword('dev_a', 'force-change')!;
  assert.equal(forced.passwordResetRequired, true);
  assert.equal(store.verifyPassword(forced, PASSWORD), true);

  const changed = store.setPassword('dev_a', 'brand new password')!;
  assert.equal(changed.passwordResetRequired, false);
  assert.equal(store.verifyPassword(changed, PASSWORD), false);
  assert.equal(store.verifyPassword(changed, 'brand new password'), true);

  const reset = store.ownerResetPassword('dev_a', 'reset')!;
  assert.equal(reset.publicId, approved.publicId, 'password reset must not create a new account identity');
  assert.equal(reset.registeredAt, approved.registeredAt, 'password reset preserves account history');
  assert.equal(reset.passwordHash, undefined);
  assert.equal(reset.passwordResetRequired, true);
  assert.equal(store.toPublicApproval(reset).hasPassword, false);
  assert.equal(
    store.verifyCredentials({
      operatorName: 'أحمد محمد',
      operatorPhone: '0551111111',
      password: 'brand new password',
    }),
    null,
    'no credential login until the user sets a new password on a bound device'
  );

  const passwordRestored = store.setPassword('dev_a', 'replacement password')!;
  assert.equal(passwordRestored.publicId, approved.publicId);
  const credentialLogin = store.verifyCredentials({
    operatorName: 'أحمد محمد',
    operatorPhone: '0551111111',
    password: 'replacement password',
  });
  assert.equal(credentialLogin?.publicId, approved.publicId);
});

test('an access request cannot overwrite an approved password', () => {
  const { store } = registerAndApprove();
  const rebind = store.requestAccess({
    userKey: 'dev_a',
    deviceId: 'dev_a',
    operatorName: 'أحمد محمد',
    operatorPhone: '0551111111',
    deviceSecretHash: hashDeviceSecret(SECRET_B),
    password: 'attacker password',
  });
  assert.equal(rebind.status, 'pending');
  assert.ok(rebind.rebindOf);
  const original = store.getByDeviceId('dev_a')!;
  assert.equal(store.verifyPassword(original, PASSWORD), true);
  assert.equal(store.verifyPassword(original, 'attacker password'), false);
});

test('approval, password and bound devices survive a server restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-approvals-'));
  const file = path.join(dir, 'user-approvals.json');
  try {
    const first = createUserApprovalStore({ persistFilePath: file });
    const { approved } = registerAndApprove(first);
    first.bindDevice(approved.userKey, 'dev_b', hashDeviceSecret(SECRET_B));

    const reloaded = createUserApprovalStore({ persistFilePath: file });
    const byDevice = reloaded.getByDeviceId('dev_b');
    assert.equal(byDevice?.status, 'approved');
    assert.equal(byDevice?.publicId, approved.publicId);
    assert.equal(reloaded.verifyDeviceSecret(byDevice!, SECRET_B, 'dev_b'), true);
    assert.equal(reloaded.verifyPassword(byDevice!, PASSWORD), true);
    const raw = fs.readFileSync(file, 'utf8');
    assert.ok(!raw.includes(PASSWORD), 'plaintext password is never persisted');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('owner recovery code is temporary, single-use, identity-preserving, and excluded from projections/backups', () => {
  const { store, approved } = registerAndApprove();
  const priorEpoch = approved.epoch || 0;
  const issuedAt = Date.parse('2026-12-20T00:00:00.000Z');
  const first = store.issuePasswordRecoveryCode('dev_a', issuedAt)!;
  assert.ok(first.code.length >= 32);
  assert.equal(Date.parse(first.expiresAt), issuedAt + 30 * 60 * 1000);
  assert.ok(!JSON.stringify(store.exportRaw()).includes(first.code));
  assert.ok(!JSON.stringify(store.exportRaw()).includes('recoveryCodeHash'));
  assert.ok(!JSON.stringify(store.listRequests()[0]).includes('recoveryCode'));

  const second = store.issuePasswordRecoveryCode('dev_a', issuedAt + 1)!;
  assert.notEqual(second.code, first.code);
  assert.equal(
    store.redeemPasswordRecoveryCode({
      operatorName: 'أحمد محمد',
      operatorPhone: '0559999999',
      recoveryCode: first.code,
      newPassword: 'recovered password',
      nowMs: issuedAt + 2,
    }),
    null,
    'wrong phone and replaced code cannot recover the identity'
  );
  assert.equal(
    store.redeemPasswordRecoveryCode({
      operatorName: 'شخص آخر',
      operatorPhone: '0551111111',
      recoveryCode: second.code,
      newPassword: 'recovered password',
      nowMs: issuedAt + 2,
    }),
    null,
    'wrong name cannot redeem the code'
  );

  const recovered = store.redeemPasswordRecoveryCode({
    operatorName: 'احمد محمد',
    operatorPhone: '+966551111111',
    recoveryCode: second.code,
    newPassword: 'recovered password',
    nowMs: issuedAt + 2,
  })!;
  assert.equal(recovered.publicId, approved.publicId);
  assert.equal(recovered.registeredAt, approved.registeredAt);
  assert.equal(recovered.status, 'approved');
  assert.equal(recovered.epoch, priorEpoch + 1);
  assert.equal(store.verifyPassword(recovered, 'recovered password'), true);
  assert.equal(
    store.redeemPasswordRecoveryCode({
      operatorName: 'أحمد محمد',
      operatorPhone: '0551111111',
      recoveryCode: second.code,
      newPassword: 'replayed password',
      nowMs: issuedAt + 3,
    }),
    null,
    'the same code cannot be used a second time'
  );
  assert.equal(store.verifyPassword(recovered, 'replayed password'), false);
});

test('expired recovery codes are rejected and backups cannot reactivate them', () => {
  const { store, approved } = registerAndApprove();
  const issuedAt = Date.parse('2026-12-20T00:00:00.000Z');
  const issued = store.issuePasswordRecoveryCode('dev_a', issuedAt)!;
  assert.equal(
    store.redeemPasswordRecoveryCode({
      operatorName: 'أحمد محمد',
      operatorPhone: '0551111111',
      recoveryCode: issued.code,
      newPassword: 'recovered password',
      nowMs: issuedAt + 30 * 60 * 1000,
    }),
    null
  );
  const backup = store.exportRaw();
  assert.equal(backup[0].recoveryCodeHash, undefined);
  const restored = createUserApprovalStore();
  restored.importMerge(backup);
  const restoredEntry = restored.getByDeviceId('dev_a')!;
  assert.equal(restoredEntry.recoveryCodeHash, undefined);
  assert.equal(
    restored.redeemPasswordRecoveryCode({
      operatorName: 'أحمد محمد',
      operatorPhone: '0551111111',
      recoveryCode: issued.code,
      newPassword: 'recovered password',
      nowMs: issuedAt + 1,
    }),
    null
  );
});
