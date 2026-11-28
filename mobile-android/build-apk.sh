#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "1) Building web assets..."
cd "$ROOT_DIR"
npm install
npm run build

echo "2) Preparing Capacitor Android project..."
cd "$SCRIPT_DIR"
npm install
if [ ! -d "android" ]; then
  npx cap add android
fi
node scripts/configure-android.mjs
npx cap sync android

echo "3) Building Android Debug APK..."
cd android
chmod +x gradlew
./gradlew assembleDebug

APK_PATH="app/build/outputs/apk/debug/app-debug.apk"
echo "Done! APK built at: $SCRIPT_DIR/android/$APK_PATH"
