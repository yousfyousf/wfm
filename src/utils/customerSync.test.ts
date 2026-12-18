import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffSyncRecords, mergeSyncedCustomerRecords } from './customerSync';

test('sync uploads only changed records and reports deletions', () => {
  const records = [{ key: 'a', v: 1 }, { key: 'b', v: 2 }];
  const first = diffSyncRecords(records, {});
  assert.equal(first.changed.length, 2);
  const second = diffSyncRecords([{ key: 'a', v: 1 }, { key: 'b', v: 3 }], first.hashes);
  assert.deepEqual(second.changed.map((r) => r.key), ['b']);
  const third = diffSyncRecords([{ key: 'a', v: 1 }], second.hashes);
  assert.deepEqual(third.deletedKeys, ['b']);
});

test('data-saver diff defers photos; merge keeps local photos', () => {
  const withPhoto = [{ key: 'a', v: 1, photos: { meter: 'data:x' } }];
  const diff = diffSyncRecords(withPhoto, {}, false);
  assert.equal((diff.changed[0] as any).photos, undefined);
  const merged = mergeSyncedCustomerRecords(withPhoto as any, [{ key: 'a', v: 2 }], []);
  assert.equal((merged[0] as any).v, 2);
  assert.equal((merged[0] as any).photos.meter, 'data:x');
});
