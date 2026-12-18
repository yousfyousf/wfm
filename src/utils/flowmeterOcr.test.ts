import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectReadingMultiplier,
  extractFlowmeterReadingsFromOcrText,
  decideFlowmeterReading,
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

test('mechanical x10 gains trailing zero (Youssef 2026-12-18)', () => {
  const c = extractFlowmeterReadingsFromOcrText('0104746 X10 m3');
  assert.equal(c[0].value, 1047460);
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
  assert.equal(extractFlowmeterReadingsFromOcrText('0010474 ×100 m3')[0].value, 1047400);
  assert.equal(extractFlowmeterReadingsFromOcrText('0010474 x100 m3')[0].value, 1047400);
  const withFragment = extractFlowmeterReadingsFromOcrText('TOTAL 10 0104746 X10 m3');
  assert.equal(withFragment[0].value, 1047460);
  assert.ok(!withFragment.some((c) => c.value === 10 || c.value === 100));
});
