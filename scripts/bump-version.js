// scripts/bump-version.js
//
// Bumps the application version across the entire codebase (semver).
// Usage:
//   node scripts/bump-version.js            # bumps patch (1.1.0 -> 1.1.1)
//   node scripts/bump-version.js minor      # bumps minor (1.1.0 -> 1.2.0)
//   node scripts/bump-version.js major      # bumps major (1.1.0 -> 2.0.0)
//   node scripts/bump-version.js 1.2.3      # sets an explicit version
//
// Updates:
//   - package.json "version"
//   - src/utils/operatorProfile.ts CURRENT_APP_VERSION
//   - desktop-electron/main.cjs version (if present)
//
// Safety: this is the only tool that should ever hand-edit these files.
// Never do it by hand (the git history will not record the change correctly).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = __dirname; // scripts/
const indexPath = path.resolve(root, '..', 'package.json');
const operatorProfilePath = path.resolve(root, '..', 'src', 'utils', 'operatorProfile.ts');
const versionTrackerPath = path.resolve(root, '..', 'src', 'utils', 'versionTracker.ts');
const publicVersionPath = path.resolve(root, '..', 'public', 'version.json');
const electronMainPath = path.resolve(root, '..', 'desktop-electron', 'main.cjs');

function parseVersion(v) {
  const m = String(v || '1.0.0').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) throw new Error(`Invalid version "${v}". Use semver like 1.2.3.`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function renderVersion(major, minor, patch) {
  return `${major}.${minor}.${patch}`;
}

function bump(part, current) {
  if (part === 'patch') return [current[0], current[1], current[2] + 1];
  if (part === 'minor') return [current[0], current[1] + 1, 0];
  if (part === 'major') return [current[0] + 1, 0, 0];
  return current; // explicit version string passed in
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, obj) {
  fs.writeFileSync(file, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
}

function replaceInFile(filePath, oldText, newText) {
  if (!fs.existsSync(filePath)) {
    console.warn(`[bump-version] SKIP (missing file): ${filePath}`);
    return false;
  }
  let src = fs.readFileSync(filePath, 'utf8');
  if (!src.includes(oldText)) {
    console.warn(`[bump-version] SKIP (pattern not found): ${filePath}`);
    return false;
  }
  fs.writeFileSync(filePath, src.split(oldText).join(newText), 'utf8');
  return true;
}

function main() {
  const part = process.argv[2];
  let nextVersion;

  if (['major', 'minor', 'patch'].includes(part)) {
    const { version } = readJson(indexPath);
    nextVersion = renderVersion(...bump(part, parseVersion(version)));
  } else if (part) {
    nextVersion = part;
  } else {
    const { version } = readJson(indexPath);
    nextVersion = renderVersion(...bump('patch', parseVersion(version)));
  }

  // 1) package.json
  const pkg = readJson(indexPath);
  pkg.version = nextVersion;
  writeJson(indexPath, pkg);
  console.log(`[bump-version] package.json -> ${nextVersion}`);

  // 2) operatorProfile.ts & versionTracker.ts (CURRENT_APP_VERSION = 'X.Y.Z')
  const opRe = /CURRENT_APP_VERSION\s*=\s*['"][^'"]+['"]/g;
  for (const targetFile of [versionTrackerPath, operatorProfilePath]) {
    if (fs.existsSync(targetFile)) {
      const content = fs.readFileSync(targetFile, 'utf8');
      if (opRe.test(content)) {
        opRe.lastIndex = 0;
        fs.writeFileSync(targetFile, content.replace(opRe, `CURRENT_APP_VERSION = '${nextVersion}'`), 'utf8');
        console.log(`[bump-version] UPDATED  ${targetFile}`);
      }
    }
  }

  // 2b) public/version.json
  if (fs.existsSync(publicVersionPath)) {
    const pv = readJson(publicVersionPath);
    pv.version = nextVersion;
    pv.publishedDate = new Date().toISOString().slice(0, 10);
    writeJson(publicVersionPath, pv);
    console.log(`[bump-version] public/version.json -> ${nextVersion}`);
  }

  // 3) desktop-electron (if it exposes a version)
  if (fs.existsSync(electronMainPath)) {
    const src = fs.readFileSync(electronMainPath, 'utf8');
    // match "version": "1.1.0" or version = '1.1.0'
    const electronNew = src.replace(
      /(?:version["\'\s=:]+|"\d+\.\d+\.\d+")/,
      `'${nextVersion}'`
    );
    // only rewrite if a quote-enclosed version was actually present
    if (electronNew !== src) {
      fs.writeFileSync(electronMainPath, electronNew, 'utf8');
      console.log(`[bump-version] UPDATED  ${electronMainPath}`);
    } else {
      console.warn(`[bump-version] SKIP (no quoted version found): ${electronMainPath}`);
    }
  }

  console.log(`[bump-version] DONE -> ${nextVersion}`);
}

main();
