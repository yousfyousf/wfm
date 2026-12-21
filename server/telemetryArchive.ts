export interface ArchiveEvent {
  id: string;
  eventId?: string;
  sqlRowId?: number;
  localSeq?: number;
  timestamp: string;
  editedAt?: string;
  operatorName?: string;
  operatorPhone?: string;
  deviceId?: string;
  actionSummary?: string;
  actionType?: string;
  workOrder?: string;
  ownerNotes?: string;
  report?: { contractor?: string; location?: string };
}

export function mapSqlArchiveEvent<T extends { id: number }>(
  event: T
): Omit<T, 'id'> & { id: string; sqlRowId: number } {
  const { id, ...rest } = event;
  return { ...rest, id: `sql_${id}`, sqlRowId: id };
}

export interface LocalArchiveQuery {
  search?: string;
  category?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
  sort?: 'newest' | 'oldest' | 'action' | 'operator';
}

export function resolveEventIdentity(event: ArchiveEvent): string {
  if (Number.isSafeInteger(event.sqlRowId) && event.sqlRowId! > 0) return `sql_${event.sqlRowId}`;
  return String(event.eventId || event.id);
}

function eventTime(event: ArchiveEvent): number {
  const value = Date.parse(event.timestamp);
  return Number.isFinite(value) ? value : 0;
}

function compareStableEventId(a: ArchiveEvent, b: ArchiveEvent): number {
  const aSql = Number.isSafeInteger(a.sqlRowId) ? a.sqlRowId! : 0;
  const bSql = Number.isSafeInteger(b.sqlRowId) ? b.sqlRowId! : 0;
  if (aSql !== bSql) return aSql - bSql;
  const aLocal = Number.isSafeInteger(a.localSeq) ? a.localSeq! : 0;
  const bLocal = Number.isSafeInteger(b.localSeq) ? b.localSeq! : 0;
  if (aLocal !== bLocal) return aLocal - bLocal;
  return String(a.id).localeCompare(String(b.id));
}

export function mergeIncrementalEvents<T extends ArchiveEvent>(
  current: T[],
  incoming: T[],
  cap = 300
): T[] {
  const byId = new Map<string, T>();
  for (const event of current) byId.set(resolveEventIdentity(event), event);
  for (const event of incoming) {
    const key = resolveEventIdentity(event);
    const previous = byId.get(key);
    if (!previous) {
      byId.set(key, event);
      continue;
    }
    const previousEdited = Date.parse(previous.editedAt || previous.timestamp) || 0;
    const nextEdited = Date.parse(event.editedAt || event.timestamp) || 0;
    if (nextEdited >= previousEdited) byId.set(key, event);
  }
  return Array.from(byId.values())
    .sort((a, b) => eventTime(b) - eventTime(a) || compareStableEventId(b, a))
    .slice(0, Math.max(0, Math.floor(cap)));
}

function localCategoryMatches(actionType: string, category: string): boolean {
  const value = actionType.toLowerCase();
  const terms: Record<string, string[]> = {
    CREATE: ['create', 'created', 'add', 'insert', 'new'],
    UPDATE: ['update', 'updated', 'edit', 'modified'],
    DELETE: ['delete', 'deleted', 'remove'],
    LOGIN: ['login', 'session', 'auth'],
    EXPORT: ['export', 'download'],
    SETTINGS: ['setting', 'config', 'preference'],
    SECURITY: ['security', 'ban', 'unban', 'password', 'block'],
  };
  const needles = terms[category.toUpperCase()];
  return !needles || needles.some((needle) => value.includes(needle));
}

export function filterAndPageLocalEvents<T extends ArchiveEvent>(
  events: T[],
  query: LocalArchiveQuery
): { events: T[]; total: number; page: number; pageSize: number; totalPages: number } {
  const page = Number.isSafeInteger(query.page) && (query.page || 0) > 0 ? query.page! : 1;
  const pageSize = Number.isSafeInteger(query.pageSize) && (query.pageSize || 0) > 0
    ? Math.min(query.pageSize!, 500)
    : 50;
  const q = String(query.search || '').trim().toLowerCase();
  const from = query.from ? Date.parse(query.from) : Number.NaN;
  const to = query.to ? Date.parse(query.to) : Number.NaN;
  const filtered = events.filter((event) => {
    const timestamp = eventTime(event);
    if (Number.isFinite(from) && timestamp < from) return false;
    if (Number.isFinite(to) && timestamp > to) return false;
    if (query.category && query.category.toUpperCase() !== 'ALL' && !localCategoryMatches(event.actionType || '', query.category)) return false;
    if (!q) return true;
    return [event.operatorName, event.operatorPhone, event.deviceId, event.actionSummary,
      event.actionType, event.workOrder, event.ownerNotes, event.report?.contractor,
      event.report?.location].some((value) => String(value || '').toLowerCase().includes(q));
  });
  const sort = query.sort || 'newest';
  filtered.sort((a, b) => {
    if (sort === 'oldest') return eventTime(a) - eventTime(b) || compareStableEventId(a, b);
    if (sort === 'action') return String(a.actionType || '').localeCompare(String(b.actionType || '')) || eventTime(b) - eventTime(a) || compareStableEventId(b, a);
    if (sort === 'operator') return String(a.operatorName || '').localeCompare(String(b.operatorName || '')) || eventTime(b) - eventTime(a) || compareStableEventId(b, a);
    return eventTime(b) - eventTime(a) || compareStableEventId(b, a);
  });
  const total = filtered.length;
  const start = (page - 1) * pageSize;
  return { events: filtered.slice(start, start + pageSize), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}
