import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVlmAnswer, shouldRunLocalVlm, VLM_PROMPTS, vlmReadPhoto } from './vlmOcr';
import { dHashFromPixels, hammingDistanceHex } from './meterBarcode';
import { findMeterConfirmation, type MeterConfirmations } from './meterBulkJob';

test('local vision model runs only with WebGPU and known adequate resources', async () => {
  const strong = { hasWebGpu: true, lowSpecMode: false, memoryGb: 8, cores: 8 };
  assert.equal(shouldRunLocalVlm(strong), true);
  assert.equal(shouldRunLocalVlm({ ...strong, hasWebGpu: false }), false);
  assert.equal(shouldRunLocalVlm({ ...strong, lowSpecMode: true }), false);
  assert.equal(shouldRunLocalVlm({ ...strong, memoryGb: 4 }), false);
  assert.equal(shouldRunLocalVlm({ ...strong, memoryGb: undefined }), false);
  assert.equal(shouldRunLocalVlm({ ...strong, cores: 2 }), false);
  assert.equal(shouldRunLocalVlm({ ...strong, cores: undefined }), false);
  // In Node (no WebGPU), no model or network is loaded.
  assert.equal(await vlmReadPhoto(new Blob(), 'meter'), null);
});

test('VLM meter answer must be exactly 8 digits', () => {
  assert.equal(parseVlmAnswer('meter', '10785052'), '10785052');
  assert.equal(parseVlmAnswer('meter', '1078 5052'), '10785052');
  assert.equal(parseVlmAnswer('meter', 'NONE'), null);
  assert.equal(parseVlmAnswer('meter', '1234567'), null);
  assert.equal(parseVlmAnswer('meter', 'meter 107850521'), null);
});

test('VLM flowmeter answer is a plain positive total', () => {
  assert.equal(parseVlmAnswer('flowmeter', '0012937'), '12937');
  assert.equal(parseVlmAnswer('flowmeter', '138153.79'), '138153.79');
  assert.equal(parseVlmAnswer('flowmeter', 'NONE'), null);
  assert.match(VLM_PROMPTS.flowmeter, /x10 marking on the meter face is clearly visible/);
  assert.match(VLM_PROMPTS.flowmeter, /regardless of the model/);
  assert.match(VLM_PROMPTS.flowmeter, /never infer x10 from the model name alone/);
});

test('VLM GPS answer must be inside Saudi Arabia', () => {
  assert.equal(parseVlmAnswer('gps', '26.8258,41.6210'), '26.8258,41.621');
  assert.equal(parseVlmAnswer('gps', '41.6210,26.8258'), null);
  assert.equal(parseVlmAnswer('gps', 'NONE'), null);
});

test('dHash survives small pixel changes, differs for other images', () => {
  const base = Array.from({ length: 72 }, (_, i) => (i * 37) % 256);
  const noisy = base.map((v, i) => v + (i % 5 === 0 ? 3 : -2));
  const other = Array.from({ length: 72 }, (_, i) => (i * 91 + 40) % 256);
  const h = dHashFromPixels(base);
  assert.equal(h.length, 16);
  assert.ok(hammingDistanceHex(h, dHashFromPixels(noisy)) <= 6);
  assert.ok(hammingDistanceHex(h, dHashFromPixels(other)) > 6);
});

test('confirmation found by phash/name even when bytes changed', () => {
  const confirmations: MeterConfirmations = {
    'old-bytes-hash': {
      meterNumber: '10785052', fileName: 'IMG_1.jpg',
      confirmedAt: '2026-12-18T00:00:00Z', phash: '0123456789abcdef', fileSize: 12345,
    },
  };
  // Recompressed copy: different byte hash, near-identical phash.
  assert.equal(
    findMeterConfirmation(confirmations, { blobHash: 'new-bytes', phash: '0123456789abcdee' })?.meterNumber,
    '10785052',
  );
  assert.equal(
    findMeterConfirmation(confirmations, { fileName: 'IMG_1.jpg', fileSize: 12345 })?.meterNumber,
    '10785052',
  );
  assert.equal(
    findMeterConfirmation(confirmations, { blobHash: 'x', phash: 'ffffffffffffffff' }),
    undefined,
  );
});
