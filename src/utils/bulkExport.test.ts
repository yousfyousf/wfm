import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { activityLogsToTabular, buildUtf8CsvBlob, createActivityLogsExcelBlob, escapeCsvCell } from './bulkExport';
import type { ActivityLogEntry } from './activityLog';

test('escapeCsvCell neutralizes CSV formula injection (= + - @ at cell start)', () => {
  assert.equal(escapeCsvCell('=2+5'), "'=2+5");
  assert.equal(escapeCsvCell('+2+5'), "'+2+5");
  assert.equal(escapeCsvCell('-2+5'), "'-2+5");
  assert.equal(escapeCsvCell('@SUM(A1:A9)'), "'@SUM(A1:A9)");
  assert.equal(escapeCsvCell('  =cmd'), "'  =cmd");
  assert.equal(escapeCsvCell('\t=cmd'), "'\t=cmd");
  // Ordinary values untouched; quoting still applied when needed.
  assert.equal(escapeCsvCell('تسرب عداد'), 'تسرب عداد');
  assert.equal(escapeCsvCell('a=b'), 'a=b');
  assert.equal(escapeCsvCell('=a,b'), `"'=a,b"`);
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsvCell(null), '');
  assert.equal(escapeCsvCell(42), '42');
});

test('buildUtf8CsvBlob neutralizes formula cells in headers and rows', async () => {
  const blob = buildUtf8CsvBlob(['=header', 'name'], [['@evil', 'ok']]);
  const text = await blob.text();
  assert.ok(text.includes("'=header"));
  assert.ok(text.includes("'@evil"));
  assert.ok(!/(^|,)=header/.test(text));
});

test('activity XLSX export translates fixed labels in English and preserves user-authored content', async () => {
  const entry: ActivityLogEntry = {
    id: 'activity-1',
    timestamp: '2026-12-21T10:00:00.000Z',
    displayDate: '21-12-2026',
    displayTime: '10:00:00',
    action: 'update',
    workOrder: 'WO-123',
    title: 'تعديل البلاغ (WO-123)',
    summary: 'ملخص حر كما أدخله المستخدم',
    changes: [
      { field: 'location', label: 'الموقع', oldValue: 'حائل', newValue: 'الودي' },
      { field: 'custom_neighborhood', label: 'اسم عمود خاص', oldValue: 'حي قديم', newValue: 'حي جديد' },
    ],
  };

  const tabular = activityLogsToTabular([entry], true);
  assert.equal(tabular.rows[0][2], 'Update report (WO-123)');
  assert.equal(tabular.rows[0][11], 'ملخص حر كما أدخله المستخدم');
  assert.equal(tabular.rows[0][12], 'Location: حائل -> الودي | اسم عمود خاص: حي قديم -> حي جديد');

  const blob = await createActivityLogsExcelBlob([entry], true);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.getRow(1).getCell(3).value, 'Title');
  assert.equal(sheet.getRow(2).getCell(3).value, 'Update report (WO-123)');
  assert.equal(sheet.getRow(2).getCell(12).value, 'ملخص حر كما أدخله المستخدم');
  assert.equal(sheet.getRow(2).getCell(13).value, 'Location: حائل -> الودي | اسم عمود خاص: حي قديم -> حي جديد');
  assert.equal(sheet.views[0]?.rightToLeft, false);
});
