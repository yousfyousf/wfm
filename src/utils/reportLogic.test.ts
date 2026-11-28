import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXCEL_COLUMNS,
  INITIAL_SEED_REPORTS,
  buildCalendarMonthGrid,
  buildMonthlyReportTypeChartData,
  buildSummaryBreakdown,
  calculateAssignmentMinutes,
  createCustomColumn,
  evaluateDraftAlert,
  evaluateReportAlerts,
  extractMonthYear,
  filterReports,
  getReportCompletionStatus,
  groupReportsByExportMode,
  groupReportsByMonth,
  removeCustomColumn,
  renameCustomColumn,
  validateReportDraft,
  type CustomColumn,
  type ReportDraft,
} from './reportLogic';

test('calculates rounded minutes between operation start and assignment', () => {
  assert.equal(
    calculateAssignmentMinutes('28-11-2026', '08:15', '28-11-2026', '08:47'),
    32
  );
  assert.equal(
    calculateAssignmentMinutes('28-11-2026', '23:45', '29-11-2026', '00:15'),
    30
  );
  assert.equal(
    calculateAssignmentMinutes('28-11-2026', 'bad', '28-11-2026', '08:47'),
    null
  );
});

test('validates 14-digit work order and optional whatsapp time', () => {
  const validDraft: ReportDraft = {
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
    location: 'حائل',
    workOrder: '15027062015550',
    operationDate: '28-11-2026',
    operationStartTime: '08:10',
    whatsappReceivedTime: '',
    assignmentDate: '28-11-2026',
    assignmentTime: '08:42',
    reportIssue: '',
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
  };
  assert.deepEqual(validateReportDraft(validDraft), []);

  const shortOrder = { ...validDraft, workOrder: '123456' };
  const errs = validateReportDraft(shortOrder);
  assert.equal(errs.length, 1);
  assert.match(errs[0], /14 خانة/);
});

test('filters by month and searches by work order or location', () => {
  const nov = filterReports(INITIAL_SEED_REPORTS, '11-2026', '');
  assert.equal(nov.length, 2);

  const byOrder = filterReports(INITIAL_SEED_REPORTS, '11-2026', '15027062015550');
  assert.equal(byOrder.length, 1);
  assert.equal(byOrder[0].location, 'حائل');

  const byLoc = filterReports(INITIAL_SEED_REPORTS, '11-2026', 'الشملي');
  assert.equal(byLoc.length, 1);
});

test('groups reports chronologically by month-year and matches 15 Excel columns', () => {
  assert.equal(EXCEL_COLUMNS.length, 15);
  assert.equal(extractMonthYear('28-11-2026'), '11-2026');
  const grouped = groupReportsByMonth(INITIAL_SEED_REPORTS);
  assert.deepEqual(Object.keys(grouped), ['11-2026', '12-2026']);
});

test('builds monthly chart counts per report type and breakdown by status or contractor', () => {
  const { data, reportTypes } = buildMonthlyReportTypeChartData(INITIAL_SEED_REPORTS);
  assert.equal(data.length, 2);
  assert.equal(data[0].monthYear, '11-2026');
  assert.equal(data[0]['تسرب عداد'], 1);
  assert.equal(data[0]['انقطاع مياه'], 1);
  assert.equal(data[1].monthYear, '12-2026');
  assert.equal(data[1]['تسرب شبكة المياه'], 1);
  assert.ok(reportTypes.includes('تسرب عداد'));

  const enriched = [
    {
      ...INITIAL_SEED_REPORTS[0],
      beforeImageDataUrl: 'data:image/png;base64,a',
      afterImageDataUrl: 'data:image/png;base64,b',
    },
    {
      ...INITIAL_SEED_REPORTS[1],
      beforeImageDataUrl: 'data:image/png;base64,a',
    },
    INITIAL_SEED_REPORTS[2],
  ];
  assert.equal(getReportCompletionStatus(enriched[0]), 'مكتمل التوثيق (قبل وبعد)');
  assert.equal(getReportCompletionStatus(enriched[1]), 'توثيق جزئي (صورة واحدة)');
  assert.equal(getReportCompletionStatus(enriched[2]), 'مسند بدون صور');

  const byContractor = buildSummaryBreakdown(enriched, 'contractor');
  assert.equal(byContractor[0].label, 'الخريف');
  assert.equal(byContractor[0].count, 3);
  assert.equal(byContractor[0].percentage, 100);

  const byStatusNov = buildSummaryBreakdown(enriched, 'status', '11-2026');
  assert.equal(byStatusNov.length, 2);
});

test('creates, renames, and removes custom columns with duplicate validation', () => {
  const existing: CustomColumn[] = [];
  const badEmpty = createCustomColumn('   ', existing);
  assert.ok(badEmpty.error);

  const created = createCustomColumn('اسم الفني', existing);
  assert.ok(created.column);
  const cols1 = [created.column!];

  const dup = createCustomColumn('اسم الفني', cols1);
  assert.ok(dup.error);

  const baseDup = createCustomColumn('الموقع', cols1);
  assert.ok(baseDup.error);

  const renamed = renameCustomColumn(created.column!.id, 'رقم الفني', cols1);
  assert.equal(renamed.error, undefined);
  assert.equal(renamed.columns[0].name, 'رقم الفني');

  const afterRemove = removeCustomColumn(created.column!.id, renamed.columns);
  assert.equal(afterRemove.length, 0);
});

test('evaluates exceeded assignment delay, approaching time, and month scoping alerts', () => {
  const settings = {
    alertsEnabled: true,
    maxDelayMinutesThreshold: 15,
    approachingMinutesWindow: 5,
  };

  const nowBeforeSeed = new Date(2026, 10, 20, 8, 0, 0);
  // Scoped only to 11-2026 -> ignores seed-3 (12-2026)
  const novAlerts = evaluateReportAlerts(
    INITIAL_SEED_REPORTS,
    settings,
    nowBeforeSeed,
    '11-2026'
  );
  assert.equal(novAlerts.length, 2);
  assert.ok(novAlerts.every((a) => a.workOrder !== '15027062015809'));
  assert.equal(novAlerts[0].severity, 'exceeded');

  // Test upcoming scheduled assignment time within 5 mins
  const upcomingReport = {
    ...INITIAL_SEED_REPORTS[1],
    id: 'upcoming-1',
    assignmentDelayMinutes: 5,
    assignmentDate: '28-11-2026',
    assignmentTime: '12:04',
  };
  const nowUpcoming = new Date(2026, 10, 28, 12, 0, 0);
  const upcomingAlerts = evaluateReportAlerts([upcomingReport], settings, nowUpcoming);
  assert.equal(upcomingAlerts.length, 1);
  assert.equal(upcomingAlerts[0].kind, 'approaching_time');

  // Disabled alerts returns empty
  assert.equal(
    evaluateReportAlerts(INITIAL_SEED_REPORTS, { ...settings, alertsEnabled: false }, nowBeforeSeed)
      .length,
    0
  );

  // Live draft alert check
  const draftExceeded = evaluateDraftAlert(
    {
      operationDate: '28-11-2026',
      operationStartTime: '08:00',
      assignmentDate: '28-11-2026',
      assignmentTime: '08:20',
    },
    settings,
    nowBeforeSeed
  );
  assert.equal(draftExceeded?.severity, 'exceeded');
});

test('builds 7-column calendar day grid for a given month', () => {
  const grid = buildCalendarMonthGrid(2026, 10); // November 2026
  assert.equal(grid.length % 7, 0);
  const inMonth = grid.filter((c) => c.inCurrentMonth);
  assert.equal(inMonth.length, 30);
  assert.equal(inMonth[0].dateStr, '01-11-2026');
  assert.equal(inMonth[29].dateStr, '30-11-2026');
});

test('groups reports across all export modes (selected_month, all_by_month, by_week, by_year, all_single_sheet)', () => {
  const sel = groupReportsByExportMode(INITIAL_SEED_REPORTS, 'selected_month', '11-2026');
  assert.equal(sel.length, 1);
  assert.equal(sel[0].rows.length, 2);

  const byMonth = groupReportsByExportMode(INITIAL_SEED_REPORTS, 'all_by_month');
  assert.equal(byMonth.length, 2);

  const byWeek = groupReportsByExportMode(INITIAL_SEED_REPORTS, 'by_week');
  assert.equal(byWeek.length, 2);

  const byYear = groupReportsByExportMode(INITIAL_SEED_REPORTS, 'by_year');
  assert.equal(byYear.length, 1);
  assert.equal(byYear[0].sheetName, '2026');

  const single = groupReportsByExportMode(INITIAL_SEED_REPORTS, 'all_single_sheet');
  assert.equal(single.length, 1);
  assert.equal(single[0].rows.length, 3);
});
