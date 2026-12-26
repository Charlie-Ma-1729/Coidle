# Local test server (no AI, time fast-forward). Run on Windows from a local clone only, never on the live share.
# Usage: powershell -File scripts/testserver.ps1 [-NoBuild] [-Reset]
param([switch]$NoBuild, [switch]$Reset)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if ($root -notmatch "^[A-Za-z]:\\Users\\") { throw "Run this from a local clone, not from the live server folder." }
Set-Location $root
$env:TEST_SERVER = "1"
$env:DB_PATH = "data-test/coidle.db"
$env:PORT = "2331"
$env:HOST = "127.0.0.1"
$env:NODE_ENV = "development"
$env:OPENROUTER_API_KEY = ""
$env:OPENROUTER_KEY = ""
$env:OPENROUTER_TEST_KEY = ""
if ($Reset -and (Test-Path "data-test")) { Remove-Item -Recurse -Force "data-test" }
New-Item -ItemType Directory -Force "data-test" | Out-Null
if (-not $NoBuild) {
  npm run build:client
  if ($LASTEXITCODE -ne 0) { throw "build failed" }
}
npx tsx --tsconfig tsconfig.json server/src/dev/seed.ts
if ($LASTEXITCODE -ne 0) { throw "seed failed" }
npx tsx --tsconfig tsconfig.json server/src/index.ts
