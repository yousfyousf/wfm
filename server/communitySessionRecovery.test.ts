import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createOwnerSessionStore } from './securityUtils.ts';
import { hashDeviceSecret } from './telemetryStore.ts';
import { detectNewCommunityItems } from '../src/utils/communityNotifications.ts';

const SECRET_A = 'a'.repeat(64);
const SECRET_B = 'b'.repeat(64);
const SECRET_PENDING = 'd'.repeat(64);
const PASSWORD = 'correct horse battery';
const SUPERVISOR_PHONE = '966551111111';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

test(
  'community/chat: approved user posts+chats, unapproved rejected, stale token after secret change recovers via password, WhatsApp webhook stores pending only, never auto-registers',
  { timeout: 180_000 },
  async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-community-recovery-'));
    fs.writeFileSync(
      path.join(dataDir, 'whatsapp-settings.json'),
      JSON.stringify({ alertPhone: SUPERVISOR_PHONE, autoRegisterEnabled: true, confirmationsEnabled: true })
    );
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    let child: ChildProcess | null = null;
    let serverLog = '';

    const start = async (signingSecret: string) => {
      const ownerSessions = createOwnerSessionStore({
        persistFilePath: path.join(dataDir, 'owner-sessions.json'),
        signingSecret,
      });
      const ownerToken = ownerSessions.createSession('owner@example.com', { isOwner: true });
      child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
        cwd: path.resolve(import.meta.dirname, '..'),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(port),
          DATA_DIR: dataDir,
          DASHBOARD_SECRET_KEY: signingSecret,
          DATABASE_URL: '',
          SQL_HOST: '',
          SQL_USER: '',
          SQL_PASSWORD: '',
          SQL_DB_NAME: '',
          SQL_PORT: '',
          // No real WhatsApp sending in tests: replies fail silently,
          // execution + stored records are what we assert.
          WHATSAPP_CLOUD_API_TOKEN: '',
          WHATSAPP_PHONE_NUMBER_ID: '',
          WHATSAPP_APP_SECRET: 'test-whatsapp-app-secret',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout?.on('data', (d) => (serverLog += d));
      child.stderr?.on('data', (d) => (serverLog += d));
      for (let i = 0; i < 100; i += 1) {
        try {
          const res = await fetch(`${base}/api/version`);
          if (res.ok) return ownerToken;
        } catch {
          // not up yet
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      throw new Error(`server did not start:\n${serverLog}`);
    };
    const stop = async () => {
      if (!child) return;
      child.kill('SIGTERM');
      await Promise.race([
        new Promise((r) => child!.once('exit', r)),
        new Promise((r) => setTimeout(r, 5_000)),
      ]);
      if (!child.killed) child.kill('SIGKILL');
      child = null;
    };
    const call = async (
      method: string,
      route: string,
      body?: Record<string, unknown>,
      headers: Record<string, string> = {}
    ): Promise<{ status: number; json: any; text: string; cacheControl: string | null }> => {
      const res = await fetch(`${base}${route}`, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        // keep raw
      }
      return { status: res.status, json, text, cacheControl: res.headers.get('cache-control') };
    };
    const registerApproveLogin = async (
      ownerToken: string,
      deviceId: string,
      name: string,
      phone: string,
      secret: string
    ) => {
      let r = await call('POST', '/api/dashboard/user-requests', {
        userKey: deviceId,
        deviceId,
        operatorName: name,
        operatorPhone: phone,
        deviceSecretHash: hashDeviceSecret(secret),
        password: PASSWORD,
      });
      assert.equal(r.status, 200, r.text);
      r = await call('POST', `/api/dashboard/users/${deviceId}/approve`, {}, {
        authorization: `Bearer ${ownerToken}`,
      });
      assert.equal(r.status, 200, r.text);
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId, operatorPhone: phone, password: PASSWORD },
        { 'x-device-secret': secret }
      );
      assert.equal(r.status, 200, r.text);
      return { token: r.json.operatorToken as string, publicId: r.json.canonicalKey as string };
    };

    try {
      let ownerToken = await start('signing-secret-before-republish-0123456789');
      const alice = await registerApproveLogin(ownerToken, 'dev_alice', 'أحمد محمد', '0551111111', SECRET_A);
      const bob = await registerApproveLogin(ownerToken, 'dev_bob', 'سارة خالد', '0552222222', SECRET_B);
      const charlie = await registerApproveLogin(ownerToken, 'dev_charlie', 'خالد علي', '0554444444', 'c'.repeat(64));
      const aliceHeaders = { 'x-operator-token': alice.token, 'x-device-id': 'dev_alice' };

      // Approved user publishes and reads posts + chats.
      let r = await call('POST', '/api/posts', {
        deviceId: 'dev_alice',
        operatorName: 'أحمد محمد',
        operatorPhone: '0551111111',
        text: 'منشور تجريبي من مستخدم معتمد',
      }, aliceHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('GET', '/api/posts?deviceId=dev_alice', undefined, aliceHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(JSON.stringify(r.json).includes('منشور تجريبي'));
      const alicePost = r.json.posts.find((post: any) => post.text.includes('منشور تجريبي'));
      assert.ok(alicePost?.id);
      r = await call('GET', '/api/community/posts/read-state');
      assert.equal(r.status, 401, r.text);
      r = await call('GET', '/api/community/posts/read-state', undefined, aliceHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.initialized, false);
      r = await call('POST', '/api/community/posts/read-state', {
        postIds: [alicePost.id],
        lastSeenPostAt: alicePost.createdAt,
        initialized: true,
      }, aliceHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.seenPostIds.includes(alicePost.id), true);
      r = await call('GET', '/api/community/posts/read-state', undefined, {
        'x-operator-token': bob.token,
        'x-device-id': 'dev_bob',
      });
      assert.equal(r.status, 200, r.text);
      assert.deepEqual(r.json.seenPostIds, []);
      assert.equal(r.json.initialized, false);
      r = await call('POST', '/api/community/posts/read-state', { postIds: 'not-an-array' }, aliceHeaders);
      assert.equal(r.status, 400, r.text);
      r = await call('POST', '/api/chat/messages', {
        deviceId: 'dev_alice',
        recipientKey: bob.publicId,
        recipientName: 'سارة خالد',
        text: 'مرحباً من المحادثات',
      }, aliceHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('GET', '/api/chat/threads?deviceId=dev_bob', undefined, {
        'x-operator-token': bob.token,
        'x-device-id': 'dev_bob',
      });
      assert.equal(r.status, 200, r.text);
      assert.equal(r.cacheControl, 'no-store');
      assert.ok(JSON.stringify(r.json).includes('مرحباً من المحادثات'));
      r = await call(
        'GET',
        `/api/chat/messages?deviceId=dev_bob&peerKey=${encodeURIComponent(alice.publicId)}&limit=40`,
        undefined,
        { 'x-operator-token': bob.token, 'x-device-id': 'dev_bob' }
      );
      assert.equal(r.status, 200, r.text);
      assert.equal(r.cacheControl, 'no-store');
      assert.ok(JSON.stringify(r.json).includes('مرحباً من المحادثات'));

      // Groups are visible only to members; hidden-for-me is private to one
      // account, while the owner can inspect and restore the retained record.
      r = await call('POST', '/api/groups', {
        deviceId: 'dev_alice', operatorName: 'أحمد محمد', operatorPhone: '0551111111',
        title: 'مجموعة البلاغات', memberKeys: [bob.publicId],
      }, aliceHeaders);
      assert.equal(r.status, 201, r.text);
      const groupId = String(r.json.group.id);
      const bobHeaders = { 'x-operator-token': bob.token, 'x-device-id': 'dev_bob' };
      const charlieHeaders = { 'x-operator-token': charlie.token, 'x-device-id': 'dev_charlie' };
      r = await call('POST', `/api/groups/${groupId}/messages`, {
        deviceId: 'dev_alice', text: 'تحديث خاص بالمجموعة', clientTempId: 'group-http-1',
      }, aliceHeaders);
      assert.equal(r.status, 200, r.text);
      const groupMessageId = String(r.json.message.id);
      r = await call('GET', `/api/groups/${groupId}/messages?deviceId=dev_bob`, undefined, bobHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.messages.some((m: any) => m.id === groupMessageId), true);
      r = await call('GET', `/api/groups/${groupId}/messages?deviceId=dev_charlie`, undefined, charlieHeaders);
      assert.equal(r.status, 403, r.text);

      r = await call('POST', `/api/chat/messages/${groupMessageId}/hide`, {
        deviceId: 'dev_bob', scope: 'me',
      }, bobHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('GET', `/api/groups/${groupId}/messages?deviceId=dev_bob`, undefined, bobHeaders);
      assert.equal(r.json.messages.some((m: any) => m.id === groupMessageId), false);
      r = await call('GET', `/api/groups/${groupId}/messages?deviceId=dev_alice`, undefined, aliceHeaders);
      assert.equal(r.json.messages.some((m: any) => m.id === groupMessageId), true);
      r = await call('POST', `/api/chat/messages/${groupMessageId}/hide`, {
        deviceId: 'dev_bob', scope: 'everyone',
      }, bobHeaders);
      assert.equal(r.status, 403, r.text);

      r = await call('POST', `/api/chat/messages/${groupMessageId}/hide`, {
        deviceId: 'dev_alice', scope: 'everyone',
      }, aliceHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('GET', '/api/dashboard/groups', undefined, { authorization: `Bearer ${ownerToken}` });
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.groups.some((group: any) => group.id === groupId && group.messageCount === 1), true);
      r = await call('GET', '/api/dashboard/chats', undefined, { authorization: `Bearer ${ownerToken}` });
      assert.equal(r.status, 200, r.text);
      const archived = r.json.messages.find((m: any) => m.id === groupMessageId);
      assert.equal(archived.text, 'تحديث خاص بالمجموعة');
      assert.ok(archived.hiddenForEveryoneAt);
      assert.deepEqual(archived.hiddenForMeBy, [bob.publicId]);
      r = await call('POST', `/api/dashboard/chats/${groupMessageId}/restore`, {}, { authorization: `Bearer ${ownerToken}` });
      assert.equal(r.status, 200, r.text);
      r = await call('GET', `/api/groups/${groupId}/messages?deviceId=dev_bob`, undefined, bobHeaders);
      assert.equal(r.json.messages.some((m: any) => m.id === groupMessageId), true);

      // Auto-sync: registration approves automatically; only an owner suspension rejects.
      r = await call('POST', '/api/dashboard/user-requests', {
        userKey: 'dev_pending',
        deviceId: 'dev_pending',
        operatorName: 'مستخدم منتظر',
        operatorPhone: '0553333333',
        deviceSecretHash: hashDeviceSecret(SECRET_PENDING),
        password: PASSWORD,
      });
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.status, 'approved');
      r = await call('POST', '/api/dashboard/users/dev_pending/suspend', {}, { authorization: `Bearer ${ownerToken}` });
      assert.equal(r.status, 200, r.text);
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_pending', operatorPhone: '0553333333', password: PASSWORD },
        { 'x-device-secret': SECRET_PENDING }
      );
      assert.equal(r.status, 403, r.text);
      r = await call('GET', '/api/posts?deviceId=dev_pending', undefined, {
        'x-device-id': 'dev_pending',
      });
      assert.equal(r.status, 401);
      assert.equal(r.json.code, 'operator_token_required');

      // WhatsApp webhook (audit 17:13): messages are stored pending
      // for manual review ONLY — commands/reports never auto-register,
      // even from the supervisor number with autoRegisterEnabled set.
      const wa = (id: string, from: string, text: string) => {
        const payload = {
          entry: [{
            changes: [{
              value: {
                contacts: [{ wa_id: from, profile: { name: 'المشرف' } }],
                messages: [{ id, from, type: 'text', text: { body: text } }],
              },
            }],
          }],
        };
        const raw = JSON.stringify(payload);
        const signature =
          'sha256=' +
          crypto.createHmac('sha256', 'test-whatsapp-app-secret').update(raw).digest('hex');
        return call('POST', '/api/whatsapp/webhook', payload, {
          'x-hub-signature-256': signature,
        });
      };
      // Forged (unsigned) delivery claiming the supervisor number must be
      // refused and must not execute the command.
      r = await call('POST', '/api/whatsapp/webhook', {
        entry: [{
          changes: [{
            value: {
              contacts: [{ wa_id: SUPERVISOR_PHONE, profile: { name: 'المشرف' } }],
              messages: [{
                id: 'wamid.forged',
                from: SUPERVISOR_PHONE,
                type: 'text',
                text: { body: 'سجل قراءة فلوميتر\nالمنطقة: مزورة\nقبل: 1\nبعد: 2\nالتاريخ: 2026-12-16' },
              }],
            },
          }],
        }],
      });
      assert.equal(r.status, 403, r.text);
      r = await wa('wamid.flow1', SUPERVISOR_PHONE,
        'سجل قراءة فلوميتر\nالمنطقة: الروضة الجديدة\nقبل: 1000\nبعد: 1250\nالتاريخ: 2026-12-16');
      assert.equal(r.status, 200, r.text);
      // Duplicate + negative + missing + unauthorized sender must not execute.
      await wa('wamid.flowdup', SUPERVISOR_PHONE,
        'سجل قراءة فلوميتر\nالمنطقة: الروضة الجديدة\nقبل: 1000\nبعد: 1300\nالتاريخ: 2026-12-16');
      await wa('wamid.flowneg', SUPERVISOR_PHONE,
        'سجل قراءة فلوميتر\nالمنطقة: الروضة القديمة\nقبل: 500\nبعد: 400\nالتاريخ: 2026-12-16');
      await wa('wamid.flowmissing', SUPERVISOR_PHONE, 'سجل قراءة فلوميتر\nالمنطقة: الروضة القديمة');
      await wa('wamid.flowunauth', '966559999999',
        'سجل قراءة فلوميتر\nالمنطقة: القاعية\nقبل: 10\nبعد: 60\nالتاريخ: 2026-12-16');
      r = await wa('wamid.report1', SUPERVISOR_PHONE,
        'سجل بلاغ\nأمر العمل: WO-777\nالموقع: الروضة\nنوع البلاغ: تسرب مياه\nالمقاول: شركة المثال\nوقت الاستلام: 08:10\nوقت الإسناد: 08:20');
      assert.equal(r.status, 200, r.text);

      const importsFile = fs.existsSync(path.join(dataDir, 'whatsapp-imports.json'))
        ? fs.readFileSync(path.join(dataDir, 'whatsapp-imports.json'), 'utf8')
        : '';
      assert.ok(importsFile.includes('wamid.flow1'), 'webhook message stored pending');
      const workspacesPath = path.join(dataDir, 'user-workspaces.json');
      const workspacesText = fs.existsSync(workspacesPath)
        ? fs.readFileSync(workspacesPath, 'utf8')
        : '[]';
      assert.ok(!workspacesText.includes('whatsapp_command'), 'no flowmeter auto-registration');
      assert.ok(!workspacesText.includes('WO-777'), 'no report auto-registration');

      // Republish with a different signing secret (ephemeral-secret wipe):
      // the old token is rejected with the exact reported error, silent
      // refresh demands the password, and password login recovers fully.
      await stop();
      ownerToken = await start('signing-secret-after-republish-9876543210');
      r = await call('GET', '/api/posts?deviceId=dev_alice', undefined, aliceHeaders);
      assert.equal(r.status, 401, r.text);
      assert.equal(r.json.code, 'operator_token_required');
      assert.ok(String(r.json.error).includes('يلزم توثيق جلسة المستخدم'));
      // Bound-device secret recovers silently after approval/secret
      // change — no password re-entry, posts work again.
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_alice', operatorPhone: '0551111111' },
        { 'x-device-secret': SECRET_A, 'x-operator-token': alice.token }
      );
      assert.equal(r.status, 200, r.text);
      assert.ok(r.json.operatorToken);
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_alice', operatorPhone: '0551111111', password: PASSWORD },
        { 'x-device-secret': SECRET_A }
      );
      assert.equal(r.status, 200, r.text);
      const recoveredHeaders = {
        'x-operator-token': r.json.operatorToken as string,
        'x-device-id': 'dev_alice',
      };
      r = await call('GET', '/api/posts?deviceId=dev_alice', undefined, recoveredHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(JSON.stringify(r.json).includes('منشور تجريبي'));
      r = await call('GET', '/api/community/posts/read-state', undefined, recoveredHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.seenPostIds.includes(alicePost.id), true);
      assert.equal(r.json.initialized, true);
      const restoredReadStateNotifications = detectNewCommunityItems({
        posts: [alicePost],
        threads: [],
        ownKeys: new Set<string>(),
        seenPostIds: new Set<string>(r.json.seenPostIds),
        seenThreadSignatures: new Map<string, string>(),
        isBaseline: false,
        isPostsBaseline: false,
        isThreadsBaseline: true,
        lastSeenPostAt: r.json.lastSeenPostAt,
        language: 'ar',
      });
      assert.deepEqual(restoredReadStateNotifications.notifications, []);
      assert.equal(restoredReadStateNotifications.unreadPostsDelta, 0);
      r = await call('POST', '/api/posts', {
        deviceId: 'dev_alice',
        operatorName: 'أحمد محمد',
        operatorPhone: '0551111111',
        text: 'منشور بعد الاسترداد',
      }, recoveredHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('GET', '/api/chat/threads?deviceId=dev_alice', undefined, recoveredHeaders);
      assert.equal(r.status, 200, r.text);
    } finally {
      await stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }
);
