import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyBrowserNotificationPayload,
  buildDailySummaryDeepLink,
  buildEmailSummaryMailtoUrl,
  buildEmailSummaryPayload,
  buildExceededReportDeepLink,
  buildExceededReportPushPayload,
  computeDailyBrowserSummaryStats,
  filterExceededReportsForPush,
  parseDailySummaryDeepLink,
  parseOpenReportDeepLink,
  sendEmailSummaryNotification,
  shouldDispatchDailyBrowserNotification,
} from './browserNotification';
import { INITIAL_SEED_REPORTS, type ReportRecord } from './reportLogic';

test('computes today registered count and delayed count accurately against threshold', () => {
  const now = new Date(2026, 10, 29, 17, 30, 0); // 29-11-2026
  const sampleReports: ReportRecord[] = [
    ...INITIAL_SEED_REPORTS, // all delayed (>15m) on 25-11, 28-11, 02-12
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'today-delayed',
      workOrder: '15027062099001',
      operationDate: '29-11-2026',
      assignmentDate: '29-11-2026',
      assignmentDelayMinutes: 24,
      monthYear: '11-2026',
      createdAt: '2026-11-29T09:15:00',
    },
    {
      ...INITIAL_SEED_REPORTS[0],
      id: 'today-ontime',
      workOrder: '15027062099002',
      operationDate: '29-11-2026',
      assignmentDate: '29-11-2026',
      assignmentDelayMinutes: 8,
      monthYear: '11-2026',
      createdAt: '2026-11-29T10:00:00',
    },
  ];

  const stats = computeDailyBrowserSummaryStats(sampleReports, 15, now);
  assert.equal(stats.todayDDMMYYYY, '29-11-2026');
  assert.equal(stats.todayISO, '2026-11-29');
  assert.equal(stats.monthYear, '11-2026');
  assert.equal(stats.todayCount, 2);
  assert.equal(stats.todayDelayedCount, 1);
  assert.equal(stats.totalDelayedCount, 4);
});

test('builds notification payload and deep-link URL that roundtrips cleanly', () => {
  const now = new Date(2026, 10, 29, 17, 15, 0);
  const payload = buildDailyBrowserNotificationPayload(
    INITIAL_SEED_REPORTS,
    15,
    now,
    'https://example.com/app'
  );

  assert.match(payload.title, /29-11-2026/);
  assert.match(payload.body, /المسجلة اليوم: 0/);
  assert.match(payload.body, /إجمالي المتأخرة: 3/);
  assert.ok(payload.url.startsWith('https://example.com/app?'));

  const parsedUrl = new URL(payload.url);
  assert.equal(parsedUrl.hash, '#reports-table');

  const parsed = parseDailySummaryDeepLink(parsedUrl.search);
  assert.ok(parsed);
  assert.equal(parsed.active, true);
  assert.equal(parsed.dateDDMMYYYY, '29-11-2026');
  assert.equal(parsed.monthYear, '11-2026');
  assert.equal(parsed.focus, 'delayed');

  const directToday = buildDailySummaryDeepLink('https://example.com/', {
    dateDDMMYYYY: '29-11-2026',
    monthYear: '11-2026',
    focus: 'today',
  });
  const parsedToday = parseDailySummaryDeepLink(new URL(directToday).search);
  assert.equal(parsedToday?.focus, 'today');
  assert.equal(parseDailySummaryDeepLink('?foo=bar'), null);
});

test('gates daily browser notification by enabled, permission, scheduled time, and single dispatch per day', () => {
  const morning = new Date(2026, 10, 29, 10, 0, 0);
  const evening = new Date(2026, 10, 29, 17, 5, 0);

  assert.equal(
    shouldDispatchDailyBrowserNotification({
      enabled: false,
      scheduledTimeHHMM: '17:00',
      lastSentDateISO: '',
      now: evening,
      permission: 'granted',
    }),
    false
  );

  assert.equal(
    shouldDispatchDailyBrowserNotification({
      enabled: true,
      scheduledTimeHHMM: '17:00',
      lastSentDateISO: '',
      now: evening,
      permission: 'default',
    }),
    false
  );

  assert.equal(
    shouldDispatchDailyBrowserNotification({
      enabled: true,
      scheduledTimeHHMM: '17:00',
      lastSentDateISO: '',
      now: morning,
      permission: 'granted',
    }),
    false
  );

  assert.equal(
    shouldDispatchDailyBrowserNotification({
      enabled: true,
      scheduledTimeHHMM: '17:00',
      lastSentDateISO: '',
      now: evening,
      permission: 'granted',
    }),
    true
  );

  // Already sent today -> do not duplicate
  assert.equal(
    shouldDispatchDailyBrowserNotification({
      enabled: true,
      scheduledTimeHHMM: '17:00',
      lastSentDateISO: '2026-11-29',
      now: evening,
      permission: 'granted',
    }),
    false
  );
});

test('builds exceeded 15-minute OS push payload and deep-link URL for direct report opening', () => {
  const report = INITIAL_SEED_REPORTS[0]; // 32 min delay, 15027062015550
  const payload = buildExceededReportPushPayload(report, 15, 'https://example.com/');

  assert.equal(payload.reportId, report.id);
  assert.equal(payload.workOrder, report.workOrder);
  assert.equal(payload.monthYear, report.monthYear);
  assert.equal(payload.delayMinutes, 32);
  assert.match(payload.title, /15 دقيقة/);
  assert.match(payload.title, /15027062015550/);
  assert.match(payload.body, /تجاوز بـ 17 د/);

  const parsedUrl = new URL(payload.url);
  assert.equal(parsedUrl.hash, `#report-${report.id}`);
  const parsed = parseOpenReportDeepLink(parsedUrl.search);
  assert.deepEqual(parsed, {
    active: true,
    reportId: report.id,
    workOrder: report.workOrder,
    monthYear: report.monthYear,
  });

  const standaloneLink = buildExceededReportDeepLink('https://example.com/', {
    reportId: 'rep-99',
    workOrder: '15027062099999',
    monthYear: '12-2026',
  });
  assert.equal(
    parseOpenReportDeepLink(new URL(standaloneLink).search)?.reportId,
    'rep-99'
  );
  assert.equal(parseOpenReportDeepLink('?other=1'), null);
});

test('filters exceeded reports for OS push without duplicating already-notified report delays', () => {
  const onTime: ReportRecord = {
    ...INITIAL_SEED_REPORTS[0],
    id: 'rep-ok',
    assignmentDelayMinutes: 15, // exactly at ceiling -> NOT exceeded
  };
  const exceeded1: ReportRecord = {
    ...INITIAL_SEED_REPORTS[0],
    id: 'rep-over-1',
    assignmentDelayMinutes: 22,
  };
  const exceeded2: ReportRecord = {
    ...INITIAL_SEED_REPORTS[1],
    id: 'rep-over-2',
    assignmentDelayMinutes: 19,
  };

  const firstPass = filterExceededReportsForPush(
    [onTime, exceeded1, exceeded2],
    15,
    new Set()
  );
  assert.equal(firstPass.pendingReports.length, 2);
  assert.deepEqual(
    firstPass.pendingReports.map((r) => r.id),
    ['rep-over-1', 'rep-over-2']
  );

  const secondPass = filterExceededReportsForPush(
    [onTime, exceeded1, exceeded2],
    15,
    new Set(firstPass.nextNotifiedKeys)
  );
  assert.equal(secondPass.pendingReports.length, 0);

  // If report is edited and its delay increases further, it notifies again cleanly
  const editedExceeded: ReportRecord = {
    ...exceeded1,
    assignmentDelayMinutes: 28,
  };
  const editedPass = filterExceededReportsForPush(
    [editedExceeded],
    15,
    new Set(firstPass.nextNotifiedKeys)
  );
  assert.equal(editedPass.pendingReports.length, 1);
  assert.equal(editedPass.pendingReports[0].id, 'rep-over-1');
});

test('sendEmailSummaryNotification calls /api/send-email-summary and builds mailto fallback when unconfigured', async () => {
  const payload = buildEmailSummaryPayload(INITIAL_SEED_REPORTS, 15, 'youssef@example.com');
  const mailto = buildEmailSummaryMailtoUrl(payload);
  assert.ok(mailto.startsWith('mailto:youssef%40example.com?subject='));

  const invalid = await sendEmailSummaryNotification(INITIAL_SEED_REPORTS, 15, 'bad-email');
  assert.equal(invalid.sent, false);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        ok: false,
        configured: false,
        message: 'خدمة إرسال البريد التلقائي غير مضبوطة على الخادم.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const unconfigured = await sendEmailSummaryNotification(
      INITIAL_SEED_REPORTS,
      15,
      'youssef@example.com'
    );
    assert.equal(unconfigured.sent, false);
    assert.equal(unconfigured.configured, false);
    assert.ok(unconfigured.mailtoUrl?.startsWith('mailto:youssef%40example.com'));
    assert.ok((unconfigured.reportText || '').length > 10);
  } finally {
    globalThis.fetch = originalFetch;
  }

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        configured: true,
        message: 'تم الإرسال بنجاح',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const sentRes = await sendEmailSummaryNotification(
      INITIAL_SEED_REPORTS,
      15,
      'youssef@example.com'
    );
    assert.equal(sentRes.sent, true);
    assert.equal(sentRes.configured, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('isReportOnLocalDay matches DD-MM-YYYY report dates (was always zero vs UTC ISO)', async () => {
  const { getLocalDateISO, isReportOnLocalDay } = await import('./browserNotification');
  // 00:30 local on 18-12-2026: UTC may still be 17-12 (Riyadh is UTC+3),
  // so the local day must come from local calendar fields, not toISOString.
  const local = new Date(2026, 11, 18, 0, 30, 0);
  assert.equal(getLocalDateISO(local), '2026-12-18');
  const report = { operationDate: '18-12-2026', assignmentDate: '17-12-2026' };
  assert.equal(isReportOnLocalDay(report, '18-12-2026', '2026-12-18'), true);
  assert.equal(isReportOnLocalDay(report, '17-12-2026', '2026-12-17'), true);
  assert.equal(isReportOnLocalDay(report, '19-12-2026', '2026-12-19'), false);
  // ISO-stored dates still match.
  assert.equal(
    isReportOnLocalDay({ operationDate: '2026-12-18', assignmentDate: '' }, '18-12-2026', '2026-12-18'),
    true
  );
});
