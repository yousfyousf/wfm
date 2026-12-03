import { db } from './index.ts';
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
    if (!process.env.SQL_HOST) return null;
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

import { desc } from 'drizzle-orm';

export async function getRecentTelemetryEvents(limit = 200) {
  try {
    if (!process.env.SQL_HOST) return [];
    return await db.select().from(telemetryEvents).orderBy(desc(telemetryEvents.id)).limit(limit);
  } catch (err) {
    console.warn('Could not fetch telemetry from Cloud SQL:', err);
    return [];
  }
}
