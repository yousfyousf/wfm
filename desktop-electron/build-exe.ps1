# Builds the Windows installer locally.
# Run from PowerShell:  powershell -ExecutionPolicy Bypass -File .\build-exe.ps1
$ErrorActionPreference = "Stop"

function Invoke-Step([string]$Title, [scriptblock]$Command) {
    Write-Host $Title -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "Step failed (exit code $LASTEXITCODE): $Title"
    }
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org then run this script again." -ForegroundColor Red
    exit 1
}
$nodeMajor = [int]((node -p "process.versions.node.split('.')[0]") -replace '\D', '')
if ($nodeMajor -lt 22) {
    Write-Host "Node.js 22+ is required (found $(node -v)). Install Node.js 22 LTS from https://nodejs.org then run this script again." -ForegroundColor Red
    exit 1
}

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Push-Location $root
try {
    # Unified 2026-12-26: same live backend as PRIMARY_CLOUD_BACKEND (client default).
    if (-not $env:VITE_BACKEND_URL) { $env:VITE_BACKEND_URL = "https://service-99999999999999999-171805764837.asia-southeast1.run.app" }
    if (-not $env:VITE_SHARED_CLOUD_BACKEND) { $env:VITE_SHARED_CLOUD_BACKEND = "https://ais-pre-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app" }
    Invoke-Step "1) Installing web app packages..." { npm ci --legacy-peer-deps --no-audit --no-fund }
    Invoke-Step "2) Building web bundle into desktop-electron\dist ..." { npm run build:electron }

    Set-Location $PSScriptRoot
    $env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
    if (Test-Path "package-lock.json") {
        Invoke-Step "3) Installing Electron build tools..." { npm ci --no-audit --no-fund }
    } else {
        Invoke-Step "3) Installing Electron build tools..." { npm install --no-audit --no-fund }
    }
    Invoke-Step "4) Building Windows installer + portable EXE..." { npm run dist:win }

    Write-Host ""
    Write-Host "Done! Files are in: $PSScriptRoot\release" -ForegroundColor Green
    Write-Host "  BalaghatTracker-Setup-x64.exe    (installer)" -ForegroundColor Green
    Write-Host "  BalaghatTracker-Portable-x64.exe (runs without installing)" -ForegroundColor Green
}
finally {
    Pop-Location
}
