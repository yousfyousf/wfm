import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptAutomationSecret,
  encryptAutomationSecret,
  generateCompanionDeviceKey,
  hashCompanionDeviceKey,
  verifyCompanionDeviceKeyHash,
} from './automationSecrets.js';
import { sanitizeWhatsAppSettings, createWhatsAppSettingsStore } from './whatsappAlerts.js';
import { isCompanionGroupAllowed } from './companionIntake.js';

test('automation secret encrypts at rest and decrypts only with same signing secret', () => {
  const stored = encryptAutomationSecret('123:telegram-token', 'stable-secret');
  assert.ok(stored.startsWith('enc1.'));
  assert.ok(!stored.includes('telegram-token'));
  assert.equal(decryptAutomationSecret(stored, 'stable-secret'), '123:telegram-token');
  assert.equal(decryptAutomationSecret(stored, 'rotated-secret'), undefined);
  assert.equal(decryptAutomationSecret('plain', 'stable-secret'), undefined);
});

test('companion device key is verified by hash only', () => {
  const key = generateCompanionDeviceKey();
  assert.ok(key.length >= 24);
  const hash = hashCompanionDeviceKey(key);
  assert.equal(verifyCompanionDeviceKeyHash(key, hash), true);
  assert.equal(verifyCompanionDeviceKeyHash(`${key}x`, hash), false);
  assert.equal(verifyCompanionDeviceKeyHash(key, undefined), false);
});

test('automation settings sanitize groups/email/chat and keep newest on refresh', async () => {
  const s = sanitizeWhatsAppSettings({
    companionGroupNames: [' بلاغات الروضة ', 'بلاغات الروضة', '', 'بلاغات الشمال'],
    dailyExportEmail: ' Owner@Example.com ',
    telegramChatId: ' -100123 ',
    companionDeviceKeyHash: 'a'.repeat(64),
    updatedAt: '2026-12-16T00:00:00.000Z',
  });
  assert.deepEqual(s.companionGroupNames, ['بلاغات الروضة', 'بلاغات الشمال']);
  assert.equal(s.dailyExportEmail, 'owner@example.com');
  assert.equal(s.telegramChatId, '-100123');

  let remote: unknown = { ...s, alertPhone: '111', updatedAt: '2026-12-15T00:00:00.000Z' };
  const saved: unknown[] = [];
  const store = createWhatsAppSettingsStore({
    durableAdapter: {
      load: async () => null,
      save: async (_k: string, v: unknown) => { saved.push(v); remote = v; },
      loadCollection: async () => remote,
    } as never,
  });
  store.update({ alertPhone: '966500000000', companionGroupNames: ['جروب البلاغات'] });
  await store.flushPersistence();
  // Stale durable copy must not revert the newer local settings.
  remote = { alertPhone: '111', updatedAt: '2026-12-15T00:00:00.000Z' };
  await store.refreshFromDurable();
  assert.equal(store.get().alertPhone, '966500000000');
  assert.deepEqual(store.get().companionGroupNames, ['جروب البلاغات']);
  assert.ok(saved.length >= 1);
});

test('dashboard-selected groups override env allowlist', () => {
  const env = { COMPANION_GROUP_NAMES: 'جروب قديم' } as NodeJS.ProcessEnv;
  assert.equal(isCompanionGroupAllowed('بلاغات الروضة', env, ['بلاغات الروضة']), true);
  assert.equal(isCompanionGroupAllowed('جروب قديم', env, ['بلاغات الروضة']), false);
  assert.equal(isCompanionGroupAllowed('جروب قديم', env, []), true);
});
