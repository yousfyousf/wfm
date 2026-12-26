// scripts/bump-version.js
//
// Bumps the application version across the entire codebase (semver).
// Usage:
//   node scripts/bump-version.js            # bumps patch (e.g. 1.2.6 -> 1.2.7)
//   node scripts/bump-version.js minor      # bumps minor (e.g. 1.2.6 -> 1.3.0)
//   node scripts/bump-version.js major      # bumps major (e.g. 1.2.6 -> 2.0.0)
//   node scripts/bump-version.js 1.2.7      # sets an explicit version
//   node scripts/bump-version.js patch --notes="وصف التحديث"
//
// Updates:
//   - package.json "version"
//   - desktop-electron/package.json "version"
//   - mobile-android/package.json "version"
//   - src/utils/versionTracker.ts CURRENT_APP_VERSION
//   - src/utils/operatorProfile.ts CURRENT_APP_VERSION (if declared)
//   - public/version.json (version, releaseTitle, publishedDate, optional releaseNotes)
//   - server/githubUpdates.ts fallback currentVersion default
//   - desktop-electron/package-lock.json "version" + packages[""].version
//   - mobile-android/package-lock.json "version" + packages[""].version
//   - python_app/config.py APP_VERSION (if declared)
//   - python_app/README.md title version (v\d+\.\d+\.\d+)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const rootPkgPath = path.join(rootDir, 'package.json');
const electronPkgPath = path.join(rootDir, 'desktop-electron', 'package.json');
const androidPkgPath = path.join(rootDir, 'mobile-android', 'package.json');
const operatorProfilePath = path.join(rootDir, 'src', 'utils', 'operatorProfile.ts');
const versionTrackerPath = path.join(rootDir, 'src', 'utils', 'versionTracker.ts');
const publicVersionPath = path.join(rootDir, 'public', 'version.json');
const serverGithubPath = path.join(rootDir, 'server', 'githubUpdates.ts');

const serverPath = path.join(rootDir, 'server.ts');
const electronLockPath = path.join(rootDir, 'desktop-electron', 'package-lock.json');
const androidLockPath = path.join(rootDir, 'mobile-android', 'package-lock.json');
const pythonConfigPath = path.join(rootDir, 'python_app', 'config.py');
const pythonReadmePath = path.join(rootDir, 'python_app', 'README.md');

function parseVersion(v) {
  const m = String(v || '1.0.0').trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) throw new Error(`Invalid version "${v}". Use semver like 1.2.3.`);
  const rawPatch = m[3];
  const padLength = rawPatch.length > 1 && rawPatch.startsWith('0') ? rawPatch.length : 1;
  return [Number(m[1]), Number(m[2]), Number(m[3]), padLength];
}

function renderVersion(major, minor, patch, padLength = 1) {
  const patchStr = padLength > 1 ? String(patch).padStart(padLength, '0') : String(patch);
  return `${major}.${minor}.${patchStr}`;
}

function bump(part, current) {
  const pad = current[3] || 1;
  if (part === 'patch') return [current[0], current[1], current[2] + 1, pad];
  if (part === 'minor') return [current[0], current[1] + 1, 0, 1];
  if (part === 'major') return [current[0] + 1, 0, 0, 1];
  return current;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, obj) {
  fs.writeFileSync(file, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
}

function main() {
  const args = process.argv.slice(2);
  let part = '';
  let releaseNotesArg = '';

  for (const arg of args) {
    if (arg.startsWith('--notes=')) {
      releaseNotesArg = arg.slice('--notes='.length).trim();
    } else if (!part) {
      part = arg.trim();
    }
  }

  const rootPkg = readJson(rootPkgPath);
  const currentVersion = parseVersion(rootPkg.version);
  let nextVersion;

  if (!part || part === 'patch' || part === 'minor' || part === 'major') {
    nextVersion = renderVersion(...bump(part || 'patch', currentVersion));
  } else {
    nextVersion = renderVersion(...parseVersion(part));
  }

  // 1) Update all package.json manifests (web root, electron desktop, android capacitor)
  for (const pkgPath of [rootPkgPath, electronPkgPath, androidPkgPath]) {
    if (fs.existsSync(pkgPath)) {
      const pkg = readJson(pkgPath);
      pkg.version = nextVersion;
      writeJson(pkgPath, pkg);
      console.log(`[bump-version] UPDATED  ${path.relative(rootDir, pkgPath)} -> ${nextVersion}`);
    }
  }

  // 2) Update CURRENT_APP_VERSION constant in versionTracker.ts (and operatorProfile.ts if declared)
  const opRe = /CURRENT_APP_VERSION\s*=\s*['"][^'"]+['"]/g;
  for (const targetFile of [versionTrackerPath, operatorProfilePath]) {
    if (fs.existsSync(targetFile)) {
      const content = fs.readFileSync(targetFile, 'utf8');
      if (opRe.test(content)) {
        opRe.lastIndex = 0;
        fs.writeFileSync(
          targetFile,
          content.replace(opRe, `CURRENT_APP_VERSION = '${nextVersion}'`),
          'utf8'
        );
        console.log(`[bump-version] UPDATED  ${path.relative(rootDir, targetFile)} -> ${nextVersion}`);
      }
    }
  }

  // 3) Update server.ts APP_VERSION
  if (fs.existsSync(serverPath)) {
    const serverCode = fs.readFileSync(serverPath, 'utf8');
    const srvRe = /const\s+APP_VERSION\s*=\s*['"][^'"]+['"]/g;
    if (srvRe.test(serverCode)) {
      fs.writeFileSync(
        serverPath,
        serverCode.replace(srvRe, `const APP_VERSION = '${nextVersion}'`),
        'utf8'
      );
      console.log(`[bump-version] UPDATED  ${path.relative(rootDir, serverPath)} -> ${nextVersion}`);
    }
  }

  // 4) Update server/githubUpdates.ts fallback currentVersion default
  if (fs.existsSync(serverGithubPath)) {
    const serverSrc = fs.readFileSync(serverGithubPath, 'utf8');
    const fallbackRe =
      /(params\.currentVersion\s*\|\|\s*')(\d+\.\d+\.\d+)('\)\.replace\([^)]+\)\s*\|\|\s*')(\d+\.\d+\.\d+)(')/;
    if (fallbackRe.test(serverSrc)) {
      fs.writeFileSync(
        serverGithubPath,
        serverSrc.replace(fallbackRe, `$1${nextVersion}$3${nextVersion}$5`),
        'utf8'
      );
      console.log(`[bump-version] UPDATED  ${path.relative(rootDir, serverGithubPath)} -> ${nextVersion}`);
    }
  }

  // 5) Update public/version.json (version, releaseTitle, publishedDate, optional releaseNotes)
  if (fs.existsSync(publicVersionPath)) {
    const pv = readJson(publicVersionPath);
    pv.version = nextVersion;
    if (typeof pv.releaseTitle === 'string' && /\d+\.\d+\.\d+/.test(pv.releaseTitle)) {
      pv.releaseTitle = pv.releaseTitle.replace(/\d+\.\d+\.\d+/, nextVersion);
    } else {
      pv.releaseTitle = `الإصدار ${nextVersion} — نظام متابعة البلاغات الميدانية`;
    }
    if (releaseNotesArg) {
      pv.releaseNotes = releaseNotesArg;
    }
    pv.publishedDate = new Date().toISOString().slice(0, 10);
    pv.publishedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    writeJson(publicVersionPath, pv);
    console.log(`[bump-version] UPDATED  ${path.relative(rootDir, publicVersionPath)} -> ${nextVersion}`);
  }

  // 6) Sync the electron/android package-lock.json version fields, which
  // otherwise stay pinned to an old release (they were stuck at 2.0.40).
  for (const lockPath of [electronLockPath, androidLockPath]) {
    if (fs.existsSync(lockPath)) {
      const lock = readJson(lockPath);
      if (lock.version !== nextVersion) {
        lock.version = nextVersion;
        if (lock.packages && lock.packages['']) {
          lock.packages[''].version = nextVersion;
        }
        writeJson(lockPath, lock);
        console.log(`[bump-version] UPDATED  ${path.relative(rootDir, lockPath)} -> ${nextVersion}`);
      }
    }
  }

  // 7) python_app version surface: config.py APP_VERSION + README title.
  if (fs.existsSync(pythonConfigPath)) {
    const cfg = fs.readFileSync(pythonConfigPath, 'utf8');
    const cfgRe = /(APP_VERSION\s*=\s*['\"])(\d+\.\d+\.\d+)(['\"])/;
    if (cfgRe.test(cfg)) {
      fs.writeFileSync(pythonConfigPath, cfg.replace(cfgRe, `$1${nextVersion}$3`), 'utf8');
      console.log(`[bump-version] UPDATED  ${path.relative(rootDir, pythonConfigPath)} -> ${nextVersion}`);
    }
  }
  if (fs.existsSync(pythonReadmePath)) {
    const readme = fs.readFileSync(pythonReadmePath, 'utf8');
    const readmeRe = /(v\d+\.\d+\.\d+)/;
    if (readmeRe.test(readme)) {
      fs.writeFileSync(pythonReadmePath, readme.replace(readmeRe, `v${nextVersion}`), 'utf8');
      console.log(`[bump-version] UPDATED  ${path.relative(rootDir, pythonReadmePath)} -> ${nextVersion}`);
    }
  }

  console.log(`[bump-version] DONE -> ${nextVersion}`);
}

main();
