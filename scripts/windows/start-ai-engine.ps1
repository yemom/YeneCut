# YeneCut AI - Start Local FastAPI Engine (Windows 11, Foreground)
# Prefer .\start-yenecut.ps1 for the full one-command lifecycle.

param(
    [int]$Port = 8765,
    [string]$EngineHost = "127.0.0.1",
    [switch]$NoReload = $false,
    [switch]$KeepOpen = $true
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = (Resolve-Path "$scriptDir\..\..").Path
$engineDir = "$rootDir\apps\ai-engine"

# Load pairing token if present
$credentialFile = "$env:LOCALAPPDATA\YeneCut\engine-credentials.json"
if (Test-Path $credentialFile) {
    try {
        $cred = Get-Content $credentialFile -Raw | ConvertFrom-Json
        if ($cred.port -and $Port -eq 8765) { $Port = [int]$cred.port }
        $env:YENECUT_ENGINE_TOKEN = $cred.token
        Write-Host "Loaded pairing token from $credentialFile" -ForegroundColor Cyan
    } catch {
        Write-Host "Warning: Could not read $credentialFile" -ForegroundColor Yellow
    }
} else {
    Write-Host "Warning: No pairing credentials found at $credentialFile. The engine will generate one on first start." -ForegroundColor Yellow
}

# Ensure logs dir exists
$logsDir = "$engineDir\logs"
if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Path $logsDir -Force | Out-Null }

Set-Location $engineDir

$python = "python"
$venvPython = "$engineDir\.venv\Scripts\python.exe"
if (Test-Path $venvPython) {
    & $venvPython -c "import fastapi, uvicorn" 2>$null
    if ($LASTEXITCODE -eq 0) { $python = $venvPython }
}

$reloadArg = if ($NoReload) { @() } else { @("--reload") }

Write-Host "Starting YeneCut AI Engine on http://${EngineHost}:${Port}..." -ForegroundColor Green
Write-Host "Health endpoint: http://${EngineHost}:${Port}/health" -ForegroundColor Gray
Write-Host "Press Ctrl+C to stop." -ForegroundColor Gray

$quotedEngineDir = '"' + $engineDir + '"'
$argList = @("-m", "uvicorn", "app.main:app", "--app-dir", $quotedEngineDir, "--host", "$EngineHost", "--port", "$Port")
if (-not $NoReload) { $argList += "--reload" }
$proc = Start-Process -FilePath $python -ArgumentList $argList -PassThru -ErrorAction Stop

# Record PID so stop-yenecut.ps1 can find and stop it
$dir = Split-Path "$env:LOCALAPPDATA\YeneCut\engine.pid" -Parent
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
Set-Content -Path "$env:LOCALAPPDATA\YeneCut\engine.pid" -Value "$($proc.Id)" -Encoding utf8

# Wait for health (foreground)
$healthy = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    try {
        $health = Invoke-RestMethod -Uri "http://${EngineHost}:${Port}/health" -UseBasicParsing -TimeoutSec 3
        if ($health.status -eq "ok") {
            $healthy = $true
            Write-Host "Health check OK (engine version $($health.version), ffmpeg: $($health.ffmpeg_available))." -ForegroundColor Green
            break
        }
    } catch {
        # Starting up
    }
}

if ($KeepOpen) {
    while ($proc -and -not $proc.HasExited) {
        Start-Sleep -Seconds 5
    }
    if ($proc.HasExited) {
        Write-Host "Engine process exited (code $($proc.ExitCode))." -ForegroundColor Yellow
    }
} else {
    Write-Host "Engine process PID: $($proc.Id) (stop with .\stop-yenecut.ps1)" -ForegroundColor Gray
}
