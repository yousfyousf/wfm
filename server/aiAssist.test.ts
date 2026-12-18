import test from 'node:test';
import assert from 'node:assert/strict';
import { aiMapColumns, aiSummarize, testAiVisionKeys } from './aiAssist.js';

const keys = () => [{ id: 'k1', provider: 'gemini' as const, apiKey: 'secret-abcd', label: 'مفتاحي' }];

test('aiMapColumns validates AI mapping (allowed fields, in-range, unique)', async () => {
  const res = await aiMapColumns({
    headers: ['كود', 'الساعة', 'الاسم', 'حاجة'],
    samples: [['123', '10850003', 'أحمد', 'x']],
    getAiVisionKeys: keys,
    callText: async () => ({ text: JSON.stringify({ mapping: { accountId: 0, meterId: 1, customerName: 2, evil: 3, mobile: 99, district: 1 } }), provider: 'gemini' as const, model: 'm', attempts: 1 }),
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.mapping, { accountId: 0, meterId: 1, customerName: 2 });
});

test('aiSummarize returns Arabic summary, never invents on failure', async () => {
  const ok = await aiSummarize({
    title: 'ملخص', stats: { total: 6440, waterActive: 2960 }, getAiVisionKeys: keys,
    callText: async () => ({ text: JSON.stringify({ summary: 'إجمالي 6440 ونشط مياه 2960.' }), provider: 'gemini' as const, model: 'm', attempts: 1 }),
  });
  assert.equal(ok.ok, true);
  assert.match(ok.summary || '', /6440/);
  const bad = await aiSummarize({
    stats: { total: 1 }, getAiVisionKeys: () => [],
    callText: async () => { throw new Error('no keys'); },
  });
  assert.equal(bad.ok, false);
});

test('testAiVisionKeys proves each key without exposing it', async () => {
  const res = await testAiVisionKeys({
    imageDataUrl: 'data:image/png;base64,AAAA', expected: '12345678', getAiVisionKeys: keys,
    extract: async () => ({ ok: true, statusCode: 200, extraction: { meterNumber: '12345678', latitude: null, longitude: null, isClear: true, confidence: 1, warningAr: '' } }),
  });
  assert.equal(res.ok, true);
  assert.equal(res.results?.[0].ok, true);
  assert.equal(res.results?.[0].last4, 'abcd');
  assert.ok(!JSON.stringify(res).includes('secret'));
  const none = await testAiVisionKeys({ imageDataUrl: 'x', expected: '12345678', getAiVisionKeys: () => [] });
  assert.equal(none.ok, false);
  assert.match(none.error || '', /المدمج/);
});
