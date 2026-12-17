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
