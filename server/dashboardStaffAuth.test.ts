import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createDashboardStaffAuthStore, isDashboardOtpExpired, isValidDashboardStaffPassword } from './dashboardStaffAuth.js';
import { hashOperatorPassword } from './telemetryStore.js';

const EMAIL = 'staff@example.com';
const PASSWORD = 'Correct-Horse-Battery-47';

test('staff password challenge stores only scrypt hashes and consumes the challenge once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-staff-auth-'));
  const filePath = path.join(dir, 'dashboard-staff-auth.json');
  try {
    const store = createDashboardStaffAuthStore({ filePath });
    const issued = await store.issueChallenge(EMAIL, 'initial-setup');
    assert.equal(issued.ok, true);
    assert.ok(issued.token);
    const saved = await store.completePasswordChallenge(EMAIL, issued.token, hashOperatorPassword(PASSWORD));
    assert.equal(saved.ok, true);
    const reused = await store.completePasswordChallenge(EMAIL, issued.token, hashOperatorPassword('Another-Strong-Password-99'));
    assert.deepEqual(reused, { ok: false, reason: 'invalid' });
    const credential = await store.readPasswordHash(EMAIL);
    assert.equal(credential.ok, true);
    assert.ok(credential.passwordHash?.startsWith('scrypt$'));
    const disk = fs.readFileSync(filePath, 'utf8');
    assert.equal(disk.includes(PASSWORD), false);
    assert.equal(disk.includes(issued.token!), false);
    if (process.platform !== 'win32') assert.equal((fs.statSync(filePath).mode & 0o077), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('expired password challenge is rejected and first-login challenge cannot replace an existing password', async () => {
  let clock = 1_800_000_000_000;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-staff-auth-expiry-'));
  const filePath = path.join(dir, 'dashboard-staff-auth.json');
  try {
    const store = createDashboardStaffAuthStore({ filePath, now: () => clock });
    const first = await store.issueChallenge(EMAIL, 'initial-setup');
    assert.ok(first.token);
    assert.equal((await store.completePasswordChallenge(EMAIL, first.token, hashOperatorPassword(PASSWORD))).ok, true);

    const secondFirstLogin = await store.issueChallenge(EMAIL, 'initial-setup');
    assert.ok(secondFirstLogin.token);
    assert.deepEqual(
      await store.completePasswordChallenge(EMAIL, secondFirstLogin.token, hashOperatorPassword('Another-Strong-Password-99')),
      { ok: false, reason: 'invalid' },
    );

    const recovery = await store.issueChallenge(EMAIL, 'password-recovery');
    assert.ok(recovery.token);
    clock += 10 * 60 * 1000 + 1;
    assert.deepEqual(
      await store.completePasswordChallenge(EMAIL, recovery.token, hashOperatorPassword('Another-Strong-Password-99')),
      { ok: false, reason: 'expired' },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('staff passwords require a longer passphrase while keeping upper bound', () => {
  assert.equal(isValidDashboardStaffPassword('shortpass'), false);
  assert.equal(isValidDashboardStaffPassword('at-least-12-characters'), true);
  assert.equal(isValidDashboardStaffPassword('x'.repeat(129)), false);
});

test('email OTP expires at its deadline and is valid only before it', () => {
  assert.equal(isDashboardOtpExpired(10_000, 9_999), false);
  assert.equal(isDashboardOtpExpired(10_000, 10_000), true);
  assert.equal(isDashboardOtpExpired('invalid', 1), true);
});
