import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptAutomationSecret,
  encryptAutomationSecret,
} from './automationSecrets.js';
import { sanitizeWhatsAppSettings, createWhatsAppSettingsStore } from './whatsappAlerts.js';

test('automation secret encrypts at rest and decrypts only with same signing secret', () => {
  const stored = encryptAutomationSecret('123:telegram-token', 'stable-secret');
  assert.ok(stored.startsWith('enc1.'));
  assert.ok(!stored.includes('telegram-token'));
  assert.equal(decryptAutomationSecret(stored, 'stable-secret'), '123:telegram-token');
  assert.equal(decryptAutomationSecret(stored, 'rotated-secret'), undefined);
  assert.equal(decryptAutomationSecret('plain', 'stable-secret'), undefined);
});

test('automation settings sanitize email/chat and keep newest on refresh', async () => {
  const s = sanitizeWhatsAppSettings({
    dailyExportEmail: ' Owner@Example.com ',
    telegramChatId: ' -100123 ',
    updatedAt: '2026-12-16T00:00:00.000Z',
  });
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
