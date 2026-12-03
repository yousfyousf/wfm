import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFilteredReportStats,
  createComposioAiAgent,
  type CompactFieldReportInput,
} from './composioAiAgent';

const SAMPLE_REPORTS: CompactFieldReportInput[] = [
  {
    id: '1',
    workOrder: '15027062015550',
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
    location: 'حائل',
    operationDate: '28-11-2026',
    assignmentDelayMinutes: 32,
    assignmentIssue: 'تأخر في الإرسال',
    monthYear: '11-2026',
  },
  {
    id: '2',
    workOrder: '15027062015551',
    contractor: 'الخريف',
    reportType: 'كسر خط',
    location: 'الشملي',
    operationDate: '29-11-2026',
    assignmentDelayMinutes: 14,
    assignmentIssue: '',
    monthYear: '11-2026',
  },
  {
    id: '3',
    workOrder: '15027062015552',
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
    location: 'حائل',
    operationDate: '02-12-2026',
    assignmentDelayMinutes: 20,
    assignmentIssue: 'نقص فريق',
    monthYear: '12-2026',
  },
  {
    id: '4',
    workOrder: '15027062015553',
    contractor: 'مقاول آخر',
    reportType: 'انسداد',
    location: 'بقعاء',
    operationDate: '29-11-2026',
    assignmentDelayMinutes: 10,
    assignmentIssue: '',
    monthYear: '11-2026',
  },
];

test('computeFilteredReportStats filters by contractor, monthYear, and delay threshold (>15m)', () => {
  const stats = computeFilteredReportStats(
    SAMPLE_REPORTS,
    { contractor: 'الخريف', monthYear: '11-2026' },
    15
  );

  assert.equal(stats.total, 2);
  assert.equal(stats.delayed, 1);
  assert.equal(stats.onTime, 1);
  assert.equal(stats.avgDelayMinutes, 23);
  assert.equal(stats.maxDelayMinutes, 32);
  assert.equal(stats.topLocations.length, 2);
});

test('createComposioAiAgent returns HTTP 503 MISSING_GEMINI_API_KEY when GEMINI_API_KEY is missing', async () => {
  const agent = createComposioAiAgent({
    composioClient: {
      executeTool: async ({ toolSlug }) => ({ ok: true, toolSlug, data: {} }),
    },
    getGeminiKey: () => '',
  });

  const res = await agent.runNaturalLanguageQuery({
    query: 'تلخيص بلاغات مقاول الخريف لهذا الشهر',
    selectedMonth: '11-2026',
    reports: SAMPLE_REPORTS,
  });

  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 503);
  assert.equal(res.errorCode, 'MISSING_GEMINI_API_KEY');
});

test('createComposioAiAgent validates empty query input with HTTP 400', async () => {
  const agent = createComposioAiAgent({
    composioClient: {
      executeTool: async ({ toolSlug }) => ({ ok: true, toolSlug, data: {} }),
    },
    getGeminiKey: () => 'fake-key',
  });

  const res = await agent.runNaturalLanguageQuery({
    query: '   ',
    reports: SAMPLE_REPORTS,
  });

  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 400);
});
