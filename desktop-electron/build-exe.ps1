$ErrorActionPreference = "Stop"

Write-Host "1) Building web bundle (dist/)..." -ForegroundColor Cyan
Set-Location "$PSScriptRoot\.."
npm install
npm run build

Write-Host "2) Copying dist/ into desktop-electron/dist/..." -ForegroundColor Cyan
$electronDist = "$PSScriptRoot\dist"
if (Test-Path $electronDist) { Remove-Item -Recurse -Force $electronDist }
Copy-Item -Recurse -Force ".\dist" $electronDist

Write-Host "3) Building Windows EXE..." -ForegroundColor Cyan
Set-Location $PSScriptRoot
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm install
npm run dist:win

Write-Host "Done! EXE files are in desktop-electron\release\" -ForegroundColor Green
