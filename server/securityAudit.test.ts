import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRateLimiter,
  extractBearerToken,
  isLoopbackSocketRequest,
  isStrictSixDigitOtp,
  sanitizeAttachmentFilename,
  sanitizePhoneField,
  sanitizeTextField,
} from './securityUtils.js';
import { createEmailSummarySender } from './emailSummary.js';
import {
  neutralizeCsvCell,
  sanitizeTelHref,
} from '../src/utils/telemetrySync.js';

test('isLoopbackSocketRequest blocks remote X-Forwarded-Host / Host spoofing', () => {
  // Genuine direct local connection
  assert.equal(
    isLoopbackSocketRequest({ remoteAddress: '127.0.0.1' }),
    true
  );
  assert.equal(
    isLoopbackSocketRequest({ remoteAddress: '::ffff:127.0.0.1' }),
    true
  );
  assert.equal(
    isLoopbackSocketRequest({ remoteAddress: '::1' }),
    true
  );

  // Remote IP claiming localhost via proxy headers MUST be rejected
  assert.equal(
    isLoopbackSocketRequest({
      remoteAddress: '127.0.0.1',
      xForwardedHost: 'localhost',
    }),
    false
  );
  assert.equal(
    isLoopbackSocketRequest({
      remoteAddress: '127.0.0.1',
      xForwardedFor: '203.0.113.50',
    }),
    false
  );
  assert.equal(
    isLoopbackSocketRequest({ remoteAddress: '203.0.113.50' }),
    false
  );
});

test('sanitizeAttachmentFilename prevents header CRLF & quote injection', () => {
  assert.equal(
    sanitizeAttachmentFilename('../../evil"\r\nX-Injected: 1.exe'),
    'evil___X-Injected_ 1.exe'
  );
  assert.equal(sanitizeAttachmentFilename('...'), 'download.bin');
});

test('sanitizeTextField, sanitizePhoneField, and sanitizeTelHref neutralize control and USSD injection', () => {
  assert.equal(
    sanitizeTextField('أحمد\u0000\u0007 محمّد\nبلاغ'),
    'أحمد محمّد\nبلاغ'
  );
  assert.equal(sanitizePhoneField('*21*0501234567#;run', 30), '210501234567');
  assert.equal(sanitizeTelHref('*#21#+966 50-123-4567#'), '');
  assert.equal(sanitizeTelHref('+966 50-123-4567'), '+966501234567');
});

test('neutralizeCsvCell prefixes spreadsheet formula triggers safely', () => {
  assert.equal(neutralizeCsvCell('=cmd|"/C calc"!A0'), '"\'=cmd|""/C calc""!A0"');
  assert.equal(neutralizeCsvCell('  +SUM(A1:A5)'), '"\'  +SUM(A1:A5)"');
  assert.equal(neutralizeCsvCell('-1+1'), '"\'-1+1"');
  assert.equal(neutralizeCsvCell('@HYPERLINK("https://evil.test")'), '"\'@HYPERLINK(""https://evil.test"")"');
  assert.equal(neutralizeCsvCell('\t=1+1'), '"\'\t=1+1"');
  assert.equal(neutralizeCsvCell('أحمد محمد'), '"أحمد محمد"');
});

test('isStrictSixDigitOtp, extractBearerToken, and bounded createRateLimiter enforce constraints', () => {
  assert.equal(isStrictSixDigitOtp('123456'), true);
  assert.equal(isStrictSixDigitOtp('12345'), false);
  assert.equal(isStrictSixDigitOtp('12345a'), false);
  assert.equal(extractBearerToken('Bearer tok_abc '), 'tok_abc');
  assert.equal(extractBearerToken('Basic abc'), '');

  const limiter = createRateLimiter(2);
  assert.equal(limiter.takeSlot('k1', 2, 1000, 100), true);
  assert.equal(limiter.takeSlot('k1', 2, 1000, 101), true);
  assert.equal(limiter.takeSlot('k1', 2, 1000, 102), false);
  assert.equal(limiter.takeSlot('k2', 2, 1000, 102), true);
  assert.equal(limiter.takeSlot('k3', 2, 1000, 102), true);
  assert.equal(limiter.size(), 2);
});

test('emailSummary ignores raw html overrides and escapes injected tags', async () => {
  let capturedHtml = '';
  const sender = createEmailSummarySender({
    getEnv: () => ({ RESEND_API_KEY: 're_test_key' }),
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body || '{}')) as { html?: string };
      capturedHtml = parsed.html || '';
      return new Response(JSON.stringify({ id: 'mail_1' }), { status: 200 });
    }) as typeof fetch,
  });

  const outcome = await sender.sendSummaryEmail({
    recipient: 'owner@example.com',
    subject: 'ملخص <script>alert(1)</script>',
    body: '<img src=x onerror=alert(1)>',
    html: '<html><script>evil()</script></html>',
  });

  assert.equal(outcome.ok, true);
  assert.ok(!capturedHtml.includes('<script>'));
  assert.ok(!capturedHtml.includes('<img src=x'));
  assert.ok(capturedHtml.includes('&lt;script&gt;'));
  assert.ok(capturedHtml.includes('&lt;img src=x'));
});
