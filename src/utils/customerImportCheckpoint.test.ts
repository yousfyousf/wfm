import test from 'node:test';
import assert from 'node:assert/strict';
import { CustomerImportCheckpoint, type CheckpointStorage } from './customerImportCheckpoint';
import { importWorkerCount } from './excelImportPool';

function fakeStorage(): CheckpointStorage & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    save: async (k, v) => { map.set(k, v); },
    load: async (k) => (map.has(k) ? (map.get(k) as never) : null),
    remove: async (k) => { map.delete(k); },
    keys: async () => [...map.keys()],
  };
}

const snap = (i: number) => ({ label: `f${i}.xlsx`, executionDate: null, headers: [], records: [] }) as never;

test('63-file import interrupted after 10 resumes only the remaining 53, never redoes finished', async () => {
  const storage = fakeStorage();
  const files = Array.from({ length: 63 }, (_, i) => ({ name: `f${i}.xlsx` }) as File);
  const cp = new CustomerImportCheckpoint(storage);
  await cp.begin(files);
  // Simulate interruption: 10 files finish (out of order, parallel).
  for (const i of [3, 0, 7, 1, 9, 2, 5, 8, 4, 6]) await cp.markDone(i, snap(i));
  // "Reload": a fresh load must exclude exactly those 10.
  const resumed = await CustomerImportCheckpoint.load(storage);
  assert.ok(resumed);
  assert.equal(resumed.total, 63);
  assert.equal(resumed.done.size, 10);
  assert.equal(resumed.remaining.length, 53);
  assert.ok(resumed.remaining.every(({ index }) => index >= 10), 'finished files never re-parsed');
  assert.deepEqual([...resumed.done.keys()].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // Per-file keys: one small meta + files once + one key per done file.
  const keys = [...storage.map.keys()];
  assert.equal(keys.filter((k) => k.includes('_done_')).length, 10);
  // Finish the rest, clear, nothing resumable remains.
  const cp2 = new CustomerImportCheckpoint(storage);
  await cp2.begin(files, resumed.done);
  for (const { index } of resumed.remaining) await cp2.markDone(index, snap(index));
  assert.equal(await CustomerImportCheckpoint.load(storage), null, 'all done = nothing to resume');
  await cp2.clear();
  assert.equal(storage.map.size, 0);
});

test('import parallelism scales with cores and memory, UI headroom kept', () => {
  assert.equal(importWorkerCount(20, 64), 16);
  assert.equal(importWorkerCount(20, 8), 8);
  assert.equal(importWorkerCount(8, 4), 4);
  assert.equal(importWorkerCount(4, undefined), 2);
  assert.equal(importWorkerCount(2, 2), 2);
  assert.equal(importWorkerCount(1, undefined), 2);
});
