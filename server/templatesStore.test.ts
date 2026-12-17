import assert from 'node:assert/strict';
import test from 'node:test';
import { createTemplatesStore } from './templatesStore';

test('permanent template deletion never resurrects (built-in, merge, restore)', async () => {
  const store = createTemplatesStore();
  assert.ok(store.listOwnerTemplates().some((t) => t.id === 'builtin_flowmeter_monthly_quantities'));

  const first = store.deleteTemplate('builtin_flowmeter_monthly_quantities');
  assert.equal(first.deleted, true);
  assert.ok(!store.listOwnerTemplates().some((t) => t.id === 'builtin_flowmeter_monthly_quantities'));
  assert.ok(!store.listPublicTemplates().some((t) => t.id === 'builtin_flowmeter_monthly_quantities'));
  assert.ok(store.listDeletedTemplateIds().includes('builtin_flowmeter_monthly_quantities'));

  // Idempotent: deleting again succeeds as already-deleted
  const again = store.deleteTemplate('builtin_flowmeter_monthly_quantities');
  assert.equal(again.deleted, false);
  assert.equal(again.alreadyDeleted, true);

  // A backup/durable snapshot that still carries the template cannot revive it
  store.importMerge({
    templates: [
      {
        id: 'builtin_flowmeter_monthly_quantities',
        name: 'قراءة الفلوميتر + الكمية',
        isActive: true,
        updatedAt: new Date().toISOString(),
      },
    ],
    deletedTemplateIds: [],
  });
  assert.ok(!store.listOwnerTemplates().some((t) => t.id === 'builtin_flowmeter_monthly_quantities'));

  // Snapshot round-trip into a fresh store (restart) keeps the tombstone
  const restarted = createTemplatesStore();
  restarted.importMerge(store.exportSnapshot());
  assert.ok(!restarted.listOwnerTemplates().some((t) => t.id === 'builtin_flowmeter_monthly_quantities'));
});

test('stale instance refresh learns another instance permanent deletion', async () => {
  let durable: unknown = null;
  const adapter = {
    loadCollection: async () => durable,
    save: async (_collection: string, data: unknown) => {
      durable = JSON.parse(JSON.stringify(data)) as unknown;
    },
  };
  const a = createTemplatesStore({ durableAdapter: adapter });
  const b = createTemplatesStore({ durableAdapter: adapter });
  await a.initDurable();
  await b.initDurable();
  assert.ok(b.listOwnerTemplates().some((t) => t.id === 'builtin_al_ghazalah_water_distribution'));

  a.deleteTemplate('builtin_al_ghazalah_water_distribution');
  await a.flushPersistence();

  // B is stale until it refreshes; after refresh the template is gone for good
  await b.refreshFromDurable(true);
  assert.ok(!b.listOwnerTemplates().some((t) => t.id === 'builtin_al_ghazalah_water_distribution'));
  assert.ok(b.listDeletedTemplateIds().includes('builtin_al_ghazalah_water_distribution'));
  await b.flushPersistence();

  // B's propagated snapshot cannot resurrect it on a third instance either
  const c = createTemplatesStore({ durableAdapter: adapter });
  await c.initDurable();
  assert.ok(!c.listOwnerTemplates().some((t) => t.id === 'builtin_al_ghazalah_water_distribution'));
});

test('owner backup restore resurrects a tombstoned template; ordinary merge keeps it deleted', () => {
  const store = createTemplatesStore();
  const snapshot = store.exportSnapshot();
  assert.ok(snapshot.templates.some((t: any) => t.id === 'builtin_al_ghazalah_water_distribution'));
  store.deleteTemplate('builtin_al_ghazalah_water_distribution');
  assert.ok(!store.listOwnerTemplates().some((t) => t.id === 'builtin_al_ghazalah_water_distribution'));
  // Ordinary merge (durable sync): tombstone wins, stays deleted.
  store.importMerge(snapshot);
  assert.ok(!store.listOwnerTemplates().some((t) => t.id === 'builtin_al_ghazalah_water_distribution'));
  // Explicit owner full-backup restore: template in the backup returns.
  store.importMerge(snapshot, { resurrectFromBackup: true });
  assert.ok(store.listOwnerTemplates().some((t) => t.name === 'كمية المياه الموزعة بالغزالة'));
});
