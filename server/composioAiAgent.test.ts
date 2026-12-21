import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFilteredReportStats,
  createComposioAiAgent,
  type CompactFieldReportInput,
} from './composioAiAgent';
import {
  CURATED_COMPOSIO_TOOLS,
  resolveTrustedComposioAiToolSlugs,
  resolveTrustedComposioToolSlug,
} from './composioClient';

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

test('resolveTrustedComposioAiToolSlugs rejects client attempts to expand the server allowlist', () => {
  assert.deepEqual(
    resolveTrustedComposioAiToolSlugs(
      'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL,UNLISTED_TOOL',
      ['SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL', 'GITHUB_GET_THE_AUTHENTICATED_USER', 'UNLISTED_TOOL']
    ),
    ['SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL']
  );
  assert.deepEqual(
    resolveTrustedComposioAiToolSlugs('GMAIL_SEND_EMAIL', ['SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL']),
    []
  );
});

test('manual execution policy accepts only curated tools explicitly enabled by the server', () => {
  const serverAllowlist =
    'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL,GITHUB_GET_THE_AUTHENTICATED_USER';
  assert.equal(
    resolveTrustedComposioToolSlug(serverAllowlist, 'slack_sends_a_message_to_a_slack_channel'),
    'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL'
  );
  assert.equal(
    resolveTrustedComposioToolSlug(serverAllowlist, 'NOTION_CREATE_NOTION_PAGE'),
    null
  );
  assert.equal(
    resolveTrustedComposioToolSlug('', 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL'),
    null
  );
  assert.equal(resolveTrustedComposioToolSlug(serverAllowlist, 'GMAIL_SEND_EMAIL'), null);
  assert.equal(resolveTrustedComposioToolSlug(serverAllowlist, 'SLACK/DELETE'), null);
});

test('catalogue slugs are explicit and an empty server allowlist disables all Composio AI tools', () => {
  const curatedSlugs = CURATED_COMPOSIO_TOOLS.map((tool) => tool.slug);
  assert.deepEqual(curatedSlugs, [
    'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL',
    'NOTION_CREATE_NOTION_PAGE',
    'GITHUB_GET_THE_AUTHENTICATED_USER',
  ]);
  assert.deepEqual(resolveTrustedComposioAiToolSlugs('', curatedSlugs), []);
  assert.deepEqual(resolveTrustedComposioAiToolSlugs(undefined, curatedSlugs), []);
});

test('empty server allowlist blocks execution even when the browser selects a curated tool', async () => {
  let executeCalls = 0;
  let generateCalls = 0;
  const trustedEnabledToolSlugs = resolveTrustedComposioAiToolSlugs('', ['GMAIL_SEND_EMAIL']);
  const agent = createComposioAiAgent({
    composioClient: {
      executeTool: async ({ toolSlug }) => {
        executeCalls += 1;
        return { ok: true, toolSlug, data: {} };
      },
    },
    getGeminiKey: () => 'local-test-key',
    generateContent: async () => {
      generateCalls += 1;
      if (generateCalls === 1) {
        return {
          functionCalls: [
            {
              id: 'call-disabled-by-empty-server-config',
              name: 'execute_composio_automation_tool',
              args: {
                toolSlug: 'GMAIL_SEND_EMAIL',
                argumentsJson: '{"recipient_email":"ops@example.com"}',
              },
            },
          ],
          candidates: [{ content: { role: 'model', parts: [] } }],
        };
      }
      return { text: 'التنفيذ معطّل.' };
    },
  });

  const result = await agent.runNaturalLanguageQuery({
    query: 'أرسل البريد',
    trustedEnabledToolSlugs,
  });
  assert.equal(executeCalls, 0);
  assert.equal(result.executedTools.length, 1);
  assert.equal(result.executedTools[0].ok, false);
  assert.match(result.executedTools[0].details, /غير مفعّلة/);
});

test('createComposioAiAgent rejects a model-requested Composio slug that is not enabled', async () => {
  let executeCalls = 0;
  let generateCalls = 0;
  const agent = createComposioAiAgent({
    composioClient: {
      executeTool: async ({ toolSlug }) => {
        executeCalls += 1;
        return { ok: true, toolSlug, data: {} };
      },
    },
    getGeminiKey: () => 'local-test-key',
    generateContent: async () => {
      generateCalls += 1;
      if (generateCalls === 1) {
        return {
          functionCalls: [
            {
              id: 'call-disabled',
              name: 'execute_composio_automation_tool',
              args: {
                toolSlug: 'GMAIL_SEND_EMAIL',
                argumentsJson: '{"recipient_email":"ops@example.com"}',
              },
            },
          ],
          candidates: [{ content: { role: 'model', parts: [] } }],
        };
      }
      return { text: 'لم يتم التنفيذ لأن الأداة غير مفعّلة.' };
    },
  });

  const result = await agent.runNaturalLanguageQuery({
    query: 'أرسل البريد',
    trustedEnabledToolSlugs: ['GOOGLECALENDAR_CREATE_EVENT'],
  });

  assert.equal(executeCalls, 0);
  assert.equal(result.ok, true);
  assert.equal(result.executedTools.length, 1);
  assert.equal(result.executedTools[0].toolName, 'GMAIL_SEND_EMAIL');
  assert.equal(result.executedTools[0].ok, false);
  assert.match(result.executedTools[0].details, /غير مفعّلة/);
});

test('createComposioAiAgent executes a Composio slug present in the enabled allowlist', async () => {
  const executedSlugs: string[] = [];
  let generateCalls = 0;
  const agent = createComposioAiAgent({
    composioClient: {
      executeTool: async ({ toolSlug }) => {
        executedSlugs.push(toolSlug);
        return { ok: true, toolSlug, data: {} };
      },
    },
    getGeminiKey: () => 'local-test-key',
    generateContent: async () => {
      generateCalls += 1;
      if (generateCalls === 1) {
        return {
          functionCalls: [
            {
              id: 'call-enabled',
              name: 'execute_composio_automation_tool',
              args: {
                toolSlug: 'slack_sends_a_message_to_a_slack_channel',
                argumentsJson: '{"channel":"#ops","text":"hello"}',
              },
            },
          ],
          candidates: [{ content: { role: 'model', parts: [] } }],
        };
      }
      return { text: 'تم الإرسال.' };
    },
  });

  const result = await agent.runNaturalLanguageQuery({
    query: 'أرسل رسالة إلى Slack',
    trustedEnabledToolSlugs: ['SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL'],
  });

  assert.deepEqual(executedSlugs, ['SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL']);
  assert.equal(result.ok, true);
  assert.equal(result.executedTools.length, 1);
  assert.equal(result.executedTools[0].ok, true);
});
