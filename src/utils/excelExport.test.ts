import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { exportReportsToExcelBlob } from './excelExport';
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
  assert.equal(rowTotalCell?.formula, 'SUM(C3,F3,I3)');
  assert.equal(rowTotalCell?.result, 350);

  // Verify cell-anchored floating image normalized inside drawing XML (col=1 [B], row=2 [row 3])
  const zip = await JSZip.loadAsync(ab);
  const drawingFile = Object.keys(zip.files).find((f) => /^xl\/drawings\/drawing\d+\.xml$/i.test(f));
  assert.ok(drawingFile);
  const xml = await zip.file(drawingFile!)!.async('string');
  assert.match(xml, /<xdr:twoCellAnchor editAs="twoCell">/);
  assert.match(xml, /<xdr:col>0<\/xdr:col>[\s\S]*?<xdr:row>2<\/xdr:row>/);
});
