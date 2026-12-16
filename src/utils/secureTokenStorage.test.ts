import assert from 'node:assert/strict';
import test from 'node:test';
import { resetSecureTokenCacheForTests } from './secureTokenStorage.ts';
import {
  DEVICE_SECRET_STORAGE_KEY,
  getDeviceSecretHeaderAsync,
  getOrCreateDeviceSecret,
  getOrCreateDeviceSecretAsync,
} from './telemetrySync.ts';

test('device secret is restored from the Electron vault instead of re-minted per launch', async () => {
  const vaultSecret = 'f'.repeat(64);
  const vault = new Map<string, string>([[DEVICE_SECRET_STORAGE_KEY, vaultSecret]]);
  const local = new Map<string, string>();
  const storageStub = {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, v),
    removeItem: (k: string) => void local.delete(k),
  };
  const originalWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: storageStub,
    sessionStorage: storageStub,
    electronPlatform: {
      isElectron: true,
      secureStorageGet: async (k: string) => vault.get(k) ?? null,
      secureStorageSet: async (k: string, v: string) => {
        vault.set(k, v);
        return true;
      },
      secureStorageDelete: async (k: string) => vault.delete(k),
    },
  };
  try {
    resetSecureTokenCacheForTests();
    // Before hydration the sync path must not mint a replacement secret:
    // that orphaned the approved identity and forced re-approval each launch.
    assert.equal(getOrCreateDeviceSecret(), '');
    assert.equal(vault.get(DEVICE_SECRET_STORAGE_KEY), vaultSecret);

    assert.equal(await getOrCreateDeviceSecretAsync(), vaultSecret);
    assert.deepEqual(await getDeviceSecretHeaderAsync(), {
      'X-Device-Secret': vaultSecret,
    });

    // Simulated relaunch: same secret comes back, identity stays approved.
    resetSecureTokenCacheForTests();
    assert.equal(await getOrCreateDeviceSecretAsync(), vaultSecret);
    assert.equal(vault.get(DEVICE_SECRET_STORAGE_KEY), vaultSecret);
  } finally {
    resetSecureTokenCacheForTests();
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  }
});
