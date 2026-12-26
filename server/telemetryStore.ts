import crypto from 'node:crypto';
import {
  atomicWriteJsonSync,
  readJsonWithBackupFallback,
} from './persistentJsonStore.js';
import { sanitizePhoneField, sanitizeTextField } from './securityUtils.js';
import {
  createDurableVersionTracker,
  type DurableCollectionLoadResult,
  type KnownDurableVersion,
} from './durableAdapter.js';

/**
 * Durable collection storage (Postgres via DATABASE_URL/SQL_*), shared with
 * the social store. Approvals/bans MUST survive Cloud Run republishes: they
 * used to live only in a JSON file under the ephemeral container filesystem
 * (/tmp on Cloud Run), so a republish silently forgot every approved user
 * (and every ban) while their client still held a signed session token.
 */
export interface DurableCollectionAdapter {
  loadCollection(collection: string): Promise<unknown>;
  /** May return the new durable version so refreshes skip our own payload. */
  save(collection: string, data: unknown): Promise<string | number | void>;
  /**
   * Version-checked load (egress guard): unchanged collections transfer no
   * payload. Optional — adapters without it keep load-every-time behavior.
   */
  loadCollectionIfChanged?(
    collection: string,
    knownVersion: KnownDurableVersion
  ): Promise<DurableCollectionLoadResult>;
}

function createDurableSaver(
  adapter: DurableCollectionAdapter | undefined,
  collection: string,
  tracker?: ReturnType<typeof createDurableVersionTracker>
) {
  let pending: Promise<void> = Promise.resolve();
  let lastError: Error | null = null;
  return {
    schedule(data: unknown) {
      if (!adapter) return;
      const snapshot = JSON.parse(JSON.stringify(data)) as unknown;
      pending = pending
        .then(async () => {
          tracker?.noteSaved(await adapter.save(collection, snapshot));
        })
        .catch((err) => {
          tracker?.noteSaveFailed();
          lastError = err instanceof Error ? err : new Error(String(err));
        });
    },
    async flush(): Promise<void> {
      await pending;
      if (lastError) {
        const err = lastError;
        lastError = null;
        throw err;
      }
    },
  };
}

import {
  type TelemetryFieldChange,
  type TelemetryReportSnapshot,
  type StoredTelemetryEvent,
  type PublicTelemetryEvent,
  type TelemetryPatchInput,
  sanitizeChangesList,
  sanitizeReportSnapshot,
  sanitizeTelemetryMetadata,
  toPublicTelemetryEvent,
  type SqlTelemetryRow,
  DISALLOWED_OBJECT_KEYS,
  MAX_STORED_EVENTS,
  MAX_DELETED_TOMBSTONES,
} from './telemetryTypes.js';
export {
  type TelemetryFieldChange,
  type TelemetryReportSnapshot,
  type StoredTelemetryEvent,
  type PublicTelemetryEvent,
  type TelemetryPatchInput,
  sanitizeChangesList,
  sanitizeReportSnapshot,
  sanitizeTelemetryMetadata,
  toPublicTelemetryEvent,
  type SqlTelemetryRow,
} from './telemetryTypes.js';

export function createTelemetryStore(options?: {
  persistFilePath?: string;
  durableAdapter?: DurableCollectionAdapter;
}) {
  const persistFilePath = options?.persistFilePath;
  const telemetryVersion = createDurableVersionTracker('telemetryEvents');
  const durableSaver = createDurableSaver(options?.durableAdapter, 'telemetryEvents', telemetryVersion);
  let events: StoredTelemetryEvent[] = [];
  let deletedIds: string[] = [];
  let localPersistenceError: Error | null = null;
  let localSequence = 0;

  const parsePayload = (parsed: { events?: unknown; deletedIds?: unknown } | null) => {
      if (!parsed || typeof parsed !== 'object') return;

      if (Array.isArray(parsed.events)) {
        events = parsed.events
          .filter((item): item is StoredTelemetryEvent => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
          .slice(0, MAX_STORED_EVENTS)
          .map((item) => ({
            id: sanitizeTextField(item.id, 90) || `evt_${crypto.randomBytes(6).toString('hex')}`,
            ...(item.eventId ? { eventId: sanitizeTextField(item.eventId, 90) } : {}),
            ...(typeof item.sqlRowId === 'number' && Number.isFinite(item.sqlRowId)
              ? { sqlRowId: item.sqlRowId }
              : {}),
            localSeq: Number.isSafeInteger(item.localSeq) && Number(item.localSeq) > 0
              ? (localSequence = Math.max(localSequence, Number(item.localSeq)), Number(item.localSeq))
              : ++localSequence,
            deviceId: sanitizeTextField(item.deviceId, 64) || 'unknown_device',
            operatorName: sanitizeTextField(item.operatorName, 100) || 'مستخدم_عام',
            operatorPhone: sanitizePhoneField(item.operatorPhone, 30),
            actionSummary: sanitizeTextField(item.actionSummary, 400) || 'نشاط ميداني',
            actionType: sanitizeTextField(item.actionType, 50) || 'general',
            version: sanitizeTextField(item.version, 24) || '1.0.0',
            timestamp:
              typeof item.timestamp === 'string' && !Number.isNaN(new Date(item.timestamp).getTime())
                ? new Date(item.timestamp).toISOString()
                : new Date().toISOString(),
            ...(item.workOrder ? { workOrder: sanitizeTextField(item.workOrder, 100) } : {}),
            ...(item.reportId ? { reportId: sanitizeTextField(item.reportId, 80) } : {}),
            ...(item.changes ? { changes: sanitizeChangesList(item.changes) } : {}),
            ...(item.report ? { report: sanitizeReportSnapshot(item.report) } : {}),
            ...(item.metadata ? { metadata: sanitizeTelemetryMetadata(item.metadata) } : {}),
            ...(item.ownerNotes ? { ownerNotes: sanitizeTextField(item.ownerNotes, 500) } : {}),
            ...(item.editedAt ? { editedAt: sanitizeTextField(item.editedAt, 40) } : {}),
          }));
      }
      if (Array.isArray(parsed.deletedIds)) {
        deletedIds = parsed.deletedIds
          .map((id) => sanitizeTextField(id, 90))
          .filter(Boolean)
          .slice(-MAX_DELETED_TOMBSTONES);
      }
  };

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      const { data: parsed } = readJsonWithBackupFallback<{ events?: unknown; deletedIds?: unknown }>(
        persistFilePath
      );
      parsePayload(parsed);
    } catch {
      // ignore disk read errors
    }
  };

  const snapshotPayload = () => ({
    events: events.slice(0, MAX_STORED_EVENTS).map(toPublicTelemetryEvent),
    deletedIds: deletedIds.slice(-MAX_DELETED_TOMBSTONES),
  });

  const saveToDisk = () => {
    durableSaver.schedule(snapshotPayload());
    if (!persistFilePath) return;
    try {
      atomicWriteJsonSync(persistFilePath, snapshotPayload());
      localPersistenceError = null;
    } catch (err) {
      localPersistenceError = err instanceof Error ? err : new Error(String(err));
    }
  };

  /** Merge the Neon/Postgres copy (other instances / after republish). */
  const mergeDurable = async (): Promise<boolean> => {
    if (!options?.durableAdapter) return false;
    // Version-checked: unchanged durable copy transfers no payload and is
    // not re-merged/re-saved (re-saving would bump the version and force
    // a full reload on the next 15s tick, forever).
    const loaded = await telemetryVersion.load(options.durableAdapter);
    if (!loaded.changed) return true;
    const remote = loaded.payload as
      | { events?: unknown; deletedIds?: unknown }
      | null;
    if (!remote) {
      if (events.length > 0 || deletedIds.length > 0) saveToDisk();
      return true;
    }
    const localEvents = events;
    const localDeleted = deletedIds;
    events = [];
    deletedIds = [];
    parsePayload(remote);
    const byId = new Map<string, StoredTelemetryEvent>();
    for (const ev of [...events, ...localEvents]) {
      const prev = byId.get(ev.id);
      if (!prev || Date.parse(ev.editedAt || ev.timestamp) >= Date.parse(prev.editedAt || prev.timestamp))
        byId.set(ev.id, ev);
    }
    deletedIds = [...new Set([...deletedIds, ...localDeleted])].slice(-MAX_DELETED_TOMBSTONES);
    const dead = new Set(deletedIds);
    events = [...byId.values()]
      .filter((ev) => !dead.has(ev.id) && !(ev.eventId && dead.has(ev.eventId)))
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, MAX_STORED_EVENTS);
    saveToDisk();
    return true;
  };
  const initDurable = async (): Promise<{ durable: boolean }> => ({
    durable: await mergeDurable(),
  });
  const refreshFromDurable = async (): Promise<void> => {
    await mergeDurable().catch(() => undefined);
  };

  loadFromDisk();

  const recordEvent = (params: {
    eventId?: string;
    deviceId: string;
    operatorName: string;
    operatorPhone: string;
    actionSummary: string;
    actionType: string;
    version: string;
    timestamp?: string;
    ip?: string;
    workOrder?: string;
    reportId?: string;
    changes?: unknown;
    report?: unknown;
    metadata?: unknown;
  }): StoredTelemetryEvent => {
    const nowIso =
      params.timestamp && !Number.isNaN(new Date(params.timestamp).getTime())
        ? new Date(params.timestamp).toISOString()
        : new Date().toISOString();
    const cleanEventId = params.eventId ? sanitizeTextField(params.eventId, 90) : undefined;
    if (cleanEventId && deletedIds.includes(cleanEventId)) {
      return {
        id: cleanEventId,
        eventId: cleanEventId,
        deviceId: sanitizeTextField(params.deviceId, 64) || 'unknown_device',
        operatorName: sanitizeTextField(params.operatorName, 100) || 'مستخدم_عام',
        operatorPhone: sanitizePhoneField(params.operatorPhone, 30),
        actionSummary: sanitizeTextField(params.actionSummary, 400) || 'نشاط ميداني جديد',
        actionType: sanitizeTextField(params.actionType, 50) || 'general',
        version: sanitizeTextField(params.version, 24) || '1.0.0',
        timestamp: nowIso,
      };
    }
    const cleanWorkOrder = params.workOrder ? sanitizeTextField(params.workOrder, 100) : undefined;
    const cleanReportId = params.reportId ? sanitizeTextField(params.reportId, 80) : undefined;
    const cleanChanges = sanitizeChangesList(params.changes);
    const cleanReport = sanitizeReportSnapshot(params.report);
    const cleanMetadata = sanitizeTelemetryMetadata(params.metadata);

    const existing = events.find((item) => {
      if (cleanEventId && (item.eventId === cleanEventId || item.id === cleanEventId)) {
        return true;
      }
      return (
        item.deviceId === params.deviceId &&
        item.operatorName === params.operatorName &&
        item.actionSummary === params.actionSummary &&
        Math.abs(new Date(item.timestamp).getTime() - new Date(nowIso).getTime()) < 2500
      );
    });

    if (existing) {
      let upgraded = false;
      if (cleanWorkOrder && !existing.workOrder) {
        existing.workOrder = cleanWorkOrder;
        upgraded = true;
      }
      if (cleanReportId && !existing.reportId) {
        existing.reportId = cleanReportId;
        upgraded = true;
      }
      if (cleanChanges && (!existing.changes || existing.changes.length === 0)) {
        existing.changes = cleanChanges;
        upgraded = true;
      }
      if (cleanReport && !existing.report) {
        existing.report = cleanReport;
        upgraded = true;
      }
      if (cleanMetadata && !existing.metadata) {
        existing.metadata = cleanMetadata;
        upgraded = true;
      }
      if (upgraded) saveToDisk();
      return existing;
    }

    const id = cleanEventId || `evt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const entry: StoredTelemetryEvent = {
      id,
      ...(cleanEventId ? { eventId: cleanEventId } : {}),
      localSeq: ++localSequence,
      deviceId: sanitizeTextField(params.deviceId, 64) || 'unknown_device',
      operatorName: sanitizeTextField(params.operatorName, 100) || 'مستخدم_عام',
      operatorPhone: sanitizePhoneField(params.operatorPhone, 30),
      actionSummary: sanitizeTextField(params.actionSummary, 400) || 'نشاط ميداني جديد',
      actionType: sanitizeTextField(params.actionType, 50) || 'general',
      version: sanitizeTextField(params.version, 24) || '1.0.0',
      timestamp: nowIso,
      ip: params.ip,
      ...(cleanWorkOrder || cleanReport?.workOrder
        ? { workOrder: cleanWorkOrder || cleanReport?.workOrder }
        : {}),
      ...(cleanReportId || cleanReport?.id ? { reportId: cleanReportId || cleanReport?.id } : {}),
      ...(cleanChanges ? { changes: cleanChanges } : {}),
      ...(cleanReport ? { report: cleanReport } : {}),
      ...(cleanMetadata ? { metadata: cleanMetadata } : {}),
    };

    events.unshift(entry);
    if (events.length > MAX_STORED_EVENTS) {
      events.pop();
    }
    saveToDisk();
    return entry;
  };

  const buildSqlEventCandidate = (
    sqlEv: SqlTelemetryRow,
    fallbackVersion: string
  ): StoredTelemetryEvent => {
    const timeStr = sqlEv.timestamp
      ? new Date(sqlEv.timestamp).toISOString()
      : new Date().toISOString();
    return {
      id: `sql_${sqlEv.id}`,
      sqlRowId: sqlEv.id,
      deviceId: sanitizeTextField(sqlEv.deviceId, 64) || 'unknown_device',
      operatorName: sanitizeTextField(sqlEv.operatorName, 100) || 'مستخدم_عام',
      operatorPhone: sanitizePhoneField(sqlEv.operatorPhone || '', 30),
      actionSummary: sanitizeTextField(sqlEv.actionSummary, 400) || 'نشاط ميداني',
      actionType: sanitizeTextField(sqlEv.actionType, 50) || 'general',
      version: sanitizeTextField(sqlEv.version || fallbackVersion, 24) || fallbackVersion,
      timestamp: timeStr,
    };
  };

  const mergeWithSqlEvents = (
    sqlEvents: SqlTelemetryRow[],
    fallbackVersion: string
  ): PublicTelemetryEvent[] => {
    const deletedSet = new Set(deletedIds);
    const combined: StoredTelemetryEvent[] = events.filter(
      (ev) => !deletedSet.has(ev.id) && !(ev.sqlRowId && deletedSet.has(`sql_${ev.sqlRowId}`))
    );

    for (const sqlEv of sqlEvents) {
      const sqlId = `sql_${sqlEv.id}`;
      if (deletedSet.has(sqlId)) continue;
      const candidate = buildSqlEventCandidate(sqlEv, fallbackVersion);

      const matched = combined.find(
        (c) =>
          c.id === sqlId ||
          c.sqlRowId === sqlEv.id ||
          (c.deviceId === candidate.deviceId &&
            c.actionSummary === candidate.actionSummary &&
            Math.abs(new Date(c.timestamp).getTime() - new Date(candidate.timestamp).getTime()) < 2500)
      );
      if (matched) {
        if (!matched.sqlRowId) matched.sqlRowId = sqlEv.id;
      } else {
        combined.push(candidate);
      }
    }

    combined.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime() ||
        (b.sqlRowId || 0) - (a.sqlRowId || 0) || b.id.localeCompare(a.id)
    );
    return combined.map(toPublicTelemetryEvent);
  };

  const updateEvent = (
    rawTargetId: string,
    patch: TelemetryPatchInput,
    options?: { sqlEvents?: SqlTelemetryRow[]; fallbackVersion?: string }
  ): PublicTelemetryEvent | null => {
    const targetId = sanitizeTextField(rawTargetId, 90);
    if (!targetId) return null;

    let target = events.find(
      (ev) =>
        ev.id === targetId ||
        ev.eventId === targetId ||
        `sql_${ev.sqlRowId}` === targetId
    );

    // Promote matched historical SQL event into local store so owner edits persist
    if (!target && targetId.startsWith('sql_') && options?.sqlEvents) {
      const numericId = Number(targetId.slice(4));
      const sqlMatch = options.sqlEvents.find((row) => row.id === numericId);
      if (sqlMatch) {
        target = buildSqlEventCandidate(sqlMatch, options.fallbackVersion || '1.0.0');
        events.unshift(target);
        if (events.length > MAX_STORED_EVENTS) events.pop();
      }
    }

    if (!target) return null;

    const prevSnapshot: Record<string, string> = {
      operatorName: target.operatorName || '',
      operatorPhone: target.operatorPhone || '',
      actionSummary: target.actionSummary || '',
      actionType: target.actionType || '',
      workOrder: target.workOrder || '',
      ownerNotes: target.ownerNotes || '',
      contractor: target.report?.contractor || '',
      reportType: target.report?.reportType || '',
      location: target.report?.location || '',
      reportWorkOrder: target.report?.workOrder || '',
      operationDate: target.report?.operationDate || '',
      operationStartTime: target.report?.operationStartTime || '',
      whatsappReceivedTime: target.report?.whatsappReceivedTime || '',
      assignmentDate: target.report?.assignmentDate || '',
      assignmentTime: target.report?.assignmentTime || '',
      assignmentDelayMinutes:
        typeof target.report?.assignmentDelayMinutes === 'number'
          ? String(target.report.assignmentDelayMinutes)
          : '',
      reportIssue: target.report?.reportIssue || '',
      assignmentIssue: target.report?.assignmentIssue || '',
    };

    if (patch.operatorName !== undefined) {
      const nextName = sanitizeTextField(patch.operatorName, 100);
      if (nextName) target.operatorName = nextName;
    }
    if (patch.operatorPhone !== undefined) {
      target.operatorPhone = sanitizePhoneField(patch.operatorPhone, 30);
    }
    if (patch.actionSummary !== undefined) {
      const nextSummary = sanitizeTextField(patch.actionSummary, 400);
      if (nextSummary) target.actionSummary = nextSummary;
    }
    if (patch.actionType !== undefined) {
      const nextType = sanitizeTextField(patch.actionType, 50);
      if (nextType) target.actionType = nextType;
    }
    if (patch.workOrder !== undefined) {
      const nextWo = sanitizeTextField(patch.workOrder, 100);
      target.workOrder = nextWo || undefined;
    }
    if (patch.ownerNotes !== undefined) {
      const nextNotes = sanitizeTextField(patch.ownerNotes, 500);
      target.ownerNotes = nextNotes || undefined;
    }

    if (patch.report && typeof patch.report === 'object' && !Array.isArray(patch.report)) {
      const mergedReport: TelemetryReportSnapshot = { ...(target.report || {}) };
      const r = patch.report as Record<string, unknown>;
      const strKeys: Array<[keyof Omit<TelemetryReportSnapshot, 'assignmentDelayMinutes'>, number]> = [
        ['contractor', 120],
        ['reportType', 120],
        ['location', 180],
        ['workOrder', 100],
        ['operationDate', 32],
        ['operationStartTime', 20],
        ['whatsappReceivedTime', 20],
        ['assignmentDate', 32],
        ['assignmentTime', 20],
        ['reportIssue', 260],
        ['assignmentIssue', 260],
        ['monthYear', 24],
      ];
      for (const [k, maxLen] of strKeys) {
        if (r[k] !== undefined) {
          const cleanVal = sanitizeTextField(r[k], maxLen);
          if (cleanVal) {
            mergedReport[k] = cleanVal;
          } else {
            delete mergedReport[k];
          }
        }
      }
      if (r.assignmentDelayMinutes !== undefined) {
        const num = Number(r.assignmentDelayMinutes);
        if (Number.isFinite(num)) {
          mergedReport.assignmentDelayMinutes = Math.max(0, Math.min(100_000, Math.round(num)));
        }
      }
      if (mergedReport.workOrder && patch.workOrder === undefined) {
        target.workOrder = mergedReport.workOrder;
      } else if (patch.workOrder !== undefined && target.workOrder) {
        mergedReport.workOrder = target.workOrder;
      }
      target.report = Object.keys(mergedReport).length > 0 ? mergedReport : undefined;
    }

    const nextSnapshot: Record<string, string> = {
      operatorName: target.operatorName || '',
      operatorPhone: target.operatorPhone || '',
      actionSummary: target.actionSummary || '',
      actionType: target.actionType || '',
      workOrder: target.workOrder || '',
      ownerNotes: target.ownerNotes || '',
      contractor: target.report?.contractor || '',
      reportType: target.report?.reportType || '',
      location: target.report?.location || '',
      reportWorkOrder: target.report?.workOrder || '',
      operationDate: target.report?.operationDate || '',
      operationStartTime: target.report?.operationStartTime || '',
      whatsappReceivedTime: target.report?.whatsappReceivedTime || '',
      assignmentDate: target.report?.assignmentDate || '',
      assignmentTime: target.report?.assignmentTime || '',
      assignmentDelayMinutes:
        typeof target.report?.assignmentDelayMinutes === 'number'
          ? String(target.report.assignmentDelayMinutes)
          : '',
      reportIssue: target.report?.reportIssue || '',
      assignmentIssue: target.report?.assignmentIssue || '',
    };

    const diffFields: Array<[keyof typeof prevSnapshot, string, string]> = [
      ['operatorName', 'operatorName', 'اسم المشغل'],
      ['operatorPhone', 'operatorPhone', 'رقم الجوال'],
      ['actionType', 'actionType', 'نوع الإجراء'],
      ['actionSummary', 'actionSummary', 'ملخص الحركة'],
      ['workOrder', 'workOrder', 'رقم أمر العمل'],
      ['ownerNotes', 'ownerNotes', 'ملاحظات المالك'],
      ['contractor', 'report.contractor', 'المقاول'],
      ['reportType', 'report.reportType', 'نوع البلاغ'],
      ['location', 'report.location', 'الموقع'],
      ['operationDate', 'report.operationDate', 'تاريخ العملية'],
      ['operationStartTime', 'report.operationStartTime', 'وقت بدء العملية'],
      ['whatsappReceivedTime', 'report.whatsappReceivedTime', 'وقت الاستلام بالواتساب'],
      ['assignmentDate', 'report.assignmentDate', 'تاريخ الإسناد'],
      ['assignmentTime', 'report.assignmentTime', 'وقت الإسناد'],
      ['assignmentDelayMinutes', 'report.assignmentDelayMinutes', 'مدة التأخير'],
      ['reportIssue', 'report.reportIssue', 'مشكلة البلاغ'],
      ['assignmentIssue', 'report.assignmentIssue', 'مشكلة الإسناد'],
    ];

    const autoDiffs: TelemetryFieldChange[] = [];
    for (const [snapKey, fieldName, label] of diffFields) {
      const oldVal = prevSnapshot[snapKey];
      const newVal = nextSnapshot[snapKey];
      if (oldVal !== newVal) {
        autoDiffs.push({
          field: fieldName,
          label,
          oldValue: oldVal || '—',
          newValue: newVal || '—',
        });
      }
    }

    if (autoDiffs.length > 0) {
      target.changes = [...(target.changes || []), ...autoDiffs].slice(-50);
    }

    target.editedAt = new Date().toISOString();
    saveToDisk();
    return toPublicTelemetryEvent(target);
  };

  const deleteEvent = (rawTargetId: string): { deleted: boolean; sqlRowId?: number } => {
    const targetId = sanitizeTextField(rawTargetId, 90);
    if (!targetId) return { deleted: false };

    let sqlRowId: number | undefined;
    if (targetId.startsWith('sql_')) {
      const n = Number(targetId.slice(4));
      if (Number.isInteger(n) && n > 0) sqlRowId = n;
    }

    const idx = events.findIndex(
      (ev) =>
        ev.id === targetId ||
        ev.eventId === targetId ||
        `sql_${ev.sqlRowId}` === targetId
    );

    let removed = false;
    if (idx !== -1) {
      const [item] = events.splice(idx, 1);
      if (item.sqlRowId) sqlRowId = item.sqlRowId;
      deletedIds.push(item.id);
      if (item.eventId) deletedIds.push(item.eventId);
      if (item.sqlRowId) deletedIds.push(`sql_${item.sqlRowId}`);
      removed = true;
    }

    if (sqlRowId !== undefined) {
      deletedIds.push(`sql_${sqlRowId}`);
      removed = true;
    }

    if (removed) {
      deletedIds = [...new Set(deletedIds)].slice(-MAX_DELETED_TOMBSTONES);
      saveToDisk();
    }

    return { deleted: removed, sqlRowId };
  };

  const deleteEvents = (
    rawTargetIds: unknown[]
  ): { deletedCount: number; deletedIds: string[]; sqlRowIds: number[] } => {
    const cleanTargets = Array.from(
      new Set(
        (Array.isArray(rawTargetIds) ? rawTargetIds : [])
          .map((id) => sanitizeTextField(id, 90))
          .filter(Boolean)
      )
    ).slice(0, 500);

    if (cleanTargets.length === 0) {
      return { deletedCount: 0, deletedIds: [], sqlRowIds: [] };
    }

    const removedIds: string[] = [];
    const sqlRowIdsSet = new Set<number>();

    for (const targetId of cleanTargets) {
      let matchedSqlId: number | undefined;
      if (targetId.startsWith('sql_')) {
        const n = Number(targetId.slice(4));
        if (Number.isInteger(n) && n > 0) matchedSqlId = n;
      }

      const idx = events.findIndex(
        (ev) =>
          ev.id === targetId ||
          ev.eventId === targetId ||
          (typeof ev.sqlRowId === 'number' && `sql_${ev.sqlRowId}` === targetId)
      );

      if (idx !== -1) {
        const [item] = events.splice(idx, 1);
        if (item.sqlRowId) matchedSqlId = item.sqlRowId;
        deletedIds.push(item.id);
        if (item.eventId) deletedIds.push(item.eventId);
        if (item.sqlRowId) deletedIds.push(`sql_${item.sqlRowId}`);
        removedIds.push(item.id);
      } else if (matchedSqlId !== undefined) {
        deletedIds.push(`sql_${matchedSqlId}`);
        removedIds.push(targetId);
      }

      if (matchedSqlId !== undefined) {
        sqlRowIdsSet.add(matchedSqlId);
      }
    }

    if (removedIds.length > 0) {
      deletedIds = [...new Set(deletedIds)].slice(-MAX_DELETED_TOMBSTONES);
      saveToDisk();
    }

    return {
      deletedCount: removedIds.length,
      deletedIds: removedIds,
      sqlRowIds: Array.from(sqlRowIdsSet),
    };
  };

  const exportBackupSnapshot = () => ({
    events: events.slice(0, MAX_STORED_EVENTS).map(toPublicTelemetryEvent),
    deletedIds: deletedIds.slice(-MAX_DELETED_TOMBSTONES),
  });
  /** A selected event may clear only its own deletion markers during restore. */
  const importBackupMerge = (raw: unknown, selectedEventIds: readonly string[] = []): number => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 0;
    const source = raw as { events?: unknown; deletedIds?: unknown };
    const currentEvents = events;
    const currentDeleted = deletedIds;
    events = [];
    deletedIds = [];
    parsePayload(source);
    const backupEvents = events;
    const backupDeleted = deletedIds;
    events = currentEvents;
    deletedIds = currentDeleted;

    const backupDead = new Set(backupDeleted);
    const activeBackupEvents = backupEvents.filter((event) => {
      const ids = [event.id, event.eventId, event.sqlRowId ? `sql_${event.sqlRowId}` : undefined].filter(Boolean) as string[];
      return !ids.some((id) => backupDead.has(id));
    });
    const selected = new Set(selectedEventIds);
    const explicitlyRevivedIds = new Set(activeBackupEvents.flatMap((event) => {
      const ids = [event.id, event.eventId, event.sqlRowId ? `sql_${event.sqlRowId}` : undefined].filter(Boolean) as string[];
      return ids.some((id) => selected.has(id)) ? ids : [];
    }));
    const byId = new Map<string, StoredTelemetryEvent>();
    for (const event of [...currentEvents, ...activeBackupEvents]) {
      const previous = byId.get(event.id);
      if (!previous || Date.parse(event.editedAt || event.timestamp) >= Date.parse(previous.editedAt || previous.timestamp)) {
        byId.set(event.id, event);
      }
    }
    deletedIds = [...new Set([
      ...currentDeleted.filter((id) => !explicitlyRevivedIds.has(id)),
      ...backupDeleted,
    ])].slice(-MAX_DELETED_TOMBSTONES);
    const dead = new Set(deletedIds);
    events = [...byId.values()]
      .filter((event) => ![event.id, event.eventId, event.sqlRowId ? `sql_${event.sqlRowId}` : undefined]
        .some((id) => id && dead.has(id)))
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, MAX_STORED_EVENTS);
    saveToDisk();
    return activeBackupEvents.length;
  };
  const listAll = () => events.map(toPublicTelemetryEvent);
  const listAllForArchive = () => events.map((event) => ({
    ...toPublicTelemetryEvent(event),
    ...(Number.isSafeInteger(event.localSeq) ? { localSeq: event.localSeq } : {}),
  }));
  const getLocalCursor = () => localSequence;
  const getLocalEventsAfterCursor = (after: number, limit = 500) => {
    const cursor = Number.isSafeInteger(after) && after > 0 ? after : 0;
    const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 500) : 200;
    const pending = events
      .filter((event) => Number.isSafeInteger(event.localSeq) && event.localSeq! > cursor)
      .sort((a, b) => (a.localSeq || 0) - (b.localSeq || 0));
    const selected = pending.slice(0, safeLimit);
    return {
      events: selected.map(toPublicTelemetryEvent),
      nextCursor: selected.length ? selected[selected.length - 1]!.localSeq! : cursor,
      hasMore: pending.length > safeLimit,
    };
  };

  return {
    recordEvent,
    mergeWithSqlEvents,
    updateEvent,
    deleteEvent,
    deleteEvents,
    listAll,
    listAllForArchive,
    getLocalCursor,
    getLocalEventsAfterCursor,
    exportBackupSnapshot,
    importBackupMerge,
    initDurable,
    refreshFromDurable,
    flushPersistence: async () => {
      await durableSaver.flush();
      if (!options?.durableAdapter && localPersistenceError) throw localPersistenceError;
    },
  };
}

export interface StoredWorkspaceReport {
  id: string;
  contractor: string;
  reportType: string;
  location: string;
  workOrder: string;
  operationDate: string;
  operationStartTime: string;
  whatsappReceivedTime: string;
  assignmentDate: string;
  assignmentTime: string;
  reportIssue: string;
  assignmentDelayMinutes: number;
  assignmentIssue: string;
  beforeImageDataUrl: string;
  beforeImageName: string;
  afterImageDataUrl: string;
  afterImageName: string;
  customValues?: Record<string, string>;
  monthYear: string;
  createdAt: string;
  updatedAt?: string;
  operatorName?: string;
  operatorPhone?: string;
  updatedByName?: string;
  updatedByPhone?: string;
  programName?: string;
  columnTitles?: Record<string, string>;
}

export interface StoredWorkspaceCustomColumn {
  id: string;
  name: string;
  type?: 'text' | 'image' | 'date' | 'number' | 'time';
}

export interface StoredWorkspaceActivityLog {
  id: string;
  timestamp: string;
  displayDate: string;
  displayTime: string;
  action: 'create' | 'update' | 'delete' | 'import';
  workOrder: string;
  reportId?: string;
  contractor?: string;
  location?: string;
  reportType?: string;
  monthYear?: string;
  title: string;
  summary: string;
  changes?: TelemetryFieldChange[];
  operatorName?: string;
  operatorPhone?: string;
}

export interface StoredAppearanceSnapshot {
  preset?: string;
  accentColor?: string;
  brandIcon?: string;
  glassIntensity?: string;
  lowSpecMode?: boolean;
  lowSpecModeSource?: 'auto' | 'manual';
  cursorStyle?: string;
  cursorEnabled?: boolean;
  updatedAt?: string;
}

export interface StoredAnalyticsPanelSnapshot {
  id: string;
  visible: boolean;
  order: number;
}

export interface StoredUserWorkspace {
  userKey: string;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  version: string;
  programName?: string;
  columnTitles?: Record<string, string>;
  columnOrder?: string[];
  hiddenColumns?: string[];
  analyticsPanels?: StoredAnalyticsPanelSnapshot[];
  appearance?: StoredAppearanceSnapshot;
  preferencesUpdatedAt?: string;
  lastSyncedAt: string;
  reports: StoredWorkspaceReport[];
  customColumns: StoredWorkspaceCustomColumn[];
  activityLogs: StoredWorkspaceActivityLog[];
  ownerDeletedReportIds?: string[];
  pendingDualDeleteIds?: string[];
  templateSchemas?: Record<string, unknown> | unknown[];
  customTemplates?: unknown[];
  templateReports?: Record<string, StoredWorkspaceReport[]>;
  notes?: unknown[];
}

export interface PublicUserWorkspaceSummary {
  userKey: string;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  version: string;
  programName?: string;
  columnTitles?: Record<string, string>;
  lastSyncedAt: string;
  reportsCount: number;
  customColumnsCount: number;
  activityLogsCount: number;
}

const MAX_USER_WORKSPACES = 100;
const MAX_REPORTS_PER_WORKSPACE = 10_000;
const MAX_CUSTOM_COLS_PER_WORKSPACE = 60;
const MAX_ACTIVITY_LOGS_PER_WORKSPACE = 500;
const MAX_INLINE_IMAGE_LEN = 260_000;

function sanitizeWorkspaceReport(raw: unknown): StoredWorkspaceReport | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = sanitizeTextField(r.id, 80);
  if (!id) return null;

  const beforeImgRaw = typeof r.beforeImageDataUrl === 'string' ? r.beforeImageDataUrl : '';
  const afterImgRaw = typeof r.afterImageDataUrl === 'string' ? r.afterImageDataUrl : '';
  const safeBeforeImg =
    beforeImgRaw.startsWith('data:image/') && beforeImgRaw.length <= MAX_INLINE_IMAGE_LEN
      ? beforeImgRaw
      : '';
  const safeAfterImg =
    afterImgRaw.startsWith('data:image/') && afterImgRaw.length <= MAX_INLINE_IMAGE_LEN
      ? afterImgRaw
      : '';

  let customValues: Record<string, string> | undefined;
  if (r.customValues && typeof r.customValues === 'object' && !Array.isArray(r.customValues)) {
    const cleanedCv: Record<string, string> = {};
    let cvCount = 0;
    for (const [k, v] of Object.entries(r.customValues as Record<string, unknown>)) {
      if (cvCount >= 60) break;
      if (DISALLOWED_OBJECT_KEYS.has(k)) continue;
      const safeKey = sanitizeTextField(k, 80);
      if (!safeKey || typeof v !== 'string') continue;
      if (v.startsWith('data:image/')) {
        if (v.length <= MAX_INLINE_IMAGE_LEN) {
          cleanedCv[safeKey] = v;
          cvCount += 1;
        }
      } else {
        cleanedCv[safeKey] = sanitizeTextField(v, 300);
        cvCount += 1;
      }
    }
    if (cvCount > 0) customValues = cleanedCv;
  }

  const delayNum = Number(r.assignmentDelayMinutes);
  const opName = sanitizeTextField(r.operatorName, 100);
  const opPhone = sanitizePhoneField(r.operatorPhone, 30);
  const updName = sanitizeTextField(r.updatedByName, 100);
  const updPhone = sanitizePhoneField(r.updatedByPhone, 30);
  const progName = sanitizeTextField(r.programName, 80);

  let colTitles: Record<string, string> | undefined;
  if (r.columnTitles && typeof r.columnTitles === 'object' && !Array.isArray(r.columnTitles)) {
    const titlesMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.columnTitles as Record<string, unknown>)) {
      if (typeof v === 'string') {
        const cleanT = sanitizeTextField(v, 60);
        if (cleanT) titlesMap[k] = cleanT;
      }
    }
    if (Object.keys(titlesMap).length > 0) colTitles = titlesMap;
  }

  const safeCreatedAt = sanitizeTextField(r.createdAt, 40) || new Date().toISOString();
  const safeUpdatedAt =
    typeof r.updatedAt === 'string' && !Number.isNaN(Date.parse(r.updatedAt))
      ? new Date(r.updatedAt).toISOString()
      : undefined;

  return {
    id,
    contractor: sanitizeTextField(r.contractor, 120),
    reportType: sanitizeTextField(r.reportType, 120),
    location: sanitizeTextField(r.location, 180),
    workOrder: sanitizeTextField(r.workOrder, 100),
    operationDate: sanitizeTextField(r.operationDate, 32),
    operationStartTime: sanitizeTextField(r.operationStartTime, 20),
    whatsappReceivedTime: sanitizeTextField(r.whatsappReceivedTime, 20),
    assignmentDate: sanitizeTextField(r.assignmentDate, 32),
    assignmentTime: sanitizeTextField(r.assignmentTime, 20),
    reportIssue: sanitizeTextField(r.reportIssue, 300),
    assignmentDelayMinutes: Number.isFinite(delayNum)
      ? Math.max(0, Math.min(100_000, Math.round(delayNum)))
      : 0,
    assignmentIssue: sanitizeTextField(r.assignmentIssue, 300),
    beforeImageDataUrl: safeBeforeImg,
    beforeImageName: sanitizeTextField(r.beforeImageName, 120),
    afterImageDataUrl: safeAfterImg,
    afterImageName: sanitizeTextField(r.afterImageName, 120),
    ...(customValues ? { customValues } : {}),
    monthYear: sanitizeTextField(r.monthYear, 24),
    createdAt: safeCreatedAt,
    ...(safeUpdatedAt ? { updatedAt: safeUpdatedAt } : {}),
    ...(opName ? { operatorName: opName } : {}),
    ...(opPhone ? { operatorPhone: opPhone } : {}),
    ...(updName ? { updatedByName: updName } : {}),
    ...(updPhone ? { updatedByPhone: updPhone } : {}),
    ...(progName ? { programName: progName } : {}),
    ...(colTitles ? { columnTitles: colTitles } : {}),
  };
}

function sanitizeWorkspaceCustomColumns(raw: unknown): StoredWorkspaceCustomColumn[] {
  if (!Array.isArray(raw)) return [];
  const cols: StoredWorkspaceCustomColumn[] = [];
  for (const item of raw.slice(0, MAX_CUSTOM_COLS_PER_WORKSPACE)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const c = item as Record<string, unknown>;
    const id = sanitizeTextField(c.id, 80);
    const name = sanitizeTextField(c.name, 100);
    if (!id || !name) continue;
    const t = c.type;
    const safeType =
      t === 'image' || t === 'date' || t === 'number' || t === 'time' || t === 'text'
        ? t
        : 'text';
    cols.push({ id, name, type: safeType });
  }
  return cols;
}

function sanitizeWorkspaceActivityLogs(raw: unknown): StoredWorkspaceActivityLog[] {
  if (!Array.isArray(raw)) return [];
  const logs: StoredWorkspaceActivityLog[] = [];
  for (const item of raw.slice(0, MAX_ACTIVITY_LOGS_PER_WORKSPACE)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const l = item as Record<string, unknown>;
    const id = sanitizeTextField(l.id, 90);
    const summary = sanitizeTextField(l.summary, 400);
    if (!id && !summary) continue;
    const actionRaw = l.action;
    const safeAction =
      actionRaw === 'create' ||
      actionRaw === 'update' ||
      actionRaw === 'delete' ||
      actionRaw === 'import'
        ? actionRaw
        : 'update';
    const changes = sanitizeChangesList(l.changes);
    logs.push({
      id: id || `act_${logs.length + 1}`,
      timestamp: sanitizeTextField(l.timestamp, 40) || new Date().toISOString(),
      displayDate: sanitizeTextField(l.displayDate, 24),
      displayTime: sanitizeTextField(l.displayTime, 24),
      action: safeAction,
      workOrder: sanitizeTextField(l.workOrder, 100) || '—',
      ...(l.reportId ? { reportId: sanitizeTextField(l.reportId, 80) } : {}),
      ...(l.contractor ? { contractor: sanitizeTextField(l.contractor, 120) } : {}),
      ...(l.location ? { location: sanitizeTextField(l.location, 180) } : {}),
      ...(l.reportType ? { reportType: sanitizeTextField(l.reportType, 120) } : {}),
      ...(l.monthYear ? { monthYear: sanitizeTextField(l.monthYear, 24) } : {}),
      title: sanitizeTextField(l.title, 160) || summary,
      summary: summary || sanitizeTextField(l.title, 400),
      ...(changes ? { changes } : {}),
      ...(l.operatorName ? { operatorName: sanitizeTextField(l.operatorName, 100) } : {}),
      ...(l.operatorPhone ? { operatorPhone: sanitizePhoneField(l.operatorPhone, 30) } : {}),
    });
  }
  return logs;
}

function sanitizeIdList(raw: unknown, limit = 1000): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw.slice(0, limit)) {
    const clean = sanitizeTextField(item, 80);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function sanitizeColumnTitlesMap(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const titlesMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (DISALLOWED_OBJECT_KEYS.has(k)) continue;
    if (typeof v === 'string') {
      const cleanK = sanitizeTextField(k, 60);
      const cleanT = sanitizeTextField(v, 60);
      if (cleanK && cleanT) titlesMap[cleanK] = cleanT;
    }
  }
  return Object.keys(titlesMap).length > 0 ? titlesMap : undefined;
}

function sanitizeTemplatePayloadList(raw: unknown, limit = 50): unknown[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, limit).filter((item) => item && typeof item === 'object');
}

function sanitizeNotesPayloadList(raw: unknown, limit = 100): unknown[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, limit).filter((item) => item && typeof item === 'object');
}

export function normalizeIdentityName(raw?: unknown): string {
  return sanitizeTextField(raw, 100).replace(/\s+/g, ' ').trim().toLowerCase();
}

function normalizeDigitScript(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeCanonicalPhoneForMatch(raw?: unknown): string {
  const preNormalized = typeof raw === 'string' ? normalizeDigitScript(raw) : raw;
  const digits = sanitizePhoneField(preNormalized, 30).replace(/\D/g, '');
  if (digits.length < 7) return '';
  if (digits.startsWith('00966') && digits.length >= 14) {
    return `966${digits.slice(5)}`;
  }
  if (digits.startsWith('05') && digits.length === 10) {
    return `966${digits.slice(1)}`;
  }
  if (digits.startsWith('5') && digits.length === 9) {
    return `966${digits}`;
  }
  return digits;
}

function sanitizeTemplateSchemasPayload(raw: unknown): Record<string, unknown> | unknown[] | undefined {
  if (Array.isArray(raw)) {
    const arr = raw.slice(0, 60).filter((item) => item && typeof item === 'object');
    return arr.length > 0 ? arr : undefined;
  }
  if (raw && typeof raw === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (count >= 60 || DISALLOWED_OBJECT_KEYS.has(k)) continue;
      const cleanK = sanitizeTextField(k, 80);
      if (!cleanK || !v || typeof v !== 'object' || Array.isArray(v)) continue;
      out[cleanK] = v;
      count += 1;
    }
    return count > 0 ? out : undefined;
  }
  return undefined;
}

function sanitizeTemplateReportsPayload(
  raw: unknown
): Record<string, StoredWorkspaceReport[]> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, StoredWorkspaceReport[]> = {};
  let tabCount = 0;
  for (const [tabId, list] of Object.entries(raw as Record<string, unknown>)) {
    if (tabCount >= 40 || DISALLOWED_OBJECT_KEYS.has(tabId)) continue;
    const cleanTabId = sanitizeTextField(tabId, 80);
    if (!cleanTabId || !Array.isArray(list)) continue;
    out[cleanTabId] = list
      .slice(0, 2000)
      .map(sanitizeWorkspaceReport)
      .filter((item): item is StoredWorkspaceReport => item !== null);
    tabCount += 1;
  }
  return tabCount > 0 ? out : undefined;
}

function parseIsoTimestampMs(raw?: unknown): number {
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

function isIncomingVersionNewer(existing: unknown, incoming: unknown): boolean {
  const prev = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? (existing as Record<string, unknown>)
    : {};
  const next = incoming && typeof incoming === 'object' && !Array.isArray(incoming)
    ? (incoming as Record<string, unknown>)
    : {};
  const prevTime = parseIsoTimestampMs(prev.updatedAt) || parseIsoTimestampMs(prev.createdAt);
  const nextTime = parseIsoTimestampMs(next.updatedAt) || parseIsoTimestampMs(next.createdAt);
  if (prevTime !== nextTime) return nextTime > prevTime;
  const prevRevision = Number.isSafeInteger(prev.revision) ? Number(prev.revision) : -1;
  const nextRevision = Number.isSafeInteger(next.revision) ? Number(next.revision) : -1;
  return nextRevision > prevRevision;
}

function mergeVersionedObjectMaps(...values: unknown[]): Record<string, unknown> | undefined {
  const merged: Record<string, unknown> = {};
  for (const value of values) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    for (const [key, candidate] of Object.entries(value as Record<string, unknown>)) {
      if (DISALLOWED_OBJECT_KEYS.has(key) || !candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
      if (!(key in merged) || isIncomingVersionNewer(merged[key], candidate)) merged[key] = candidate;
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function mergeVersionedTemplateLists(...values: unknown[][]): unknown[] {
  const byId = new Map<string, unknown>();
  for (const value of values) {
    for (const candidate of value) {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
      const id = sanitizeTextField((candidate as Record<string, unknown>).id, 80);
      if (!id) continue;
      const previous = byId.get(id);
      if (!previous || isIncomingVersionNewer(previous, candidate)) byId.set(id, candidate);
    }
  }
  return Array.from(byId.values()).slice(0, 50);
}

function getWorkspaceReportTimestampMs(rep: { updatedAt?: string; createdAt?: string }): number {
  return parseIsoTimestampMs(rep.updatedAt) || parseIsoTimestampMs(rep.createdAt) || 0;
}

function buildServerReportContentDateKey(rep: StoredWorkspaceReport): string {
  const wo = (rep.workOrder || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const opDate = (rep.operationDate || '').trim();
  if (wo && wo !== '—' && opDate) {
    return `wod::${wo}::${opDate}`;
  }
  return [
    (rep.contractor || '').trim().toLowerCase(),
    (rep.reportType || '').trim().toLowerCase(),
    (rep.location || '').trim().toLowerCase(),
    wo,
    opDate,
    (rep.operationStartTime || '').trim(),
    (rep.assignmentDate || '').trim(),
    (rep.assignmentTime || '').trim(),
  ].join('§');
}

function enrichReportImagesIfMissing(
  winner: StoredWorkspaceReport,
  loser: StoredWorkspaceReport
): StoredWorkspaceReport {
  const merged = { ...winner };
  if (!merged.beforeImageDataUrl && loser.beforeImageDataUrl) {
    merged.beforeImageDataUrl = loser.beforeImageDataUrl;
    if (!merged.beforeImageName && loser.beforeImageName) {
      merged.beforeImageName = loser.beforeImageName;
    }
  }
  if (!merged.afterImageDataUrl && loser.afterImageDataUrl) {
    merged.afterImageDataUrl = loser.afterImageDataUrl;
    if (!merged.afterImageName && loser.afterImageName) {
      merged.afterImageName = loser.afterImageName;
    }
  }
  if (loser.customValues) {
    const cv = { ...(merged.customValues || {}) };
    for (const [k, v] of Object.entries(loser.customValues)) {
      if (typeof v === 'string' && v.startsWith('data:image/') && !cv[k]) {
        cv[k] = v;
      }
    }
    if (Object.keys(cv).length > 0) merged.customValues = cv;
  }
  return merged;
}

function pickNewerWorkspaceReport(
  current: StoredWorkspaceReport | undefined,
  candidate: StoredWorkspaceReport
): StoredWorkspaceReport {
  if (!current) return candidate;
  const currentTs = getWorkspaceReportTimestampMs(current);
  const candidateTs = getWorkspaceReportTimestampMs(candidate);
  const winner = candidateTs > currentTs ? candidate : current;
  const loser = winner === candidate ? current : candidate;
  return enrichReportImagesIfMissing(winner, loser);
}

function foldDeduplicatedWorkspaceReports(
  targetList: StoredWorkspaceReport[],
  ownerDeletedSet: Set<string>,
  identity: { operatorName: string; operatorPhone: string },
  limit = MAX_REPORTS_PER_WORKSPACE
): StoredWorkspaceReport[] {
  const byId = new Map<string, StoredWorkspaceReport>();
  const idByContentKey = new Map<string, string>();

  for (const rawRep of targetList) {
    if (!rawRep || !rawRep.id || ownerDeletedSet.has(rawRep.id)) continue;
    const stamped: StoredWorkspaceReport = {
      ...rawRep,
      operatorName: rawRep.operatorName || identity.operatorName || undefined,
      operatorPhone: rawRep.operatorPhone || identity.operatorPhone || undefined,
    };
    const contentKey = buildServerReportContentDateKey(stamped);
    const existingByContentId = contentKey ? idByContentKey.get(contentKey) : undefined;
    const canonicalId = byId.has(stamped.id)
      ? stamped.id
      : existingByContentId || stamped.id;

    const merged = pickNewerWorkspaceReport(byId.get(canonicalId), {
      ...stamped,
      id: canonicalId,
    });
    byId.set(canonicalId, merged);
    if (contentKey) {
      idByContentKey.set(contentKey, canonicalId);
    }
  }

  return Array.from(byId.values()).slice(0, limit);
}

function sanitizeSafeIsoTimestamp(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function sanitizeStringArrayList(raw: unknown, maxItems = 120, maxLen = 80): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, maxItems)) {
    if (typeof item !== 'string') continue;
    const clean = sanitizeTextField(item, maxLen);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function sanitizeAnalyticsPanelsSnapshot(
  raw: unknown
): StoredAnalyticsPanelSnapshot[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const allowedIds = new Set(['contractor_inspector', 'by_type', 'by_contractor', 'yearly_sla']);
  const out: StoredAnalyticsPanelSnapshot[] = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = sanitizeTextField(rec.id, 48);
    if (!id || !allowedIds.has(id)) continue;
    out.push({
      id,
      visible: typeof rec.visible === 'boolean' ? rec.visible : true,
      order:
        typeof rec.order === 'number' && Number.isFinite(rec.order)
          ? Math.max(0, Math.min(20, Math.round(rec.order)))
          : out.length,
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeAppearanceSnapshot(raw: unknown): StoredAppearanceSnapshot | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const out: StoredAppearanceSnapshot = {};

  const allowedPresets = new Set([
    'dark-glass',
    'light-glass',
    'royal-blue',
    'emerald-glass',
    'violet-glass',
    'amber-glass',
  ]);
  const allowedIcons = new Set(['shield']);
  const allowedGlass = new Set(['subtle', 'balanced', 'vivid']);
  const allowedCursors = new Set([
    'ethereal-orb',
    'precision-dot',
    'soft-ring',
    'wameed-mini',
    'system',
  ]);

  if (typeof rec.preset === 'string' && allowedPresets.has(rec.preset)) {
    out.preset = rec.preset;
  }
  if (typeof rec.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rec.accentColor.trim())) {
    out.accentColor = rec.accentColor.trim();
  }
  if (typeof rec.brandIcon === 'string' && allowedIcons.has(rec.brandIcon)) {
    out.brandIcon = 'shield';
  }
  if (typeof rec.glassIntensity === 'string' && allowedGlass.has(rec.glassIntensity)) {
    out.glassIntensity = rec.glassIntensity;
  }
  if (typeof rec.lowSpecMode === 'boolean') {
    out.lowSpecMode = rec.lowSpecMode;
  }
  if (rec.lowSpecModeSource === 'auto' || rec.lowSpecModeSource === 'manual') {
    out.lowSpecModeSource = rec.lowSpecModeSource;
  }
  if (typeof rec.cursorStyle === 'string' && allowedCursors.has(rec.cursorStyle)) {
    out.cursorStyle = rec.cursorStyle;
  }
  if (typeof rec.cursorEnabled === 'boolean') {
    out.cursorEnabled = rec.cursorEnabled;
  }
  const updatedAt = sanitizeSafeIsoTimestamp(rec.updatedAt);
  if (updatedAt) out.updatedAt = updatedAt;

  return Object.keys(out).length > 0 ? out : undefined;
}

function pickNewerSection<T extends { updatedAt?: string }>(
  candidates: Array<T | undefined>
): T | undefined {
  let best: T | undefined;
  let bestTs = -1;
  for (const item of candidates) {
    if (!item) continue;
    const ts = parseIsoTimestampMs(item.updatedAt);
    if (!best || ts > bestTs) {
      best = item;
      bestTs = ts;
    }
  }
  return best;
}

export function createUserWorkspacesStore(options?: {
  persistFilePath?: string;
  durableAdapter?: DurableCollectionAdapter;
}) {
  const persistFilePath = options?.persistFilePath;
  const workspacesVersion = createDurableVersionTracker('userWorkspaces');
  const durableSaver = createDurableSaver(options?.durableAdapter, 'userWorkspaces', workspacesVersion);
  const workspaces = new Map<string, StoredUserWorkspace>();
  let localPersistenceError: Error | null = null;

  const parseWorkspaceList = (parsed: unknown): StoredUserWorkspace[] => {
    const out: StoredUserWorkspace[] = [];
      if (Array.isArray(parsed)) {
        for (const entry of parsed.slice(0, MAX_USER_WORKSPACES)) {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
          const w = entry as Record<string, unknown>;
          const userKey = sanitizeTextField(w.userKey, 80);
          const deviceId = sanitizeTextField(w.deviceId || userKey, 64);
          if (!userKey || !deviceId) continue;
          const reports = Array.isArray(w.reports)
            ? w.reports
                .slice(0, MAX_REPORTS_PER_WORKSPACE)
                .map(sanitizeWorkspaceReport)
                .filter((item): item is StoredWorkspaceReport => item !== null)
            : [];
          const cleanProgramName = sanitizeTextField(w.programName, 80);
          const cleanColumnTitles = sanitizeColumnTitlesMap(w.columnTitles);
          const cleanColumnOrder = sanitizeStringArrayList(w.columnOrder, 100, 80);
          const cleanHiddenColumns = sanitizeStringArrayList(w.hiddenColumns, 100, 80);
          const cleanAnalyticsPanels = sanitizeAnalyticsPanelsSnapshot(w.analyticsPanels);
          const cleanAppearance = sanitizeAppearanceSnapshot(w.appearance);
          const cleanPrefsUpdatedAt = sanitizeSafeIsoTimestamp(w.preferencesUpdatedAt);
          const ownerDeletedReportIds = sanitizeIdList(w.ownerDeletedReportIds);
          const pendingDualDeleteIds = sanitizeIdList(w.pendingDualDeleteIds);
          const templateSchemas = sanitizeTemplateSchemasPayload(w.templateSchemas);
          const customTemplates = sanitizeTemplatePayloadList(w.customTemplates);
          const templateReports = sanitizeTemplateReportsPayload(w.templateReports);
          const notes = sanitizeNotesPayloadList(w.notes);
          out.push({
            userKey,
            deviceId,
            operatorName: sanitizeTextField(w.operatorName, 100) || 'مستخدم_عام',
            operatorPhone: sanitizePhoneField(w.operatorPhone, 30),
            version: sanitizeTextField(w.version, 24) || '1.0.0',
            ...(cleanProgramName ? { programName: cleanProgramName } : {}),
            ...(cleanColumnTitles ? { columnTitles: cleanColumnTitles } : {}),
            ...(cleanColumnOrder ? { columnOrder: cleanColumnOrder } : {}),
            ...(cleanHiddenColumns ? { hiddenColumns: cleanHiddenColumns } : {}),
            ...(cleanAnalyticsPanels ? { analyticsPanels: cleanAnalyticsPanels } : {}),
            ...(cleanAppearance ? { appearance: cleanAppearance } : {}),
            ...(cleanPrefsUpdatedAt ? { preferencesUpdatedAt: cleanPrefsUpdatedAt } : {}),
            lastSyncedAt: sanitizeTextField(w.lastSyncedAt, 40) || new Date().toISOString(),
            reports,
            customColumns: sanitizeWorkspaceCustomColumns(w.customColumns),
            activityLogs: sanitizeWorkspaceActivityLogs(w.activityLogs),
            ...(ownerDeletedReportIds.length > 0 ? { ownerDeletedReportIds } : {}),
            ...(pendingDualDeleteIds.length > 0 ? { pendingDualDeleteIds } : {}),
            ...(templateSchemas ? { templateSchemas } : {}),
            ...(customTemplates.length > 0 ? { customTemplates } : {}),
            ...(templateReports ? { templateReports } : {}),
            ...(notes.length > 0 ? { notes } : {}),
          });
        }
      }
    return out;
  };

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      const { data: parsed } = readJsonWithBackupFallback<unknown>(persistFilePath);
      for (const ws of parseWorkspaceList(parsed)) workspaces.set(ws.userKey, ws);
    } catch {
      // ignore disk load errors
    }
  };

  const saveToDisk = () => {
    const list = Array.from(workspaces.values()).slice(0, MAX_USER_WORKSPACES);
    durableSaver.schedule(list);
    if (!persistFilePath) return;
    try {
      atomicWriteJsonSync(persistFilePath, list);
      localPersistenceError = null;
    } catch (err) {
      localPersistenceError = err instanceof Error ? err : new Error(String(err));
    }
  };

  /**
   * Merge the Neon/Postgres copy: per workspace the newer snapshot wins
   * for preferences, reports/activity are unioned (newer report wins),
   * owner deletions from either side stay deleted. This is what makes
   * synced reports survive Cloud Run republishes and instance changes.
   */
  const mergeWorkspacePair = (
    a: StoredUserWorkspace,
    b: StoredUserWorkspace
  ): StoredUserWorkspace => {
    const newer =
      Date.parse(b.lastSyncedAt || '') >= Date.parse(a.lastSyncedAt || '') ? b : a;
    const older = newer === b ? a : b;
    const ownerDeleted = new Set([
      ...(a.ownerDeletedReportIds || []),
      ...(b.ownerDeletedReportIds || []),
    ]);
    const reportsById = new Map<string, StoredWorkspaceReport>();
    for (const rep of [...older.reports, ...newer.reports]) {
      const prev = reportsById.get(rep.id);
      if (!prev || getWorkspaceReportTimestampMs(rep) >= getWorkspaceReportTimestampMs(prev))
        reportsById.set(rep.id, rep);
    }
    const logsById = new Map<string, StoredWorkspaceActivityLog>();
    for (const log of [...older.activityLogs, ...newer.activityLogs]) logsById.set(log.id, log);
    const templateSchemas = mergeVersionedObjectMaps(a.templateSchemas, b.templateSchemas);
    const customTemplates = mergeVersionedTemplateLists(a.customTemplates || [], b.customTemplates || []);
    const templateReports: Record<string, StoredWorkspaceReport[]> = {};
    const templateIds = new Set([
      ...Object.keys(a.templateReports || {}),
      ...Object.keys(b.templateReports || {}),
    ]);
    for (const templateId of templateIds) {
      templateReports[templateId] = foldDeduplicatedWorkspaceReports(
        [
          ...(a.templateReports?.[templateId] || []),
          ...(b.templateReports?.[templateId] || []),
        ],
        ownerDeleted,
        { operatorName: newer.operatorName, operatorPhone: newer.operatorPhone },
        2000
      );
    }
    return {
      ...older,
      ...newer,
      reports: [...reportsById.values()]
        .filter((r) => !ownerDeleted.has(r.id))
        .slice(0, MAX_REPORTS_PER_WORKSPACE),
      activityLogs: [...logsById.values()].slice(-MAX_ACTIVITY_LOGS_PER_WORKSPACE),
      ...(ownerDeleted.size > 0 ? { ownerDeletedReportIds: [...ownerDeleted] } : {}),
      ...(templateSchemas ? { templateSchemas } : {}),
      ...(customTemplates.length > 0 ? { customTemplates } : {}),
      ...(Object.keys(templateReports).length > 0 ? { templateReports } : {}),
    };
  };

  /** Per-report tombstones are cleared only for exact report ids selected by the owner. */
  const importBackupMerge = (
    raw: unknown,
    options?: {
      accountKeyByLegacyKey?: ReadonlyMap<string, string>;
      restoreSelection?: readonly { userKey: string; id: string }[];
    }
  ): { workspaces: number; restoredReports: number } => {
    let restoredReports = 0;
    const selectedReports = new Set((options?.restoreSelection || []).map((item) => `${item.userKey}\u0000${item.id}`));
    for (const parsedWorkspace of parseWorkspaceList(raw)) {
      const stableKey =
        options?.accountKeyByLegacyKey?.get(parsedWorkspace.userKey) ||
        options?.accountKeyByLegacyKey?.get(parsedWorkspace.deviceId);
      const backupWorkspace = stableKey
        ? { ...parsedWorkspace, userKey: sanitizeTextField(stableKey, 80) || parsedWorkspace.userKey }
        : parsedWorkspace;
      const current = workspaces.get(backupWorkspace.userKey);
      const backupDeleted = new Set(backupWorkspace.ownerDeletedReportIds || []);
      if (!current) {
        const restored = {
          ...backupWorkspace,
          reports: backupWorkspace.reports.filter((report) => !backupDeleted.has(report.id)),
          ...(backupWorkspace.templateReports
            ? {
                templateReports: Object.fromEntries(
                  Object.entries(backupWorkspace.templateReports).map(([templateId, reports]) => [
                    templateId,
                    reports.filter((report) => !backupDeleted.has(report.id)),
                  ])
                ),
              }
            : {}),
        };
        restoredReports += restored.reports.length;
        workspaces.set(restored.userKey, restored);
        continue;
      }

      const backupActiveIds = new Set(
        [
          ...backupWorkspace.reports.map((report) => report.id),
          ...Object.values(backupWorkspace.templateReports || {}).flat().map((report) => report.id),
        ].filter((id) => !backupDeleted.has(id))
      );
      const selectedActiveIds = new Set([...backupActiveIds].filter((id) => selectedReports.has(`${backupWorkspace.userKey}\u0000${id}`)));
      const currentForRestore: StoredUserWorkspace = {
        ...current,
        ownerDeletedReportIds: (current.ownerDeletedReportIds || []).filter(
          (id) => !selectedActiveIds.has(id)
        ),
      };
      const merged = mergeWorkspacePair(currentForRestore, backupWorkspace);
      restoredReports += merged.reports.filter((report) => backupActiveIds.has(report.id)).length;
      workspaces.set(merged.userKey, merged);
    }
    if (restoredReports > 0 || Array.isArray(raw)) saveToDisk();
    return {
      workspaces: Array.isArray(raw) ? Math.min(raw.length, MAX_USER_WORKSPACES) : 0,
      restoredReports,
    };
  };

  const mergeDurable = async (): Promise<boolean> => {
    if (!options?.durableAdapter) return false;
    const loaded = await workspacesVersion.load(options.durableAdapter);
    if (!loaded.changed) return true;
    const remote = loaded.payload;
    if (!remote) {
      if (workspaces.size > 0) saveToDisk();
      return true;
    }
    for (const remoteWs of parseWorkspaceList(remote)) {
      const local = workspaces.get(remoteWs.userKey);
      workspaces.set(
        remoteWs.userKey,
        local ? mergeWorkspacePair(local, remoteWs) : remoteWs
      );
    }
    saveToDisk();
    return true;
  };
  const initDurable = async (): Promise<{ durable: boolean }> => ({
    durable: await mergeDurable(),
  });
  const refreshFromDurable = async (): Promise<void> => {
    await mergeDurable().catch(() => undefined);
  };

  loadFromDisk();

  const upsertWorkspace = (params: {
    ownerKey?: unknown;
    deviceId?: unknown;
    operatorName?: unknown;
    operatorPhone?: unknown;
    version?: unknown;
    programName?: unknown;
    columnTitles?: unknown;
    columnOrder?: unknown;
    hiddenColumns?: unknown;
    analyticsPanels?: unknown;
    appearance?: unknown;
    preferencesUpdatedAt?: unknown;
    reports?: unknown;
    customColumns?: unknown;
    activityLogs?: unknown;
    templateSchemas?: unknown;
    customTemplates?: unknown;
    templateReports?: unknown;
    notes?: unknown;
  }): PublicUserWorkspaceSummary & { pendingDualDeleteIds?: string[] } => {
    const cleanDeviceId = sanitizeTextField(params.deviceId, 64) || 'unknown_device';
    const cleanName = sanitizeTextField(params.operatorName, 100) || 'مستخدم_عام';
    const cleanPhone = sanitizePhoneField(params.operatorPhone, 30);
    const cleanVersion = sanitizeTextField(params.version, 24) || '1.0.0';
    const ownerKey = sanitizeTextField(params.ownerKey, 80);
    const userKey = ownerKey || cleanDeviceId;
    const directExisting = workspaces.get(userKey);

    const normName = normalizeIdentityName(cleanName);
    const normPhone = normalizeCanonicalPhoneForMatch(cleanPhone);
    const hasVerifiedIdentity =
      Boolean(normName) &&
      normName !== normalizeIdentityName('مستخدم_عام') &&
      Boolean(normPhone);

    // Authenticated snapshots are bound to the caller's public identity.
    // A legacy device-keyed workspace is claimed only when device, name and
    // phone all match the approved identity; name+phone alone never merges
    // or deletes another workspace.
    const legacyClaim =
      ownerKey && cleanDeviceId !== userKey ? workspaces.get(cleanDeviceId) : undefined;
    const legacyMatches =
      legacyClaim &&
      hasVerifiedIdentity &&
      normalizeIdentityName(legacyClaim.operatorName) === normName &&
      normalizeCanonicalPhoneForMatch(legacyClaim.operatorPhone) === normPhone
        ? [legacyClaim]
        : [];
    const siblingMatches: StoredUserWorkspace[] = ownerKey
      ? legacyMatches
      : hasVerifiedIdentity
        ? Array.from(workspaces.values()).filter(
            (w) =>
              // An unauthenticated (device-keyed) save must never claim,
              // merge or delete another identity's authenticated workspace
              // (usr_… public keys) — only an ownerKey-bound save can touch
              // authenticated workspaces.
              w.userKey !== userKey &&
              !/^usr_[0-9a-f]{32}$/.test(w.userKey) &&
              normalizeIdentityName(w.operatorName) === normName &&
              normalizeCanonicalPhoneForMatch(w.operatorPhone) === normPhone
          )
        : [];

    const existing = directExisting || legacyMatches[0];
    if (!existing && workspaces.size >= MAX_USER_WORKSPACES) {
      // Never evict another user's workspace to make room.
      throw Object.assign(new Error('workspace_capacity_reached'), {
        code: 'workspace_capacity_reached',
      });
    }

    const incomingPrefsTs = sanitizeSafeIsoTimestamp(params.preferencesUpdatedAt);
    const incomingPrefsMs = parseIsoTimestampMs(incomingPrefsTs);
    const allKnownWorkspaces = [existing, ...siblingMatches].filter(
      (w): w is StoredUserWorkspace => Boolean(w)
    );
    const newestExistingPrefSource = [...allKnownWorkspaces].sort(
      (a, b) =>
        parseIsoTimestampMs(b.preferencesUpdatedAt || b.lastSyncedAt) -
        parseIsoTimestampMs(a.preferencesUpdatedAt || a.lastSyncedAt)
    )[0];
    const existingPrefsMs = parseIsoTimestampMs(
      newestExistingPrefSource?.preferencesUpdatedAt || newestExistingPrefSource?.lastSyncedAt
    );
    const incomingPrefsNewer =
      incomingPrefsMs > 0
        ? incomingPrefsMs >= existingPrefsMs
        : !newestExistingPrefSource;

    const incomingProgName = sanitizeTextField(params.programName, 80);
    const incomingColTitles = sanitizeColumnTitlesMap(params.columnTitles);
    const incomingColumnOrder = sanitizeStringArrayList(params.columnOrder, 100, 80);
    const incomingHiddenColumns = sanitizeStringArrayList(params.hiddenColumns, 100, 80);
    const incomingAnalyticsPanels = sanitizeAnalyticsPanelsSnapshot(params.analyticsPanels);
    const incomingAppearance = sanitizeAppearanceSnapshot(params.appearance);

    const firstSiblingProgram = siblingMatches.find((s) => s.programName)?.programName;
    const firstSiblingTitles = siblingMatches.find((s) => s.columnTitles)?.columnTitles;

    const cleanProgramName = incomingPrefsNewer
      ? incomingProgName || existing?.programName || firstSiblingProgram || 'نظام المتابعة'
      : newestExistingPrefSource?.programName || incomingProgName || existing?.programName || 'نظام المتابعة';

    const cleanColumnTitles = incomingPrefsNewer
      ? incomingColTitles || existing?.columnTitles || firstSiblingTitles
      : newestExistingPrefSource?.columnTitles || incomingColTitles || existing?.columnTitles || firstSiblingTitles;

    const cleanColumnOrder = incomingPrefsNewer
      ? incomingColumnOrder || newestExistingPrefSource?.columnOrder
      : newestExistingPrefSource?.columnOrder || incomingColumnOrder;

    const cleanHiddenColumns = incomingPrefsNewer
      ? incomingHiddenColumns || newestExistingPrefSource?.hiddenColumns
      : newestExistingPrefSource?.hiddenColumns || incomingHiddenColumns;

    const cleanAnalyticsPanels = incomingPrefsNewer
      ? incomingAnalyticsPanels || newestExistingPrefSource?.analyticsPanels
      : newestExistingPrefSource?.analyticsPanels || incomingAnalyticsPanels;

    const mergedAppearance = pickNewerSection([
      ...allKnownWorkspaces.map((w) => w.appearance),
      incomingAppearance,
    ]);
    const mergedPrefsUpdatedAt =
      incomingPrefsMs >= existingPrefsMs
        ? incomingPrefsTs || newestExistingPrefSource?.preferencesUpdatedAt
        : newestExistingPrefSource?.preferencesUpdatedAt || incomingPrefsTs;

    const ownerDeletedSet = new Set(existing?.ownerDeletedReportIds || []);
    const pendingDualSet = new Set(existing?.pendingDualDeleteIds || []);
    for (const sib of siblingMatches) {
      for (const id of sib.ownerDeletedReportIds || []) ownerDeletedSet.add(id);
      for (const id of sib.pendingDualDeleteIds || []) pendingDualSet.add(id);
    }

    const incomingReports = Array.isArray(params.reports)
      ? params.reports
          .slice(0, MAX_REPORTS_PER_WORKSPACE)
          .map(sanitizeWorkspaceReport)
          .filter((item): item is StoredWorkspaceReport => item !== null)
      : [];

    // CRITICAL PERMISSION RULE: Main-app user snapshots NEVER delete existing records
    // from the Owner Dashboard. Only Owner actions (`deleteWorkspaceReport`) can remove them.
    // Strict deduplication: deduplicate by both ID and (workOrder + operationDate + content)
    // and bind strictly to the logged-in (operatorName, operatorPhone) identity.
    const identityStamp = {
      operatorName: cleanName,
      operatorPhone: cleanPhone || existing?.operatorPhone || '',
    };
    const allCandidateReports: StoredWorkspaceReport[] = [
      ...siblingMatches.flatMap((sib) => sib.reports || []),
      ...(existing?.reports || []),
      ...incomingReports,
    ];
    const reports = foldDeduplicatedWorkspaceReports(
      allCandidateReports,
      ownerDeletedSet,
      identityStamp,
      MAX_REPORTS_PER_WORKSPACE
    );

    const incomingCols = sanitizeWorkspaceCustomColumns(params.customColumns);
    const mergedColsMap = new Map<string, StoredWorkspaceCustomColumn>();
    for (const sib of siblingMatches) {
      for (const col of sib.customColumns || []) mergedColsMap.set(col.id, col);
    }
    for (const col of existing?.customColumns || []) mergedColsMap.set(col.id, col);
    for (const col of incomingCols) mergedColsMap.set(col.id, col);
    const customColumns = Array.from(mergedColsMap.values()).slice(0, MAX_CUSTOM_COLS_PER_WORKSPACE);

    const incomingLogs = sanitizeWorkspaceActivityLogs(params.activityLogs);
    const mergedLogsMap = new Map<string, StoredWorkspaceActivityLog>();
    for (const l of incomingLogs) mergedLogsMap.set(l.id, l);
    for (const l of existing?.activityLogs || []) {
      if (!mergedLogsMap.has(l.id)) mergedLogsMap.set(l.id, l);
    }
    for (const sib of siblingMatches) {
      for (const l of sib.activityLogs || []) {
        if (!mergedLogsMap.has(l.id)) mergedLogsMap.set(l.id, l);
      }
    }
    const activityLogs = Array.from(mergedLogsMap.values()).slice(0, MAX_ACTIVITY_LOGS_PER_WORKSPACE);

    const lastSyncedAt = new Date().toISOString();

    const mergedOwnerDeleted = Array.from(ownerDeletedSet).slice(-MAX_DELETED_TOMBSTONES);
    const mergedPendingDual = Array.from(pendingDualSet).slice(-MAX_DELETED_TOMBSTONES);

    const incomingSchemas = sanitizeTemplateSchemasPayload(params.templateSchemas);
    const incomingTemplates = sanitizeTemplatePayloadList(params.customTemplates);
    const incomingTemplateReports = sanitizeTemplateReportsPayload(params.templateReports);
    const incomingNotes = sanitizeNotesPayloadList(params.notes);

    const mergedCustomTemplates = mergeVersionedTemplateLists(
      ...siblingMatches.map((s) => s.customTemplates || []),
      existing?.customTemplates || [],
      incomingTemplates
    );

    const mergedTemplateSchemas = mergeVersionedObjectMaps(
      ...siblingMatches.map((s) => s.templateSchemas),
      existing?.templateSchemas,
      incomingSchemas
    );

    const mergedTemplateReports = (() => {
      const merged: Record<string, StoredWorkspaceReport[]> = {};
      const allTabIds = new Set<string>();
      for (const sib of siblingMatches) {
        if (sib.templateReports) {
          for (const k of Object.keys(sib.templateReports)) allTabIds.add(k);
        }
      }
      if (existing?.templateReports) {
        for (const k of Object.keys(existing.templateReports)) allTabIds.add(k);
      }
      if (incomingTemplateReports) {
        for (const k of Object.keys(incomingTemplateReports)) allTabIds.add(k);
      }
      for (const tabId of allTabIds) {
        const combinedTabReports: StoredWorkspaceReport[] = [
          ...siblingMatches.flatMap((sib) => sib.templateReports?.[tabId] || []),
          ...(existing?.templateReports?.[tabId] || []),
          ...(incomingTemplateReports?.[tabId] || []),
        ];
        merged[tabId] = foldDeduplicatedWorkspaceReports(
          combinedTabReports,
          ownerDeletedSet,
          identityStamp,
          2000
        );
      }
      return Object.keys(merged).length > 0 ? merged : undefined;
    })();

    const mergedNotes = (() => {
      const baseNotes = existing?.notes || siblingMatches.find((s) => s.notes?.length)?.notes || [];
      const notesMap = new Map<string, unknown>();
      const considerNote = (n: unknown) => {
        if (!n || typeof n !== 'object' || Array.isArray(n)) return;
        const rec = n as Record<string, unknown>;
        const nid = sanitizeTextField(rec.id, 80);
        if (!nid) return;
        const prev = notesMap.get(nid) as Record<string, unknown> | undefined;
        if (!prev) {
          notesMap.set(nid, n);
          return;
        }
        const prevTs = parseIsoTimestampMs(prev.updatedAt) || parseIsoTimestampMs(prev.createdAt);
        const nextTs = parseIsoTimestampMs(rec.updatedAt) || parseIsoTimestampMs(rec.createdAt);
        if (nextTs >= prevTs) {
          notesMap.set(nid, n);
        }
      };
      for (const n of baseNotes) considerNote(n);
      for (const n of incomingNotes) considerNote(n);
      return Array.from(notesMap.values()).slice(0, 100);
    })();

    const record: StoredUserWorkspace = {
      userKey,
      deviceId: cleanDeviceId,
      operatorName: cleanName,
      operatorPhone: cleanPhone || existing?.operatorPhone || '',
      version: cleanVersion,
      programName: cleanProgramName,
      ...(cleanColumnTitles ? { columnTitles: cleanColumnTitles } : {}),
      ...(cleanColumnOrder ? { columnOrder: cleanColumnOrder } : {}),
      ...(cleanHiddenColumns ? { hiddenColumns: cleanHiddenColumns } : {}),
      ...(cleanAnalyticsPanels ? { analyticsPanels: cleanAnalyticsPanels } : {}),
      ...(mergedAppearance ? { appearance: mergedAppearance } : {}),
      ...(mergedPrefsUpdatedAt ? { preferencesUpdatedAt: mergedPrefsUpdatedAt } : {}),
      lastSyncedAt,
      reports,
      customColumns,
      activityLogs,
      ...(mergedOwnerDeleted.length > 0 ? { ownerDeletedReportIds: mergedOwnerDeleted } : {}),
      ...(mergedPendingDual.length > 0 ? { pendingDualDeleteIds: mergedPendingDual } : {}),
      ...(mergedTemplateSchemas ? { templateSchemas: mergedTemplateSchemas } : {}),
      ...(mergedCustomTemplates.length > 0 ? { customTemplates: mergedCustomTemplates } : {}),
      ...(mergedTemplateReports ? { templateReports: mergedTemplateReports } : {}),
      ...(mergedNotes.length > 0 ? { notes: mergedNotes } : {}),
    };

    for (const sib of siblingMatches) {
      if (sib.userKey !== userKey) workspaces.delete(sib.userKey);
    }
    workspaces.set(userKey, record);

    saveToDisk();

    return {
      userKey: record.userKey,
      deviceId: record.deviceId,
      operatorName: record.operatorName,
      operatorPhone: record.operatorPhone,
      version: record.version,
      programName: record.programName,
      ...(record.columnTitles ? { columnTitles: record.columnTitles } : {}),
      lastSyncedAt: record.lastSyncedAt,
      reportsCount: record.reports.length,
      customColumnsCount: record.customColumns.length,
      activityLogsCount: record.activityLogs.length,
      ...(record.pendingDualDeleteIds?.length
        ? { pendingDualDeleteIds: record.pendingDualDeleteIds }
        : {}),
    };
  };

  const listSummaries = (): PublicUserWorkspaceSummary[] => {
    return Array.from(workspaces.values())
      .map((w) => ({
        userKey: w.userKey,
        deviceId: w.deviceId,
        operatorName: w.operatorName,
        operatorPhone: w.operatorPhone,
        version: w.version,
        programName: w.programName,
        ...(w.columnTitles ? { columnTitles: w.columnTitles } : {}),
        lastSyncedAt: w.lastSyncedAt,
        reportsCount: w.reports.length,
        customColumnsCount: w.customColumns.length,
        activityLogsCount: w.activityLogs.length,
      }))
      .sort((a, b) => new Date(b.lastSyncedAt).getTime() - new Date(a.lastSyncedAt).getTime());
  };

  const getWorkspace = (rawKey: string): StoredUserWorkspace | null => {
    const key = sanitizeTextField(rawKey, 80);
    if (!key) return null;
    return workspaces.get(key) || null;
  };

  const deleteWorkspace = (rawKey: string): boolean => {
    const key = sanitizeTextField(rawKey, 80);
    if (!key) return false;
    const deleted = workspaces.delete(key);
    if (deleted) saveToDisk();
    return deleted;
  };

  const deleteWorkspaceReport = (params: {
    userKey: string;
    reportId: string;
    mode: 'dashboard_only' | 'dashboard_and_user';
  }): { ok: boolean; removed: boolean; workspace: StoredUserWorkspace | null } => {
    const userKey = sanitizeTextField(params.userKey, 80);
    const reportId = sanitizeTextField(params.reportId, 80);
    if (!userKey || !reportId) {
      return { ok: false, removed: false, workspace: null };
    }
    const ws = workspaces.get(userKey);
    if (!ws) {
      return { ok: false, removed: false, workspace: null };
    }

    const beforeLen = ws.reports.length;
    const nextReports = ws.reports.filter((r) => r.id !== reportId);
    let removedFromTemplates = false;
    let nextTemplateReports: Record<string, StoredWorkspaceReport[]> | undefined;
    if (ws.templateReports && typeof ws.templateReports === 'object') {
      nextTemplateReports = {};
      for (const [tabId, list] of Object.entries(ws.templateReports)) {
        if (!Array.isArray(list)) continue;
        const filtered = list.filter((r) => r.id !== reportId);
        if (filtered.length < list.length) {
          removedFromTemplates = true;
        }
        nextTemplateReports[tabId] = filtered;
      }
    }
    const deletedSet = new Set(ws.ownerDeletedReportIds || []);
    deletedSet.add(reportId);

    const pendingDualSet = new Set(ws.pendingDualDeleteIds || []);
    if (params.mode === 'dashboard_and_user') {
      pendingDualSet.add(reportId);
    }

    const updated: StoredUserWorkspace = {
      ...ws,
      reports: nextReports,
      ...(nextTemplateReports ? { templateReports: nextTemplateReports } : {}),
      ownerDeletedReportIds: Array.from(deletedSet).slice(-MAX_DELETED_TOMBSTONES),
      ...(pendingDualSet.size > 0
        ? { pendingDualDeleteIds: Array.from(pendingDualSet).slice(-MAX_DELETED_TOMBSTONES) }
        : {}),
    };

    workspaces.set(userKey, updated);
    saveToDisk();
    return {
      ok: true,
      removed: nextReports.length < beforeLen || removedFromTemplates,
      workspace: updated,
    };
  };

  const ackDualDeletes = (userKey: string, ids: string[]): boolean => {
    const cleanKey = sanitizeTextField(userKey, 80);
    const ws = workspaces.get(cleanKey);
    if (!ws || !ws.pendingDualDeleteIds?.length) return false;
    const ackSet = new Set(ids.map((id) => sanitizeTextField(id, 80)).filter(Boolean));
    if (ackSet.size === 0) return false;
    const remaining = ws.pendingDualDeleteIds.filter((id) => !ackSet.has(id));
    workspaces.set(cleanKey, {
      ...ws,
      ...(remaining.length > 0 ? { pendingDualDeleteIds: remaining } : {}),
    });
    if (remaining.length === 0) {
      const updated = workspaces.get(cleanKey);
      if (updated) delete updated.pendingDualDeleteIds;
    }
    saveToDisk();
    return true;
  };

  const restoreByIdentity = (params: {
    operatorName?: unknown;
    operatorPhone?: unknown;
    ownerKey?: unknown;
    deviceId?: unknown;
  }): {
    matched: boolean;
    operatorName: string;
    operatorPhone: string;
    programName: string;
    columnTitles: Record<string, string>;
    columnOrder?: string[];
    hiddenColumns?: string[];
    analyticsPanels?: StoredAnalyticsPanelSnapshot[];
    appearance?: StoredAppearanceSnapshot;
    preferencesUpdatedAt?: string;
    lastSyncedAt?: string;
    reports: StoredWorkspaceReport[];
    customColumns: StoredWorkspaceCustomColumn[];
    templateSchemas: Record<string, unknown>;
    customTemplates: unknown[];
    templateReports: Record<string, StoredWorkspaceReport[]>;
    notes: unknown[];
    pendingDualDeleteIds: string[];
    matchedWorkspacesCount: number;
  } => {
    const cleanNameNorm = normalizeIdentityName(params.operatorName);
    const cleanPhoneNorm = normalizeCanonicalPhoneForMatch(params.operatorPhone);

    if (!cleanNameNorm || !cleanPhoneNorm) {
      return {
        matched: false,
        operatorName: sanitizeTextField(params.operatorName, 100),
        operatorPhone: sanitizePhoneField(params.operatorPhone, 30),
        programName: 'نظام المتابعة',
        columnTitles: {},
        reports: [],
        customColumns: [],
        templateSchemas: {},
        customTemplates: [],
        templateReports: {},
        notes: [],
        pendingDualDeleteIds: [],
        matchedWorkspacesCount: 0,
      };
    }

    const ownerKey = sanitizeTextField(params.ownerKey, 80);
    const deviceId = sanitizeTextField(params.deviceId, 64);
    const matchingWorkspaces = Array.from(workspaces.values())
      .filter((w) => {
        const identityMatches =
          normalizeIdentityName(w.operatorName) === cleanNameNorm &&
          normalizeCanonicalPhoneForMatch(w.operatorPhone) === cleanPhoneNorm;
        if (!ownerKey) return identityMatches;
        // Authenticated restore: own workspace, plus a legacy device-keyed
        // workspace only when device + name + phone all match.
        return (
          w.userKey === ownerKey ||
          (identityMatches && Boolean(deviceId) && w.deviceId === deviceId && w.userKey === deviceId)
        );
      })
      .sort((a, b) => new Date(b.lastSyncedAt).getTime() - new Date(a.lastSyncedAt).getTime());

    if (matchingWorkspaces.length === 0) {
      return {
        matched: false,
        operatorName: sanitizeTextField(params.operatorName, 100),
        operatorPhone: sanitizePhoneField(params.operatorPhone, 30),
        programName: 'نظام المتابعة',
        columnTitles: {},
        reports: [],
        customColumns: [],
        templateSchemas: {},
        customTemplates: [],
        templateReports: {},
        notes: [],
        pendingDualDeleteIds: [],
        matchedWorkspacesCount: 0,
      };
    }

    const deletedTombstones = new Set<string>();
    const pendingDualSet = new Set<string>();
    for (const w of matchingWorkspaces) {
      for (const id of w.ownerDeletedReportIds || []) deletedTombstones.add(id);
      for (const id of w.pendingDualDeleteIds || []) pendingDualSet.add(id);
    }

    const reportsById = new Map<string, StoredWorkspaceReport>();
    const colsById = new Map<string, StoredWorkspaceCustomColumn>();
    const restoredTemplatesById = new Map<string, unknown>();
    const restoredSchemas: Record<string, unknown> = {};
    const restoredTemplateReportsMap = new Map<string, Map<string, StoredWorkspaceReport>>();
    const restoredNotesById = new Map<string, unknown>();

    const prefOrderedWorkspaces = [...matchingWorkspaces].sort(
      (a, b) =>
        parseIsoTimestampMs(b.preferencesUpdatedAt || b.lastSyncedAt) -
        parseIsoTimestampMs(a.preferencesUpdatedAt || a.lastSyncedAt)
    );

    let latestProgramName = prefOrderedWorkspaces[0].programName || 'نظام المتابعة';
    let latestColumnTitles: Record<string, string> = prefOrderedWorkspaces[0].columnTitles || {};
    const latestColumnOrder = prefOrderedWorkspaces.find((w) => Array.isArray(w.columnOrder) && w.columnOrder.length > 0)?.columnOrder;
    const latestHiddenColumns = prefOrderedWorkspaces.find((w) => Array.isArray(w.hiddenColumns))?.hiddenColumns;
    const latestAnalyticsPanels = prefOrderedWorkspaces.find((w) => Array.isArray(w.analyticsPanels) && w.analyticsPanels.length > 0)?.analyticsPanels;
    const latestAppearance = pickNewerSection(matchingWorkspaces.map((w) => w.appearance));
    const latestPrefsUpdatedAt = prefOrderedWorkspaces[0].preferencesUpdatedAt || prefOrderedWorkspaces[0].lastSyncedAt;

    for (const w of prefOrderedWorkspaces) {
      if (w.programName && !latestProgramName) latestProgramName = w.programName;
      if (w.columnTitles && Object.keys(latestColumnTitles).length === 0) {
        latestColumnTitles = w.columnTitles;
      }
    }

    // Iterate all matched workspaces and keep newest updatedAt/createdAt per ID
    for (const w of matchingWorkspaces) {
      for (const rep of w.reports) {
        if (deletedTombstones.has(rep.id)) continue;
        const enriched: StoredWorkspaceReport = {
          ...rep,
          ...(rep.programName ? {} : w.programName ? { programName: w.programName } : {}),
          ...(rep.columnTitles ? {} : w.columnTitles ? { columnTitles: w.columnTitles } : {}),
        };
        reportsById.set(rep.id, pickNewerWorkspaceReport(reportsById.get(rep.id), enriched));
      }
      for (const col of w.customColumns) {
        if (!colsById.has(col.id)) colsById.set(col.id, col);
      }
      if (Array.isArray(w.customTemplates)) {
        for (const tpl of w.customTemplates) {
          if (tpl && typeof tpl === 'object' && !Array.isArray(tpl)) {
            const tid = sanitizeTextField((tpl as Record<string, unknown>).id, 80);
            if (tid && !restoredTemplatesById.has(tid)) {
              restoredTemplatesById.set(tid, tpl);
            }
          }
        }
      }
      if (w.templateSchemas && typeof w.templateSchemas === 'object' && !Array.isArray(w.templateSchemas)) {
        for (const [tid, schema] of Object.entries(w.templateSchemas)) {
          if (!(tid in restoredSchemas)) {
            restoredSchemas[tid] = schema;
          }
        }
      }
      if (w.templateReports && typeof w.templateReports === 'object') {
        for (const [tid, list] of Object.entries(w.templateReports)) {
          if (!Array.isArray(list)) continue;
          const byId = restoredTemplateReportsMap.get(tid) || new Map<string, StoredWorkspaceReport>();
          for (const r of list) {
            if (!deletedTombstones.has(r.id)) {
              byId.set(r.id, pickNewerWorkspaceReport(byId.get(r.id), r));
            }
          }
          restoredTemplateReportsMap.set(tid, byId);
        }
      }
      if (Array.isArray(w.notes)) {
        for (const n of w.notes) {
          if (n && typeof n === 'object' && !Array.isArray(n)) {
            const rec = n as Record<string, unknown>;
            const nid = sanitizeTextField(rec.id, 80);
            if (!nid) continue;
            const prev = restoredNotesById.get(nid) as Record<string, unknown> | undefined;
            if (!prev) {
              restoredNotesById.set(nid, n);
            } else {
              const prevTs = parseIsoTimestampMs(prev.updatedAt) || parseIsoTimestampMs(prev.createdAt);
              const nextTs = parseIsoTimestampMs(rec.updatedAt) || parseIsoTimestampMs(rec.createdAt);
              if (nextTs >= prevTs) restoredNotesById.set(nid, n);
            }
          }
        }
      }
    }

    const restoredReports = foldDeduplicatedWorkspaceReports(
      Array.from(reportsById.values()),
      deletedTombstones,
      {
        operatorName: matchingWorkspaces[0].operatorName,
        operatorPhone: matchingWorkspaces[0].operatorPhone,
      },
      MAX_REPORTS_PER_WORKSPACE
    );
    const restoredTemplateReports: Record<string, StoredWorkspaceReport[]> = {};
    for (const [tid, byId] of restoredTemplateReportsMap.entries()) {
      restoredTemplateReports[tid] = foldDeduplicatedWorkspaceReports(
        Array.from(byId.values()),
        deletedTombstones,
        {
          operatorName: matchingWorkspaces[0].operatorName,
          operatorPhone: matchingWorkspaces[0].operatorPhone,
        },
        2000
      );
    }

    return {
      matched: true,
      operatorName: matchingWorkspaces[0].operatorName,
      operatorPhone: matchingWorkspaces[0].operatorPhone,
      programName: latestProgramName,
      columnTitles: latestColumnTitles,
      ...(latestColumnOrder ? { columnOrder: latestColumnOrder } : {}),
      ...(latestHiddenColumns ? { hiddenColumns: latestHiddenColumns } : {}),
      ...(latestAnalyticsPanels ? { analyticsPanels: latestAnalyticsPanels } : {}),
      ...(latestAppearance ? { appearance: latestAppearance } : {}),
      ...(latestPrefsUpdatedAt ? { preferencesUpdatedAt: latestPrefsUpdatedAt } : {}),
      lastSyncedAt: matchingWorkspaces[0].lastSyncedAt,
      reports: restoredReports,
      customColumns: Array.from(colsById.values()),
      templateSchemas: restoredSchemas,
      customTemplates: Array.from(restoredTemplatesById.values()),
      templateReports: restoredTemplateReports,
      notes: Array.from(restoredNotesById.values()),
      pendingDualDeleteIds: Array.from(pendingDualSet),
      matchedWorkspacesCount: matchingWorkspaces.length,
    };
  };

  return {
    upsertWorkspace,
    exportRaw: () => JSON.parse(JSON.stringify(Array.from(workspaces.values()))) as StoredUserWorkspace[],
    importBackupMerge,
    listSummaries,
    getWorkspace,
    deleteWorkspace,
    deleteWorkspaceReport,
    ackDualDeletes,
    restoreByIdentity,
    initDurable,
    refreshFromDurable,
    flushPersistence: async () => {
      await durableSaver.flush();
      if (!options?.durableAdapter && localPersistenceError) throw localPersistenceError;
    },
  };
}

export interface StoredBanEntry {
  userKey: string;
  deviceId?: string;
  deviceIds?: string[];
  operatorName?: string;
  operatorPhone?: string;
  uid?: string;
  reason: string;
  bannedBy: string;
  bannedAt: string;
}

/**
 * Owner unban tombstone. An unban MUST be a durable, timestamped fact of its
 * own — not just the absence of a ban row. Cloud Run runs several instances:
 * instance A unbans and saves, while stale instance B still holds the old
 * ban in memory, keeps rejecting the user, and its next save (or a merge
 * with an old backup / stale durable snapshot) resurrects the ban. That is
 * exactly the «فك الحظر ثم رجع محظوراً تلقائياً» bug. The tombstone carries
 * every identifier of the released identity cluster (all userKeys, device
 * ids, phones, uids) so a stale ban under ANY of those keys loses to it in
 * every merge; only a NEWER owner ban (banUser) overrides it.
 */
export interface StoredUnbanEntry {
  userKey: string;
  userKeys: string[];
  deviceIds: string[];
  operatorPhones: string[];
  uids: string[];
  unbannedAt: string;
  unbannedBy?: string;
}

const MAX_BANNED_USERS = 500;
const MAX_UNBAN_TOMBSTONES = 1000;

interface BanIdentity {
  keys: Set<string>;
  phones: Set<string>;
}

const BAN_UNKNOWN_IDS = new Set(['unknown_device', 'unknown_user', 'unknown']);

function banIdentityOf(fields: {
  userKey?: unknown;
  userKeys?: unknown;
  deviceId?: unknown;
  deviceIds?: unknown;
  uid?: unknown;
  uids?: unknown;
  operatorPhone?: unknown;
  operatorPhones?: unknown;
}): BanIdentity {
  const keys = new Set<string>();
  const addKey = (raw: unknown, max: number) => {
    const value = sanitizeTextField(raw, max).toLowerCase();
    if (value && !BAN_UNKNOWN_IDS.has(value)) keys.add(value);
  };
  addKey(fields.userKey, 80);
  addKey(fields.deviceId, 64);
  addKey(fields.uid, 128);
  for (const list of [fields.userKeys, fields.deviceIds, fields.uids]) {
    if (Array.isArray(list)) for (const item of list.slice(0, 64)) addKey(item, 128);
  }
  // fb_<uid> aliases match the bare uid too.
  for (const key of [...keys]) {
    if (key.startsWith('fb_')) keys.add(key.slice(3));
  }
  const phones = new Set<string>();
  const addPhone = (raw: unknown) => {
    const phone = normalizeCanonicalPhoneForMatch(raw);
    if (phone) phones.add(phone);
  };
  addPhone(fields.operatorPhone);
  if (Array.isArray(fields.operatorPhones)) {
    for (const item of fields.operatorPhones.slice(0, 64)) addPhone(item);
  }
  return { keys, phones };
}

function banIdentitiesMatch(a: BanIdentity, b: BanIdentity): boolean {
  for (const key of a.keys) if (b.keys.has(key)) return true;
  for (const phone of a.phones) if (b.phones.has(phone)) return true;
  return false;
}

function parseStoredBanEntry(item: unknown): StoredBanEntry | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const b = item as Record<string, unknown>;
  const userKey = sanitizeTextField(b.userKey, 80);
  if (!userKey) return null;
  const deviceIds = Array.isArray(b.deviceIds)
    ? [...new Set(b.deviceIds.map((id) => sanitizeTextField(id, 64)).filter(Boolean))].slice(0, 64)
    : [];
  const singleDeviceId = sanitizeTextField(b.deviceId, 64);
  if (singleDeviceId && !deviceIds.includes(singleDeviceId)) deviceIds.unshift(singleDeviceId);
  return {
    userKey,
    ...(singleDeviceId ? { deviceId: singleDeviceId } : {}),
    ...(deviceIds.length ? { deviceIds } : {}),
    ...(b.operatorName ? { operatorName: sanitizeTextField(b.operatorName, 100) } : {}),
    ...(b.operatorPhone ? { operatorPhone: sanitizePhoneField(b.operatorPhone, 30) } : {}),
    ...(b.uid ? { uid: sanitizeTextField(b.uid, 128) } : {}),
    reason: sanitizeTextField(b.reason, 300) || 'تم الحظر بواسطة مالك النظام',
    bannedBy: sanitizeTextField(b.bannedBy, 120) || 'owner',
    bannedAt:
      typeof b.bannedAt === 'string' && !Number.isNaN(Date.parse(b.bannedAt))
        ? new Date(b.bannedAt).toISOString()
        : new Date().toISOString(),
  };
}

function parseStoredUnbanEntry(item: unknown): StoredUnbanEntry | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const u = item as Record<string, unknown>;
  const cleanList = (raw: unknown, max: number): string[] =>
    Array.isArray(raw)
      ? [...new Set(raw.map((x) => sanitizeTextField(x, max)).filter(Boolean))].slice(0, 64)
      : [];
  const userKeys = cleanList(u.userKeys, 80);
  const userKey = sanitizeTextField(u.userKey, 80) || userKeys[0] || '';
  if (!userKey) return null;
  if (!userKeys.includes(userKey)) userKeys.unshift(userKey);
  const deviceIds = cleanList(u.deviceIds, 64);
  const singleDevice = sanitizeTextField(u.deviceId, 64);
  if (singleDevice && !deviceIds.includes(singleDevice)) deviceIds.push(singleDevice);
  const operatorPhones = cleanList(u.operatorPhones, 30);
  const singlePhone = sanitizePhoneField(u.operatorPhone, 30);
  if (singlePhone && !operatorPhones.includes(singlePhone)) operatorPhones.push(singlePhone);
  const uids = cleanList(u.uids, 128);
  const singleUid = sanitizeTextField(u.uid, 128);
  if (singleUid && !uids.includes(singleUid)) uids.push(singleUid);
  return {
    userKey,
    userKeys,
    deviceIds,
    operatorPhones,
    uids,
    unbannedAt:
      typeof u.unbannedAt === 'string' && !Number.isNaN(Date.parse(u.unbannedAt))
        ? new Date(u.unbannedAt).toISOString()
        : new Date().toISOString(),
    ...(u.unbannedBy ? { unbannedBy: sanitizeTextField(u.unbannedBy, 120) } : {}),
  };
}

export function createBannedUsersStore(options?: {
  persistFilePath?: string;
  durableAdapter?: DurableCollectionAdapter;
}) {
  const persistFilePath = options?.persistFilePath;
  const bannedVersion = createDurableVersionTracker('bannedUsers');
  const durableSaver = createDurableSaver(options?.durableAdapter, 'bannedUsers', bannedVersion);
  const bans = new Map<string, StoredBanEntry>();
  let unbans: StoredUnbanEntry[] = [];
  let lastDurableLoadAt = 0;
  let durableLoadInFlight: Promise<void> | null = null;

  const snapshotPayload = () => ({
    bans: Array.from(bans.values()).slice(0, MAX_BANNED_USERS),
    unbans: unbans.slice(0, MAX_UNBAN_TOMBSTONES),
  });

  const saveToDisk = () => {
    const payload = snapshotPayload();
    durableSaver.schedule(payload);
    if (!persistFilePath) return;
    try {
      atomicWriteJsonSync(persistFilePath, payload);
    } catch {
      // ignore disk persistence failures; durable adapter remains authoritative
    }
  };

  /**
   * Newest event wins per identity cluster: an unban tombstone newer than
   * (or as new as) a matching ban deletes/blocks that ban wherever it comes
   * from — stale instance memory, stale durable snapshot, or old backup —
   * and a ban newer than a matching tombstone replaces it. Legacy payloads
   * (a bare bans array) still parse.
   */
  const mergeSnapshot = (parsed: unknown) => {
    const rawBans = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? ((parsed as Record<string, unknown>).bans ??
            (parsed as Record<string, unknown>).bannedUsers)
        : undefined;
    const rawUnbans =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? ((parsed as Record<string, unknown>).unbans ??
            (parsed as Record<string, unknown>).unbannedUsers)
        : undefined;
    const incomingBans = (Array.isArray(rawBans) ? rawBans : [])
      .slice(0, MAX_BANNED_USERS)
      .map(parseStoredBanEntry)
      .filter((b): b is StoredBanEntry => Boolean(b));
    const incomingUnbans = (Array.isArray(rawUnbans) ? rawUnbans : [])
      .slice(0, MAX_UNBAN_TOMBSTONES)
      .map(parseStoredUnbanEntry)
      .filter((u): u is StoredUnbanEntry => Boolean(u));

    // 1) Merge unban tombstones (keep the newest per matching cluster).
    for (const incoming of incomingUnbans) {
      const incomingId = banIdentityOf(incoming);
      const incomingAt = Date.parse(incoming.unbannedAt);
      const matching = unbans.filter((u) => banIdentitiesMatch(banIdentityOf(u), incomingId));
      if (matching.some((u) => Date.parse(u.unbannedAt) > incomingAt)) continue;
      unbans = unbans.filter((u) => !matching.includes(u));
      // Union the identifiers of every tombstone it replaces, so no stale
      // key of the same person escapes the release.
      const merged: StoredUnbanEntry = {
        ...incoming,
        userKeys: [...new Set([...incoming.userKeys, ...matching.flatMap((u) => u.userKeys)])],
        deviceIds: [...new Set([...incoming.deviceIds, ...matching.flatMap((u) => u.deviceIds)])],
        operatorPhones: [
          ...new Set([...incoming.operatorPhones, ...matching.flatMap((u) => u.operatorPhones)]),
        ],
        uids: [...new Set([...incoming.uids, ...matching.flatMap((u) => u.uids)])],
      };
      unbans.push(merged);
    }
    if (unbans.length > MAX_UNBAN_TOMBSTONES) {
      unbans = unbans
        .sort((a, b) => Date.parse(b.unbannedAt) - Date.parse(a.unbannedAt))
        .slice(0, MAX_UNBAN_TOMBSTONES);
    }

    // 2) Tombstones kill every existing ban that is not newer than them.
    for (const [key, entry] of [...bans.entries()]) {
      const entryId = banIdentityOf(entry);
      const killed = unbans.some(
        (u) =>
          Date.parse(u.unbannedAt) >= Date.parse(entry.bannedAt) &&
          banIdentitiesMatch(banIdentityOf(u), entryId)
      );
      if (killed) bans.delete(key);
    }

    // 3) Merge incoming bans unless a tombstone already released them.
    for (const incoming of incomingBans) {
      const incomingId = banIdentityOf(incoming);
      const incomingAt = Date.parse(incoming.bannedAt);
      const released = unbans.some(
        (u) =>
          Date.parse(u.unbannedAt) >= incomingAt &&
          banIdentitiesMatch(banIdentityOf(u), incomingId)
      );
      if (released) continue;
      const existing = bans.get(incoming.userKey);
      if (!existing || incomingAt >= Date.parse(existing.bannedAt)) {
        bans.set(incoming.userKey, incoming);
      }
      // A ban newer than a matching tombstone is a deliberate re-ban:
      // the tombstone has done its job and must not block it later.
      unbans = unbans.filter(
        (u) =>
          !(
            Date.parse(u.unbannedAt) < incomingAt &&
            banIdentitiesMatch(banIdentityOf(u), incomingId)
          )
      );
    }
    while (bans.size > MAX_BANNED_USERS) {
      const oldestKey = bans.keys().next().value;
      if (!oldestKey) break;
      bans.delete(oldestKey);
    }
  };

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      const { data: parsed } = readJsonWithBackupFallback<unknown>(persistFilePath);
      mergeSnapshot(parsed);
    } catch {
      // ignore disk read failures
    }
  };

  const initDurable = async (): Promise<{ durable: boolean }> => {
    if (!options?.durableAdapter) return { durable: false };
    const loaded = await bannedVersion.load(options.durableAdapter);
    mergeSnapshot(loaded.payload);
    lastDurableLoadAt = Date.now();
    saveToDisk();
    await durableSaver.flush();
    return { durable: true };
  };

  /**
   * Pull the durable snapshot again and merge it (newest ban/unban wins).
   * Without this, a stale Cloud Run instance keeps enforcing a ban the
   * owner already lifted on another instance — and its next save writes
   * the stale ban back over the unban. Learned tombstones are propagated
   * (saved) so no stale snapshot can overwrite the release later.
   */
  const refreshFromDurable = async (force = false): Promise<void> => {
    if (!options?.durableAdapter) return;
    const now = Date.now();
    if (!force && now - lastDurableLoadAt < 5000) return;
    if (durableLoadInFlight) return durableLoadInFlight;
    lastDurableLoadAt = now;
    durableLoadInFlight = (async () => {
      try {
        await durableSaver.flush().catch(() => undefined);
        const loaded = await bannedVersion.load(options.durableAdapter!);
        if (!loaded.changed) return; // version match: no payload transferred
        const before = JSON.stringify(snapshotPayload());
        mergeSnapshot(loaded.payload);
        if (JSON.stringify(snapshotPayload()) !== before) saveToDisk();
      } catch {
        lastDurableLoadAt = 0;
      } finally {
        durableLoadInFlight = null;
      }
    })();
    return durableLoadInFlight;
  };

  loadFromDisk();

  const banUser = (params: {
    userKey: string;
    deviceId?: string;
    deviceIds?: unknown;
    operatorName?: string;
    operatorPhone?: string;
    uid?: string;
    reason?: string;
    bannedBy?: string;
  }): StoredBanEntry => {
    const cleanKey = sanitizeTextField(params.userKey, 80) || sanitizeTextField(params.deviceId, 64) || 'unknown';
    const cleanDeviceId = sanitizeTextField(params.deviceId || cleanKey, 64);
    const cleanDeviceIds = new Set<string>(cleanDeviceId ? [cleanDeviceId] : []);
    if (Array.isArray(params.deviceIds)) {
      for (const rawId of params.deviceIds.slice(0, 64)) {
        const cleanId = sanitizeTextField(rawId, 64);
        if (cleanId) cleanDeviceIds.add(cleanId);
      }
    }
    const cleanName = sanitizeTextField(params.operatorName, 100);
    const cleanPhone = sanitizePhoneField(params.operatorPhone, 30);
    const cleanUid = sanitizeTextField(params.uid, 128);
    const identity = banIdentityOf({
      userKey: cleanKey,
      deviceId: cleanDeviceId,
      deviceIds: [...cleanDeviceIds],
      operatorPhone: cleanPhone,
      uid: cleanUid,
    });
    // A deliberate new ban must be strictly newer than any unban tombstone
    // it overrides, even under clock skew between instances.
    let bannedAtMs = Date.now();
    for (const u of unbans) {
      if (banIdentitiesMatch(banIdentityOf(u), identity)) {
        bannedAtMs = Math.max(bannedAtMs, Date.parse(u.unbannedAt) + 1);
      }
    }
    const entry: StoredBanEntry = {
      userKey: cleanKey,
      ...(cleanDeviceId ? { deviceId: cleanDeviceId } : {}),
      ...(cleanDeviceIds.size ? { deviceIds: [...cleanDeviceIds] } : {}),
      ...(cleanName ? { operatorName: cleanName } : {}),
      ...(cleanPhone ? { operatorPhone: cleanPhone } : {}),
      ...(cleanUid ? { uid: cleanUid } : {}),
      reason: sanitizeTextField(params.reason, 300) || 'تم الحظر بواسطة مالك النظام',
      bannedBy: sanitizeTextField(params.bannedBy, 120) || 'owner',
      bannedAt: new Date(bannedAtMs).toISOString(),
    };
    bans.set(cleanKey, entry);
    unbans = unbans.filter((u) => !banIdentitiesMatch(banIdentityOf(u), identity));
    if (bans.size > MAX_BANNED_USERS) {
      const oldestKey = bans.keys().next().value;
      if (oldestKey && oldestKey !== cleanKey) bans.delete(oldestKey);
    }
    saveToDisk();
    return entry;
  };

  /**
   * Lift EVERY ban belonging to this person, not just the first row that
   * matches the clicked key: the same person can hold several ban rows
   * (approval key, workspace key, each device, delete+block tombstone),
   * all matching by phone/device — deleting one left the others enforcing
   * the ban. The whole identity cluster is removed transitively and an
   * unban tombstone with all its identifiers is recorded, so stale
   * instances/backups cannot resurrect it. Identity hints (phone/device
   * from the approval/workspace row) let the release find ban rows stored
   * under a different key, and record the tombstone even when this
   * instance's copy is already clean but a stale instance still bans.
   */
  const unbanUser = (
    rawUserKey: string,
    hints?: {
      deviceId?: unknown;
      deviceIds?: unknown;
      operatorPhone?: unknown;
      uid?: unknown;
      unbannedBy?: string;
    }
  ): StoredBanEntry | null => {
    const key = sanitizeTextField(rawUserKey, 80);
    if (!key) return null;
    const cluster: BanIdentity = banIdentityOf({
      userKey: key,
      deviceId: hints?.deviceId,
      deviceIds: hints?.deviceIds,
      operatorPhone: hints?.operatorPhone,
      uid: hints?.uid,
    });
    const removed: StoredBanEntry[] = [];
    let grew = true;
    while (grew) {
      grew = false;
      for (const [entryKey, entry] of [...bans.entries()]) {
        const entryId = banIdentityOf(entry);
        if (!banIdentitiesMatch(entryId, cluster)) continue;
        bans.delete(entryKey);
        removed.push(entry);
        for (const k of entryId.keys) if (!cluster.keys.has(k)) { cluster.keys.add(k); grew = true; }
        for (const p of entryId.phones) if (!cluster.phones.has(p)) { cluster.phones.add(p); grew = true; }
      }
    }
    const hasHints = Boolean(
      sanitizeTextField(hints?.deviceId, 64) ||
        (Array.isArray(hints?.deviceIds) && hints.deviceIds.length > 0) ||
        normalizeCanonicalPhoneForMatch(hints?.operatorPhone) ||
        sanitizeTextField(hints?.uid, 128)
    );
    if (removed.length === 0 && !hasHints) return null;

    const userKeys = new Set<string>([key]);
    const deviceIds = new Set<string>();
    const operatorPhones = new Set<string>();
    const uids = new Set<string>();
    for (const entry of removed) {
      userKeys.add(entry.userKey);
      if (entry.deviceId) deviceIds.add(entry.deviceId);
      for (const deviceId of entry.deviceIds || []) deviceIds.add(deviceId);
      if (entry.operatorPhone) operatorPhones.add(entry.operatorPhone);
      if (entry.uid) uids.add(entry.uid);
    }
    const hintDevice = sanitizeTextField(hints?.deviceId, 64);
    if (hintDevice) deviceIds.add(hintDevice);
    if (Array.isArray(hints?.deviceIds)) {
      for (const d of hints.deviceIds) {
        const clean = sanitizeTextField(d, 64);
        if (clean) deviceIds.add(clean);
      }
    }
    const hintPhone = sanitizePhoneField(hints?.operatorPhone, 30);
    if (hintPhone) operatorPhones.add(hintPhone);
    const hintUid = sanitizeTextField(hints?.uid, 128);
    if (hintUid) uids.add(hintUid);

    // Strictly newer than every ban it releases, even under clock skew.
    let unbannedAtMs = Date.now();
    for (const entry of removed) {
      unbannedAtMs = Math.max(unbannedAtMs, Date.parse(entry.bannedAt) + 1);
    }
    const tombstone: StoredUnbanEntry = {
      userKey: key,
      userKeys: [...userKeys],
      deviceIds: [...deviceIds],
      operatorPhones: [...operatorPhones],
      uids: [...uids],
      unbannedAt: new Date(unbannedAtMs).toISOString(),
      ...(hints?.unbannedBy ? { unbannedBy: sanitizeTextField(hints.unbannedBy, 120) } : {}),
    };
    const tombstoneId = banIdentityOf(tombstone);
    unbans = unbans.filter((u) => !banIdentitiesMatch(banIdentityOf(u), tombstoneId));
    unbans.push(tombstone);
    if (unbans.length > MAX_UNBAN_TOMBSTONES) {
      unbans = unbans
        .sort((a, b) => Date.parse(b.unbannedAt) - Date.parse(a.unbannedAt))
        .slice(0, MAX_UNBAN_TOMBSTONES);
    }
    saveToDisk();
    return (
      removed[0] || {
        userKey: key,
        ...(hintDevice ? { deviceId: hintDevice } : {}),
        ...(hintPhone ? { operatorPhone: hintPhone } : {}),
        reason: '',
        bannedBy: '',
        bannedAt: tombstone.unbannedAt,
      }
    );
  };

  const getBan = (rawUserKey: string): StoredBanEntry | null => {
    const key = sanitizeTextField(rawUserKey, 80);
    if (!key) return null;
    return bans.get(key) || null;
  };

  const isBanned = (params: {
    userKey?: unknown;
    deviceId?: unknown;
    deviceIds?: unknown;
    operatorPhone?: unknown;
    uid?: unknown;
  }): StoredBanEntry | null => {
    const identity = banIdentityOf(params);
    if (identity.keys.size === 0 && identity.phones.size === 0) return null;
    for (const entry of bans.values()) {
      if (!banIdentitiesMatch(banIdentityOf(entry), identity)) continue;
      // Defensive: a ban already released by a newer tombstone never
      // enforces, even if a merge path left the row behind.
      const released = unbans.some(
        (u) =>
          Date.parse(u.unbannedAt) >= Date.parse(entry.bannedAt) &&
          banIdentitiesMatch(banIdentityOf(u), banIdentityOf(entry))
      );
      if (!released) return entry;
    }
    return null;
  };

  const listBans = (): StoredBanEntry[] =>
    Array.from(bans.values()).sort(
      (a, b) => new Date(b.bannedAt).getTime() - new Date(a.bannedAt).getTime()
    );

  const listUnbans = (): StoredUnbanEntry[] =>
    [...unbans].sort((a, b) => Date.parse(b.unbannedAt) - Date.parse(a.unbannedAt));

  /** Owner-only full-backup support: bans + unban tombstones, newest wins. */
  const exportSnapshot = (): { bans: StoredBanEntry[]; unbans: StoredUnbanEntry[] } =>
    JSON.parse(JSON.stringify(snapshotPayload())) as {
      bans: StoredBanEntry[];
      unbans: StoredUnbanEntry[];
    };
  const exportRaw = exportSnapshot;
  const importMerge = (raw: unknown): number => {
    mergeSnapshot(raw);
    saveToDisk();
    return bans.size;
  };

  return {
    banUser,
    unbanUser,
    getBan,
    isBanned,
    listBans,
    listUnbans,
    exportRaw,
    exportSnapshot,
    importMerge,
    initDurable,
    refreshFromDurable,
    flushPersistence: durableSaver.flush,
  };
}


const MAX_USER_APPROVALS = 5000;
const MAX_APPROVAL_DEVICES = 8;

export interface StoredApprovalDevice {
  deviceId: string;
  /** SHA-256 hex of that device's secret. Never exposed via any API. */
  deviceSecretHash: string;
  addedAt: string;
  lastLoginAt?: string;
}

export interface StoredUserApproval {
  userKey: string;
  deviceId?: string;
  operatorName?: string;
  operatorPhone?: string;
  status: 'pending' | 'approved' | 'suspended';
  requestedAt: string;
  /** First registration time (falls back to requestedAt for legacy rows). */
  registeredAt?: string;
  lastLoginAt?: string;
  decidedAt?: string;
  decidedBy?: string;
  /** Opaque public identity (usr_…); never derived from the phone number. */
  publicId?: string;
  /** SHA-256 hex of the primary device secret. Never exposed via APIs. */
  deviceSecretHash?: string;
  /**
   * Every device bound to this approved identity. A new device joins this
   * list only after a correct name+phone+password login (or owner-approved
   * rebind); approval itself is granted once per person, not per login.
   */
  devices?: StoredApprovalDevice[];
  /** scrypt hash (salted). Never exposed via any API, dashboard included. */
  passwordHash?: string;
  passwordSetAt?: string;
  /** Owner forced a password change at next login. */
  passwordResetRequired?: boolean;
  /** One-time account-recovery verifier. Never returned in APIs or backups. */
  recoveryCodeHash?: string;
  recoveryCodeExpiresAt?: string;
  /** Retained after redemption so stale durable snapshots cannot revive a code. */
  recoveryCodeIssuedAt?: string;
  /** Bumped on suspend/rebind/transfer/password-reset to revoke tokens. */
  epoch?: number;
  /** Set on a pending rebind request targeting an existing approval key. */
  rebindOf?: string;
}

/** Dashboard/status-safe projection: no secret or password hash, ever. */
export type PublicUserApproval = Omit<
  StoredUserApproval,
  'deviceSecretHash' | 'passwordHash' | 'devices' | 'recoveryCodeHash' | 'recoveryCodeExpiresAt' | 'recoveryCodeIssuedAt'
> & {
  hasPassword: boolean;
  passwordResetRequired: boolean;
  deviceCount: number;
};

export const OPERATOR_PASSWORD_MIN_LENGTH = 6;
export const OPERATOR_PASSWORD_MAX_LENGTH = 128;

export function isValidOperatorPassword(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    raw.length >= OPERATOR_PASSWORD_MIN_LENGTH &&
    raw.length <= OPERATOR_PASSWORD_MAX_LENGTH
  );
}

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keyLen: 64, maxmem: 64 * 1024 * 1024 };

/** Salted scrypt hash: `scrypt$N$r$p$saltB64$hashB64`. Plaintext never stored. */
export function hashOperatorPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(password), salt, SCRYPT_PARAMS.keyLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    maxmem: SCRYPT_PARAMS.maxmem,
  });
  return [
    'scrypt',
    SCRYPT_PARAMS.N,
    SCRYPT_PARAMS.r,
    SCRYPT_PARAMS.p,
    salt.toString('base64'),
    derived.toString('base64'),
  ].join('$');
}

export function isValidOperatorPasswordHash(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const parts = raw.split('$');
  return (
    parts.length === 6 &&
    parts[0] === 'scrypt' &&
    /^\d+$/.test(parts[1]) &&
    /^\d+$/.test(parts[2]) &&
    /^\d+$/.test(parts[3]) &&
    parts[4].length >= 16 &&
    parts[5].length >= 32
  );
}

export function verifyOperatorPasswordHash(
  storedHash: unknown,
  password: unknown
): boolean {
  if (!isValidOperatorPasswordHash(storedHash)) return false;
  const hasPassword = typeof password === 'string' && password.length > 0;
  const candidatePassword = hasPassword ? password : 'wfm-invalid-operator-password';
  try {
    const [, nRaw, rRaw, pRaw, saltB64, hashB64] = storedHash.split('$');
    const N = Number(nRaw);
    const r = Number(rRaw);
    const p = Number(pRaw);
    // Bound parameters from disk so a corrupt row cannot DoS the process.
    if (!Number.isInteger(N) || N < 1024 || N > 65536 || (N & (N - 1)) !== 0) return false;
    if (!Number.isInteger(r) || r < 1 || r > 16 || !Number.isInteger(p) || p < 1 || p > 8) {
      return false;
    }
    const expected = Buffer.from(hashB64, 'base64');
    if (expected.length < 32 || expected.length > 128) return false;
    const derived = crypto.scryptSync(candidatePassword, Buffer.from(saltB64, 'base64'), expected.length, {
      N,
      r,
      p,
      maxmem: 128 * 1024 * 1024,
    });
    return hasPassword && derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Name comparison for credential login: forgiving about Arabic letter forms
 * and spacing, strict about the actual name. Used only together with the
 * phone number and a correct password.
 */
export function normalizeOperatorNameForCredentialMatch(raw?: unknown): string {
  return sanitizeTextField(raw, 100)
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function hashDeviceSecret(secret: string): string {
  return crypto.createHash('sha256').update(String(secret || ''), 'utf8').digest('hex');
}

export function isValidDeviceSecretHash(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[0-9a-f]{64}$/i.test(raw.trim());
}

function generatePublicId(): string {
  return `usr_${crypto.randomBytes(16).toString('hex')}`;
}

export interface RegisteredUser {
  userKey: string;
  email: string;
  name: string;
  status: 'active' | 'suspended';
  createdAt: string;
  addedBy: string;
}

export function createUserRegistrationStore(options?: {
  persistFilePath?: string;
  durableAdapter?: DurableCollectionAdapter;
}) {
  const persistFilePath = options?.persistFilePath;
  const registeredVersion = createDurableVersionTracker('registeredUsers');
  const durableSaver = createDurableSaver(options?.durableAdapter, 'registeredUsers', registeredVersion);
  const users = new Map<string, RegisteredUser>();
  let lastDurableLoadAt = 0;
  let durableLoadInFlight: Promise<void> | null = null;

  const parseUsers = (parsed: unknown): RegisteredUser[] => {
    const out: RegisteredUser[] = [];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const u = item as Record<string, unknown>;
        const email = typeof u.email === 'string' ? u.email.trim().toLowerCase() : '';
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
        out.push({
          userKey: sanitizeTextField(u.userKey, 80) || `email_${email}`,
          email,
          name: sanitizeTextField(u.name, 100),
          status: u.status === 'suspended' ? 'suspended' : 'active',
          createdAt:
            typeof u.createdAt === 'string' && !Number.isNaN(Date.parse(u.createdAt))
              ? new Date(u.createdAt).toISOString()
              : new Date().toISOString(),
          addedBy: sanitizeTextField(u.addedBy, 120),
        });
      }
    }
    return out;
  };

  /** Union merge by email; a suspension on either side stays suspended. */
  const mergeUsers = (incoming: RegisteredUser[]) => {
    for (const entry of incoming) {
      const existing = users.get(entry.email);
      if (!existing) {
        users.set(entry.email, entry);
      } else if (existing.status !== 'suspended' && entry.status === 'suspended') {
        users.set(entry.email, { ...existing, status: 'suspended' });
      }
    }
  };

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      const { data: parsed } = readJsonWithBackupFallback<unknown>(persistFilePath);
      mergeUsers(parseUsers(parsed));
    } catch {
      // ignore disk read failures
    }
  };

  const saveToDisk = () => {
    const list = Array.from(users.values());
    durableSaver.schedule(list);
    if (!persistFilePath) return;
    try {
      atomicWriteJsonSync(persistFilePath, list);
    } catch {
      // ignore disk persistence failures; durable adapter remains authoritative
    }
  };

  const refreshFromDurable = async (force = false): Promise<void> => {
    if (!options?.durableAdapter) return;
    const now = Date.now();
    if (!force && now - lastDurableLoadAt < 5000) return;
    if (durableLoadInFlight) return durableLoadInFlight;
    lastDurableLoadAt = now;
    durableLoadInFlight = (async () => {
      try {
        await durableSaver.flush();
        const loaded = await registeredVersion.load(options.durableAdapter!);
        if (!loaded.changed) return;
        users.clear();
        for (const entry of parseUsers(loaded.payload)) users.set(entry.email, entry);
        if (persistFilePath) {
          try {
            atomicWriteJsonSync(persistFilePath, Array.from(users.values()));
          } catch {
            // The durable adapter remains authoritative.
          }
        }
      } catch {
        lastDurableLoadAt = 0;
      } finally {
        durableLoadInFlight = null;
      }
    })();
    return durableLoadInFlight;
  };

  const initDurable = async (): Promise<{ durable: boolean }> => {
    if (!options?.durableAdapter) return { durable: false };
    mergeUsers(
      parseUsers((await registeredVersion.load(options.durableAdapter)).payload)
    );
    saveToDisk();
    await durableSaver.flush();
    return { durable: true };
  };

  loadFromDisk();

  const addUser = (params: { email: string; name: string; addedBy: string }): RegisteredUser => {
    const email = params.email.trim().toLowerCase();
    const userKey = `email_${email}`;
    const entry: RegisteredUser = {
      userKey,
      email,
      name: sanitizeTextField(params.name, 100),
      status: 'active',
      createdAt: new Date().toISOString(),
      addedBy: sanitizeTextField(params.addedBy, 120),
    };
    users.set(email, entry);
    saveToDisk();
    return entry;
  };

  const removeUser = (rawEmail: string): RegisteredUser | null => {
    const email = rawEmail.trim().toLowerCase();
    const entry = users.get(email);
    if (!entry) return null;
    users.delete(email);
    saveToDisk();
    return entry;
  };

  const suspendUser = (rawEmail: string): RegisteredUser | null => {
    const email = rawEmail.trim().toLowerCase();
    const entry = users.get(email);
    if (!entry) return null;
    entry.status = 'suspended';
    users.set(email, entry);
    saveToDisk();
    return entry;
  };

  const activateUser = (rawEmail: string): RegisteredUser | null => {
    const email = rawEmail.trim().toLowerCase();
    const entry = users.get(email);
    if (!entry) return null;
    entry.status = 'active';
    users.set(email, entry);
    saveToDisk();
    return entry;
  };

  const getByEmail = (rawEmail: string): RegisteredUser | null => {
    const email = rawEmail.trim().toLowerCase();
    return users.get(email) || null;
  };

  const listUsers = (): RegisteredUser[] =>
    Array.from(users.values()).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const exportRaw = (): RegisteredUser[] =>
    JSON.parse(JSON.stringify(listUsers())) as RegisteredUser[];
  const importMerge = (raw: unknown): number => {
    mergeUsers(parseUsers(raw));
    saveToDisk();
    return users.size;
  };

  return {
    addUser,
    removeUser,
    suspendUser,
    activateUser,
    getByEmail,
    listUsers,
    exportRaw,
    importMerge,
    initDurable,
    refreshFromDurable,
    flushPersistence: durableSaver.flush,
  };
}

export function createUserApprovalStore(options?: {
  persistFilePath?: string;
  durableAdapter?: DurableCollectionAdapter;
}) {
  const persistFilePath = options?.persistFilePath;
  const approvalsVersion = createDurableVersionTracker('userApprovals');
  const durableSaver = createDurableSaver(options?.durableAdapter, 'userApprovals', approvalsVersion);
  const approvals = new Map<string, StoredUserApproval>();

  const parseApprovals = (parsed: unknown): StoredUserApproval[] => {
    const out: StoredUserApproval[] = [];
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(0, MAX_USER_APPROVALS)) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
          const a = item as Record<string, unknown>;
          const userKey = sanitizeTextField(a.userKey, 120);
          if (!userKey) continue;
          const status =
            a.status === 'approved' || a.status === 'suspended' ? a.status : 'pending';
          const publicId =
            typeof a.publicId === 'string' && /^usr_[0-9a-f]{32}$/.test(a.publicId)
              ? a.publicId
              : undefined;
          out.push({
            userKey,
            ...(a.deviceId ? { deviceId: sanitizeTextField(a.deviceId, 64) } : {}),
            ...(a.operatorName ? { operatorName: sanitizeTextField(a.operatorName, 100) } : {}),
            ...(a.operatorPhone ? { operatorPhone: sanitizePhoneField(a.operatorPhone, 30) } : {}),
            status,
            requestedAt:
              typeof a.requestedAt === 'string' && !Number.isNaN(Date.parse(a.requestedAt))
                ? new Date(a.requestedAt).toISOString()
                : new Date().toISOString(),
            ...(typeof a.decidedAt === 'string' && !Number.isNaN(Date.parse(a.decidedAt))
              ? { decidedAt: new Date(a.decidedAt).toISOString() }
              : {}),
            ...(a.decidedBy ? { decidedBy: sanitizeTextField(a.decidedBy, 120) } : {}),
            ...(publicId ? { publicId } : {}),
            ...(isValidDeviceSecretHash(a.deviceSecretHash)
              ? { deviceSecretHash: String(a.deviceSecretHash).toLowerCase() }
              : {}),
            ...(Array.isArray(a.devices)
              ? {
                  devices: a.devices
                    .filter(
                      (d): d is Record<string, unknown> =>
                        Boolean(d) && typeof d === 'object' && !Array.isArray(d)
                    )
                    .map((d) => ({
                      deviceId: sanitizeTextField(d.deviceId, 64),
                      deviceSecretHash: isValidDeviceSecretHash(d.deviceSecretHash)
                        ? String(d.deviceSecretHash).toLowerCase()
                        : '',
                      addedAt:
                        typeof d.addedAt === 'string' && !Number.isNaN(Date.parse(d.addedAt))
                          ? new Date(d.addedAt).toISOString()
                          : new Date().toISOString(),
                      ...(typeof d.lastLoginAt === 'string' &&
                      !Number.isNaN(Date.parse(d.lastLoginAt))
                        ? { lastLoginAt: new Date(d.lastLoginAt).toISOString() }
                        : {}),
                    }))
                    .filter((d) => d.deviceId && d.deviceSecretHash)
                    .slice(0, MAX_APPROVAL_DEVICES),
                }
              : {}),
            ...(isValidOperatorPasswordHash(a.passwordHash)
              ? { passwordHash: a.passwordHash }
              : {}),
            ...(typeof a.passwordSetAt === 'string' && !Number.isNaN(Date.parse(a.passwordSetAt))
              ? { passwordSetAt: new Date(a.passwordSetAt).toISOString() }
              : {}),
            ...(a.passwordResetRequired === true ? { passwordResetRequired: true } : {}),
            ...(typeof a.recoveryCodeHash === 'string' && /^[0-9a-f]{64}$/i.test(a.recoveryCodeHash)
              ? { recoveryCodeHash: a.recoveryCodeHash.toLowerCase() }
              : {}),
            ...(typeof a.recoveryCodeExpiresAt === 'string' && !Number.isNaN(Date.parse(a.recoveryCodeExpiresAt))
              ? { recoveryCodeExpiresAt: new Date(a.recoveryCodeExpiresAt).toISOString() }
              : {}),
            ...(typeof a.recoveryCodeIssuedAt === 'string' && !Number.isNaN(Date.parse(a.recoveryCodeIssuedAt))
              ? { recoveryCodeIssuedAt: new Date(a.recoveryCodeIssuedAt).toISOString() }
              : {}),
            ...(typeof a.registeredAt === 'string' && !Number.isNaN(Date.parse(a.registeredAt))
              ? { registeredAt: new Date(a.registeredAt).toISOString() }
              : {}),
            ...(typeof a.lastLoginAt === 'string' && !Number.isNaN(Date.parse(a.lastLoginAt))
              ? { lastLoginAt: new Date(a.lastLoginAt).toISOString() }
              : {}),
            epoch:
              typeof a.epoch === 'number' && Number.isFinite(a.epoch)
                ? Math.max(0, Math.trunc(a.epoch))
                : 0,
            ...(a.rebindOf ? { rebindOf: sanitizeTextField(a.rebindOf, 120) } : {}),
          });
        }
      }
    return out;
  };

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      const { data: parsed } = readJsonWithBackupFallback<unknown>(persistFilePath);
      for (const entry of parseApprovals(parsed)) approvals.set(entry.userKey, entry);
    } catch {
      // ignore disk read failures
    }
  };

  const saveToDisk = () => {
    // Durable first: on Cloud Run the file is only a cache in /tmp.
    durableSaver.schedule(Array.from(approvals.values()));
    if (!persistFilePath) return;
    try {
      atomicWriteJsonSync(persistFilePath, Array.from(approvals.values()), { mode: 0o600 });
    } catch {
      // ignore disk persistence failures; durable adapter remains authoritative
    }
  };

  /**
   * Merge approval records (durable load + owner backup restore share this):
   * per identity the safer/newer record wins — a decided status
   * (approved/suspended) beats pending, then higher epoch (revocations),
   * then the later decision, then a record carrying a password. Devices
   * from both sides are unioned so a bound device is never orphaned, and a
   * restore can never downgrade an approved user back to pending.
   */
  const mergeApprovalEntries = (incoming: StoredUserApproval[]) => {
    const rank = (e: StoredUserApproval): [number, number, number, number] => [
      e.status !== 'pending' ? 1 : 0,
      e.epoch || 0,
      Date.parse(e.decidedAt || e.lastLoginAt || e.requestedAt) || 0,
      e.passwordHash ? 1 : 0,
    ];
    const compareRank = (a: StoredUserApproval, b: StoredUserApproval): number => {
      const ra = rank(a);
      const rb = rank(b);
      for (let i = 0; i < ra.length; i += 1) {
        if (ra[i] !== rb[i]) return ra[i] - rb[i];
      }
      return 0;
    };
    for (const entry of incoming) {
      const local = approvals.get(entry.userKey);
      if (!local) {
        approvals.set(entry.userKey, entry);
        continue;
      }
      const winner = compareRank(entry, local) >= 0 ? entry : local;
      const loser = winner === entry ? local : entry;
      const devices = new Map<string, StoredApprovalDevice>();
      for (const d of [...(loser.devices || []), ...(winner.devices || [])]) {
        if (d.deviceId && d.deviceSecretHash) devices.set(d.deviceId, d);
      }
      if (loser.deviceId && loser.deviceSecretHash && !devices.has(loser.deviceId)) {
        devices.set(loser.deviceId, {
          deviceId: loser.deviceId,
          deviceSecretHash: loser.deviceSecretHash,
          addedAt: loser.registeredAt || loser.requestedAt,
        });
      }
      winner.devices = Array.from(devices.values()).slice(-MAX_APPROVAL_DEVICES);
      if (!winner.passwordHash && loser.passwordHash && winner.status === loser.status) {
        winner.passwordHash = loser.passwordHash;
        winner.passwordSetAt = loser.passwordSetAt;
        winner.passwordResetRequired = loser.passwordResetRequired;
      }
      const recoverySource =
        (Date.parse(entry.recoveryCodeIssuedAt || '') || 0) >
        (Date.parse(local.recoveryCodeIssuedAt || '') || 0)
          ? entry
          : local;
      winner.recoveryCodeIssuedAt = recoverySource.recoveryCodeIssuedAt;
      if (recoverySource.recoveryCodeHash && recoverySource.recoveryCodeExpiresAt) {
        winner.recoveryCodeHash = recoverySource.recoveryCodeHash;
        winner.recoveryCodeExpiresAt = recoverySource.recoveryCodeExpiresAt;
      } else {
        delete winner.recoveryCodeHash;
        delete winner.recoveryCodeExpiresAt;
      }
      approvals.set(entry.userKey, winner);
    }
  };

  const initDurable = async (): Promise<{ durable: boolean }> => {
    if (!options?.durableAdapter) return { durable: false };
    mergeApprovalEntries(
      parseApprovals((await approvalsVersion.load(options.durableAdapter)).payload)
    );
    saveToDisk();
    await durableSaver.flush();
    return { durable: true };
  };

  /**
   * Converge with other instances (Youssef 2026-12-18: dashboard showed
   * NO users while he was using the app). Approvals registered on one
   * Cloud Run instance were invisible to another forever because this
   * store only loaded durable state at boot. Version-checked load, so
   * polling transfers nothing when unchanged.
   */
  let durableLoadInFlight: Promise<void> | null = null;
  const refreshFromDurable = async (): Promise<void> => {
    if (!options?.durableAdapter) return;
    if (durableLoadInFlight) return durableLoadInFlight;
    durableLoadInFlight = (async () => {
      try {
        const loaded = await approvalsVersion.load(options.durableAdapter!);
        if (loaded.changed) mergeApprovalEntries(parseApprovals(loaded.payload));
      } catch (err) {
        console.error('UserApprovalStore durable load failed:', err);
        throw err; // Propagate for 503 response
      } finally {
        durableLoadInFlight = null;
      }
    })();
    return durableLoadInFlight;
  };

  loadFromDisk();

  const evictOverflowPending = (protectedKey: string) => {
    while (approvals.size > MAX_USER_APPROVALS) {
      const oldestPending = Array.from(approvals.values())
        .filter((e) => e.status === 'pending' && e.userKey !== protectedKey)
        .sort((a, b) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt))[0];
      if (!oldestPending) break;
      approvals.delete(oldestPending.userKey);
    }
  };

  /** All devices bound to an entry, merging the legacy primary fields. */
  const entryDevices = (entry: StoredUserApproval): StoredApprovalDevice[] => {
    const byId = new Map<string, StoredApprovalDevice>();
    for (const d of entry.devices || []) {
      if (d.deviceId && d.deviceSecretHash) byId.set(d.deviceId, d);
    }
    if (entry.deviceId && entry.deviceSecretHash && !byId.has(entry.deviceId)) {
      byId.set(entry.deviceId, {
        deviceId: entry.deviceId,
        deviceSecretHash: entry.deviceSecretHash,
        addedAt: entry.registeredAt || entry.requestedAt,
        ...(entry.lastLoginAt ? { lastLoginAt: entry.lastLoginAt } : {}),
      });
    }
    return Array.from(byId.values());
  };

  const isSecretHashBound = (entry: StoredUserApproval, hash?: string): boolean =>
    Boolean(hash) && entryDevices(entry).some((d) => d.deviceSecretHash === hash);

  /** Bind (or refresh) a device on an entry. Caller must have proven identity. */
  const bindDeviceToEntry = (
    entry: StoredUserApproval,
    deviceId: string,
    deviceSecretHash: string
  ): void => {
    const now = new Date().toISOString();
    const devices = entryDevices(entry).filter((d) => d.deviceId !== deviceId);
    devices.push({ deviceId, deviceSecretHash, addedAt: now, lastLoginAt: now });
    entry.devices = devices.slice(-MAX_APPROVAL_DEVICES);
    entry.deviceId = deviceId;
    entry.deviceSecretHash = deviceSecretHash;
  };

  const requestAccess = (params: {
    userKey: string;
    deviceId?: string;
    operatorName?: string;
    operatorPhone?: string;
    deviceSecretHash?: string;
    /** Registration password; hashed with scrypt before storage, never kept raw. */
    password?: string;
  }): StoredUserApproval => {
    const cleanKey = sanitizeTextField(params.userKey, 80) || sanitizeTextField(params.deviceId, 64) || 'unknown';
    const cleanDeviceId = sanitizeTextField(params.deviceId, 64) || cleanKey;
    const cleanHash = isValidDeviceSecretHash(params.deviceSecretHash)
      ? String(params.deviceSecretHash).toLowerCase()
      : undefined;
    // A device already bound to an approved identity (e.g. a second device
    // linked by credential login) resolves to that identity, so re-requesting
    // access never creates a duplicate pending row needing fresh approval.
    const existing = approvals.get(cleanKey) || getByDeviceId(cleanDeviceId) || undefined;
    const passwordFields = (): Partial<StoredUserApproval> =>
      isValidOperatorPassword(params.password)
        ? {
            passwordHash: hashOperatorPassword(params.password),
            passwordSetAt: new Date().toISOString(),
            passwordResetRequired: false,
          }
        : {};

    // An approved/suspended record is never silently overwritten, and its
    // password is never changed by an access request. A request carrying a
    // new device secret becomes a separate owner-visible rebind request; the
    // original identity stays valid until the owner approves. (The normal
    // new-device path is credential login, which needs no owner approval.)
    if (existing && existing.status !== 'pending') {
      if (!cleanHash || isSecretHashBound(existing, cleanHash)) {
        return existing;
      }
      const rebindKey = `${existing.userKey}#rebind-${cleanHash.slice(0, 12)}`;
      const priorRebind = approvals.get(rebindKey);
      if (priorRebind) return priorRebind;
      const rebind: StoredUserApproval = {
        userKey: rebindKey,
        deviceId: cleanDeviceId || existing.deviceId,
        operatorName: sanitizeTextField(params.operatorName, 100) || existing.operatorName,
        operatorPhone: sanitizePhoneField(params.operatorPhone, 30) || existing.operatorPhone,
        status: 'pending',
        requestedAt: new Date().toISOString(),
        ...(existing.registeredAt ? { registeredAt: existing.registeredAt } : {}),
        publicId: existing.publicId,
        deviceSecretHash: cleanHash,
        epoch: existing.epoch || 0,
        rebindOf: existing.userKey,
      };
      approvals.set(rebindKey, rebind);
      evictOverflowPending(rebindKey);
      saveToDisk();
      return rebind;
    }

    if (existing?.deviceSecretHash && cleanHash && !isSecretHashBound(existing, cleanHash)) {
      // Pending record already bound to another secret: keep both visible to
      // the owner instead of silently swapping the secret under review.
      const altKey = `${existing.userKey}#alt-${cleanHash.slice(0, 12)}`;
      const priorAlt = approvals.get(altKey);
      if (priorAlt) return priorAlt;
      const now = new Date().toISOString();
      const alt: StoredUserApproval = {
        userKey: altKey,
        deviceId: cleanDeviceId || existing.deviceId,
        operatorName: sanitizeTextField(params.operatorName, 100) || existing.operatorName,
        operatorPhone: sanitizePhoneField(params.operatorPhone, 30) || existing.operatorPhone,
        status: 'pending',
        requestedAt: now,
        registeredAt: now,
        publicId: generatePublicId(),
        deviceSecretHash: cleanHash,
        devices: [{ deviceId: cleanDeviceId, deviceSecretHash: cleanHash, addedAt: now }],
        ...passwordFields(),
        epoch: 0,
      };
      approvals.set(altKey, alt);
      evictOverflowPending(altKey);
      saveToDisk();
      return alt;
    }

    const now = new Date().toISOString();
    const entry: StoredUserApproval = {
      userKey: existing?.userKey || cleanKey,
      ...(cleanDeviceId ? { deviceId: cleanDeviceId } : {}),
      ...(params.operatorName
        ? { operatorName: sanitizeTextField(params.operatorName, 100) }
        : existing?.operatorName
          ? { operatorName: existing.operatorName }
          : {}),
      ...(params.operatorPhone
        ? { operatorPhone: sanitizePhoneField(params.operatorPhone, 30) }
        : existing?.operatorPhone
          ? { operatorPhone: existing.operatorPhone }
          : {}),
      status: 'pending',
      requestedAt: existing?.requestedAt || now,
      registeredAt: existing?.registeredAt || existing?.requestedAt || now,
      ...(existing?.lastLoginAt ? { lastLoginAt: existing.lastLoginAt } : {}),
      publicId: existing?.publicId || generatePublicId(),
      ...(cleanHash || existing?.deviceSecretHash
        ? { deviceSecretHash: cleanHash || existing?.deviceSecretHash }
        : {}),
      ...(existing?.passwordHash
        ? {
            passwordHash: existing.passwordHash,
            ...(existing.passwordSetAt ? { passwordSetAt: existing.passwordSetAt } : {}),
            ...(existing.passwordResetRequired ? { passwordResetRequired: true } : {}),
          }
        : {}),
      // A still-pending registration may correct its password by re-submitting
      // from the same bound device secret; approved records never reach here.
      ...passwordFields(),
      epoch: existing?.epoch || 0,
    };
    if (cleanDeviceId && entry.deviceSecretHash) {
      entry.devices = entryDevices(entry);
      if (!entry.devices.some((d) => d.deviceId === cleanDeviceId)) {
        entry.devices.push({
          deviceId: cleanDeviceId,
          deviceSecretHash: entry.deviceSecretHash,
          addedAt: now,
        });
      }
    }
    approvals.set(entry.userKey, entry);
    evictOverflowPending(entry.userKey);
    saveToDisk();
    return entry;
  };

  const approveUserResult = (
    rawUserKey: string,
    decidedBy?: string,
    opts?: { transfer?: boolean }
  ): { entry: StoredUserApproval | null; conflict?: StoredUserApproval } => {
    const key = sanitizeTextField(rawUserKey, 120);
    if (!key) return { entry: null };
    const entry = approvals.get(key);
    if (!entry) return { entry: null };

    if (entry.rebindOf) {
      const original = approvals.get(entry.rebindOf);
      approvals.delete(key);
      if (!original) {
        saveToDisk();
        return { entry: null };
      }
      // Owner-approved rebind replaces that device's secret; the person's
      // password, registration date and other bound devices are preserved.
      if (entry.deviceId && entry.deviceSecretHash) {
        bindDeviceToEntry(original, entry.deviceId, entry.deviceSecretHash);
      }
      if (entry.operatorName) original.operatorName = entry.operatorName;
      if (entry.operatorPhone) original.operatorPhone = entry.operatorPhone;
      original.publicId = original.publicId || entry.publicId || generatePublicId();
      original.registeredAt = original.registeredAt || original.requestedAt;
      original.status = 'approved';
      original.epoch = (original.epoch || 0) + 1;
      original.decidedAt = new Date().toISOString();
      if (decidedBy) original.decidedBy = sanitizeTextField(decidedBy, 120);
      approvals.set(original.userKey, original);
      saveToDisk();
      return { entry: original };
    }

    const canonicalPhone = normalizeCanonicalPhoneForMatch(entry.operatorPhone);
    if (canonicalPhone) {
      const other = Array.from(approvals.values()).find(
        (e) =>
          e.userKey !== key &&
          !e.rebindOf &&
          e.status === 'approved' &&
          normalizeCanonicalPhoneForMatch(e.operatorPhone) === canonicalPhone
      );
      if (other) {
        if (!opts?.transfer) return { entry: null, conflict: other };
        // Explicit owner transfer: new device inherits the public identity,
        // the old record is suspended and its tokens are revoked by epoch.
        entry.publicId = other.publicId || entry.publicId || generatePublicId();
        entry.registeredAt = other.registeredAt || other.requestedAt || entry.registeredAt;
        if (!entry.passwordHash && other.passwordHash) {
          entry.passwordHash = other.passwordHash;
          entry.passwordSetAt = other.passwordSetAt;
          entry.passwordResetRequired = other.passwordResetRequired;
        }
        other.status = 'suspended';
        other.epoch = (other.epoch || 0) + 1;
        other.decidedAt = new Date().toISOString();
        if (decidedBy) other.decidedBy = sanitizeTextField(decidedBy, 120);
        approvals.set(other.userKey, other);
      }
    }

    entry.status = 'approved';
    entry.publicId = entry.publicId || generatePublicId();
    entry.registeredAt = entry.registeredAt || entry.requestedAt;
    entry.devices = entryDevices(entry);
    entry.epoch = entry.epoch || 0;
    entry.decidedAt = new Date().toISOString();
    if (decidedBy) entry.decidedBy = sanitizeTextField(decidedBy, 120);
    approvals.set(key, entry);
    saveToDisk();
    return { entry };
  };

  const approveUser = (
    rawUserKey: string,
    decidedBy?: string,
    opts?: { transfer?: boolean }
  ): StoredUserApproval | null => approveUserResult(rawUserKey, decidedBy, opts).entry;

  const suspendUser = (rawUserKey: string, decidedBy?: string): StoredUserApproval | null => {
    const key = sanitizeTextField(rawUserKey, 120);
    if (!key) return null;
    const entry = approvals.get(key);
    if (!entry) return null;
    entry.status = 'suspended';
    entry.epoch = (entry.epoch || 0) + 1;
    delete entry.recoveryCodeHash;
    delete entry.recoveryCodeExpiresAt;
    entry.decidedAt = new Date().toISOString();
    if (decidedBy) entry.decidedBy = sanitizeTextField(decidedBy, 120);
    approvals.set(key, entry);
    saveToDisk();
    return entry;
  };

  const toPublicApproval = (entry: StoredUserApproval): PublicUserApproval => {
    const {
      deviceSecretHash: _omitSecret,
      passwordHash: _omitPassword,
      devices: _omitDevices,
      recoveryCodeHash: _omitRecoveryHash,
      recoveryCodeExpiresAt: _omitRecoveryExpiry,
      recoveryCodeIssuedAt: _omitRecoveryIssuedAt,
      ...rest
    } = entry;
    return {
      ...rest,
      registeredAt: entry.registeredAt || entry.requestedAt,
      hasPassword: Boolean(entry.passwordHash),
      passwordResetRequired: Boolean(entry.passwordResetRequired),
      deviceCount: entryDevices(entry).length,
    };
  };

  const getStatus = (rawUserKey: string): PublicUserApproval | null => {
    const key = sanitizeTextField(rawUserKey, 120);
    if (!key) return null;
    const entry = approvals.get(key) || getByDeviceId(key) || getByPublicId(key);
    return entry ? toPublicApproval(entry) : null;
  };

  const getByDeviceId = (rawDeviceId: string): StoredUserApproval | null => {
    const deviceId = sanitizeTextField(rawDeviceId, 64);
    if (!deviceId) return null;
    const direct = approvals.get(deviceId);
    if (direct && !direct.rebindOf) return direct;
    const matches = Array.from(approvals.values()).filter(
      (e) =>
        !e.rebindOf &&
        (e.deviceId === deviceId || entryDevices(e).some((d) => d.deviceId === deviceId))
    );
    // An approved identity wins over a suspended duplicate for the same device.
    return matches.find((e) => e.status === 'approved') || matches[0] || null;
  };

  const getByPublicId = (rawPublicId: string): StoredUserApproval | null => {
    const publicId = sanitizeTextField(rawPublicId, 80);
    if (!publicId) return null;
    return (
      Array.from(approvals.values()).find((e) => !e.rebindOf && e.publicId === publicId) || null
    );
  };

  /** Return bound device identifiers only; never expose device secrets or hashes. */
  const getDeviceIds = (rawUserKey: string): string[] => {
    const key = sanitizeTextField(rawUserKey, 120);
    if (!key) return [];
    const entry = approvals.get(key) || getByDeviceId(key) || getByPublicId(key);
    return entry ? entryDevices(entry).map((device) => device.deviceId) : [];
  };

  const verifyDeviceSecret = (
    entry: StoredUserApproval,
    secret: unknown,
    deviceId?: string
  ): boolean => {
    if (typeof secret !== 'string' || secret.length < 32) return false;
    const devices = entryDevices(entry);
    const candidates = deviceId
      ? devices.filter((d) => d.deviceId === sanitizeTextField(deviceId, 64))
      : devices;
    if (candidates.length === 0) return false;
    const actual = Buffer.from(hashDeviceSecret(secret), 'utf8');
    return candidates.some((d) => {
      const expected = Buffer.from(d.deviceSecretHash, 'utf8');
      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    });
  };

  const verifyPassword = (entry: StoredUserApproval, password: unknown): boolean =>
    verifyOperatorPasswordHash(entry.passwordHash, password);

  let dummyPasswordHash: string | null = null;
  /**
   * Credential login lookup: approved person matching name + phone + password.
   * Returns null for every mismatch (unknown, pending, suspended, wrong name,
   * phone or password, or legacy account without a password) so callers can
   * answer with one generic error that never reveals which field was wrong.
   * A dummy scrypt verify keeps timing similar when no record matches.
   */
  const verifyCredentials = (params: {
    operatorName?: unknown;
    operatorPhone?: unknown;
    password?: unknown;
  }): StoredUserApproval | null => {
    const canonicalPhone = normalizeCanonicalPhoneForMatch(
      typeof params.operatorPhone === 'string' ? params.operatorPhone : ''
    );
    const nameKey = normalizeOperatorNameForCredentialMatch(
      typeof params.operatorName === 'string' ? params.operatorName : ''
    );
    const entry =
      canonicalPhone && nameKey
        ? Array.from(approvals.values()).find(
            (e) =>
              !e.rebindOf &&
              e.status === 'approved' &&
              normalizeCanonicalPhoneForMatch(e.operatorPhone) === canonicalPhone &&
              normalizeOperatorNameForCredentialMatch(e.operatorName) === nameKey
          ) || null
        : null;
    if (!entry || !isValidOperatorPasswordHash(entry.passwordHash)) {
      if (!dummyPasswordHash) {
        dummyPasswordHash = hashOperatorPassword(crypto.randomBytes(24).toString('hex'));
      }
      verifyOperatorPasswordHash(
        dummyPasswordHash,
        typeof params.password === 'string' ? params.password : 'invalid'
      );
      return null;
    }
    return verifyPassword(entry, params.password) ? entry : null;
  };

  /** Bind a new device after credential login proved the person's identity. */
  const bindDevice = (
    rawUserKey: string,
    rawDeviceId: string,
    rawDeviceSecretHash: string
  ): StoredUserApproval | null => {
    const entry = approvals.get(sanitizeTextField(rawUserKey, 120));
    const deviceId = sanitizeTextField(rawDeviceId, 64);
    if (!entry || entry.rebindOf || !deviceId || !isValidDeviceSecretHash(rawDeviceSecretHash)) {
      return null;
    }
    // A physical device belongs to one identity at a time: a correct
    // credential login by another approved person moves the binding.
    for (const other of approvals.values()) {
      if (other.userKey === entry.userKey || !other.devices) continue;
      const kept = other.devices.filter((d) => d.deviceId !== deviceId);
      if (kept.length !== other.devices.length) {
        other.devices = kept;
        approvals.set(other.userKey, other);
      }
    }
    bindDeviceToEntry(entry, deviceId, String(rawDeviceSecretHash).toLowerCase());
    approvals.set(entry.userKey, entry);
    saveToDisk();
    return entry;
  };

  /**
   * Set/replace the password (legacy setup, forced change, voluntary change).
   * Bumps epoch so tokens issued before the change stop working.
   */
  const setPassword = (
    rawUserKey: string,
    password: unknown
  ): StoredUserApproval | null => {
    const entry = approvals.get(sanitizeTextField(rawUserKey, 120));
    if (!entry || entry.rebindOf || !isValidOperatorPassword(password)) return null;
    entry.passwordHash = hashOperatorPassword(password);
    entry.passwordSetAt = new Date().toISOString();
    entry.passwordResetRequired = false;
    delete entry.recoveryCodeHash;
    delete entry.recoveryCodeExpiresAt;
    entry.epoch = (entry.epoch || 0) + 1;
    approvals.set(entry.userKey, entry);
    saveToDisk();
    return entry;
  };

  const issuePasswordRecoveryCode = (
    rawUserKey: string,
    nowMs = Date.now()
  ): { code: string; expiresAt: string } | null => {
    const entry = approvals.get(sanitizeTextField(rawUserKey, 120));
    if (!entry || entry.rebindOf || entry.status !== 'approved') return null;
    const code = crypto.randomBytes(24).toString('base64url');
    const now = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + 30 * 60 * 1000).toISOString();
    entry.recoveryCodeHash = crypto.createHash('sha256').update(code, 'utf8').digest('hex');
    entry.recoveryCodeIssuedAt = now;
    entry.recoveryCodeExpiresAt = expiresAt;
    approvals.set(entry.userKey, entry);
    saveToDisk();
    return { code, expiresAt };
  };

  /** Verify the user-bound one-time code without consuming it locally. */
  const checkPasswordRecoveryCode = (params: {
    operatorName?: unknown;
    operatorPhone?: unknown;
    recoveryCode?: unknown;
    nowMs?: number;
  }): StoredUserApproval | null => {
    const canonicalPhone = normalizeCanonicalPhoneForMatch(
      typeof params.operatorPhone === 'string' ? params.operatorPhone : ''
    );
    const nameKey = normalizeOperatorNameForCredentialMatch(
      typeof params.operatorName === 'string' ? params.operatorName : ''
    );
    const entry = canonicalPhone && nameKey
      ? Array.from(approvals.values()).find(
          (candidate) =>
            !candidate.rebindOf &&
            candidate.status === 'approved' &&
            normalizeCanonicalPhoneForMatch(candidate.operatorPhone) === canonicalPhone &&
            normalizeOperatorNameForCredentialMatch(candidate.operatorName) === nameKey
        ) || null
      : null;
    const code = typeof params.recoveryCode === 'string' ? params.recoveryCode : '';
    const candidateHash = crypto.createHash('sha256').update(code.slice(0, 256), 'utf8').digest();
    const expectedHash = entry?.recoveryCodeHash && /^[0-9a-f]{64}$/i.test(entry.recoveryCodeHash)
      ? Buffer.from(entry.recoveryCodeHash, 'hex')
      : Buffer.alloc(32);
    const codeMatches = crypto.timingSafeEqual(candidateHash, expectedHash);
    const nowMs = Number.isFinite(params.nowMs) ? Number(params.nowMs) : Date.now();
    if (
      !entry ||
      !codeMatches ||
      !entry.recoveryCodeExpiresAt ||
      Date.parse(entry.recoveryCodeExpiresAt) <= nowMs
    ) {
      return null;
    }
    return entry;
  };

  /** Verify-and-consume in one synchronous store mutation; the next normal login binds the new device. */
  const redeemPasswordRecoveryCode = (params: {
    operatorName?: unknown;
    operatorPhone?: unknown;
    recoveryCode?: unknown;
    newPassword?: unknown;
    nowMs?: number;
  }): StoredUserApproval | null => {
    if (!isValidOperatorPassword(params.newPassword)) return null;
    const entry = checkPasswordRecoveryCode(params);
    const nowMs = Number.isFinite(params.nowMs) ? Number(params.nowMs) : Date.now();
    if (!entry) return null;
    entry.passwordHash = hashOperatorPassword(params.newPassword);
    entry.passwordSetAt = new Date(nowMs).toISOString();
    entry.passwordResetRequired = false;
    delete entry.recoveryCodeHash;
    delete entry.recoveryCodeExpiresAt;
    entry.epoch = (entry.epoch || 0) + 1;
    approvals.set(entry.userKey, entry);
    saveToDisk();
    return entry;
  };

  /**
   * Owner action from the dashboard. 'reset' clears the password so the user
   * must set a new one on an already-bound device; 'force-change' keeps the
   * current password valid for one login that must then change it. The owner
   * can never view the password or its hash.
   */
  const ownerResetPassword = (
    rawUserKey: string,
    mode: 'reset' | 'force-change'
  ): StoredUserApproval | null => {
    const entry = approvals.get(sanitizeTextField(rawUserKey, 120));
    if (!entry || entry.rebindOf) return null;
    if (mode === 'reset') {
      delete entry.passwordHash;
      delete entry.passwordSetAt;
    }
    delete entry.recoveryCodeHash;
    delete entry.recoveryCodeExpiresAt;
    entry.passwordResetRequired = true;
    entry.epoch = (entry.epoch || 0) + 1;
    approvals.set(entry.userKey, entry);
    saveToDisk();
    return entry;
  };

  const markLogin = (rawUserKey: string, rawDeviceId?: string): void => {
    const entry = approvals.get(sanitizeTextField(rawUserKey, 120));
    if (!entry) return;
    const now = new Date().toISOString();
    entry.lastLoginAt = now;
    const deviceId = sanitizeTextField(rawDeviceId, 64);
    if (deviceId) {
      entry.devices = entryDevices(entry).map((d) =>
        d.deviceId === deviceId ? { ...d, lastLoginAt: now } : d
      );
    }
    approvals.set(entry.userKey, entry);
    saveToDisk();
  };

  /**
   * Owner deletion of a sync identity (pending, approved or suspended):
   * removes the approval record entirely. The server pairs this with a
   * durable ban tombstone so re-syncing data cannot recreate the user;
   * only an owner unban + a fresh request + approval can bring them back.
   */
  const deleteUser = (rawUserKey: string): StoredUserApproval | null => {
    const key = sanitizeTextField(rawUserKey, 120);
    if (!key) return null;
    const entry = approvals.get(key) || getByDeviceId(key) || getByPublicId(key);
    if (!entry) return null;
    approvals.delete(entry.userKey);
    saveToDisk();
    return entry;
  };

  const listRequests = (): PublicUserApproval[] =>
    Array.from(approvals.values())
      .sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime())
      .map(toPublicApproval);

  /**
   * Owner-only full backup: raw approvals INCLUDING password/device-secret
   * hashes. This must only ever leave through the owner-session backup
   * endpoint; the file is sensitive and the UI warns about it.
   */
  const exportRaw = (): StoredUserApproval[] =>
    Array.from(approvals.values()).map((entry) => {
      const safe = { ...entry };
      delete safe.recoveryCodeHash;
      delete safe.recoveryCodeExpiresAt;
      delete safe.recoveryCodeIssuedAt;
      return JSON.parse(JSON.stringify(safe)) as StoredUserApproval;
    });
  const importMerge = (raw: unknown): number => {
    const backupWithoutRecoveryCodes = Array.isArray(raw)
      ? raw.map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
          const safe = { ...(item as Record<string, unknown>) };
          delete safe.recoveryCodeHash;
          delete safe.recoveryCodeExpiresAt;
          delete safe.recoveryCodeIssuedAt;
          return safe;
        })
      : raw;
    mergeApprovalEntries(parseApprovals(backupWithoutRecoveryCodes));
    saveToDisk();
    return approvals.size;
  };

  return {
    requestAccess,
    approveUser,
    approveUserResult,
    suspendUser,
    getStatus,
    getByDeviceId,
    getByPublicId,
    getDeviceIds,
    verifyDeviceSecret,
    verifyPassword,
    verifyCredentials,
    bindDevice,
    setPassword,
    issuePasswordRecoveryCode,
    checkPasswordRecoveryCode,
    redeemPasswordRecoveryCode,
    ownerResetPassword,
    markLogin,
    toPublicApproval,
    deleteUser,
    listRequests,
    exportRaw,
    importMerge,
    initDurable,
    refreshFromDurable,
    flushPersistence: durableSaver.flush,
  };
}
