import { createPool } from '../src/db/index.ts';
import type { UserAiKeyDurableAdapter } from './userAiKeys.js';

type Queryable = {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
};

type TransactionClient = Queryable & { release(): void };
type TransactionPool = Queryable & { connect(): Promise<TransactionClient> };

/**
 * AI-key durable adapter over the existing wfm_social_store table.
 * It intentionally performs no DDL: an operator must have configured the
 * existing durable-store schema before key mutations can be guaranteed.
 */
export function createUserAiKeyPostgresAdapterFromPool(
  pool: TransactionPool,
): UserAiKeyDurableAdapter {
  return {
    async loadCollection(collection) {
      const result = await pool.query<{ payload: unknown }>(
        'SELECT payload FROM wfm_social_store WHERE collection = $1',
        [collection],
      );
      return result.rows[0]?.payload ?? null;
    },

    async listCollections(prefix) {
      const result = await pool.query<{ collection: string; payload: unknown }>(
        'SELECT collection, payload FROM wfm_social_store WHERE collection LIKE $1 ORDER BY collection',
        [`${prefix}%`],
      );
      return result.rows.map((row) => ({ collection: row.collection, data: row.payload }));
    },

    async save(collection, data) {
      // Kept for compatibility with the store interface. Mutating API routes
      // use atomicUpdateCollection instead.
      await pool.query(
        `INSERT INTO wfm_social_store (collection, payload, version, updated_at)
         VALUES ($1, $2::jsonb, 1, now())
         ON CONFLICT (collection) DO UPDATE
           SET payload = EXCLUDED.payload,
               version = wfm_social_store.version + 1,
               updated_at = now()`,
        [collection, JSON.stringify(data)],
      );
    },

    async atomicUpdateCollection(collection, update) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // This lock also serializes the first insert, where there is no row to
        // SELECT FOR UPDATE. Hash collisions only add serialization, not risk.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [collection]);
        const selected = await client.query<{ payload: unknown }>(
          'SELECT payload FROM wfm_social_store WHERE collection = $1 FOR UPDATE',
          [collection],
        );
        const next = update(selected.rows[0]?.payload ?? null);
        await client.query(
          `INSERT INTO wfm_social_store (collection, payload, version, updated_at)
           VALUES ($1, $2::jsonb, 1, now())
           ON CONFLICT (collection) DO UPDATE
             SET payload = EXCLUDED.payload,
                 version = wfm_social_store.version + 1,
                 updated_at = now()`,
          [collection, JSON.stringify(next)],
        );
        await client.query('COMMIT');
        return next;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

export function createUserAiKeyPostgresAdapter(): UserAiKeyDurableAdapter | null {
  const pool = createPool();
  if (!pool) return null;
  return createUserAiKeyPostgresAdapterFromPool(pool as unknown as TransactionPool);
}
