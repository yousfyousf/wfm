import { and, asc, desc, eq, gte, gt, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import { getDb, isSqlConfigured, isTransientPoolDisconnectError, resetPoolHandle } from './index.ts';
import { telemetryEvents } from './schema.ts';

/** Strip NUL bytes (PG 22021) and normalize nullable inputs to strings. */
export function sanitizeTelemetryText(value: unknown, fallback = '', maxLen = 4000): string {
  const cleaned = String(value ?? '').replace(/\0/g, '');
  const trimmed = cleaned.trim();
  const text = trimmed || fallback;
  return text.length > maxLen ? text.slice(0, maxLen) : text;
}

/** Extract the underlying Postgres error code/message from a DrizzleQueryError. */
export function formatSqlErrorCause(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err ?? 'Unknown error');
  const rec = err as { code?: unknown; message?: unknown; cause?: unknown };
  const cause = (rec.cause && typeof rec.cause === 'object' ? rec.cause : null) as
    | { code?: unknown; message?: unknown; detail?: unknown }
    | null;
  const code = String(cause?.code || rec.code || '').trim();
  const msg = String(cause?.message || rec.message || 'Unknown error').trim();
  const detail = String(cause?.detail || '').trim();
  return [code ? `[${code}]` : '', msg, detail ? `(${detail})` : ''].filter(Boolean).join(' ');
}

function isRetryableSqlError(err: unknown): boolean {
  if (isTransientPoolDisconnectError(err)) return true;
  if (err && typeof err === 'object' && 'cause' in err) {
    return isTransientPoolDisconnectError((err as { cause?: unknown }).cause);
  }
  return false;
}

async function withSqlRetry<T>(
  op: (dbInstance: NonNullable<ReturnType<typeof getDb>>) => Promise<T>,
  retries = 1
): Promise<T | null> {
  if (!isSqlConfigured()) return null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const dbInstance = getDb();
    if (!dbInstance) return null;
    try {
      return await op(dbInstance);
    } catch (err) {
      lastErr = err;
      if (attempt < retries && isRetryableSqlError(err)) {
        resetPoolHandle();
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function recordTelemetryEvent(data: {
  deviceId: string;
  operatorName: string;
  operatorPhone?: string;
  actionSummary: string;
  actionType: string;
  version?: string;
  ip?: string;
}) {
  try {
    return await withSqlRetry(async (dbInstance) => {
      return dbInstance.transaction(async (tx) => {
        // Serialize sequence allocation through commit. A plain SERIAL cursor
        // can skip a row if a lower id commits after a later id was polled.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(1464226637)`);
        const inserted = await tx
          .insert(telemetryEvents)
          .values({
            deviceId: sanitizeTelemetryText(data.deviceId, 'unknown', 120),
            operatorName: sanitizeTelemetryText(data.operatorName, 'مستخدم_عام', 160),
            operatorPhone: sanitizeTelemetryText(data.operatorPhone, '', 64),
            actionSummary: sanitizeTelemetryText(data.actionSummary, 'نشاط ميداني', 1000),
            actionType: sanitizeTelemetryText(data.actionType, 'general', 80),
            version: sanitizeTelemetryText(data.version, '', 40),
            ip: sanitizeTelemetryText(data.ip, '', 80),
          })
          .returning();
        return inserted[0] ?? null;
      });
    });
  } catch (err) {
    console.warn('Could not record telemetry to Cloud SQL:', formatSqlErrorCause(err));
    return null;
  }
}

export async function getRecentTelemetryEvents(limit = 200) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 200;
  const rows = await withSqlRetry((dbInstance) =>
    dbInstance.select().from(telemetryEvents).orderBy(desc(telemetryEvents.id)).limit(safeLimit)
  );
  return rows ?? [];
}

export async function exportAllTelemetryEventsForBackup() {
  if (!isSqlConfigured()) return null;
  const rows = await withSqlRetry((dbInstance) =>
    dbInstance.select().from(telemetryEvents).orderBy(asc(telemetryEvents.id))
  );
  if (!rows) throw new Error('SQL telemetry archive is configured but unavailable for backup.');
  return rows;
}

export interface TelemetrySqlRestoreRow {
  id: number;
  deviceId: string;
  operatorName: string;
  operatorPhone: string | null;
  actionSummary: string;
  actionType: string;
  version: string | null;
  timestamp: Date | null;
  ip: string | null;
}

/** Insert only absent SQL IDs. Existing rows are never replaced by an older backup. */
export async function restoreMissingTelemetryEventsFromBackup(
  rows: readonly TelemetrySqlRestoreRow[],
): Promise<number> {
  if (rows.length === 0) return 0;
  if (!isSqlConfigured()) throw new Error('SQL telemetry storage is not configured for restore.');
  const dbInstance = getDb();
  if (!dbInstance) throw new Error('SQL telemetry storage is unavailable for restore.');

  return dbInstance.transaction(async (tx) => {
    // Use the same transaction-scoped lock as event creation so an explicit
    // historical ID cannot race a new serial allocation.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(1464226637)`);
    let restored = 0;
    for (let offset = 0; offset < rows.length; offset += 250) {
      const batch = rows.slice(offset, offset + 250).map((row) => ({
        id: row.id,
        deviceId: row.deviceId,
        operatorName: row.operatorName,
        operatorPhone: row.operatorPhone,
        actionSummary: row.actionSummary,
        actionType: row.actionType,
        version: row.version,
        timestamp: row.timestamp,
        ip: row.ip,
      }));
      const inserted = await tx
        .insert(telemetryEvents)
        .values(batch)
        .onConflictDoNothing({ target: telemetryEvents.id })
        .returning({ id: telemetryEvents.id });
      restored += inserted.length;
    }
    await tx.execute(sql`SELECT setval(
      pg_get_serial_sequence('telemetry_events', 'id'),
      GREATEST(COALESCE((SELECT MAX(id) FROM telemetry_events), 1), 1),
      EXISTS (SELECT 1 FROM telemetry_events)
    )`);
    return restored;
  });
}

export async function getTelemetryEventById(id: number) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const rows = await withSqlRetry((dbInstance) =>
    dbInstance.select().from(telemetryEvents).where(eq(telemetryEvents.id, id)).limit(1)
  );
  return rows?.[0] ?? null;
}

export interface TelemetryArchiveQuery {
  search?: string;
  category?: string;
  from?: Date;
  to?: Date;
  sort?: 'newest' | 'oldest' | 'action' | 'operator';
  page?: number;
  pageSize?: number;
  snapshotMaxId?: number;
}

function buildTelemetryWhere(query: TelemetryArchiveQuery, snapshotMaxId?: number): SQL | undefined {
  const clauses: SQL[] = [];
  const search = sanitizeTelemetryText(query.search, '', 120).toLowerCase();
  if (search) {
    const pattern = `%${search}%`;
    clauses.push(or(
      ilike(telemetryEvents.operatorName, pattern),
      ilike(telemetryEvents.operatorPhone, pattern),
      ilike(telemetryEvents.deviceId, pattern),
      ilike(telemetryEvents.actionSummary, pattern),
      ilike(telemetryEvents.actionType, pattern),
      ilike(telemetryEvents.ip, pattern),
    )!);
  }
  if (query.from && Number.isFinite(query.from.getTime())) clauses.push(gte(telemetryEvents.timestamp, query.from));
  if (query.to && Number.isFinite(query.to.getTime())) clauses.push(lte(telemetryEvents.timestamp, query.to));

  const categoryPatterns: Record<string, string[]> = {
    CREATE: ['create', 'created', 'add', 'insert', 'new'],
    UPDATE: ['update', 'updated', 'edit', 'modified'],
    DELETE: ['delete', 'deleted', 'remove'],
    LOGIN: ['login', 'session', 'auth'],
    EXPORT: ['export', 'download'],
    SETTINGS: ['setting', 'config', 'preference'],
    SECURITY: ['security', 'ban', 'unban', 'password', 'block'],
  };
  const patterns = categoryPatterns[String(query.category || '').toUpperCase()];
  if (patterns?.length) {
    clauses.push(or(...patterns.map((value) => ilike(telemetryEvents.actionType, `%${value}%`)))!);
  }
  if (Number.isSafeInteger(snapshotMaxId) && (snapshotMaxId as number) >= 0) {
    clauses.push(lte(telemetryEvents.id, snapshotMaxId as number));
  }
  return clauses.length ? and(...clauses) : undefined;
}

/** Return only rows after the monotonic SQL id cursor; null means SQL is not configured. */
export async function getTelemetryEventsAfterCursor(afterId: number, limit = 200) {
  if (!isSqlConfigured()) return null;
  const safeAfterId = Number.isSafeInteger(afterId) && afterId > 0 ? afterId : 0;
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 500) : 200;
  const rows = await withSqlRetry((dbInstance) =>
    dbInstance
      .select()
      .from(telemetryEvents)
      .where(gt(telemetryEvents.id, safeAfterId))
      .orderBy(asc(telemetryEvents.id))
      .limit(safeLimit + 1)
  );
  const fetched = rows ?? [];
  const events = fetched.slice(0, safeLimit);
  return {
    events,
    nextCursor: events.length ? events[events.length - 1]!.id : safeAfterId,
    hasMore: fetched.length > safeLimit,
  };
}

/** Fetch an archive page against a fixed id high-water mark. */
export async function getTelemetryArchivePage(query: TelemetryArchiveQuery) {
  if (!isSqlConfigured()) return null;
  const page = Number.isSafeInteger(query.page) && (query.page as number) > 0 ? query.page as number : 1;
  const pageSize = Number.isSafeInteger(query.pageSize) && (query.pageSize as number) > 0
    ? Math.min(query.pageSize as number, 500)
    : 50;
  const maxResult = query.snapshotMaxId === undefined
    ? await withSqlRetry((dbInstance) => dbInstance.select({
        maxId: sql<string>`COALESCE(MAX(${telemetryEvents.id}), 0)::text`,
      }).from(telemetryEvents))
    : null;
  const snapshotMaxId = query.snapshotMaxId === undefined
    ? Number(maxResult?.[0]?.maxId || 0)
    : Number.isSafeInteger(query.snapshotMaxId) ? Math.max(0, query.snapshotMaxId) : 0;
  const where = buildTelemetryWhere(query, snapshotMaxId);
  const stats = await withSqlRetry((dbInstance) => dbInstance.select({
    total: sql<string>`COUNT(*)::text`,
    uniqueDevices: sql<string>`COUNT(DISTINCT ${telemetryEvents.deviceId})::text`,
  }).from(telemetryEvents).where(where));
  const sort = query.sort || 'newest';
  const order = sort === 'oldest'
    ? [asc(telemetryEvents.timestamp), asc(telemetryEvents.id)]
    : sort === 'action'
      ? [asc(telemetryEvents.actionType), desc(telemetryEvents.timestamp), desc(telemetryEvents.id)]
      : sort === 'operator'
        ? [asc(telemetryEvents.operatorName), desc(telemetryEvents.timestamp), desc(telemetryEvents.id)]
        : [desc(telemetryEvents.timestamp), desc(telemetryEvents.id)];
  const events = await withSqlRetry((dbInstance) =>
    dbInstance
      .select()
      .from(telemetryEvents)
      .where(where)
      .orderBy(...order)
      .limit(pageSize)
      .offset((page - 1) * pageSize)
  );
  const total = Number(stats?.[0]?.total || 0);
  return {
    events: events ?? [],
    total,
    uniqueDevices: Number(stats?.[0]?.uniqueDevices || 0),
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
    snapshotMaxId,
  };
}

export async function updateTelemetryEventById(
  id: number,
  updates: {
    operatorName?: string;
    operatorPhone?: string;
    actionSummary?: string;
    actionType?: string;
  }
) {
  if (!isSqlConfigured()) throw new Error('SQL telemetry storage is unavailable for event update.');
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid SQL telemetry event id.');
  const setPayload: Partial<typeof telemetryEvents.$inferInsert> = {};
  if (updates.operatorName !== undefined) {
    setPayload.operatorName = sanitizeTelemetryText(updates.operatorName, 'مستخدم_عام', 160);
  }
  if (updates.operatorPhone !== undefined) {
    setPayload.operatorPhone = sanitizeTelemetryText(updates.operatorPhone, '', 64);
  }
  if (updates.actionSummary !== undefined) {
    setPayload.actionSummary = sanitizeTelemetryText(updates.actionSummary, 'نشاط ميداني جديد', 1000);
  }
  if (updates.actionType !== undefined) {
    setPayload.actionType = sanitizeTelemetryText(updates.actionType, 'general', 80);
  }
  if (Object.keys(setPayload).length === 0) throw new Error('No telemetry event fields were provided for update.');
  const updated = await withSqlRetry(async (dbInstance) => {
    const rows = await dbInstance
      .update(telemetryEvents)
      .set(setPayload)
      .where(eq(telemetryEvents.id, id))
      .returning();
    return rows[0] || null;
  });
  if (!updated) throw new Error(`SQL telemetry event ${id} was not updated.`);
  return updated;
}

export async function deleteTelemetryEventById(id: number) {
  if (!isSqlConfigured()) throw new Error('SQL telemetry storage is unavailable for event deletion.');
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid SQL telemetry event id.');
  const rows = await withSqlRetry((dbInstance) =>
    dbInstance.delete(telemetryEvents).where(eq(telemetryEvents.id, id)).returning({ id: telemetryEvents.id })
  );
  if (!rows?.length) throw new Error(`SQL telemetry event ${id} was not deleted.`);
  return true;
}
