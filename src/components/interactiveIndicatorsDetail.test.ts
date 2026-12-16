import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DETAIL_PAGE_SIZE,
  DETAIL_PAGE_SIZE_OPTIONS,
  latestDetailRows,
  loadDetailPageSize,
  parseDetailPageSize,
  saveDetailPageSize,
} from './InteractiveIndicators';
import type { ReportRecord } from '../utils/reportLogic';

const rec = (id: string, assignmentDate: string, assignmentTime = '08:00') =>
  ({
    id,
    workOrder: id,
    assignmentDate,
    assignmentTime,
    operationDate: assignmentDate,
    createdAt: `2026-12-${assignmentDate.slice(0, 2)}T${assignmentTime}:00.000Z`,
  }) as ReportRecord;

test('filtered detail defaults to latest 5, choices 5/10/25/all', () => {
  assert.equal(DEFAULT_DETAIL_PAGE_SIZE, 5);
  assert.deepEqual(DETAIL_PAGE_SIZE_OPTIONS, [5, 10, 25, 'all']);
  const rows = Array.from({ length: 30 }, (_, i) =>
    rec(`r${i + 1}`, `${String((i % 28) + 1).padStart(2, '0')}-12-2026`)
  );
  const latest5 = latestDetailRows(rows, 5);
  assert.equal(latest5.length, 5);
  assert.equal(latest5[0].assignmentDate, '28-12-2026');
  assert.equal(latestDetailRows(rows, 10).length, 10);
  assert.equal(latestDetailRows(rows, 25).length, 25);
  assert.equal(latestDetailRows(rows, 'all').length, 30);
  // Same-day tie-break: later assignment time first.
  const sameDay = [rec('a', '10-12-2026', '08:00'), rec('b', '10-12-2026', '11:30')];
  assert.deepEqual(latestDetailRows(sameDay, 5).map((r) => r.id), ['b', 'a']);
});

test('detail page size choice persists and invalid values fall back to 5', () => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  };
  try {
    assert.equal(loadDetailPageSize(), 5);
    saveDetailPageSize(25);
    assert.equal(loadDetailPageSize(), 25);
    saveDetailPageSize('all');
    assert.equal(loadDetailPageSize(), 'all');
    assert.equal(parseDetailPageSize('7'), 5);
    assert.equal(parseDetailPageSize(null), 5);
  } finally {
    delete (globalThis as Record<string, unknown>).localStorage;
  }
});

test('indicators offer a custom from/to date range', async () => {
  const React = (await import('react')).default;
  const { renderToString } = await import('react-dom/server');
  const { InteractiveIndicators } = await import('./InteractiveIndicators');
  const html = renderToString(
    React.createElement(InteractiveIndicators, { reports: [], thresholdMinutes: 15, isEn: false })
  );
  assert.match(html, /data-testid="indicators-date-from"/);
  assert.match(html, /data-testid="indicators-date-to"/);
  assert.match(html, /من يوم/);
  assert.match(html, /إلى يوم/);
});
