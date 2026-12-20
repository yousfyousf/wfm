import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createOwnerSessionStore } from './securityUtils.ts';
import { hashDeviceSecret } from './telemetryStore.ts';
import { WELCOME_PINNED_POST_ID, WELCOME_PINNED_POST_TEXT } from './socialStore.ts';

/**
 * Ephemeral-storage-loss simulation (v2.0.36): boot a real server, approve a
 * user (password + bound device) and edit the pinned post, download the full
 * backup, wipe DATA_DIR completely (a republish without DATABASE_URL),
 * reboot, prove the loss, then restore from the owner device copy + backup
 * file and prove the user is approved again with no new owner approval.
 */

const DEVICE_SECRET = 'd'.repeat(64);
const PASSWORD = 'correct horse battery';
const SIGNING_SECRET = 'storage-loss-simulation-signing-secret-0123456789';
const PINNED_TITLE = 'عنوان المالك المحفوظ';
const PINNED_TEXT = 'نص المنشور المثبت بعد تعديل المالك — يجب أن يبقى بعد إعادة النشر.';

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
  'storage loss simulation: wipe DATA_DIR, restore pinned from owner device + approvals from backup',
  { timeout: 180_000 },
  async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-storage-loss-'));
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    let child: ChildProcess | null = null;
    let serverLog = '';

    const startServer = async () => {
      serverLog = '';
      child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
        cwd: path.resolve(import.meta.dirname, '..'),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(port),
          DATA_DIR: dataDir,
          DASHBOARD_SECRET_KEY: SIGNING_SECRET,
          DATABASE_URL: '',
          SQL_HOST: '',
          SQL_USER: '',
          SQL_PASSWORD: '',
          SQL_DB_NAME: '',
          SQL_PORT: '',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout?.on('data', (d) => (serverLog += d));
      child.stderr?.on('data', (d) => (serverLog += d));
      for (let i = 0; i < 120; i += 1) {
        try {
          const res = await fetch(`${base}/api/version`);
          if (res.ok) return;
        } catch {
          // not up yet
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      throw new Error(`server did not start:\n${serverLog}`);
    };
    const stopServer = async () => {
      if (!child) return;
      const proc = child;
      child = null;
      proc.kill('SIGTERM');
      await Promise.race([
        new Promise((r) => proc.once('exit', r)),
        new Promise((r) => setTimeout(r, 5_000)),
      ]);
      proc.kill('SIGKILL');
    };
    const call = async (
      method: string,
      route: string,
      body?: unknown,
      headers: Record<string, string> = {}
    ): Promise<{ status: number; json: any; text: string }> => {
      const res = await fetch(`${base}${route}`, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        // raw text kept
      }
      return { status: res.status, json, text };
    };
    const mintOwnerToken = () =>
      createOwnerSessionStore({
        persistFilePath: path.join(dataDir, 'owner-sessions.json'),
        signingSecret: SIGNING_SECRET,
      }).createSession('owner@example.com', { isOwner: true });

    try {
      // ---- Boot 1: approve a user, edit the pinned post, add a post. ----
      await startServer();
      let ownerHeaders = { authorization: `Bearer ${mintOwnerToken()}` };

      let r = await call('POST', '/api/dashboard/user-requests', {
        userKey: 'dev_sim',
        deviceId: 'dev_sim',
        operatorName: 'مستخدم المحاكاة',
        operatorPhone: '0553333333',
        deviceSecretHash: hashDeviceSecret(DEVICE_SECRET),
        password: PASSWORD,
      });
      assert.equal(r.status, 200, r.text);
      r = await call('POST', '/api/dashboard/users/dev_sim/approve', {}, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.status, 'approved');

      // Owner edits the pinned welcome post (title + text).
      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      const pinnedBefore = r.json.posts.find((p: any) => p.id === WELCOME_PINNED_POST_ID);
      assert.ok(pinnedBefore, 'welcome pinned post exists');
      r = await call(
        'PATCH',
        `/api/dashboard/posts/${WELCOME_PINNED_POST_ID}`,
        { title: PINNED_TITLE, text: PINNED_TEXT, isPinned: true },
        ownerHeaders
      );
      assert.equal(r.status, 200, r.text);

      r = await call(
        'POST',
        '/api/dashboard/posts',
        { text: 'منشور عادي قبل فقد التخزين', isPinned: false },
        ownerHeaders
      );
      assert.equal(r.status, 201, r.text);
      const normalPostId = r.json.post.id as string;

      // system-status must warn clearly that no durable DB is configured.
      r = await call('GET', '/api/dashboard/system-status', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.databaseUrlConfigured, false);
      assert.equal(r.json.durableStorageConfigured, false);
      assert.ok(String(r.json.persistenceWarning || '').includes('DATABASE_URL'));

      // Non-owner cannot download the sensitive backup.
      r = await call('GET', '/api/dashboard/full-backup');
      assert.ok(r.status === 401 || r.status === 403, `expected auth failure, got ${r.status}`);

      // Owner downloads the full backup before the "update".
      r = await call('GET', '/api/dashboard/full-backup', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      const backup = r.json;
      assert.equal(backup.kind, 'wfm-full-server-backup');
      assert.ok(String(backup.warning).includes('حساس'));
      assert.ok(backup.counts.userApprovals >= 1);
      assert.ok(
        backup.data.userApprovals.some(
          (a: any) => a.userKey === 'dev_sim' && a.status === 'approved' && a.passwordHash
        ),
        'backup carries the approved user with credential hash'
      );
      assert.ok(
        backup.data.posts.some((p: any) => p.id === WELCOME_PINNED_POST_ID && p.text === PINNED_TEXT)
      );

      // ---- Republish without DATABASE_URL: DATA_DIR wiped entirely. ----
      await stopServer();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.mkdirSync(dataDir, { recursive: true });

      // ---- Boot 2: prove the loss. ----
      await startServer();
      ownerHeaders = { authorization: `Bearer ${mintOwnerToken()}` };

      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      const pinnedAfterWipe = r.json.posts.find((p: any) => p.id === WELCOME_PINNED_POST_ID);
      assert.ok(pinnedAfterWipe, 'factory pinned post recreated');
      assert.equal(pinnedAfterWipe.text, WELCOME_PINNED_POST_TEXT);
      assert.ok(!r.json.posts.some((p: any) => p.id === normalPostId), 'normal post lost');

      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_sim', operatorPhone: '0553333333', password: PASSWORD },
        { 'x-device-secret': DEVICE_SECRET }
      );
      assert.notEqual(r.status, 200, 'approved user is forgotten after wipe');

      // Non-owner cannot restore the pinned post or the backup.
      r = await call('POST', '/api/dashboard/pinned-post/restore', { text: PINNED_TEXT });
      assert.ok(r.status === 401 || r.status === 403);
      r = await call('POST', '/api/dashboard/full-backup/restore', { backup });
      assert.ok(r.status === 401 || r.status === 403);

      // ---- Restore 1: owner-device pinned copy (dashboard guard). ----
      r = await call(
        'POST',
        '/api/dashboard/pinned-post/restore',
        { title: PINNED_TITLE, text: PINNED_TEXT, authorName: 'إدارة نظام المتابعة' },
        ownerHeaders
      );
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.restored, true);
      assert.equal(r.json.post.text, PINNED_TEXT);

      // A second (stale) push must not overwrite the edited server post.
      r = await call(
        'POST',
        '/api/dashboard/pinned-post/restore',
        { title: 'قديم', text: 'نسخة جهاز قديمة لا يجب أن تكسب' },
        ownerHeaders
      );
      assert.equal(r.status, 409, r.text);
      assert.equal(r.json.code, 'already_edited');

      // ---- Restore 2: full backup safe-merge. ----
      r = await call(
        'POST',
        '/api/dashboard/full-backup/restore',
        { backup },
        ownerHeaders
      );
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.durableStorageConfigured, false);
      assert.ok(String(r.json.persistenceWarning || '').includes('DATABASE_URL'));

      // User is approved again — password + bound device work, no re-approval.
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_sim', operatorPhone: '0553333333', password: PASSWORD },
        { 'x-device-secret': DEVICE_SECRET }
      );
      assert.equal(r.status, 200, r.text);
      assert.ok(r.json.operatorToken);

      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      const pinnedFinal = r.json.posts.find((p: any) => p.id === WELCOME_PINNED_POST_ID);
      assert.equal(pinnedFinal.text, PINNED_TEXT);
      assert.equal(pinnedFinal.title, PINNED_TITLE);
      assert.ok(
        r.json.posts.some((p: any) => p.id === normalPostId),
        'normal post restored from backup'
      );
    } finally {
      await stopServer();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }
);
