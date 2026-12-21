import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createOwnerSessionStore } from './securityUtils.js';

const OWNER = 'youssef.i.ahmed.dev@gmail.com';
const STAFF = 'analyst@example.com';
const EXPORTER = 'exporter@example.com';
const ORDINARY = 'ordinary@example.com';
const SIGNING_SECRET = 'dashboard-rbac-api-test-signing-secret-0123456789';
const STAFF_PASSWORD = 'Correct-Horse-Battery-47';

async function startMockSmtp() {
  const messages: string[] = [];
  const server = net.createServer((socket) => {
    socket.write('220 localhost test smtp\r\n');
    let buffer = '';
    let inData = false;
    let dataLines: string[] = [];
    let authStep: 'login-user' | 'login-pass' | 'plain' | '' = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\r\n')) {
        const end = buffer.indexOf('\r\n');
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inData) {
          if (line === '.') {
            messages.push(dataLines.join('\r\n'));
            dataLines = [];
            inData = false;
            socket.write('250 queued\r\n');
          } else {
            dataLines.push(line.startsWith('..') ? line.slice(1) : line);
          }
          continue;
        }
        if (authStep === 'login-user') { authStep = 'login-pass'; socket.write('334 UGFzc3dvcmQ6\r\n'); continue; }
        if (authStep === 'login-pass' || authStep === 'plain') { authStep = ''; socket.write('235 authenticated\r\n'); continue; }
        if (/^EHLO\b|^HELO\b/i.test(line)) { socket.write('250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 5242880\r\n'); continue; }
        if (/^AUTH LOGIN/i.test(line)) { authStep = 'login-user'; socket.write('334 VXNlcm5hbWU6\r\n'); continue; }
        if (/^AUTH PLAIN\s+\S+/i.test(line)) { socket.write('235 authenticated\r\n'); continue; }
        if (/^AUTH PLAIN/i.test(line)) { authStep = 'plain'; socket.write('334 \r\n'); continue; }
        if (/^MAIL FROM:/i.test(line) || /^RCPT TO:/i.test(line) || /^RSET/i.test(line)) { socket.write('250 ok\r\n'); continue; }
        if (/^DATA/i.test(line)) { inData = true; socket.write('354 end with dot\r\n'); continue; }
        if (/^QUIT/i.test(line)) { socket.write('221 bye\r\n'); socket.end(); continue; }
        socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    port,
    messages,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

test('Dashboard RBAC and staff password/OTP HTTP routes enforce least privilege', { timeout: 120_000 }, async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-dashboard-rbac-api-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dataDir, 'registered-users.json'), JSON.stringify([
    {
      userKey: `email_${STAFF}`,
      email: STAFF,
      name: 'Test analyst',
      status: 'active',
      createdAt: '2026-12-20T12:00:00.000Z',
      addedBy: 'test-fixture',
    },
    {
      userKey: `email_${EXPORTER}`,
      email: EXPORTER,
      name: 'Test exporter',
      status: 'active',
      createdAt: '2026-12-20T12:00:00.000Z',
      addedBy: 'test-fixture',
    },
    {
      userKey: `email_${ORDINARY}`,
      email: ORDINARY,
      name: 'Ordinary user',
      status: 'active',
      createdAt: '2026-12-20T12:00:00.000Z',
      addedBy: 'test-fixture',
    },
  ]));
  const smtp = await startMockSmtp();
  t.after(smtp.close);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const sessionStore = createOwnerSessionStore({
    persistFilePath: path.join(dataDir, 'owner-sessions.json'),
    signingSecret: SIGNING_SECRET,
  });
  const ownerToken = sessionStore.createSession(OWNER, { isOwner: true });
  const staffToken = sessionStore.createSession(STAFF, { isOwner: false });
  const exporterToken = sessionStore.createSession(EXPORTER, { isOwner: false });
  let child: ChildProcess | null = null;
  let serverLog = '';

  const startServer = async (cloudRun = false, targetDataDir = dataDir) => {
    serverLog = '';
    child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        DATA_DIR: targetDataDir,
        DASHBOARD_SECRET_KEY: SIGNING_SECRET,
        RESEND_API_KEY: '',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtp.port),
        SMTP_USER: 'wfm-test-user',
        SMTP_PASS: 'wfm-test-password',
        SMTP_SECURE: 'false',
        SMTP_FROM: 'wfm-test@example.test',
        DATABASE_URL: '',
        SQL_HOST: '',
        SQL_USER: '',
        SQL_PASSWORD: '',
        SQL_DB_NAME: '',
        SQL_PORT: '',
        ...(cloudRun ? { K_SERVICE: 'wfm-rbac-test' } : { K_SERVICE: '' }),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', (data) => { serverLog += String(data); });
    child.stderr?.on('data', (data) => { serverLog += String(data); });
    for (let i = 0; i < 100; i += 1) {
      try {
        const response = await fetch(`${base}/api/version`);
        if (response.ok) return;
      } catch { /* wait for startup */ }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`WFM server did not start:\n${serverLog}`);
  };
  const stopServer = async () => {
    if (!child) return;
    const processToStop = child;
    child = null;
    processToStop.kill('SIGTERM');
    await Promise.race([
      new Promise<void>((resolve) => processToStop.once('exit', () => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
    ]);
    processToStop.kill('SIGKILL');
  };
  const call = async (token: string, method: string, route: string, body?: unknown) => {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* keep body for assertions */ }
    return { status: response.status, json, text };
  };
  const callPublic = async (method: string, route: string, body?: unknown) => {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* keep body for assertions */ }
    return { status: response.status, json, text };
  };
  const requestOwnerOtp = async () => {
    const count = smtp.messages.length;
    const result = await callPublic('POST', '/api/dashboard/request-otp', { email: OWNER, purpose: 'first-login' });
    assert.equal(result.status, 200, result.text);
    for (let i = 0; i < 100 && smtp.messages.length === count; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
    const message = smtp.messages.slice(count).join('\n');
    const code = message.match(/\b(\d{6})\b/)?.[1];
    assert.ok(code, 'mock SMTP should receive owner OTP only');
    assert.match(message.toLowerCase(), new RegExp(OWNER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    return { result, code };
  };
  t.after(stopServer);

  await startServer();
  const ownerRole = await call(ownerToken, 'POST', '/api/dashboard/access/roles', {
    nameAr: 'مشاهد بيانات',
    nameEn: 'Data Viewer',
    permissions: ['users.view', 'community.posts.view'],
  });
  assert.equal(ownerRole.status, 201, ownerRole.text);
  const roleId = ownerRole.json.role.id as string;

  const assigned = await call(ownerToken, 'PUT', '/api/dashboard/access/assignments', { email: STAFF, roleId });
  assert.equal(assigned.status, 200, assigned.text);
  const ownerAssignment = await call(ownerToken, 'PUT', '/api/dashboard/access/assignments', { email: OWNER, roleId });
  assert.equal(ownerAssignment.status, 400, ownerAssignment.text);
  const invalidPermission = await call(ownerToken, 'POST', '/api/dashboard/access/roles', {
    nameAr: 'دور غير صالح',
    nameEn: 'Invalid role',
    permissions: ['users.view', 'users.admin'],
  });
  assert.equal(invalidPermission.status, 400, invalidPermission.text);
  const exportOnlyRole = await call(ownerToken, 'POST', '/api/dashboard/access/roles', {
    nameAr: 'تصدير فقط',
    nameEn: 'Export only',
    permissions: ['users.export'],
  });
  assert.equal(exportOnlyRole.status, 201, exportOnlyRole.text);
  const exporterRoleId = exportOnlyRole.json.role.id as string;
  const exporterAssignment = await call(ownerToken, 'PUT', '/api/dashboard/access/assignments', { email: EXPORTER, roleId: exporterRoleId });
  assert.equal(exporterAssignment.status, 200, exporterAssignment.text);

  const staffPermissions = await call(staffToken, 'GET', '/api/dashboard/access/permissions');
  assert.equal(staffPermissions.status, 200, staffPermissions.text);
  assert.deepEqual(staffPermissions.json.permissions, ['community.posts.view', 'users.view']);
  assert.equal(staffPermissions.json.permissions.includes('users.export'), false);
  const staffUsers = await call(staffToken, 'GET', '/api/dashboard/staff/users');
  assert.equal(staffUsers.status, 200, staffUsers.text);
  assert.ok(Array.isArray(staffUsers.json.users));
  const staffExport = await call(staffToken, 'GET', '/api/dashboard/staff/users/export');
  assert.equal(staffExport.status, 403, staffExport.text);
  const staffPostView = await call(staffToken, 'GET', '/api/dashboard/posts');
  assert.equal(staffPostView.status, 200, staffPostView.text);
  const staffPostCreate = await call(staffToken, 'POST', '/api/dashboard/posts', { title: 'No permission', text: 'No permission' });
  assert.equal(staffPostCreate.status, 403, staffPostCreate.text);
  const staffPostEdit = await call(staffToken, 'PATCH', '/api/dashboard/posts/not-a-real-post', { text: 'No permission' });
  assert.equal(staffPostEdit.status, 403, staffPostEdit.text);
  const staffPostDelete = await call(staffToken, 'DELETE', '/api/dashboard/posts/not-a-real-post');
  assert.equal(staffPostDelete.status, 403, staffPostDelete.text);
  const staffCommentDelete = await call(staffToken, 'DELETE', '/api/dashboard/posts/not-a-real-post/comments/not-a-real-comment');
  assert.equal(staffCommentDelete.status, 403, staffCommentDelete.text);
  const exporterPermissions = await call(exporterToken, 'GET', '/api/dashboard/access/permissions');
  assert.equal(exporterPermissions.status, 200, exporterPermissions.text);
  assert.deepEqual(exporterPermissions.json.permissions, ['users.export']);
  const exporterSummaries = await call(exporterToken, 'GET', '/api/dashboard/staff/users');
  assert.equal(exporterSummaries.status, 403, exporterSummaries.text);
  const exporterData = await call(exporterToken, 'GET', '/api/dashboard/staff/users/export');
  assert.equal(exporterData.status, 200, exporterData.text);
  const staffCreateRole = await call(staffToken, 'POST', '/api/dashboard/access/roles', {
    nameAr: 'تصعيد',
    nameEn: 'Escalation',
    permissions: ['users.export'],
  });
  assert.equal(staffCreateRole.status, 403, staffCreateRole.text);
  const staffAssignSelf = await call(staffToken, 'PUT', '/api/dashboard/access/assignments', { email: STAFF, roleId });
  assert.equal(staffAssignSelf.status, 403, staffAssignSelf.text);
  const staffRoles = await call(staffToken, 'GET', '/api/dashboard/access/roles');
  assert.equal(staffRoles.status, 403, staffRoles.text);

  const beforeUnknownRequests = smtp.messages.length;
  const ordinaryOtp = await callPublic('POST', '/api/dashboard/request-otp', { email: ORDINARY, purpose: 'first-login' });
  const staffOtp = await callPublic('POST', '/api/dashboard/request-otp', { email: STAFF, purpose: 'first-login' });
  const unknownOtp = await callPublic('POST', '/api/dashboard/request-otp', { email: 'not-registered@example.com', purpose: 'first-login' });
  assert.equal(ordinaryOtp.status, 200, ordinaryOtp.text);
  assert.equal(staffOtp.status, 200, staffOtp.text);
  assert.equal(unknownOtp.status, 200, unknownOtp.text);
  assert.equal(ordinaryOtp.json.message, unknownOtp.json.message, 'OTP request must not disclose ordinary account registration');
  assert.equal(staffOtp.json.message, unknownOtp.json.message, 'OTP request must not disclose Dashboard staff role');
  assert.equal(smtp.messages.length, beforeUnknownRequests, 'only owner OTP may send email; non-owner requests must not send email');
  const nonOwnerOtpVerify = await callPublic('POST', '/api/dashboard/verify-otp', { email: STAFF, code: '123456' });
  assert.equal(nonOwnerOtpVerify.status, 401, nonOwnerOtpVerify.text);
  assert.equal(nonOwnerOtpVerify.json.sessionToken, undefined, 'non-owner OTP cannot create a Dashboard session');

  const ownerOtp = await requestOwnerOtp();
  const ownerOtpVerify = await callPublic('POST', '/api/dashboard/verify-otp', { email: OWNER, code: ownerOtp.code, stayDays: 7 });
  assert.equal(ownerOtpVerify.status, 200, ownerOtpVerify.text);
  assert.equal(ownerOtpVerify.json.isOwner, true);
  assert.ok(ownerOtpVerify.json.sessionToken);
  const ownerOtpReplay = await callPublic('POST', '/api/dashboard/verify-otp', { email: OWNER, code: ownerOtp.code });
  assert.equal(ownerOtpReplay.status, 401, ownerOtpReplay.text || 'owner OTP is also consumed once');

  const ownerPassword = 'Owner-Password-Strong-47';
  const ownerPasswordSetup = await call(ownerOtpVerify.json.sessionToken, 'POST', '/api/dashboard/set-password', { password: ownerPassword });
  assert.equal(ownerPasswordSetup.status, 200, ownerPasswordSetup.text);
  assert.equal(typeof ownerPasswordSetup.json.credential, 'string');
  const ownerPasswordLogin = await callPublic('POST', '/api/dashboard/password-login', {
    email: OWNER,
    password: ownerPassword,
    credential: ownerPasswordSetup.json.credential,
    stayDays: 7,
  });
  assert.equal(ownerPasswordLogin.status, 200, ownerPasswordLogin.text);
  assert.equal(ownerPasswordLogin.json.isOwner, true);
  assert.ok(ownerPasswordLogin.json.sessionToken);
  const ownerWrongPassword = await callPublic('POST', '/api/dashboard/password-login', {
    email: OWNER,
    password: 'Wrong-Owner-Password-47',
    credential: ownerPasswordSetup.json.credential,
  });
  assert.equal(ownerWrongPassword.status, 401, ownerWrongPassword.text);

  const noOwnerSessionCode = await callPublic('POST', '/api/dashboard/staff/password/recovery-code', { email: STAFF });
  assert.equal(noOwnerSessionCode.status, 401, noOwnerSessionCode.text);
  const staffCannotIssueCode = await call(staffToken, 'POST', '/api/dashboard/staff/password/recovery-code', { email: STAFF });
  assert.equal(staffCannotIssueCode.status, 403, staffCannotIssueCode.text);

  const beforeStaffCodeEmail = smtp.messages.length;
  const initialCodeResult = await call(ownerToken, 'POST', '/api/dashboard/staff/password/recovery-code', { email: STAFF });
  assert.equal(initialCodeResult.status, 200, initialCodeResult.text);
  assert.equal(initialCodeResult.json.purpose, 'initial-setup');
  assert.equal(typeof initialCodeResult.json.code, 'string');
  assert.ok(initialCodeResult.json.expiresAt);
  assert.equal(smtp.messages.length, beforeStaffCodeEmail, 'owner-issued staff code must not send email automatically');

  const weakPassword = await callPublic('POST', '/api/dashboard/staff/set-password', {
    email: STAFF,
    setupToken: initialCodeResult.json.code,
    password: 'weakpass',
  });
  assert.equal(weakPassword.status, 400, weakPassword.text);
  const wrongCode = await callPublic('POST', '/api/dashboard/staff/set-password', {
    email: STAFF,
    setupToken: `${initialCodeResult.json.code}wrong`,
    password: STAFF_PASSWORD,
  });
  assert.equal(wrongCode.status, 401, wrongCode.text);
  const setup = await callPublic('POST', '/api/dashboard/staff/set-password', {
    email: STAFF,
    setupToken: initialCodeResult.json.code,
    password: STAFF_PASSWORD,
    stayDays: 7,
  });
  assert.equal(setup.status, 200, setup.text);
  assert.equal(setup.json.isOwner, false);
  assert.ok(setup.json.sessionToken);
  const setupCodeReplay = await callPublic('POST', '/api/dashboard/staff/set-password', {
    email: STAFF,
    setupToken: initialCodeResult.json.code,
    password: 'Another-Strong-Password-99',
  });
  assert.equal(setupCodeReplay.status, 401, setupCodeReplay.text || 'manual setup code must be consumed once');

  const storedStaffCredential = fs.readFileSync(path.join(dataDir, 'dashboard-staff-auth.json'), 'utf8');
  assert.equal(storedStaffCredential.includes(STAFF_PASSWORD), false, 'plaintext staff password must never be persisted');
  assert.match(storedStaffCredential, /scrypt\$/);
  const staffPasswordWrong = await callPublic('POST', '/api/dashboard/password-login', { email: STAFF, password: 'Wrong-Password-Value-1' });
  assert.equal(staffPasswordWrong.status, 401, staffPasswordWrong.text);
  const staffPasswordRight = await callPublic('POST', '/api/dashboard/password-login', { email: STAFF, password: STAFF_PASSWORD, stayDays: 7 });
  assert.equal(staffPasswordRight.status, 200, staffPasswordRight.text);
  assert.equal(staffPasswordRight.json.isOwner, false);
  const staffSessionAccess = await call(staffPasswordRight.json.sessionToken, 'GET', '/api/dashboard/access/permissions');
  assert.deepEqual(staffSessionAccess.json.permissions, ['community.posts.view', 'users.view']);

  await stopServer();
  await startServer();
  const beforeRepeatedStaffOtp = smtp.messages.length;
  const repeatedStaffOtp = await callPublic('POST', '/api/dashboard/request-otp', { email: STAFF, purpose: 'password-recovery' });
  assert.equal(repeatedStaffOtp.status, 200, repeatedStaffOtp.text);
  assert.equal(smtp.messages.length, beforeRepeatedStaffOtp, 'staff sign-in or recovery never triggers email OTP');
  const staffOtpLoginBypass = await callPublic('POST', '/api/dashboard/verify-otp', { email: STAFF, code: '654321' });
  assert.equal(staffOtpLoginBypass.status, 401, staffOtpLoginBypass.text);
  const passwordOnlyAfterRestart = await callPublic('POST', '/api/dashboard/password-login', { email: STAFF, password: STAFF_PASSWORD });
  assert.equal(passwordOnlyAfterRestart.status, 200, passwordOnlyAfterRestart.text);
  assert.equal(passwordOnlyAfterRestart.json.isOwner, false);

  const beforeRecoveryEmail = smtp.messages.length;
  const recoveryCode = await call(ownerToken, 'POST', '/api/dashboard/staff/password/recovery-code', { email: STAFF });
  assert.equal(recoveryCode.status, 200, recoveryCode.text);
  assert.equal(recoveryCode.json.purpose, 'password-recovery');
  assert.ok(recoveryCode.json.expiresAt);
  assert.equal(smtp.messages.length, beforeRecoveryEmail, 'staff password recovery uses an owner-issued manual code, not email');
  const badRecoveryCode = await callPublic('POST', '/api/dashboard/staff/set-password', {
    email: STAFF,
    setupToken: 'not-the-issued-code'.padEnd(43, 'x'),
    password: 'Another-Strong-Password-99',
  });
  assert.equal(badRecoveryCode.status, 401, badRecoveryCode.text);
  const reset = await callPublic('POST', '/api/dashboard/staff/set-password', {
    email: STAFF,
    setupToken: recoveryCode.json.code,
    password: 'Another-Strong-Password-99',
    stayDays: 7,
  });
  assert.equal(reset.status, 200, reset.text);
  const recoveryCodeReplay = await callPublic('POST', '/api/dashboard/staff/set-password', {
    email: STAFF,
    setupToken: recoveryCode.json.code,
    password: 'Third-Strong-Password-33',
  });
  assert.equal(recoveryCodeReplay.status, 401, recoveryCodeReplay.text || 'manual recovery code must be consumed once');
  const oldPassword = await callPublic('POST', '/api/dashboard/password-login', { email: STAFF, password: STAFF_PASSWORD });
  assert.equal(oldPassword.status, 401, oldPassword.text);
  const newPassword = await callPublic('POST', '/api/dashboard/password-login', { email: STAFF, password: 'Another-Strong-Password-99' });
  assert.equal(newPassword.status, 200, newPassword.text);
  assert.equal(newPassword.json.isOwner, false);
  const permissionsAfterReset = await call(newPassword.json.sessionToken, 'GET', '/api/dashboard/access/permissions');
  assert.deepEqual(permissionsAfterReset.json.permissions, ['community.posts.view', 'users.view'], 'password reset must retain the existing role permissions');
  const staffRoleEscalationAfterReset = await call(newPassword.json.sessionToken, 'POST', '/api/dashboard/access/roles', {
    nameAr: 'تصعيد بعد الاستعادة',
    nameEn: 'Escalation after recovery',
    permissions: ['users.export'],
  });
  assert.equal(staffRoleEscalationAfterReset.status, 403, staffRoleEscalationAfterReset.text);
  const exportAfterReset = await call(newPassword.json.sessionToken, 'GET', '/api/dashboard/staff/users/export');
  assert.equal(exportAfterReset.status, 403, exportAfterReset.text);
  await stopServer();

  const cloudRunDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-dashboard-rbac-cloud-'));
  t.after(() => fs.rmSync(cloudRunDataDir, { recursive: true, force: true }));
  await startServer(true, cloudRunDataDir);
  const unavailableRoles = await call(ownerToken, 'GET', '/api/dashboard/access/roles');
  assert.equal(unavailableRoles.status, 503, unavailableRoles.text);
  const unavailableCreate = await call(ownerToken, 'POST', '/api/dashboard/access/roles', {
    nameAr: 'محلل',
    nameEn: 'Analyst',
    permissions: ['users.view'],
  });
  assert.equal(unavailableCreate.status, 503, unavailableCreate.text);
  assert.equal(fs.existsSync(path.join(cloudRunDataDir, 'dashboard-rbac.json')), false);
});
