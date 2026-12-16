import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeFirstPage } from './feedMerge';

type P = { id: string; isPinned?: boolean; text?: string };
const ids = (list: P[]) => list.map((p) => p.id);

test('mergeFirstPage prepends new, updates edited, drops deleted, keeps older pages', () => {
  const current: P[] = [
    { id: 'pin', isPinned: true },
    { id: 'a', text: 'old' },
    { id: 'b' },
    { id: 'c' },
    { id: 'd' },
    { id: 'e' },
  ];
  const fresh: P[] = [
    { id: 'pin', isPinned: true },
    { id: 'new1' },
    { id: 'a', text: 'edited' },
    { id: 'c' },
  ];
  const merged = mergeFirstPage(current, fresh);
  assert.deepEqual(ids(merged), ['pin', 'new1', 'a', 'c', 'd', 'e']);
  assert.equal(merged.find((p) => p.id === 'a')?.text, 'edited');
});

test('mergeFirstPage handles empty current and empty fresh page', () => {
  assert.deepEqual(ids(mergeFirstPage([], [{ id: 'x' }])), ['x']);
  assert.deepEqual(ids(mergeFirstPage([{ id: 'x' }], [])), ['x']);
});
