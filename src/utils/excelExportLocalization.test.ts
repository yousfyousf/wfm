import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { exportReportsToExcelBlob, formatExcelMonthLabel, localizeDailyPumpingHeader } from './excelExport';
import type { ReportRecord } from './reportLogic';

function report(id: string, assignmentDate: string): ReportRecord {
  return {
    id,
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
    location: 'حائل',
    workOrder: `WO-${id}`,
    operationDate: assignmentDate,
    operationStartTime: '08:00',
    whatsappReceivedTime: '08:01',
    assignmentDate,
    assignmentTime: '08:10',
    reportIssue: 'محتوى المستخدم كما هو',
    assignmentDelayMinutes: 10,
    assignmentIssue: 'تأخر الإسناد',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: `${assignmentDate}T08:10:00.000Z`,
  } as ReportRecord;
}

async function readWorkbook(reports: ReportRecord[], language: 'ar' | 'en', extraOptions: object = {}) {
  const blob = await exportReportsToExcelBlob(reports, [], {
    mode: 'all_single_sheet',
    language,
    ...extraOptions,
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  return workbook;
}

function valuesFromRow(row: ExcelJS.Row): unknown[] {
  return Array.from({ length: row.cellCount }, (_, index) => row.getCell(index + 1).value);
}

test('report XLSX fixed headers and workbook direction follow Arabic and English export language', async () => {
  const input = [report('later', '02-12-2026'), report('earlier', '01-12-2026')];
  const arabic = await readWorkbook(input, 'ar');
  const arabicSheet = arabic.worksheets[0];
  assert.equal(arabicSheet.name, 'جميع البلاغات');
  assert.equal(arabicSheet.views[0]?.rightToLeft, true);
  assert.deepEqual(valuesFromRow(arabicSheet.getRow(1)), [
    'م',
    'المقاول',
    'نوع البلاغ',
    'الموقع',
    'أمر العمل \\ العملية',
    'تاريخ العملية',
    'وقت بدء العملية',
    'وقت الاستلام بالواتساب',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
    'مشكلة البلاغ',
    'التسجيل&للاسناد',
    'مشكلة الإسناد',
    'صورة قبل',
    'صورة بعد',
  ]);
  assert.deepEqual(
    [arabicSheet.getRow(2).getCell(5).value, arabicSheet.getRow(3).getCell(5).value],
    ['WO-earlier', 'WO-later']
  );
  assert.equal(arabicSheet.getRow(2).getCell(11).value, 'محتوى المستخدم كما هو');

  const fallbackBlob = await exportReportsToExcelBlob(input, [], { mode: 'all_single_sheet' });
  const fallbackWorkbook = new ExcelJS.Workbook();
  await fallbackWorkbook.xlsx.load(await fallbackBlob.arrayBuffer());
  assert.equal(fallbackWorkbook.worksheets[0].name, 'جميع البلاغات');
  assert.equal(fallbackWorkbook.worksheets[0].views[0]?.rightToLeft, true);

  const english = await readWorkbook(input, 'en');
  const englishSheet = english.worksheets[0];
  assert.equal(englishSheet.name, 'All Reports');
  assert.equal(englishSheet.views[0]?.rightToLeft, false);
  assert.deepEqual(valuesFromRow(englishSheet.getRow(1)), [
    '#',
    'Contractor',
    'Report Type',
    'Location',
    'Work Order',
    'Operation Date',
    'Operation Start Time',
    'WhatsApp Received Time',
    'Assignment Date',
    'Assignment Time',
    'Report Issue',
    'Assignment Delay (minutes)',
    'Assignment Issue',
    'Before Photo',
    'After Photo',
  ]);
  assert.deepEqual(
    [englishSheet.getRow(2).getCell(5).value, englishSheet.getRow(3).getCell(5).value],
    ['WO-earlier', 'WO-later']
  );
  assert.equal(englishSheet.getRow(2).getCell(11).value, 'محتوى المستخدم كما هو');
});

test('summary headers localize while explicit user column titles remain unchanged', async () => {
  const arSummary = await exportReportsToExcelBlob([report('one', '01-12-2026')], [], {
    mode: 'all_single_sheet',
    exportFormat: 'summary',
    language: 'ar',
  });
  const arSummaryWorkbook = new ExcelJS.Workbook();
  await arSummaryWorkbook.xlsx.load(await arSummary.arrayBuffer());
  assert.deepEqual(valuesFromRow(arSummaryWorkbook.worksheets[0].getRow(1)), [
    'م',
    'المقاول',
    'الموقع',
    'أمر العمل',
    'تاريخ العملية',
    'وقت بدء العملية',
    'وقت الاستلام بالواتس اب',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
  ]);

  const enSummary = await exportReportsToExcelBlob([report('one', '01-12-2026')], [], {
    mode: 'all_single_sheet',
    exportFormat: 'summary',
    language: 'en',
  });
  const summaryWorkbook = new ExcelJS.Workbook();
  await summaryWorkbook.xlsx.load(await enSummary.arrayBuffer());
  assert.deepEqual(valuesFromRow(summaryWorkbook.worksheets[0].getRow(1)), [
    '#',
    'Contractor',
    'Location',
    'Work Order',
    'Operation Date',
    'Operation Start Time',
    'WhatsApp Received Time',
    'Assignment Date',
    'Assignment Time',
  ]);

  const localizedWithCustomName = await readWorkbook([report('one', '01-12-2026')], 'en', {
    columnTitles: { المقاول: 'My contractor label' },
  });
  assert.equal(localizedWithCustomName.worksheets[0].getRow(1).getCell(2).value, 'My contractor label');
});

test('English week worksheet titles translate fixed labels without changing workbook grouping', async () => {
  const blob = await exportReportsToExcelBlob([report('week', '07-12-2026')], [], {
    mode: 'by_week',
    language: 'en',
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  assert.match(workbook.worksheets[0].name, /^Week .+ to .+$/);
  assert.equal(workbook.worksheets[0].getRow(2).getCell(5).value, 'WO-week');
});

test('flowmeter Excel-owned month and daily pumping labels follow language without translating data', async () => {
  assert.equal(formatExcelMonthLabel('12-2026', 'ar'), 'ديسمبر 2026');
  assert.equal(formatExcelMonthLabel('12-2026', 'en'), 'December 2026');
  assert.equal(localizeDailyPumpingHeader('قبل', 'en'), 'Before');
  assert.equal(localizeDailyPumpingHeader('صورة الفلوميتر', 'en'), 'Flowmeter photo');
  assert.equal(localizeDailyPumpingHeader('قبل', 'ar'), 'قبل');

  const workbook = await readWorkbook([report('flowmeter', '01-12-2026')], 'en', {
    programName: 'Daily pumping flowmeter',
    selectedMonth: '12-2026',
    flowmeterLocations: ['حائل'],
  });
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.views[0]?.rightToLeft, false);
  assert.equal(sheet.getRow(1).getCell(1).value, 'CITY');
  assert.equal(sheet.getRow(1).getCell(2).value, 'City / village name');
  assert.equal(sheet.getRow(2).getCell(1).value, '(Optional)');
  assert.equal(sheet.getRow(2).getCell(3).value, 'Before');
  assert.equal(sheet.getRow(2).getCell(4).value, 'After');
  assert.equal(sheet.getRow(2).getCell(5).value, 'Quantity');
  assert.equal(sheet.getRow(2).getCell(6).value, 'Flowmeter photo');
  assert.equal(sheet.getRow(1).getCell(sheet.getRow(1).cellCount).value, 'December 2026');
  assert.equal(sheet.getRow(3).getCell(2).value, 'حائل');
});

test('general flowmeter XLSX headers localize in both directions while keeping location values unchanged', async () => {
  const input = [report('general-flowmeter', '01-12-2026')];
  const english = await readWorkbook(input, 'en', {
    programName: 'Monthly Flowmeter',
    selectedMonth: '12-2026',
    flowmeterLocations: ['حائل'],
  });
  const englishSheet = english.worksheets[0];
  assert.equal(englishSheet.views[0]?.rightToLeft, false);
  assert.deepEqual(
    [
      englishSheet.getRow(2).getCell(2).value,
      englishSheet.getRow(2).getCell(3).value,
      englishSheet.getRow(2).getCell(4).value,
    ],
    ['Flowmeter photo', 'Flowmeter reading', 'Consumed quantity']
  );
  assert.equal(englishSheet.getRow(3).getCell(1).value, 'حائل');
  assert.equal(englishSheet.getRow(1).getCell(5).value, 'December 2026');

  const arabic = await readWorkbook(input, 'ar', {
    programName: 'Monthly Flowmeter',
    selectedMonth: '12-2026',
    flowmeterLocations: ['حائل'],
  });
  const arabicSheet = arabic.worksheets[0];
  assert.equal(arabicSheet.views[0]?.rightToLeft, true);
  assert.deepEqual(
    [
      arabicSheet.getRow(2).getCell(2).value,
      arabicSheet.getRow(2).getCell(3).value,
      arabicSheet.getRow(2).getCell(4).value,
    ],
    ['صوره الفولمياتر', 'قرائة الفلومياتر', 'الكمية المستهلكه']
  );
  assert.equal(arabicSheet.getRow(3).getCell(1).value, 'حائل');
  assert.equal(arabicSheet.getRow(1).getCell(5).value, 'ديسمبر 2026');
});

test('workbook creator fallback follows export language while preserving an explicit program name', async () => {
  const reports = [report('creator', '01-12-2026')];
  const arabic = await readWorkbook(reports, 'ar');
  const english = await readWorkbook(reports, 'en');
  assert.equal(arabic.creator, 'نظام المتابعة');
  assert.equal(english.creator, 'WFM Follow-up System');

  const customArabic = await readWorkbook(reports, 'ar', { programName: 'برنامج خاص' });
  const customEnglish = await readWorkbook(reports, 'en', { programName: 'Custom WFM Name' });
  assert.equal(customArabic.creator, 'برنامج خاص');
  assert.equal(customEnglish.creator, 'Custom WFM Name');
});
