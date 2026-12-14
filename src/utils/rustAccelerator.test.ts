import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attachRustWasmExports,
  calculateDurationMinutesFast,
  fnv1a64Hex,
  isRustWasmActive,
  summarizeDelayBatchFast,
} from './rustAccelerator';

test('calculateDurationMinutesFast handles same-day, overnight wraparound, and invalid strings', () => {
  assert.equal(calculateDurationMinutesFast('10:05', '10:20'), 15);
  assert.equal(calculateDurationMinutesFast('23:45', '00:15'), 30);
  assert.equal(calculateDurationMinutesFast('25:00', '00:15'), -1);
  assert.equal(calculateDurationMinutesFast('bad', '12:00'), -1);
});

test('summarizeDelayBatchFast computes SLA metrics accurately', () => {
  const summary = summarizeDelayBatchFast([5, 12, 35, 0, 18, -3], 15);
  assert.equal(summary.count, 5);
  assert.equal(summary.totalMinutes, 70);
  assert.equal(summary.averageMinutes, 14);
  assert.equal(summary.maxMinutes, 35);
  assert.equal(summary.delayedOverSlaCount, 2);
});

test('fnv1a64Hex matches Rust core test vector exactly', () => {
  assert.equal(fnv1a64Hex('WO-2026-99'), 'd4f1ff5665d4a609');
  assert.notEqual(fnv1a64Hex('WO-2026-99'), fnv1a64Hex('WO-2026-100'));
});

test('optional WASM bridge activates and cleans up safely', () => {
  assert.equal(isRustWasmActive(), false);
  attachRustWasmExports({
    wfm_calculate_duration_minutes: (sh, sm, eh, em) => (eh * 60 + em) - (sh * 60 + sm) + 999,
  });
  assert.equal(isRustWasmActive(), true);
  assert.equal(calculateDurationMinutesFast('10:00', '10:05'), 1004);
  attachRustWasmExports(null);
  assert.equal(isRustWasmActive(), false);
});
