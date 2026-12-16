import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DISALLOWED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function resolveServerDataDir(
  env: Record<string, string | undefined> = process.env,
  fallbackDir: string = path.resolve(process.cwd(), '.data')
): string {
  const candidates = [env.DATA_DIR, env.BALAGHAT_DATA_DIR, env.CLOUD_RUN_DATA_DIR];
  for (const raw of candidates) {
    if (typeof raw === 'string' && raw.trim()) {
      return path.resolve(raw.trim());
    }
  }
  // Cloud Run (incl. AI Studio publishes) has a read-only/ephemeral app dir;
  // /tmp is the writable location. Without this, local saves fail and the
  // social store surfaced 503 on every edit.
  if (env.K_SERVICE) return path.resolve('/tmp/wfm-data');
  return path.resolve(fallbackDir);
}

const fileWriteLockDepth = new Map<string, number>();

/**
 * Serializes concurrent synchronous mutations for a given target file path
 * and guarantees atomic swap via temp file + rename + validated rolling .bak backup.
 */
export function runWithFileWriteLock<T>(filePath: string, fn: () => T): T {
  const normalized = path.resolve(filePath);
  const depth = fileWriteLockDepth.get(normalized) ?? 0;
  fileWriteLockDepth.set(normalized, depth + 1);
  try {
    return fn();
  } finally {
    const remaining = (fileWriteLockDepth.get(normalized) ?? 1) - 1;
    if (remaining <= 0) {
      fileWriteLockDepth.delete(normalized);
    } else {
      fileWriteLockDepth.set(normalized, remaining);
    }
  }
}

export function getActiveWriteLockCount(): number {
  return fileWriteLockDepth.size;
}

const fileAsyncQueue = new Map<string, Promise<void>>();

/**
 * Async write mutex queue per target file so overlapping async backup/persist jobs
 * never interleave writes or race on rename targets.
 */
export function enqueueSerializedFileTask<T>(
  filePath: string,
  task: () => Promise<T> | T
): Promise<T> {
  const normalized = path.resolve(filePath);
  const prev = fileAsyncQueue.get(normalized) || Promise.resolve();
  const nextPromise = prev.then(() => task());
  const marker = nextPromise.then(
    () => undefined,
    () => undefined
  );
  fileAsyncQueue.set(normalized, marker);
  marker.finally(() => {
    if (fileAsyncQueue.get(normalized) === marker) {
      fileAsyncQueue.delete(normalized);
    }
  });
  return nextPromise;
}

function getBackupPath(filePath: string): string {
  return `${filePath}.bak`;
}

function defaultTextValidator(raw: string): boolean {
  return Boolean(raw && raw.trim().length > 0);
}

export function isValidJsonText(raw: string): boolean {
  if (!raw || !raw.trim()) return false;
  try {
    JSON.parse(raw);
    return true;
  } catch {
    return false;
  }
}

export function atomicWriteTextSync(
  filePath: string,
  content: string,
  options?: {
    keepBackup?: boolean;
    validateBackup?: (raw: string) => boolean;
    mode?: number;
  }
): void {
  const resolvedTarget = path.resolve(filePath);
  const dir = path.dirname(resolvedTarget);
  const keepBackup = options?.keepBackup !== false;
  const validateFn = options?.validateBackup || defaultTextValidator;

  runWithFileWriteLock(resolvedTarget, () => {
    fs.mkdirSync(dir, { recursive: true });

    if (keepBackup && fs.existsSync(resolvedTarget)) {
      try {
        const existing = fs.readFileSync(resolvedTarget, 'utf-8');
        if (validateFn(existing)) {
          const backupPath = getBackupPath(resolvedTarget);
          const backupTmp = `${backupPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
          fs.writeFileSync(backupTmp, existing, {
            encoding: 'utf-8',
            ...(options?.mode !== undefined ? { mode: options.mode } : {}),
          });
          fs.renameSync(backupTmp, backupPath);
        }
      } catch {
        // do not block primary atomic write if backup refresh fails
      }
    }

    const tmpPath = `${resolvedTarget}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    try {
      fs.writeFileSync(tmpPath, content, {
        encoding: 'utf-8',
        ...(options?.mode !== undefined ? { mode: options.mode } : {}),
      });
      fs.renameSync(tmpPath, resolvedTarget);
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore temp cleanup failure
      }
      throw err;
    }
  });
}

export function atomicWriteJsonSync(
  filePath: string,
  data: unknown,
  options?: { keepBackup?: boolean; mode?: number }
): void {
  const json = JSON.stringify(data, null, 2);
  atomicWriteTextSync(filePath, json, {
    keepBackup: options?.keepBackup,
    validateBackup: isValidJsonText,
    mode: options?.mode,
  });
}

export function readJsonWithBackupFallback<T = unknown>(
  filePath: string,
  reviver?: (key: string, value: unknown) => unknown
): { data: T | null; recoveredFromBackup: boolean } {
  const resolved = path.resolve(filePath);
  const tryParse = (target: string): T | null => {
    try {
      if (!fs.existsSync(target)) return null;
      const raw = fs.readFileSync(target, 'utf-8');
      if (!raw || !raw.trim()) return null;
      const safeReviver = (key: string, value: unknown) => {
        if (DISALLOWED_OBJECT_KEYS.has(key)) return undefined;
        return reviver ? reviver(key, value) : value;
      };
      return JSON.parse(raw, safeReviver) as T;
    } catch {
      return null;
    }
  };

  const primary = tryParse(resolved);
  if (primary !== null) {
    return { data: primary, recoveredFromBackup: false };
  }

  const backup = tryParse(getBackupPath(resolved));
  if (backup !== null) {
    try {
      atomicWriteJsonSync(resolved, backup, { keepBackup: false });
    } catch {
      // keep serving recovered backup data cleanly
    }
    return { data: backup, recoveredFromBackup: true };
  }

  return { data: null, recoveredFromBackup: false };
}

export function createCloudBackupManager(options: {
  dataDir: string;
  intervalMs?: number;
  maxSnapshots?: number;
  collectSnapshot: () => Record<string, unknown>;
}) {
  const backupsDir = path.resolve(options.dataDir, 'backups');
  const maxSnapshots = Math.max(2, Math.min(50, options.maxSnapshots ?? 12));
  const intervalMs = Math.max(30_000, options.intervalMs ?? 10 * 60 * 1000);
  let timer: ReturnType<typeof setInterval> | null = null;

  const runBackupNow = (): { ok: boolean; filePath?: string; error?: string } => {
    try {
      fs.mkdirSync(backupsDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const targetPath = path.join(backupsDir, `auto-backup-${stamp}.json`);
      const snapshotPayload = {
        createdAt: new Date().toISOString(),
        dataDir: options.dataDir,
        snapshot: options.collectSnapshot(),
      };
      atomicWriteJsonSync(targetPath, snapshotPayload, { keepBackup: false, mode: 0o600 });

      const existing = fs
        .readdirSync(backupsDir)
        .filter((f) => f.startsWith('auto-backup-') && f.endsWith('.json'))
        .sort();
      while (existing.length > maxSnapshots) {
        const oldest = existing.shift();
        if (oldest) {
          try {
            fs.unlinkSync(path.join(backupsDir, oldest));
          } catch {
            // ignore cleanup failure
          }
        }
      }
      return { ok: true, filePath: targetPath };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const start = () => {
    if (timer) return;
    timer = setInterval(() => {
      runBackupNow();
    }, intervalMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  };

  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  };

  return {
    backupsDir,
    runBackupNow,
    start,
    stop,
  };
}
