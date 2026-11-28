import test from 'node:test';
import assert from 'node:assert/strict';
import { exportReportsToExcelBlob } from './excelExport';
import { parseExcelWorkbookBuffer } from './excelImport';
import { INITIAL_SEED_REPORTS, type CustomColumn } from './reportLogic';

test('round-trips exported Excel workbook including custom columns and 14-digit work orders', async () => {
  const customCols: CustomColumn[] = [{ id: 'c1', name: 'اسم الفني' }];
  const sampleReports = INITIAL_SEED_REPORTS.map((r, i) => ({
    ...r,
    customValues: { c1: i === 0 ? 'سعد الشمري' : 'فهد العتيبي' },
  }));

  const blob = await exportReportsToExcelBlob(sampleReports, customCols);
  const buffer = await blob.arrayBuffer();

  const imported = await parseExcelWorkbookBuffer(buffer, []);
  assert.equal(imported.sheetCount, 2);
  assert.equal(imported.records.length, 3);
  assert.equal(imported.newCustomColumns.length, 1);
  assert.equal(imported.newCustomColumns[0].name, 'اسم الفني');

  const first = imported.records[0];
  assert.equal(first.workOrder, '15027062015550');
  assert.equal(first.contractor, 'الخريف');
  assert.equal(first.location, 'حائل');
  assert.equal(first.assignmentDelayMinutes, 32);
  assert.equal(first.monthYear, '11-2026');
  const techColId = imported.newCustomColumns[0].id;
  assert.equal(first.customValues?.[techColId], 'سعد الشمري');
});

test('exports only the selected month when targetMonth is specified', async () => {
  const novBlob = await exportReportsToExcelBlob(INITIAL_SEED_REPORTS, [], '11-2026');
  const novImported = await parseExcelWorkbookBuffer(await novBlob.arrayBuffer(), []);
  assert.equal(novImported.sheetCount, 1);
  assert.equal(novImported.records.length, 2);
  assert.ok(novImported.records.every((r) => r.monthYear === '11-2026'));
});

test('exports by_week, by_year, and all_single_sheet cleanly', async () => {
  const weekBlob = await exportReportsToExcelBlob(INITIAL_SEED_REPORTS, [], {
    mode: 'by_week',
  });
  const weekParsed = await parseExcelWorkbookBuffer(await weekBlob.arrayBuffer(), []);
  assert.equal(weekParsed.sheetCount, 2); // 22-28 Nov week + 29 Nov-05 Dec week
  assert.equal(weekParsed.records.length, 3);

  const yearBlob = await exportReportsToExcelBlob(INITIAL_SEED_REPORTS, [], {
    mode: 'by_year',
  });
  const yearParsed = await parseExcelWorkbookBuffer(await yearBlob.arrayBuffer(), []);
  assert.equal(yearParsed.sheetCount, 1); // all in 2026
  assert.equal(yearParsed.records.length, 3);
});

test('detects import issues and duplicates without silently mutating raw values', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('11-2026');
  ws.addRow([
    'م', 'المقاول', 'نوع البلاغ', 'الموقع', 'أمر العمل \\ العملية',
    'تاريخ العملية', 'وقت بدء العملية', 'تاريخ الإسناد', 'وقت إسناد العملية',
  ]);
  // Row 2: short workOrder + missing operationDate
  ws.addRow([1, 'الخريف', 'تسرب عداد', 'حائل', '1502706201', '', '08:00', '28-11-2026', '08:10']);
  // Row 3: duplicate workOrder matching seed-1
  ws.addRow([2, 'الخريف', 'تسرب عداد', 'حائل', '15027062015550', '28-11-2026', '08:10', '28-11-2026', '08:42']);

  const buffer = await wb.xlsx.writeBuffer();
  const result = await parseExcelWorkbookBuffer(
    new Uint8Array(buffer),
    [],
    INITIAL_SEED_REPORTS
  );

  assert.equal(result.hasIssues, true);
  assert.equal(result.reviewRows.length, 2);

  const row1 = result.reviewRows[0];
  assert.equal(row1.rawRecord.workOrder, '1502706201');
  assert.equal(row1.rawRecord.operationDate, '');
  assert.ok(row1.issues.some((i) => i.field === 'workOrder'));
  assert.ok(row1.issues.some((i) => i.field === 'operationDate'));
  assert.equal(row1.suggestedRecord.workOrder.length, 14);
  assert.equal(row1.suggestedRecord.operationDate, '01-11-2026');

  const row2 = result.reviewRows[1];
  assert.ok(row2.issues.some((i) => i.field === 'duplicate'));
  assert.equal(row2.duplicateTargetId, 'seed-1');
});

test('exports images as floating cell-bound twoCellAnchor (compatible with Excel 2010/2012/2019/365) and round-trips them', async () => {
  const JSZip = (await import('jszip')).default;
  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const reportsWithImages = [
    {
      ...INITIAL_SEED_REPORTS[0],
      beforeImageDataUrl: samplePng,
      afterImageDataUrl: samplePng,
    },
  ];

  const blob = await exportReportsToExcelBlob(reportsWithImages, [], {
    mode: 'selected_month',
    selectedMonth: '11-2026',
  });
  const arrayBuf = await blob.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuf);

  assert.equal(Boolean(zip.file('xl/cellimages.xml')), false);
  const drawingXml = await zip.file('xl/drawings/drawing1.xml')?.async('string');
  assert.ok(drawingXml, 'Expected xl/drawings/drawing1.xml to exist');
  assert.ok(drawingXml.includes('<xdr:twoCellAnchor editAs="twoCell">'));
  assert.equal(drawingXml.includes('oneCellAnchor'), false);
  assert.equal(drawingXml.includes('creationId'), false);
  assert.equal(drawingXml.includes('<a:ext cx="0" cy="0"/>'), false);
  assert.ok(drawingXml.includes('<xdr:from><xdr:col>13</xdr:col>'));
  assert.ok(drawingXml.includes('<xdr:to><xdr:col>13</xdr:col>'));
  assert.ok(drawingXml.includes('<xdr:from><xdr:col>14</xdr:col>'));
  assert.ok(drawingXml.includes('<xdr:to><xdr:col>14</xdr:col>'));

  const reimported = await parseExcelWorkbookBuffer(arrayBuf, []);
  assert.equal(reimported.records.length, 1);
  assert.ok(reimported.records[0].beforeImageDataUrl.startsWith('data:image/png;base64,'));
  assert.ok(reimported.records[0].afterImageDataUrl.startsWith('data:image/png;base64,'));
});

test('imports separate monthly sheets (Arabic names, banner rows, day-only dates) into corresponding month reports', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();

  const octSheet = wb.addWorksheet('أكتوبر 2026');
  octSheet.addRow(['تقرير البلاغات الشهري']); // Title banner on row 1
  octSheet.addRow([
    'م', 'المقاول', 'نوع البلاغ', 'الموقع', 'أمر العمل \\ العملية',
    'تاريخ العملية', 'وقت بدء العملية', 'تاريخ الإسناد', 'وقت إسناد العملية',
  ]);
  octSheet.addRow([1, 'الخريف', 'تسرب عداد', 'حائل', '15027062010001', '15', '09:00', '15/10', '09:10']);

  const novSheet = wb.addWorksheet('نوفمبر ٢٠٢٦');
  novSheet.addRow([
    'م', 'المقاول', 'نوع البلاغ', 'الموقع', 'أمر العمل \\ العملية',
    'تاريخ العملية', 'وقت بدء العملية', 'تاريخ الإسناد', 'وقت إسناد العملية',
  ]);
  novSheet.addRow([1, 'الخريف', 'انقطاع مياه', 'الشملي', '١٥٠٢٧٠٦٢٠١٠٠٠٢', '20/11/2026', '10:00', '20-11-2026', '10:25']);

  const decSheet = wb.addWorksheet('ديسمبر 2026');
  decSheet.addRow([
    'تاريخ البلاغ', 'نوع البلاغ', 'أمر العمل', 'الحي / الموقع',
    'بداية التشغيل', 'تاريخ الإسناد', 'وقت الإسناد', 'وقت الواتس آب', 'المقاول',
  ]);
  decSheet.addRow(['22', 'تسرب عداد', '15027062010003', 'حي النرجس', '08:00', '22', '08:10', '08:12', 'الخريف']);

  const buffer = await wb.xlsx.writeBuffer();
  const res = await parseExcelWorkbookBuffer(new Uint8Array(buffer), []);

  assert.equal(res.hasIssues, false);
  assert.equal(res.sheetSummaries.length, 3);
  assert.equal(res.records.length, 3);

  assert.equal(res.records[0].monthYear, '10-2026');
  assert.equal(res.records[0].operationDate, '15-10-2026');
  assert.equal(res.records[0].assignmentDelayMinutes, 10);

  assert.equal(res.records[1].monthYear, '11-2026');
  assert.equal(res.records[1].workOrder, '15027062010002');
  assert.equal(res.records[1].assignmentDelayMinutes, 25);

  assert.equal(res.records[2].monthYear, '12-2026');
  assert.equal(res.records[2].operationDate, '22-12-2026');
  assert.equal(res.records[2].location, 'حي النرجس');
  assert.equal(res.records[2].whatsappReceivedTime, '08:12');
});
