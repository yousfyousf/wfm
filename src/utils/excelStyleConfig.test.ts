import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  DEFAULT_EXCEL_STYLE_CONFIG,
  excelStyleCssVars,
  formatNumberForStyle,
  adaptExcelStyleForTemplate,
  normalizeExcelStyleConfig,
  resolveSheetRightToLeft,
} from './excelStyleConfig';
import { exportReportsToExcelBlob } from './excelExport';
import type { ReportRecord } from './reportLogic';

test('normalizeExcelStyleConfig fills legacy configs and clamps new options', () => {
  const legacy = normalizeExcelStyleConfig({
    presetId: 'zebra',
    headerColor: '#0F766E',
  } as never);
  assert.equal(legacy.headerFontName, 'Cairo');
  assert.equal(legacy.autoFilter, true);
  assert.equal(legacy.sheetDirection, 'auto');

  const clamped = normalizeExcelStyleConfig({
    headerFontSize: 99,
    bodyFontSize: 1,
    rowHeight: 500,
    columnWidthScale: 9,
    freezeColumns: 12,
    borderStyle: 'bogus' as never,
    headerFontName: 'Comic Sans' as never,
    printTitle: '  عنوان\u0007 التقرير  ',
  });
  assert.equal(clamped.headerFontSize, 18);
  assert.equal(clamped.bodyFontSize, 8);
  assert.equal(clamped.rowHeight, 48);
  assert.equal(clamped.columnWidthScale, 1.8);
  assert.equal(clamped.freezeColumns, 3);
  assert.equal(clamped.borderStyle, 'thin');
  assert.equal(clamped.headerFontName, 'Cairo');
  assert.equal(clamped.printTitle, 'عنوان التقرير');
});

test('sheet direction and number formatting follow the chosen options', () => {
  const cfg = normalizeExcelStyleConfig({
    sheetDirection: 'ltr',
    numberFormat: 'two_decimals',
  });
  assert.equal(resolveSheetRightToLeft(cfg, 'ar'), false);
  assert.equal(
    resolveSheetRightToLeft(normalizeExcelStyleConfig({}), 'ar'),
    true
  );
  assert.equal(formatNumberForStyle(1234.5, cfg), '1,234.50');
  assert.equal(
    formatNumberForStyle(
      1234.5,
      normalizeExcelStyleConfig({ numberFormat: 'thousands' })
    ),
    '1,235'
  );
});

test('board CSS vars mirror the export style options', () => {
  const cfg = normalizeExcelStyleConfig({
    headerFontName: 'Tahoma',
    headerFontSize: 14,
    headerBold: false,
    borderStyle: 'medium',
    borderColor: '#FF0000',
    zebraColor: '#E0F2FE',
    textAlign: 'right',
    wrapText: false,
    rowHeight: 30,
    columnWidthScale: 1.25,
  });
  const vars = excelStyleCssVars(cfg, '#123456');
  assert.equal(vars['--xl-header-bg'], '#123456');
  assert.match(vars['--xl-header-font'], /Tahoma/);
  assert.equal(vars['--xl-header-weight'], '400');
  assert.equal(vars['--xl-border-width'], '2px');
  assert.equal(vars['--xl-border-color'], '#FF0000');
  assert.equal(vars['--xl-zebra'], '#E0F2FE');
  assert.equal(vars['--xl-align'], 'right');
  assert.equal(vars['--xl-wrap'], 'nowrap');
  assert.equal(vars['--xl-col-scale'], '1.25');
});

function makeReport(id: string, delay: number): ReportRecord {
  return {
    id,
    contractor: 'مقاول',
    reportType: 'تسرب',
    location: 'حي النرجس',
    workOrder: `WO-${id}`,
    operationDate: '01-12-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '',
    assignmentDate: '01-12-2026',
    assignmentTime: '08:10',
    reportIssue: '',
    assignmentDelayMinutes: delay,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-01T08:00:00.000Z',
  } as ReportRecord;
}

test('exported workbook applies the same style options as the board preview', async () => {
  const style = normalizeExcelStyleConfig({
    ...DEFAULT_EXCEL_STYLE_CONFIG,
    headerColor: '#7C2D12',
    headerFontName: 'Tahoma',
    headerFontSize: 14,
    headerBold: false,
    headerFontColor: '#FEF3C7',
    bodyFontSize: 12,
    borderStyle: 'medium',
    borderColor: '#DC2626',
    zebraStriping: true,
    zebraColor: '#E0F2FE',
    textAlign: 'right',
    wrapText: false,
    sheetDirection: 'ltr',
    rowHeight: 36,
    columnWidthScale: 1.5,
    freezeColumns: 2,
    freezeHeader: true,
    autoFilter: false,
    numberFormat: 'thousands',
    includeSummaryRow: true,
    printTitle: 'تقرير شهري',
    printFooter: 'إدارة التشغيل',
    pageNumbers: true,
    printOrientation: 'portrait',
    paperSize: 'A3',
    fitToPage: true,
    repeatHeaderRow: true,
  });
  const blob = await exportReportsToExcelBlob(
    [makeReport('1', 10), makeReport('2', 1234)],
    [],
    { mode: 'selected_month', selectedMonth: '12-2026', styleConfig: style }
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  const ws = wb.worksheets[0];
  assert.ok(ws);

  const view = ws.views[0] as ExcelJS.WorksheetView;
  assert.notEqual(view.rightToLeft, true); // LTR: ExcelJS omits the flag
  assert.equal(view.state, 'frozen');
  assert.equal((view as { xSplit?: number }).xSplit, 2);
  assert.equal((view as { ySplit?: number }).ySplit, 1);
  assert.equal(ws.autoFilter, undefined);

  const header = ws.getRow(1).getCell(2);
  assert.equal(header.font?.name, 'Tahoma');
  assert.equal(header.font?.size, 14);
  assert.notEqual(header.font?.bold, true);
  assert.equal(header.font?.color?.argb, 'FFFEF3C7');
  assert.equal(
    (header.fill as ExcelJS.FillPattern).fgColor?.argb,
    'FF7C2D12'
  );
  assert.equal(header.border?.left?.style, 'medium');
  assert.equal(header.border?.left?.color?.argb, 'FFDC2626');

  const body = ws.getRow(3).getCell(2); // second data row -> zebra
  assert.equal(body.font?.size, 12);
  assert.equal(body.alignment?.horizontal, 'right');
  assert.notEqual(body.alignment?.wrapText, true);
  assert.equal(
    (body.fill as ExcelJS.FillPattern).fgColor?.argb,
    'FFE0F2FE'
  );
  assert.equal(ws.getRow(2).height, 36);

  // delay column carries the thousands number format
  const delayCell = ws.getRow(3).getCell(12);
  assert.equal(delayCell.numFmt, '#,##0');

  // column widths scaled (contractor base 14+ -> >= 21)
  assert.ok((ws.getColumn(2).width ?? 0) >= 21);

  // summary row present (header + 2 data + summary)
  assert.equal(ws.rowCount, 4);
  assert.match(String(ws.getRow(4).getCell(1).value), /الإجمالي/);

  // print setup
  assert.equal(ws.pageSetup.orientation, 'portrait');
  assert.equal(ws.pageSetup.paperSize, 8); // A3
  assert.equal(ws.pageSetup.fitToPage, true);
  assert.equal(ws.pageSetup.printTitlesRow, '1:1');
  assert.match(String(ws.headerFooter.oddHeader), /تقرير شهري/);
  assert.match(String(ws.headerFooter.oddFooter), /إدارة التشغيل/);
  assert.match(String(ws.headerFooter.oddFooter), /&P \/ &N/);
});


test('adaptExcelStyleForTemplate auto-fits to template labels', () => {
  const adapted = adaptExcelStyleForTemplate(
    { ...DEFAULT_EXCEL_STYLE_CONFIG, headerColor: '#0F766E' },
    { name: 'قالب المؤشرات', labels: ['مسمى طويل جداً يحتاج التفافاً وعرضاً أكبر للعمود', 'أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'] }
  );
  assert.equal(adapted.headerColor, '#0F766E');
  assert.equal(adapted.printTitle, 'قالب المؤشرات');
  assert.equal(adapted.wrapText, true);
  assert.ok(adapted.columnWidthScale >= 1.45);
  assert.equal(adapted.printOrientation, 'landscape');
  assert.equal(adapted.fitToPage, true);
});
