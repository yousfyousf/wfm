import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresDb: NodePgDatabase<typeof schema> | undefined;
}

const TRANSIENT_POOL_ERROR_PATTERNS = [
  'connection terminated unexpectedly',
  'connection terminated due to connection timeout',
  'terminating connection due to administrator command',
  'cannot use a pool after calling end',
  'econnreset',
  'etimedout',
  'epipe',
  'connection reset by peer',
  'server closed the connection unexpectedly',
  'socket hang up',
];

export interface ResolvedPoolConfig {
  source: 'database_url' | 'sql_env';
  host: string;
  port: number;
  user?: string;
  password?: string;
  database?: string;
  /** pg ssl option; undefined = no TLS (local / Cloud SQL socket style). */
  ssl?: { rejectUnauthorized: boolean };
  max: number;
}

function isLocalHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    h === 'localhost' ||
    h === '::1' ||
    h.startsWith('127.') ||
    h.startsWith('/') // unix socket directory (Cloud SQL connector style)
  );
}

function isNeonHost(host: string): boolean {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, '').endsWith('.neon.tech');
}

/**
 * Map an sslmode value to a pg ssl option.
 * - disable            -> no TLS
 * - no-verify          -> TLS, accept any cert (some free poolers)
 * - require/prefer/allow -> TLS with cert verification when the provider
 *   presents a public-CA cert (Neon/Supabase do); `require` historically
 *   meant "encrypt, don't verify" in libpq, so we verify only for
 *   verify-ca / verify-full and encrypt-without-verify for require,
 *   matching what Neon/Supabase connection strings expect from pg.
 * - verify-ca/verify-full -> TLS + verification
 */
export function sslOptionForMode(
  mode: string | null | undefined,
  host: string
): { rejectUnauthorized: boolean } | undefined {
  const m = (mode || '').trim().toLowerCase();
  const neonHost = isNeonHost(host);
  // Neon requires TLS and publishes publicly trusted certificates. Never
  // downgrade a Neon connection to plaintext, and verify its certificate even
  // when the connection string uses the common `sslmode=require` setting.
  if (m === 'disable') return neonHost ? { rejectUnauthorized: true } : undefined;
  if (m === 'verify-ca' || m === 'verify-full') return { rejectUnauthorized: true };
  if (m === 'no-verify') {
    return { rejectUnauthorized: false };
  }
  if (m === 'require' || m === 'prefer' || m === 'allow') {
    return { rejectUnauthorized: neonHost };
  }
  // No explicit mode: external (non-local) hosts from a DATABASE_URL are
  // Postgres which require TLS; enable it. Verify Neon certificates while
  // retaining the existing compatibility behavior for other external pools.
  // Local hosts stay plain so local dev keeps working.
  if (!isLocalHost(host)) return { rejectUnauthorized: neonHost };
  return undefined;
}

function parsePoolMax(env: Record<string, string | undefined>, fallback: number): number {
  const raw = Number.parseInt((env.SQL_POOL_MAX || '').trim(), 10);
  if (!Number.isInteger(raw) || raw <= 0) return fallback;
  return Math.min(raw, 10);
}

/**
 * Parse a postgres:// / postgresql:// connection string (the single
 * DATABASE_URL handed out by Neon/Supabase free tiers) into explicit pool
 * fields. Explicit fields (instead of passing the raw string to pg) let us
 * drop parameters pg does not understand (channel_binding, options=endpoint…)
 * and control TLS ourselves. Returns null for anything unusable.
 */
export function parseDatabaseUrl(raw: string | undefined): ResolvedPoolConfig | null {
  const value = (raw || '').trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return null;
  const host = decodeURIComponent(url.hostname || '');
  if (!host) return null;
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database) return null;
  const portRaw = Number.parseInt(url.port || '5432', 10);
  const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 5432;
  return {
    source: 'database_url',
    host,
    port,
    user: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    database,
    ssl: sslOptionForMode(url.searchParams.get('sslmode'), host),
    // Free tiers cap connections; Cloud Run may run several instances.
    max: 3,
  };
}

/**
 * Resolve Postgres config from the environment. A single DATABASE_URL
 * (Neon/Supabase free tier) wins over the five SQL_* variables (Cloud SQL);
 * SQL_* keeps working unchanged for existing deployments.
 */
export function resolvePoolConfig(
  env: Record<string, string | undefined> = process.env
): ResolvedPoolConfig | null {
  const databaseUrl = (env.DATABASE_URL || '').trim();
  if (databaseUrl) {
    const fromUrl = parseDatabaseUrl(databaseUrl);
    // A typo in the primary URL must not silently redirect writes to a
    // different SQL_* database configured as a fallback.
    if (!fromUrl) return null;
    return { ...fromUrl, max: parsePoolMax(env, fromUrl.max) };
  }
  const host = (env.SQL_HOST || '').trim();
  if (!host) return null;
  const portRaw = Number.parseInt((env.SQL_PORT || '').trim(), 10);
  const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 5432;
  const sslMode =
    (env.SQL_SSLMODE || '').trim() ||
    (/^(1|true|yes)$/i.test((env.SQL_SSL || '').trim()) ? 'require' : '');
  return {
    source: 'sql_env',
    host,
    port,
    user: (env.SQL_USER || '').trim() || undefined,
    password: env.SQL_PASSWORD || undefined,
    database: (env.SQL_DB_NAME || '').trim() || undefined,
    // SQL_* deployments (Cloud SQL) keep their previous no-TLS default
    // unless SQL_SSL / SQL_SSLMODE explicitly asks for it.
    ssl: sslMode ? sslOptionForMode(sslMode, host) : undefined,
    max: parsePoolMax(env, 5),
  };
}

export function isSqlConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return resolvePoolConfig(env) !== null;
}

export function isTransientPoolDisconnectError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code || '').toUpperCase();
  if (['57P01', '57P02', '57P03', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE'].includes(code)) {
    return true;
  }
  const msg = String((err as { message?: unknown }).message || '').toLowerCase();
  return TRANSIENT_POOL_ERROR_PATTERNS.some((pattern) => msg.includes(pattern));
}

export function attachPoolErrorHandler(
  targetPool: Pick<Pool, 'on'>,
  onFatalReset?: () => void
): void {
  targetPool.on('error', (err) => {
    // Cloud SQL Developer / scale-to-zero drops idle sockets quietly.
    // Reset cached pool reference so subsequent queries obtain a fresh connection
    // without crashing or emitting scary idle-client error stacks.
    onFatalReset?.();
    if (isTransientPoolDisconnectError(err)) {
      console.warn('SQL pool idle connection closed; pool will reconnect automatically on next query.');
      return;
    }
    const safeMsg = err instanceof Error ? err.message : 'Unknown SQL pool warning';
    console.warn(`SQL pool warning (${safeMsg}); resetting pool handle.`);
  });
}

let warnedInvalidDatabaseUrl = false;

export function resetPoolHandle(targetPool?: Pool): void {
  const stale = global._postgresPool;
  if (!stale) return;
  if (targetPool && stale !== targetPool) return;
  global._postgresPool = undefined;
  global._postgresDb = undefined;
  // Delay pool.end() briefly so any query already holding this reference
  // can finish instead of throwing "Cannot use a pool after calling end".
  const timer = setTimeout(() => {
    void stale.end().catch(() => {
      // ignore cleanup errors on already-terminated sockets
    });
  }, 5_000);
  timer.unref?.();
}

export const createPool = (): Pool | null => {
  const config = resolvePoolConfig();
  if (!config) {
    if ((process.env.DATABASE_URL || '').trim() && !warnedInvalidDatabaseUrl) {
      warnedInvalidDatabaseUrl = true;
      console.warn(
        'DATABASE_URL is set but is not a valid postgres:// connection string; ' +
          'community data will stay in local/ephemeral storage until it is fixed.'
      );
    }
    return null;
  }

  if (!global._postgresPool) {
    const newPool = new Pool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database,
      ...(config.ssl ? { ssl: config.ssl } : {}),
      max: config.max,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
      allowExitOnIdle: true,
      keepAlive: true,
      application_name: 'wfm-community-store',
    });

    attachPoolErrorHandler(newPool, () => {
      resetPoolHandle(newPool);
    });

    global._postgresPool = newPool;
  }

  return global._postgresPool;
};

export function getDb(): NodePgDatabase<typeof schema> | null {
  const pool = createPool();
  if (!pool) return null;
  if (!global._postgresDb) {
    global._postgresDb = drizzle(pool, { schema });
  }
  return global._postgresDb;
}

export const db: NodePgDatabase<typeof schema> = new Proxy(
  {} as NodePgDatabase<typeof schema>,
  {
    get(_target, prop, receiver) {
      const instance = getDb();
      if (!instance) {
        throw new Error('SQL database is not configured (set DATABASE_URL or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME).');
      }
      const value = Reflect.get(instance as object, prop, instance);
      return typeof value === 'function' ? value.bind(instance) : value;
    },
  }
);
