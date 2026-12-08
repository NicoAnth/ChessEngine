# check.ps1 — toutes les verifications du projet, a lancer avant chaque push (pas de CI).
# Usage : ./check.ps1           (pytest + ESLint + TypeScript)
#         ./check.ps1 -Bench    (+ banc perf : resultats d'analyse identiques a la baseline)
param([switch]$Bench)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$python = Join-Path $root "venv\Scripts\python.exe"
$failed = @()

function Invoke-Step($name, [scriptblock]$command) {
    Write-Host "`n== $name" -ForegroundColor Cyan
    & $command
    if ($LASTEXITCODE -ne 0) { $script:failed += $name }
}

Push-Location $root
try {
    Invoke-Step "pytest" { & $python -m pytest -q }
    Invoke-Step "eslint" { npm --prefix web/frontend run lint --silent }
    Invoke-Step "tsc" { npx --prefix web/frontend tsc -p web/frontend/tsconfig.app.json --noEmit }
    if ($Bench) { Invoke-Step "bench" { & $python -u -m bench.perf_bench --runs 1 --mode parallel } }
} finally {
    Pop-Location
}

if ($failed.Count -gt 0) {
    Write-Host "`nECHEC : $($failed -join ', ')" -ForegroundColor Red
    exit 1
}
Write-Host "`nTout est vert." -ForegroundColor Green
