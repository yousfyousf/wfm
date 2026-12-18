import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyReportFilename,
  historicalReportFilename,
  reportDateRange,
} from './exportFilenames';

test('daily report filename carries the reported day', () => {
  assert.equal(
    dailyReportFilename('2026-12-16'),
    'متابعة البلاغات اليومية - 16-12-2026.xlsx'
  );
  assert.equal(dailyReportFilename(''), 'متابعة البلاغات اليومية.xlsx');
});

test('historical filename carries the real covered range', () => {
  const reports = [
    { assignmentDate: '2026-12-16', operationDate: '2026-12-16' },
    { assignmentDate: '2026-01-05', operationDate: '2026-01-05' },
    { assignmentDate: '', operationDate: '2026-06-01' },
  ];
  assert.deepEqual(reportDateRange(reports), { from: '2026-01-05', to: '2026-12-16' });
  assert.equal(
    historicalReportFilename(reports),
    'السجل التاريخي الكامل - من 2026-01-05 إلى 2026-12-16.xlsx'
  );
  assert.equal(
    historicalReportFilename([{ assignmentDate: '2026-12-16', operationDate: '' }]),
    'السجل التاريخي الكامل - 2026-12-16.xlsx'
  );
  assert.equal(historicalReportFilename([]), 'السجل التاريخي الكامل.xlsx');
});
