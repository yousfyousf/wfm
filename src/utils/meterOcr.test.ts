import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMeterCandidatesFromOcrText, extractMeterNumberFromOcrText,
  reconcileMeterOcrSources, runMeterOcrComparators,
  type MeterOcrResult,
} from './meterOcr';
import { meterNumberFromFileName, resolveBulkPhotoMeter } from './meterBarcode';

// Raw OCR outputs measured on Youssef's three model photos
// (2026-12-18): file names are the ground-truth meter numbers.
test('SEN01 segmented number under barcode (upside-down strip)', () => {
  assert.equal(extractMeterNumberFromOcrText('8 SENO1T 1085 0003'), '10850003');
  assert.equal(extractMeterNumberFromOcrText('S SENO1 1085 0003'), '10850003');
});

test('SEN01 model label is excluded while the full 8-digit serial is preserved', () => {
  assert.equal(extractMeterNumberFromOcrText('SEN01 3150 9138'), '31509138');
  assert.equal(extractMeterNumberFromOcrText('8 SEN01 1078 5052'), '10785052');
  assert.equal(meterNumberFromFileName('31509138.jpeg'), '31509138');
  assert.equal(meterNumberFromFileName('10785052.jpeg'), '10785052');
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

test('WADDAD 280W-R model text is not joined to the QC PASSED serial', () => {
  assert.equal(extractMeterNumberFromOcrText('WADDAD 280W-R QC PASSED 9825 0649'), '98250649');
});

test('coordinates, dates and short codes are not meter numbers', () => {
  assert.equal(extractMeterNumberFromOcrText('+27.083107,+41.814192 160 S'), '');
  assert.equal(extractMeterNumberFromOcrText('8119 55257 3822 HDMA3822'), '');
  assert.equal(extractMeterNumberFromOcrText('2026/06/10 19:26:57'), '');
  assert.equal(extractMeterNumberFromOcrText(''), '');
  assert.equal(extractMeterNumberFromOcrText(null), '');
});

test('GPS lines with dropped decimal punctuation never become meter candidates', () => {
  assert.deepEqual(extractMeterCandidatesFromOcrText('+27083107+41814192'), []);
  assert.deepEqual(extractMeterCandidatesFromOcrText('GPS +27083107+41814192'), []);
  assert.deepEqual(extractMeterCandidatesFromOcrText('+27083107\n+41814192'), []);
  assert.deepEqual(extractMeterCandidatesFromOcrText('+27.083107,+41.814192'), []);
  // A separate meter token on the same OCR line is retained after the
  // GPS substring is masked, rather than discarding all line content.
  assert.equal(extractMeterNumberFromOcrText('88579563 +27083107+41814192'), '88579563');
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

test('bulk registration requires all available number sources to agree', () => {
  assert.equal(classifyBulkPhoto(null, '88579563.jpeg', '88579563').action, 'auto');
  assert.equal(classifyBulkPhoto('88579563', '88579563.jpeg', null).action, 'auto');
  assert.equal(classifyBulkPhoto('88579563', 'photo.jpg', '88579563').action, 'auto');
  // A filename by itself is not proof that its number appears in the photo.
  const byName = classifyBulkPhoto(null, '88579563.jpeg', '');
  assert.equal(byName.action, 'confirm-filename');
  assert.deepEqual(byName.options, [{ value: '88579563', source: 'filename' }]);
  // A single OCR result is presented for confirmation, not treated as proof.
  assert.equal(classifyBulkPhoto(null, 'photo.jpg', '88579563').action, 'manual');
  // Rival OCR candidates or even a one-digit mismatch are never resolved by guessing.
  assert.equal(classifyBulkPhoto(null, '10785052.jpeg', '', ['10785057', '10785052']).action, 'choose');
  const oneOff = classifyBulkPhoto(null, '10785052.jpeg', '10785057');
  assert.equal(oneOff.action, 'choose');
  // Two agreeing sources do not override a conflicting third source.
  assert.equal(classifyBulkPhoto('88579563', '88579563.jpeg', '88579564').action, 'choose');
  const named = classifyBulkPhoto(null, '99999999.jpeg', '88579563');
  assert.equal(named.action, 'choose');
  assert.deepEqual(named.options.map((o) => o.value), ['88579563', '99999999']);
  // Barcode disagreeing with filename flags mismatch and asks user to pick.
  const bcMismatch = classifyBulkPhoto('11111111', '99999999.jpeg', null);
  assert.equal(bcMismatch.action, 'choose');
  assert.deepEqual(bcMismatch.options.map((o) => o.value), ['11111111', '99999999']);
  // Barcode+OCR agreeing against the name is still conflicting evidence.
  assert.equal(classifyBulkPhoto('88579563', '99999999.jpeg', '88579563').action, 'choose');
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

test('GPS parser accepts explicit plus signs and punctuation-loss stamps', () => {
  assert.deepEqual(extractGpsFromOcrText('+27.083107,+41.814192'), { lat: 27.083107, lng: 41.814192 });
  assert.deepEqual(extractGpsFromOcrText('+27083107+41814192'), { lat: 27.083107, lng: 41.814192 });
  assert.deepEqual(extractGpsFromOcrText('+27083107\n+41814192'), { lat: 27.083107, lng: 41.814192 });
  assert.equal(extractGpsFromOcrText('+99999999+88888888'), null);
});

test('GPS parser supports degrees/minutes/seconds and Arabic digits', () => {
  const lat = 27 + 8 / 60 + 47.281 / 3600;
  const lng = 41 + 7 / 60 + 40.429 / 3600;
  assert.deepEqual(
    extractGpsFromOcrText(`27° 8' 47.281\" N, 41° 7' 40.429\" E`),
    { lat, lng },
  );
  assert.deepEqual(
    extractGpsFromOcrText('٢٧° ٨′ ٤٧٫٢٨١″ N ٤١° ٧′ ٤٠٫٤٢٩″ E'),
    { lat, lng },
  );
  assert.equal(extractGpsFromOcrText(`27° 68' 47.281\" N, 41° 7' 40.429\" E`), null);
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
  assert.equal(classify(null, '10850003.jpeg', '123').action, 'confirm-filename');
});

test('local and cloud agreement is explicit and returns the shared serial', () => {
  const result = reconcileMeterOcrSources(
    { number: '88579563', hasMeterSignal: true },
    { meterNumber: '88579563', latitude: null, longitude: null, isClear: true, confidence: 0.96 },
  );
  assert.equal(result.number, '88579563');
  assert.equal(result.comparison?.outcome, 'agree');
  assert.deepEqual(result.comparison?.localCandidates, ['88579563']);
  assert.equal(result.comparison?.cloudCandidate, '88579563');
});

test('a local/cloud conflict is surfaced as candidates and never auto-selected', () => {
  const result = reconcileMeterOcrSources(
    { number: '88579563', hasMeterSignal: true },
    { meterNumber: '88579564', latitude: null, longitude: null, isClear: true, confidence: 0.99 },
  );
  assert.equal(result.number, '');
  assert.deepEqual(result.candidates, ['88579563', '88579564']);
  assert.equal(result.comparison?.outcome, 'conflict');
});

test('a clear cloud-only read remains available when local OCR has no result', () => {
  const result = reconcileMeterOcrSources(
    { number: '', hasMeterSignal: false },
    { meterNumber: '10785052', latitude: 27.1, longitude: 41.2, isClear: true, confidence: 0.9 },
  );
  assert.equal(result.number, '10785052');
  assert.equal(result.comparison?.outcome, 'cloud-only');
  assert.deepEqual(result.gps, { lat: 27.1, lng: 41.2 });
});

test('multiple local alternatives are labeled ambiguous when cloud OCR is unavailable', () => {
  const result = reconcileMeterOcrSources(
    { number: '', hasMeterSignal: true, candidates: ['10785052', '10785057'] },
    null,
  );
  assert.equal(result.number, '');
  assert.equal(result.comparison?.outcome, 'local-ambiguous');
  assert.deepEqual(result.candidates, ['10785052', '10785057']);
});

test('uncertain local candidates remain unresolved even when a weak cloud guess matches', () => {
  const result = reconcileMeterOcrSources(
    { number: '', hasMeterSignal: true, candidates: ['10785052', '10785057'] },
    { meterNumber: '10785052', latitude: null, longitude: null, isClear: false, confidence: 0.55 },
  );
  assert.equal(result.number, '');
  assert.deepEqual(result.candidates, ['10785052', '10785057']);
  assert.equal(result.comparison?.outcome, 'conflict');
});

test('parallel OCR orchestration starts both injected readers before either resolves', async () => {
  const started: string[] = [];
  let resolveLocal!: (value: MeterOcrResult) => void;
  let resolveCloud!: (value: {
    meterNumber: string | null; latitude: number | null; longitude: number | null;
    isClear: boolean; confidence: number;
  }) => void;
  const local = new Promise<MeterOcrResult>((resolve) => { resolveLocal = resolve; });
  const cloud = new Promise<{
    meterNumber: string | null; latitude: number | null; longitude: number | null;
    isClear: boolean; confidence: number;
  }>((resolve) => { resolveCloud = resolve; });
  const pending = runMeterOcrComparators(
    new Blob(['mock image bytes'], { type: 'image/jpeg' }),
    async () => { started.push('local'); return local; },
    async () => { started.push('cloud'); return cloud; },
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(started, ['local', 'cloud']);
  resolveLocal({ number: '88579563', hasMeterSignal: true });
  resolveCloud({ meterNumber: '88579563', latitude: null, longitude: null, isClear: true, confidence: 0.95 });
  const result = await pending;
  assert.equal(result.comparison?.outcome, 'agree');
  assert.equal(result.number, '88579563');
});

test('meter OCR orchestration runs local-only when no cloud reader is explicitly supplied', async () => {
  const started: string[] = [];
  const result = await runMeterOcrComparators(
    new Blob(['synthetic image bytes'], { type: 'image/jpeg' }),
    async () => { started.push('local'); return { number: '88579563', hasMeterSignal: true }; },
  );
  assert.deepEqual(started, ['local']);
  assert.equal(result.number, '88579563');
  assert.equal(result.comparison?.outcome, 'local-only');
});
