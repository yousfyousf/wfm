import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectReadingMultiplier,
  extractFlowmeterReadingsFromOcrText,
  decideFlowmeterReading,
  reconcileFlowmeterReadingSources,
} from './flowmeterOcr';

test('reading with m3 unit wins', () => {
  const c = extractFlowmeterReadingsFromOcrText('TOTAL 123456.7 M3 FLOW 12.4');
  assert.equal(c[0].value, 123456.7);
  assert.ok(c[0].score >= 92);
});

test('dates times coords percent and meter number rejected', () => {
  const c = extractFlowmeterReadingsFromOcrText(
    '2026/06/10 10:56:05 27.1327 41.1424 85% 10785052'
  );
  assert.equal(c.length, 0);
});

test('reading below before rejected, plausible above boosted', () => {
  const c = extractFlowmeterReadingsFromOcrText('99900.5 100250.5', 100000);
  assert.deepEqual(c.map((x) => x.value), [100250.5]);
});

test('decide: repeated value fills, rivals do not', () => {
  const votes = new Map([
    [100250.5, { count: 3, best: 80 }],
    [100259.5, { count: 1, best: 80 }],
  ]);
  assert.equal(decideFlowmeterReading(votes).value, 100250.5);
  const rival = new Map([
    [100250.5, { count: 2, best: 80 }],
    [100259.5, { count: 2, best: 80 }],
  ]);
  assert.equal(decideFlowmeterReading(rival).value, null);
  assert.equal(decideFlowmeterReading(new Map()).value, null);
});

test('mechanical flowmeter x10 marking applies across model variants', () => {
  for (const text of [
    'R100HV 0104746 X10 m3',
    'Mechanical Model B 0104746 X10 m3',
  ]) {
    const c = extractFlowmeterReadingsFromOcrText(text);
    assert.equal(c[0].value, 1047460, text);
  }
});

test('instantaneous flow rate is never the total', () => {
  const c = extractFlowmeterReadingsFromOcrText('66.7 m3/h 2765043 m3');
  assert.equal(c[0].value, 2765043);
  assert.ok(!c.some((x) => x.value === 66.7));
  const abb = extractFlowmeterReadingsFromOcrText('ABB 0.00 480084');
  assert.equal(abb[0].value, 480084);
});

test('seven-segment decimal restored (Siemens 0034344.9)', () => {
  const c = extractFlowmeterReadingsFromOcrText('00343449');
  assert.equal(c[0].value, 34344.9);
});

test('audit 2.0.77: x100 multiplier, lowercase x, and lone 10 never outranks a real reading', () => {
  assert.equal(detectReadingMultiplier('0104746 ×100'), 100);
  assert.equal(detectReadingMultiplier('0104746 x10'), 10);
  assert.equal(extractFlowmeterReadingsFromOcrText('0104746 X10')[0].value, 1047460);
  assert.equal(extractFlowmeterReadingsFromOcrText('R100HV 0104746 X10')[0].value, 1047460);
  assert.equal(extractFlowmeterReadingsFromOcrText('0010474 ×100 m3')[0].value, 1047400);
  assert.equal(extractFlowmeterReadingsFromOcrText('0010474 x100 m3')[0].value, 1047400);
  const withFragment = extractFlowmeterReadingsFromOcrText('TOTAL 10 0104746 X10 m3');
  assert.equal(withFragment[0].value, 1047460);
  assert.ok(!withFragment.some((c) => c.value === 10 || c.value === 100));
});

test('sample regression: Badger M5000 red-box total 11257.0 m3', () => {
  const c = extractFlowmeterReadingsFromOcrText('00 11257.0 m3');
  assert.equal(c[0].value, 11257);
});

test('sample regression: Siemens SITRANS red-box total 0032768.0 m3', () => {
  const c = extractFlowmeterReadingsFromOcrText('0032768.0 m3');
  assert.equal(c[0].value, 32768);
});

test('sample regression: MAG 8000 uses cumulative m3 and rejects the 77.7 m3/h rate', () => {
  const c = extractFlowmeterReadingsFromOcrText('Q 77.7 m3/h SUM+ 2758170 m3');
  assert.equal(c[0].value, 2758170);
  assert.ok(!c.some((candidate) => candidate.value === 77.7));
});

test('sample regression: mechanical total 0054645 m3 is recorded as shown, without x10', () => {
  const c = extractFlowmeterReadingsFromOcrText('0054645 m3');
  assert.equal(c[0].value, 54645);
  assert.equal(detectReadingMultiplier('0054645 m3'), 1);
});

test('sample regression: confirmed R100HV reading 4873 with attached X10m³ records 48730', () => {
  const text = 'R100HV 4873 X10m³';
  assert.equal(detectReadingMultiplier(text), 10);
  assert.equal(extractFlowmeterReadingsFromOcrText(text)[0].value, 48730);
});

test('X10m applies without superscript 3; model name alone or uncertain OCR does not imply x10', () => {
  assert.equal(detectReadingMultiplier('R100HV 4873 X10m'), 10);
  assert.equal(extractFlowmeterReadingsFromOcrText('R100HV 4873 X10m')[0].value, 48730);

  const unmarked = extractFlowmeterReadingsFromOcrText('R100HV 4873');
  assert.equal(detectReadingMultiplier('R100HV 4873'), 1);
  assert.ok(unmarked.some((candidate) => candidate.value === 4873));
  assert.ok(!unmarked.some((candidate) => candidate.value === 48730));

  const uncertainMark = extractFlowmeterReadingsFromOcrText('Mechanical 4873 X1O m3');
  assert.equal(detectReadingMultiplier('Mechanical 4873 X1O m3'), 1);
  assert.ok(uncertainMark.some((candidate) => candidate.value === 4873));
  assert.ok(!uncertainMark.some((candidate) => candidate.value === 48730));
});

test('a clear X10 marking is multiplied regardless of model text', () => {
  for (const text of ['Mechanical Model A 4873 X10m³', 'Mechanical Model B 4873 X10m³', '4873 X10m³']) {
    assert.equal(detectReadingMultiplier(text), 10, text);
    assert.ok(
      extractFlowmeterReadingsFromOcrText(text).some((candidate) => candidate.value === 48730),
      text
    );
    assert.ok(
      !extractFlowmeterReadingsFromOcrText(text).some((candidate) => candidate.value === 4873),
      text
    );
  }
});

test('conflicting R100HV OCR reads 64873 and 4873 with X10m remain candidates, never an invented winner', () => {
  const parsed = extractFlowmeterReadingsFromOcrText('R100HV 64873 4873 X10m');
  assert.ok(parsed.some((candidate) => candidate.value === 648730));
  assert.ok(parsed.some((candidate) => candidate.value === 48730));

  const localVotes = new Map([
    [648730, { count: 2, best: 80 }],
    [48730, { count: 2, best: 80 }],
  ]);
  const loneGemini = reconcileFlowmeterReadingSources(localVotes, [
    { value: 48730, confident: true },
  ]);
  assert.equal(loneGemini.value, null);
  assert.ok(loneGemini.candidates.includes(648730));
  assert.ok(loneGemini.candidates.includes(48730));

  const slightMajority = new Map([
    [48730, { count: 3, best: 80 }],
    [648730, { count: 2, best: 80 }],
  ]);
  assert.equal(reconcileFlowmeterReadingSources(slightMajority, []).value, null);

  const withoutLocalRead = reconcileFlowmeterReadingSources(new Map(), [
    { value: 48730, confident: true },
  ]);
  assert.equal(withoutLocalRead.value, null);
  assert.deepEqual(
    reconcileFlowmeterReadingSources(new Map(), [
      { value: 48730, confident: true },
      { value: 48730, confident: true },
    ]).value,
    48730
  );
});

test('a vision answer contradicting a decisive local read cancels auto-fill', () => {
  const local = new Map([[48730, { count: 3, best: 95 }]]);
  const result = reconcileFlowmeterReadingSources(local, [
    { value: 648730, confident: true },
  ]);
  assert.equal(result.value, null);
  assert.deepEqual(result.candidates, [48730, 648730]);
});
