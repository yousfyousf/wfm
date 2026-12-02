import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTsvPasteToSheet,
  buildMonthlySheetsFromReports,
  cellKey,
  cellRefToCoords,
  colIndexToLetter,
  consolidateAllSheetsIntoMaster,
  coordsToCellRef,
  createBlankExcelSheet,
  createReportsLinkedSheet,
  evaluateCellDisplay,
  exportWorkbookSheetsToExcelBlob,
  extractReportsFromSheet,
  importExcelFileToSheets,
  letterToColIndex,
  recalcLinkedDelayCell,
  serializeRangeToTsv,
} from './spreadsheetEngine';
import {
  INITIAL_SEED_REPORTS,
  DEFAULT_LOCATIONS,
  parseMonthYearFromSheetName,
} from './reportLogic';

test('column letter and cell reference conversions roundtrip cleanly', () => {
  assert.equal(colIndexToLetter(0), 'A');
  assert.equal(colIndexToLetter(25), 'Z');
  assert.equal(colIndexToLetter(26), 'AA');
  assert.equal(letterToColIndex('A'), 0);
  assert.equal(letterToColIndex('AA'), 26);
  assert.equal(coordsToCellRef(3, 1), 'B4');
  assert.deepEqual(cellRefToCoords('B4'), { row: 3, col: 1 });
});

test('spreadsheet formula evaluator supports arithmetic, SUM, AVERAGE, COUNT, MIN, MAX, IF and detects cycles', () => {
  const sheet = createBlankExcelSheet('اختبار');
  sheet.cells[cellKey(1, 0)] = { raw: '10' }; // A2
  sheet.cells[cellKey(2, 0)] = { raw: '20' }; // A3
  sheet.cells[cellKey(3, 0)] = { raw: '30' }; // A4
  sheet.cells[cellKey(4, 0)] = { raw: '=SUM(A2:A4)' }; // A5 -> 60
  sheet.cells[cellKey(4, 1)] = { raw: '=AVERAGE(A2:A4)' }; // B5 -> 20
  sheet.cells[cellKey(4, 2)] = { raw: '=IF(A5>50,"تجاوز","سليم")' }; // C5 -> تجاوز
  sheet.cells[cellKey(5, 0)] = { raw: '=(A3+A4)/2' }; // A6 -> 25
  sheet.cells[cellKey(6, 0)] = { raw: '=A7' }; // A7 -> cycle with A8
  sheet.cells[cellKey(6, 1)] = { raw: '=A8' };
  sheet.cells[cellKey(7, 0)] = { raw: '=A7' };

  assert.equal(evaluateCellDisplay(sheet, 4, 0).display, '60');
  assert.equal(evaluateCellDisplay(sheet, 4, 1).display, '20');
  assert.equal(evaluateCellDisplay(sheet, 4, 2).display, 'تجاوز');
  assert.equal(evaluateCellDisplay(sheet, 5, 0).display, '25');
  assert.equal(evaluateCellDisplay(sheet, 6, 0).error, '#REF!');
});

test('TSV serialize and paste preserves multi-cell blocks and expands sheet if needed', () => {
  const sheet = createBlankExcelSheet('نسخ', 5, 4);
  const pasted = applyTsvPasteToSheet(
    sheet,
    { row: 1, col: 1 },
    'الخريف\tحائل\t15027062019999\nالخريف\tالودي\t15027062019998'
  );
  assert.equal(pasted.cells[cellKey(1, 1)].raw, 'الخريف');
  assert.equal(pasted.cells[cellKey(2, 3)].raw, '15027062019998');

  const tsv = serializeRangeToTsv(pasted, {
    start: { row: 1, col: 1 },
    end: { row: 2, col: 3 },
  });
  assert.equal(
    tsv,
    'الخريف\tحائل\t15027062019999\nالخريف\tالودي\t15027062019998'
  );
});

test('linked reports sheet syncs edits, new rows, and custom columns back into ReportRecord[]', () => {
  const sheet = createReportsLinkedSheet(
    INITIAL_SEED_REPORTS,
    [],
    DEFAULT_LOCATIONS
  );

  // Edit existing row 1 (seed-1) location & add a new row 4 + new custom column "رقم الفني"
  sheet.cells[cellKey(1, 3)] = { raw: 'الودي' };
  sheet.cells[cellKey(1, 9)] = { raw: '08:50' }; // assignment time -> delay becomes 40 mins
  const recalced = recalcLinkedDelayCell(sheet, 1);
  assert.equal(recalced.cells[cellKey(1, 11)].raw, '40');

  // Add new custom column at col 15
  recalced.cells[cellKey(0, 15)] = { raw: 'اسم الفني' };
  recalced.cells[cellKey(1, 15)] = { raw: 'سعد' };

  // Add a brand new report row at row index 4 (Excel row 5)
  recalced.cells[cellKey(4, 1)] = { raw: 'الخريف' };
  recalced.cells[cellKey(4, 2)] = { raw: 'طفح صرف' };
  recalced.cells[cellKey(4, 3)] = { raw: 'موقق' };
  recalced.cells[cellKey(4, 4)] = { raw: '15027062018888' };
  recalced.cells[cellKey(4, 5)] = { raw: '28-11-2026' };
  recalced.cells[cellKey(4, 6)] = { raw: '10:00' };
  recalced.cells[cellKey(4, 8)] = { raw: '28-11-2026' };
  recalced.cells[cellKey(4, 9)] = { raw: '10:12' };

  // Incomplete row at row index 5 (Excel row 6)
  recalced.cells[cellKey(5, 1)] = { raw: 'الخريف' };
  recalced.cells[cellKey(5, 4)] = { raw: '1234' };

  // Empty CCB row at row index 6 (should be skipped cleanly)
  recalced.cells[cellKey(6, 1)] = { raw: 'الخريف' };
  recalced.cells[cellKey(6, 3)] = { raw: 'حائل' };

  // Duplicate CCB row at row index 7 (should be blocked into incompleteRows)
  recalced.cells[cellKey(7, 1)] = { raw: 'الخريف' };
  recalced.cells[cellKey(7, 2)] = { raw: 'طفح صرف' };
  recalced.cells[cellKey(7, 3)] = { raw: 'موقق' };
  recalced.cells[cellKey(7, 4)] = { raw: '15027062018888' };
  recalced.cells[cellKey(7, 5)] = { raw: '28-11-2026' };
  recalced.cells[cellKey(7, 6)] = { raw: '10:00' };
  recalced.cells[cellKey(7, 8)] = { raw: '28-11-2026' };
  recalced.cells[cellKey(7, 9)] = { raw: '10:12' };

  const syncRes = extractReportsFromSheet(recalced, INITIAL_SEED_REPORTS, []);
  assert.equal(syncRes.newCustomColumns.length, 0);
  assert.equal(syncRes.validRecordsToUpsert.length, 4);
  assert.equal(syncRes.incompleteRows.length, 2);
  assert.equal(syncRes.incompleteRows[0].excelRowNumber, 6);
  assert.equal(syncRes.incompleteRows[1].excelRowNumber, 8);

  const updatedSeed1 = syncRes.validRecordsToUpsert.find(
    (r) => r.id === 'seed-1'
  );
  assert.equal(updatedSeed1?.location, 'الودي');
  assert.equal(updatedSeed1?.assignmentDelayMinutes, 40);

  const addedRec = syncRes.validRecordsToUpsert.find(
    (r) => r.workOrder === '15027062018888'
  );
  assert.equal(addedRec?.assignmentDelayMinutes, 12);
  assert.equal(addedRec?.location, 'موقق');
});

test('multi-sheet Excel export and import roundtrips sheets and formulas', async () => {
  const s1 = createReportsLinkedSheet(
    INITIAL_SEED_REPORTS,
    [],
    DEFAULT_LOCATIONS,
    'بلاغات_الشهر'
  );
  const s2 = createBlankExcelSheet('ملخص_حسابي', 10, 5);
  s2.cells[cellKey(0, 0)] = { raw: 'البند' };
  s2.cells[cellKey(0, 1)] = { raw: 'العدد' };
  s2.cells[cellKey(1, 0)] = { raw: 'فرق الصباح' };
  s2.cells[cellKey(1, 1)] = { raw: '14' };
  s2.cells[cellKey(2, 0)] = { raw: 'فرق المساء' };
  s2.cells[cellKey(2, 1)] = { raw: '6' };
  s2.cells[cellKey(3, 0)] = { raw: 'الإجمالي' };
  s2.cells[cellKey(3, 1)] = { raw: '=SUM(B2:B3)' };

  const blob = await exportWorkbookSheetsToExcelBlob([s1, s2]);
  const buffer = await blob.arrayBuffer();
  const imported = await importExcelFileToSheets(buffer);

  assert.equal(imported.length, 2);
  assert.equal(imported[0].name, 'بلاغات_الشهر');
  assert.equal(imported[1].name, 'ملخص_حسابي');
  assert.equal(imported[1].cells[cellKey(3, 1)].raw, '=SUM(B2:B3)');
  assert.equal(evaluateCellDisplay(imported[1], 3, 1).display, '20');
});

test('parses monthly sheet names, builds one linked sheet per month, and syncs multi-sheet workbooks into monthly reports', async () => {
  assert.equal(parseMonthYearFromSheetName('نوفمبر 2026', 2026), '11-2026');
  assert.equal(parseMonthYearFromSheetName('أكتوبر', 2026), '10-2026');
  assert.equal(parseMonthYearFromSheetName('شهر ٩ ٢٠٢٦', 2026), '09-2026');
  assert.equal(parseMonthYearFromSheetName('2026/08', 2026), '08-2026');
  assert.equal(parseMonthYearFromSheetName('Dec 2026', 2026), '12-2026');

  const monthlySheets = buildMonthlySheetsFromReports(
    INITIAL_SEED_REPORTS,
    [],
    DEFAULT_LOCATIONS,
    '11-2026'
  );
  assert.equal(monthlySheets.length, 2);
  assert.equal(monthlySheets[0].linkedMonthYear, '11-2026');
  assert.equal(monthlySheets[1].linkedMonthYear, '12-2026');

  // Simulate user workbook with 2 monthly sheets and a banner row on top
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const sOct = wb.addWorksheet('أكتوبر 2026');
  sOct.addRow(['كشف بلاغات أكتوبر']);
  sOct.addRow([
    'المقاول', 'نوع البلاغ', 'الموقع', 'أمر العمل \\ العملية',
    'تاريخ العملية', 'وقت بدء العملية', 'تاريخ الإسناد', 'وقت إسناد العملية',
  ]);
  sOct.addRow(['الخريف', 'تسرب عداد', 'حائل', '15027062013333', '12', '08:00', '12', '08:20']);

  const sNov = wb.addWorksheet('شهر 11 2026');
  sNov.addRow([
    'المقاول', 'نوع البلاغ', 'الحي / الموقع', 'أمر العمل',
    'تاريخ البلاغ', 'بداية التشغيل', 'تاريخ الإسناد', 'وقت الإسناد', 'وقت الواتس آب',
  ]);
  sNov.addRow(['الخريف', 'طفح صرف', 'الشملي', '15027062014444', '05', '11:00', '05-11-2026', '11:15', '11:05']);

  const buf = await wb.xlsx.writeBuffer();
  const openedSheets = await importExcelFileToSheets(new Uint8Array(buf));
  assert.equal(openedSheets.length, 2);
  assert.equal(openedSheets[0].mode, 'reports_linked');
  assert.equal(openedSheets[0].headerRowIndex, 1);
  assert.equal(openedSheets[0].linkedMonthYear, '10-2026');
  assert.equal(openedSheets[1].mode, 'reports_linked');
  assert.equal(openedSheets[1].linkedMonthYear, '11-2026');

  const octSync = extractReportsFromSheet(openedSheets[0], [], []);
  assert.equal(octSync.validRecordsToUpsert.length, 1);
  assert.equal(octSync.validRecordsToUpsert[0].monthYear, '10-2026');
  assert.equal(octSync.validRecordsToUpsert[0].operationDate, '12-10-2026');
  assert.equal(octSync.validRecordsToUpsert[0].assignmentDelayMinutes, 20);

  const novSync = extractReportsFromSheet(openedSheets[1], [], []);
  assert.equal(novSync.validRecordsToUpsert.length, 1);
  assert.equal(novSync.validRecordsToUpsert[0].monthYear, '11-2026');
  assert.equal(novSync.validRecordsToUpsert[0].operationDate, '05-11-2026');
  assert.equal(novSync.validRecordsToUpsert[0].location, 'الشملي');
  assert.equal(novSync.validRecordsToUpsert[0].whatsappReceivedTime, '11:05');
});

test('consolidateAllSheetsIntoMaster aggregates all forward sheets into a single front master sheet', () => {
  const sheet1 = createReportsLinkedSheet(
    [INITIAL_SEED_REPORTS[0]],
    [],
    DEFAULT_LOCATIONS,
    '2026-10',
    's-10',
    '10-2026'
  );
  const sheet2 = createReportsLinkedSheet(
    [INITIAL_SEED_REPORTS[1]],
    [],
    DEFAULT_LOCATIONS,
    '2026-11',
    's-11',
    '11-2026'
  );

  const res = consolidateAllSheetsIntoMaster(
    [sheet1, sheet2],
    INITIAL_SEED_REPORTS,
    [],
    DEFAULT_LOCATIONS,
    'جميع البلاغات (شامل)'
  );

  assert.equal(res.allSheetsWithMaster.length, 3);
  assert.equal(res.allSheetsWithMaster[0].name, 'جميع البلاغات (شامل)');
  assert.equal(res.allSheetsWithMaster[0].isMasterConsolidation, true);
  assert.equal(res.masterSheet.id, res.allSheetsWithMaster[0].id);
  assert.ok(res.allRecords.length >= 2);
  assert.ok(res.masterSheet.rowCount >= 3);
});

test('extractReportsFromSheet blocks rows exceeding 15 minutes without assignmentIssue when requireDelayReason is true', () => {
  const sheet = createReportsLinkedSheet([], [], DEFAULT_LOCATIONS, 'نوفمبر 2026', 's-req', '11-2026');
  // Row 1: 14 minutes delay, NO assignmentIssue -> ALLOWED
  sheet.cells[cellKey(1, 1)] = { raw: 'الخريف' };
  sheet.cells[cellKey(1, 2)] = { raw: 'تسرب عداد' };
  sheet.cells[cellKey(1, 3)] = { raw: 'حائل' };
  sheet.cells[cellKey(1, 4)] = { raw: '15027062019111' };
  sheet.cells[cellKey(1, 5)] = { raw: '28-11-2026' };
  sheet.cells[cellKey(1, 6)] = { raw: '09:00' };
  sheet.cells[cellKey(1, 8)] = { raw: '28-11-2026' };
  sheet.cells[cellKey(1, 9)] = { raw: '09:14' };

  // Row 2: 20 minutes delay, NO assignmentIssue -> BLOCKED
  sheet.cells[cellKey(2, 1)] = { raw: 'الخريف' };
  sheet.cells[cellKey(2, 2)] = { raw: 'تسرب عداد' };
  sheet.cells[cellKey(2, 3)] = { raw: 'حائل' };
  sheet.cells[cellKey(2, 4)] = { raw: '15027062019222' };
  sheet.cells[cellKey(2, 5)] = { raw: '28-11-2026' };
  sheet.cells[cellKey(2, 6)] = { raw: '10:00' };
  sheet.cells[cellKey(2, 8)] = { raw: '28-11-2026' };
  sheet.cells[cellKey(2, 9)] = { raw: '10:20' };

  const syncRes = extractReportsFromSheet(sheet, [], [], {
    requireDelayReason: true,
    maxDelayThreshold: 15,
  });

  assert.equal(syncRes.validRecordsToUpsert.length, 1);
  assert.equal(syncRes.validRecordsToUpsert[0].workOrder, '15027062019111');
  assert.equal(syncRes.incompleteRows.length, 1);
  assert.equal(syncRes.incompleteRows[0].workOrder, '15027062019222');
});

