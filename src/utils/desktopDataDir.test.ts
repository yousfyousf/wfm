import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { resolveDataDir, stableDataDir } = require('../../desktop-electron/dataDir.cjs');

function fakeFs(mtimes: Record<string, number>) {
  return {
    statSync(p: string) {
      const hit = Object.entries(mtimes).find(([dir]) => p.startsWith(dir));
      if (!hit) throw new Error('ENOENT');
      return { mtimeMs: hit[1] };
    },
  };
}

test('windows data dir adopts existing storage wherever it lives (2026-12-18)', () => {
  const appDataDir = 'C:\\Users\\y\\AppData\\Roaming';
  const portableDir = 'D:\\Downloads';
  const portableData = path.join(portableDir, 'BalaghatTrackerData');
  const setupData = path.join(appDataDir, 'نظام المتابعة', 'BalaghatTrackerData');
  // Portable copy newer: adopted even when launched as setup.
  assert.equal(
    resolveDataDir({ appDataDir, portableDir }, fakeFs({ [portableData]: 200, [setupData]: 100 })),
    portableData
  );
  // Setup copy newer: adopted even when a portable EXE runs elsewhere.
  assert.equal(
    resolveDataDir({ appDataDir, portableDir: 'E:\\Elsewhere' }, fakeFs({ [setupData]: 300 })),
    setupData
  );
  // Fresh install: one stable location regardless of launch folder.
  assert.equal(
    resolveDataDir({ appDataDir, portableDir }, fakeFs({})),
    stableDataDir({ appDataDir, portableDir })
  );
  assert.equal(
    resolveDataDir({ appDataDir, portableDir: 'F:\\NewFolder' }, fakeFs({})),
    stableDataDir({ appDataDir, portableDir })
  );
});

test('populated older data dir outranks newer empty folder created by accidental launch', () => {
  const appDataDir = 'C:\\Users\\y\\AppData\\Roaming';
  const portableDir = 'D:\\Downloads';
  const realData = path.join(appDataDir, 'BalaghatTracker', 'BalaghatTrackerData');
  const emptyNew = path.join(portableDir, 'BalaghatTrackerData');
  const fsMock = {
    statSync(p: string) {
      if (p.startsWith(realData)) {
        if (p.endsWith('000003.log')) return { mtimeMs: 100, size: 4096 };
        return { mtimeMs: 100, size: 0 };
      }
      if (p.startsWith(emptyNew)) return { mtimeMs: 9999, size: 0 };
      throw new Error('ENOENT');
    },
    readdirSync(p: string) {
      if (p === path.join(realData, 'Local Storage')) {
        return [{ name: '000003.log', isDirectory: () => false }];
      }
      return [];
    },
  };
  assert.equal(resolveDataDir({ appDataDir, portableDir }, fsMock), realData);
});
