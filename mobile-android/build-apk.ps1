$ErrorActionPreference = "Stop"
node "$PSScriptRoot\scripts\build-apk.mjs" @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
