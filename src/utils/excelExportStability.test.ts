import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  applyExcelPresetPreservingLayout,
  dedupeExportHeaders,
  makeUniqueExcelSheetName,
  parseTemplateFormattingBundle,
  sanitizeColumnWidthsMap,
  sanitizeExcelFilename,
  sanitizeExcelSheetName,
  serializeTemplateFormattingBundle,
} from './excelExportStability';
import {
  DEFAULT_EXCEL_STYLE_CONFIG,
  EXCEL_STYLE_PRESETS,
  MAX_SAVED_EXCEL_PRESETS,
  deleteSavedExcelPreset,
  excelStyleCssVars,
  normalizeExcelStyleConfig,
  normalizeSavedExcelPresets,
  renameSavedExcelPreset,
  upsertSavedExcelPreset,
} from './excelStyleConfig';
import { exportReportsToExcelBlob } from './excelExport';
import {
  MAIN_WORKSPACE_TEMPLATE_ID,
  applyFormattingBundleToSchema,
  createSchemaFromTemplate,
  mutateSchemaColumnWidth,
  mutateSchemaDeleteCustomColumn,
  mutateSchemaExcelFilename,
  type TemplateWorkspaceSchema,
} from './templateWorkspaceConfig';
import type { ReportRecord } from './reportLogic';

test('sanitizeExcelSheetName and makeUniqueExcelSheetName guard illegal chars, quotes, reserved names, and 31-char limit', () => {
  assert.equal(sanitizeExcelSheetName(" 'تقرير/2026:1?*[]' "), 'تقرير-2026-1----');
  assert.equal(sanitizeExcelSheetName('History'), 'History_1');
  assert.equal(sanitizeExcelSheetName('   '), 'البلاغات');
  assert.ok(sanitizeExcelSheetName('أ'.repeat(50)).length <= 31);

  const used = new Set<string>();
  const s1 = makeUniqueExcelSheetName('تقرير الشهر', used);
  const s2 = makeUniqueExcelSheetName('تقرير الشهر', used);
  const s3 = makeUniqueExcelSheetName('تقرير الشهر', used);
  assert.equal(s1, 'تقرير الشهر');
  assert.equal(s2, 'تقرير الشهر_2');
  assert.equal(s3, 'تقرير الشهر_3');
});

test('sanitizeExcelFilename removes illegal OS characters and enforces .xlsx', () => {
  assert.equal(sanitizeExcelFilename('تقرير/2026:*?|"<>|.xlsx'), 'تقرير-2026--------.xlsx');
  assert.equal(sanitizeExcelFilename('   ...   '), 'متابعة البلاغات.xlsx');
  assert.equal(sanitizeExcelFilename('Daily Report '), 'Daily Report.xlsx');
});

test('dedupeExportHeaders keeps unique headers intact and disambiguates collisions/blanks', () => {
  assert.deepEqual(
    dedupeExportHeaders(['م', 'الملاحظات', 'ملاحظات', 'الملاحظات', '   ']),
    ['م', 'الملاحظات', 'ملاحظات', 'الملاحظات (2)', 'عمود 5']
  );
  assert.deepEqual(
    dedupeExportHeaders(['A', 'a', 'A (2)']),
    ['A', 'a (2)', 'A (2) (2)']
  );
});

test('sanitizeColumnWidthsMap clamps widths to 6..80 and ignores invalid values', () => {
  assert.deepEqual(
    sanitizeColumnWidthsMap({
      الموقع: 2,
      المقاول: 250,
      'ملاحظات': 24.44,
      bad: 'abc',
      zero: 0,
      neg: -10,
      '': 15,
    }),
    {
      الموقع: 6,
      المقاول: 80,
      ملاحظات: 24.4,
    }
  );
});

test('applyExcelPresetPreservingLayout keeps user identity and layout choices when switching presets', () => {
  const current = normalizeExcelStyleConfig({
    ...DEFAULT_EXCEL_STYLE_CONFIG,
    headerColor: '#111111',
    customSheetName: 'ملخص التشغيل',
    showBannerRow: true,
    bannerSubtitle: 'إدارة الصيانة',
    printTitle: 'تقرير مخصص',
    printFooter: 'سري',
    sheetDirection: 'ltr',
    numberFormat: 'two_decimals',
    printOrientation: 'portrait',
    paperSize: 'A3',
    freezeColumns: 2,
  });
  const zebraPreset = EXCEL_STYLE_PRESETS.find((p) => p.id === 'zebra')!;
  const switched = applyExcelPresetPreservingLayout(current, zebraPreset.config);

  // Visual theme comes from preset
  assert.equal(switched.presetId, 'zebra');
  assert.equal(switched.headerColor, zebraPreset.config.headerColor);
  assert.equal(switched.zebraColor, zebraPreset.config.zebraColor);

  // Identity/layout preserved
  assert.equal(switched.customSheetName, 'ملخص التشغيل');
  assert.equal(switched.showBannerRow, true);
  assert.equal(switched.bannerSubtitle, 'إدارة الصيانة');
  assert.equal(switched.printTitle, 'تقرير مخصص');
  assert.equal(switched.printFooter, 'سري');
  assert.equal(switched.sheetDirection, 'ltr');
  assert.equal(switched.numberFormat, 'two_decimals');
  assert.equal(switched.printOrientation, 'portrait');
  assert.equal(switched.paperSize, 'A3');
  assert.equal(switched.freezeColumns, 2);
});

test('template formatting bundle JSON export/import validates and sanitizes safely', () => {
  const json = serializeTemplateFormattingBundle({
    templateName: 'قالب التشغيل',
    excelFilename: 'تشغيل:2026?.xlsx',
    excelStyle: normalizeExcelStyleConfig({
      ...DEFAULT_EXCEL_STYLE_CONFIG,
      bodyFontColor: '#1E293B',
      summaryRowColor: '#DBEAFE',
      headerRowHeight: 40,
      customSheetName: 'ورقة/التشغيل',
      showBannerRow: true,
      bannerSubtitle: 'الربع الرابع',
    }),
    columnOrder: ['م', 'المقاول', 'المقاول', 'الموقع'],
    columnTitles: { المقاول: 'الجهة المنفذة' },
    columnWidths: { المقاول: 30, الموقع: 999 },
    hiddenColumns: ['صورة بعد', 'صورة بعد'],
  });

  const parsed = parseTemplateFormattingBundle(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.bundle.excelFilename, 'تشغيل-2026-.xlsx');
  assert.equal(parsed.bundle.excelStyle.bodyFontColor, '#1E293B');
  assert.equal(parsed.bundle.excelStyle.summaryRowColor, '#DBEAFE');
  assert.equal(parsed.bundle.excelStyle.headerRowHeight, 40);
  assert.equal(parsed.bundle.excelStyle.showBannerRow, true);
  assert.deepEqual(parsed.bundle.columnOrder, ['م', 'المقاول', 'الموقع']);
  assert.deepEqual(parsed.bundle.columnWidths, { المقاول: 30, الموقع: 80 });
  assert.deepEqual(parsed.bundle.hiddenColumns, ['صورة بعد']);

  // Malformed JSON inputs fail cleanly without throwing
  assert.equal(parseTemplateFormattingBundle('{bad json').ok, false);
  assert.equal(parseTemplateFormattingBundle('[]').ok, false);
  assert.equal(parseTemplateFormattingBundle('{"unrelated": 123}').ok, false);
});

test('excelStyleCssVars exposes new body color, summary fill, and header height vars', () => {
  const cfg = normalizeExcelStyleConfig({
    bodyFontColor: '#334155',
    summaryRowColor: '#FEF3C7',
    headerRowHeight: 42,
  });
  const vars = excelStyleCssVars(cfg, '#1E3A5F');
  assert.equal(vars['--xl-body-color'], '#334155');
  assert.equal(vars['--xl-summary-bg'], '#FEF3C7');
  assert.equal(vars['--xl-header-height'], `${Math.round(42 * 1.4)}px`);
});

test('isolated template schema mutations keep columnWidths and filenames separate and clean up deleted custom cols', () => {
  let tplA = createSchemaFromTemplate('tpl_a', { id: 'tpl_a', name: 'قالب أ' });
  const tplB = createSchemaFromTemplate('tpl_b', { id: 'tpl_b', name: 'قالب ب' });
  tplA = {
    ...tplA,
    customColumns: [{ id: 'c_extra', name: 'حقل إضافي', type: 'text' }],
    columnOrder: [...tplA.columnOrder, 'c_extra'],
  };
  tplA = mutateSchemaColumnWidth(tplA, 'c_extra', 33);
  tplA = mutateSchemaColumnWidth(tplA, 'الموقع', 45);
  tplA = mutateSchemaExcelFilename(tplA, 'ملف/أ*.xlsx');

  assert.equal(tplA.columnWidths?.['c_extra'], 33);
  assert.equal(tplA.columnWidths?.['الموقع'], 45);
  assert.equal(tplA.excelFilename, 'ملف-أ-.xlsx');
  assert.deepEqual(tplB.columnWidths, {});

  // Deleting custom col removes its width override too
  const deleted = mutateSchemaDeleteCustomColumn(tplA, 'c_extra');
  assert.equal(deleted.columnWidths?.['c_extra'], undefined);
  assert.equal(deleted.columnWidths?.['الموقع'], 45);

  // Applying bundle updates only target template
  const mainSchema: TemplateWorkspaceSchema = {
    templateId: MAIN_WORKSPACE_TEMPLATE_ID,
    customColumns: [],
    columnOrder: ['م', 'المقاول'],
    columnTitles: {},
    hiddenColumns: [],
    columnWidths: {},
    excelStyle: { ...DEFAULT_EXCEL_STYLE_CONFIG },
  };
  const parsed = parseTemplateFormattingBundle(
    serializeTemplateFormattingBundle({
      excelStyle: { ...DEFAULT_EXCEL_STYLE_CONFIG, headerColor: '#0F766E' },
      columnWidths: { المقاول: 28 },
    })
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    const applied = applyFormattingBundleToSchema(tplB, parsed.bundle);
    assert.equal(applied.excelStyle.headerColor, '#0F766E');
    assert.equal(applied.columnWidths?.['المقاول'], 28);
    assert.equal(mainSchema.excelStyle.headerColor, DEFAULT_EXCEL_STYLE_CONFIG.headerColor);
  }
});

test('exportReportsToExcelBlob handles banner row, colliding headers, custom widths/colors, sparse cells, recomputed delay avg, and shifted image anchor', async () => {
  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const records: ReportRecord[] = [
    {
      id: 'st-1',
      contractor: 'شركة المياه',
      reportType: 'تسرب',
      location: 'حي الياسمين',
      workOrder: '10020030040050',
      operationDate: '01-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '01-12-2026',
      assignmentTime: '08:25',
      reportIssue: '',
      assignmentDelayMinutes: 0, // stale 0 — recomputed must be 25
      assignmentIssue: '',
      beforeImageDataUrl: samplePng,
      beforeImageName: 'before.png',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-01T08:00:00.000Z',
    } as ReportRecord,
  ];

  const blob = await exportReportsToExcelBlob(
    records,
    [{ id: 'c_dup', name: 'ملاحظات إضافية', type: 'text' }],
    {
      mode: 'selected_month',
      selectedMonth: '12-2026',
      programName: 'نظام المتابعة',
      // Force duplicate display headers to confirm dedupeExportHeaders protects export
      columnTitles: {
        'مشكلة البلاغ': 'بيان',
        c_dup: 'بيان',
      },
      columnWidths: {
        الموقع: 42,
      },
      styleConfig: {
        ...DEFAULT_EXCEL_STYLE_CONFIG,
        showBannerRow: true,
        printTitle: 'تقرير الجودة',
        bannerSubtitle: 'ديسمبر 2026',
        customSheetName: 'ورقة/التقرير:1',
        headerRowHeight: 38,
        bodyFontColor: '#1E293B',
        summaryRowColor: '#DBEAFE',
        includeSummaryRow: true,
        freezeHeader: true,
      },
    }
  );

  const ab = await blob.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(ab);
  const ws = wb.worksheets[0];
  assert.ok(ws);

  // Sheet name sanitized cleanly
  assert.equal(ws.name, 'ورقة-التقرير-1');

  // Row 1 = merged banner, Row 2 = headers, Row 3 = data row 1, Row 4 = summary row
  assert.equal(ws.rowCount, 4);
  assert.equal(String(ws.getRow(1).getCell(1).value), 'تقرير الجودة  —  ديسمبر 2026');
  assert.equal(ws.getRow(2).height, 38);

  const headers: string[] = [];
  for (let c = 1; c <= ws.columnCount; c += 1) {
    headers.push(String(ws.getRow(2).getCell(c).value ?? ''));
  }
  assert.equal(new Set(headers).size, headers.length, `Expected unique headers, got ${headers.join(', ')}`);
  assert.ok(headers.includes('بيان'));

  // Freeze pane shifts to row 2 (banner + header)
  const view = ws.views[0] as { ySplit?: number };
  assert.equal(view.ySplit, 2);

  // AutoFilter starts on row 2
  assert.match(String(ws.autoFilter), /^A2:/);

  // Explicit column width applied on الموقع (col 4)
  assert.equal(ws.getColumn(4).width, 42);

  // Data row formula references row 3 (shifted because of banner!)
  const delayIdx = headers.findIndex((h) => h.includes('التسجيل')) + 1;
  const delayCellVal = ws.getRow(3).getCell(delayIdx).value as { formula?: string; result?: number };
  assert.equal(delayCellVal.result, 25);
  assert.ok(String(delayCellVal.formula).includes('3'));

  // Body font color applied even on empty sparse cell
  const emptyCell = ws.getRow(3).getCell(8); // whatsappReceivedTime empty
  assert.equal(emptyCell.font?.color?.argb, 'FF1E293B');
  assert.ok(emptyCell.border?.top);

  // Summary row fill applied across ALL columns (including empty cells) + recomputed average 25
  const summaryCellEmpty = ws.getRow(4).getCell(8);
  assert.equal((summaryCellEmpty.fill as ExcelJS.FillPattern).fgColor?.argb, 'FFDBEAFE');
  assert.equal(String(ws.getRow(4).getCell(delayIdx).value), 'متوسط: 25 د');

  // Floating image anchored to row index 2 (Excel row 3) because of banner row!
  const zip = await JSZip.loadAsync(ab);
  const drawingFile = Object.keys(zip.files).find((f) => /^xl\/drawings\/drawing\d+\.xml$/i.test(f));
  assert.ok(drawingFile);
  const xml = await zip.file(drawingFile!)!.async('string');
  assert.match(xml, /<xdr:row>2<\/xdr:row>/);
});

test('saved custom Excel presets CRUD enforces validation, deduplication, and limits', () => {
  assert.ok('error' in upsertSavedExcelPreset('   ', DEFAULT_EXCEL_STYLE_CONFIG, []));
  const first = upsertSavedExcelPreset('نمط رسمي', {
    ...DEFAULT_EXCEL_STYLE_CONFIG,
    headerColor: '#0F766E',
    headerTextAlign: 'right',
    highlightOverdueRows: true,
    overdueRowColor: '#FECACA',
    summaryLabel: 'المجموع الكلي',
    includeExportDateInBanner: true,
  }, []);
  assert.ok(!('error' in first));
  assert.equal(first.presets.length, 1);
  assert.equal(first.presets[0].config.headerTextAlign, 'right');
  assert.equal(first.presets[0].config.summaryLabel, 'المجموع الكلي');

  // Same name (case-insensitive) updates existing entry instead of duplicating
  const updated = upsertSavedExcelPreset('نمط رسمي', {
    ...DEFAULT_EXCEL_STYLE_CONFIG,
    headerColor: '#1D4ED8',
  }, first.presets);
  assert.ok(!('error' in updated));
  assert.equal(updated.presets.length, 1);
  assert.equal(updated.presets[0].id, first.saved.id);
  assert.equal(updated.presets[0].config.headerColor, '#1D4ED8');

  // Rename + duplicate rename guard
  const second = upsertSavedExcelPreset('نمط ثاني', DEFAULT_EXCEL_STYLE_CONFIG, updated.presets);
  assert.ok(!('error' in second));
  assert.ok('error' in renameSavedExcelPreset(second.saved.id, 'نمط رسمي', second.presets));
  const renamed = renameSavedExcelPreset(second.saved.id, 'نمط حديث', second.presets);
  assert.ok(!('error' in renamed));
  assert.equal(renamed.presets.find((p) => p.id === second.saved.id)?.name, 'نمط حديث');

  // Delete removes only target
  const afterDelete = deleteSavedExcelPreset(first.saved.id, renamed.presets);
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].name, 'نمط حديث');

  // Hard cap and malformed entry filtering
  const oversized = Array.from({ length: MAX_SAVED_EXCEL_PRESETS + 5 }, (_, i) => ({
    id: `p_${i}`,
    name: `Preset ${i}`,
    createdAt: '2026-12-19T00:00:00Z',
    config: DEFAULT_EXCEL_STYLE_CONFIG,
  }));
  const normalized = normalizeSavedExcelPresets([null, { id: '', name: 'Bad' }, ...oversized]);
  assert.equal(normalized.length, MAX_SAVED_EXCEL_PRESETS);

  // applyExcelPresetPreservingLayout preserves summaryLabel & includeExportDateInBanner
  const preserved = applyExcelPresetPreservingLayout(
    {
      ...DEFAULT_EXCEL_STYLE_CONFIG,
      summaryLabel: 'الإجمالي الشهري',
      includeExportDateInBanner: true,
    },
    EXCEL_STYLE_PRESETS[2].config
  );
  assert.equal(preserved.summaryLabel, 'الإجمالي الشهري');
  assert.equal(preserved.includeExportDateInBanner, true);

  // Bundle round-trip keeps savedPresets + new config fields safely
  const bundleJson = serializeTemplateFormattingBundle({
    excelStyle: {
      ...DEFAULT_EXCEL_STYLE_CONFIG,
      headerTextAlign: 'left',
      summaryLabel: 'ملخص',
      includeExportDateInBanner: true,
      highlightOverdueRows: true,
      overdueRowColor: '#FEE2E2',
    },
    savedPresets: afterDelete,
  });
  const parsed = parseTemplateFormattingBundle(bundleJson);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.bundle.excelStyle.headerTextAlign, 'left');
    assert.equal(parsed.bundle.excelStyle.summaryLabel, 'ملخص');
    assert.equal(parsed.bundle.excelStyle.includeExportDateInBanner, true);
    assert.equal(parsed.bundle.savedPresets?.length, 1);
  }
});

test('exportReportsToExcelBlob preserves text format by column key when reordered and applies flexible banner/overdue/summary options', async () => {
  const blob = await exportReportsToExcelBlob(
    [
      {
        id: 'ok-1',
        contractor: 'الخريف',
        reportType: 'تسرب عداد',
        location: 'حائل',
        workOrder: '00001234567890',
        operationDate: '19-12-2026',
        operationStartTime: '10:00',
        whatsappReceivedTime: '',
        assignmentDate: '19-12-2026',
        assignmentTime: '10:10',
        reportIssue: '',
        assignmentDelayMinutes: 10,
        assignmentIssue: '',
        beforeImageDataUrl: '',
        beforeImageName: '',
        afterImageDataUrl: '',
        afterImageName: '',
        monthYear: '12-2026',
        createdAt: '2026-12-19T10:00:00.000Z',
        customValues: {},
      },
      {
        id: 'late-1',
        contractor: 'الخريف',
        reportType: 'تسرب عداد',
        location: 'حائل',
        workOrder: '00009999999999',
        operationDate: '19-12-2026',
        operationStartTime: '11:00',
        whatsappReceivedTime: '',
        assignmentDate: '19-12-2026',
        assignmentTime: '11:30',
        reportIssue: '',
        assignmentDelayMinutes: 30,
        assignmentIssue: 'تأخر النظام',
        beforeImageDataUrl: '',
        beforeImageName: '',
        afterImageDataUrl: '',
        afterImageName: '',
        monthYear: '12-2026',
        createdAt: '2026-12-19T11:00:00.000Z',
        customValues: {},
      },
    ],
    [],
    {
      mode: 'all_single_sheet',
      maxDelayThreshold: 20,
      // Move workOrder & operationDate away from column 5; put التسجيل&للاسناد in column 5!
      columnOrder: [
        'م',
        'المقاول',
        'الموقع',
        'نوع البلاغ',
        'التسجيل&للاسناد',
        'أمر العمل \\ العملية',
        'تاريخ العملية',
        'وقت بدء العملية',
        'تاريخ الإسناد',
        'وقت إسناد العملية',
      ],
      styleConfig: {
        ...DEFAULT_EXCEL_STYLE_CONFIG,
        showBannerRow: true,
        printTitle: 'تقرير مرن',
        includeExportDateInBanner: true,
        headerTextAlign: 'right',
        highlightOverdueRows: true,
        overdueRowColor: '#FECACA',
        includeSummaryRow: true,
        summaryLabel: 'الإجمالي المخصص',
      },
    }
  );

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  const ws = wb.worksheets[0];
  assert.ok(ws);

  // Banner contains export date stamp
  const bannerVal = String(ws.getRow(1).getCell(1).value ?? '');
  assert.ok(bannerVal.includes('تقرير مرن'));
  assert.ok(bannerVal.includes('تاريخ التصدير:'));

  // Header alignment applied independently
  assert.equal(ws.getRow(2).getCell(2).alignment?.horizontal, 'right');

  // Column 5 (التسجيل&للاسناد) MUST NOT be forced to '@' text format!
  assert.notEqual(ws.getRow(3).getCell(5).numFmt, '@');
  // Reordered workOrder (col 6) and operationDate (col 7) MUST preserve '@' text format!
  assert.equal(ws.getRow(3).getCell(6).numFmt, '@');
  assert.equal(ws.getRow(3).getCell(7).numFmt, '@');

  // Row 3 (10m <= 20m threshold) is NOT highlighted as overdue; Row 4 (30m > 20m) IS highlighted
  assert.notEqual((ws.getRow(3).getCell(2).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb, 'FFFECACA');
  assert.equal((ws.getRow(4).getCell(2).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb, 'FFFECACA');

  // Delay formula values remain accurate
  assert.equal((ws.getRow(3).getCell(5).value as { result?: number }).result, 10);
  assert.equal((ws.getRow(4).getCell(5).value as { result?: number }).result, 30);

  // Summary row uses custom label and overdue count
  assert.equal(String(ws.getRow(5).getCell(1).value), 'الإجمالي المخصص');
  assert.equal(String(ws.getRow(5).getCell(3).value), 'متأخرة: 1');
  assert.equal(String(ws.getRow(5).getCell(5).value), 'متوسط: 20 د');
});

