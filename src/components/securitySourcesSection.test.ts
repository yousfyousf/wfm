import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('dashboard has owner security page showing attack country/IP/time/type/count grouped by country and source', () => {
  const dash = fs.readFileSync(path.join(process.cwd(), 'src/components/OwnerDashboardView.tsx'), 'utf-8');
  assert.ok(dash.includes("data-testid=\"dashboard-tab-security\""));
  assert.ok(dash.includes('الأمان ومصدر الهجوم'));
  assert.ok(dash.includes('<SecuritySourcesSection'));
  const sec = fs.readFileSync(path.join(process.cwd(), 'src/components/SecuritySourcesSection.tsx'), 'utf-8');
  for (const id of ['dashboard-security-section', 'dashboard-security-countries', 'dashboard-security-sources', 'dashboard-security-events']) {
    assert.ok(sec.includes(id), id);
  }
  assert.ok(sec.includes('غير معروف'), 'unknown country stated plainly');
  assert.ok(!/password|otpCode/i.test(sec.replace(/No passwords\/OTP are ever recorded or shown\.|Passwords and OTP codes are never recorded\.|لا تُسجَّل كلمات سر أو أكواد OTP أبدًا/g, '')), 'no credential fields rendered');
});

test('security status loads independently, never hangs behind dashboard Promise.all (2.0.62 live bug)', () => {
  const dash = fs.readFileSync(path.join(process.cwd(), 'src/components/OwnerDashboardView.tsx'), 'utf-8');
  assert.ok(dash.includes("'/api/dashboard/security-status'"), 'dedicated lightweight endpoint');
  assert.ok(dash.includes('void loadSecurityStatus();'), 'fired independently, not awaited in Promise.all');
  assert.ok(dash.includes('loadError={securityLoadError}'), 'error state passed to section');
  const sec = fs.readFileSync(path.join(process.cwd(), 'src/components/SecuritySourcesSection.tsx'), 'utf-8');
  assert.ok(sec.includes('dashboard-security-error') && sec.includes('dashboard-security-retry'),
    'failure shows error + retry instead of infinite loading');
  const server = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  assert.ok(server.includes("app.get('/api/dashboard/security-status'"), 'endpoint exists');
  assert.ok(server.includes('isBanExemptPath(req.path)'),
    'all dashboard paths ban-exempt so owner on a banned/shared IP can still enter, see + unban');
  assert.ok(server.includes('hasOwnerSession(req)'),
    'valid owner session never banned and self-heals his IP ban');
  assert.ok(server.includes('Promise.race') && server.includes('databaseUsage'),
    'DB usage query raced against timeout, cannot block security status');
});
