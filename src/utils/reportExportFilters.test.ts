import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReportRecord } from './reportLogic';
import {
  filterReportsForExcel,
  type ReportExcelFilters,
} from './reportExportFilters';

function makeReport(
  id: string,
  reportType: string,
  reportIssue: string
): ReportRecord {
  return {
    id,
    contractor: '',
    reportType,
    location: '',
    workOrder: '',
    operationDate: '',
    operationStartTime: '',
    whatsappReceivedTime: '',
    assignmentDate: '',
    assignmentTime: '',
    reportIssue,
    assignmentDelayMinutes: 0,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '',
    createdAt: '',
  };
}

const reports = [
  makeReport('1', 'تسرب عداد', 'انسداد'),
  makeReport('2', 'انقطاع مياه', 'منطقة مرتفعة'),
  makeReport('3', 'تسرب عداد', 'منطقة مرتفعة'),
  makeReport('4', '', ''),
];

const noFilters: ReportExcelFilters = {
  reportType: { mode: 'include', values: [] },
  reportIssue: { mode: 'include', values: [] },
};

test('empty selections leave the report list unchanged', () => {
  assert.deepEqual(
    filterReportsForExcel(reports, noFilters).map((report) => report.id),
    ['1', '2', '3', '4']
  );
});

test('include mode can combine report type and issue selections', () => {
  const result = filterReportsForExcel(reports, {
    reportType: { mode: 'include', values: ['تسرب عداد'] },
    reportIssue: { mode: 'include', values: ['منطقة مرتفعة'] },
  });
  assert.deepEqual(result.map((report) => report.id), ['3']);
});

test('exclude mode removes selected values while leaving other values', () => {
  const result = filterReportsForExcel(reports, {
    reportType: { mode: 'exclude', values: ['تسرب عداد'] },
    reportIssue: { mode: 'include', values: [] },
  });
  assert.deepEqual(result.map((report) => report.id), ['2', '4']);
});

test('blank values can be selected for inclusion or exclusion', () => {
  const included = filterReportsForExcel(reports, {
    reportType: { mode: 'include', values: [''] },
    reportIssue: { mode: 'include', values: [''] },
  });
  const excluded = filterReportsForExcel(reports, {
    reportType: { mode: 'exclude', values: [''] },
    reportIssue: { mode: 'include', values: [] },
  });
  assert.deepEqual(included.map((report) => report.id), ['4']);
  assert.deepEqual(excluded.map((report) => report.id), ['1', '2', '3']);
});

test('filter values are trimmed before matching', () => {
  const result = filterReportsForExcel(reports, {
    reportType: { mode: 'include', values: ['  تسرب عداد  '] },
    reportIssue: { mode: 'include', values: [] },
  });
  assert.deepEqual(result.map((report) => report.id), ['1', '3']);
});
