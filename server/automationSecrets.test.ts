import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptAutomationSecret,
  encryptAutomationSecret,
} from './automationSecrets.js';
import { sanitizeWhatsAppSettings, createWhatsAppSettingsStore } from './whatsappAlerts.js';

test('automation secret encrypts at rest and decrypts only with same signing secret', () => {
  const stored = encryptAutomationSecret('123:ai-key-secret', 'stable-secret');
  assert.ok(stored.startsWith('enc1.'));
  assert.ok(!stored.includes('ai-key-secret'));
  assert.equal(decryptAutomationSecret(stored, 'stable-secret'), '123:ai-key-secret');
  assert.equal(decryptAutomationSecret(stored, 'rotated-secret'), undefined);
  assert.equal(decryptAutomationSecret('plain', 'stable-secret'), undefined);
});

test('rejected automation stays permanently off; settings keep newest on refresh', async () => {
  const s = sanitizeWhatsAppSettings({
    dailyExportEmail: ' Owner@Example.com ',
    telegramChatId: ' -100123 ',
    telegramBotTokenEnc: 'enc1.x.y.z',
    autoRegisterEnabled: true,
    dailyExportEnabled: true,
    monthlyExportEnabled: true,
    confirmationsEnabled: true,
    updatedAt: '2026-12-16T00:00:00.000Z',
  } as never);
  assert.equal(s.dailyExportEmail, '');
  assert.equal('telegramChatId' in s, false);
  assert.equal('telegramBotTokenEnc' in s, false);
  assert.equal('telegramWebhookSecretEnc' in s, false);
  assert.equal(s.autoRegisterEnabled, false);
  assert.equal(s.dailyExportEnabled, false);
  assert.equal(s.monthlyExportEnabled, false);
  assert.equal(s.confirmationsEnabled, false);

  let remote: unknown = { ...s, alertPhone: '111', updatedAt: '2026-12-15T00:00:00.000Z' };
  const saved: unknown[] = [];
  const store = createWhatsAppSettingsStore({
    durableAdapter: {
      load: async () => null,
      save: async (_k: string, v: unknown) => { saved.push(v); remote = v; },
      loadCollection: async () => remote,
    } as never,
  });
  store.update({ alertPhone: '966500000000' });
  await store.flushPersistence();
  // Stale durable copy must not revert the newer local settings.
  remote = { alertPhone: '111', updatedAt: '2026-12-15T00:00:00.000Z' };
  await store.refreshFromDurable();
  assert.equal(store.get().alertPhone, '966500000000');
  assert.ok(saved.length >= 1);
});


test('legacy companion fields in stored settings are dropped', () => {
  const s = sanitizeWhatsAppSettings({
    companionGroupNames: ['جروب'],
    companionDeviceKeyHash: 'a'.repeat(64),
    companionLastSeenAt: '2026-12-16T00:00:00.000Z',
  } as never);
  assert.equal('companionGroupNames' in s, false);
  assert.equal('companionDeviceKeyHash' in s, false);
  assert.equal('companionLastSeenAt' in s, false);
});
