import assert from 'node:assert/strict';
import test from 'node:test';
import { createUserAiKeyPostgresAdapterFromPool } from './userAiKeyPostgres.js';

test('AI-key durable mutation locks transactionally and performs no schema DDL', async () => {
  const statements: string[] = [];
  let stored: unknown = [{ id: 'before' }];
  const client = {
    async query(sql: string, params?: unknown[]) {
      statements.push(sql.replace(/\s+/g, ' ').trim());
      if (sql.includes('SELECT payload')) return { rows: [{ payload: stored }] };
      if (sql.includes('INSERT INTO wfm_social_store')) {
        stored = JSON.parse(String(params?.[1]));
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = {
    async query() { return { rows: [] }; },
    async connect() { return client; },
  };
  const adapter = createUserAiKeyPostgresAdapterFromPool(
    pool as unknown as Parameters<typeof createUserAiKeyPostgresAdapterFromPool>[0],
  );
  const updated = await adapter.atomicUpdateCollection!('userAiKeys:hashed-id', (current) => [
    ...(current as Array<{ id: string }>),
    { id: 'after' },
  ]);

  assert.deepEqual(updated, [{ id: 'before' }, { id: 'after' }]);
  assert.ok(statements[0] === 'BEGIN');
  assert.ok(statements.some((sql) => sql.includes('pg_advisory_xact_lock')));
  assert.ok(statements.some((sql) => sql.includes('FOR UPDATE')));
  assert.ok(statements.at(-1) === 'COMMIT');
  assert.equal(statements.some((sql) => /CREATE\s+TABLE/i.test(sql)), false);
  assert.deepEqual(stored, updated);
});

test('AI-key durable mutation rolls back when its callback fails', async () => {
  const statements: string[] = [];
  const client = {
    async query(sql: string) {
      statements.push(sql.replace(/\s+/g, ' ').trim());
      if (sql.includes('SELECT payload')) return { rows: [{ payload: [] }] };
      return { rows: [] };
    },
    release() {},
  };
  const pool = {
    async query() { return { rows: [] }; },
    async connect() { return client; },
  };
  const adapter = createUserAiKeyPostgresAdapterFromPool(
    pool as unknown as Parameters<typeof createUserAiKeyPostgresAdapterFromPool>[0],
  );

  await assert.rejects(
    adapter.atomicUpdateCollection!('userAiKeys:hashed-id', () => { throw new Error('invalid mutation'); }),
    /invalid mutation/,
  );
  assert.ok(statements.includes('ROLLBACK'));
  assert.equal(statements.some((sql) => sql.includes('INSERT INTO')), false);
});
