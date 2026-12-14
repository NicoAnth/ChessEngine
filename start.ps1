# start.ps1 — lance ChessEngine en MONO-PROCESS (un seul serveur) et ouvre le navigateur.
# Le backend FastAPI sert l'API ET le frontend buildé. Pour l'usage : double-clique start.bat.
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
# Tout ce qui suit (npm --prefix, uvicorn en module) suppose la racine du depot comme
# dossier courant, quel que soit l'endroit d'ou start.bat (ou un raccourci) est lance.
Set-Location $root
$python = Join-Path $root "venv\Scripts\python.exe"
$dist = Join-Path $root "web\frontend\dist\index.html"

# Premier port libre a partir de 8000 (un autre programme peut deja occuper 8000).
$port = 8000
while ($port -lt 8020 -and (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { $port++ }
$url = "http://127.0.0.1:$port"

if (-not (Test-Path $python)) {
    Write-Error "Python du venv introuvable : $python (cree le venv et installe web/backend/requirements.txt)"
    exit 1
}

# Dependances Python : (re)installe si requirements.txt est plus recent que la derniere
# installation (ex. apres un git pull qui ajoute un paquet).
$requirements = Join-Path $root "web\backend\requirements.txt"
$pipStamp = Join-Path $root "venv\.requirements-installed"
if (-not (Test-Path $pipStamp) -or (Get-Item $requirements).LastWriteTime -gt (Get-Item $pipStamp).LastWriteTime) {
    Write-Host "Installation des dependances Python..." -ForegroundColor Cyan
    & $python -m pip install --quiet --disable-pip-version-check -r $requirements
    if ($LASTEXITCODE -ne 0) { Write-Error "pip install a echoue"; exit 1 }
    Set-Content -Path $pipStamp -Value (Get-Date -Format o)
}

# Dependances du frontend : (re)installe si package-lock.json est plus recent que la
# derniere installation (ex. apres un git pull qui ajoute un paquet).
$frontend = Join-Path $root "web\frontend"
$lock = Join-Path $frontend "package-lock.json"
$installed = Join-Path $frontend "node_modules\.package-lock.json"
if (-not (Test-Path $installed) -or (Get-Item $lock).LastWriteTime -gt (Get-Item $installed).LastWriteTime) {
    Write-Host "Installation des dependances du frontend..." -ForegroundColor Cyan
    # Lance DANS le dossier : npm 10 ignore --prefix pour 'install' et cherche package.json a la racine.
    Push-Location $frontend
    try { npm install } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { Write-Error "npm install a echoue"; exit 1 }
    (Get-Item $installed).LastWriteTime = Get-Date
}

# Build le frontend s'il manque ou si une source est plus recente que le dernier build
# (ex. apres un git pull). Aucun build si rien n'a change.
$sources = @(Get-ChildItem (Join-Path $frontend "src"), (Join-Path $frontend "public") -Recurse -File)
$sources += Get-Item (Join-Path $frontend "index.html"), $lock
$newest = ($sources | Sort-Object LastWriteTime -Descending | Select-Object -First 1).LastWriteTime
if (-not (Test-Path $dist) -or $newest -gt (Get-Item $dist).LastWriteTime) {
    Write-Host "Build du frontend..." -ForegroundColor Cyan
    npm --prefix web/frontend run build
    if ($LASTEXITCODE -ne 0) { Write-Error "Build du frontend echoue"; exit 1 }
}

Write-Host "ChessEngine -> $url   (Ctrl+C pour arreter)" -ForegroundColor Green

# Ouvre le navigateur des que le serveur repond (poll en arriere-plan).
Start-Job -ScriptBlock {
    param($u)
    for ($i = 0; $i -lt 40; $i++) {
        try { Invoke-WebRequest "$u/api/health" -UseBasicParsing -TimeoutSec 2 | Out-Null; break }
        catch { Start-Sleep -Milliseconds 500 }
    }
    Start-Process $u
} -ArgumentList $url | Out-Null

# Un seul uvicorn (API + UI), lance EN MODULE depuis la racine avec le Python du venv.
& $python -m uvicorn web.backend.main:app --host 127.0.0.1 --port $port
