import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  atomicWriteJsonSync,
  createCloudBackupManager,
  enqueueSerializedFileTask,
  getActiveWriteLockCount,
  isValidJsonText,
  readJsonWithBackupFallback,
  resolveServerDataDir,
  runWithFileWriteLock,
} from './persistentJsonStore.js';

test('resolveServerDataDir respects DATA_DIR, BALAGHAT_DATA_DIR, CLOUD_RUN_DATA_DIR precedence', () => {
  const fallback = path.resolve('/tmp/fallback-data');
  assert.equal(
    resolveServerDataDir(
      {
        DATA_DIR: '/var/data/primary',
        BALAGHAT_DATA_DIR: '/var/data/secondary',
        CLOUD_RUN_DATA_DIR: '/var/data/cloud',
      },
      fallback
    ),
    path.resolve('/var/data/primary')
  );
  assert.equal(
    resolveServerDataDir(
      {
        DATA_DIR: '   ',
        BALAGHAT_DATA_DIR: '/var/data/secondary',
      },
      fallback
    ),
    path.resolve('/var/data/secondary')
  );
  assert.equal(
    resolveServerDataDir(
      {
        CLOUD_RUN_DATA_DIR: '/var/data/cloud',
      },
      fallback
    ),
    path.resolve('/var/data/cloud')
  );
  assert.equal(resolveServerDataDir({}, fallback), fallback);
});

test('atomicWriteJsonSync writes cleanly without tmp leftovers, rotates .bak, and recovers from corrupt primary JSON', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-pjs-'));
  const targetFile = path.join(tmpDir, 'reports.json');
  try {
    atomicWriteJsonSync(targetFile, [{ id: 'r1', count: 1 }]);
    assert.equal(fs.existsSync(targetFile), true);
    assert.equal(fs.existsSync(`${targetFile}.bak`), false);

    // Second write refreshes .bak with previous valid payload
    atomicWriteJsonSync(targetFile, [{ id: 'r1', count: 1 }, { id: 'r2', count: 2 }]);
    assert.equal(fs.existsSync(`${targetFile}.bak`), true);
    const dirEntries = fs.readdirSync(tmpDir);
    assert.equal(
      dirEntries.some((name) => name.includes('.tmp-')),
      false,
      'no leftover temporary files after atomic swap'
    );

    // Corrupt primary JSON file and verify auto-recovery + auto-heal from .bak
    fs.writeFileSync(targetFile, '{"broken": [', 'utf-8');
    assert.equal(isValidJsonText(fs.readFileSync(targetFile, 'utf-8')), false);

    const recovered = readJsonWithBackupFallback<Array<{ id: string; count: number }>>(targetFile);
    assert.equal(recovered.recoveredFromBackup, true);
    assert.equal(recovered.data?.length, 1);
    assert.equal(recovered.data?.[0]?.id, 'r1');

    // Primary file should now be self-healed to valid JSON
    assert.equal(isValidJsonText(fs.readFileSync(targetFile, 'utf-8')), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readJsonWithBackupFallback strips prototype pollution keys', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-proto-'));
  const targetFile = path.join(tmpDir, 'unsafe.json');
  try {
    fs.writeFileSync(
      targetFile,
      '{"safe":"ok","__proto__":{"polluted":true},"constructor":{"bad":1}}',
      'utf-8'
    );
    const res = readJsonWithBackupFallback<Record<string, unknown>>(targetFile);
    assert.equal(res.recoveredFromBackup, false);
    assert.equal(res.data?.safe, 'ok');
    assert.equal(Object.prototype.hasOwnProperty.call(res.data || {}, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(res.data || {}, 'constructor'), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runWithFileWriteLock and enqueueSerializedFileTask serialize concurrent tasks and clear lock state', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-lock-'));
  const targetFile = path.join(tmpDir, 'queue.json');
  try {
    const syncVal = runWithFileWriteLock(targetFile, () => {
      assert.equal(getActiveWriteLockCount() >= 1, true);
      return 42;
    });
    assert.equal(syncVal, 42);
    assert.equal(getActiveWriteLockCount(), 0);

    const order: number[] = [];
    await Promise.all([
      enqueueSerializedFileTask(targetFile, async () => {
        await new Promise((r) => setTimeout(r, 20));
        order.push(1);
      }),
      enqueueSerializedFileTask(targetFile, async () => {
        order.push(2);
      }),
      enqueueSerializedFileTask(targetFile, async () => {
        order.push(3);
      }),
    ]);
    assert.deepEqual(order, [1, 2, 3]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createCloudBackupManager creates snapshots and enforces maxSnapshots retention', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balaghat-bakmgr-'));
  try {
    let counter = 0;
    const mgr = createCloudBackupManager({
      dataDir: tmpDir,
      maxSnapshots: 2,
      intervalMs: 60_000,
      collectSnapshot: () => ({ seq: ++counter }),
    });

    const b1 = mgr.runBackupNow();
    assert.equal(b1.ok, true);
    await new Promise((r) => setTimeout(r, 15));
    const b2 = mgr.runBackupNow();
    assert.equal(b2.ok, true);
    await new Promise((r) => setTimeout(r, 15));
    const b3 = mgr.runBackupNow();
    assert.equal(b3.ok, true);

    const files = fs
      .readdirSync(mgr.backupsDir)
      .filter((f) => f.startsWith('auto-backup-') && f.endsWith('.json'));
    assert.equal(files.length, 2);
    mgr.stop();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
