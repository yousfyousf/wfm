import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { buildAssignmentDelayExcelFormula, exportReportsToExcelBlob } from './excelExport';
import {
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  GAZALA_WATER_LOCATIONS,
} from './flowmeterLogic';
import type { ReportRecord } from './reportLogic';

test('exportReportsToExcelBlob builds horizontal Gazala matrix with 37 locations, 3-column date blocks, carry-forward, TOTAL formulas, and cell-anchored images', async () => {
  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const records: ReportRecord[] = [
    {
      id: 'gz-1',
      contractor: 'الخريف',
      reportType: 'قراءة الفولوميتر',
      location: 'الغزالة المخطط الشمالي',
      workOrder: 'FM-1',
      operationDate: '01-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '01-12-2026',
      assignmentTime: '08:00',
      reportIssue: '',
      assignmentDelayMinutes: 0,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-01T08:00:00.000Z',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '1000',
        [FLOWMETER_PHOTO_CUSTOM_KEY]: samplePng,
      },
    },
    {
      id: 'gz-2',
      contractor: 'الخريف',
      reportType: 'قراءة الفولوميتر',
      location: 'السليمي FS',
      workOrder: 'FM-2',
      operationDate: '02-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '02-12-2026',
      assignmentTime: '08:00',
      reportIssue: '',
      assignmentDelayMinutes: 0,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-02T08:00:00.000Z',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '500',
      },
    },
    {
      id: 'gz-3',
      contractor: 'الخريف',
      reportType: 'قراءة الفولوميتر',
      location: 'الغزالة المخطط الشمالي',
      workOrder: 'FM-3',
      operationDate: '03-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '03-12-2026',
      assignmentTime: '08:00',
      reportIssue: '',
      assignmentDelayMinutes: 0,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-03T08:00:00.000Z',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '1350',
      },
    },
  ];

  const blob = await exportReportsToExcelBlob(
    records,
    [
      { id: FLOWMETER_READING_CUSTOM_KEY, name: 'قرائة الفلومياتر', type: 'number' },
      { id: FLOWMETER_PHOTO_CUSTOM_KEY, name: 'صوره الفولمياتر', type: 'image' },
    ],
    {
      mode: 'selected_month',
      selectedMonth: '12-2026',
      exportFormat: 'detailed',
      programName: 'كمية المياه الموزعة بالغزالة',
      columnTitles: {
        الموقع: 'اسم المدينة/ قرية',
      },
    }
  );

  const ab = await blob.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(ab);

  const ws = wb.worksheets[0];
  assert.ok(ws);

  // Row 1 & Row 2 headers
  assert.equal(ws.getRow(1).getCell(1).value, 'اسم المدينة/ قرية');
  assert.equal(ws.getRow(1).getCell(2).value, '2026-12-01');
  assert.equal(ws.getRow(1).getCell(5).value, '2026-12-02');
  assert.equal(ws.getRow(1).getCell(8).value, '2026-12-03');
  assert.equal(ws.getRow(2).getCell(1).value, '');
  assert.equal(ws.getRow(2).getCell(2).value, 'صوره الفولمياتر');
  assert.equal(ws.getRow(2).getCell(3).value, 'قرائة الفلومياتر');
  assert.equal(ws.getRow(2).getCell(4).value, 'الكمية المستهلكه');
  assert.equal(String(ws.getRow(1).getCell(11).value), 'ديسمبر 2026');
  assert.equal(ws.getRow(2).getCell(11).value, 'TOTAL');

  // Verify 37 Gazala site rows start at row 3 + 1 summary TOTAL row at row 40
  assert.equal(ws.getRow(3).getCell(1).value, GAZALA_WATER_LOCATIONS[0]);
  assert.equal(ws.getRow(39).getCell(1).value, GAZALA_WATER_LOCATIONS[36]);
  assert.equal(ws.getRow(40).getCell(1).value, 'TOTAL');

  // Row 3 (الغزالة المخطط الشمالي): Day 1 reading=1000, Day 2 carried forward=1000 (qty=0), Day 3=1350 (qty=350)
  assert.equal(ws.getRow(3).getCell(3).value, 1000);
  assert.equal(ws.getRow(3).getCell(4).value, 0);
  assert.equal(ws.getRow(3).getCell(6).value, 1000);
  assert.equal(ws.getRow(3).getCell(7).value, 0);
  assert.equal(ws.getRow(3).getCell(9).value, 1350);
  assert.equal(ws.getRow(3).getCell(10).value, 350);

  const rowTotalCell = ws.getRow(3).getCell(11).value as { formula?: string; result?: number };
  assert.equal(rowTotalCell?.formula, 'SUM(D3,G3,J3)');
  assert.equal(rowTotalCell?.result, 350);

  const summaryTotalCell = ws.getRow(40).getCell(10).value as { formula?: string; result?: number };
  assert.equal(summaryTotalCell?.formula, 'SUM(J3:J39)');
  assert.equal(summaryTotalCell?.result, 350);

  // Verify cell-anchored floating image normalized inside drawing XML (col=1 [B], row=2 [row 3])
  const zip = await JSZip.loadAsync(ab);
  const drawingFile = Object.keys(zip.files).find((f) => /^xl\/drawings\/drawing\d+\.xml$/i.test(f));
  assert.ok(drawingFile);
  const xml = await zip.file(drawingFile!)!.async('string');
  assert.match(xml, /<xdr:twoCellAnchor editAs="twoCell">/);
  assert.match(xml, /<xdr:col>1<\/xdr:col>[\s\S]*?<xdr:row>2<\/xdr:row>/);
});

test('exportReportsToExcelBlob builds Daily Pumping matrix with 2 leading cols, 4 subcolumns, col F floating image, and preserved borders on negative deltas', async () => {
  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const records: ReportRecord[] = [
    {
      id: 'dp-1',
      contractor: 'الخريف',
      reportType: 'كميات الضخ اليومية',
      location: 'الغزالة المخطط الشمالي',
      workOrder: 'DP-1',
      operationDate: '01-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '01-12-2026',
      assignmentTime: '08:00',
      reportIssue: '',
      assignmentDelayMinutes: 0,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-01T08:00:00.000Z',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '1200',
        [FLOWMETER_PHOTO_CUSTOM_KEY]: samplePng,
      },
    },
    {
      id: 'dp-2',
      contractor: 'الخريف',
      reportType: 'كميات الضخ اليومية',
      location: 'الغزالة المخطط الشمالي',
      workOrder: 'DP-2',
      operationDate: '02-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '02-12-2026',
      assignmentTime: '08:00',
      reportIssue: '',
      assignmentDelayMinutes: 0,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-02T08:00:00.000Z',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '1000', // negative delta vs previous day 1200
      },
    },
  ];

  const blob = await exportReportsToExcelBlob(
    records,
    [
      { id: FLOWMETER_READING_CUSTOM_KEY, name: 'قرائة الفلومياتر', type: 'number' },
      { id: FLOWMETER_PHOTO_CUSTOM_KEY, name: 'صوره الفولمياتر', type: 'image' },
    ],
    {
      mode: 'selected_month',
      selectedMonth: '12-2026',
      exportFormat: 'detailed',
      programName: 'كميات الضخ اليومية',
    }
  );

  const ab = await blob.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(ab);
  const ws = wb.worksheets[0];
  assert.ok(ws);

  // Leading columns: A=CITY, B=اسم المدينة/ قرية; Day1: C..F; Day2: G..J; TOTAL: K (11)
  assert.equal(ws.getRow(1).getCell(1).value, 'CITY');
  assert.equal(ws.getRow(1).getCell(2).value, 'اسم المدينة/ قرية');
  assert.equal(ws.getRow(1).getCell(3).value, '2026-12-01');
  assert.equal(ws.getRow(1).getCell(7).value, '2026-12-02');
  assert.equal(ws.getRow(2).getCell(3).value, 'قبل');
  assert.equal(ws.getRow(2).getCell(4).value, 'بعد');
  assert.equal(ws.getRow(2).getCell(5).value, 'الكمية');
  assert.equal(ws.getRow(2).getCell(6).value, 'صورة الفلوميتر');
  assert.equal(ws.getRow(2).getCell(11).value, 'TOTAL');

  // Negative delta cell on Day 2 الكمية (col I = 9) must keep alignment & borders
  const negCell = ws.getRow(3).getCell(9);
  assert.equal(negCell.value, -200);
  assert.equal(negCell.alignment?.horizontal, 'center');
  assert.ok(negCell.border?.top);

  // Row total references E3 & I3 (consumed columns)
  const rowTotalCell = ws.getRow(3).getCell(11).value as { formula?: string; result?: number };
  assert.equal(rowTotalCell?.formula, 'SUM(E3,I3)');

  // Floating image for Day 1 must be anchored in col 5 (Col F = صورة الفلوميتر), row 2 (Excel row 3)
  const zip = await JSZip.loadAsync(ab);
  const drawingFile = Object.keys(zip.files).find((f) => /^xl\/drawings\/drawing\d+\.xml$/i.test(f));
  assert.ok(drawingFile);
  const xml = await zip.file(drawingFile!)!.async('string');
  assert.match(xml, /<xdr:twoCellAnchor editAs="twoCell">/);
  assert.match(xml, /<xdr:col>5<\/xdr:col>[\s\S]*?<xdr:row>2<\/xdr:row>/);
});

test('audit 2.0.77: delay formula parses ISO and DD-MM-YYYY date cells', () => {
  const formula = buildAssignmentDelayExcelFormula('F2', 'G2', 'I2', 'J2');
  // ISO branch (separator at position 5) and DMY branch both present.
  assert.ok(formula.includes('MID(I2,5,1)="-"'), formula);
  assert.ok(formula.includes('DATE(VALUE(LEFT(I2,4)),VALUE(MID(I2,6,2)),VALUE(MID(I2,9,2)))'), formula);
  assert.ok(formula.includes('DATE(VALUE(RIGHT(I2,4)),VALUE(MID(I2,4,2)),VALUE(LEFT(I2,2)))'), formula);
  assert.ok(formula.includes('MID(F2,5,1)="-"'), formula);
});
