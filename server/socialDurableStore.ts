import { createPool, isSqlConfigured } from '../src/db/index.ts';
import type { SocialCollectionName, SocialDurableAdapter } from './socialStore.js';

/**
 * Durable social/community storage in Postgres (Cloud SQL).
 *
 * Why: Cloud Run container filesystems are ephemeral and every instance has
 * its own copy, so JSON files under .data lose posts/messages on deploy,
 * restart, or when a request lands on a different instance. When SQL_* env
 * vars are configured, community collections live in this table instead and
 * survive updates; local JSON files remain only as a cache/fallback.
 * The same table also holds 'userApprovals'/'bannedUsers' (loaded only via
 * loadCollection, never in the social snapshot: they contain password and
 * device-secret hashes), plus 'templates'/'registeredUsers'/'joinRequests'
 * (also loadCollection-only, so the social refresh never drags them along).
 *
 * Why not Composio Drive/Sheets as this store? Those integrations act through
 * a per-user connected account with an API key: every read/write would depend
 * on one person's OAuth connection staying alive, quota/rate limits of a
 * consumer API, and spreadsheet/file semantics with no transactions. Parking
 * credential hashes (password/device secrets) in a Drive file or Sheet tied
 * to a personal account is also the wrong security boundary. A real Postgres
 * (free Neon) via DATABASE_URL is the durable store; see
 * docs/persistence-and-backup.md.
 */
export function createPostgresSocialAdapter(): SocialDurableAdapter | null {
  if (!isSqlConfigured()) return null;
  const pool = createPool();
  if (!pool) return null;
  let tableReady: Promise<void> | null = null;
  const ensureTable = () => {
    if (!tableReady) {
      tableReady = pool
        .query(
          `CREATE TABLE IF NOT EXISTS wfm_social_store (
             collection TEXT PRIMARY KEY,
             payload JSONB NOT NULL,
             version BIGINT NOT NULL DEFAULT 1,
             updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
           )`
        )
        .then(() => undefined)
        .catch((err) => {
          tableReady = null;
          throw err;
        });
    }
    return tableReady;
  };
  return {
    async load() {
      await ensureTable();
      const res = await pool.query<{ collection: string; payload: unknown }>(
        "SELECT collection, payload FROM wfm_social_store WHERE collection NOT IN ('media', 'notesTombstones', 'whatsappImports', 'whatsappSettings', 'userApprovals', 'bannedUsers', 'templates', 'registeredUsers', 'joinRequests', 'telemetryEvents', 'userWorkspaces')"
      );
      const out: Partial<Record<SocialCollectionName, unknown>> = {};
      for (const row of res.rows) {
        out[row.collection as SocialCollectionName] = row.payload;
      }
      return out;
    },
    async loadCollection(collection) {
      await ensureTable();
      const res = await pool.query<{ payload: unknown }>(
        'SELECT payload FROM wfm_social_store WHERE collection = $1',
        [collection]
      );
      return res.rows[0]?.payload ?? null;
    },
    async save(collection, data) {
      await ensureTable();
      await pool.query(
        `INSERT INTO wfm_social_store (collection, payload, version, updated_at)
         VALUES ($1, $2::jsonb, 1, now())
         ON CONFLICT (collection) DO UPDATE
           SET payload = EXCLUDED.payload,
               version = wfm_social_store.version + 1,
               updated_at = now()`,
        [collection, JSON.stringify(data)]
      );
    },
  };
}
