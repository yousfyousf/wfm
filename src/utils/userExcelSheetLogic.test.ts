import test from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_SHEET_LOW_SPEC_PAGE_SIZE,
  USER_SHEET_STANDARD_PAGE_SIZE,
  collectReportAttachments,
  extractUserWorkspaceSheets,
  filterAndSortUserSheetRows,
  getCellDisplayValueForReport,
  getExcelColumnLetterLabel,
  paginateUserSheetRows,
  resolveUserSheetColumns,
} from './userExcelSheetLogic';
import type { ReportRecord } from './reportLogic';

const SAMPLE_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const makeRow = (idx: number, overrides: Partial<ReportRecord> = {}): ReportRecord => ({
  id: `row-${idx}`,
  contractor: idx % 2 === 0 ? 'الخريف' : 'الأصيل',
  reportType: 'تسرب عداد',
  location: idx % 2 === 0 ? 'حائل' : 'الشملي',
  workOrder: `15027062010${String(idx).padStart(3, '0')}`,
  operationDate: `0${(idx % 8) + 1}-12-2026`.slice(-10),
  operationStartTime: '08:00',
  whatsappReceivedTime: '',
  assignmentDate: `0${(idx % 8) + 1}-12-2026`.slice(-10),
  assignmentTime: '08:20',
  reportIssue: '',
  assignmentDelayMinutes: idx % 3 === 0 ? 25 : 8,
  assignmentIssue: idx % 3 === 0 ? 'تأخير ميداني' : '',
  beforeImageDataUrl: idx === 1 ? SAMPLE_PNG : '',
  beforeImageName: idx === 1 ? 'صورة قبل' : '',
  afterImageDataUrl: '',
  afterImageName: '',
  customValues: idx === 1 ? { col_note: 'قيمة مخصصة', col_img: SAMPLE_PNG } : {},
  monthYear: idx % 2 === 0 ? '12-2026' : '11-2026',
  createdAt: `2026-12-0${(idx % 8) + 1}T08:00:00.000Z`,
  ...overrides,
});

test('generates Excel column letters A..Z..AA and builds main + template sheets with attachment columns', () => {
  assert.equal(getExcelColumnLetterLabel(0), 'A');
  assert.equal(getExcelColumnLetterLabel(25), 'Z');
  assert.equal(getExcelColumnLetterLabel(26), 'AA');

  const r1 = makeRow(1);
  const sheets = extractUserWorkspaceSheets({
    userKey: 'u-1',
    operatorName: 'م. أحمد',
    operatorPhone: '0551234567',
    programName: 'بلاغات منطقة حائل',
    reports: [r1],
    customColumns: [{ id: 'col_note', name: 'ملاحظة فنية' }],
    customTemplates: [{ id: 'tpl_pump', name: 'كميات الضخ' }],
    templateSchemas: {
      tpl_pump: { customColumns: [{ id: 'pump_m3', name: 'الكمية م3' }] },
    },
    templateReports: {
      tpl_pump: [makeRow(2, { customValues: { pump_m3: '140' } })],
    },
  });

  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].title, 'بلاغات منطقة حائل');
  assert.equal(sheets[1].title, 'كميات الضخ');

  const cols = resolveUserSheetColumns(sheets[0]);
  assert.equal(cols[0].colLetter, 'A');
  assert.ok(cols.some((c) => c.key === 'col_note' && c.title === 'ملاحظة فنية'));
  assert.ok(cols.some((c) => c.key === 'col_img' && c.customType === 'image'));
  assert.equal(cols[cols.length - 1].key, '__attachments__');

  const attachments = collectReportAttachments(r1, [
    { id: 'col_img', name: 'صورة العداد', type: 'image' },
  ]);
  assert.equal(attachments.length, 2);
  assert.equal(attachments[1].label, 'صورة العداد');
});

test('filters by query/month/delay/attachments, sorts chronologically/numerically, and enforces Low-Spec 50 rows/page pagination', () => {
  const rows = Array.from({ length: 75 }, (_, i) => makeRow(i + 1));

  const delayed = filterAndSortUserSheetRows(rows, {
    delayFilter: 'delayed',
    delayThreshold: 15,
  });
  assert.ok(delayed.every((r) => r.assignmentDelayMinutes > 15));

  const withAttachments = filterAndSortUserSheetRows(rows, {
    delayFilter: 'with_attachments',
  });
  assert.equal(withAttachments.length, 1);
  assert.equal(withAttachments[0].id, 'row-1');

  const sortedDesc = filterAndSortUserSheetRows(rows.slice(0, 6), {
    sortKey: 'التسجيل&للاسناد',
    sortDirection: 'desc',
  });
  assert.ok(sortedDesc[0].assignmentDelayMinutes >= sortedDesc[sortedDesc.length - 1].assignmentDelayMinutes);

  const lowSpecPage = paginateUserSheetRows(rows, 1, true, 15);
  assert.equal(lowSpecPage.pageSize, USER_SHEET_LOW_SPEC_PAGE_SIZE);
  assert.equal(lowSpecPage.visibleRows.length, 50);
  assert.equal(lowSpecPage.totalPages, 2);

  const standardPage = paginateUserSheetRows(rows, 1, false, 15);
  assert.equal(standardPage.pageSize, USER_SHEET_STANDARD_PAGE_SIZE);
  assert.equal(standardPage.visibleRows.length, 75);
  assert.equal(standardPage.totalPages, 1);
});

test('ordinary filtering skips attachment scans and attachment sorting scans each row once', () => {
  let reads = 0;
  const rows = Array.from({ length: 30 }, (_, i) => {
    const row = makeRow(i + 1);
    const image = i % 2 ? SAMPLE_PNG : '';
    Object.defineProperty(row, 'beforeImageDataUrl', {
      get: () => { reads += 1; return image; },
      enumerable: true,
    });
    return row;
  });

  assert.equal(filterAndSortUserSheetRows(rows, { delayFilter: 'all' }).length, 30);
  assert.equal(reads, 0);
  const sorted = filterAndSortUserSheetRows(rows, {
    delayFilter: 'with_attachments',
    sortKey: '__attachments__',
    sortDirection: 'desc',
  });
  assert.equal(sorted.length, 16); // the first fixture also has a custom image
  assert.equal(sorted[0].id, 'row-1');
  assert.equal(reads, 75); // two reads per empty image, three per present image
});

test('English mode localizes built-in sheet/column titles and cell units, keys unchanged', () => {
  const r1 = makeRow(1, { beforeImageName: '', assignmentDelayMinutes: 25 });
  const sheetsEn = extractUserWorkspaceSheets(
    { userKey: 'u-en', operatorName: 'Op', reports: [r1] },
    true
  );
  assert.equal(sheetsEn[0].title, 'Main Reports');

  const colsEn = resolveUserSheetColumns(sheetsEn[0], true);
  assert.equal(colsEn[0].key, 'م');
  assert.equal(colsEn[0].title, '#');
  assert.ok(colsEn.some((c) => c.key === 'المقاول' && c.title === 'Contractor'));
  assert.equal(colsEn[colsEn.length - 1].title, 'Attachments & Photos');

  // Arabic mode keeps the original titles.
  const colsAr = resolveUserSheetColumns(sheetsEn[0]);
  assert.ok(colsAr.some((c) => c.key === 'المقاول' && c.title === 'المقاول'));

  assert.equal(getCellDisplayValueForReport(r1, 'التسجيل&للاسناد', 1, true), '25 min');
  assert.equal(getCellDisplayValueForReport(r1, 'التسجيل&للاسناد', 1), '25 د');
  assert.equal(collectReportAttachments(r1, [], true)[0].label, 'Before Photo');
});
