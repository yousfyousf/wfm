import { createPool, isSqlConfigured } from '../src/db/index.ts';
import type { SocialCollectionName, SocialDurableAdapter } from './socialStore.js';
import type { CommunityPostTranslationCacheRecord } from './communityPostTranslationCache.js';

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
  'groups',
  'groupMemberships',
  'messageHides',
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
  let communityPostTranslationsTableReady: Promise<void> | null = null;
  let permissionBlockedUntil = 0;
  let lastPermissionError: unknown = null;
  const transferByCollection = new Map<string, {
    versionChecks: number;
    payloadReads: number;
    payloadBytes: number;
    writes: number;
    writeBytes: number;
    casConflicts: number;
  }>();
  const metricFor = (collection: string) => {
    let metric = transferByCollection.get(collection);
    if (!metric) {
      metric = { versionChecks: 0, payloadReads: 0, payloadBytes: 0, writes: 0, writeBytes: 0, casConflicts: 0 };
      transferByCollection.set(collection, metric);
    }
    return metric;
  };
  const jsonBytes = (value: unknown): number => {
    try { return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8'); }
    catch { return 0; }
  };
  const recordPayloadRead = (collection: string, payload: unknown) => {
    const metric = metricFor(collection);
    metric.payloadReads += 1;
    metric.payloadBytes += jsonBytes(payload);
  };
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
  const ensureCommunityPostTranslationsTable = () => {
    if (!communityPostTranslationsTableReady) {
      communityPostTranslationsTableReady = (async () => {
        await ensureTable();
        await pool.query(
          `CREATE TABLE IF NOT EXISTS wfm_community_post_translations (
             cache_key TEXT PRIMARY KEY,
             post_id TEXT NOT NULL,
             source_hash CHAR(64) NOT NULL,
             source_edited_at TEXT NOT NULL DEFAULT '',
             target_language TEXT NOT NULL CHECK (target_language IN ('ar', 'en')),
             status TEXT NOT NULL CHECK (status IN ('pending', 'ready')),
             claim_token TEXT,
             lease_until TIMESTAMPTZ,
             title TEXT NOT NULL DEFAULT '',
             translation_text TEXT NOT NULL DEFAULT '',
             saved_at TIMESTAMPTZ
           )`
        );
        await pool.query(
          `ALTER TABLE wfm_community_post_translations
           ADD COLUMN IF NOT EXISTS source_edited_at TEXT NOT NULL DEFAULT ''`
        );
      })().catch((err: unknown) => {
        communityPostTranslationsTableReady = null;
        throw err;
      });
    }
    return communityPostTranslationsTableReady;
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
        "SELECT collection, payload FROM wfm_social_store WHERE collection NOT IN ('media', 'notesTombstones', 'whatsappImports', 'whatsappSettings', 'userApprovals', 'bannedUsers', 'templates', 'registeredUsers', 'joinRequests', 'telemetryEvents', 'userWorkspaces', 'customerSync', 'voiceSearchHistory') AND collection NOT LIKE 'userAiKeys:%'"
      );
      const out: Partial<Record<SocialCollectionName, unknown>> = {};
      for (const row of res.rows) {
        recordPayloadRead(row.collection, row.payload);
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
        for (const collection of collections) metricFor(collection).versionChecks += 1;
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
        recordPayloadRead(row.collection, row.payload);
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
      const payload = res.rows[0]?.payload ?? null;
      if (res.rows[0]) recordPayloadRead(collection, payload);
      return payload;
    },
    async loadCollectionIfChanged(collection, knownVersion) {
      await ensureTable();
      // Cheap path: version known, select only the version column.
      if (knownVersion !== undefined) {
        metricFor(collection).versionChecks += 1;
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
      recordPayloadRead(collection, res.rows[0].payload);
      return {
        changed: true,
        version: String(res.rows[0].version),
        payload: res.rows[0].payload,
      };
    },
    async getCommunityPostTranslation(cacheKey) {
      await ensureCommunityPostTranslationsTable();
      const res = await pool.query<{
        cache_key: string;
        post_id: string;
        source_hash: string;
        source_edited_at: string;
        target_language: 'ar' | 'en';
        title: string;
        translation_text: string;
        saved_at: Date | string | null;
      }>(
        `SELECT cache_key, post_id, source_hash, source_edited_at, target_language, title, translation_text, saved_at
         FROM wfm_community_post_translations
         WHERE cache_key = $1 AND status = 'ready'`,
        [cacheKey]
      );
      const row = res.rows[0];
      if (!row) return null;
      const savedAt = row.saved_at instanceof Date ? row.saved_at.toISOString() : String(row.saved_at || '');
      return {
        cacheKey: row.cache_key,
        postId: row.post_id,
        sourceHash: row.source_hash,
        sourceEditedAt: row.source_edited_at,
        targetLanguage: row.target_language,
        title: row.title,
        text: row.translation_text,
        savedAt,
      } satisfies CommunityPostTranslationCacheRecord;
    },
    async claimCommunityPostTranslation(identity, leaseMs, claimToken) {
      await ensureCommunityPostTranslationsTable();
      const res = await pool.query<{ cache_key: string }>(
        `INSERT INTO wfm_community_post_translations
           (cache_key, post_id, source_hash, source_edited_at, target_language, status, claim_token, lease_until)
         VALUES ($1, $2, $3, $4, $5, 'pending', $6, now() + ($7::double precision * interval '1 millisecond'))
         ON CONFLICT (cache_key) DO UPDATE
           SET post_id = EXCLUDED.post_id,
               source_hash = EXCLUDED.source_hash,
               source_edited_at = EXCLUDED.source_edited_at,
               target_language = EXCLUDED.target_language,
               status = 'pending',
               claim_token = EXCLUDED.claim_token,
               lease_until = EXCLUDED.lease_until,
               title = '',
               translation_text = '',
               saved_at = NULL
           WHERE wfm_community_post_translations.status = 'pending'
             AND wfm_community_post_translations.lease_until < now()
         RETURNING cache_key`,
        [identity.cacheKey, identity.postId, identity.sourceHash, identity.sourceEditedAt, identity.targetLanguage, claimToken, leaseMs]
      );
      return res.rows.length === 1;
    },
    async saveCommunityPostTranslation(record, claimToken) {
      await ensureCommunityPostTranslationsTable();
      const res = await pool.query<{ cache_key: string }>(
        `UPDATE wfm_community_post_translations
         SET status = 'ready', title = $2, translation_text = $3,
             claim_token = NULL, lease_until = NULL, saved_at = now()
         WHERE cache_key = $1 AND status = 'pending' AND claim_token = $4
         RETURNING cache_key`,
        [record.cacheKey, record.title, record.text, claimToken]
      );
      if (res.rows.length !== 1) throw new Error('Translation cache claim is no longer owned.');
      await pool.query(
        `DELETE FROM wfm_community_post_translations
         WHERE cache_key IN (
           SELECT cache_key FROM wfm_community_post_translations
           WHERE status = 'ready' ORDER BY saved_at DESC OFFSET 10000
         )`
      );
    },
    async releaseCommunityPostTranslation(cacheKey, claimToken) {
      await ensureCommunityPostTranslationsTable();
      await pool.query(
        `DELETE FROM wfm_community_post_translations
         WHERE cache_key = $1 AND status = 'pending' AND claim_token = $2`,
        [cacheKey, claimToken]
      );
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
      const metric = metricFor(collection);
      metric.writes += 1;
      metric.writeBytes += jsonBytes(data);
      // Returning the new version lets the saving store skip reloading its
      // own payload on the next refresh.
      return res.rows[0] ? String(res.rows[0].version) : undefined;
    },
    async saveIfVersion(collection, data, expectedVersion) {
      await ensureTable();
      const serialized = JSON.stringify(data);
      const res = expectedVersion === null
        ? await pool.query<{ version: unknown }>(
            `INSERT INTO wfm_social_store (collection, payload, version, updated_at)
             VALUES ($1, $2::jsonb, 1, now())
             ON CONFLICT (collection) DO NOTHING
             RETURNING version`,
            [collection, serialized]
          )
        : await pool.query<{ version: unknown }>(
            `UPDATE wfm_social_store
             SET payload = $2::jsonb, version = version + 1, updated_at = now()
             WHERE collection = $1 AND version = $3::bigint
             RETURNING version`,
            [collection, serialized, expectedVersion]
          );
      const metric = metricFor(collection);
      if (res.rows[0]) {
        metric.writes += 1;
        metric.writeBytes += jsonBytes(data);
        return { saved: true, version: String(res.rows[0].version) };
      }
      metric.casConflicts += 1;
      return { saved: false, version: null };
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
    transferMetrics() {
      return {
        byCollection: Object.fromEntries(
          [...transferByCollection.entries()].map(([collection, metric]) => [collection, { ...metric }])
        ),
      };
    },
  };
}

export function createPostgresSocialAdapter(): SocialDurableAdapter | null {
  if (!isSqlConfigured()) return null;
  const pool = createPool();
  if (!pool) return null;
  return createPostgresSocialAdapterFromPool(pool as unknown as DurablePoolLike);
}
