import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  applyFlowmeterImport,
  matchFlowmeterRegion,
  normalizeFlowmeterText,
  parseFlowmeterDateCell,
  parseFlowmeterSheetGrid,
} from './flowmeterExcelImport';
import { exportFlowmeterMonthlyToExcelBlob } from './flowmeterMonthlyExcel';
import { FLOWMETER_MONTHLY_REGIONS } from './flowmeterMonthlyTemplate';

test('smart import: reference-style grid with formulas, shifted columns, TOTAL ignored', () => {
  // عمود فارغ في البداية + صف عنوان قبل التواريخ: لا اعتماد على مواضع ثابتة
  const grid: unknown[][] = [
    ['تقرير قراءات'],
    ['', '', { formula: "'[1]صفحة التظبيط'!F2", result: new Date(Date.UTC(2026, 11, 1)) }, '', '', new Date(Date.UTC(2026, 11, 2)), '', '', 'TOTAL'],
    ['', 'CITY', 'اسم المدينة/ قرية', 'قبل', 'بعد', 'الكمية', 'قبل', 'بعد', 'الكمية', 'TOTAL'],
  ];
  // نعيد ترتيب: CITY في العمود 2 والاسم 3 والأيام تبدأ 4 — نبني الصفوف وفق ذلك
  grid[1] = ['', '', '', new Date(Date.UTC(2026, 11, 1)), '', '', new Date(Date.UTC(2026, 11, 2)), '', '', ''];
  grid[2] = ['', 'CITY', 'اسم المدينة/ قرية', 'قبل', 'بعد', 'الكمية', 'قبل', 'بعد', 'الكمية', 'TOTAL'];
  grid.push(['', 'Northern Striped  al-ghazalat', 'الغزالة المخطط الشمالي ', { formula: "'[1]فلوميترات القرى'!$G$83", result: 1000 }, { formula: 'x', result: 1145 }, { formula: 'E4-D4', result: 9999 }, 1145, 1200, 55, 502]);
  grid.push(['', '', 'الوسيطاء الحفن ٢'.replace('٢', '2'), 500, 450, -50, 450, null, null, 0]); // سالبة + ناقصة
  grid.push(['', 'Nowhere', 'منطقة غير موجودة', 10, 20, 10, 20, 30, 10, 20]);
  grid.push(['', '', 'الإجمالي', 1500, 1595, 95, 1595, 1200, 55, 522]);

  const result = parseFlowmeterSheetGrid(grid, 'قراءة القلوميتر + الكمية');
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const p = result.preview;
  assert.equal(p.monthKey, '2026-12');
  assert.equal(p.matchedRegions.length, 2);
  assert.deepEqual(p.unmatchedRegions, ['منطقة غير موجودة']);
  assert.equal(p.daysCount, 2);
  assert.equal(p.readingsCount, 3);
  assert.equal(p.partialCount, 1);
  assert.equal(p.negativeCount, 1);
  // الكمية من قبل/بعد فقط: 145 + 55 - 50 (عمود الكمية 9999 وTOTAL يُتجاهلان)
  assert.equal(p.totalQuantity, 150);
  assert.deepEqual(p.data['الغزالة المخطط الشمالي']['2026-12-01'], { before: 1000, after: 1145 });
});

test('smart import: region matching normalizes hamza, spacing, case and city', () => {
  assert.equal(normalizeFlowmeterText('  الغزالة   الإسكان '), 'الغزاله الاسكان');
  assert.equal(matchFlowmeterRegion('الغزاله الاسكان', '')?.name, 'الغزالة الإسكان');
  assert.equal(matchFlowmeterRegion('', '  AL-GHAZALAT   FS ')?.name, 'الغزالة FS');
  assert.equal(matchFlowmeterRegion('السليمي القديمة', '')?.name, 'السليمي القديمه');
  assert.equal(matchFlowmeterRegion('مدينة خيالية', 'Nowhere'), null);
  // لا خلط بين مناطق متقاربة
  assert.equal(matchFlowmeterRegion('الغزالة FS', '')?.name, 'الغزالة FS');
  assert.equal(matchFlowmeterRegion('القاعية', '')?.name, 'القاعية');
  assert.equal(matchFlowmeterRegion('القاعية FS', '')?.name, 'القاعية FS');
});

test('smart import: date cells from Date, ISO, dd/mm/yyyy and Excel serial', () => {
  assert.equal(parseFlowmeterDateCell(new Date(Date.UTC(2026, 11, 31))), '2026-12-31');
  assert.equal(parseFlowmeterDateCell('2026-12-01'), '2026-12-01');
  assert.equal(parseFlowmeterDateCell('01/12/2026'), '2026-12-01');
  assert.equal(parseFlowmeterDateCell({ formula: 'C1+1', result: new Date(Date.UTC(2026, 11, 2)) }), '2026-12-02');
  assert.equal(parseFlowmeterDateCell(46357), '2026-12-01'); // Excel serial
  assert.equal(parseFlowmeterDateCell('ليس تاريخاً'), null);
  assert.equal(parseFlowmeterDateCell(1145), null); // قراءة عادية ليست تاريخاً
});

test('smart import: clear Arabic errors for empty / unknown / dateless files', () => {
  assert.equal(parseFlowmeterSheetGrid([], 'x').ok, false);
  assert.equal(parseFlowmeterSheetGrid([['أي', 'بيانات'], [1, 2]], 'x').ok, false);
  const noDates = parseFlowmeterSheetGrid(
    [['CITY', 'اسم المدينة/ قرية', 'قبل', 'بعد', 'الكمية'], ['', 'الغزالة FS', 1, 2, 1]],
    'x'
  );
  assert.equal(noDates.ok, false);
  if (!noDates.ok) assert.match(noDates.error, /شهر/);
});

test('smart import: merge updates same region/day, replace swaps whole month', () => {
  const existing = {
    'الغزالة FS': { '2026-12-01': { before: 1, after: 2 }, '2026-12-02': { before: 2, after: 5 } },
    'بزاخة FS': { '2026-12-01': { before: 10, after: 12 } },
  };
  const imported = { 'الغزالة FS': { '2026-12-01': { before: 100, after: 145 } } };
  const merged = applyFlowmeterImport(existing, imported, 'merge');
  assert.deepEqual(merged['الغزالة FS']['2026-12-01'], { before: 100, after: 145 });
  assert.deepEqual(merged['الغزالة FS']['2026-12-02'], { before: 2, after: 5 });
  assert.deepEqual(merged['بزاخة FS']['2026-12-01'], { before: 10, after: 12 });
  const replaced = applyFlowmeterImport(existing, imported, 'replace');
  assert.deepEqual(Object.keys(replaced), ['الغزالة FS']);
  assert.deepEqual(Object.keys(replaced['الغزالة FS']), ['2026-12-01']);
});

test('smart import: file exported by the program re-imports cleanly (photo/indicators ignored)', async () => {
  const blob = await exportFlowmeterMonthlyToExcelBlob({
    year: 2026,
    month: 12,
    regions: FLOWMETER_MONTHLY_REGIONS,
    data: {
      'الغزالة FS': {
        '2026-12-01': { before: 1000, after: 1145 },
        '2026-12-02': { before: 1145, after: 1200 },
      },
      'السليمي FS': { '2026-12-01': { before: 500, after: 560 } },
    },
    photos: {},
  });
  const buffer = Buffer.from(await blob.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never);
  assert.ok(wb.worksheets.length >= 1);
  const ws = wb.worksheets[0];
  const grid: unknown[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    const cells: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => { cells[col - 1] = cell.value; });
    grid[row.number - 1] = cells;
  });
  const result = parseFlowmeterSheetGrid(grid, ws.name);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.preview.monthKey, '2026-12');
  assert.equal(result.preview.matchedRegions.length, 37);
  assert.equal(result.preview.readingsCount, 3);
  assert.equal(result.preview.totalQuantity, 145 + 55 + 60);
});
