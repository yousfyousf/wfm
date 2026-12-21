import assert from 'node:assert/strict';
import test from 'node:test';
import { AiVisionError } from './aiVisionProviders.js';
import { translateCommunityPost } from './communityTranslation.js';

const providers = [{ id: 'personal-key', provider: 'gemini' as const, apiKey: 'test-secret-key' }];

const successful = (title = 'عنوان مترجم', text = 'نص مترجم') => ({
  text: JSON.stringify({ title, text }),
  provider: 'gemini' as const,
  model: 'test-model',
  attempts: 1,
});

test('community translation sends only selected post text and requested target language to AI', async () => {
  let request: { userText: string; systemInstruction: string; jsonShape: string } | undefined;
  const result = await translateCommunityPost({
    title: 'Meter #12 — 1045',
    text: 'Please visit https://example.test on 12/21.',
    targetLanguage: 'ar',
    getAiVisionKeys: () => providers,
    callText: async (input) => {
      request = input;
      return successful('عداد #12 — 1045', 'يرجى زيارة https://example.test بتاريخ 12/21.');
    },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.translation, {
    title: 'عداد #12 — 1045',
    text: 'يرجى زيارة https://example.test بتاريخ 12/21.',
  });
  assert.ok(request);
  assert.deepEqual(JSON.parse(request!.userText), {
    targetLanguage: 'ar',
    title: 'Meter #12 — 1045',
    text: 'Please visit https://example.test on 12/21.',
  });
  assert.match(request!.systemInstruction, /Preserve names, usernames, numbers/);
  assert.match(request!.jsonShape, /"title"/);
});

test('community translation rejects invalid language, empty, and oversized posts without calling AI', async () => {
  let calls = 0;
  const callText = async () => {
    calls += 1;
    return successful();
  };
  const base = { getAiVisionKeys: () => providers, callText };
  assert.equal((await translateCommunityPost({ ...base, text: 'hi', targetLanguage: 'fr' })).errorCode, 'INVALID_LANGUAGE');
  assert.equal((await translateCommunityPost({ ...base, text: '  ', targetLanguage: 'en' })).errorCode, 'EMPTY_POST');
  assert.equal((await translateCommunityPost({ ...base, text: 'x'.repeat(1501), targetLanguage: 'en' })).errorCode, 'POST_TOO_LONG');
  assert.equal(calls, 0);
});

test('community translation requires a configured key and never falls back to automatic translation', async () => {
  let calls = 0;
  const result = await translateCommunityPost({
    text: 'Original post',
    targetLanguage: 'en',
    getAiVisionKeys: () => [],
    callText: async () => {
      calls += 1;
      return successful();
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 503);
  assert.equal(result.errorCode, 'NO_AI_KEYS');
  assert.equal(calls, 0);
});

test('community translation maps provider failures to safe local error codes', async () => {
  const result = await translateCommunityPost({
    text: 'Private original',
    targetLanguage: 'en',
    getAiVisionKeys: () => providers,
    callText: async () => {
      throw new AiVisionError('401 secret-provider-response https://provider.invalid', 'auth', 1);
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'AI_AUTH');
  assert.ok(!JSON.stringify(result).includes('secret-provider-response'));
  assert.ok(!JSON.stringify(result).includes('provider.invalid'));
});

test('community translation rejects malformed provider output without exposing the raw response', async () => {
  const result = await translateCommunityPost({
    text: 'Original post',
    targetLanguage: 'en',
    getAiVisionKeys: () => providers,
    callText: async () => ({ text: 'raw provider text', provider: 'gemini' as const, model: 'test-model', attempts: 1 }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'AI_RESPONSE_INVALID');
  assert.ok(!JSON.stringify(result).includes('raw provider text'));
});
