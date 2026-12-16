import test from 'node:test';
import assert from 'node:assert/strict';
import { exportReportsToExcelBlob } from './excelExport';
import { parseExcelWorkbookBuffer } from './excelImport';
import { INITIAL_SEED_REPORTS, type CustomColumn } from './reportLogic';

test('round-trips exported Excel workbook cleanly without auto-creating extra custom columns', async () => {
  const blob = await exportReportsToExcelBlob(INITIAL_SEED_REPORTS, []);
  const buffer = await blob.arrayBuffer();

  const imported = await parseExcelWorkbookBuffer(buffer, []);
  assert.equal(imported.sheetCount, 2);
  assert.equal(imported.records.length, 3);
  assert.equal(imported.newCustomColumns.length, 0);

  // Export order is assignment-date ascending (v2.0.36): the 25-11 report
  // comes before the 28-11 one inside the November sheet.
  const first = imported.records[0];
  assert.equal(first.workOrder, '15027062015612');
  assert.equal(first.assignmentDate, '25-11-2026');
  assert.equal(first.monthYear, '11-2026');
  assert.equal(imported.records[1].workOrder, '15027062015550');
  assert.equal(imported.records[1].assignmentDelayMinutes, 32);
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

test('exports summary format with exact 9 columns and zero embedded images', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const JSZip = (await import('jszip')).default;
  const { SUMMARY_EXCEL_COLUMNS } = await import('./excelExport');

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const reportsWithMedia = [
    {
      ...INITIAL_SEED_REPORTS[0],
      beforeImageDataUrl: samplePng,
      afterImageDataUrl: samplePng,
    },
  ];

  const blob = await exportReportsToExcelBlob(reportsWithMedia, [{ id: 'c1', name: 'عمود إضافي' }], {
    mode: 'selected_month',
    selectedMonth: '11-2026',
    exportFormat: 'summary',
  });

  const buffer = await blob.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const drawingFiles = Object.keys(zip.files).filter((f) => f.includes('xl/drawings/'));
  assert.equal(drawingFiles.length, 0);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  const headerValues = (ws.getRow(1).values as unknown[]).slice(1);
  assert.deepEqual(headerValues, [...SUMMARY_EXCEL_COLUMNS]);
  assert.equal(headerValues.length, 9);

  const rowValues = (ws.getRow(2).values as unknown[]).slice(1);
  assert.equal(rowValues.length, 9);
  assert.equal(rowValues[1], 'الخريف');
  assert.equal(rowValues[2], 'حائل');
  assert.equal(String(rowValues[3]), '15027062015550');
  assert.equal(rowValues[6], '08:16');
});

test('smart header-label import maps CCB/CCW aliases, skips empty CCB rows, blocks duplicate CCB within file, and ignores unmapped extra columns', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('نوفمبر 2026');

  // Reordered columns, extra unknown column, and CCB/CCW label variants
  ws.addRow([
    'عمود إضافي غير مطلوب',
    'CCW',
    'اسم المقاول *',
    'الحي / الموقع',
    'نوع البلاغ',
    'تاريخ العملية (DD-MM-YYYY)',
    'وقت البدء *',
    'تاريخ الإسناد',
    'وقت الإسناد',
  ]);
  // Valid row with CCW header
  ws.addRow(['قيمة مهملة', '15027062019001', 'الخريف', 'حائل', 'تسرب عداد', '20-11-2026', '08:00', '20-11-2026', '08:20']);
  // Empty CCB/CCW row (has contractor & location, but CCB cell is empty -> must be skipped completely)
  ws.addRow(['قيمة', '', 'الخريف', 'الشملي', 'انقطاع مياه', '21-11-2026', '09:00', '21-11-2026', '09:15']);
  // Duplicate CCB inside the same file -> must trigger duplicate issue
  ws.addRow(['قيمة 2', '15027062019001', 'الخريف', 'حائل', 'تسرب عداد', '20-11-2026', '08:00', '20-11-2026', '08:20']);

  const buf = await wb.xlsx.writeBuffer();
  const res = await parseExcelWorkbookBuffer(new Uint8Array(buf), []);

  assert.equal(res.newCustomColumns.length, 0); // Extra unknown column ignored
  assert.equal(res.skippedRows, 1); // Empty CCB row skipped!
  assert.equal(res.reviewRows.length, 2);
  assert.equal(res.records.length, 1);
  assert.equal(res.records[0].workOrder, '15027062019001');
  assert.equal(res.records[0].assignmentDelayMinutes, 20);
  assert.equal(res.reviewRows[1].duplicateSource, 'file');
  assert.ok(res.reviewRows[1].issues.some((i) => i.field === 'duplicate'));
});

test('flags Excel rows exceeding 15 minutes without assignmentIssue when requireDelayReason is enabled', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('11-2026');
  ws.addRow([
    'م',
    'المقاول',
    'نوع البلاغ',
    'الموقع',
    'أمر العمل \\ العملية',
    'تاريخ العملية',
    'وقت بدء العملية',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
    'مشكلة الإسناد',
  ]);
  // Row 2: 25 min delay, empty assignmentIssue -> MUST flag assignmentIssue
  ws.addRow([1, 'الخريف', 'تسرب عداد', 'حائل', '15027062018001', '20-11-2026', '08:00', '20-11-2026', '08:25', '']);
  // Row 3: 25 min delay, HAS assignmentIssue -> clean!
  ws.addRow([2, 'الخريف', 'انقطاع مياه', 'الشملي', '15027062018002', '20-11-2026', '09:00', '20-11-2026', '09:25', 'تأخر السيستم في الإسناد']);

  const buf = await wb.xlsx.writeBuffer();
  const res = await parseExcelWorkbookBuffer(new Uint8Array(buf), [], [], {
    requireDelayReason: true,
    maxDelayThreshold: 15,
  });

  assert.equal(res.hasIssues, true);
  assert.equal(res.reviewRows.length, 2);
  assert.ok(res.reviewRows[0].issues.some((i) => i.field === 'assignmentIssue'));
  assert.equal(res.reviewRows[1].issues.length, 0);
});

test('appStorage builds, upserts, and merges uploaded Excel workbooks without losing original sheets', async () => {
  const {
    buildSavedWorkbookRecord,
    upsertSavedWorkbook,
    mergeUploadedSheetsIntoWorkspace,
    encodeArrayBufferToBase64,
  } = await import('./appStorage');
  const { createBlankExcelSheet, importExcelFileToSheets } = await import('./spreadsheetEngine');

  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('بلاغات مرفوعة');
  ws.addRow(['المقاول', 'أمر العمل', 'الموقع']);
  ws.addRow(['الخريف', '15027062019901', 'حائل']);

  const rawBuf = new Uint8Array(await wb.xlsx.writeBuffer());
  const parsedSheets = await importExcelFileToSheets(rawBuf.buffer);
  const rawBase64 = encodeArrayBufferToBase64(rawBuf);
  assert.ok(rawBase64.length > 20);

  const savedRec = buildSavedWorkbookRecord({
    fileName: 'uploaded-nov.xlsx',
    sheets: parsedSheets,
    rawBase64,
  });
  assert.equal(savedRec.sheetCount, 1);
  assert.equal(savedRec.totalRows, 1);
  assert.deepEqual(savedRec.sheetNames, ['بلاغات مرفوعة']);

  const list1 = upsertSavedWorkbook([], savedRec);
  assert.equal(list1.length, 1);
  // Upserting same filename replaces rather than duplicates
  const updatedRec = { ...savedRec, id: 'wb-updated', totalRows: 2 };
  const list2 = upsertSavedWorkbook(list1, updatedRec);
  assert.equal(list2.length, 1);
  assert.equal(list2[0].id, 'wb-updated');

  const existingSheet = createBlankExcelSheet('صفحة قديمة');
  const merged = mergeUploadedSheetsIntoWorkspace([existingSheet], parsedSheets);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].name, 'بلاغات مرفوعة');
  assert.equal(merged[1].name, 'صفحة قديمة');
});

test('imports numbered monthly sheets including headerless follow-up sheets cleanly', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const { importExcelFileToSheets } = await import('./spreadsheetEngine');
  const wb = new ExcelJS.Workbook();

  const sheet1 = wb.addWorksheet('1');
  sheet1.addRow([
    'م',
    'المقاول',
    'نوع البلاغ',
    'الموقع',
    'أمر العمل \\ العملية',
    'تاريخ العملية',
    'وقت بدء العملية',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
  ]);
  sheet1.addRow([1, 'الخريف', 'تسرب عداد', 'حائل', '15027062020001', '10-01-2026', '08:00', '10-01-2026', '08:10']);

  // Sheet 2 without header row (headerless follow-up sheet)
  const sheet2 = wb.addWorksheet('صفحة 2');
  sheet2.addRow([1, 'الخريف', 'انقطاع مياه', 'الشملي', '15027062020002', '12-02-2026', '09:00', '12-02-2026', '09:12']);

  // Sheet 3 with Arabic month label
  const sheet3 = wb.addWorksheet('بلاغات شهر 3');
  sheet3.addRow([1, 'الخريف', 'تسرب شبكة المياه', 'الشنان', '15027062020003', '15-03-2026', '10:00', '15-03-2026', '10:08']);

  const buf = new Uint8Array(await wb.xlsx.writeBuffer());
  const parsed = await parseExcelWorkbookBuffer(buf, []);
  assert.equal(parsed.sheetCount, 3);
  assert.equal(parsed.records.length, 3);
  assert.equal(parsed.records[0].monthYear, '01-2026');
  assert.equal(parsed.records[1].monthYear, '02-2026');
  assert.equal(parsed.records[2].monthYear, '03-2026');

  const editorSheets = await importExcelFileToSheets(buf.buffer);
  assert.equal(editorSheets.length, 3);
  assert.equal(editorSheets[1].headerRowIndex, -1);
});

test('extracts WPS DISPIMG cell images, floating custom-column images, and reports embeddedImagesCount + oversized warnings safely', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const JSZip = (await import('jszip')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('12-2026');

  const customCols: CustomColumn[] = [{ id: 'col_site_photo', name: 'صورة الموقع', type: 'image' }];

  ws.addRow([
    'م',
    'المقاول',
    'نوع البلاغ',
    'الموقع',
    'أمر العمل \\ العملية',
    'تاريخ العملية',
    'وقت بدء العملية',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
    'صورة قبل',
    'صورة الموقع',
  ]);
  ws.addRow([
    1,
    'الخريف',
    'تسرب عداد',
    'حائل',
    '15027062030001',
    '15-12-2026',
    '08:00',
    '15-12-2026',
    '08:10',
    '=DISPIMG("ID_WPS_BEFORE_1",1)',
    '',
  ]);

  const samplePngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  const customImgId = wb.addImage({
    buffer: samplePngBytes as unknown as Parameters<typeof wb.addImage>[0]['buffer'],
    extension: 'png',
  });
  // Row index 1 (0-based) => Excel row 2, Column index 10 (0-based) => Col K ('صورة الموقع')
  ws.addImage(customImgId, {
    tl: { col: 10, row: 1 } as unknown as NonNullable<Parameters<typeof ws.addImage>[1] extends { tl: infer A } ? A : never>,
    br: { col: 11, row: 2 } as unknown as NonNullable<Parameters<typeof ws.addImage>[1] extends { br?: infer B } ? B : never>,
  });

  const rawBuf = await wb.xlsx.writeBuffer();
  const zip = await JSZip.loadAsync(rawBuf);
  zip.file('xl/media/wps_before.png', samplePngBytes);
  zip.file(
    'xl/cellimages.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <etc:cellImages xmlns:etc="http://www.wps.cn/officeDocument/2017/etCustomData" xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <etc:cellImage>
        <xdr:pic>
          <xdr:nvPicPr><xdr:cNvPr id="1" name="ID_WPS_BEFORE_1"/><xdr:cNvPicPr/></xdr:nvPicPr>
          <xdr:blipFill><a:blip r:embed="rIdWps1"/></xdr:blipFill>
        </xdr:pic>
      </etc:cellImage>
    </etc:cellImages>`
  );
  zip.file(
    'xl/_rels/cellimages.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rIdWps1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/wps_before.png"/>
    </Relationships>`
  );

  const patchedBuf = await zip.generateAsync({ type: 'uint8array' });
  const parsed = await parseExcelWorkbookBuffer(patchedBuf, customCols);

  assert.equal(parsed.records.length, 1);
  assert.ok(
    parsed.records[0].beforeImageDataUrl.startsWith('data:image/png;base64,'),
    'WPS DISPIMG image should be extracted to beforeImageDataUrl'
  );
  assert.ok(
    parsed.records[0].customValues?.col_site_photo?.startsWith('data:image/png;base64,'),
    'Floating image inside custom column should attach to customValues[col_site_photo]'
  );
  assert.equal(parsed.embeddedImagesCount, 2);
  assert.equal(parsed.imageSyncWarnings.length, 0);
});

test('imports flowmeter workbook cleanly in flowmeter mode without CCB errors and computes carry-forward TOTAL', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const { applyFlowmeterCarryForward, FLOWMETER_READING_CUSTOM_KEY } = await import('./flowmeterLogic');

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('كمية المياه الموزعة بالغزالة');
  ws.addRow(['التاريخ', 'المدينة / القرية', 'قراءة العداد', 'ملاحظات']);
  ws.addRow(['01-12-2026', 'الغزالة', 1000, 'قراءة أولية']);
  ws.addRow(['02-12-2026', 'الغزالة', '', 'تعذر القراءة']);
  ws.addRow(['03-12-2026', 'الغزالة', 1500, 'قراءة لاحقة']);

  const buf = new Uint8Array(await wb.xlsx.writeBuffer());
  const parsed = await parseExcelWorkbookBuffer(buf, [], [], {
    templateMode: 'flowmeter',
    programNameHint: 'كمية المياه الموزعة بالغزالة',
    requireDelayReason: false,
  });

  assert.equal(parsed.hasIssues, false);
  assert.equal(parsed.records.length, 3);
  assert.ok(
    parsed.newCustomColumns.some((c) => c.id === FLOWMETER_READING_CUSTOM_KEY),
    'Expected auto-discovered flowmeter reading custom column'
  );

  const carry = applyFlowmeterCarryForward(parsed.records, parsed.newCustomColumns);
  assert.equal(carry.byRecordId[parsed.records[0].id]?.dailyQuantity, 0);
  assert.equal(carry.byRecordId[parsed.records[1].id]?.isCarriedForward, true);
  assert.equal(carry.byRecordId[parsed.records[1].id]?.effectiveReading, 1000);
  assert.equal(carry.byRecordId[parsed.records[1].id]?.dailyQuantity, 0);
  assert.equal(carry.byRecordId[parsed.records[2].id]?.dailyQuantity, 500);
  assert.equal(carry.totalQuantity, 500);
});
