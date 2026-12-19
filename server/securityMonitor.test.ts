import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySecurityEvent, createSecurityMonitor, maskIp } from './securityMonitor.js';

test('security monitor: quiet system reports no threat', () => {
  const m = createSecurityMonitor(() => 1_000_000);
  m.record({ method: 'GET', path: '/api/posts', status: 200, ip: '1.2.3.4' });
  const s = m.status();
  assert.equal(s.threatLevel, 'none');
  assert.equal(s.totalSuspicious, 0);
});

test('security monitor: failed-login burst + scanning raise high threat, IPs masked', () => {
  let now = 1_000_000;
  const m = createSecurityMonitor(() => now);
  for (let i = 0; i < 25; i++)
    m.record({ method: 'POST', path: '/api/dashboard/login', status: 401, ip: '203.0.113.9' });
  for (let i = 0; i < 16; i++)
    m.record({ method: 'GET', path: `/api/probe-${i}`, status: 404, ip: '198.51.100.2' });
  const s = m.status();
  assert.equal(s.threatLevel, 'high');
  assert.equal(s.counts.auth_failure, 25);
  assert.ok(s.findings.some((f) => f.titleAr.includes('مسح')));
  assert.ok(s.recentEvents.every((e) => !e.ipMasked.includes('113.9')));
  // Old events fall out of the 15-minute window.
  now += 16 * 60 * 1000;
  assert.equal(m.status().threatLevel, 'none');
});

test('security monitor: classification and masking', () => {
  assert.equal(classifySecurityEvent('POST', '/api/whatsapp/webhook', 403), 'webhook_rejected');
  assert.equal(classifySecurityEvent('POST', '/api/x', 429), 'rate_limited');
  assert.equal(classifySecurityEvent('GET', '/page', 404), null);
  // Client first-open workspace-restore probe is self-noise, not scanning.
  assert.equal(classifySecurityEvent('POST', '/api/workspace/restore', 404), null);
  assert.equal(maskIp('203.0.113.9'), '203.0.x.x');
});

test('security monitor: sources grouped by IP/country with attempt types; unknown country stays unknown', async () => {
  const { geoFromHeaders, attemptTypeForPath } = await import('./securityMonitor.js');
  assert.deepEqual(geoFromHeaders({ 'cf-ipcountry': 'sa' }), { countryCode: 'SA', city: null });
  assert.deepEqual(geoFromHeaders({}), { countryCode: null, city: null });
  assert.equal(attemptTypeForPath('/api/dashboard/login').ar, 'تسجيل دخول الداشبورد');
  assert.equal(attemptTypeForPath('/api/dashboard/otp/verify').ar, 'رمز تحقق OTP');
  assert.equal(attemptTypeForPath('/api/sync/push').ar, 'مزامنة');

  const m = createSecurityMonitor(() => 2_000_000, {
    lookupCountry: async (ip) => (ip === '203.0.113.9' ? { countryCode: 'EG', city: 'Cairo' } : { countryCode: null, city: null }),
  });
  for (let i = 0; i < 3; i++)
    m.record({ method: 'POST', path: '/api/dashboard/login', status: 401, ip: '203.0.113.9' });
  m.record({ method: 'POST', path: '/api/dashboard/otp/verify', status: 401, ip: '203.0.113.9' });
  m.record({ method: 'GET', path: '/api/probe', status: 404, ip: '198.51.100.2', headers: { 'cf-ipcountry': 'SA' } });
  m.record({ method: 'GET', path: '/api/probe2', status: 404, ip: '10.0.0.5' });
  await new Promise((r) => setTimeout(r, 20));
  const s = m.status();
  const eg = s.sources.find((x) => x.ip === '203.0.113.9');
  assert.equal(eg?.count, 4);
  assert.equal(eg?.countryCode, 'EG');
  assert.ok(eg?.attempts.includes('تسجيل دخول الداشبورد'));
  assert.ok(eg?.attempts.includes('رمز تحقق OTP'));
  assert.equal(s.sources.find((x) => x.ip === '198.51.100.2')?.countryCode, 'SA');
  const unknown = s.countries.find((c) => c.countryCode === null);
  assert.ok(unknown && unknown.count >= 1, 'private/unknown source grouped as unknown, not invented');
  assert.ok(s.countries.some((c) => c.countryCode === 'EG' && c.count === 4));
  assert.ok(s.recentEvents.every((e) => typeof e.attemptAr === 'string' && e.attemptAr.length > 0));
});

test('IP ban: 20 credential attacks/hour bans, normal unauth sessions never count', async () => {
  const { createSecurityMonitor, classifySecurityEvent } = await import('./securityMonitor.js');
  assert.equal(classifySecurityEvent('GET', '/api/posts', 401), null);
  assert.equal(classifySecurityEvent('GET', '/api/workspace/restore', 404), null);
  assert.equal(classifySecurityEvent('POST', '/api/dashboard/password-login', 401), 'auth_failure');
  let t = Date.parse('2026-12-18T00:00:00Z');
  const mon = createSecurityMonitor(() => t, { lookupCountry: async () => ({ countryCode: null, city: null }) });
  for (let i = 0; i < 30; i++) mon.record({ method: 'GET', path: '/api/posts', status: 401, ip: '8.8.8.8' });
  assert.equal(mon.isBannedIp('8.8.8.8'), false);
  for (let i = 0; i < 19; i++) mon.record({ method: 'POST', path: '/api/dashboard/password-login', status: 401, ip: '8.8.4.4' });
  assert.equal(mon.isBannedIp('8.8.4.4'), false);
  mon.record({ method: 'POST', path: '/api/dashboard/password-login', status: 401, ip: '8.8.4.4' });
  assert.equal(mon.isBannedIp('8.8.4.4'), true);
  assert.equal(mon.status().bannedIps.length, 1);
  assert.equal(mon.unbanIp('8.8.4.4'), true);
  assert.equal(mon.isBannedIp('8.8.4.4'), false);
  for (let i = 0; i < 25; i++) mon.record({ method: 'POST', path: '/api/dashboard/password-login', status: 401, ip: '127.0.0.1' });
  assert.equal(mon.isBannedIp('127.0.0.1'), false);
});

test('owner never bans himself: dashboard paths exempt, dashboard polls never count', async () => {
  const { createSecurityMonitor, classifySecurityEvent, isBanExemptPath } = await import('./securityMonitor.js');
  // Every dashboard surface stays reachable from a banned IP.
  for (const p of ['/dashboard', '/dashboard/', '/api/dashboard/password-login',
    '/api/dashboard/request-otp', '/api/dashboard/system-status',
    '/api/dashboard/security-status', '/api/dashboard/security/unban',
    '/api/dashboard/users', '/api/version']) {
    assert.equal(isBanExemptPath(p), true, p);
  }
  for (const p of ['/', '/api/posts', '/api/operator/session', '/api/workspace/restore']) {
    assert.equal(isBanExemptPath(p), false, p);
  }
  // Ordinary dashboard API 401/403 polls (absent/expired owner session)
  // are not attacks and can never ban the owner.
  assert.equal(classifySecurityEvent('GET', '/api/dashboard/system-status', 401), null);
  assert.equal(classifySecurityEvent('GET', '/api/dashboard/users', 403), null);
  assert.equal(classifySecurityEvent('POST', '/api/operator/session', 403), null);
  // Credential guessing still counts.
  assert.equal(classifySecurityEvent('POST', '/api/dashboard/password-login', 401), 'auth_failure');
  assert.equal(classifySecurityEvent('POST', '/api/dashboard/verify-otp', 401), 'auth_failure');
  const mon = createSecurityMonitor(() => Date.parse('2026-12-18T00:00:00Z'),
    { lookupCountry: async () => ({ countryCode: null, city: null }) });
  for (let i = 0; i < 60; i++) {
    mon.record({ method: 'GET', path: '/api/dashboard/system-status', status: 401, ip: '8.8.8.8' });
    mon.record({ method: 'GET', path: '/api/dashboard/users', status: 403, ip: '8.8.8.8' });
  }
  assert.equal(mon.isBannedIp('8.8.8.8'), false);
});

test('security monitor persists IP bans across restarts and enforces daily write caps', async () => {
  const { createSecurityMonitor, createDailyWriteLimiter } = await import('./securityMonitor.js');
  let t = Date.parse('2026-12-18T10:00:00Z');
  let savedBans: any[] = [];
  const mon1 = createSecurityMonitor(() => t, {
    lookupCountry: async () => ({ countryCode: null, city: null }),
    onBansChanged: (bans) => { savedBans = bans; },
  });
  for (let i = 0; i < 20; i++) {
    mon1.record({ method: 'POST', path: '/api/dashboard/password-login', status: 401, ip: '8.8.4.4' });
  }
  assert.equal(mon1.isBannedIp('8.8.4.4'), true);
  assert.equal(savedBans.length, 1);

  // Rehydrate into a brand-new monitor instance (simulates server restart).
  const mon2 = createSecurityMonitor(() => t, {
    lookupCountry: async () => ({ countryCode: null, city: null }),
    initialBans: savedBans,
  });
  assert.equal(mon2.isBannedIp('8.8.4.4'), true);

  // Daily write limiter caps a single device and resets on the next UTC day.
  const limiter = createDailyWriteLimiter(3, () => t);
  assert.equal(limiter.consume('dev-a').allowed, true);
  assert.equal(limiter.consume('dev-a').allowed, true);
  assert.equal(limiter.consume('dev-a').allowed, true);
  assert.equal(limiter.consume('dev-a').allowed, false);
  assert.equal(limiter.consume('dev-b').allowed, true);
  t += 24 * 60 * 60 * 1000;
  assert.equal(limiter.consume('dev-a').allowed, true);
});
