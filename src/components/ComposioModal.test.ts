import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isComposioAuthFailureMessage } from './ComposioModal.js';

test('Composio auth failure event and failed/error statuses are recognized', () => {
  assert.equal(isComposioAuthFailureMessage({ type: 'COMPOSIO_AUTH_FAILURE' }), true);
  assert.equal(isComposioAuthFailureMessage({ type: 'COMPOSIO_AUTH_SUCCESS', status: 'failed' }), true);
  assert.equal(isComposioAuthFailureMessage({ status: 'error' }), true);
  assert.equal(isComposioAuthFailureMessage({ type: 'COMPOSIO_AUTH_SUCCESS', status: 'success' }), false);
  assert.equal(isComposioAuthFailureMessage(null), false);
});

test('Google integration controls are removed while non-Google integrations remain', () => {
  const source = readFileSync(new URL('./ComposioModal.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /my_google|google-workspace-signin-btn|Google Sheets|Gmail|Google Calendar|Google Drive/);
  assert.doesNotMatch(source, /initGoogleWorkspaceAuth|signInWithGoogleWorkspace|uploadReportSummaryToUserDrive/);
  assert.match(source, /isGoogleToolkitSlug\(cleanSlug\)/);
  assert.match(source, /runComposioNaturalLanguageQuery/);
  assert.match(source, /handleRunNlQuery/);
  assert.match(source, /handleToggleToolActivation/);
  assert.doesNotMatch(source, /executeComposioTool|handleExecuteCustomTool|Direct Composio Tool Execution/);
  assert.doesNotMatch(source, /composio-quick-sync-form|Quick Report Summary Sync|syncReportsViaComposio/);
  assert.doesNotMatch(source, /JSON Arguments|Tool Slug:/);
  assert.match(source, /composio-no-allowlisted-tools/);
  assert.match(source, /No Composio tools are enabled by the server allowlist/);
  assert.match(source, /لا توجد أدوات Composio مفعّلة في قائمة السماح على الخادم/);
  assert.match(source, /Slack/);
  assert.match(source, /Notion/);
  assert.match(source, /GitHub/);
});
