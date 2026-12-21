import assert from 'node:assert/strict';
import test from 'node:test';
import { filterAndPageLocalEvents, mapSqlArchiveEvent, mergeIncrementalEvents } from './telemetryArchive.ts';

type Event = {
  id: string;
  sqlRowId?: number;
  eventId?: string;
  timestamp: string;
  editedAt?: string;
  operatorName?: string;
  actionType?: string;
  actionSummary?: string;
};

const event = (id: number, timestamp: string, actionSummary = `event ${id}`): Event => ({
  id: `sql_${id}`,
  sqlRowId: id,
  timestamp,
  operatorName: 'Operator',
  actionType: 'UPDATE_REPORT',
  actionSummary,
});

test('SQL archive mapping namespaces row IDs and retains the numeric database key', () => {
  const mapped = mapSqlArchiveEvent({
    id: 731,
    timestamp: '2026-12-21T00:00:00.000Z',
    actionSummary: 'حدث SQL تاريخي',
  });
  assert.equal(mapped.id, 'sql_731');
  assert.equal(mapped.sqlRowId, 731);
  assert.equal(mapped.actionSummary, 'حدث SQL تاريخي');
});

test('incremental merge is idempotent and stable when timestamps tie', () => {
  const sameTime = '2026-12-21T00:00:00.000Z';
  const first = [event(4, sameTime), event(3, sameTime)];
  const delta = [event(3, sameTime, 'updated duplicate'), event(5, sameTime)];
  const once = mergeIncrementalEvents(first, delta, 300);
  const twice = mergeIncrementalEvents(once, delta, 300);
  assert.deepEqual(once.map((item) => item.sqlRowId), [5, 4, 3]);
  assert.deepEqual(twice.map((item) => item.sqlRowId), [5, 4, 3]);
  assert.equal(twice.find((item) => item.sqlRowId === 3)?.actionSummary, 'updated duplicate');
});

test('local archive uses monotonic sequence for equal timestamps and stable pages', () => {
  const sameTime = '2026-12-21T00:00:00.000Z';
  const input = [
    { id: 'later', localSeq: 2, timestamp: sameTime },
    { id: 'earlier', localSeq: 1, timestamp: sameTime },
    { id: 'last', localSeq: 3, timestamp: sameTime },
  ];
  const newest1 = filterAndPageLocalEvents(input, { page: 1, pageSize: 2, sort: 'newest' });
  const newest2 = filterAndPageLocalEvents(input, { page: 2, pageSize: 2, sort: 'newest' });
  const oldest = filterAndPageLocalEvents(input, { page: 1, pageSize: 3, sort: 'oldest' });
  assert.deepEqual(newest1.events.map((item) => item.localSeq), [3, 2]);
  assert.deepEqual(newest2.events.map((item) => item.localSeq), [1]);
  assert.deepEqual(oldest.events.map((item) => item.localSeq), [1, 2, 3]);
});

test('archive pages have deterministic ordering, no overlap, and explicit totals', () => {
  const sameTime = '2026-12-21T00:00:00.000Z';
  const all = [event(1, sameTime), event(2, sameTime), event(3, '2026-12-20T00:00:00.000Z')];
  const page1 = filterAndPageLocalEvents(all, { page: 1, pageSize: 2 });
  const page2 = filterAndPageLocalEvents(all, { page: 2, pageSize: 2 });
  assert.equal(page1.total, 3);
  assert.equal(page1.totalPages, 2);
  assert.deepEqual(page1.events.map((item) => item.sqlRowId), [2, 1]);
  assert.deepEqual(page2.events.map((item) => item.sqlRowId), [3]);
  assert.equal(new Set([...page1.events, ...page2.events].map((item) => item.sqlRowId)).size, 3);
});

test('archive search, category and date filters apply before pagination', () => {
  const all = [
    { ...event(1, '2026-12-21T00:00:00.000Z', 'meter updated'), operatorName: 'Sara' },
    { ...event(2, '2026-12-19T00:00:00.000Z', 'report created'), operatorName: 'Ahmed', actionType: 'CREATE_REPORT' },
    { ...event(3, '2026-12-21T00:00:00.000Z', 'other'), operatorName: 'Sara', actionType: 'DELETE_REPORT' },
  ];
  const result = filterAndPageLocalEvents(all, {
    search: 'sara', category: 'UPDATE', from: '2026-12-20T00:00:00.000Z', page: 1, pageSize: 1,
  });
  assert.equal(result.total, 1);
  assert.equal(result.events[0]?.sqlRowId, 1);
});
