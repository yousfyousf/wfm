import assert from 'node:assert/strict';
import test from 'node:test';
import { createPostgresSocialAdapterFromPool } from './socialDurableStore.js';

test('Postgres adapter CAS rejects stale versions and payload metrics count reads and writes', async () => {
  const rows = new Map<string, { payload: unknown; version: number }>([
    ['posts', { payload: [{ id: 'post-1', text: 'محتوى موجود' }], version: 4 }],
  ]);
  const pool = {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<{ rows: T[] }> {
      if (sql.startsWith('SELECT 1 FROM wfm_social_store')) return { rows: [] as T[] };
      if (sql.startsWith('CREATE TABLE')) return { rows: [] as T[] };
      if (sql.startsWith('SELECT payload FROM wfm_social_store')) {
        const row = rows.get(String(params[0]));
        return { rows: (row ? [{ payload: row.payload }] : []) as T[] };
      }
      if (sql.startsWith('SELECT version FROM wfm_social_store')) {
        const row = rows.get(String(params[0]));
        return { rows: (row ? [{ version: String(row.version) }] : []) as T[] };
      }
      if (sql.startsWith('SELECT payload, version FROM wfm_social_store')) {
        const row = rows.get(String(params[0]));
        return { rows: (row ? [{ payload: row.payload, version: String(row.version) }] : []) as T[] };
      }
      if (sql.startsWith('INSERT INTO wfm_social_store')) {
        const collection = String(params[0]);
        if (rows.has(collection)) return { rows: [] as T[] };
        rows.set(collection, { payload: JSON.parse(String(params[1])) as unknown, version: 1 });
        return { rows: [{ version: '1' }] as T[] };
      }
      if (sql.startsWith('UPDATE wfm_social_store')) {
        const [collection, serialized, expected] = params as [string, string, string];
        const row = rows.get(collection);
        if (!row || String(row.version) !== String(expected)) return { rows: [] as T[] };
        row.payload = JSON.parse(serialized) as unknown;
        row.version += 1;
        return { rows: [{ version: String(row.version) }] as T[] };
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const adapter = createPostgresSocialAdapterFromPool(pool);

  const first = await adapter.loadCollectionIfChanged!('posts', undefined);
  assert.equal(first.changed, true);
  assert.equal(first.version, '4');
  assert.deepEqual(first.payload, [{ id: 'post-1', text: 'محتوى موجود' }]);
  const afterRead = adapter.transferMetrics!().byCollection.posts;
  assert.equal(afterRead.payloadReads, 1);
  assert.equal(afterRead.payloadBytes, Buffer.byteLength(JSON.stringify(first.payload), 'utf8'));

  const unchanged = await adapter.loadCollectionIfChanged!('posts', '4');
  assert.deepEqual(unchanged, { changed: false, version: '4' });
  assert.equal(adapter.transferMetrics!().byCollection.posts.payloadReads, 1);
  assert.equal(adapter.transferMetrics!().byCollection.posts.versionChecks, 1);

  const added = await adapter.saveIfVersion!('posts', [{ id: 'post-1' }, { id: 'post-2' }], '4');
  assert.deepEqual(added, { saved: true, version: '5' });
  const stale = await adapter.saveIfVersion!('posts', [{ id: 'stale' }], '4');
  assert.deepEqual(stale, { saved: false, version: null });
  assert.deepEqual(await adapter.loadCollection!('posts'), [{ id: 'post-1' }, { id: 'post-2' }]);
  const afterWrite = adapter.transferMetrics!().byCollection.posts;
  assert.equal(afterWrite.writes, 1);
  assert.equal(afterWrite.casConflicts, 1);
  assert.equal(afterWrite.payloadReads, 2, 'direct loadCollection reads are included');
  assert.equal(afterWrite.writeBytes, Buffer.byteLength(JSON.stringify([{ id: 'post-1' }, { id: 'post-2' }]), 'utf8'));
});
