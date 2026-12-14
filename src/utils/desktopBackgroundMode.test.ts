import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DESKTOP_BACKGROUND_SETTINGS,
  STORAGE_DESKTOP_BG_SETTINGS_KEY,
  loadDesktopBackgroundSettings,
  normalizeDesktopBackgroundSettings,
  resolveWindowCloseDecision,
  saveDesktopBackgroundSettings,
} from './desktopBackgroundMode';

class MemoryStorageMock implements Pick<Storage, 'getItem' | 'setItem'> {
  private readonly store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

test('normalizes, saves, and loads Windows background tray preferences safely', () => {
  const storage = new MemoryStorageMock();
  assert.deepEqual(
    loadDesktopBackgroundSettings(storage),
    DEFAULT_DESKTOP_BACKGROUND_SETTINGS
  );

  const invalidNormalized = normalizeDesktopBackgroundSettings({
    closeBehavior: 'unknown' as never,
    minimizeToTray: 1 as unknown as boolean,
  });
  assert.equal(invalidNormalized.closeBehavior, 'background_tray');
  assert.equal(invalidNormalized.minimizeToTray, true);

  const saved = saveDesktopBackgroundSettings(
    {
      closeBehavior: 'full_quit',
      minimizeToTray: false,
      lowSpecMode: true,
    },
    storage
  );
  assert.equal(saved.closeBehavior, 'full_quit');
  assert.equal(saved.lowSpecMode, true);
  assert.ok(storage.getItem(STORAGE_DESKTOP_BG_SETTINGS_KEY));

  const reloaded = loadDesktopBackgroundSettings(storage);
  assert.deepEqual(reloaded, saved);
});

test('resolveWindowCloseDecision hides to tray when background_tray is enabled, suppresses tray balloon in lowSpecMode, and quits on explicit quit', () => {
  // Default Windows tray mode hides window and keeps sync timers alive
  const hidePending = resolveWindowCloseDecision({
    isQuitting: false,
    closeBehavior: 'background_tray',
    platform: 'win32',
    trayAvailable: true,
    lowSpecMode: false,
    pendingSyncCount: 3,
  });
  assert.equal(hidePending.action, 'hide_to_tray');
  assert.equal(hidePending.shouldFlushBeforeAction, true);
  assert.equal(hidePending.shouldNotifyTray, true);
  assert.equal(hidePending.preserveSession, true);

  // Auto Low-Spec Mode suppresses repeated tray notification balloons while keeping background persistence
  const hideLowSpec = resolveWindowCloseDecision({
    isQuitting: false,
    closeBehavior: 'background_tray',
    platform: 'win32',
    trayAvailable: true,
    lowSpecMode: true,
    pendingSyncCount: 0,
  });
  assert.equal(hideLowSpec.action, 'hide_to_tray');
  assert.equal(hideLowSpec.shouldFlushBeforeAction, false);
  assert.equal(hideLowSpec.shouldNotifyTray, false);

  // User picked 'full_quit' or clicked Tray 'Quit App Completely'
  const fullQuit = resolveWindowCloseDecision({
    isQuitting: false,
    closeBehavior: 'full_quit',
    platform: 'win32',
    trayAvailable: true,
    pendingSyncCount: 2,
  });
  assert.equal(fullQuit.action, 'quit');
  assert.equal(fullQuit.shouldFlushBeforeAction, true);
  assert.equal(fullQuit.shouldNotifyTray, false);

  const explicitTrayQuit = resolveWindowCloseDecision({
    isQuitting: true,
    closeBehavior: 'background_tray',
    platform: 'win32',
    trayAvailable: true,
  });
  assert.equal(explicitTrayQuit.action, 'quit');
});

test('Electron main.cjs & preload.cjs implement System Tray, backgroundThrottling, IPC controls, and Portable EXE resilience', () => {
  const mainSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'desktop-electron/main.cjs'),
    'utf8'
  );
  const preloadSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'desktop-electron/preload.cjs'),
    'utf8'
  );

  // System Tray + Background persistence
  for (const token of [
    'new Tray(',
    'Menu.buildFromTemplate',
    'createSystemTray',
    'performFinalQuit',
    'setBackgroundThrottling',
    'desktop-background.json',
    'window-background-hidden',
    'trigger-background-sync',
    'background-mode-changed',
    'خروج نهائي من البرنامج',
    'الاستمرار في الخلفية عند الإغلاق',
  ]) {
    assert.ok(mainSrc.includes(token), `Missing Tray/Background token in main.cjs: ${token}`);
  }

  // Portable EXE storage & update safety
  for (const portableToken of [
    'PORTABLE_EXECUTABLE_DIR',
    'BalaghatTrackerData',
    'isPortableRuntime',
    'resolvePortableDataDir',
    'resolveDefaultBackupDir',
    'get-runtime-info',
  ]) {
    assert.ok(
      mainSrc.includes(portableToken),
      `Missing Windows Portable token in main.cjs: ${portableToken}`
    );
  }

  // Preload bridge exposes all background mode + runtime channels
  for (const bridgeFn of [
    'getRuntimeInfo',
    'setBackgroundModeSettings',
    'getBackgroundModeState',
    'showMainWindow',
    'quitAppFully',
    'onBackgroundModeChanged',
    'onTriggerBackgroundSync',
    'onWindowBackgroundHidden',
  ]) {
    assert.ok(
      preloadSrc.includes(bridgeFn),
      `Missing preload IPC helper: ${bridgeFn}`
    );
  }
});
