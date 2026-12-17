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
  assert.equal(maskIp('203.0.113.9'), '203.0.x.x');
});
