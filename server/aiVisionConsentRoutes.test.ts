import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AI_VISION_PROVIDERS } from './aiVisionProviders.js';
import { createOwnerSessionStore } from './securityUtils.js';

const SIGNING_SECRET = 'ocr-consent-route-signing-secret-0123456789';
const IMAGE_FIXTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/iYkAAAAASUVORK5CYII=';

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

test('OCR HTTP routes reject missing and non-boolean cloud consent before invoking OCR', { timeout: 90_000 }, async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-ocr-consent-route-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const ownerToken = createOwnerSessionStore({
    persistFilePath: path.join(dataDir, 'owner-sessions.json'),
    signingSecret: SIGNING_SECRET,
  }).createSession('owner@example.com', { isOwner: true });

  let child: ChildProcess | null = null;
  let serverLog = '';
  child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      ...Object.fromEntries(Object.values(AI_VISION_PROVIDERS).map(({ envKey }) => [envKey, ''])),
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
  child.stdout?.on('data', (data) => { serverLog += String(data); });
  child.stderr?.on('data', (data) => { serverLog += String(data); });

  const processToStop = child;
  t.after(async () => {
    processToStop.kill('SIGTERM');
    await Promise.race([
      new Promise<void>((resolve) => processToStop.once('exit', () => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
    ]);
    processToStop.kill('SIGKILL');
  });

  let ready = false;
  for (let i = 0; i < 100; i += 1) {
    try {
      const response = await fetch(`${base}/api/version`);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // The local server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(ready, true, `WFM server did not start:\n${serverLog}`);

  const endpoints = [
    '/api/flowmeter/extract-reading',
    '/api/meter/extract-number',
  ];
  const consentCases: Array<{ label: string; consent?: unknown; includeConsent?: boolean }> = [
    { label: 'omitted' },
    { label: 'false', consent: false, includeConsent: true },
    { label: 'string true', consent: 'true', includeConsent: true },
    { label: 'numeric one', consent: 1, includeConsent: true },
    { label: 'null', consent: null, includeConsent: true },
  ];

  for (const endpoint of endpoints) {
    for (const consentCase of consentCases) {
      const body: Record<string, unknown> = { imageDataUrl: IMAGE_FIXTURE };
      if (consentCase.includeConsent) body.cloudConsent = consentCase.consent;
      const response = await fetch(`${base}${endpoint}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${ownerToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const result = await response.json() as { errorCode?: string };
      assert.equal(response.status, 428, `${endpoint} (${consentCase.label}) returned ${response.status}`);
      assert.equal(result.errorCode, 'CLOUD_OCR_CONSENT_REQUIRED');
    }
  }
});

/**
 * Regression (fix/sync-restore-full-audit, 2026-12-26): meter photos captured
 * on modern phones routinely exceed the 1mb JSON body limit that broke
 * /api/meter/extract-number uploads ("Request body 1.4mb exceeds limit").
 * The OCR routes now parse with a 16mb per-route limit; this proves a >1MB
 * body reaches the application handler instead of being rejected by
 * express.json (which answers 413 with a plain-text body).
 */
test('OCR routes accept a >1MB image payload (16mb per-route body limit)', { timeout: 90_000 }, async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-ocr-size-route-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const ownerToken = createOwnerSessionStore({
    persistFilePath: path.join(dataDir, 'owner-sessions.json'),
    signingSecret: SIGNING_SECRET,
  }).createSession('owner@example.com', { isOwner: true });

  let child: ChildProcess | null = null;
  let serverLog = '';
  child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      ...Object.fromEntries(Object.values(AI_VISION_PROVIDERS).map(({ envKey }) => [envKey, ''])),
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
  child.stdout?.on('data', (data) => { serverLog += String(data); });
  child.stderr?.on('data', (data) => { serverLog += String(data); });

  const processToStop = child;
  t.after(async () => {
    processToStop.kill('SIGTERM');
    await Promise.race([
      new Promise<void>((resolve) => processToStop.once('exit', () => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
    ]);
    processToStop.kill('SIGKILL');
  });

  let ready = false;
  for (let i = 0; i < 100; i += 1) {
    try {
      const response = await fetch(`${base}/api/version`);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // The local server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(ready, true, `WFM server did not start:\n${serverLog}`);

  // ~1.5MB base64 image payload: far above the old 1mb limit, far below 16mb.
  const largeBody = JSON.stringify({
    imageDataUrl: `data:image/png;base64,${'A'.repeat(1_500 * 1024)}`,
    cloudConsent: true,
  });

  const response = await fetch(`${base}/api/meter/extract-number`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${ownerToken}`,
      'content-type': 'application/json',
    },
    body: largeBody,
  });
  assert.notEqual(
    response.status,
    413,
    'a 1.5MB body must pass the 16mb per-route parser, not hit the default express.json limit',
  );
  // No OCR provider is configured in this test: expect an app-level JSON
  // verdict (502/503/…), not a parser 413 or HTML error page.
  const contentType = response.headers.get('content-type') ?? '';
  assert.match(contentType, /application\/json/, `expected app-level JSON response, got: ${contentType}`);
});
