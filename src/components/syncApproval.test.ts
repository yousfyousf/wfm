import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

test('entry needs only name + phone; sync is an optional password opt-in', async () => {
  const React = (await import('react')).default;
  const { renderToString } = await import('react-dom/server');
  const { UserRegistrationModal } = await import('./UserRegistrationModal');
  const html = renderToString(
    React.createElement(UserRegistrationModal, {
      isOpen: true,
      isFirstTime: true,
      profile: { name: '', phone: '', hasCompletedOnboarding: false, autoCheckUpdates: true, hideSplashOnStartup: false },
      onSave: () => undefined,
      onClose: () => undefined,
    })
  );
  assert.match(html, /data-testid="user-reg-name-input"/);
  assert.match(html, /data-testid="user-reg-phone-input"/);
  assert.match(html, /data-testid="user-reg-sync-toggle"/);
  assert.match(html, /تفعيل المزامنة \(اختياري\)/);
  // No password field until sync is enabled, and no approval-to-enter copy.
  assert.doesNotMatch(html, /data-testid="user-reg-password-input"/);
  assert.doesNotMatch(html, /يوافق المالك مرة واحدة فقط/);
  assert.doesNotMatch(html, /user-reg-mode-register|user-reg-mode-login/);
});

test('sync password prompt is skippable (app entry never blocked)', async () => {
  const React = (await import('react')).default;
  const { renderToString } = await import('react-dom/server');
  const { OperatorPasswordGate } = await import('./OperatorPasswordGate');
  const html = renderToString(
    React.createElement(OperatorPasswordGate, {
      operatorName: 'Test',
      operatorPhone: '0500000000',
      initialMode: 'login',
      onDone: () => undefined,
      onSkip: () => undefined,
    })
  );
  assert.match(html, /data-testid="operator-password-skip-btn"/);
  assert.match(html, /المتابعة بدون مزامنة/);
  assert.match(html, /كلمة سر المزامنة/);
});

test('dashboard: sync merged into user data, no separate sync-requests nav', () => {
  const dash = read('src/components/OwnerDashboardView.tsx');
  // قائمة مستخدمين واحدة مدمجة (2026-12-18): لا قائمتين متعارضتين
  assert.match(dash, /المستخدمون: المزامنة والصلاحيات وسحب البيانات \(قائمة واحدة\)/);
  assert.doesNotMatch(dash, /dashboard-sync-requests-section/);
  assert.doesNotMatch(dash, /سحب وعرض بيانات كل مستخدم على حدة/);
  assert.match(dash, /dashboard-users-section/);
  assert.match(dash, /renderSyncControls/);
  assert.match(dash, /syncOnlyUsers/);
  // لا قسم/تبويب «طلبات المزامنة» مستقل في القائمة الجانبية أو العلوية
  assert.doesNotMatch(dash, /dashboard-tab-sync-requests/);
  assert.doesNotMatch(dash, /'syncRequests'/);
  // كل المميزات باقية: موافقة/إيقاف، حظر/فك، حذف، كلمة السر
  for (const id of [
    'approve-sync-request-',
    'suspend-sync-request-',
    'block-sync-user-',
    'unblock-sync-user-',
    'delete-sync-user-',
    'reset-user-password-',
    'force-password-change-',
  ]) {
    assert.match(dash, new RegExp(id));
  }
  assert.doesNotMatch(dash, /طلبات الدخول|موافقة المستخدمين/);
  assert.doesNotMatch(dash, /join-request|joinRequests|loginMode/);
  const modal = read('src/components/DashboardLoginModal.tsx');
  assert.doesNotMatch(modal, /طلب صلاحية دخول|direct-login-mode-request|join-request/);
});

test('server: auto-sync for every user, join-request endpoints are gone', () => {
  const server = read('server.ts');
  assert.match(server, /'\/api\/sync-requests'/);
  assert.match(server, /'\/api\/sync-request\/status'/);
  assert.match(server, /'\/api\/dashboard\/sync-requests'/);
  assert.doesNotMatch(server, /\/api\/dashboard\/join-requests|\/api\/dashboard\/check-request-status/);
  // Auto-sync (2026-12-18): name+phone register, approval is automatic.
  assert.match(server, /autoApproveAllPendingUsers/);
  assert.doesNotMatch(server, /يلزم تعيين كلمة سر .* لطلب المزامنة/);
  // Operator (sync) routes still require an approved record server-side.
  assert.match(server, /approval\.status !== 'approved'/);
});

test('app no longer renders an approval gate blocking entry', () => {
  const app = read('src/App.tsx');
  assert.doesNotMatch(app, /UserApprovalGate|approvalGateOpen/);
  assert.match(app, /data-testid="sync-notice"/);
  assert.match(app, /requestSyncAccess/);
});

test('password opt-in sends a complete owner-approval request before login or sync session', () => {
  const app = read('src/App.tsx');
  const submitFlow = app.slice(app.indexOf('onSaved={async (nextProfile, credentials) => {'));
  const requestAt = submitFlow.indexOf('const submitted = await requestSyncAccess({');
  const loginAt = submitFlow.indexOf('const login = await loginWithCredentials({');
  assert.ok(requestAt >= 0 && loginAt > requestAt, 'sync request must precede credential login');
  assert.match(submitFlow.slice(requestAt, loginAt), /password: credentials\.password/);
  assert.match(submitFlow.slice(requestAt, loginAt), /requireOwnerApproval: true/);
  const server = read('server.ts');
  assert.match(server, /if \(r\.ownerApprovalRequired\) continue/);
  assert.match(server, /body\.requireOwnerApproval === true/);
  assert.match(read('server/telemetryStore.ts'), /ownerApprovalRequired\?: boolean/);
});
