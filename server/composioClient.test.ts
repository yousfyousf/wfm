import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createComposioClient,
  resolveComposioCallbackUrl,
  sanitizeComposioId,
  sanitizeComposioUserId,
  sanitizeToolSlug,
  sanitizeToolkitSlug,
} from './composioClient.js';

test('sanitizers validate and reject unsafe slugs and IDs', () => {
  assert.equal(sanitizeToolkitSlug('  Gmail '), 'gmail');
  assert.equal(sanitizeToolkitSlug('google_drive-1'), 'google_drive-1');
  assert.equal(sanitizeToolkitSlug('../etc/passwd'), '');
  assert.equal(sanitizeToolkitSlug('a'), '');

  assert.equal(sanitizeToolSlug('gmail_send_email'), 'GMAIL_SEND_EMAIL');
  assert.equal(sanitizeToolSlug('DROP TABLE;'), '');

  assert.equal(sanitizeComposioId('ca_123456_abc'), 'ca_123456_abc');
  assert.equal(sanitizeComposioId('id with spaces'), '');
  assert.equal(sanitizeComposioId('a/b'), '');

  assert.equal(sanitizeComposioUserId('  +966 500/123 '), '_966_500_123');
  assert.equal(sanitizeComposioUserId('', 'fallback_op'), 'fallback_op');
});

test('resolveComposioCallbackUrl prefers valid APP_URL and strips trailing slash', () => {
  assert.equal(
    resolveComposioCallbackUrl('https://ais-dev-example.run.app/', 'http://localhost:3000'),
    'https://ais-dev-example.run.app/api/composio/callback'
  );
  assert.equal(
    resolveComposioCallbackUrl('MY_APP_URL', 'https://ais-pre-example.run.app'),
    'https://ais-pre-example.run.app/api/composio/callback'
  );
  assert.equal(resolveComposioCallbackUrl('', ''), '/api/composio/callback');
});

test('getStatus returns unconfigured state without calling Composio API when key is missing', async () => {
  let called = false;
  const client = createComposioClient({
    getEnv: () => ({ COMPOSIO_API_KEY: '', APP_URL: 'https://app.run.app' }),
    fetchImpl: async () => {
      called = true;
      throw new Error('should not be called');
    },
  });

  const status = await client.getStatus({ userId: 'op_1' });
  assert.equal(called, false);
  assert.equal(status.configured, false);
  assert.equal(status.userId, 'op_1');
  assert.equal(status.callbackUrl, 'https://app.run.app/api/composio/callback');
  assert.equal(status.connectedCount, 0);
  assert.ok(status.toolkits.length >= 6);
});

test('getStatus merges active connections and extra connected toolkits', async () => {
  const client = createComposioClient({
    getEnv: () => ({
      COMPOSIO_API_KEY: 'comp_test_secret',
      APP_URL: 'https://app.run.app',
    }),
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes('/connected_accounts')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ca_gmail_1',
                toolkit: { slug: 'gmail' },
                status: 'ACTIVE',
                user_id: 'op_1',
                auth_config: { id: 'ac_gmail' },
              },
              {
                id: 'ca_trello_1',
                toolkit_slug: 'trello',
                status: 'ACTIVE',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            { id: 'ac_gmail', toolkit: { slug: 'gmail' }, is_composio_managed: true },
            { id: 'ac_slack', toolkit: { slug: 'slack' }, is_composio_managed: true },
          ],
        }),
        { status: 200 }
      );
    },
  });

  const status = await client.getStatus({ userId: 'op_1' });
  assert.equal(status.configured, true);
  assert.equal(status.connectedCount, 2);
  const gmail = status.toolkits.find((t) => t.slug === 'gmail');
  assert.equal(gmail?.connected, true);
  assert.equal(gmail?.connectedAccountId, 'ca_gmail_1');
  const slack = status.toolkits.find((t) => t.slug === 'slack');
  assert.equal(slack?.connected, false);
  assert.equal(slack?.authConfigId, 'ac_slack');
  const trello = status.toolkits.find((t) => t.slug === 'trello');
  assert.equal(trello?.connected, true);
});

test('createConnectionLink auto-creates composio managed auth_config when absent and returns link', async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const client = createComposioClient({
    getEnv: () => ({
      COMPOSIO_API_KEY: 'comp_test_secret',
      APP_URL: 'https://app.run.app',
    }),
    fetchImpl: async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body });

      if (url.includes('/auth_configs?toolkit_slug=slack')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      if (url.endsWith('/auth_configs') && method === 'POST') {
        return new Response(
          JSON.stringify({ auth_config: { id: 'ac_slack_created' } }),
          { status: 201 }
        );
      }
      if (url.endsWith('/connected_accounts/link') && method === 'POST') {
        return new Response(
          JSON.stringify({
            redirect_url: 'https://connect.composio.dev/link/ln_xyz',
            connected_account_id: 'ca_pending_1',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    },
  });

  const res = await client.createConnectionLink({ toolkitSlug: 'slack', userId: 'user_42' });
  assert.equal(res.ok, true);
  assert.equal(res.authConfigId, 'ac_slack_created');
  assert.equal(res.redirectUrl, 'https://connect.composio.dev/link/ln_xyz');
  assert.equal(calls.length, 3);
  const linkBody = JSON.parse(calls[2].body || '{}');
  assert.equal(linkBody.auth_config_id, 'ac_slack_created');
  assert.equal(linkBody.user_id, 'user_42');
  assert.equal(linkBody.callback_url, 'https://app.run.app/api/composio/callback');
});

test('disconnectAccount validates ID and executes DELETE request', async () => {
  let deletedUrl = '';
  const client = createComposioClient({
    getEnv: () => ({ COMPOSIO_API_KEY: 'comp_test_secret' }),
    fetchImpl: async (input, init) => {
      deletedUrl = `${init?.method} ${String(input)}`;
      return new Response('{}', { status: 200 });
    },
  });

  const bad = await client.disconnectAccount('../bad');
  assert.equal(bad.ok, false);
  assert.equal(deletedUrl, '');

  const ok = await client.disconnectAccount('ca_12345');
  assert.equal(ok.ok, true);
  assert.ok(deletedUrl.endsWith('/connected_accounts/ca_12345'));
});

test('executeTool validates tool slug and forwards execution payload', async () => {
  const client = createComposioClient({
    getEnv: () => ({ COMPOSIO_API_KEY: 'comp_test_secret' }),
    fetchImpl: async (input, init) => {
      assert.ok(String(input).endsWith('/tools/execute/GMAIL_SEND_EMAIL'));
      const body = JSON.parse(String(init?.body || '{}'));
      assert.equal(body.user_id, 'op_1');
      assert.equal(body.arguments.recipient_email, 'ops@example.com');
      return new Response(
        JSON.stringify({ successful: true, data: { messageId: 'm_1' } }),
        { status: 200 }
      );
    },
  });

  const invalid = await client.executeTool({ toolSlug: 'bad/slug' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.statusCode, 400);

  const ok = await client.executeTool({
    toolSlug: 'gmail_send_email',
    userId: 'op_1',
    argumentsPayload: { recipient_email: 'ops@example.com' },
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.toolSlug, 'GMAIL_SEND_EMAIL');
});
