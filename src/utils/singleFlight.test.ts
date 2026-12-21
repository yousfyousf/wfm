import test from 'node:test';
import assert from 'node:assert/strict';
import { createSingleFlightGate } from './singleFlight';

test('single flight skips overlapping work and accepts a new run after completion', async () => {
  const gate = createSingleFlightGate();
  let finish!: () => void;
  let calls = 0;
  const first = gate.run(async () => {
    calls++;
    await new Promise<void>((resolve) => { finish = resolve; });
  });
  assert.equal(await gate.run(async () => { calls++; }), false);
  assert.equal(calls, 1);
  finish();
  assert.equal(await first, true);
  assert.equal(await gate.run(async () => { calls++; }), true);
  assert.equal(calls, 2);
});

test('single flight releases the gate after an error', async () => {
  const gate = createSingleFlightGate();
  await assert.rejects(gate.run(async () => { throw new Error('offline'); }), /offline/);
  assert.equal(await gate.run(async () => {}), true);
});
