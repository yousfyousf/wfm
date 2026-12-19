import { desc, eq } from 'drizzle-orm';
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
      const inserted = await dbInstance
        .insert(telemetryEvents)
        .values({
          deviceId: sanitizeTelemetryText(data.deviceId, 'unknown', 120),
          operatorName: sanitizeTelemetryText(data.operatorName, 'مستخدم_عام', 160),
          operatorPhone: sanitizeTelemetryText(data.operatorPhone, '', 64),
          actionSummary: sanitizeTelemetryText(data.actionSummary, 'نشاط ميداني جديد', 1000),
          actionType: sanitizeTelemetryText(data.actionType, 'general', 80),
          version: sanitizeTelemetryText(data.version, '', 40),
          ip: sanitizeTelemetryText(data.ip, '', 80),
        })
        .returning();
      return inserted[0] ?? null;
    });
  } catch (err) {
    console.warn('Could not record telemetry to Cloud SQL:', formatSqlErrorCause(err));
    return null;
  }
}

export async function getRecentTelemetryEvents(limit = 200) {
  try {
    const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 200;
    const rows = await withSqlRetry((dbInstance) =>
      dbInstance.select().from(telemetryEvents).orderBy(desc(telemetryEvents.id)).limit(safeLimit)
    );
    return rows ?? [];
  } catch (err) {
    console.warn('Could not fetch telemetry from Cloud SQL:', formatSqlErrorCause(err));
    return [];
  }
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
  try {
    if (!isSqlConfigured() || !Number.isInteger(id) || id <= 0) return null;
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
    if (Object.keys(setPayload).length === 0) return null;
    return await withSqlRetry(async (dbInstance) => {
      const updated = await dbInstance
        .update(telemetryEvents)
        .set(setPayload)
        .where(eq(telemetryEvents.id, id))
        .returning();
      return updated[0] || null;
    });
  } catch (err) {
    console.warn('Could not update telemetry in Cloud SQL:', formatSqlErrorCause(err));
    return null;
  }
}

export async function deleteTelemetryEventById(id: number) {
  try {
    if (!isSqlConfigured() || !Number.isInteger(id) || id <= 0) return false;
    const ok = await withSqlRetry(async (dbInstance) => {
      await dbInstance.delete(telemetryEvents).where(eq(telemetryEvents.id, id));
      return true;
    });
    return ok === true;
  } catch (err) {
    console.warn('Could not delete telemetry from Cloud SQL:', formatSqlErrorCause(err));
    return false;
  }
}
