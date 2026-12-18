import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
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
