import { BARCODE_ONLY_NATIVE_FORMATS, BARCODE_ONLY_ZXING_FORMATS } from './meterBarcode';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  meterNumberFromFileName,
  normalizeMeterNumber,
  resolveBulkPhotoMeter,
  mergeMeterRegistry,
  matchableRegistryEntries,
  EMPTY_METER_REGISTRY,
  type MeterRegistryEntry,
} from './meterBarcode';

test('file names that are meter numbers are read (Youssef 132-photo batch)', () => {
  assert.equal(meterNumberFromFileName('10603429.jpeg'), '10603429');
  assert.equal(meterNumberFromFileName('31497997.jpeg'), '31497997');
  assert.equal(meterNumberFromFileName('10630407.JPG'), '10630407');
  assert.equal(meterNumberFromFileName('IMG_10630411.jpg'), '10630411');
  assert.equal(meterNumberFromFileName('عداد 10630612.png'), '10630612');
});

test('camera names and junk are not mistaken for meter numbers', () => {
  assert.equal(meterNumberFromFileName('IMG_20261218_093015.jpg'), '');
  assert.equal(meterNumberFromFileName('photo.jpg'), '');
  assert.equal(meterNumberFromFileName('123.jpg'), '');
  assert.equal(meterNumberFromFileName('10603429_2.jpeg'), '10603429');
});

test('barcode wins, filename is fallback, disagreement is flagged', () => {
  assert.deepEqual(resolveBulkPhotoMeter('10603429', '99999999.jpeg'),
    { meterNumber: '10603429', source: 'barcode', conflict: true });
  assert.deepEqual(resolveBulkPhotoMeter('10603429', '10603429.jpeg'),
    { meterNumber: '10603429', source: 'barcode', conflict: false });
  assert.deepEqual(resolveBulkPhotoMeter(null, '10603429.jpeg'),
    { meterNumber: '10603429', source: 'filename', conflict: false });
  assert.deepEqual(resolveBulkPhotoMeter(null, 'photo.jpg'),
    { meterNumber: '', source: null, conflict: false });
});

test('132 filename-numbered photos all resolve without barcode', () => {
  let resolved = 0;
  for (let i = 0; i < 132; i++) {
    const r = resolveBulkPhotoMeter(null, `${10603000 + i}.jpeg`);
    if (r.meterNumber && r.source === 'filename') resolved += 1;
  }
  assert.equal(resolved, 132);
});

const entry = (n: string): MeterRegistryEntry => ({
  meterNumber: n, source: 'filename', photo: 'data:image/jpeg;base64,x',
  fileName: `${n}.jpeg`, registeredAt: '2026-12-18T00:00:00.000Z',
});

test('registry merge keeps first photo, counts duplicates, never overwrites', () => {
  const first = mergeMeterRegistry(EMPTY_METER_REGISTRY, [entry('10603429'), entry('31497997')]);
  assert.equal(first.added, 2);
  const second = mergeMeterRegistry(first.state, [entry('10603429'), entry('10630407')]);
  assert.equal(second.added, 1);
  assert.equal(second.duplicates, 1);
  assert.equal(second.state.entries.length, 3);
});

test('matching with customers is optional and counts only unmatched entries', () => {
  const entries = [entry('10603429'), entry('31497997'), { ...entry('10630407'), matchedCustomerKey: 'k1' }];
  const matchable = matchableRegistryEntries(entries, ['010603429', '10630407', '']);
  assert.deepEqual(matchable.map((e) => e.meterNumber), ['10603429']);
});

test('normalize strips leading zeros and non-digits', () => {
  assert.equal(normalizeMeterNumber(' 0106-03429 '), '10603429');
  assert.equal(normalizeMeterNumber(null), '');
});

test('audit 17:13 barcode only — no QR format in native or ZXing lists', () => {
  assert.ok(!BARCODE_ONLY_NATIVE_FORMATS.some((f) => f.includes('qr')));
  assert.ok(!BARCODE_ONLY_ZXING_FORMATS.some((f) => f.includes('QR')));
  assert.ok(BARCODE_ONLY_ZXING_FORMATS.includes('CODE_128'));
});
