import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSeries,
  computeKpis,
  countUndated,
  customDateRange,
  indicatorWindow,
  defaultPeriodForReports,
  deltaPercent,
  filterReports,
  groupBy,
  parseReportDateValue,
  periodWindow,
  reportDate,
  sparklinePoints,
  DEFAULT_INDICATOR_FILTERS,
} from './indicators';
import type { ReportRecord } from './reportLogic';

function report(partial: Partial<ReportRecord>): ReportRecord {
  return {
    id: Math.random().toString(36).slice(2),
    contractor: 'مقاول أ',
    reportType: 'تسرب',
    location: 'الروضة',
    workOrder: 'WO-1',
    // Canonical stored format across the app is dd-mm-yyyy (form, calendar
    // picker, Excel import) — NOT ISO. The old indicators parser fed this
    // to `new Date(...)`, got Invalid Date for every report, and the 30-day
    // filter showed 0 / N with all KPI cards at zero.
    operationDate: '10-12-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '08:00',
    assignmentDate: '10-12-2026',
    assignmentTime: '08:10',
    reportIssue: '',
    assignmentDelayMinutes: 5,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-10T08:10:00',
    ...partial,
  };
}

const reports = [
  report({ assignmentDate: '15-12-2026', operationDate: '15-12-2026', assignmentDelayMinutes: 5 }),
  report({
    assignmentDate: '14-12-2026',
    operationDate: '14-12-2026',
    assignmentDelayMinutes: 40,
    location: 'الغزالة',
  }),
  report({ assignmentDate: '05-12-2026', operationDate: '05-12-2026', assignmentDelayMinutes: 10, reportType: 'انسداد' }),
  report({ assignmentDate: '20-11-2026', operationDate: '20-11-2026', monthYear: '11-2026', assignmentDelayMinutes: 60 }),
  report({ assignmentDate: '18-11-2026', operationDate: '18-11-2026', monthYear: '11-2026', assignmentDelayMinutes: 3 }),
];

function ymd(date: Date | null): string | null {
  if (!date) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

test('parses every date format the real pipeline produces or a human typed', () => {
  const cases: Array<[unknown, string | null]> = [
    // Canonical stored format + hand-typed variants of it.
    ['16-12-2026', '2026-12-16'],
    ['16/12/2026', '2026-12-16'],
    ['16.12.2026', '2026-12-16'],
    ['6/12/2026', '2026-12-06'],
    ['16/12/26', '2026-12-16'],
    ['16-12-2026 08:30', '2026-12-16'],
    ['١٦-١٢-٢٠٢٦', '2026-12-16'], // Arabic-Indic digits
    ['۱۶/۱۲/۲۰۲۶', '2026-12-16'], // Eastern Arabic digits
    // ISO (WhatsApp import) and ISO datetime (createdAt).
    ['2026-12-16', '2026-12-16'],
    ['2026/12/16', '2026-12-16'],
    ['2026-12-16T08:10:00', '2026-12-16'],
    ['2026-12-16T08:10:00.000Z', null], // zone-dependent day; checked below
    // Excel serial left as text / as a number (16-12-2026 = 46372).
    ['46372', '2026-12-16'],
    [46372, '2026-12-16'],
    // Month names, Arabic and English.
    ['16 ديسمبر 2026', '2026-12-16'],
    ['الأربعاء 16 ديسمبر 2026', '2026-12-16'],
    ['16 كانون الأول 2026', '2026-12-16'],
    ['Dec 16, 2026', '2026-12-16'],
    ['16-Dec-2026', '2026-12-16'],
    // Hijri typed as text (16-12-2026 = 7 Rajab 1448 Umalqura).
    ['07/07/1448', '2026-12-16'],
    ['1448-07-07', '2026-12-16'],
    ['٧ رجب ١٤٤٨هـ', '2026-12-16'],
    ['1 محرم 1447', '2025-06-26'],
    // US mm/dd/yyyy that survived import as raw text.
    ['12/16/2026', '2026-12-16'],
    // Month-year only.
    ['12-2026', '2026-12-01'],
    // Garbage stays garbage (so the undated counter can surface it).
    ['', null],
    ['غير محدد', null],
    ['31-02-2026', null],
    ['2026', null],
    ['لا تاريخ هنا', null],
    [null, null],
    [undefined, null],
  ];
  for (const [raw, expected] of cases) {
    if (raw === '2026-12-16T08:10:00.000Z') {
      assert.equal(parseReportDateValue(raw)?.getTime(), Date.UTC(2026, 11, 16, 8, 10));
      continue;
    }
    assert.equal(ymd(parseReportDateValue(raw)), expected, `parse ${String(raw)}`);
  }
});

test('reportDate falls through unparseable fields instead of giving up', () => {
  assert.equal(
    ymd(reportDate(report({ assignmentDate: 'غير محدد', operationDate: '14-12-2026' }))),
    '2026-12-14'
  );
  assert.equal(
    ymd(
      reportDate(
        report({ assignmentDate: '', operationDate: '31-02-2026', monthYear: '11-2026' })
      )
    ),
    '2026-11-01'
  );
  assert.equal(
    ymd(
      reportDate(
        report({
          assignmentDate: '',
          operationDate: '',
          monthYear: '',
          createdAt: '2026-12-10T08:10:00',
        })
      )
    ),
    '2026-12-10'
  );
  assert.equal(
    reportDate(
      report({ assignmentDate: '', operationDate: 'x', monthYear: '', createdAt: '' })
    ),
    null
  );
});

test('897 real-format reports no longer filter to 0 under the 30-day default', () => {
  // Regression for the reported 0/897: dd-mm-yyyy dates spread over
  // 01-11-2026 .. 16-12-2026, default filters (30 days, anchored at the
  // newest report = 16-12-2026, so the window opens 17-11-2026).
  const many: ReportRecord[] = [];
  let expectedIn30 = 0;
  for (let i = 0; i < 897; i += 1) {
    const dayOffset = i % 46; // 0 = 01-11-2026 … 45 = 16-12-2026
    const date = new Date(2026, 10, 1 + dayOffset);
    const pad = (n: number) => String(n).padStart(2, '0');
    const stored = `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
    if (dayOffset >= 16) expectedIn30 += 1; // 17-11-2026 onwards
    many.push(
      report({
        id: `r-${i}`,
        assignmentDate: stored,
        operationDate: stored,
        monthYear: `${pad(date.getMonth() + 1)}-${date.getFullYear()}`,
        assignmentDelayMinutes: i % 3 === 0 ? 40 : 5,
      })
    );
  }
  assert.equal(defaultPeriodForReports(many), 30);
  const window = periodWindow(many, 30);
  const current = filterReports(many, DEFAULT_INDICATOR_FILTERS, 15, window, 'current');
  assert.equal(current.length, expectedIn30);
  assert.ok(current.length > 0);
  const kpis = computeKpis(current, 15);
  assert.equal(kpis.total, expectedIn30);
  assert.ok(kpis.delayed > 0 && (kpis.onTimeRate ?? 0) > 0);
  const series = buildSeries(current, window, 30, 15, false);
  assert.equal(series.reduce((sum, p) => sum + p.total, 0), current.length);
  assert.equal(countUndated(many, DEFAULT_INDICATOR_FILTERS, 15), 0);
});

test('mixed-format reports all land in the same period', () => {
  const mixed = [
    report({ assignmentDate: '16-12-2026', operationDate: '16-12-2026' }),
    report({ assignmentDate: '2026-12-15', operationDate: '2026-12-15' }), // WhatsApp ISO
    report({ assignmentDate: '14/12/2026', operationDate: '14/12/2026' }),
    report({ assignmentDate: '46370', operationDate: '46370' }), // Excel serial text
    report({ assignmentDate: '05/07/1448', operationDate: '05/07/1448' }), // Hijri = 14-12-2026
    report({ assignmentDate: '١٣-١٢-٢٠٢٦', operationDate: '١٣-١٢-٢٠٢٦' }),
  ];
  const window = periodWindow(mixed, 30);
  assert.equal(filterReports(mixed, DEFAULT_INDICATOR_FILTERS, 15, window).length, 6);
});

test('undated reports are counted, excluded from bounded periods, kept in "all"', () => {
  const withUndated = [
    ...reports,
    report({
      id: 'undated-1',
      assignmentDate: '',
      operationDate: 'غير محدد',
      monthYear: '',
      createdAt: '',
    }),
    report({
      id: 'undated-2',
      assignmentDate: '31-02-2026',
      operationDate: '',
      monthYear: '',
      createdAt: '',
      location: 'الغزالة',
    }),
  ];
  assert.equal(countUndated(withUndated, DEFAULT_INDICATOR_FILTERS, 15), 2);
  // The counter follows the dimension filters.
  assert.equal(
    countUndated(withUndated, { ...DEFAULT_INDICATOR_FILTERS, location: 'الغزالة' }, 15),
    1
  );
  const window30 = periodWindow(withUndated, 30);
  const current30 = filterReports(withUndated, DEFAULT_INDICATOR_FILTERS, 15, window30);
  assert.ok(!current30.some((r) => r.id.startsWith('undated')));
  const windowAll = periodWindow(withUndated, 0);
  const currentAll = filterReports(
    withUndated,
    { ...DEFAULT_INDICATOR_FILTERS, periodDays: 0 },
    15,
    windowAll
  );
  assert.equal(currentAll.length, withUndated.length);
});

test('default period never zeroes real data, however old or sparse', () => {
  // Old dataset, all in one month of 2023: anchored 30 days still shows it.
  const old = Array.from({ length: 40 }, (_, i) =>
    report({
      id: `old-${i}`,
      assignmentDate: `${String(1 + (i % 28)).padStart(2, '0')}-03-2023`,
      operationDate: '01-03-2023',
      monthYear: '03-2023',
      createdAt: '',
    })
  );
  assert.equal(defaultPeriodForReports(old), 30);
  assert.equal(
    filterReports(old, DEFAULT_INDICATOR_FILTERS, 15, periodWindow(old, 30)).length,
    40
  );

  // Sparse multi-year data: 30/90-day windows hold a sliver, widen to all.
  const sparse = Array.from({ length: 120 }, (_, i) => {
    const date = new Date(2023, i % 12, 15);
    const year = 2023 + Math.floor(i / 12) % 3;
    const stored = `15-${String(date.getMonth() + 1).padStart(2, '0')}-${year}`;
    return report({ id: `s-${i}`, assignmentDate: stored, operationDate: stored, createdAt: '' });
  });
  assert.equal(defaultPeriodForReports(sparse), 0);

  // A stray far-future typo must not make the default window near-empty.
  const typo = [
    ...old,
    report({ id: 'typo', assignmentDate: '16-12-2027', operationDate: '16-12-2027', createdAt: '' }),
  ];
  assert.equal(defaultPeriodForReports(typo), 0);

  // No parseable dates at all: "all" so the reports still count.
  const undated = [
    report({ assignmentDate: '', operationDate: '', monthYear: '', createdAt: '' }),
  ];
  assert.equal(defaultPeriodForReports(undated), 0);
  assert.equal(defaultPeriodForReports([]), 0);
});

test('period window anchors at newest record and filters current vs previous', () => {
  const window = periodWindow(reports, 7);
  const filters = { ...DEFAULT_INDICATOR_FILTERS, periodDays: 7 as const };
  const current = filterReports(reports, filters, 15, window, 'current');
  const previous = filterReports(reports, filters, 15, window, 'previous');
  assert.equal(current.length, 2); // 15-12 and 14-12, anchored at 15-12
  assert.equal(previous.length, 1); // 05-12 falls in the previous 7 days
});

test('dimension filters combine (location + status + type)', () => {
  const window = periodWindow(reports, 0);
  const filtered = filterReports(
    reports,
    { ...DEFAULT_INDICATOR_FILTERS, periodDays: 0, location: 'الغزالة', status: 'delayed' },
    15,
    window
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].assignmentDelayMinutes, 40);
});

test('kpis and deltas are real or null, never invented', () => {
  const kpis = computeKpis(reports, 15);
  assert.equal(kpis.total, 5);
  assert.equal(kpis.delayed, 2);
  assert.equal(kpis.onTimeRate, 60);
  assert.equal(deltaPercent(3, 2), 50);
  assert.equal(deltaPercent(3, 0), null);
  assert.equal(deltaPercent(null, 2), null);
  assert.equal(computeKpis([], 15).onTimeRate, null);
});

test('series buckets and grouping sum back to the filtered total', () => {
  const window = periodWindow(reports, 30);
  const current = filterReports(reports, DEFAULT_INDICATOR_FILTERS, 15, window);
  const series = buildSeries(current, window, 30, 15, false);
  assert.equal(series.reduce((sum, p) => sum + p.total, 0), current.length);
  const groups = groupBy(reports, 'location', 15);
  assert.equal(groups.reduce((sum, g) => sum + g.total, 0), reports.length);
  assert.ok(sparklinePoints([1, 3, 2]).includes(','));
  assert.equal(sparklinePoints([]), '');
});

test('"all" series covers the full span, not just the last 365 days', () => {
  const longRange = [
    report({ assignmentDate: '10-01-2023', operationDate: '10-01-2023', monthYear: '01-2023', createdAt: '' }),
    report({ assignmentDate: '10-06-2024', operationDate: '10-06-2024', monthYear: '06-2024', createdAt: '' }),
    report({ assignmentDate: '16-12-2026', operationDate: '16-12-2026', createdAt: '' }),
    report({ assignmentDate: '', operationDate: '', monthYear: '', createdAt: '' }),
  ];
  const window = periodWindow(longRange, 0);
  const series = buildSeries(longRange, window, 0, 15, false);
  // Every dated report is bucketed; the undated one is not invented into a day.
  assert.equal(series.reduce((sum, p) => sum + p.total, 0), 3);
  assert.equal(buildSeries([longRange[3]], window, 0, 15, false).length, 0);
});

test('custom date range: from/to inclusive, reversed swapped, previous = same length before', () => {
  const range = customDateRange('2026-12-10', '2026-12-05');
  assert.ok(range);
  assert.equal(range.from, '2026-12-05');
  assert.equal(range.to, '2026-12-10');
  assert.equal(range.days, 6);
  assert.equal(customDateRange('2026-12-05', ''), null);
  assert.equal(customDateRange('2026-02-30', '2026-12-05'), null);

  const rows = [
    report({ assignmentDate: '04-12-2026', operationDate: '04-12-2026' }), // previous window
    report({ assignmentDate: '05-12-2026', operationDate: '05-12-2026' }), // first day
    report({ assignmentDate: '10-12-2026', operationDate: '10-12-2026' }), // last day
    report({ assignmentDate: '11-12-2026', operationDate: '11-12-2026' }), // after
    report({ assignmentDate: '', operationDate: '', monthYear: '', createdAt: '' }),
  ];
  const filters = { ...DEFAULT_INDICATOR_FILTERS, periodDays: 0 as const, dateFrom: '2026-12-05', dateTo: '2026-12-10' };
  const window = indicatorWindow(rows, filters);
  assert.equal(filterReports(rows, filters, 15, window, 'current').length, 2);
  assert.equal(filterReports(rows, filters, 15, window, 'previous').length, 1);
  const series = buildSeries(filterReports(rows, filters, 15, window), window, range.days, 15, false);
  assert.equal(series.length, 6);
  assert.equal(series.reduce((sum, p) => sum + p.total, 0), 2);
});

test('audit 2.0.77: undated not on time, negative delay clamped in average, groupBy أخرى', () => {
  const rows = [
    report({ assignmentDelayMinutes: 10 }),
    report({ assignmentDelayMinutes: -50 }),
    report({ operationDate: '', assignmentDate: '', monthYear: '', createdAt: '', assignmentDelayMinutes: 5 }),
  ];
  const kpis = computeKpis(rows, 15);
  assert.equal(kpis.onTime, 2);
  assert.equal(kpis.unknown, 1);
  assert.equal(kpis.avgDelayMinutes, 5); // (10 + 0 + 5) / 3
  const many = Array.from({ length: 12 }, (_, i) => report({ location: `حي ${i}` }));
  const groups = groupBy(many, 'location', 15);
  assert.equal(groups.length, 9);
  assert.equal(groups.at(-1)?.label, 'أخرى');
  assert.equal(groups.reduce((sum, g) => sum + g.total, 0), 12);
});
