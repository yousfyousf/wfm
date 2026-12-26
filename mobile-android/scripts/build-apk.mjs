#!/usr/bin/env node
// Cross-platform Android debug-APK build:
//   web bundle (build:android) -> Capacitor add/configure/sync -> Gradle.
// Used by `npm run apk:build` in the repo root and by build-apk.sh/.ps1.
// Requires JDK 17 and an Android SDK (platform 34 + build-tools 34.0.0)
// reachable via ANDROID_HOME / ANDROID_SDK_ROOT or local.properties.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mobileRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = path.join(mobileRoot, '..');
const isWindows = process.platform === 'win32';

const env = {
  ...process.env,
  VITE_BACKEND_URL:
    process.env.VITE_BACKEND_URL ||
    // Unified 2026-12-26: live Cloud Run backend (matches PRIMARY_CLOUD_BACKEND).
    'https://service-99999999999999999-171805764837.asia-southeast1.run.app',
  VITE_SHARED_CLOUD_BACKEND:
    process.env.VITE_SHARED_CLOUD_BACKEND ||
    'https://ais-pre-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app',
};

function run(command, cwd) {
  console.log(`\n$ ${command}  (in ${path.relative(rootDir, cwd) || '.'})`);
  execSync(command, { cwd, env, stdio: 'inherit' });
}

console.log('1) Building web assets for Android...');
run('npm install --no-audit --no-fund', rootDir);
run('npm run build:android', rootDir);

console.log('\n2) Preparing Capacitor Android project...');
run('npm install --no-audit --no-fund', mobileRoot);
if (!fs.existsSync(path.join(mobileRoot, 'android'))) {
  run('npx cap add android', mobileRoot);
}
run('node scripts/configure-android.mjs', mobileRoot);
run('npx cap sync android', mobileRoot);

console.log('\n3) Building Android Debug APK...');
const androidDir = path.join(mobileRoot, 'android');
if (!isWindows) {
  try {
    fs.chmodSync(path.join(androidDir, 'gradlew'), 0o755);
  } catch {
    // gradlew may already be executable
  }
}
run(
  isWindows
    ? 'gradlew.bat assembleDebug --no-daemon --stacktrace --max-workers=2'
    : './gradlew assembleDebug --no-daemon --stacktrace --max-workers=2',
  androidDir
);

const apkSource = path.join(
  androidDir,
  'app',
  'build',
  'outputs',
  'apk',
  'debug',
  'app-debug.apk'
);
if (!fs.existsSync(apkSource)) {
  console.error(`APK not found at ${apkSource}`);
  process.exit(1);
}
const outDir = path.join(mobileRoot, 'out');
fs.mkdirSync(outDir, { recursive: true });
const apkDest = path.join(outDir, 'BalaghatTracker-Android.apk');
fs.copyFileSync(apkSource, apkDest);
console.log(`\nDone! APK built at: ${apkDest}`);
