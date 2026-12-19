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

const STORAGE_MARKERS = ['Local Storage', 'IndexedDB', 'Session Storage'];

/** Inspect a storage marker folder to estimate whether it holds real data. */
function inspectMarker(markerDir, fsImpl = fs) {
  let mtime = 0;
  let bytes = 0;
  let files = 0;
  try {
    const stat = fsImpl.statSync(markerDir);
    mtime = Number(stat.mtimeMs) || 0;
    if (typeof fsImpl.readdirSync === 'function') {
      const stack = [markerDir];
      let visited = 0;
      while (stack.length > 0 && visited < 200) {
        const cur = stack.pop();
        let entries = [];
        try {
          entries = fsImpl.readdirSync(cur, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          visited += 1;
          const full = path.join(cur, entry.name);
          if (entry.isDirectory && entry.isDirectory()) {
            stack.push(full);
          } else {
            files += 1;
            try {
              const fsStat = fsImpl.statSync(full);
              bytes += Number(fsStat.size) || 0;
              if (Number(fsStat.mtimeMs) > mtime) mtime = Number(fsStat.mtimeMs);
            } catch {
              // unreadable entry
            }
          }
        }
      }
    }
  } catch {
    // marker absent
  }
  return { mtime, bytes, files };
}

/** Newest mtime among the Chromium storage markers inside a data dir. */
function storageMtime(dir, fsImpl = fs) {
  let newest = 0;
  for (const marker of STORAGE_MARKERS) {
    try {
      const stat = fsImpl.statSync(path.join(dir, marker));
      if (stat.mtimeMs > newest) newest = stat.mtimeMs;
    } catch {
      // marker absent
    }
  }
  return newest;
}

/**
 * Evaluate whether a candidate directory contains real user storage, plus its
 * newest timestamp. A populated folder always outranks an empty/bare folder
 * created by an accidental launch in another directory.
 */
function storageStats(dir, fsImpl = fs) {
  let mtime = 0;
  let bytes = 0;
  let files = 0;
  let markersPresent = 0;
  for (const marker of STORAGE_MARKERS) {
    const markerDir = path.join(dir, marker);
    try {
      fsImpl.statSync(markerDir);
      markersPresent += 1;
    } catch {
      continue;
    }
    const info = inspectMarker(markerDir, fsImpl);
    if (info.mtime > mtime) mtime = info.mtime;
    bytes += info.bytes;
    files += info.files;
  }
  const hasRealData = files > 0 && bytes > 0;
  return { markersPresent, files, bytes, mtime, hasRealData };
}

function resolveDataDir({ appDataDir, portableDir }, fsImpl = fs) {
  const ranked = [];
  for (const dir of candidateDataDirs({ appDataDir, portableDir })) {
    const stats = storageStats(dir, fsImpl);
    if (stats.markersPresent > 0 || stats.mtime > 0) {
      ranked.push({ dir, ...stats });
    }
  }
  if (ranked.length === 0) return stableDataDir({ appDataDir, portableDir });
  ranked.sort((a, b) => {
    // Populated storage always beats empty/bare storage dirs regardless of mtime.
    if (a.hasRealData !== b.hasRealData) return a.hasRealData ? -1 : 1;
    // When both hold data (or neither has readable file stats, e.g. mock fs),
    // prefer the most recently modified directory; break ties by bytes.
    if (b.mtime !== a.mtime) return b.mtime - a.mtime;
    if (b.bytes !== a.bytes) return b.bytes - a.bytes;
    return b.files - a.files;
  });
  return ranked[0].dir;
}

module.exports = { candidateDataDirs, stableDataDir, storageMtime, storageStats, resolveDataDir };
