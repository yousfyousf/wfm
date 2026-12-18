import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMeterFromImageServer, parseMeterVisionJson } from './meterVision';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('parseMeterVisionJson accepts exactly 8 digits and Saudi GPS only', () => {
  const ok = parseMeterVisionJson(
    JSON.stringify({
      meterNumber: '1078 5052',
      latitude: 27.5,
      longitude: 41.7,
      isClear: true,
      confidence: 0.97,
      warningAr: '',
    })
  );
  assert.equal(ok.meterNumber, '10785052');
  assert.equal(ok.latitude, 27.5);
  assert.equal(ok.isClear, true);

  const bad = parseMeterVisionJson(
    JSON.stringify({
      meterNumber: '1234567',
      latitude: 41.7,
      longitude: 27.5,
      isClear: true,
      confidence: 0.9,
      warningAr: '',
    })
  );
  assert.equal(bad.meterNumber, null);
  assert.equal(bad.latitude, null);
  assert.equal(bad.isClear, false);
  assert.equal(parseMeterVisionJson('not json').meterNumber, null);
});

test('extractMeterFromImageServer without a key fails closed with Arabic guidance', async () => {
  const res = await extractMeterFromImageServer({
    imageDataUrl: TINY_PNG_DATA_URL,
    getGeminiKey: () => '',
  });
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'MISSING_GEMINI_API_KEY');
  assert.match(res.error || '', /الداشبورد/);
});

test('extractMeterFromImageServer uses the injected key and parses the reply', async () => {
  let seenKey = '';
  const res = await extractMeterFromImageServer({
    imageDataUrl: TINY_PNG_DATA_URL,
    getGeminiKey: () => 'test-key-not-real',
    createAiClient: (apiKey) => {
      seenKey = apiKey;
      return {
        models: {
          generateContent: async () => ({
            text: JSON.stringify({
              meterNumber: '00129370',
              latitude: null,
              longitude: null,
              isClear: true,
              confidence: 0.99,
              warningAr: '',
            }),
          }),
        },
      };
    },
  });
  assert.equal(seenKey, 'test-key-not-real');
  assert.equal(res.ok, true);
  assert.equal(res.extraction?.meterNumber, '00129370');
});
