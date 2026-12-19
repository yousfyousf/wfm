import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDailyWorkspaceSummary,
  normalizeReportDateKey,
  resolveWorkspaceAlertLevel,
} from './workspaceHeaderSummary';
import type { ReportRecord } from './reportLogic';

function makeReport(overrides: Partial<ReportRecord>): ReportRecord {
  return {
    id: overrides.id || 'r-1',
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
    location: 'حائل',
    workOrder: '15027062010001',
    operationDate: '19-12-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '08:00',
    assignmentDate: '19-12-2026',
    assignmentTime: '08:10',
    reportIssue: '',
    assignmentDelayMinutes: 10,
    assignmentIssue: '',
    monthYear: '12-2026',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    createdAt: '2026-12-19T08:00:00.000Z',
    ...overrides,
  };
}

test('normalizeReportDateKey handles DMY, YMD, slashes, and single-digit padding', () => {
  assert.equal(normalizeReportDateKey('9/2/2026'), '09-02-2026');
  assert.equal(normalizeReportDateKey('2026-12-05T10:30:00Z'), '05-12-2026');
  assert.equal(normalizeReportDateKey('19-12-2026'), '19-12-2026');
  assert.equal(normalizeReportDateKey(''), '');
});

test('computeDailyWorkspaceSummary prefers today records and computes ratios & alerts accurately', () => {
  const reports = [
    makeReport({ id: 't1', operationDate: '19-12-2026', assignmentDelayMinutes: 8 }),
    makeReport({ id: 't2', operationDate: '19-12-2026', assignmentDelayMinutes: 12 }),
    makeReport({ id: 't3', operationDate: '19-12-2026', assignmentDelayMinutes: 25 }),
    makeReport({ id: 'old', operationDate: '10-12-2026', assignmentDate: '10-12-2026', assignmentDelayMinutes: 60 }),
  ];

  const summary = computeDailyWorkspaceSummary(reports, {
    maxDelayThreshold: 15,
    todayStr: '19-12-2026',
  });

  assert.equal(summary.scope, 'today');
  assert.equal(summary.total, 3);
  assert.equal(summary.onTime, 2);
  assert.equal(summary.delayed, 1);
  assert.equal(summary.completionRatio, 67);
  assert.equal(summary.alertLevel, 'warning');
});

test('computeDailyWorkspaceSummary falls back cleanly to active scope when no today records exist', () => {
  const reports = [
    makeReport({ id: 'h1', operationDate: '05-11-2026', assignmentDate: '05-11-2026', assignmentDelayMinutes: 5 }),
    makeReport({ id: 'h2', operationDate: '05-11-2026', assignmentDate: '05-11-2026', assignmentDelayMinutes: 40 }),
    makeReport({ id: 'h3', operationDate: '05-11-2026', assignmentDate: '05-11-2026', assignmentDelayMinutes: 45 }),
  ];

  const summary = computeDailyWorkspaceSummary(reports, {
    maxDelayThreshold: 15,
    todayStr: '19-12-2026',
  });

  assert.equal(summary.scope, 'active');
  assert.equal(summary.total, 3);
  assert.equal(summary.delayed, 2);
  assert.equal(summary.alertLevel, 'critical');
  assert.equal(resolveWorkspaceAlertLevel(0, 0), 'idle');
  assert.equal(resolveWorkspaceAlertLevel(4, 0), 'ok');
});

test('computeDailyWorkspaceSummary handles empty list cleanly', () => {
  const summary = computeDailyWorkspaceSummary([], { todayStr: '19-12-2026' });
  assert.equal(summary.total, 0);
  assert.equal(summary.completionRatio, null);
  assert.equal(summary.alertLevel, 'idle');
});
