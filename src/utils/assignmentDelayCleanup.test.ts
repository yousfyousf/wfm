import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  createCustomColumn,
  dedupeAssignmentIssueCustomColumns,
  isAssignmentIssueAlias,
  renameCustomColumn,
  type CustomColumn,
  type ReportRecord,
} from './reportLogic';
import { parseExcelWorkbookBuffer } from './excelImport';

function makeReport(overrides: Partial<ReportRecord> = {}): ReportRecord {
  return {
    id: 'r1',
    contractor: 'الخريف',
    reportType: 'بلاغ مياه',
    location: 'حائل',
    workOrder: '15027062015550',
    operationDate: '15-12-2026',
    operationStartTime: '22:03',
    whatsappReceivedTime: '22:03',
    assignmentDate: '15-12-2026',
    assignmentTime: '22:25',
    reportIssue: '',
    assignmentDelayMinutes: 0,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-15T22:03:00.000Z',
    customValues: {},
    ...overrides,
  };
}

test('isAssignmentIssueAlias recognizes built-in delay-reason titles and rejects unrelated columns', () => {
  assert.equal(isAssignmentIssueAlias('سبب تأخير الإسناد'), true);
  assert.equal(isAssignmentIssueAlias('سبب تاخير الاسناد'), true);
  assert.equal(isAssignmentIssueAlias('مشكلة الإسناد'), true);
  assert.equal(isAssignmentIssueAlias('delay reason'), true);
  assert.equal(isAssignmentIssueAlias('ملاحظات الميدان'), false);
  assert.equal(isAssignmentIssueAlias('تاريخ الإسناد'), false);
  assert.equal(isAssignmentIssueAlias('وقت إسناد العملية'), false);
  assert.equal(isAssignmentIssueAlias('التسجيل&للاسناد'), false);
});

test('createCustomColumn and renameCustomColumn block duplicating سبب تأخير الإسناد', () => {
  const existing: CustomColumn[] = [{ id: 'c1', name: 'ملاحظات', type: 'text' }];
  assert.ok(createCustomColumn('سبب تأخير الإسناد', existing).error);
  assert.ok(createCustomColumn('سبب تاخير الاسناد', existing).error);
  assert.ok(renameCustomColumn('c1', 'سبب تأخير الإسناد', existing).error);
  assert.ok(createCustomColumn('حقل إضافي جديد', existing).column);
});

test('dedupeAssignmentIssueCustomColumns merges legacy values into assignmentIssue losslessly', () => {
  const cols: CustomColumn[] = [
    { id: 'dup-1', name: 'سبب تأخير الإسناد', type: 'text' },
    { id: 'keep-1', name: 'ملاحظات إضافية', type: 'text' },
  ];
  const reports: ReportRecord[] = [
    makeReport({
      id: 'a',
      assignmentIssue: '',
      customValues: { 'dup-1': 'تأخر السيستم في الإسناد', 'keep-1': 'نص محفوظ' },
    }),
    makeReport({
      id: 'b',
      assignmentIssue: 'سبب أصلي',
      customValues: { 'dup-1': 'سبب قديم', 'keep-1': 'آخر' },
    }),
  ];

  const res = dedupeAssignmentIssueCustomColumns(reports, cols);
  assert.equal(res.changed, true);
  assert.deepEqual(res.removedIds, ['dup-1']);
  assert.deepEqual(res.customColumns, [{ id: 'keep-1', name: 'ملاحظات إضافية', type: 'text' }]);
  assert.equal(res.reports[0].assignmentIssue, 'تأخر السيستم في الإسناد');
  assert.equal(res.reports[0].customValues?.['dup-1'], undefined);
  assert.equal(res.reports[0].customValues?.['keep-1'], 'نص محفوظ');
  assert.equal(res.reports[1].assignmentIssue, 'سبب أصلي');
  assert.equal(res.reports[1].customValues?.['dup-1'], undefined);

  // Calling again is a pure no-op returning identical references
  const second = dedupeAssignmentIssueCustomColumns(res.reports, res.customColumns);
  assert.equal(second.changed, false);
  assert.equal(second.reports, res.reports);
  assert.equal(second.customColumns, res.customColumns);
});

test('Excel import maps سبب تأخير الإسناد into assignmentIssue and computes delay minutes even in flexible mode', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('12-2026');
  ws.addRow([
    'المقاول',
    'نوع البلاغ',
    'الموقع',
    'أمر العمل \\ العملية',
    'تاريخ العملية',
    'وقت بدء العملية',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
    'التسجيل&للاسناد',
    'سبب تأخير الإسناد',
  ]);
  ws.addRow([
    'الخريف',
    'بلاغ مياه',
    'حائل',
    '15027062015550',
    '15-12-2026',
    '22:03',
    '15-12-2026',
    '22:25',
    0,
    'تأخر السيستم في الإسناد',
  ]);
  const arrayBuffer = await wb.xlsx.writeBuffer();

  // Even when a legacy duplicate custom column existed previously, import maps
  // straight into the built-in assignmentIssue field and calculates 22 min.
  const legacyDupCols: CustomColumn[] = [
    { id: 'dup-legacy', name: 'سبب تأخير الإسناد', type: 'text' },
  ];
  const result = await parseExcelWorkbookBuffer(
    arrayBuffer as ArrayBuffer,
    legacyDupCols,
    [],
    { templateMode: 'flexible', requireDelayReason: true, maxDelayThreshold: 15 }
  );

  assert.equal(result.newCustomColumns.length, 0);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].assignmentDelayMinutes, 22);
  assert.equal(result.records[0].assignmentIssue, 'تأخر السيستم في الإسناد');
  assert.equal(result.records[0].customValues?.['dup-legacy'], undefined);
});

test('smart Excel import maps renamed columnTitles back to core fields and skips permanently deleted columns', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('12-2026');
  ws.addRow([
    'المقاول المعني',
    'نوع البلاغ',
    'الموقع / العنوان',
    'أمر العمل \\ العملية',
    'تاريخ العملية',
    'وقت بدء العملية',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
    'تفاصيل العطل',
    'عمود محذوف',
    'سبب تأخير الإسناد',
  ]);
  ws.addRow([
    'الخريف',
    'بلاغ مياه',
    'حائل',
    '15027062015551',
    '16-12-2026',
    '10:00',
    '16-12-2026',
    '10:20',
    'انكسار خط رئيسي',
    'قيمة قديمة',
    'تأخر النظام',
  ]);
  const buf = await wb.xlsx.writeBuffer();

  const res = await parseExcelWorkbookBuffer(buf as ArrayBuffer, [], [], {
    templateMode: 'flexible',
    columnTitles: {
      'المقاول': 'المقاول المعني',
      'الموقع': 'الموقع / العنوان',
      'مشكلة البلاغ': 'تفاصيل العطل',
      'مشكلة الإسناد': 'سبب تأخير الإسناد',
    },
    deletedColumnNames: ['عمود محذوف'],
  });

  assert.equal(res.newCustomColumns.length, 0);
  assert.equal(res.records.length, 1);
  assert.equal(res.records[0].reportIssue, 'انكسار خط رئيسي');
  assert.equal(res.records[0].assignmentIssue, 'تأخر النظام');
  assert.equal(res.records[0].assignmentDelayMinutes, 20);
});

test('resolveAllColumns and exportReportsToExcelBlob never emit duplicate سبب تأخير الإسناد headers and filterTombstoned normalizes Arabic', async () => {
  const { resolveAllColumns } = await import('./reportLogic');
  const { exportReportsToExcelBlob } = await import('./excelExport');
  const { filterTombstoned } = await import('./deletionTombstones');

  const cols = resolveAllColumns(
    [],
    { 'مشكلة الإسناد': 'سبب تأخير الإسناد' },
    [
      { id: 'dup-col', name: 'سبب تأخير الإسناد', type: 'text' },
      { id: 'custom-ok', name: 'ملاحظات الفريق', type: 'text' },
    ],
    []
  );
  const delayReasonCols = cols.filter((c) => c.title === 'سبب تأخير الإسناد');
  assert.equal(delayReasonCols.length, 1);
  assert.equal(delayReasonCols[0].isCustom, false);
  assert.ok(cols.some((c) => c.customId === 'custom-ok'));

  const blob = await exportReportsToExcelBlob(
    [
      makeReport({
        id: 'exp-1',
        assignmentIssue: '',
        customValues: { 'dup-col': 'تأخر السستم في الإسناد' },
      }),
    ],
    [
      { id: 'dup-col', name: 'سبب تأخير الإسناد', type: 'text' },
      { id: 'custom-ok', name: 'ملاحظات الفريق', type: 'text' },
    ],
    {
      mode: 'all_single_sheet',
      columnTitles: { 'مشكلة الإسناد': 'سبب تأخير الإسناد' },
    }
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await blob.arrayBuffer()) as ArrayBuffer);
  const ws = wb.worksheets[0];
  const headers: string[] = [];
  ws.getRow(1).eachCell((cell) => headers.push(String(cell.value || '').trim()));
  assert.equal(headers.filter((h) => h === 'سبب تأخير الإسناد').length, 1);
  const issueColIdx = headers.indexOf('سبب تأخير الإسناد') + 1;
  assert.equal(String(ws.getRow(2).getCell(issueColIdx).value || ''), 'تأخر السستم في الإسناد');
  const delayColIdx = headers.indexOf('التسجيل&للاسناد') + 1;
  const delayCell = ws.getRow(2).getCell(delayColIdx).value as { result?: number };
  assert.equal(delayCell.result, 22);

  // Arabic normalization in deletionTombstones
  const map = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
  mockStorage.setItem(
    'balaghat_deleted_custom_columns_v1',
    JSON.stringify([{ id: 'x1', name: 'سبب تأخير الإسناد', deletedAt: '2026-12-19T00:00:00Z' }])
  );
  const alive = filterTombstoned(
    [
      { id: 'x2', name: 'سبب تاخير الاسناد' },
      { id: 'x3', name: 'عمود صالح' },
    ],
    'balaghat_deleted_custom_columns_v1',
    mockStorage
  );
  assert.deepEqual(alive, [{ id: 'x3', name: 'عمود صالح' }]);
});

