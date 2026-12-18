import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildContentSecurityPolicy,
  createOwnerSessionStore,
  createRateLimiter,
  extractBearerToken,
  hasValidCsrfGuard,
  isLoopbackSocketRequest,
  isStrictSixDigitOtp,
  issueOperatorSessionToken,
  parseCookieValue,
  sanitizeAttachmentFilename,
  sanitizePhoneField,
  sanitizeTextField,
  verifyOperatorSessionToken,
} from './securityUtils.js';
import { createTelemetryStore, toPublicTelemetryEvent } from './telemetryStore.js';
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
  // Fail closed for new keys when full instead of evicting an active bucket.
  assert.equal(limiter.takeSlot('k3', 2, 1000, 102), false);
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

test('parseCookieValue and hasValidCsrfGuard enforce cookie CSRF protection', () => {
  const token = parseCookieValue(
    'other=1; balaghat_owner_sess=sess_abc%2B123; theme=dark',
    'balaghat_owner_sess'
  );
  assert.equal(token, 'sess_abc+123');
  assert.equal(parseCookieValue('foo=bar', 'missing'), '');

  assert.equal(
    hasValidCsrfGuard({ method: 'GET', authSource: 'cookie' }),
    true
  );
  assert.equal(
    hasValidCsrfGuard({ method: 'POST', authSource: 'cookie' }),
    false
  );
  assert.equal(
    hasValidCsrfGuard({
      method: 'PATCH',
      authSource: 'cookie',
      xRequestedWith: 'XMLHttpRequest',
      origin: 'https://evil.example',
      isAllowedOrigin: (o) => o === 'https://localhost',
    }),
    false
  );
  assert.equal(
    hasValidCsrfGuard({
      method: 'DELETE',
      authSource: 'cookie',
      xRequestedWith: 'XMLHttpRequest',
      origin: 'https://localhost',
      isAllowedOrigin: (o) => o === 'https://localhost',
    }),
    true
  );
  assert.equal(
    hasValidCsrfGuard({ method: 'POST', authSource: 'bearer' }),
    true
  );
});

test('createOwnerSessionStore persists hashed sessions across reloads and revokes cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-sess-'));
  const filePath = path.join(tmpDir, 'sessions.json');
  try {
    const store1 = createOwnerSessionStore({ persistFilePath: filePath, maxSessions: 5 });
    const tok = store1.createSession('owner@example.com');
    assert.ok(tok.startsWith('sess_'));
    assert.equal(store1.getSession(tok)?.email, 'owner@example.com');

    const rawOnDisk = fs.readFileSync(filePath, 'utf-8');
    assert.ok(!rawOnDisk.includes(tok), 'raw token must never be stored on disk');

    const store2 = createOwnerSessionStore({ persistFilePath: filePath, maxSessions: 5 });
    assert.equal(store2.getSession(tok)?.email, 'owner@example.com');
    assert.equal(store2.getSession(tok)?.isContinuous, true);

    const fourDaysMs = 4 * 86_400_000;
    const tok4d = store2.createSession('owner@example.com', { ttlMs: fourDaysMs });
    const info4d = store2.getSession(tok4d);
    assert.ok(info4d);
    assert.equal(info4d.isContinuous, false);
    assert.equal(info4d.ttlMs, fourDaysMs);

    const upgraded = store2.updateSessionTtl(tok4d, 0);
    assert.ok(upgraded);
    assert.equal(upgraded.isContinuous, true);

    const store3 = createOwnerSessionStore({
      persistFilePath: filePath,
      maxSessions: 5,
      ttlMs: fourDaysMs,
    });
    assert.equal(store3.getSession(tok4d)?.isContinuous, true);
    assert.equal(store3.revokeSession(tok), true);
    assert.equal(store3.getSession(tok), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createOwnerSessionStore signed sess_v2 tokens survive empty session file restarts and honor revocations', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-sess-v2-'));
  const filePath = path.join(tmpDir, 'sessions.json');
  const signingSecret = 'dashboard-hmac-signing-secret-0123456789abcdef';
  try {
    const store1 = createOwnerSessionStore({
      persistFilePath: filePath,
      maxSessions: 5,
      signingSecret,
    });
    const tok = store1.createSession('owner@example.com', { ttlMs: 0 });
    assert.ok(tok.startsWith('sess_v2.'));
    assert.equal(store1.getSession(tok)?.isContinuous, true);

    // Simulate Cloud Run container restart / scale-out with fresh sessions.json
    fs.rmSync(filePath, { force: true });
    const store2 = createOwnerSessionStore({
      persistFilePath: filePath,
      maxSessions: 5,
      signingSecret,
    });
    // Forged/tampered signed tokens must never rehydrate a session.
    assert.equal(store2.getSession(`${tok.slice(0, -2)}xx`), null);
    const wrongSecret = createOwnerSessionStore({
      persistFilePath: filePath, maxSessions: 5,
      signingSecret: 'another-signing-secret-0123456789abcdef',
    });
    assert.equal(wrongSecret.getSession(tok), null);

    const rehydrated = store2.getSession(tok);
    assert.ok(rehydrated);
    assert.equal(rehydrated.email, 'owner@example.com');
    assert.equal(rehydrated.isContinuous, true);

    // Revocation must persist across future container reloads via .revoked.json
    assert.equal(store2.revokeSession(tok), true);
    assert.equal(store2.getSession(tok), null);

    const store3 = createOwnerSessionStore({
      persistFilePath: filePath,
      maxSessions: 5,
      signingSecret,
    });
    assert.equal(store3.getSession(tok), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createTelemetryStore omits raw IP in public events and persists edits/deletes', () => {
  const store = createTelemetryStore();
  const recorded = store.recordEvent({
    eventId: 'evt_test_1',
    deviceId: 'dev_1',
    operatorName: 'فهد الحربي',
    operatorPhone: '+966501112233',
    actionSummary: 'إضافة بلاغ صيانة',
    actionType: 'CREATE_REPORT',
    version: '1.3.4',
    ip: '198.51.100.42',
    workOrder: 'WO-2026-99',
    reportId: 'rep_99',
    report: { workOrder: 'WO-2026-99', contractor: 'المقاول الأول', location: 'الرياض' },
  });

  const pub = toPublicTelemetryEvent(recorded);
  assert.equal('ip' in pub, false);
  assert.equal(pub.workOrder, 'WO-2026-99');
  assert.equal(pub.report?.contractor, 'المقاول الأول');

  const merged = store.mergeWithSqlEvents([], '1.3.4');
  assert.equal(merged.length, 1);
  assert.equal('ip' in merged[0], false);

  const updated = store.updateEvent('evt_test_1', {
    actionSummary: 'تم التحديث من المالك',
    ownerNotes: 'ملاحظة فنية',
  });
  assert.equal(updated?.actionSummary, 'تم التحديث من المالك');
  assert.equal(updated?.ownerNotes, 'ملاحظة فنية');

  const del = store.deleteEvent('evt_test_1');
  assert.equal(del.deleted, true);
  assert.equal(store.mergeWithSqlEvents([], '1.3.4').length, 0);
});

test('issueOperatorSessionToken and verifyOperatorSessionToken bind identity and reject tampering/expiry', () => {
  const secret = 'test-signing-secret-0123456789abcdef';
  const now = 1_700_000_000_000;
  const issued = issueOperatorSessionToken({
    canonicalKey: 'usr_0123456789abcdef0123456789abcdef',
    deviceId: 'dev_win_1',
    approvalEpoch: 3,
    signingSecret: secret,
    ttlMs: 60_000,
    nowMs: now,
  });

  assert.ok(issued.token.startsWith('op1.'));
  const verified = verifyOperatorSessionToken(issued.token, secret, now + 10_000);
  assert.ok(verified);
  assert.equal(verified.sub, 'usr_0123456789abcdef0123456789abcdef');
  assert.equal(verified.dev, 'dev_win_1');
  assert.equal(verified.av, 3);
  assert.equal(verified.v, 2);

  // Expired token rejected
  assert.equal(verifyOperatorSessionToken(issued.token, secret, now + 65_000), null);
  // Wrong signing secret rejected
  assert.equal(verifyOperatorSessionToken(issued.token, 'wrong-secret', now + 10_000), null);
  // Tampered payload rejected
  const [prefix, payloadB64, sigB64] = issued.token.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({ v: 1, sub: 'victim_user', dev: 'dev_win_1', ph: '966500000000', iat: now, exp: now + 60_000 }),
    'utf8'
  ).toString('base64url');
  assert.equal(verifyOperatorSessionToken(`${prefix}.${forgedPayload}.${sigB64}`, secret, now + 1000), null);
  assert.equal(verifyOperatorSessionToken(`${prefix}.${payloadB64}.tampered_sig`, secret, now + 1000), null);
  assert.equal(verifyOperatorSessionToken('bad-token-format', secret, now + 1000), null);
});

test('buildContentSecurityPolicy restricts unsafe-eval in production while preserving AI Studio framing', () => {
  const prodCsp = buildContentSecurityPolicy({ isProduction: true });
  assert.ok(!prodCsp.includes("'unsafe-eval'"));
  // On-device OCR (PaddleOCR/Tesseract) compiles WebAssembly in the
  // browser; without this both engines silently die in production.
  assert.ok(prodCsp.includes("'wasm-unsafe-eval'"));
  assert.ok(prodCsp.includes('https://cdn.jsdelivr.net'));
  assert.ok(prodCsp.includes("frame-ancestors 'self' https://aistudio.google.com"));
  assert.ok(prodCsp.includes("object-src 'none'"));

  const devCsp = buildContentSecurityPolicy({ isProduction: false });
  assert.ok(devCsp.includes("'unsafe-eval'"));
});

