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

test('both methods: agreement auto, filename alone confirms, disagreement chooses', () => {
  assert.equal(classifyBulkPhoto(null, '88579563.jpeg', '88579563').action, 'auto');
  assert.equal(classifyBulkPhoto('88579563', '88579563.jpeg', null).action, 'auto');
  assert.equal(classifyBulkPhoto(null, 'photo.jpg', '88579563').action, 'auto');
  const confirm = classifyBulkPhoto(null, '88579563.jpeg', '');
  assert.equal(confirm.action, 'confirm-filename');
  assert.deepEqual(confirm.options, [{ value: '88579563', source: 'filename' }]);
  const choose = classifyBulkPhoto(null, '99999999.jpeg', '88579563');
  assert.equal(choose.action, 'choose');
  assert.equal(choose.options.length, 2);
  assert.equal(classifyBulkPhoto(null, 'photo.jpg', '').action, 'manual');
});
