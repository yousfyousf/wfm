import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMeterNumberFromOcrText } from './meterOcr';
import { resolveBulkPhotoMeter } from './meterBarcode';

// Raw OCR outputs measured on Youssef's three model photos
// (2026-12-18): file names are the ground-truth meter numbers.
test('SEN01 segmented number under barcode (upside-down strip)', () => {
  assert.equal(extractMeterNumberFromOcrText('8 SENO1T 1085 0003'), '10850003');
  assert.equal(extractMeterNumberFromOcrText('S SENO1 1085 0003'), '10850003');
});

test('HYDRUS vertical number beside barcode', () => {
  assert.equal(
    extractMeterNumberFromOcrText('8857 9563 T T220781504'),
    '88579563'
  );
});

test('QC PASSED sticker number under barcode', () => {
  assert.equal(
    extractMeterNumberFromOcrText('2 114 200972 597 257 2 2 200 250 99014879'),
    '99014879'
  );
});

test('coordinates, dates and short codes are not meter numbers', () => {
  assert.equal(extractMeterNumberFromOcrText('+27.083107,+41.814192 160 S'), '');
  assert.equal(extractMeterNumberFromOcrText('8119 55257 3822 HDMA3822'), '');
  assert.equal(extractMeterNumberFromOcrText('2026/06/10 19:26:57'), '');
  assert.equal(extractMeterNumberFromOcrText(''), '');
  assert.equal(extractMeterNumberFromOcrText(null), '');
});

test('OCR source is labeled and conflicts with file name are flagged', () => {
  assert.deepEqual(resolveBulkPhotoMeter(null, 'photo.jpg', '88579563'),
    { meterNumber: '88579563', source: 'ocr', conflict: false });
  assert.deepEqual(resolveBulkPhotoMeter(null, '88579563.jpeg', '88579563'),
    { meterNumber: '88579563', source: 'ocr', conflict: false });
  assert.deepEqual(resolveBulkPhotoMeter(null, '99999999.jpeg', '88579563'),
    { meterNumber: '88579563', source: 'ocr', conflict: true });
  assert.deepEqual(resolveBulkPhotoMeter('88579563', 'photo.jpg', '88579563'),
    { meterNumber: '88579563', source: 'barcode', conflict: false });
});

import { classifyBulkPhoto } from './meterBarcode';

test('both methods: agreement/high-confidence auto, ask only real ambiguity', () => {
  assert.equal(classifyBulkPhoto(null, '88579563.jpeg', '88579563').action, 'auto');
  assert.equal(classifyBulkPhoto('88579563', '88579563.jpeg', null).action, 'auto');
  assert.equal(classifyBulkPhoto(null, 'photo.jpg', '88579563').action, 'auto');
  // Exact 8-digit file name alone registers automatically — asking
  // per photo was the complaint (2026-12-18 night).
  const byName = classifyBulkPhoto(null, '88579563.jpeg', '');
  assert.equal(byName.action, 'auto');
  assert.deepEqual(byName.options, [{ value: '88579563', source: 'filename' }]);
  // OCR rival candidates containing the file-name number = agreement.
  assert.equal(classifyBulkPhoto(null, '10785052.jpeg', '', ['10785057', '10785052']).action, 'auto');
  // OCR one digit off the file name = digit error, name wins.
  const oneOff = classifyBulkPhoto(null, '10785052.jpeg', '10785057');
  assert.equal(oneOff.action, 'auto');
  assert.equal(oneOff.options[0].value, '10785052');
  // Two sources agree, third differs: agreed value auto.
  assert.equal(classifyBulkPhoto('88579563', '88579563.jpeg', '88579564').options[0].value, '88579563');
  // OCR differing from filename by 2+ digits flags mismatch and asks user to pick.
  const named = classifyBulkPhoto(null, '99999999.jpeg', '88579563');
  assert.equal(named.action, 'choose');
  assert.deepEqual(named.options.map((o) => o.value), ['99999999', '88579563']);
  // Barcode disagreeing with filename flags mismatch and asks user to pick.
  const bcMismatch = classifyBulkPhoto('11111111', '99999999.jpeg', null);
  assert.equal(bcMismatch.action, 'choose');
  assert.deepEqual(bcMismatch.options.map((o) => o.value), ['11111111', '99999999']);
  // Barcode+OCR agreeing against the name overrides it.
  assert.equal(classifyBulkPhoto('88579563', '99999999.jpeg', '88579563').options[0].value, '88579563');
  // No name + barcode vs OCR disagreement still asks.
  assert.equal(classifyBulkPhoto('11111111', 'photo.jpg', '88579563').action, 'choose');
  // Leading-zero meter keeps 8 digits, never asked as invalid.
  assert.equal(classifyBulkPhoto(null, '01234567.jpeg', '').options[0].value, '01234567');
  assert.equal(classifyBulkPhoto(null, 'photo.jpg', '').action, 'manual');
});

test('SEN01 direction: numbers start with 10, reversed strip is corrected', () => {
  assert.equal(extractMeterNumberFromOcrText('SEN01 1085 0003'), '10850003');
  // Upside-down strip read backwards must not yield 5801...:
  assert.equal(extractMeterNumberFromOcrText('SEN01 3000 5801'), '10850003');
  assert.equal(extractMeterNumberFromOcrText('SEN 30005801'), '10850003');
});

test('OCR confusion correction and segment joining', () => {
  assert.equal(extractMeterNumberFromOcrText('8857 95G3'), '88579563');
  assert.equal(extractMeterNumberFromOcrText('108 500 03'), '10850003');
  assert.equal(extractMeterNumberFromOcrText('1 0 8 5 0 0 0 3'), '10850003');
  assert.equal(extractMeterNumberFromOcrText('9901-4879'), '99014879');
  assert.equal(extractMeterNumberFromOcrText('meter 8857956B'), '88579568');
});

test('weak joins are not accepted as a meter number', () => {
  assert.equal(extractMeterNumberFromOcrText('8119 55257'), '');
  assert.equal(extractMeterNumberFromOcrText('11111111'), '');
  assert.equal(extractMeterNumberFromOcrText('27.083107 41.814192'), '');
});

import { extractGpsFromOcrText } from './meterOcr';

test('GPS stamp parsing from any corner format', () => {
  assert.deepEqual(extractGpsFromOcrText('27,1327N 41,1424E'), { lat: 27.1327, lng: 41.1424 });
  assert.deepEqual(extractGpsFromOcrText('10:56:05 2026/06/10 27.1327, 41.1424 172 S'), { lat: 27.1327, lng: 41.1424 });
  assert.equal(extractGpsFromOcrText('2019-24 SEN01 1078 5052'), null);
  assert.equal(extractGpsFromOcrText('10:56:05'), null);
  // Stamp printed lng first: corrected into Saudi and flagged.
  assert.deepEqual(extractGpsFromOcrText('41.1424, 27.1327'), { lat: 27.1327, lng: 41.1424, corrected: true });
});

test('confirmed photo identity: same bytes same hash, different bytes differ', async () => {
  const { blobContentHash } = await import('./meterBarcode');
  const a = await blobContentHash(new Blob(['meter-photo-bytes']));
  const b = await blobContentHash(new Blob(['meter-photo-bytes']));
  const c = await blobContentHash(new Blob(['other-photo-bytes!']));
  assert.equal(a, b);
  assert.notEqual(a, c);
  const fs = await import('node:fs');
  const bulk = fs.readFileSync('src/utils/meterBulkJob.ts', 'utf-8');
  assert.ok(bulk.includes('CONFIRMATIONS_KEY'), 'permanent confirmations store');
  assert.ok(bulk.includes('confirmedReused'), 're-upload registers without asking');
  const view = fs.readFileSync('src/components/MeterSearchView.tsx', 'utf-8');
  assert.ok(view.includes('saveMeterConfirmation(current.blobHash'), 'resolving saves confirmation permanently');
});

test('meter number is exactly 8 digits in every path', async () => {
  const { isValidMeterNumber, classifyBulkPhoto: classify } = await import('./meterBarcode');
  assert.equal(isValidMeterNumber('10850003'), true);
  assert.equal(isValidMeterNumber('1085003'), false);
  assert.equal(isValidMeterNumber('108500033'), false);
  assert.equal(classify('1234567', 'photo.jpg', null).action, 'manual');
  assert.equal(classify(null, 'photo.jpg', '123456789').action, 'manual');
  assert.equal(classify(null, '10850003.jpeg', '123').action, 'auto');
});
