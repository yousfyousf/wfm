import test from 'node:test';
import assert from 'node:assert/strict';
import {
  changeDataLockPasscode,
  disableDataLock,
  enableDataLock,
  isDataLockEnabled,
  loadDataLockMetadata,
  saveEncryptedReportsPayload,
  STORAGE_DATA_LOCK_META_KEY,
  STORAGE_ENCRYPTED_REPORTS_KEY,
  STORAGE_PLAIN_REPORTS_KEY,
  verifyAndUnlockDataLock,
} from './dataProtection';
import { INITIAL_SEED_REPORTS } from './reportLogic';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

test('dataProtection encrypts reports with AES-256-GCM, verifies salted PBKDF2 passcode, and purges plaintext storage', async () => {
  const originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const memStorage = createMemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = memStorage;

  try {
    memStorage.setItem(STORAGE_PLAIN_REPORTS_KEY, JSON.stringify(INITIAL_SEED_REPORTS));
    assert.equal(isDataLockEnabled(), false);

    // Rejects short passcodes
    const shortRes = await enableDataLock('12', INITIAL_SEED_REPORTS);
    assert.equal(shortRes.ok, false);

    // Enables lock and encrypts reports
    const enableRes = await enableDataLock('Secr3t#99', INITIAL_SEED_REPORTS);
    assert.equal(enableRes.ok, true);
    assert.equal(isDataLockEnabled(), true);

    // Plaintext key must be purged and metadata must not contain passcode
    assert.equal(memStorage.getItem(STORAGE_PLAIN_REPORTS_KEY), null);
    const metaRaw = memStorage.getItem(STORAGE_DATA_LOCK_META_KEY) || '';
    assert.ok(!metaRaw.includes('Secr3t#99'));
    const meta = loadDataLockMetadata();
    assert.ok(meta && meta.iterations >= 100_000 && meta.saltB64 && meta.encSaltB64 && meta.hashB64);

    // Encrypted payload must not leak plaintext report numbers or contractor names
    const encRaw = memStorage.getItem(STORAGE_ENCRYPTED_REPORTS_KEY) || '';
    assert.ok(encRaw.length > 0);
    assert.ok(!encRaw.includes(INITIAL_SEED_REPORTS[0].workOrder));

    // Wrong passcode fails safely
    const badUnlock = await verifyAndUnlockDataLock('wrong-pass');
    assert.equal(badUnlock.ok, false);

    // Correct passcode unlocks and decrypts exact report records
    const goodUnlock = await verifyAndUnlockDataLock('Secr3t#99');
    assert.equal(goodUnlock.ok, true);
    if (goodUnlock.ok) {
      assert.equal(goodUnlock.reports.length, INITIAL_SEED_REPORTS.length);
      assert.equal(goodUnlock.reports[0].workOrder, INITIAL_SEED_REPORTS[0].workOrder);

      // Saving an update uses fresh IV and still decrypts cleanly
      const updated = [
        ...goodUnlock.reports,
        { ...INITIAL_SEED_REPORTS[0], id: 'rep-extra', workOrder: '999888777' },
      ];
      await saveEncryptedReportsPayload(updated, goodUnlock.cryptoKey);
      const encRaw2 = memStorage.getItem(STORAGE_ENCRYPTED_REPORTS_KEY) || '';
      assert.notEqual(encRaw2, encRaw);
      assert.ok(!encRaw2.includes('999888777'));
    }

    // Change passcode re-encrypts safely
    const changeRes = await changeDataLockPasscode('Secr3t#99', 'NewPass#2026', INITIAL_SEED_REPORTS);
    assert.equal(changeRes.ok, true);
    const oldStillFails = await verifyAndUnlockDataLock('Secr3t#99');
    assert.equal(oldStillFails.ok, false);
    const newWorks = await verifyAndUnlockDataLock('NewPass#2026');
    assert.equal(newWorks.ok, true);

    // Disable lock restores plaintext storage and removes lock metadata
    const disableRes = await disableDataLock('NewPass#2026', INITIAL_SEED_REPORTS);
    assert.equal(disableRes.ok, true);
    assert.equal(isDataLockEnabled(), false);
    assert.equal(memStorage.getItem(STORAGE_ENCRYPTED_REPORTS_KEY), null);
    assert.ok(memStorage.getItem(STORAGE_PLAIN_REPORTS_KEY)?.includes(INITIAL_SEED_REPORTS[0].workOrder));

    // Brute-force lockout after 5 consecutive failed attempts
    await enableDataLock('LockOut#99', INITIAL_SEED_REPORTS);
    for (let i = 0; i < 4; i += 1) {
      const attempt = await verifyAndUnlockDataLock('wrong');
      assert.equal(attempt.ok, false);
    }
    const fifth = await verifyAndUnlockDataLock('wrong');
    assert.equal(fifth.ok, false);
    assert.ok(!fifth.ok && fifth.error.includes('30 ثانية'));
    // Even the correct passcode must wait during active cooldown lockout
    const blockedDuringLockout = await verifyAndUnlockDataLock('LockOut#99');
    assert.equal(blockedDuringLockout.ok, false);
  } finally {
    if (originalLocalStorage === undefined) {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    } else {
      (globalThis as { localStorage?: unknown }).localStorage = originalLocalStorage;
    }
  }
});
