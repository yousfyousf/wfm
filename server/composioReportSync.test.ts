import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveComposioReportSyncAction } from './composioReportSync.js';

test('report summary sync maps Slack to a channel message with the supplied summary', () => {
  const action = resolveComposioReportSyncAction({
    toolkitSlug: 'slack',
    target: '  #field-reports  ',
    subject: 'Daily summary',
    summaryText: 'Three delayed reports',
  });
  assert.deepEqual(action, {
    ok: true,
    toolSlug: 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL',
    argumentsPayload: {
      channel: '#field-reports',
      text: '*Daily summary*\n\nThree delayed reports',
    },
  });
});

test('report summary sync rejects all Google toolkit spellings with 403', () => {
  for (const toolkitSlug of ['google_drive', 'GoogleSheets', 'gmail']) {
    const result = resolveComposioReportSyncAction({
      toolkitSlug,
      target: '#general',
      subject: '',
      summaryText: '',
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.statusCode, 403);
  }
});

test('GitHub remains an integration but cannot report success for report-summary sync', () => {
  const result = resolveComposioReportSyncAction({
    toolkitSlug: 'github',
    target: '',
    subject: '',
    summaryText: 'report content',
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.statusCode, 400);
    assert.match(result.error, /لا يرسل تقارير/);
  }
});

test('non-Google apps without report sync support are rejected instead of running an unrelated tool', () => {
  const result = resolveComposioReportSyncAction({
    toolkitSlug: 'notion',
    target: '',
    subject: '',
    summaryText: 'report content',
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.statusCode, 400);
});

test('Slack report sync requires a channel target', () => {
  const result = resolveComposioReportSyncAction({
    toolkitSlug: 'slack',
    target: '  ',
    subject: '',
    summaryText: 'report content',
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.statusCode, 400);
});
