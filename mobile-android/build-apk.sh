#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

export VITE_BACKEND_URL="${VITE_BACKEND_URL:-https://ais-dev-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app}"
export VITE_SHARED_CLOUD_BACKEND="${VITE_SHARED_CLOUD_BACKEND:-https://ais-pre-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app}"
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
./gradlew assembleDebug --no-daemon --stacktrace --max-workers=2

mkdir -p ../out
APK_PATH=$(find app/build/outputs/apk/debug -type f -name "*.apk" | head -n 1 || true)
if [ -n "$APK_PATH" ] && [ -f "$APK_PATH" ]; then
  cp "$APK_PATH" ../out/BalaghatTracker-Android.apk
else
  cp app/build/outputs/apk/debug/app-debug.apk ../out/BalaghatTracker-Android.apk
fi
echo "Done! APK built at: $SCRIPT_DIR/out/BalaghatTracker-Android.apk"
