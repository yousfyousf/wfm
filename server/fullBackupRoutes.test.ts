import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildFullBackupEnvelope } from './fullBackup.js';
import { encryptAutomationSecret } from './automationSecrets.js';
import {
  BACKUP_ENCRYPTION_FORMAT,
  decryptBackupSecret,
  encryptBackupSecret,
} from './backupCryptography.js';
import { createOwnerSessionStore } from './securityUtils.js';
import { createUserAiKeyStore } from './userAiKeys.js';

const SIGNING_SECRET = 'full-backup-route-signing-secret-0123456789';
const BACKUP_KEY = 'ab'.repeat(32);
const VALID_AI_KEY = 'sk-test-fixture-key-123456';
const TIMESTAMP = '2026-12-20T12:00:00.000Z';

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

function storedKey(id: string, keyEnc: string, label = id) {
  return {
    id,
    ownerName: 'Restore test contributor',
    provider: 'gemini',
    label,
    model: 'gemini-2.5-pro',
    enabled: true,
    addedAt: TIMESTAMP,
    last4: '3456',
    keyEnc,
  };
}

test('full backup HTTP routes require the dedicated key and restore only explicitly selected encrypted AI keys', { timeout: 90_000 }, async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-full-backup-route-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const callerKey = 'test-account-a';
  const collection = `userAiKeys:${crypto.createHash('sha256').update(callerKey, 'utf8').digest('hex')}`;
  const storePath = path.join(dataDir, 'user-ai-keys.json');
  const store = createUserAiKeyStore({ filePath: storePath });
  const currentCipher = encryptAutomationSecret('sk-current-fixture-key-123456', SIGNING_SECRET);
  await store.replace(callerKey, [storedKey('existing', currentCipher, 'Current key')]);

  let child: ChildProcess | null = null;
  let serverLog = '';
  const startServer = async (backupKey?: string) => {
    serverLog = '';
    child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        DATA_DIR: dataDir,
        DASHBOARD_SECRET_KEY: SIGNING_SECRET,
        WFM_BACKUP_ENCRYPTION_KEY: backupKey ?? '',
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
    for (let i = 0; i < 100; i += 1) {
      try {
        const response = await fetch(`${base}/api/version`);
        if (response.ok) return;
      } catch {
        // Server is still starting.
      }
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
  t.after(stopServer);
  const ownerToken = createOwnerSessionStore({
    persistFilePath: path.join(dataDir, 'owner-sessions.json'),
    signingSecret: SIGNING_SECRET,
  }).createSession('owner@example.com', { isOwner: true });
  const ownerHeaders = { authorization: `Bearer ${ownerToken}` };
  const call = async (method: string, body?: unknown) => {
    const response = await fetch(`${base}/api/dashboard/full-backup${method === 'POST' ? '/restore' : ''}`, {
      method,
      headers: { 'content-type': 'application/json', ...ownerHeaders },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* retain body text for assertions */ }
    return { status: response.status, json, text };
  };

  await startServer();
  const missingKeyResponse = await call('GET');
  assert.equal(missingKeyResponse.status, 503, missingKeyResponse.text);
  assert.equal(missingKeyResponse.json.code, 'backup_encryption_key_missing_or_invalid');
  await stopServer();

  await startServer(BACKUP_KEY);
  const download = await call('GET');
  assert.equal(download.status, 200, download.text);
  const downloadedEnvelope = JSON.parse(download.text);
  const downloadedCipher = downloadedEnvelope.data.userAiKeys[collection][0].keyEnc as string;
  assert.match(downloadedCipher, /^wfm-bak1\./);
  assert.notEqual(downloadedCipher, VALID_AI_KEY);
  assert.equal(decryptBackupSecret(downloadedCipher, BACKUP_KEY, `${collection}:existing`), 'sk-current-fixture-key-123456');

  const incoming = {
    existing: storedKey('existing', encryptBackupSecret('sk-older-key-value-123456', BACKUP_KEY, `${collection}:existing`), 'Older label'),
    selected: storedKey('selected', encryptBackupSecret(VALID_AI_KEY, BACKUP_KEY, `${collection}:selected`)),
    notSelected: storedKey('not-selected', encryptBackupSecret('sk-unselected-fixture-key-123456', BACKUP_KEY, `${collection}:not-selected`)),
  };
  const backup = buildFullBackupEnvelope({
    appVersion: 'test',
    data: {
      userAiKeys: { [collection]: [incoming.existing, incoming.selected, incoming.notSelected] },
      aiKeyBackupEncryption: BACKUP_ENCRYPTION_FORMAT,
    },
  });
  const restored = await call('POST', {
    backup,
    restoreSelection: { userAiKeys: [{ collection, id: 'existing' }, { collection, id: 'selected' }] },
  });
  assert.equal(restored.status, 200, restored.text);
  assert.equal(restored.json.counts.userAiKeys, 1);
  const afterRestore = await store.list(callerKey);
  assert.equal(afterRestore.find((item) => item.id === 'existing')?.keyEnc, currentCipher);
  assert.ok(afterRestore.some((item) => item.id === 'selected'));
  assert.equal(afterRestore.some((item) => item.id === 'not-selected'), false);
});
