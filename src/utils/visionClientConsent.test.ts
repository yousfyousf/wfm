import test from 'node:test';
import assert from 'node:assert/strict';
import { readFlowmeterWithGemini, readMeterWithGemini } from './geminiVisionClient';
import { extractFlowmeterReadingFromImage } from './flowmeterVisionClient';

test('vision clients refuse cloud OCR before network access unless this photo is approved', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls++;
    throw new Error('unexpected network call');
  }) as typeof fetch;
  try {
    const image = new Blob(['synthetic image bytes'], { type: 'image/jpeg' });
    assert.equal(await readMeterWithGemini(image), null);
    assert.equal(await readFlowmeterWithGemini(image), null);
    const response = await extractFlowmeterReadingFromImage({ imageDataUrl: 'data:image/jpeg;base64,AAAA' });
    assert.equal(response.ok, false);
    assert.equal(response.errorCode, 'CLOUD_OCR_CONSENT_REQUIRED');
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
