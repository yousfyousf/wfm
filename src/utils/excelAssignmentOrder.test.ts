import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { exportReportsToExcelBlob } from './excelExport';
import { createSelectedReportsCsvBlob } from './bulkExport';
import {
  groupReportsByExportMode,
  parseReportDateFlexible,
  parseReportTimeFlexible,
  sortReportsByAssignmentDateAsc,
  type ReportRecord,
} from './reportLogic';

function rec(partial: Partial<ReportRecord>): ReportRecord {
  return {
    id: partial.workOrder || 'x',
    contractor: 'مقاول',
    reportType: 'تسرب',
    location: 'حي',
    workOrder: 'WO-0',
    operationDate: '01-12-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '',
    assignmentDate: '01-12-2026',
    assignmentTime: '08:10',
    reportIssue: '',
    assignmentDelayMinutes: 10,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-01T08:10:00.000Z',
    ...partial,
  } as ReportRecord;
}

// Deliberately newest-added first, mixed real stored formats.
const shuffled: ReportRecord[] = [
  rec({ workOrder: 'WO-15', assignmentDate: '15-12-2026', operationDate: '15-12-2026', createdAt: '2026-12-15T09:00:00.000Z' }),
  rec({ workOrder: 'WO-03', assignmentDate: '2026-12-03', operationDate: '2026-12-03', assignmentTime: '09:00', createdAt: '2026-12-20T09:00:00.000Z' }),
  rec({ workOrder: 'WO-01', assignmentDate: '01-12-2026', createdAt: '2026-12-25T09:00:00.000Z' }),
  rec({ workOrder: 'WO-02b', assignmentDate: '02/12/2026', assignmentTime: '11:30', operationDate: '02-12-2026' }),
  rec({ workOrder: 'WO-02a', assignmentDate: '2-12-2026', assignmentTime: '08:05', operationDate: '02-12-2026' }),
  rec({ workOrder: 'WO-10', assignmentDate: '١٠-١٢-٢٠٢٦', operationDate: '10-12-2026' }),
  rec({ workOrder: 'WO-04', assignmentDate: '04.12.26', operationDate: '04-12-2026' }),
];
const expectedOrder = ['WO-01', 'WO-02a', 'WO-02b', 'WO-03', 'WO-04', 'WO-10', 'WO-15'];

test('parseReportDateFlexible accepts the formats actually stored', () => {
  for (const value of ['01-12-2026', '1-12-2026', '01/12/2026', '01.12.2026', '01-12-26', '2026-12-01', '2026/12/01', '2026-12-01T08:00:00.000Z', '٠١-١٢-٢٠٢٦']) {
    const dt = parseReportDateFlexible(value);
    assert.ok(dt, value);
    assert.equal(dt.getDate(), 1, value);
    assert.equal(dt.getMonth(), 11, value);
    assert.equal(dt.getFullYear(), 2026, value);
  }
  assert.equal(parseReportDateFlexible('31-02-2026'), null);
  assert.equal(parseReportDateFlexible(''), null);
  assert.equal(parseReportDateFlexible('غير معروف'), null);
  assert.equal(parseReportTimeFlexible('08:05'), 485);
  assert.equal(parseReportTimeFlexible('8:05'), 485);
  assert.equal(parseReportTimeFlexible('08:05:30'), 485);
  assert.equal(parseReportTimeFlexible('01:30 م'), 13 * 60 + 30);
  assert.equal(parseReportTimeFlexible('25:00'), null);
});

test('sortReportsByAssignmentDateAsc: 1 December first, then in order, not last-added', () => {
  assert.deepEqual(
    sortReportsByAssignmentDateAsc(shuffled).map((r) => r.workOrder),
    expectedOrder
  );
  // Non-mutating and stable for dateless rows (kept, at the end, in order).
  const withDateless = [
    rec({ workOrder: 'WO-none1', assignmentDate: '', operationDate: '', createdAt: '' }),
    ...shuffled,
    rec({ workOrder: 'WO-none2', assignmentDate: '—', operationDate: '', createdAt: '' }),
  ];
  assert.deepEqual(
    sortReportsByAssignmentDateAsc(withDateless).map((r) => r.workOrder),
    [...expectedOrder, 'WO-none1', 'WO-none2']
  );
  assert.equal(shuffled[0].workOrder, 'WO-15');
});

test('groupReportsByExportMode sorts rows inside every sheet/mode', () => {
  for (const mode of ['selected_month', 'all_by_month', 'by_week', 'by_year', 'all_single_sheet'] as const) {
    const entries = groupReportsByExportMode(shuffled, mode, '12-2026');
    const flat = entries.flatMap((e) => e.rows.map((r) => r.workOrder));
    assert.deepEqual(flat, expectedOrder, mode);
  }
});

async function workOrdersInWorkbook(blob: Blob): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  return wb.worksheets.map((ws) => {
    let headerRow = 0;
    let woCol = 0;
    ws.eachRow((row, rowNumber) => {
      row.eachCell((cell, colNumber) => {
        if (String(cell.value || '').includes('أمر العمل')) {
          headerRow = rowNumber;
          woCol = colNumber;
        }
      });
    });
    assert.ok(headerRow > 0 && woCol > 0, `header not found in ${ws.name}`);
    const orders: string[] = [];
    for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
      const value = String(ws.getRow(r).getCell(woCol).value || '').trim();
      if (value.startsWith('WO-')) orders.push(value);
    }
    return orders;
  });
}

test('Excel export workbook rows are assignment-date ascending in all modes/formats', async () => {
  for (const options of [
    { mode: 'selected_month', selectedMonth: '12-2026', exportFormat: 'detailed' },
    { mode: 'selected_month', selectedMonth: '12-2026', exportFormat: 'summary' },
    { mode: 'all_by_month', exportFormat: 'detailed' },
    { mode: 'all_single_sheet', exportFormat: 'detailed' },
    { mode: 'by_week', exportFormat: 'detailed' },
    { mode: 'by_year', exportFormat: 'detailed' },
  ] as const) {
    const blob = await exportReportsToExcelBlob(shuffled, [], { ...options, language: 'ar' });
    const sheets = await workOrdersInWorkbook(blob);
    assert.deepEqual(sheets.flat(), expectedOrder, JSON.stringify(options));
  }
});

test('selected-reports CSV is assignment-date ascending with unchanged headers', async () => {
  const text = await createSelectedReportsCsvBlob(shuffled).text();
  const lines = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  assert.ok(lines[0].startsWith('م,المقاول,نوع البلاغ,الموقع,أمر العمل'));
  const orders = lines.slice(1).map((line) => line.split(',')[4]);
  assert.deepEqual(orders, expectedOrder);
});
