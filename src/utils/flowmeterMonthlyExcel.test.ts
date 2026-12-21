import assert from 'node:assert/strict';
import test from 'node:test';
import { exportCodeTemplateToExcelBlob, exportFlowmeterMonthlyToExcelBlob } from './flowmeterMonthlyExcel';
import { loadExcelJS } from './exceljsLazy';
import type { FlowmeterRegion } from './flowmeterMonthlyTemplate';
import type { CodeTemplateDefinition } from './templatesClient';

const regions: FlowmeterRegion[] = [{ city: 'Al Ghazalah', name: 'الغزالة FS', meter: 'own' }];
const data = { 'الغزالة FS': { '2026-12-01': { before: 100, after: 145 } } };

async function exportedWorkbook(language: 'ar' | 'en') {
  const blob = await exportFlowmeterMonthlyToExcelBlob({
    year: 2026,
    month: 12,
    regions,
    data,
    photos: {},
    language,
  });
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  return workbook;
}

test('flowmeter Excel export uses Arabic sheet names, headers, and RTL while preserving readings and quantity formulas', async () => {
  const workbook = await exportedWorkbook('ar');
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['قراءة الفلوميتر + الكمية', 'المؤشرات والتحليل']);
  const main = workbook.getWorksheet('قراءة الفلوميتر + الكمية')!;
  assert.equal(main.views[0]?.rightToLeft, true);
  assert.equal(main.getCell('A1').value, 'CITY');
  assert.equal(main.getCell('B1').value, 'اسم المدينة/ قرية');
  assert.equal(main.getCell('C2').value, 'قبل');
  assert.equal(main.getCell('D2').value, 'بعد');
  assert.equal(main.getCell('E2').value, 'الكمية');
  assert.equal(main.getCell('A3').value, 'Al Ghazalah');
  assert.equal(main.getCell('B3').value, 'الغزالة FS');
  assert.equal(main.getCell('C3').value, 100);
  assert.equal(main.getCell('D3').value, 145);
  assert.deepEqual(main.getCell('E3').value, { formula: 'IF(OR(C3="",D3=""),"",D3-C3)', result: 45 });
  assert.equal(main.getCell('CT2').value, 'المتوسط اليومي');
  const analysis = workbook.getWorksheet('المؤشرات والتحليل')!;
  assert.equal(analysis.views[0]?.rightToLeft, true);
  assert.equal(analysis.getCell('A1').value, 'المؤشرات والتحليل — 2026-12');
  assert.equal(analysis.getCell('A2').value, 'إجمالي كمية الشهر');
  assert.equal(analysis.getCell('A13').value, 'ترتيب المناطق');
});

test('flowmeter Excel export uses English sheet names, headers, and LTR while preserving readings and quantity formulas', async () => {
  const workbook = await exportedWorkbook('en');
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['Flowmeter Reading + Quantity', 'Indicators & Analysis']);
  const main = workbook.getWorksheet('Flowmeter Reading + Quantity')!;
  assert.equal(main.views[0]?.rightToLeft, false);
  assert.equal(main.getCell('A1').value, 'CITY');
  assert.equal(main.getCell('B1').value, 'Location / Village');
  assert.equal(main.getCell('C2').value, 'Before');
  assert.equal(main.getCell('D2').value, 'After');
  assert.equal(main.getCell('E2').value, 'Quantity');
  assert.equal(main.getCell('A3').value, 'Al Ghazalah');
  assert.equal(main.getCell('B3').value, 'الغزالة FS');
  assert.equal(main.getCell('C3').value, 100);
  assert.equal(main.getCell('D3').value, 145);
  assert.deepEqual(main.getCell('E3').value, { formula: 'IF(OR(C3="",D3=""),"",D3-C3)', result: 45 });
  assert.equal(main.getCell('CT2').value, 'Daily average');
  assert.equal(main.getCell('CU2').value, 'Peak day (quantity)');
  const analysis = workbook.getWorksheet('Indicators & Analysis')!;
  assert.equal(analysis.views[0]?.rightToLeft, false);
  assert.equal(analysis.getCell('A1').value, 'Indicators & Analysis — 2026-12');
  assert.equal(analysis.getCell('A2').value, 'Monthly quantity total');
  assert.equal(analysis.getCell('A13').value, 'Location ranking');
  const analysisText = analysis.getColumn(1).values.map(String).join(' ');
  assert.match(analysisText, /Top location/);
  assert.doesNotMatch(analysisText, /أعلى منطقة/);
});

const codeTemplateDefinition: CodeTemplateDefinition = {
  name: 'قالب المستخدم',
  columns: [{ id: 'reading', name: 'قراءة المستخدم', type: 'text' }],
  rows: ['منطقة المستخدم'],
  indicators: [
    { column: 'قراءة المستخدم', kind: 'sum' },
    { column: 'قراءة المستخدم', kind: 'max', label: 'عنوان مؤشر من المستخدم' },
  ],
};

async function exportedCodeWorkbook(language: 'ar' | 'en', definition = codeTemplateDefinition) {
  const blob = await exportCodeTemplateToExcelBlob({
    definition,
    values: { 'منطقة المستخدم': { reading: '125' } },
    language,
    styleConfig: { sheetDirection: 'auto' },
  });
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  return workbook;
}

test('code-designed template export localizes application labels and direction while preserving user content in Arabic and English', async () => {
  const arabicWorkbook = await exportedCodeWorkbook('ar');
  const arabic = arabicWorkbook.worksheets[0]!;
  assert.equal(arabic.name, 'قالب المستخدم');
  assert.equal(arabic.views[0]?.rightToLeft, true);
  assert.equal(arabic.getCell('A1').value, 'الصف / المنطقة');
  assert.equal(arabic.getCell('B1').value, 'قراءة المستخدم');
  assert.equal(arabic.getCell('A2').value, 'منطقة المستخدم');
  assert.equal(arabic.getCell('B2').value, '125');
  assert.equal(arabic.getCell('A4').value, 'المؤشرات');
  assert.equal(arabic.getCell('A5').value, 'قراءة المستخدم (المجموع)');
  assert.equal(arabic.getCell('A6').value, 'عنوان مؤشر من المستخدم');

  const englishWorkbook = await exportedCodeWorkbook('en');
  const english = englishWorkbook.worksheets[0]!;
  assert.equal(english.name, 'قالب المستخدم', 'user-defined template name remains unchanged');
  assert.equal(english.views[0]?.rightToLeft, false);
  assert.equal(english.getCell('A1').value, 'Row / Region');
  assert.equal(english.getCell('B1').value, 'قراءة المستخدم');
  assert.equal(english.getCell('A2').value, 'منطقة المستخدم');
  assert.equal(english.getCell('B2').value, '125');
  assert.equal(english.getCell('A4').value, 'Indicators');
  assert.equal(english.getCell('A5').value, 'قراءة المستخدم (sum)');
  assert.equal(english.getCell('A6').value, 'عنوان مؤشر من المستخدم');
});

test('code-designed template export localizes its application-generated default row only', async () => {
  const emptyRowsDefinition = { ...codeTemplateDefinition, rows: [], indicators: [] };
  const arabic = (await exportedCodeWorkbook('ar', emptyRowsDefinition)).worksheets[0]!;
  const english = (await exportedCodeWorkbook('en', emptyRowsDefinition)).worksheets[0]!;
  assert.equal(arabic.getCell('A2').value, 'صف 1');
  assert.equal(english.getCell('A2').value, 'Row 1');
});
