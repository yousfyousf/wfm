$ErrorActionPreference = "Stop"

Write-Host "1) Building web assets..." -ForegroundColor Cyan
Set-Location "$PSScriptRoot\.."
npm install
npm run build

Write-Host "2) Preparing Capacitor Android project..." -ForegroundColor Cyan
Set-Location $PSScriptRoot
npm install
if (-not (Test-Path "android")) {
    npx cap add android
}
node scripts/configure-android.mjs
npx cap sync android

Write-Host "3) Building Android Debug APK..." -ForegroundColor Cyan
Set-Location "$PSScriptRoot\android"
.\gradlew.bat assembleDebug

Write-Host "Done! APK built at mobile-android\android\app\build\outputs\apk\debug\app-debug.apk" -ForegroundColor Green
