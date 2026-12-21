import test from 'node:test';
import assert from 'node:assert/strict';
import {
  callAiVisionJson,
  resetAiVisionCooldowns,
  type AiVisionKeyEntry,
} from './aiVisionProviders';
import { isValidAiApiKey, sanitizeWhatsAppSettings } from './whatsappAlerts';
import { decryptAutomationSecret, encryptAutomationSecret } from './automationSecrets';
import { MAX_AI_API_KEY_LENGTH } from './whatsappAlerts';

const base = {
  systemInstruction: 'sys: take meter number 8 digits into meterNumber',
  userText: 'read',
  jsonShape: '{"meterNumber":"12345678"}',
  mimeType: 'image/jpeg',
  base64Data: 'AAAA',
};

function geminiClient(behavior: Record<string, string>) {
  return (apiKey: string) => ({
    models: {
      generateContent: async () => {
        const v = behavior[apiKey];
        if (v === 'quota') throw new Error('429 quota resource_exhausted');
        if (v === 'auth') throw new Error('401 api key invalid');
        return { text: JSON.stringify({ meterNumber: v }) };
      },
    },
  });
}

test('several keys of same provider rotate round-robin', async () => {
  resetAiVisionCooldowns();
  const providers: AiVisionKeyEntry[] = [
    { id: 'g1', provider: 'gemini', apiKey: 'k1' },
    { id: 'g2', provider: 'gemini', apiKey: 'k2' },
    { id: 'g3', provider: 'gemini', apiKey: 'k3' },
  ];
  const createGeminiClient = geminiClient({ k1: '11111111', k2: '22222222', k3: '33333333' });
  const seen: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await callAiVisionJson({ ...base, providers, createGeminiClient });
    seen.push(JSON.parse(r.text).meterNumber);
  }
  assert.deepEqual(seen, ['11111111', '22222222', '33333333']);
});

test('lower-priority personal keys are tried before shared fallback keys', async () => {
  resetAiVisionCooldowns();
  const r = await callAiVisionJson({
    ...base,
    providers: [
      { id: 'shared', provider: 'gemini', apiKey: 'shared-key', priority: 1 },
      { id: 'personal', provider: 'gemini', apiKey: 'personal-key', priority: 0 },
    ],
    createGeminiClient: geminiClient({ 'shared-key': '22222222', 'personal-key': '11111111' }),
  });
  assert.equal(JSON.parse(r.text).meterNumber, '11111111');
  assert.equal(r.attempts, 1);
});

test('switches automatically on free-limit and auth failure', async () => {
  resetAiVisionCooldowns();
  const providers: AiVisionKeyEntry[] = [
    { id: 'g1', provider: 'gemini', apiKey: 'k1' },
    { id: 'g2', provider: 'gemini', apiKey: 'k2' },
    { id: 'g3', provider: 'gemini', apiKey: 'k3' },
  ];
  const r = await callAiVisionJson({
    ...base,
    providers,
    createGeminiClient: geminiClient({ k1: 'quota', k2: 'auth', k3: '99999999' }),
  });
  assert.equal(JSON.parse(r.text).meterNumber, '99999999');
  assert.equal(r.attempts, 3);
});

test('openrouter free vision request shape + failover from gemini quota', async () => {
  resetAiVisionCooldowns();
  let url = '';
  let body: any = null;
  const fetchImpl = (async (u: string, init: any) => {
    url = String(u);
    body = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: '{"meterNumber":"00129370"}' } }],
      }),
    };
  }) as unknown as typeof fetch;
  const r = await callAiVisionJson({
    ...base,
    providers: [
      { id: 'g1', provider: 'gemini', apiKey: 'k1' },
      { id: 'or1', provider: 'openrouter', apiKey: 'or-key' },
    ],
    createGeminiClient: geminiClient({ k1: 'quota' }),
    fetchImpl,
  });
  assert.equal(r.provider, 'openrouter');
  assert.match(url, /openrouter\.ai/);
  assert.match(body.model, /:free$/);
  assert.equal(body.messages[1].content[1].type, 'image_url');
  assert.match(body.messages[1].content[0].text, /meterNumber/);
});

test('OpenAI-compatible provider requests refuse HTTP redirects', async () => {
  resetAiVisionCooldowns();
  let redirectMode: RequestRedirect | undefined;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    redirectMode = init.redirect;
    throw new TypeError('redirect disallowed');
  }) as unknown as typeof fetch;
  await assert.rejects(
    () =>
      callAiVisionJson({
        ...base,
        providers: [{ id: 'redirect-check', provider: 'openrouter', apiKey: 'test-key' }],
        fetchImpl,
      }),
    /redirect disallowed/
  );
  assert.equal(redirectMode, 'error');
});

test('settings sanitize keeps several keys per provider, drops bad entries', () => {
  const s = sanitizeWhatsAppSettings({
    aiApiKeys: [
      { id: 'a', provider: 'gemini', keyEnc: 'enc1', enabled: true },
      { id: 'b', provider: 'gemini', keyEnc: 'enc2', enabled: true, label: 'حساب 2', addedAt: '2026-12-18T11:00:00.000Z', last4: 'wxyz' },
      { id: 'c', provider: 'openrouter', keyEnc: 'enc3', enabled: false },
      { id: 'd', provider: 'evil', keyEnc: 'enc4', enabled: true },
      { id: 'e', provider: 'groq', keyEnc: '', enabled: true },
    ],
  });
  assert.equal(s.aiApiKeys?.length, 3);
  assert.equal(s.aiApiKeys?.[1].label, 'حساب 2');
  assert.equal(s.aiApiKeys?.[1].last4, 'wxyz');
  assert.equal(s.aiApiKeys?.[1].addedAt, '2026-12-18T11:00:00.000Z');
});

test('AI API key validator applies the established length boundary and rejects whitespace/control characters', () => {
  assert.equal(isValidAiApiKey('1234567890'), true);
  assert.equal(isValidAiApiKey('k'.repeat(MAX_AI_API_KEY_LENGTH)), true);
  assert.equal(isValidAiApiKey('short'), false);
  assert.equal(isValidAiApiKey(`valid-prefix\ninvalid`), false);
  assert.equal(isValidAiApiKey(`valid key with spaces`), false);
  assert.equal(isValidAiApiKey('k'.repeat(MAX_AI_API_KEY_LENGTH + 1)), false);
});

test('legacy AI key storage preserves encrypted keys up to the accepted raw-key limit', () => {
  const raw = 'k'.repeat(MAX_AI_API_KEY_LENGTH);
  const encrypted = encryptAutomationSecret(raw, 'unit-test-signing-secret');
  const settings = sanitizeWhatsAppSettings({
    geminiApiKeyEnc: encrypted,
    aiApiKeys: [{ id: 'long', provider: 'gemini', keyEnc: encrypted, enabled: true }],
  });
  assert.equal(settings.geminiApiKeyEnc, encrypted);
  assert.equal(settings.aiApiKeys?.[0]?.keyEnc, encrypted);
  assert.equal(decryptAutomationSecret(settings.geminiApiKeyEnc, 'unit-test-signing-secret'), raw);
});

test('stalled gemini key times out and fails over automatically', async () => {
  resetAiVisionCooldowns();
  const r = await callAiVisionJson({
    ...base,
    timeoutMs: 30,
    providers: [
      { id: 'g-slow', provider: 'gemini', apiKey: 'slow' },
      { id: 'g-ok', provider: 'gemini', apiKey: 'ok' },
    ],
    createGeminiClient: (apiKey: string) => ({
      models: {
        generateContent: async () => {
          if (apiKey === 'slow') {
            return new Promise(() => {
              // intentionally never resolves
            });
          }
          return { text: '{"meterNumber":"87654321"}' };
        },
      },
    }),
  });
  assert.equal(JSON.parse(r.text).meterNumber, '87654321');
  assert.equal(r.attempts, 2);
});
