'use strict';
const fs = require('fs');
const path = require('path');

/**
 * Stable Windows data directory (2026-12-18, Youssef: local data vanished
 * after updates). The data dir used to depend on how the app was launched:
 * portable -> beside the EXE, setup -> %APPDATA%\<Arabic app name>, and a
 * manually downloaded EXE in another folder started with an empty profile.
 * Now: adopt whichever known location already holds storage (most recently
 * modified wins), and use one stable %APPDATA%\BalaghatTracker location for
 * fresh installs regardless of launch flavour or folder.
 */
function candidateDataDirs({ appDataDir, portableDir }) {
  const candidates = [];
  if (portableDir) candidates.push(path.join(portableDir, 'BalaghatTrackerData'));
  if (appDataDir) {
    candidates.push(path.join(appDataDir, 'نظام المتابعة', 'BalaghatTrackerData'));
    candidates.push(path.join(appDataDir, 'BalaghatTracker', 'BalaghatTrackerData'));
    candidates.push(path.join(appDataDir, 'balaghat-tracker-desktop', 'BalaghatTrackerData'));
  }
  return [...new Set(candidates)];
}

function stableDataDir({ appDataDir, portableDir }) {
  if (appDataDir) return path.join(appDataDir, 'BalaghatTracker', 'BalaghatTrackerData');
  if (portableDir) return path.join(portableDir, 'BalaghatTrackerData');
  return null;
}

/** Newest mtime among the Chromium storage markers inside a data dir. */
function storageMtime(dir, fsImpl = fs) {
  let newest = 0;
  for (const marker of ['Local Storage', 'IndexedDB', 'Session Storage']) {
    try {
      const stat = fsImpl.statSync(path.join(dir, marker));
      if (stat.mtimeMs > newest) newest = stat.mtimeMs;
    } catch {
      // marker absent
    }
  }
  return newest;
}

function resolveDataDir({ appDataDir, portableDir }, fsImpl = fs) {
  let best = null;
  let bestMtime = 0;
  for (const dir of candidateDataDirs({ appDataDir, portableDir })) {
    const mtime = storageMtime(dir, fsImpl);
    if (mtime > bestMtime) {
      best = dir;
      bestMtime = mtime;
    }
  }
  return best || stableDataDir({ appDataDir, portableDir });
}

module.exports = { candidateDataDirs, stableDataDir, storageMtime, resolveDataDir };
