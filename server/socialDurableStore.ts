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
 *
 * Egress guard: refresh paths use loadCollectionIfChanged/loadIfChanged,
 * which select only the `version` column when nothing changed. The full
 * JSONB payload (posts with images, media blobs, workspaces, telemetry)
 * crosses the network only after an actual write, instead of on every
 * 1.5s/5s/15s poll — that polling burned ~94% of the free Neon monthly
 * public-network-transfer quota in December 2026.
 */

/** Collections the social store merges; everything else loads separately. */
export const SOCIAL_SNAPSHOT_COLLECTIONS: SocialCollectionName[] = [
  'profiles',
  'posts',
  'chats',
  'comments',
  'tombstones',
];

export interface DurablePoolLike {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[] }>;
}

export function createPostgresSocialAdapterFromPool(
  pool: DurablePoolLike
): SocialDurableAdapter {
  let tableReady: Promise<void> | null = null;
  let recoveryCodeTableReady: Promise<void> | null = null;
  let permissionBlockedUntil = 0;
  let lastPermissionError: unknown = null;
  const ensureTable = () => {
    if (permissionBlockedUntil > Date.now() && lastPermissionError) {
      return Promise.reject(lastPermissionError);
    }
    if (!tableReady) {
      tableReady = (async () => {
        try {
          await pool.query('SELECT 1 FROM wfm_social_store LIMIT 0');
          return;
        } catch (probeErr: unknown) {
          const probeCode = String((probeErr as { code?: unknown })?.code || '');
          // Only attempt DDL when the table does not exist yet (42P01).
          if (probeCode && probeCode !== '42P01') {
            throw probeErr;
          }
        }
        await pool.query(
          `CREATE TABLE IF NOT EXISTS wfm_social_store (
             collection TEXT PRIMARY KEY,
             payload JSONB NOT NULL,
             version BIGINT NOT NULL DEFAULT 1,
             updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
           )`
        );
      })().catch((err: unknown) => {
        tableReady = null;
        const code = String((err as { code?: unknown })?.code || '');
        if (code === '42501') {
          permissionBlockedUntil = Date.now() + 60_000;
          lastPermissionError = err;
        }
        throw err;
      });
    }
    return tableReady;
  };
  const ensureRecoveryCodeTable = () => {
    if (!recoveryCodeTableReady) {
      recoveryCodeTableReady = (async () => {
        await ensureTable();
        await pool.query(
          `CREATE TABLE IF NOT EXISTS wfm_password_recovery_codes (
             account_key TEXT PRIMARY KEY,
             verifier TEXT NOT NULL,
             expires_at TIMESTAMPTZ NOT NULL,
             updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
           )`
        );
      })().catch((err: unknown) => {
        recoveryCodeTableReady = null;
        throw err;
      });
    }
    return recoveryCodeTableReady;
  };
  return {
    async load() {
      await ensureTable();
      const res = await pool.query<{ collection: string; payload: unknown }>(
        "SELECT collection, payload FROM wfm_social_store WHERE collection NOT IN ('media', 'notesTombstones', 'whatsappImports', 'whatsappSettings', 'userApprovals', 'bannedUsers', 'templates', 'registeredUsers', 'joinRequests', 'telemetryEvents', 'userWorkspaces', 'customerSync', 'voiceSearchHistory')"
      );
      const out: Partial<Record<SocialCollectionName, unknown>> = {};
      for (const row of res.rows) {
        out[row.collection as SocialCollectionName] = row.payload;
      }
      return out;
    },
    async loadIfChanged(knownVersions) {
      await ensureTable();
      const collections = SOCIAL_SNAPSHOT_COLLECTIONS;
      // Cheap path: every version is known, so ask only for version rows.
      // The payload column is not selected at all when nothing changed.
      if (collections.every((c) => knownVersions[c] !== undefined)) {
        const res = await pool.query<{ collection: string; version: unknown }>(
          'SELECT collection, version FROM wfm_social_store WHERE collection = ANY($1)',
          [collections]
        );
        const versions: Record<string, string | null> = {};
        for (const c of collections) versions[c] = null;
        for (const row of res.rows) versions[row.collection] = String(row.version);
        if (collections.every((c) => versions[c] === knownVersions[c])) {
          return { changed: false, versions };
        }
      }
      const res = await pool.query<{
        collection: string;
        payload: unknown;
        version: unknown;
      }>(
        'SELECT collection, payload, version FROM wfm_social_store WHERE collection = ANY($1)',
        [collections]
      );
      const payload: Record<string, unknown> = {};
      const versions: Record<string, string | null> = {};
      for (const c of collections) versions[c] = null;
      for (const row of res.rows) {
        payload[row.collection] = row.payload;
        versions[row.collection] = String(row.version);
      }
      return { changed: true, versions, payload };
    },
    async loadCollection(collection) {
      await ensureTable();
      const res = await pool.query<{ payload: unknown }>(
        'SELECT payload FROM wfm_social_store WHERE collection = $1',
        [collection]
      );
      return res.rows[0]?.payload ?? null;
    },
    async loadCollectionIfChanged(collection, knownVersion) {
      await ensureTable();
      // Cheap path: version known, select only the version column.
      if (knownVersion !== undefined) {
        const res = await pool.query<{ version: unknown }>(
          'SELECT version FROM wfm_social_store WHERE collection = $1',
          [collection]
        );
        const version = res.rows[0] ? String(res.rows[0].version) : null;
        if (version === knownVersion) return { changed: false, version };
      }
      const res = await pool.query<{ payload: unknown; version: unknown }>(
        'SELECT payload, version FROM wfm_social_store WHERE collection = $1',
        [collection]
      );
      if (!res.rows[0]) return { changed: true, version: null, payload: null };
      return {
        changed: true,
        version: String(res.rows[0].version),
        payload: res.rows[0].payload,
      };
    },
    async save(collection, data) {
      await ensureTable();
      const res = await pool.query<{ version: unknown }>(
        `INSERT INTO wfm_social_store (collection, payload, version, updated_at)
         VALUES ($1, $2::jsonb, 1, now())
         ON CONFLICT (collection) DO UPDATE
           SET payload = EXCLUDED.payload,
               version = wfm_social_store.version + 1,
               updated_at = now()
         RETURNING version`,
        [collection, JSON.stringify(data)]
      );
      // Returning the new version lets the saving store skip reloading its
      // own payload on the next refresh.
      return res.rows[0] ? String(res.rows[0].version) : undefined;
    },
    async saveRecoveryCode(accountKey, verifier, expiresAt) {
      await ensureRecoveryCodeTable();
      await pool.query(
        `INSERT INTO wfm_password_recovery_codes (account_key, verifier, expires_at, updated_at)
         VALUES ($1, $2, $3::timestamptz, now())
         ON CONFLICT (account_key) DO UPDATE
           SET verifier = EXCLUDED.verifier,
               expires_at = EXCLUDED.expires_at,
               updated_at = now()`,
        [accountKey, verifier, expiresAt]
      );
    },
    async consumeRecoveryCode(accountKey, verifier) {
      await ensureRecoveryCodeTable();
      const res = await pool.query<{ account_key: string }>(
        `DELETE FROM wfm_password_recovery_codes
         WHERE account_key = $1 AND verifier = $2 AND expires_at > now()
         RETURNING account_key`,
        [accountKey, verifier]
      );
      return res.rows.length === 1;
    },
    async databaseUsage() {
      try {
        await ensureTable();
        const res = await pool.query<{ bytes: string; payload_bytes: string }>(
          `SELECT pg_database_size(current_database())::text AS bytes,
                  COALESCE((SELECT SUM(pg_column_size(payload)) FROM wfm_social_store), 0)::text AS payload_bytes`
        );
        const row = res.rows[0];
        if (!row) return null;
        return { bytes: Number(row.bytes) || 0, payloadBytes: Number(row.payload_bytes) || 0 };
      } catch {
        return null;
      }
    },
  };
}

export function createPostgresSocialAdapter(): SocialDurableAdapter | null {
  if (!isSqlConfigured()) return null;
  const pool = createPool();
  if (!pool) return null;
  return createPostgresSocialAdapterFromPool(pool as unknown as DurablePoolLike);
}
