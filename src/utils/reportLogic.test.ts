import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXCEL_COLUMNS,
  INITIAL_SEED_REPORTS,
  buildCalendarMonthGrid,
  buildContractorAvgAssignmentByMonth,
  buildAssignmentIntelligenceSummary,
  buildContractorPerformanceComparison,
  buildContractorProgressOverTime,
  buildMonthlyReportTypeChartData,
  buildSummaryBreakdown,
  calculateAssignmentMinutes,
  createCustomColumn,
  evaluateDraftAlert,
  evaluateReportAlerts,
  extractMonthYear,
  filterColumnsForCompactView,
  filterReports,
  matchesReportAttributes,
  findDuplicateWorkOrder,
  getDelayReasonRequirement,
  getReportCompletionStatus,
  groupReportsByExportMode,
  groupReportsByMonth,
  paginateReportsMostRecent,
  removeCustomColumn,
  renameCustomColumn,
  validateReportDraft,
  normalizeWindowsPath,
  normalizeCustomColumnType,
  getColumnTitle,
  resolveAllColumns,
  updateCustomColumnType,
  buildMonthlyOnTimeVsDelayedChartData,
  getActiveAlertsMonth,
  extractUniqueIssueSuggestions,
  filterIssueSuggestions,
  classifyReportDelay,
  complianceRate,
  normalizeMonthKey,
  recordMonthKey,
  type CustomColumn,
  type ReportDraft,
  type ReportRecord,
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

test('detects duplicate CCB / workOrder while allowing editing the same record', () => {
  const dup = findDuplicateWorkOrder('15027062015550', INITIAL_SEED_REPORTS);
  assert.equal(dup?.id, 'seed-1');
  assert.equal(
    findDuplicateWorkOrder('15027062015550', INITIAL_SEED_REPORTS, 'seed-1'),
    undefined
  );
  assert.equal(
    findDuplicateWorkOrder('١٥٠٢٧٠٦٢٠١٥٥٥٠', INITIAL_SEED_REPORTS)?.id,
    'seed-1'
  );
  assert.equal(
    findDuplicateWorkOrder('99999999999999', INITIAL_SEED_REPORTS),
    undefined
  );
});

test('filters by month or ALL months and searches by work order, location, or contractor', () => {
  const allMonths = filterReports(INITIAL_SEED_REPORTS, 'ALL', '');
  assert.equal(allMonths.length, 3);

  const nov = filterReports(INITIAL_SEED_REPORTS, '11-2026', '');
  assert.equal(nov.length, 2);

  const byOrder = filterReports(INITIAL_SEED_REPORTS, '11-2026', '15027062015550');
  assert.equal(byOrder.length, 1);
  assert.equal(byOrder[0].location, 'حائل');

  const byLoc = filterReports(INITIAL_SEED_REPORTS, '11-2026', 'الشملي');
  assert.equal(byLoc.length, 1);

  const acrossMonths = filterReports(INITIAL_SEED_REPORTS, 'ALL', 'الشنان');
  assert.equal(acrossMonths.length, 1);
  assert.equal(acrossMonths[0].monthYear, '12-2026');

  const richRecord: typeof INITIAL_SEED_REPORTS[0] = {
    ...INITIAL_SEED_REPORTS[0],
    id: 'rich_search_1',
    operationStartTime: '06:42',
    whatsappReceivedTime: '06:44',
    assignmentDate: '29-11-2026',
    assignmentTime: '07:17',
    assignmentDelayMinutes: 35,
    reportIssue: 'انفجار صمام رئيسي بالقطاع',
    assignmentIssue: 'انتظار تصريح الحفر من البلدية',
    beforeImageDataUrl: 'data:image/png;base64,UNIQUE_BASE64_TOKEN',
    customValues: {
      col_meter: '99887',
      col_note: 'قراءة مؤكدة ميدانياً',
    },
  };
  assert.equal(filterReports([richRecord], 'ALL', 'تصريح الحفر').length, 1);
  assert.equal(filterReports([richRecord], 'ALL', 'صمام رئيسي').length, 1);
  assert.equal(filterReports([richRecord], 'ALL', '06:44').length, 1);
  assert.equal(filterReports([richRecord], 'ALL', '35').length, 1);
  assert.equal(filterReports([richRecord], 'ALL', '99887').length, 1);
  assert.equal(filterReports([richRecord], 'ALL', 'مؤكدة ميدانياً').length, 1);
  assert.equal(filterReports([richRecord], 'ALL', 'UNIQUE_BASE64_TOKEN').length, 0);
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
  assert.equal(getReportCompletionStatus(enriched[2]), 'لا يوجد صوره');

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

test('evaluates strict >15 minute assignment delay alerts only and ignores 14m/15m/approaching cases', () => {
  const settings = {
    alertsEnabled: true,
    maxDelayMinutesThreshold: 15,
    approachingMinutesWindow: 5,
  };

  const nowBeforeSeed = new Date(2026, 10, 20, 8, 0, 0);
  // Scoped only to 11-2026 -> ignores seed-3 (12-2026), and returns ONLY exceeded delays (> 15m)
  const novAlerts = evaluateReportAlerts(
    INITIAL_SEED_REPORTS,
    settings,
    nowBeforeSeed,
    '11-2026'
  );
  assert.equal(novAlerts.length, 2);
  assert.ok(novAlerts.every((a) => a.workOrder !== '15027062015809'));
  assert.ok(novAlerts.every((a) => a.severity === 'exceeded' && a.kind === 'exceeded_delay'));

  // 14 minutes and 15 minutes must NOT trigger any alert (even with upcoming scheduled time)
  const at14Report = {
    ...INITIAL_SEED_REPORTS[1],
    id: 'under-14',
    assignmentDelayMinutes: 14,
    assignmentDate: '28-11-2026',
    assignmentTime: '12:04',
  };
  const at15Report = {
    ...INITIAL_SEED_REPORTS[1],
    id: 'exact-15',
    assignmentDelayMinutes: 15,
  };
  const nowUpcoming = new Date(2026, 10, 28, 12, 0, 0);
  assert.equal(
    evaluateReportAlerts([at14Report, at15Report], settings, nowUpcoming).length,
    0
  );

  // Disabled alerts returns empty
  assert.equal(
    evaluateReportAlerts(INITIAL_SEED_REPORTS, { ...settings, alertsEnabled: false }, nowBeforeSeed)
      .length,
    0
  );

  // Live draft alert: 14m and 15m produce null; 16m produces exceeded alert mentioning explanation
  assert.equal(
    evaluateDraftAlert(
      {
        operationDate: '28-11-2026',
        operationStartTime: '08:00',
        assignmentDate: '28-11-2026',
        assignmentTime: '08:14',
      },
      settings,
      nowBeforeSeed
    ),
    null
  );
  assert.equal(
    evaluateDraftAlert(
      {
        operationDate: '28-11-2026',
        operationStartTime: '08:00',
        assignmentDate: '28-11-2026',
        assignmentTime: '08:15',
      },
      settings,
      nowBeforeSeed
    ),
    null
  );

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
  assert.ok(draftExceeded?.message.includes('إفادة'));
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

test('evaluateReportAlerts only triggers for newly added report IDs when onlyReportIds is specified', () => {
  const oldRec = {
    ...INITIAL_SEED_REPORTS[0],
    id: 'old-1',
    workOrder: 'WO-OLD-1',
    assignmentDelayMinutes: 45,
    monthYear: '11-2026',
  };
  const newRec = {
    ...INITIAL_SEED_REPORTS[0],
    id: 'new-1',
    workOrder: 'WO-NEW-1',
    assignmentDelayMinutes: 30,
    monthYear: '11-2026',
  };
  const alertSettings = {
    alertsEnabled: true,
    maxDelayMinutesThreshold: 15,
    approachingMinutesWindow: 15,
  };

  const emptyNewSet = evaluateReportAlerts(
    [oldRec],
    alertSettings,
    new Date(),
    '11-2026',
    new Set()
  );
  assert.equal(emptyNewSet.length, 0);

  const onlyNewAlerts = evaluateReportAlerts(
    [oldRec, newRec],
    alertSettings,
    new Date(),
    '11-2026',
    new Set(['new-1'])
  );
  assert.equal(onlyNewAlerts.length, 1);
  assert.equal(onlyNewAlerts[0].reportId, 'new-1');
  assert.equal(onlyNewAlerts[0].workOrder, 'WO-NEW-1');
});

test('getDelayReasonRequirement & strict validation flag reports exceeding 15 minutes without assignmentIssue', () => {
  const baseDraft: ReportDraft = {
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
    location: 'حائل',
    workOrder: '15027062019999',
    operationDate: '28-11-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '',
    assignmentDate: '28-11-2026',
    assignmentTime: '08:15',
    reportIssue: '',
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
  };

  // Exactly 15 mins -> NOT required
  const at15 = getDelayReasonRequirement(baseDraft, 15);
  assert.equal(at15.required, false);
  assert.equal(at15.delayMinutes, 15);

  // 16 mins without reason -> REQUIRED
  const over15Draft = { ...baseDraft, assignmentTime: '08:16' };
  const over15 = getDelayReasonRequirement(over15Draft, 15);
  assert.equal(over15.required, true);
  assert.equal(over15.delayMinutes, 16);

  const strictErrors = validateReportDraft(over15Draft, {
    requireDelayReason: true,
    maxDelayThreshold: 15,
  });
  assert.equal(strictErrors.length, 1);
  assert.match(strictErrors[0], /15/);

  // 16 mins WITH reason -> NOT required and passes strict validation
  const explainedDraft = {
    ...over15Draft,
    assignmentIssue: 'تأخر السيستم في الإسناد',
  };
  assert.equal(getDelayReasonRequirement(explainedDraft, 15).required, false);
  assert.deepEqual(
    validateReportDraft(explainedDraft, {
      requireDelayReason: true,
      maxDelayThreshold: 15,
    }),
    []
  );
});

test('buildContractorPerformanceComparison computes per-contractor counts, SLA rates, avg delay, and documentation rate', () => {
  const sample = [
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'c-1',
      contractor: 'الخريف',
      assignmentDelayMinutes: 10,
      beforeImageDataUrl: 'data:image/png;base64,a',
      afterImageDataUrl: 'data:image/png;base64,b',
      monthYear: '11-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'c-2',
      contractor: 'الخريف',
      assignmentDelayMinutes: 30,
      beforeImageDataUrl: '',
      afterImageDataUrl: '',
      monthYear: '11-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'c-3',
      contractor: 'شركة المياه الوطنية',
      assignmentDelayMinutes: 12,
      beforeImageDataUrl: 'data:image/png;base64,a',
      afterImageDataUrl: 'data:image/png;base64,b',
      monthYear: '11-2026',
    },
  ];

  const perf = buildContractorPerformanceComparison(sample, 15, '11-2026');
  assert.equal(perf.length, 2);

  assert.equal(perf[0].contractor, 'الخريف');
  assert.equal(perf[0].totalReports, 2);
  assert.equal(perf[0].onTimeCount, 1);
  assert.equal(perf[0].delayedCount, 1);
  assert.equal(perf[0].onTimeRate, 50);
  assert.equal(perf[0].avgDelayMinutes, 20);
  assert.equal(perf[0].documentationRate, 50);

  assert.equal(perf[1].contractor, 'شركة المياه الوطنية');
  assert.equal(perf[1].totalReports, 1);
  assert.equal(perf[1].onTimeCount, 1);
  assert.equal(perf[1].delayedCount, 0);
  assert.equal(perf[1].onTimeRate, 100);
  assert.equal(perf[1].avgDelayMinutes, 12);
  assert.equal(perf[1].documentationRate, 100);
});

test('buildContractorAvgAssignmentByMonth computes avg/min/max assignment duration strictly for selectedMonth', () => {
  const sample = [
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'm-1',
      contractor: 'الخريف',
      assignmentDelayMinutes: 10,
      monthYear: '11-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'm-2',
      contractor: 'الخريف',
      assignmentDelayMinutes: 25,
      monthYear: '11-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'm-3',
      contractor: 'شركة المياه الوطنية',
      assignmentDelayMinutes: 12,
      monthYear: '11-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'm-4',
      contractor: 'مقاول شهر آخر',
      assignmentDelayMinutes: 99,
      monthYear: '12-2026',
    },
  ];

  const rows = buildContractorAvgAssignmentByMonth(sample, '11-2026', 15);
  assert.equal(rows.length, 2);

  // Sorted highest avgDelayMinutes first
  assert.equal(rows[0].contractor, 'الخريف');
  assert.equal(rows[0].avgDelayMinutes, 17.5);
  assert.equal(rows[0].minDelayMinutes, 10);
  assert.equal(rows[0].maxDelayMinutes, 25);
  assert.equal(rows[0].totalReports, 2);
  assert.equal(rows[0].isOverThreshold, true);

  assert.equal(rows[1].contractor, 'شركة المياه الوطنية');
  assert.equal(rows[1].avgDelayMinutes, 12);
  assert.equal(rows[1].minDelayMinutes, 12);
  assert.equal(rows[1].maxDelayMinutes, 12);
  assert.equal(rows[1].totalReports, 1);
  assert.equal(rows[1].isOverThreshold, false);

  assert.deepEqual(buildContractorAvgAssignmentByMonth(sample, '01-2026', 15), []);
});

test('buildAssignmentIntelligenceSummary calculates contractor success rate and intelligence ratings', () => {
  const timingItems = [
    {
      contractor: 'المقاول المثالي',
      totalReports: 10,
      onTimeCount: 9,
      delayedCount: 1,
      onTimeRate: 90,
      avgDelayMinutes: 8,
      minDelayMinutes: 5,
      maxDelayMinutes: 20,
      isOverThreshold: false,
    },
    {
      contractor: 'المقاول المتعثر',
      totalReports: 10,
      onTimeCount: 4,
      delayedCount: 6,
      onTimeRate: 40,
      avgDelayMinutes: 35,
      minDelayMinutes: 10,
      maxDelayMinutes: 60,
      isOverThreshold: true,
    },
  ];

  const summary = buildAssignmentIntelligenceSummary(timingItems);
  assert.equal(summary.overallSuccessRate, 65);
  assert.equal(summary.totalCompletedReports, 20);
  assert.equal(summary.totalOnTime, 13);
  assert.equal(summary.totalDelayed, 7);
  assert.equal(summary.bestContractor?.contractor, 'المقاول المثالي');
  assert.equal(summary.bestContractor?.successRate, 90);
  assert.equal(summary.bestContractor?.intelligenceRating, 'excellent');
  assert.equal(summary.needsAttentionContractor?.contractor, 'المقاول المتعثر');
  assert.equal(summary.needsAttentionContractor?.successRate, 40);
  assert.equal(summary.needsAttentionContractor?.intelligenceRating, 'critical');
});

test('normalizes Windows and Unix OneDrive folder paths correctly', () => {
  assert.equal(
    normalizeWindowsPath('C:\\Users\\User\\OneDrive\\متابعة البلاغات/'),
    'C:\\Users\\User\\OneDrive\\متابعة البلاغات'
  );
  assert.equal(
    normalizeWindowsPath('C:/Users/User/OneDrive/متابعة البلاغات'),
    'C:\\Users\\User\\OneDrive\\متابعة البلاغات'
  );
  assert.equal(
    normalizeWindowsPath('/home/user/onedrive/reports'),
    '/home/user/onedrive/reports'
  );
});

test('paginateReportsMostRecent returns last 5 added reports ordered from most recent and tracks remaining count', () => {
  const many = Array.from({ length: 8 }, (_, idx) => ({
    ...INITIAL_SEED_REPORTS[0],
    id: `rep-${idx + 1}`,
    workOrder: `1502706201550${idx + 1}`,
  }));

  const page1 = paginateReportsMostRecent(many, 5);
  assert.equal(page1.visibleReports.length, 5);
  assert.equal(page1.totalCount, 8);
  assert.equal(page1.remainingCount, 3);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.visibleReports[0].id, 'rep-8');
  assert.equal(page1.visibleReports[4].id, 'rep-4');

  const page2 = paginateReportsMostRecent(many, 10);
  assert.equal(page2.visibleReports.length, 8);
  assert.equal(page2.remainingCount, 0);
  assert.equal(page2.hasMore, false);
});

test('resolveAllColumns & getColumnTitle respect custom order, renamed titles, and custom columns', () => {
  const customCols: CustomColumn[] = [{ id: 'col-custom-1', name: 'اسم المشرف' }];
  const order = ['col-custom-1', 'أمر العمل \\ العملية', 'الموقع'];
  const titles = {
    'الموقع': 'المنطقة',
    'col-custom-1': 'المشرف الميداني',
  };

  assert.equal(getColumnTitle('الموقع', titles, customCols), 'المنطقة');
  assert.equal(getColumnTitle('col-custom-1', titles, customCols), 'المشرف الميداني');

  const resolved = resolveAllColumns(order, titles, customCols);
  assert.equal(resolved[0].key, 'col-custom-1');
  assert.equal(resolved[0].title, 'المشرف الميداني');
  assert.equal(resolved[0].isCustom, true);
  assert.equal(resolved[1].key, 'أمر العمل \\ العملية');
  assert.equal(resolved[2].title, 'المنطقة');
  assert.equal(resolved.length, EXCEL_COLUMNS.length + customCols.length);
});

test('buildMonthlyOnTimeVsDelayedChartData compares 12 months of completed on-time vs delayed reports for a given year', () => {
  const sample = [
    { ...INITIAL_SEED_REPORTS[0], id: 'm1', monthYear: '11-2026', assignmentDelayMinutes: 10 },
    { ...INITIAL_SEED_REPORTS[0], id: 'm2', monthYear: '11-2026', assignmentDelayMinutes: 25 },
    { ...INITIAL_SEED_REPORTS[0], id: 'm3', monthYear: '12-2026', assignmentDelayMinutes: 15 },
    { ...INITIAL_SEED_REPORTS[0], id: 'm4', monthYear: '01-2025', assignmentDelayMinutes: 40 },
  ];

  const data2026 = buildMonthlyOnTimeVsDelayedChartData(sample, 15, '2026');
  assert.equal(data2026.length, 12);
  const nov = data2026.find((d) => d.monthYear === '11-2026');
  const dec = data2026.find((d) => d.monthYear === '12-2026');
  const jan = data2026.find((d) => d.monthYear === '01-2026');

  assert.equal(nov?.onTimeCount, 1);
  assert.equal(nov?.delayedCount, 1);
  assert.equal(nov?.total, 2);
  assert.equal(dec?.onTimeCount, 1);
  assert.equal(dec?.delayedCount, 0);
  assert.equal(jan?.total, 0);
});

test('getActiveAlertsMonth scopes to selectedMonth or latest month with reports when showAllMonths is true', () => {
  assert.equal(getActiveAlertsMonth(INITIAL_SEED_REPORTS, '11-2026', false), '11-2026');
  assert.equal(getActiveAlertsMonth(INITIAL_SEED_REPORTS, '11-2026', true), '12-2026');
  assert.equal(getActiveAlertsMonth([], '11-2026', true), '11-2026');
});

test('extractUniqueIssueSuggestions & filterIssueSuggestions return empty when empty and suggest only matching existing entries while typing', () => {
  assert.deepEqual(extractUniqueIssueSuggestions([], 'reportIssue', []), []);
  assert.deepEqual(extractUniqueIssueSuggestions([], 'assignmentIssue', ['  ', '']), []);

  const extracted = extractUniqueIssueSuggestions(
    [
      { ...INITIAL_SEED_REPORTS[0], reportIssue: 'تسريب عداد فرعي', assignmentIssue: 'تأخر من المراقب' },
      { ...INITIAL_SEED_REPORTS[0], id: 'r2', reportIssue: 'تسريب عداد فرعي', assignmentIssue: '' },
    ],
    'reportIssue',
    ['تسريب خزان أرضي', 'تسريب عداد فرعي']
  );
  assert.deepEqual(extracted, ['تسريب عداد فرعي', 'تسريب خزان أرضي']);

  // Empty query never suggests anything
  assert.deepEqual(filterIssueSuggestions(extracted, ''), []);
  assert.deepEqual(filterIssueSuggestions(extracted, '   '), []);

  // Partial typed query matches only previously written entries
  assert.deepEqual(filterIssueSuggestions(extracted, 'عداد'), ['تسريب عداد فرعي']);
  assert.deepEqual(filterIssueSuggestions(extracted, 'تسريب'), [
    'تسريب عداد فرعي',
    'تسريب خزان أرضي',
  ]);

  // Exact match hides itself once chosen/completed
  assert.deepEqual(filterIssueSuggestions(extracted, 'تسريب عداد فرعي'), []);
});

test('resolveAllColumns omits deleted/hidden standard and custom columns', () => {
  const customCols: CustomColumn[] = [{ id: 'col-custom-1', name: 'المشرف الميداني' }];
  const resolved = resolveAllColumns(
    [...EXCEL_COLUMNS, 'col-custom-1'],
    {},
    customCols,
    ['صورة قبل', 'صورة بعد', 'مشكلة البلاغ']
  );

  assert.equal(resolved.some((c) => c.key === 'صورة قبل'), false);
  assert.equal(resolved.some((c) => c.key === 'صورة بعد'), false);
  assert.equal(resolved.some((c) => c.key === 'مشكلة البلاغ'), false);
  assert.equal(resolved.some((c) => c.key === 'أمر العمل \\ العملية'), true);
  assert.equal(resolved.some((c) => c.key === 'col-custom-1'), true);
});

test('supports typed custom columns (image, date, number, time, text) and updating types', () => {
  const imgRes = createCustomColumn('صورة الموقع', [], 'image');
  assert.ok(imgRes.column);
  assert.equal(imgRes.column!.type, 'image');

  const dateRes = createCustomColumn('تاريخ المتابعة', [imgRes.column!], 'date');
  assert.ok(dateRes.column);
  assert.equal(dateRes.column!.type, 'date');

  const numRes = createCustomColumn('العداد', [imgRes.column!, dateRes.column!], 'number');
  assert.ok(numRes.column);
  assert.equal(numRes.column!.type, 'number');

  const timeRes = createCustomColumn('وقت الإغلاق', [imgRes.column!, dateRes.column!, numRes.column!], 'time');
  assert.ok(timeRes.column);
  assert.equal(timeRes.column!.type, 'time');

  const legacyCol: CustomColumn = { id: 'col-legacy', name: 'ملاحظات' };
  assert.equal(normalizeCustomColumnType(legacyCol.type), 'text');

  const allCols = [imgRes.column!, dateRes.column!, numRes.column!, timeRes.column!, legacyCol];
  const updated = updateCustomColumnType('col-legacy', 'date', allCols);
  assert.equal(updated.find((c) => c.id === 'col-legacy')?.type, 'date');

  const resolved = resolveAllColumns(
    [imgRes.column!.id, dateRes.column!.id, 'col-legacy'],
    {},
    updated
  );
  assert.equal(resolved.find((c) => c.key === imgRes.column!.id)?.customType, 'image');
  assert.equal(resolved.find((c) => c.key === dateRes.column!.id)?.customType, 'date');
  assert.equal(resolved.find((c) => c.key === 'col-legacy')?.customType, 'date');
});

test('matchesReportAttributes and filterReports filter accurately by contractor, report type, and delay status', () => {
  const sample = [
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'f1',
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      assignmentDelayMinutes: 20,
      monthYear: '11-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'f2',
      contractor: 'اليمامة',
      reportType: 'طفح صرف صحي',
      assignmentDelayMinutes: 15,
      monthYear: '11-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'f3',
      contractor: 'الخريف',
      reportType: 'طفح صرف صحي',
      assignmentDelayMinutes: 10,
      monthYear: '12-2026',
    },
  ];

  // Filter by contractor across all months
  const alkhorayef = filterReports(sample, 'ALL', '', { contractor: 'الخريف' });
  assert.deepEqual(
    alkhorayef.map((r) => r.id),
    ['f1', 'f3']
  );

  // Filter by reportType
  const overflow = filterReports(sample, 'ALL', '', { reportType: 'طفح صرف صحي' });
  assert.deepEqual(
    overflow.map((r) => r.id),
    ['f2', 'f3']
  );

  // Filter by delay status: exceeded (> 15) vs on_time (<= 15)
  const exceeded = filterReports(sample, 'ALL', '', {
    delayStatus: 'exceeded',
    maxDelayThreshold: 15,
  });
  assert.deepEqual(
    exceeded.map((r) => r.id),
    ['f1']
  );

  const onTime = filterReports(sample, 'ALL', '', {
    delayStatus: 'on_time',
    maxDelayThreshold: 15,
  });
  assert.deepEqual(
    onTime.map((r) => r.id),
    ['f2', 'f3']
  );

  // Combined contractor + reportType + delayStatus + month filter
  assert.equal(
    matchesReportAttributes(sample[2], {
      contractor: 'الخريف',
      reportType: 'طفح صرف صحي',
      delayStatus: 'on_time',
      maxDelayThreshold: 15,
    }),
    true
  );
  assert.equal(
    matchesReportAttributes(sample[0], {
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      delayStatus: 'on_time',
      maxDelayThreshold: 15,
    }),
    false
  );

  // Multi-select contractors
  const multiContractors = filterReports(sample, 'ALL', '', {
    contractors: ['الخريف', 'اليمامة'],
  });
  assert.equal(multiContractors.length, 3);

  const singleFromMulti = filterReports(sample, 'ALL', '', {
    contractors: ['اليمامة'],
  });
  assert.deepEqual(
    singleFromMulti.map((r) => r.id),
    ['f2']
  );

  const emptyOrAllMulti = filterReports(sample, 'ALL', '', {
    contractors: ['ALL'],
  });
  assert.equal(emptyOrAllMulti.length, 3);

  // Advanced delay range sliders (minDelayMinutes and maxDelayMinutes)
  const rangeBetween = filterReports(sample, 'ALL', '', {
    minDelayMinutes: 12,
    maxDelayMinutes: 18,
  });
  assert.deepEqual(
    rangeBetween.map((r) => r.id),
    ['f2']
  );

  const delayFrom15 = filterReports(sample, 'ALL', '', {
    minDelayMinutes: 15,
  });
  assert.deepEqual(
    delayFrom15.map((r) => r.id),
    ['f1', 'f2']
  );

  const delayUpTo12 = filterReports(sample, 'ALL', '', {
    maxDelayMinutes: 12,
  });
  assert.deepEqual(
    delayUpTo12.map((r) => r.id),
    ['f3']
  );

  // Combined multi-select contractors + delay range
  const combinedMultiAndRange = filterReports(sample, 'ALL', '', {
    contractors: ['الخريف'],
    minDelayMinutes: 15,
  });
  assert.deepEqual(
    combinedMultiAndRange.map((r) => r.id),
    ['f1']
  );
});

test('filterColumnsForCompactView collapses non-essential columns cleanly and guards against hiding all columns', () => {
  const allCols = resolveAllColumns();
  const compactResult = filterColumnsForCompactView(allCols, true);

  assert.equal(compactResult.visibleColumns.length, 6);
  assert.ok(compactResult.secondaryColumns.length > 0);
  assert.equal(compactResult.collapsedCount, allCols.length - 6);
  assert.ok(compactResult.visibleColumns.some((c) => c.key === 'أمر العمل \\ العملية'));
  assert.ok(compactResult.visibleColumns.some((c) => c.key === 'التسجيل&للاسناد'));

  const customCollapsed = filterColumnsForCompactView(allCols, false, ['الموقع', 'التسجيل&للاسناد']);
  assert.equal(customCollapsed.collapsedCount, 2);
  assert.equal(
    customCollapsed.visibleColumns.some((c) => c.key === 'الموقع'),
    false
  );

  // Even if every key is marked collapsed, fallback retains core first 4 columns
  const forceEmpty = filterColumnsForCompactView(
    allCols,
    true,
    allCols.map((c) => c.key)
  );
  assert.equal(forceEmpty.visibleColumns.length, 4);
});

test('filterReports and matchesReportAttributes support custom dateFrom and dateTo boundaries', () => {
  const sample = [
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'd1',
      operationDate: '01-12-2026',
      createdAt: '2026-12-01T08:00:00.000Z',
      monthYear: '12-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'd2',
      operationDate: '15-12-2026',
      createdAt: '2026-12-15T12:00:00.000Z',
      monthYear: '12-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'd3',
      operationDate: '',
      createdAt: '2026-12-28T15:30:00.000Z',
      monthYear: '12-2026',
    },
  ];

  // Inclusive both bounds using YYYY-MM-DD
  const midOnly = filterReports(sample, 'ALL', '', {
    dateFrom: '2026-12-10',
    dateTo: '2026-12-20',
  });
  assert.deepEqual(
    midOnly.map((r) => r.id),
    ['d2']
  );

  // Inclusive boundary match + createdAt fallback when operationDate is empty
  const fromMid = filterReports(sample, 'ALL', '', {
    dateFrom: '15-12-2026',
  });
  assert.deepEqual(
    fromMid.map((r) => r.id),
    ['d2', 'd3']
  );

  // Open end to 2026-12-15 includes d1 and d2, excludes d3
  const upToMid = filterReports(sample, 'ALL', '', {
    dateTo: '2026-12-15',
  });
  assert.deepEqual(
    upToMid.map((r) => r.id),
    ['d1', 'd2']
  );

  // Empty strings act as cleared filters
  const allUnfiltered = filterReports(sample, 'ALL', '', {
    dateFrom: '',
    dateTo: '',
  });
  assert.equal(allUnfiltered.length, 3);
});

test('evaluateReportAlerts matches customTypeAlerts rules and assigns priority, sound, and visual flags', () => {
  const sample = [
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'alert-high',
      workOrder: '10000000000001',
      reportType: 'كسر في الشبكة',
      assignmentDelayMinutes: 25,
      monthYear: '12-2026',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'alert-low',
      workOrder: '10000000000002',
      reportType: 'عطل محبس',
      assignmentDelayMinutes: 20,
      monthYear: '12-2026',
    },
  ];

  const alerts = evaluateReportAlerts(
    sample,
    {
      alertsEnabled: true,
      maxDelayMinutesThreshold: 15,
      approachingMinutesWindow: 5,
      customTypeAlerts: [
        {
          id: 'r1',
          reportType: 'كسر في الشبكة',
          priority: 'high',
          soundEnabled: true,
          visualAlert: true,
          soundType: 'urgent_bell',
        },
        {
          id: 'r2',
          reportType: 'عطل محبس',
          priority: 'low',
          soundEnabled: false,
          visualAlert: true,
          soundType: 'soft_ping',
        },
      ],
    },
    new Date(),
    '12-2026'
  );

  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].priority, 'high');
  assert.equal(alerts[0].soundType, 'urgent_bell');
  assert.equal(alerts[0].soundEnabled, true);
  assert.equal(alerts[0].delayMinutes, 25);
  assert.equal(alerts[0].delayTier, 'critical_breach');
  assert.match(alerts[0].title, /حرج|عاجل/);

  assert.equal(alerts[1].priority, 'low');
  assert.equal(alerts[1].soundType, 'soft_ping');
  assert.equal(alerts[1].soundEnabled, false);
  assert.equal(alerts[1].delayTier, 'exceeded');
});

test('buildContractorProgressOverTime calculates multi-series timeline completion rates per contractor', () => {
  const sample = [
    { ...INITIAL_SEED_REPORTS[0], id: 't1', contractor: 'المقاول أ', monthYear: '10-2026', assignmentDelayMinutes: 5 },
    { ...INITIAL_SEED_REPORTS[0], id: 't2', contractor: 'المقاول أ', monthYear: '10-2026', assignmentDelayMinutes: 30 },
    { ...INITIAL_SEED_REPORTS[0], id: 't3', contractor: 'المقاول أ', monthYear: '11-2026', assignmentDelayMinutes: 10 },
    { ...INITIAL_SEED_REPORTS[0], id: 't4', contractor: 'المقاول ب', monthYear: '11-2026', assignmentDelayMinutes: 8 },
  ];

  const res = buildContractorProgressOverTime(sample, 15);
  assert.ok(res.contractors.includes('المقاول أ'));
  assert.ok(res.contractors.includes('المقاول ب'));
  assert.ok(res.data.length >= 2);
  const rowOct = res.data.find(d => d.monthYear === '10-2026');
  assert.ok(rowOct);
  assert.equal(rowOct['المقاول أ'], 50); // 1 on-time out of 2
});

const auditRec = (patch: Partial<ReportRecord>): ReportRecord => ({
  id: 'x', contractor: 'الخريف', reportType: 'تسرب عداد', location: 'الغزالة',
  workOrder: 'WO-1', operationDate: '15-12-2026', operationStartTime: '08:00',
  whatsappReceivedTime: '', assignmentDate: '15-12-2026', assignmentTime: '08:10',
  reportIssue: '', assignmentDelayMinutes: 10, assignmentIssue: '',
  beforeImageDataUrl: '', beforeImageName: '', afterImageDataUrl: '',
  afterImageName: '', monthYear: '12-2026', createdAt: '', ...patch,
});

test('audit 2.0.77: month normalization accepts MM-YYYY and YYYY-MM and dates', () => {
  assert.equal(normalizeMonthKey('12-2026'), '2026-12');
  assert.equal(normalizeMonthKey('2026-12'), '2026-12');
  assert.equal(normalizeMonthKey('15-12-2026'), '2026-12');
  assert.equal(normalizeMonthKey('2026-12-15'), '2026-12');
  assert.equal(normalizeMonthKey('13-2026'), '');
  assert.equal(recordMonthKey(auditRec({ monthYear: '2026-12' })), '2026-12');
  // Template-shaped record (YYYY-MM) matches a reports month filter.
  const rows = [auditRec({ id: 'a', monthYear: '2026-12' }), auditRec({ id: 'b', monthYear: '11-2026', operationDate: '15-11-2026', assignmentDate: '15-11-2026' })];
  assert.deepEqual(filterReports(rows, '12-2026', '').map((r) => r.id), ['a']);
  assert.equal(buildSummaryBreakdown(rows, 'contractor', '2026-12')[0].count, 1);
});

test('audit 2.0.77: undated report is never on time; zero reports give null rate', () => {
  assert.equal(classifyReportDelay(auditRec({ operationDate: '', assignmentDate: '31-02-2026' }), 15), 'unknown');
  assert.equal(classifyReportDelay(auditRec({ assignmentDelayMinutes: -30 }), 15), 'onTime');
  assert.equal(complianceRate(0, 0), null);
  const perf = buildContractorPerformanceComparison([
    auditRec({ id: 'ok' }),
    auditRec({ id: 'undated', operationDate: '', assignmentDate: '' }),
    auditRec({ id: 'neg', assignmentDelayMinutes: -120 }),
  ], 15);
  assert.equal(perf[0].onTimeCount, 2);
  assert.equal(perf[0].unknownCount, 1);
  assert.equal(perf[0].avgDelayMinutes, 7); // (10 + 10 + 0) / 3, negative clamped to 0
  assert.equal(buildAssignmentIntelligenceSummary([]).overallSuccessRate, null);
});

test('audit 2.0.77: contractor progress months are chronological, absent month is null', () => {
  const { data } = buildContractorProgressOverTime([
    auditRec({ id: 'jan', monthYear: '01-2027', operationDate: '10-01-2027', assignmentDate: '10-01-2027' }),
    auditRec({ id: 'dec', monthYear: '2026-12' }),
    auditRec({ id: 'nov', monthYear: '11-2026', operationDate: '10-11-2026', assignmentDate: '10-11-2026', contractor: 'مقاول آخر' }),
  ], 15);
  assert.deepEqual(data.map((r) => r.monthYear), ['11-2026', '12-2026', '01-2027']);
  assert.equal(data[0]['الخريف'], null);
  assert.equal(data[1]['الخريف'], 100);
});

test('audit 2.0.77: assignment minutes accept ISO dates too', () => {
  assert.equal(calculateAssignmentMinutes('2026-12-15', '23:50', '2026-12-16', '00:10'), 20);
  assert.equal(calculateAssignmentMinutes('2026-12-15', '08:00', '15-12-2026', '08:30'), 30);
});
