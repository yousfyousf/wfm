import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createOwnerSessionStore } from './securityUtils.ts';
import { createUserApprovalStore, hashDeviceSecret } from './telemetryStore.ts';

const SECRET_A = 'a'.repeat(64);
const SECRET_B = 'b'.repeat(64);
const SECRET_LEGACY = 'c'.repeat(64);
const PASSWORD = 'correct horse battery';
const SIGNING_SECRET = 'operator-auth-api-test-secret';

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
  'operator auth API: approve once, password login, new-device binding, legacy setup, reset, suspend, lockout',
  { timeout: 120_000 },
  async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-operator-api-'));
    // Seed a legacy approved user without a password.
    const seed = createUserApprovalStore({
      persistFilePath: path.join(dataDir, 'user-approvals.json'),
    });
    seed.requestAccess({
      userKey: 'dev_legacy',
      deviceId: 'dev_legacy',
      operatorName: 'مستخدم قديم',
      operatorPhone: '0552222222',
      deviceSecretHash: hashDeviceSecret(SECRET_LEGACY),
    });
    seed.approveUser('dev_legacy', 'owner@example.com');
    const ownerSessions = createOwnerSessionStore({
      persistFilePath: path.join(dataDir, 'owner-sessions.json'),
      signingSecret: SIGNING_SECRET,
    });
    const ownerToken = ownerSessions.createSession('owner@example.com', { isOwner: true });

    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const child: ChildProcess = spawn(
      process.execPath,
      ['--import', 'tsx', 'server.ts'],
      {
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
      }
    );
    let serverLog = '';
    child.stdout?.on('data', (d) => (serverLog += d));
    child.stderr?.on('data', (d) => (serverLog += d));

    const call = async (
      method: string,
      route: string,
      body?: Record<string, unknown>,
      headers: Record<string, string> = {}
    ): Promise<{ status: number; json: any; text: string }> => {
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
        // keep raw text for assertions
      }
      return { status: res.status, json, text };
    };
    const ownerHeaders = { authorization: `Bearer ${ownerToken}` };

    try {
      // Wait for the server to accept requests.
      let ready = false;
      for (let i = 0; i < 100 && !ready; i += 1) {
        try {
          const res = await fetch(`${base}/api/version`);
          ready = res.ok;
        } catch {
          await new Promise((r) => setTimeout(r, 300));
        }
      }
      assert.ok(ready, `server did not start:\n${serverLog}`);

      // 1) Auto-sync: first registration needs name + phone only (password optional) and is approved automatically.
      let r = await call('POST', '/api/dashboard/user-requests', {
        userKey: 'dev_new',
        deviceId: 'dev_new',
        operatorName: 'أحمد محمد',
        deviceSecretHash: hashDeviceSecret(SECRET_A),
      });
      assert.equal(r.status, 400);
      assert.equal(r.json.code, 'registration_fields_required');

      r = await call('POST', '/api/dashboard/user-requests', {
        userKey: 'dev_new',
        deviceId: 'dev_new',
        operatorName: 'أحمد محمد',
        operatorPhone: '0551111111',
        deviceSecretHash: hashDeviceSecret(SECRET_A),
        password: PASSWORD,
      });
      assert.equal(r.status, 200);
      assert.equal(r.json.status, 'approved');
      assert.equal(r.json.hasPassword, true);
      assert.ok(!r.text.includes(PASSWORD));

      // 2) Dashboard lists the user without any password/hash leak.
      r = await call('GET', '/api/dashboard/user-requests', undefined, ownerHeaders);
      assert.equal(r.status, 200);
      const listed = r.json.requests.find((x: any) => x.userKey === 'dev_new');
      assert.equal(listed.operatorName, 'أحمد محمد');
      assert.equal(listed.operatorPhone, '0551111111');
      assert.equal(listed.hasPassword, true);
      assert.ok(listed.registeredAt);
      assert.ok(!r.text.includes(PASSWORD));
      assert.ok(!r.text.includes('passwordHash'));
      assert.ok(!r.text.includes('deviceSecretHash'));
      assert.ok(!r.text.includes('scrypt$'));

      // Auto-sync user appears in dashboard users list before any data sync.
      r = await call('GET', '/api/dashboard/users', undefined, ownerHeaders);
      assert.equal(r.status, 200);
      assert.ok(r.json.users.some((x: any) => x.userKey === 'dev_new'));

      // 3) Already auto-approved; owner approve is a no-op success.
      r = await call('POST', '/api/dashboard/users/dev_new/approve', {}, ownerHeaders);
      assert.equal(r.status, 200);
      assert.equal(r.json.status, 'approved');

      // Re-requesting access from the bound device does not re-pend approval.
      r = await call('POST', '/api/dashboard/user-requests', {
        userKey: 'dev_new',
        deviceId: 'dev_new',
        operatorName: 'أحمد محمد',
        operatorPhone: '0551111111',
        deviceSecretHash: hashDeviceSecret(SECRET_A),
      });
      assert.equal(r.json.status, 'approved');

      // 4) Owner approval activates the bound device directly (verified
      // device secret); a supplied wrong password is still rejected.
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_new', operatorPhone: '0551111111' },
        { 'x-device-secret': SECRET_A }
      );
      assert.equal(r.status, 200);
      assert.ok(r.json.operatorToken);

      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_new', operatorPhone: '0551111111', password: 'wrong password' },
        { 'x-device-secret': SECRET_A }
      );
      assert.equal(r.status, 401);
      assert.equal(r.json.code, 'invalid_credentials');

      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_new', operatorPhone: '0551111111', password: PASSWORD },
        { 'x-device-secret': SECRET_A }
      );
      assert.equal(r.status, 200);
      const operatorToken = r.json.operatorToken as string;
      assert.ok(operatorToken);

      // 5) Later entry is direct: valid token refreshes with no password and
      // no owner approval.
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_new', operatorPhone: '0551111111' },
        { 'x-device-secret': SECRET_A, 'x-operator-token': operatorToken }
      );
      assert.equal(r.status, 200);
      assert.ok(r.json.operatorToken);

      // 6) New device: wrong data rejected generically, correct data binds
      // and logs in without owner approval.
      const wrongPassword = await call(
        'POST',
        '/api/operator/login',
        {
          deviceId: 'dev_b',
          operatorName: 'أحمد محمد',
          operatorPhone: '0551111111',
          password: 'wrong password',
          deviceSecretHash: hashDeviceSecret(SECRET_B),
        },
        { 'x-device-secret': SECRET_B }
      );
      assert.equal(wrongPassword.status, 401);
      const wrongName = await call(
        'POST',
        '/api/operator/login',
        {
          deviceId: 'dev_b',
          operatorName: 'شخص آخر',
          operatorPhone: '0551111111',
          password: PASSWORD,
          deviceSecretHash: hashDeviceSecret(SECRET_B),
        },
        { 'x-device-secret': SECRET_B }
      );
      assert.equal(wrongName.status, 401);
      assert.equal(wrongName.json.code, wrongPassword.json.code);
      assert.equal(wrongName.json.error, wrongPassword.json.error);

      r = await call(
        'POST',
        '/api/operator/login',
        {
          deviceId: 'dev_b',
          operatorName: 'أحمد محمد',
          operatorPhone: '0551111111',
          password: PASSWORD,
          deviceSecretHash: hashDeviceSecret(SECRET_B),
        },
        { 'x-device-secret': SECRET_B }
      );
      assert.equal(r.status, 200);
      assert.ok(r.json.operatorToken);

      r = await call('GET', '/api/user-approval/status?userKey=dev_b', undefined, {
        'x-device-secret': SECRET_B,
      });
      assert.equal(r.json.status, 'approved');
      assert.equal(r.json.hasPassword, true);
      assert.ok(!r.text.includes('scrypt$'));

      // 7) Auto-sync: approved user without password syncs directly on the
      // bound device — no password setup, no owner approval.
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_legacy', operatorPhone: '0552222222' },
        { 'x-device-secret': SECRET_LEGACY }
      );
      assert.equal(r.status, 200);
      assert.ok(r.json.operatorToken);

      r = await call(
        'POST',
        '/api/operator/password/setup',
        { deviceId: 'dev_legacy', operatorPhone: '0552222222', password: PASSWORD },
        { 'x-device-secret': SECRET_LEGACY }
      );
      assert.equal(r.status, 200);
      assert.ok(r.json.operatorToken);

      // 8) Owner force-change, then reset; dashboard never shows the password.
      r = await call(
        'POST',
        '/api/dashboard/users/dev_new/password/reset',
        { mode: 'force-change' },
        ownerHeaders
      );
      assert.equal(r.status, 200);
      assert.equal(r.json.user.hasPassword, true);
      assert.equal(r.json.user.passwordResetRequired, true);
      assert.ok(!r.text.includes('scrypt$'));

      r = await call(
        'POST',
        '/api/operator/password/change',
        {
          deviceId: 'dev_new',
          operatorPhone: '0551111111',
          currentPassword: 'wrong password',
          newPassword: 'brand new password',
        },
        { 'x-device-secret': SECRET_A }
      );
      assert.equal(r.status, 401);

      r = await call(
        'POST',
        '/api/operator/password/change',
        {
          deviceId: 'dev_new',
          operatorPhone: '0551111111',
          currentPassword: PASSWORD,
          newPassword: 'brand new password',
        },
        { 'x-device-secret': SECRET_A }
      );
      assert.equal(r.status, 200);
      assert.ok(r.json.operatorToken);

      r = await call(
        'POST',
        '/api/dashboard/users/dev_new/password/reset',
        { mode: 'reset' },
        ownerHeaders
      );
      assert.equal(r.json.user.hasPassword, false);
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_new', operatorPhone: '0551111111' },
        { 'x-device-secret': SECRET_A }
      );
      // Auto-sync: after owner password reset the bound device still syncs.
      assert.equal(r.status, 200);
      assert.ok(r.json.operatorToken);

      // 9) Revoking approval blocks login everywhere.
      r = await call(
        'POST',
        '/api/operator/password/setup',
        { deviceId: 'dev_new', operatorPhone: '0551111111', password: PASSWORD },
        { 'x-device-secret': SECRET_A }
      );
      assert.equal(r.status, 200);
      r = await call('POST', '/api/dashboard/users/dev_new/suspend', {}, ownerHeaders);
      assert.equal(r.json.status, 'suspended');
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_new', operatorPhone: '0551111111', password: PASSWORD },
        { 'x-device-secret': SECRET_A }
      );
      assert.equal(r.status, 403);
      assert.equal(r.json.code, 'approval_suspended');
      r = await call(
        'POST',
        '/api/operator/login',
        {
          deviceId: 'dev_b',
          operatorName: 'أحمد محمد',
          operatorPhone: '0551111111',
          password: PASSWORD,
          deviceSecretHash: hashDeviceSecret(SECRET_B),
        },
        { 'x-device-secret': SECRET_B }
      );
      assert.equal(r.status, 401);
      assert.equal(r.json.code, 'invalid_credentials');

      // 10) Repeated wrong credential logins lock temporarily.
      for (let i = 0; i < 5; i += 1) {
        r = await call(
          'POST',
          '/api/operator/login',
          {
            deviceId: 'dev_lock',
            operatorName: 'مستخدم قديم',
            operatorPhone: '0552222222',
            password: 'wrong password',
            deviceSecretHash: hashDeviceSecret(SECRET_B),
          },
          { 'x-device-secret': SECRET_B }
        );
        assert.equal(r.status, 401);
      }
      r = await call(
        'POST',
        '/api/operator/login',
        {
          deviceId: 'dev_lock',
          operatorName: 'مستخدم قديم',
          operatorPhone: '0552222222',
          password: PASSWORD,
          deviceSecretHash: hashDeviceSecret(SECRET_B),
        },
        { 'x-device-secret': SECRET_B }
      );
      assert.equal(r.status, 429);
      assert.equal(r.json.code, 'credential_locked');
    } finally {
      child.kill('SIGTERM');
      await Promise.race([
        new Promise((r) => child.once('exit', r)),
        new Promise((r) => setTimeout(r, 5_000)),
      ]);
      if (!child.killed) child.kill('SIGKILL');
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }
);
