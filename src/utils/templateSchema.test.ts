import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  buildPortableTemplateJson,
  parseAndValidateTemplateJson,
  extractTemplateFromSpreadsheetBuffer,
  toApplicableSharedTemplate,
  savePreviousTemplateSnapshot,
  loadPreviousTemplateSnapshot,
  clearPreviousTemplateSnapshot,
  parseSmartTemplateFromText,
  EXPORTED_TEMPLATE_SCHEMA_VERSION,
} from './templateSchema';
import { DEFAULT_EXCEL_STYLE_CONFIG } from './excelStyleConfig';
import { DEFAULT_ANALYTICS_PANELS } from './analyticsConfig';

test('portable JSON export/import round-trips template settings and strips operational/personal data', () => {
  const maliciousPayload = {
    name: 'قالب متابعة الآبار',
    description: 'هيكل مخصص لضخ المياه فقط',
    category: 'pumping' as const,
    programName: 'نظام مراقبة كميات الضخ',
    columnTitles: {
      المقاول: 'المحطة',
      'أمر العمل \\ العملية': 'رقم العداد',
      bio: 'MUST_BE_STRIPPED',
      operatorPhone: '0550000000',
    },
    customColumns: [
      { id: 'c_qty', name: 'كمية الضخ (م3)', type: 'number' as const },
      { id: 'c_img', name: 'صورة العداد', type: 'image' as const },
    ],
    excelStyle: {
      ...DEFAULT_EXCEL_STYLE_CONFIG,
      presetId: 'zebra' as const,
      headerColor: '#0F766E',
      includeSummaryRow: true,
    },
    analyticsPanels: DEFAULT_ANALYTICS_PANELS.map((p, idx) => ({
      ...p,
      visible: idx !== 1,
    })),
    // Forbidden personal / operational payloads
    reports: [{ id: 'R-999', workOrder: 'SECRET' }],
    bio: 'my personal bio',
    avatarDataUrl: 'data:image/png;base64,ABC',
    posts: [{ id: 'p1', text: 'leak' }],
    chatMessages: [{ id: 'm1', text: 'private chat' }],
  };

  const jsonStr = buildPortableTemplateJson(maliciousPayload);
  const parsedRaw = JSON.parse(jsonStr) as Record<string, unknown>;

  assert.equal(parsedRaw.schemaVersion, EXPORTED_TEMPLATE_SCHEMA_VERSION);
  assert.equal(parsedRaw.reports, undefined);
  assert.equal(parsedRaw.bio, undefined);
  assert.equal(parsedRaw.avatarDataUrl, undefined);
  assert.equal(parsedRaw.posts, undefined);
  assert.equal(parsedRaw.chatMessages, undefined);

  // Inject forbidden keys into serialized JSON string to verify strict import stripping
  const tamperedJson = JSON.stringify({
    ...parsedRaw,
    reports: [{ id: 'leak-1' }],
    bio: 'secret bio',
    operatorPhone: '0559999999',
  });

  const outcome = parseAndValidateTemplateJson(tamperedJson, 'ar');
  assert.equal(outcome.ok, true);
  assert.ok(outcome.template);
  assert.equal(outcome.template!.programName, 'نظام مراقبة كميات الضخ');
  assert.equal(outcome.template!.columnTitles['المقاول'], 'المحطة');
  assert.equal(outcome.template!.columnTitles['bio'], undefined);
  assert.equal(outcome.template!.columnTitles['operatorPhone'], undefined);
  assert.equal(outcome.template!.customColumns.length, 2);
  assert.equal(outcome.template!.excelStyle?.headerColor, '#0F766E');
  assert.equal((outcome.template! as unknown as Record<string, unknown>).reports, undefined);
  assert.equal((outcome.template! as unknown as Record<string, unknown>).bio, undefined);

  const shared = toApplicableSharedTemplate(outcome.template!);
  assert.equal(shared.programName, 'نظام مراقبة كميات الضخ');
  assert.equal(shared.isActive, true);
});

test('parseAndValidateTemplateJson rejects corrupt JSON, empty files, unsupported versions, and non-template payloads', () => {
  const empty = parseAndValidateTemplateJson('   ', 'ar');
  assert.equal(empty.ok, false);
  assert.ok(empty.error);

  const broken = parseAndValidateTemplateJson('{ "programName": ', 'en');
  assert.equal(broken.ok, false);
  assert.ok(broken.error?.includes('JSON'));

  const badVersion = parseAndValidateTemplateJson(
    JSON.stringify({ schemaVersion: 'unknown-v99', programName: 'X' }),
    'en'
  );
  assert.equal(badVersion.ok, false);

  const nonTemplate = parseAndValidateTemplateJson(
    JSON.stringify({ reports: [{ id: '1' }], user: 'someone' }),
    'ar'
  );
  assert.equal(nonTemplate.ok, false);
});

test('extractTemplateFromSpreadsheetBuffer extracts schema from XLSX and CSV headers without reading operational rows', async () => {
  // 1. Real ExcelJS workbook with data rows that MUST NOT enter the extracted template
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('خطة الضخ اليومية');
  ws.addRow([
    'م',
    'المحطة',
    'أمر العمل',
    'تاريخ بدء البلاغ',
    'كمية الضخ',
    'عدد الساعات',
    'صورة الفحص',
    'وقت القراءة',
    'ملاحظة المهندس',
  ]);
  ws.addRow([1, 'محطة 4', 'WO-SECRET-99', '2026-12-01', 420, 8, 'IMG_1', '10:30', 'بيانات تشغيلية خاصة']);

  const xlsxBuf = await wb.xlsx.writeBuffer();
  const xlsxOutcome = await extractTemplateFromSpreadsheetBuffer(
    xlsxBuf as ArrayBuffer,
    'تقرير_الضخ_اليومي.xlsx',
    { lang: 'ar' }
  );

  assert.equal(xlsxOutcome.ok, true);
  assert.ok(xlsxOutcome.template);
  // Sequence "#" / "م" and fixed timestamp "تاريخ بدء البلاغ" should not leak into customColumns
  assert.equal(xlsxOutcome.template!.columnTitles['المقاول'], 'المحطة');
  assert.equal(xlsxOutcome.template!.columnTitles['أمر العمل \\ العملية'], 'أمر العمل');
  assert.equal(xlsxOutcome.template!.columnTitles['مشكلة البلاغ'], 'كمية الضخ');

  const hoursCol = xlsxOutcome.template!.customColumns.find((c) => c.name === 'عدد الساعات');
  const imgCol = xlsxOutcome.template!.customColumns.find((c) => c.name === 'صورة الفحص');
  const timeCol = xlsxOutcome.template!.customColumns.find((c) => c.name === 'وقت القراءة');
  const noteCol = xlsxOutcome.template!.customColumns.find((c) => c.name === 'ملاحظة المهندس');

  assert.equal(hoursCol?.type, 'number');
  assert.equal(imgCol?.type, 'image');
  assert.equal(timeCol?.type, 'time');
  assert.equal(noteCol?.type, 'text');

  // Ensure row operational values are strictly excluded from serialized template JSON
  const serialized = JSON.stringify(xlsxOutcome.template);
  assert.equal(serialized.includes('WO-SECRET-99'), false);
  assert.equal(serialized.includes('بيانات تشغيلية خاصة'), false);

  // 2. UTF-8 BOM semicolon CSV test
  const csvText = '\uFEFF#;Station;Work Order;Level Measurement;Inspection Date;Notes\n1;Site-A;WO-11;2.4;2026-12-05;ROW_DATA';
  const csvBytes = new TextEncoder().encode(csvText);
  const csvOutcome = await extractTemplateFromSpreadsheetBuffer(csvBytes, 'level_check.csv', {
    lang: 'en',
  });
  assert.equal(csvOutcome.ok, true);
  assert.equal(csvOutcome.summary?.sourceFormat, 'csv');
  assert.equal(csvOutcome.template?.columnTitles['المقاول'], 'Station');
  const levelCol = csvOutcome.template?.customColumns.find((c) => c.name === 'Level Measurement');
  const dateCol = csvOutcome.template?.customColumns.find((c) => c.name === 'Inspection Date');
  assert.equal(levelCol?.type, 'number');
  assert.equal(dateCol?.type, 'date');
  assert.equal(JSON.stringify(csvOutcome.template).includes('ROW_DATA'), false);
});

test('template rollback snapshot saves, restores, and clears cleanly', () => {
  clearPreviousTemplateSnapshot();
  assert.equal(loadPreviousTemplateSnapshot(), null);

  savePreviousTemplateSnapshot({
    appliedTemplateName: 'قالب جديد',
    programName: 'نظام متابعة البلاغات',
    columnTitles: { المقاول: 'المقاول الأساسي' },
    customColumns: [{ id: 'old_col', name: 'حقل قديم', type: 'text' }],
    excelStyle: DEFAULT_EXCEL_STYLE_CONFIG,
    analyticsPanels: DEFAULT_ANALYTICS_PANELS,
  });

  const loaded = loadPreviousTemplateSnapshot();
  assert.ok(loaded);
  assert.equal(loaded!.programName, 'نظام متابعة البلاغات');
  assert.equal(loaded!.customColumns[0].id, 'old_col');

  clearPreviousTemplateSnapshot();
  assert.equal(loadPreviousTemplateSnapshot(), null);
});

import { normalizeAndEnsureTemplateCompatibility } from './templateSchema';
import {
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
} from './flowmeterLogic';

test('normalizeAndEnsureTemplateCompatibility preserves editable fields and maps flowmeter spreadsheets cleanly', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('كمية المياه الموزعة بالغزالة');
  ws.addRow(['التاريخ', 'المدينة', 'قراءة العداد الحالية', 'صورة القراءة', 'ملاحظات']);
  ws.addRow(['01-12-2026', 'الغزالة', 1000, '', 'قراءة أولية']);
  const buf = await wb.xlsx.writeBuffer();

  const outcome = await extractTemplateFromSpreadsheetBuffer(
    buf as ArrayBuffer,
    'كمية_المياه_الموزعة_بالغزالة.xlsx',
    { lang: 'ar' }
  );
  assert.equal(outcome.ok, true);
  assert.ok(outcome.template);
  assert.equal(outcome.template!.category, 'pumping');
  assert.ok(
    outcome.template!.customColumns.some((c) => c.id === FLOWMETER_READING_CUSTOM_KEY && c.type === 'number')
  );
  assert.ok(
    outcome.template!.customColumns.some((c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY && c.type === 'image')
  );

  // Also test compatibility normalization directly on an incomplete partial object
  const normalized = normalizeAndEnsureTemplateCompatibility({
    name: 'قراءة الفولوميتر اليومي',
    customColumns: [
      { id: 'c1', name: 'عدد ساعات الضخ', type: 'text' },
      { id: 'c2', name: 'تاريخ الفحص', type: 'text' },
    ],
  });
  assert.equal(normalized.category, 'pumping');
  assert.ok(normalized.customColumns.some((c) => c.id === FLOWMETER_READING_CUSTOM_KEY));
  assert.equal(
    normalized.customColumns.find((c) => c.name === 'عدد ساعات الضخ')?.type,
    'number'
  );
  assert.equal(
    normalized.customColumns.find((c) => c.name === 'تاريخ الفحص')?.type,
    'date'
  );
  // Check Village/City matcher maps to الموقع and hides foreign complaints columns
  assert.equal(outcome.template!.columnTitles['الموقع'], 'المدينة');
  assert.ok(outcome.template!.hiddenColumns?.includes('المقاول'));
  assert.ok(outcome.template!.hiddenColumns?.includes('وقت الاستلام بالواتساب'));
  assert.ok(outcome.template!.hiddenColumns?.includes('صورة بعد'));
});

import { buildCustomTemplateFromScratch } from './templateSchema';
import { createSchemaFromTemplate } from './templateWorkspaceConfig';

test('buildCustomTemplateFromScratch and value-aware Excel extraction adapt schema cleanly without foreign complaints columns', async () => {
  // 1) Value-aware Excel column type inference (generic headers inferred from sample cell formats)
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('جدول صيانة الآبار');
  ws.addRow(['القرية', 'البند الأول', 'البند الثاني', 'البند الثالث']);
  ws.addRow(['الودي', '05-12-2026', '08:30', 750]);
  ws.addRow(['الغزالة', '06-12-2026', '09:15', 810]);
  const buf = await wb.xlsx.writeBuffer();

  const extracted = await extractTemplateFromSpreadsheetBuffer(buf as ArrayBuffer, 'maintenance.xlsx', {
    lang: 'ar',
  });
  assert.equal(extracted.ok, true);
  assert.equal(extracted.template!.columnTitles['الموقع'], 'القرية');
  assert.equal(extracted.template!.customColumns.find((c) => c.name === 'البند الأول')?.type, 'date');
  assert.equal(extracted.template!.customColumns.find((c) => c.name === 'البند الثاني')?.type, 'time');
  assert.equal(extracted.template!.customColumns.find((c) => c.name === 'البند الثالث')?.type, 'number');
  // Foreign complaints columns are automatically hidden
  assert.ok(extracted.template!.hiddenColumns?.includes('المقاول'));
  assert.ok(extracted.template!.hiddenColumns?.includes('نوع البلاغ'));
  // Cell values must not leak into template JSON
  assert.equal(JSON.stringify(extracted.template).includes('الودي'), false);

  // 2) Create template from scratch (Flowmeter mode)
  const scratchFlowmeter = buildCustomTemplateFromScratch({
    name: 'متابعة عدادات الحائط',
    mode: 'flowmeter',
    columns: [
      { name: 'القرية', role: 'location' },
      { name: 'تاريخ القراءة', role: 'date', type: 'date' },
      { name: 'قراءة الفولوميتر', role: 'meter_reading', type: 'number' },
      { name: 'صورة القراءة', role: 'meter_photo', type: 'image' },
      { name: 'ملاحظات التشغيل', role: 'custom', type: 'text' },
    ],
  });
  assert.equal(scratchFlowmeter.category, 'pumping');
  assert.equal(scratchFlowmeter.columnTitles['الموقع'], 'القرية');
  assert.ok(scratchFlowmeter.customColumns.some((c) => c.id === FLOWMETER_READING_CUSTOM_KEY));
  assert.ok(scratchFlowmeter.customColumns.some((c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY));
  assert.ok(scratchFlowmeter.hiddenColumns?.includes('المقاول'));
  assert.ok(scratchFlowmeter.hiddenColumns?.includes('وقت الاستلام بالواتساب'));

  // Workspace schema inherits hiddenColumns cleanly
  const workspaceSchema = createSchemaFromTemplate(
    'tpl_hait',
    toApplicableSharedTemplate(scratchFlowmeter)
  );
  assert.ok(workspaceSchema.hiddenColumns.includes('المقاول'));
  assert.equal(workspaceSchema.hiddenColumns.includes('الموقع'), false);
});

test('parseSmartTemplateFromText parses natural schema text with type hints and hides unrelated complaints fields', () => {
  const outcome = parseSmartTemplateFromText(
    'اسم القالب: فحص المحولات الكهربائية\nالأعمدة: التاريخ، الموقع، رقم المحول (رقم)، صورة الفحص (صورة)، ملاحظات'
  );
  assert.equal(outcome.ok, true);
  assert.ok(outcome.template);
  assert.equal(outcome.template!.name, 'فحص المحولات الكهربائية');
  assert.equal(outcome.template!.category, 'custom');
  assert.equal(outcome.template!.columnTitles['الموقع'], 'الموقع');
  assert.equal(outcome.template!.columnTitles['تاريخ العملية'], 'التاريخ');

  const transformerNum = outcome.template!.customColumns.find((c) => c.name === 'رقم المحول');
  const inspectImg = outcome.template!.customColumns.find((c) => c.name === 'صورة الفحص');
  const notesCol = outcome.template!.customColumns.find((c) => c.name === 'ملاحظات');
  assert.equal(transformerNum?.type, 'number');
  assert.equal(inspectImg?.type, 'image');
  assert.equal(notesCol?.type, 'text');
  assert.ok(outcome.template!.hiddenColumns?.includes('المقاول'));
  assert.ok(outcome.template!.hiddenColumns?.includes('نوع البلاغ'));
});

test('extractTemplateFromSpreadsheetBuffer handles Gazala 2-row merged matrix headers and Arabic spelling variants cleanly', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('كمية المياه الموزعة بالغزالة');
  ws.addRow(['اسم المدينة/ قرية', '2026-12-01', '', '', '2026-12-02', '', '', 'شهر ديسمبر']);
  ws.addRow(['', 'صوره الفولمياتر', 'قرائة الفلومياتر', 'الكمية المستهلكه', 'صوره الفولمياتر', 'قرائة الفلومياتر', 'الكمية المستهلكه', 'TOTAL']);
  ws.mergeCells('A1:A2');
  ws.mergeCells('B1:D1');
  ws.mergeCells('E1:G1');
  ws.addRow(['الغزالة المخطط الشمالي', '', 1000, 0, '', 1250, 250, 250]);

  const buf = await wb.xlsx.writeBuffer();
  const outcome = await extractTemplateFromSpreadsheetBuffer(buf as ArrayBuffer, 'gazala_matrix.xlsx', {
    lang: 'ar',
  });
  assert.equal(outcome.ok, true);
  assert.ok(outcome.template);
  assert.equal(outcome.template!.category, 'pumping');
  assert.equal(outcome.template!.columnTitles['الموقع'], 'اسم المدينة/ قرية');
  assert.equal(
    outcome.template!.customColumns.filter((c) => c.id === FLOWMETER_READING_CUSTOM_KEY).length,
    1
  );
  assert.equal(
    outcome.template!.customColumns.filter((c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY).length,
    1
  );
  // Calculated الكمية المستهلكه and TOTAL must NOT become duplicate manual custom columns
  assert.equal(
    outcome.template!.customColumns.some((c) => c.name.includes('المستهلكه') || c.name === 'TOTAL'),
    false
  );
});

test('parseSmartTemplateFromText parses fenced JSON with preamble and does not convert JSON keys or comments to columns', () => {
  const fencedText = `
فيما يلي كود القالب المعتمد:
\`\`\`json
{
  "name": "كمية المياه الموزعة بالغزالة",
  "programName": "كمية المياه الموزعة بالغزالة",
  "fixedFirstColumn": {
    "key": "cityOrVillage",
    "header": "اسم المدينة/ قرية",
    "locations": [
      "الغزالة المخطط الشمالي",
      "الغزالة الإسكان التنموي",
      "بزاخة FS"
    ]
  },
  "dateBlockSubColumns": [
    "صوره الفولمياتر",
    "قرائة الفلومياتر",
    "الكمية المستهلكه"
  ]
}
\`\`\`
مع الشكر والتقدير.
  `.trim();

  const outcome = parseSmartTemplateFromText(fencedText, { lang: 'ar' });
  assert.equal(outcome.ok, true);
  assert.ok(outcome.template);
  assert.equal(outcome.template!.name, 'كمية المياه الموزعة بالغزالة');
  assert.equal(outcome.template!.category, 'pumping');
  assert.equal(outcome.template!.columnTitles['الموقع'], 'اسم المدينة/ قرية');

  // Verify that neither dateBlockSubColumns nor fixedFirstColumn nor cityOrVillage became columns
  const colNames = outcome.template!.customColumns.map((c) => c.name);
  assert.equal(colNames.includes('dateBlockSubColumns'), false);
  assert.equal(colNames.includes('fixedFirstColumn'), false);
  assert.equal(colNames.includes('cityOrVillage'), false);
  assert.equal(colNames.includes('الكمية المستهلكه'), false);

  // Locations must NOT be custom columns
  assert.equal(colNames.includes('الغزالة المخطط الشمالي'), false);
  assert.equal(colNames.includes('الغزالة الإسكان التنموي'), false);
  assert.equal(colNames.includes('بزاخة FS'), false);

  // Reading & photo columns must exist
  assert.ok(colNames.some((n) => /قراءة|قرائة/i.test(n)));
  assert.ok(colNames.some((n) => /صورة|صوره/i.test(n)));

  // Locations must be preserved in sampleRows
  assert.ok(Array.isArray(outcome.template!.sampleRows));
  assert.ok(outcome.template!.sampleRows!.length >= 3);
});

test('parseSmartTemplateFromText ignores TypeScript code lines, interfaces, and village rows, preserving columns strictly as columns', () => {
  const tsText = `
export interface GazalaDateBlockSchema {
  date: string; // YYYY-MM-DD (يظهر في رأس الأعمدة الثلاثة)
  subColumns: [
    'صوره الفولمياتر',
    'قرائة الفلومياتر',
    'الكمية المستهلكه'
  ];
}

export const GAZALA_LOCATIONS: string[] = [
  'الغزالة المخطط الشمالي',
  'الغزالة الإسكان التنموي',
  'بزاخة FS',
  'الروضة FS'
];
  `.trim();

  const outcome = parseSmartTemplateFromText(tsText, { lang: 'ar', templateNameHint: 'كمية المياه الموزعة بالغزالة' });
  assert.equal(outcome.ok, true);
  assert.ok(outcome.template);

  const colNames = outcome.template!.customColumns.map((c) => c.name);
  assert.equal(colNames.includes('subColumns'), false);
  assert.equal(colNames.includes('GazalaDateBlockSchema'), false);
  assert.equal(colNames.includes('GAZALA_LOCATIONS'), false);

  // Village locations must NOT become columns
  assert.equal(colNames.includes('الغزالة المخطط الشمالي'), false);
  assert.equal(colNames.includes('الغزالة الإسكان التنموي'), false);
  assert.equal(colNames.includes('بزاخة FS'), false);
  assert.equal(colNames.includes('الروضة FS'), false);

  // Reading & photo columns must exist cleanly
  assert.ok(colNames.some((n) => /قراءة|قرائة/i.test(n)));
  assert.ok(colNames.some((n) => /صورة|صوره/i.test(n)));

  // Locations must be preserved in sampleRows
  assert.ok(Array.isArray(outcome.template!.sampleRows));
  assert.ok(outcome.template!.sampleRows!.length >= 4);
});

