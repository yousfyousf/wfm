$ErrorActionPreference = "Stop"

if (-not $env:VITE_BACKEND_URL) { $env:VITE_BACKEND_URL = "https://ais-dev-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app" }
if (-not $env:VITE_SHARED_CLOUD_BACKEND) { $env:VITE_SHARED_CLOUD_BACKEND = "https://ais-pre-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app" }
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
