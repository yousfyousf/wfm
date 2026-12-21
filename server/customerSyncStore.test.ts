import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomerSyncRepository } from './customerSyncStore.js';

const clone = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as unknown;

function createVersionedAdapter() {
  let row: { payload: unknown; version: number } | null = null;
  const stats = { versionChecks: 0, payloadReads: 0, writes: 0, conflicts: 0 };
  const adapter = {
    async loadCollectionIfChanged(_collection: string, knownVersion: string | null | undefined) {
      stats.versionChecks += 1;
      const version = row ? String(row.version) : null;
      if (knownVersion !== undefined && knownVersion === version) {
        return { changed: false, version };
      }
      stats.payloadReads += 1;
      return { changed: true, version, payload: row ? clone(row.payload) : null };
    },
    async loadCollection() {
      stats.payloadReads += 1;
      return row ? clone(row.payload) : null;
    },
    async save(_collection: string, data: unknown) {
      stats.writes += 1;
      row = { payload: clone(data), version: (row?.version ?? 0) + 1 };
      return String(row.version);
    },
    async saveIfVersion(_collection: string, data: unknown, expectedVersion: string | null) {
      const currentVersion = row ? String(row.version) : null;
      if (currentVersion !== expectedVersion) {
        stats.conflicts += 1;
        return { saved: false, version: null };
      }
      stats.writes += 1;
      row = { payload: clone(data), version: (row?.version ?? 0) + 1 };
      return { saved: true, version: String(row.version) };
    },
  };
  return { adapter, stats, getRow: () => row };
}

test('customerSync CAS re-applies concurrent deltas, preserves fields and tombstones, and survives restart', async () => {
  const { adapter, stats, getRow } = createVersionedAdapter();
  const seed = createCustomerSyncRepository({ adapter });
  await seed.applyBatch([
    { key: 'customer-1', name: 'سالم', neighborhood: 'الروضة' },
    { key: 'customer-delete', name: 'سيُحذف' },
  ], []);

  const left = createCustomerSyncRepository({ adapter });
  const right = createCustomerSyncRepository({ adapter });
  await Promise.all([left.loadCurrent(), right.loadCurrent()]);
  const leftBase = await left.loadCurrent();
  const rightBase = await right.loadCurrent();

  await Promise.all([
    left.applyBatch([
      { key: 'customer-1', phone: '0500000001' },
      { key: 'created-left', name: 'إضافة يسار' },
      { key: 'changed-before-delete', value: 'تحديث متزامن' },
    ], []),
    right.applyBatch([
      { key: 'customer-1', street: 'شارع النيل' },
      { key: 'created-right', name: 'إضافة يمين' },
    ], ['customer-delete']),
  ]);

  const merged = await left.loadCurrent();
  assert.equal(merged.entries['customer-1'].record.name, 'سالم');
  assert.equal(merged.entries['customer-1'].record.neighborhood, 'الروضة');
  assert.equal(merged.entries['customer-1'].record.phone, '0500000001');
  assert.equal(merged.entries['customer-1'].record.street, 'شارع النيل');
  assert.ok(merged.entries['created-left']);
  assert.ok(merged.entries['created-right']);
  assert.equal(merged.entries['customer-delete'].deleted, true);
  assert.ok(stats.conflicts >= 1, 'simultaneous writes exercise the CAS retry path');
  assert.ok(merged.seq > Math.max(leftBase.seq, rightBase.seq));

  const knownSeq = merged.seq;
  const payloadReadsBeforeUnchangedCheck = stats.payloadReads;
  const unchangedDiff = await right.getDiff(knownSeq);
  assert.equal(unchangedDiff.seq, knownSeq);
  assert.deepEqual(unchangedDiff.incoming, []);
  assert.equal(stats.payloadReads, payloadReadsBeforeUnchangedCheck, 'unchanged version checks transfer no payload');

  await left.applyBatch([{ key: 'changed-after-check', marker: 'new value' }], []);
  const changedDiff = await right.getDiff(knownSeq);
  assert.ok(changedDiff.seq > knownSeq);
  assert.ok(changedDiff.incoming.some((record) => record.key === 'changed-after-check'));
  assert.ok(stats.payloadReads > payloadReadsBeforeUnchangedCheck, 'a changed version reloads the payload');

  const restarted = createCustomerSyncRepository({ adapter });
  const afterRestart = await restarted.loadCurrent();
  assert.ok(afterRestart.entries['created-left']);
  assert.ok(afterRestart.entries['created-right']);
  assert.equal(afterRestart.entries['customer-1'].record.phone, '0500000001');
  assert.equal(afterRestart.entries['customer-1'].record.street, 'شارع النيل');
  assert.equal(afterRestart.entries['customer-delete'].deleted, true);
  assert.deepEqual(getRow()?.payload, afterRestart);
});

test('backup restore keeps customer tombstones unless that exact customer is selected', async () => {
  const store = createCustomerSyncRepository({});
  await store.applyBatch([
    { key: 'customer-selected', name: 'نسخة قديمة محددة' },
    { key: 'customer-unselected', name: 'نسخة قديمة غير محددة' },
  ], []);
  const backup = await store.loadCurrent();
  await store.applyBatch([], ['customer-selected', 'customer-unselected']);

  await store.restoreBackup(backup);
  let current = await store.loadCurrent();
  assert.equal(current.entries['customer-selected'].deleted, true, 'ordinary restore keeps the tombstone');
  assert.equal(current.entries['customer-unselected'].deleted, true);

  await store.restoreBackup(backup, ['customer-selected']);
  current = await store.loadCurrent();
  assert.equal(current.entries['customer-selected'].deleted, undefined);
  assert.equal(current.entries['customer-selected'].record.name, 'نسخة قديمة محددة');
  assert.equal(current.entries['customer-unselected'].deleted, true, 'an unselected deletion is not revived');
  assert.ok(current.entries['customer-selected'].seq > backup.entries['customer-selected'].seq);
});

test('customer backup cannot overwrite a newer active edit', async () => {
  const store = createCustomerSyncRepository({});
  await store.applyBatch([{ key: 'customer-newer', name: 'قيمة النسخة' }], []);
  const backup = await store.loadCurrent();
  await store.applyBatch([{ key: 'customer-newer', name: 'تعديل أحدث' }], []);
  await store.restoreBackup(backup, ['customer-newer']);
  assert.equal((await store.loadCurrent()).entries['customer-newer'].record.name, 'تعديل أحدث');
});
