# YeneCut AI - Start Local FastAPI Engine
param(
    [int]$Port = 8765,
    [string]$Host = "127.0.0.1",
    [switch]$NoReload = $false
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = (Resolve-Path "$scriptDir\..").Path
$engineDir = "$rootDir\apps\ai-engine"

# Load pairing token if present
$credentialFile = "$env:LOCALAPPDATA\YeneCut\engine-credentials.json"
if (Test-Path $credentialFile) {
    try {
        $cred = Get-Content $credentialFile -Raw | ConvertFrom-Json
        $env:YENECUT_ENGINE_TOKEN = $cred.token
        Write-Host "Loaded pairing token from $credentialFile" -ForegroundColor Cyan
    } catch {
        Write-Host "Warning: Could not read $credentialFile; the engine will resolve or generate its own token." -ForegroundColor Yellow
    }
} else {
    Write-Host "Warning: No pairing credentials found at $credentialFile. Run setup-ai-engine.ps1 first." -ForegroundColor Yellow
}

Set-Location $engineDir

$python = "python"
$venvPython = "$engineDir\.venv\Scripts\python.exe"
if (Test-Path $venvPython) {
    & $venvPython -c "import fastapi, uvicorn" 2>$null
    if ($LASTEXITCODE -eq 0) { $python = $venvPython }
}

$reloadArg = if ($NoReload) { @() } else { @("--reload") }

Write-Host "Starting YeneCut AI Engine on http://${Host}:${Port}..." -ForegroundColor Green
& $python -m uvicorn app.main:app --app-dir "$engineDir" --host $Host --port $Port @reloadArg
