import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSeries,
  computeKpis,
  deltaPercent,
  filterReports,
  groupBy,
  periodWindow,
  sparklinePoints,
  DEFAULT_INDICATOR_FILTERS,
} from './indicators';
import type { ReportRecord } from './reportLogic';

function report(partial: Partial<ReportRecord>): ReportRecord {
  return {
    id: Math.random().toString(36).slice(2),
    contractor: 'مقاول أ',
    reportType: 'تسرب',
    location: 'الروضة',
    workOrder: 'WO-1',
    operationDate: '2026-12-10',
    operationStartTime: '08:00',
    whatsappReceivedTime: '08:00',
    assignmentDate: '2026-12-10',
    assignmentTime: '08:10',
    reportIssue: '',
    assignmentDelayMinutes: 5,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-10T08:10:00',
    ...partial,
  };
}

const reports = [
  report({ assignmentDate: '2026-12-15', assignmentDelayMinutes: 5 }),
  report({ assignmentDate: '2026-12-14', assignmentDelayMinutes: 40, location: 'الغزالة' }),
  report({ assignmentDate: '2026-12-01', assignmentDelayMinutes: 10, reportType: 'انسداد' }),
  report({ assignmentDate: '2026-11-20', assignmentDelayMinutes: 60 }),
  report({ assignmentDate: '2026-11-18', assignmentDelayMinutes: 3 }),
];

test('period window anchors at newest record and filters current vs previous', () => {
  const window = periodWindow(reports, 7);
  const current = filterReports(reports, DEFAULT_INDICATOR_FILTERS, 15, window, 'current');
  const previous = filterReports(reports, DEFAULT_INDICATOR_FILTERS, 15, window, 'previous');
  assert.equal(current.length, 2);
  assert.equal(previous.length, 0);
});

test('dimension filters combine (location + status + type)', () => {
  const window = periodWindow(reports, 0);
  const filtered = filterReports(
    reports,
    { ...DEFAULT_INDICATOR_FILTERS, periodDays: 0, location: 'الغزالة', status: 'delayed' },
    15,
    window
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].assignmentDelayMinutes, 40);
});

test('kpis and deltas are real or null, never invented', () => {
  const kpis = computeKpis(reports, 15);
  assert.equal(kpis.total, 5);
  assert.equal(kpis.delayed, 2);
  assert.equal(kpis.onTimeRate, 60);
  assert.equal(deltaPercent(3, 2), 50);
  assert.equal(deltaPercent(3, 0), null);
  assert.equal(deltaPercent(null, 2), null);
  assert.equal(computeKpis([], 15).onTimeRate, null);
});

test('series buckets and grouping sum back to the filtered total', () => {
  const window = periodWindow(reports, 7);
  const current = filterReports(reports, DEFAULT_INDICATOR_FILTERS, 15, window);
  const series = buildSeries(current, window, 30, 15, false);
  assert.equal(series.reduce((sum, p) => sum + p.total, 0), current.length);
  const groups = groupBy(reports, 'location', 15);
  assert.equal(groups.reduce((sum, g) => sum + g.total, 0), reports.length);
  assert.ok(sparklinePoints([1, 3, 2]).includes(','));
  assert.equal(sparklinePoints([]), '');
});
