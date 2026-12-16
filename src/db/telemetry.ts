import { db, isSqlConfigured } from './index.ts';
import { telemetryEvents } from './schema.ts';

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
    if (!isSqlConfigured()) return null;
    const inserted = await db
      .insert(telemetryEvents)
      .values({
        deviceId: data.deviceId,
        operatorName: data.operatorName,
        operatorPhone: data.operatorPhone || '',
        actionSummary: data.actionSummary,
        actionType: data.actionType,
        version: data.version || '',
        ip: data.ip || '',
      })
      .returning();
    return inserted[0];
  } catch (err) {
    console.warn('Could not record telemetry to Cloud SQL:', err);
    return null;
  }
}

import { desc, eq } from 'drizzle-orm';

export async function getRecentTelemetryEvents(limit = 200) {
  try {
    if (!isSqlConfigured()) return [];
    return await db.select().from(telemetryEvents).orderBy(desc(telemetryEvents.id)).limit(limit);
  } catch (err) {
    console.warn('Could not fetch telemetry from Cloud SQL:', err);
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
    if (updates.operatorName !== undefined) setPayload.operatorName = updates.operatorName;
    if (updates.operatorPhone !== undefined) setPayload.operatorPhone = updates.operatorPhone;
    if (updates.actionSummary !== undefined) setPayload.actionSummary = updates.actionSummary;
    if (updates.actionType !== undefined) setPayload.actionType = updates.actionType;
    if (Object.keys(setPayload).length === 0) return null;
    const updated = await db
      .update(telemetryEvents)
      .set(setPayload)
      .where(eq(telemetryEvents.id, id))
      .returning();
    return updated[0] || null;
  } catch (err) {
    console.warn('Could not update telemetry in Cloud SQL:', err);
    return null;
  }
}

export async function deleteTelemetryEventById(id: number) {
  try {
    if (!isSqlConfigured() || !Number.isInteger(id) || id <= 0) return false;
    await db.delete(telemetryEvents).where(eq(telemetryEvents.id, id));
    return true;
  } catch (err) {
    console.warn('Could not delete telemetry from Cloud SQL:', err);
    return false;
  }
}
