import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReportRecord } from './reportLogic.js';
import {
  buildComposioReportsSummary,
  filterEnabledComposioToolSlugs,
  isAllowedComposioMessageOrigin,
} from './composioService.js';

function makeReport(overrides: Partial<ReportRecord> = {}): ReportRecord {
  return {
    id: 'rep_1',
    contractor: 'الخريف',
    reportType: 'تسرب عداد',
    location: 'حائل',
    workOrder: 'WO-1001',
    operationDate: '01-12-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '08:05',
    assignmentDate: '01-12-2026',
    assignmentTime: '08:15',
    reportIssue: '',
    assignmentDelayMinutes: 10,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-01T08:15:00.000Z',
    ...overrides,
  };
}

test('buildComposioReportsSummary aggregates total, delayed, and recent reports accurately', () => {
  const reports: ReportRecord[] = [
    makeReport({ id: '1', workOrder: 'WO-101', assignmentDelayMinutes: 8, location: 'حائل' }),
    makeReport({ id: '2', workOrder: 'WO-102', assignmentDelayMinutes: 25, location: 'الشنّان' }),
  ];

  const { subject, summaryText } = buildComposioReportsSummary(reports, 15);
  assert.ok(subject.includes('(2 بلاغ)'));
  assert.ok(summaryText.includes('إجمالي البلاغات المسجلة: 2'));
  assert.ok(summaryText.includes('ضمن الحد المسموح: 1 | المتجاوزة لعتبة التأخير (15 د): 1'));
  assert.ok(summaryText.includes('WO-101'));
  assert.ok(summaryText.includes('WO-102'));
  assert.ok(summaryText.includes('الشنّان'));
  assert.ok(summaryText.includes('(متأخر)'));
});

test('isAllowedComposioMessageOrigin accepts strict matching window origin and localhost only', () => {
  assert.equal(isAllowedComposioMessageOrigin(''), false);
  assert.equal(isAllowedComposioMessageOrigin('https://evil-attacker.example.com'), false);
  assert.equal(isAllowedComposioMessageOrigin('http://localhost:3000'), true);

  const originalWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    location: { origin: 'https://ais-dev-example.europe-west2.run.app' },
  };
  try {
    assert.equal(
      isAllowedComposioMessageOrigin('https://ais-dev-example.europe-west2.run.app'),
      true
    );
    assert.equal(
      isAllowedComposioMessageOrigin('https://other-app.europe-west2.run.app'),
      false
    );
    assert.equal(isAllowedComposioMessageOrigin('https://evil-attacker.example.com'), false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('stored Google Composio tools are filtered while non-Google tools remain enabled', () => {
  assert.deepEqual(
    filterEnabledComposioToolSlugs([
      'GMAIL_SEND_EMAIL',
      'GOOGLECALENDAR_CREATE_EVENT',
      'GOOGLEDRIVE_CREATE_FILE_FROM_TEXT',
      'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL',
      'NOTION_CREATE_NOTION_PAGE',
      'GITHUB_GET_THE_AUTHENTICATED_USER',
    ]),
    [
      'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL',
      'NOTION_CREATE_NOTION_PAGE',
      'GITHUB_GET_THE_AUTHENTICATED_USER',
    ]
  );
  assert.deepEqual(filterEnabledComposioToolSlugs(null), []);
});
