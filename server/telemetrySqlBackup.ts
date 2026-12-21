import { mapSqlArchiveEvent, resolveEventIdentity, type ArchiveEvent } from './telemetryArchive.js';

export interface SqlTelemetryBackupRow {
  id: number;
  deviceId: string;
  operatorName: string;
  operatorPhone: string | null;
  actionSummary: string;
  actionType: string;
  version: string | null;
  timestamp: Date | string | null;
  ip: string | null;
}

export interface SqlTelemetryRestoreRow {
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

export interface TelemetryBackupSnapshot {
  events: unknown[];
  deletedIds: string[];
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

const timeOf = (value: unknown): number => {
  const parsed = value instanceof Date ? value.getTime() : Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Combine every SQL archive row with local-only metadata without truncating history. */
export function combineTelemetryBackupSnapshots(
  sqlRows: readonly SqlTelemetryBackupRow[],
  localSnapshot: unknown,
): TelemetryBackupSnapshot {
  const local = asRecord(localSnapshot) || {};
  const localEvents = Array.isArray(local.events) ? local.events : [];
  const byIdentity = new Map<string, Record<string, unknown>>();

  for (const row of sqlRows) {
    if (!Number.isSafeInteger(row.id) || row.id <= 0) continue;
    const mapped = mapSqlArchiveEvent(row as SqlTelemetryBackupRow & { id: number }) as unknown as Record<string, unknown>;
    byIdentity.set(resolveEventIdentity(mapped as unknown as ArchiveEvent), mapped);
  }

  for (const rawEvent of localEvents) {
    const event = asRecord(rawEvent);
    if (!event) continue;
    const identity = resolveEventIdentity(event as unknown as ArchiveEvent);
    if (!identity || identity === 'undefined') continue;
    const sqlEvent = byIdentity.get(identity);
    if (sqlEvent) {
      // PostgreSQL owns core event fields; keep local annotations absent from
      // that table, while using the canonical SQL ID for explicit restore.
      byIdentity.set(identity, {
        ...event,
        ...sqlEvent,
        id: sqlEvent.id,
        ...(event.eventId !== undefined ? { eventId: event.eventId } : {}),
        ...(event.localSeq !== undefined ? { localSeq: event.localSeq } : {}),
      });
    } else {
      byIdentity.set(identity, event);
    }
  }

  const events = [...byIdentity.values()].sort((a, b) => {
    const byTime = timeOf(b.timestamp) - timeOf(a.timestamp);
    if (byTime) return byTime;
    const aSqlId = Number(a.sqlRowId) || 0;
    const bSqlId = Number(b.sqlRowId) || 0;
    return bSqlId - aSqlId || String(b.id || '').localeCompare(String(a.id || ''));
  });
  const deletedIds = Array.isArray(local.deletedIds)
    ? [...new Set(local.deletedIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
    : [];
  return { events, deletedIds };
}

function requiredString(record: Record<string, unknown>, key: string, max: number): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) {
    throw new Error(`Invalid selected SQL telemetry field: ${key}.`);
  }
  return value;
}

function nullableString(record: Record<string, unknown>, key: string, max: number): string | null {
  const value = record[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) {
    throw new Error(`Invalid selected SQL telemetry field: ${key}.`);
  }
  return value;
}

/**
 * Select only SQL rows the owner explicitly checked. Existing-row handling is
 * left to the transactional database adapter, which inserts missing IDs only.
 */
export function selectSqlTelemetryRowsForRestore(
  rawSnapshot: unknown,
  selectedEventIds: readonly string[],
): SqlTelemetryRestoreRow[] {
  const snapshot = asRecord(rawSnapshot);
  if (!snapshot || !Array.isArray(snapshot.events)) return [];
  const selected = new Set(selectedEventIds);
  if (selected.size === 0) return [];
  const deleted = new Set(Array.isArray(snapshot.deletedIds)
    ? snapshot.deletedIds.filter((id): id is string => typeof id === 'string')
    : []);
  const restoredIds = new Set<number>();
  const rows: SqlTelemetryRestoreRow[] = [];

  for (const rawEvent of snapshot.events) {
    const event = asRecord(rawEvent);
    if (!event) continue;
    const sqlRowId = Number(event.sqlRowId);
    if (!Number.isSafeInteger(sqlRowId) || sqlRowId <= 0 || sqlRowId > 2_147_483_647) continue;
    const canonicalId = `sql_${sqlRowId}`;
    const archivedId = typeof event.id === 'string' ? event.id : '';
    if (!selected.has(canonicalId) && !selected.has(archivedId)) continue;
    if (archivedId.startsWith('sql_') && archivedId !== canonicalId) {
      throw new Error('Selected SQL telemetry ID does not match its archived row ID.');
    }
    if (deleted.has(canonicalId) || deleted.has(String(event.id))) continue;
    if (restoredIds.has(sqlRowId)) throw new Error(`Duplicate selected SQL telemetry row: ${canonicalId}.`);

    const timestampValue = event.timestamp;
    let timestamp: Date | null = null;
    if (timestampValue !== null && timestampValue !== undefined) {
      const parsed = timestampValue instanceof Date ? new Date(timestampValue) : new Date(String(timestampValue));
      if (!Number.isFinite(parsed.getTime())) throw new Error(`Invalid selected SQL telemetry timestamp: ${canonicalId}.`);
      timestamp = parsed;
    }
    rows.push({
      id: sqlRowId,
      deviceId: requiredString(event, 'deviceId', 120),
      operatorName: requiredString(event, 'operatorName', 160),
      operatorPhone: nullableString(event, 'operatorPhone', 64),
      actionSummary: requiredString(event, 'actionSummary', 1000),
      actionType: requiredString(event, 'actionType', 80),
      version: nullableString(event, 'version', 40),
      timestamp,
      ip: nullableString(event, 'ip', 80),
    });
    restoredIds.add(sqlRowId);
  }
  return rows;
}
