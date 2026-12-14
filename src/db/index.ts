import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresDb: NodePgDatabase<typeof schema> | undefined;
}

const TRANSIENT_POOL_ERROR_PATTERNS = [
  'connection terminated unexpectedly',
  'terminating connection due to administrator command',
  'econnreset',
  'etimedout',
  'epipe',
  'connection reset by peer',
  'server closed the connection unexpectedly',
];

export function isSqlConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean((env.SQL_HOST || '').trim());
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

export const createPool = (): Pool | null => {
  if (!isSqlConfigured()) {
    return null;
  }

  if (!global._postgresPool) {
    const newPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
      allowExitOnIdle: true,
      keepAlive: true,
    });

    attachPoolErrorHandler(newPool, () => {
      const stale = global._postgresPool;
      global._postgresPool = undefined;
      global._postgresDb = undefined;
      if (stale && stale === newPool) {
        void stale.end().catch(() => {
          // ignore cleanup errors on already-terminated sockets
        });
      }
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
        throw new Error('SQL database is not configured (SQL_HOST is unset).');
      }
      const value = Reflect.get(instance as object, prop, instance);
      return typeof value === 'function' ? value.bind(instance) : value;
    },
  }
);
