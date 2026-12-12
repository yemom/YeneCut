<#
  YeneCut AI - One-Command Windows Start

  Starts the local FastAPI AI engine (uvicorn) on http://127.0.0.1:8765,
  waits for the health endpoint, confirms health, and displays the plugin
  build location. Does NOT claim the Premiere plugin has loaded.

  Usage:   .\start-yenecut.ps1            # start (background)
           .\start-yenecut.ps1 -Port 9000 # custom port
  Stop:    .\stop-yenecut.ps1
#>

param(
    [int]$Port = 8765,
    [string]$EngineHost = "127.0.0.1"
)

$ErrorActionPreference = "Continue"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = (Resolve-Path "$scriptDir").Path
$engineDir = "$rootDir\apps\ai-engine"
$pluginDir = "$rootDir\apps\premiere-plugin"
$venvPython = "$engineDir\.venv\Scripts\python.exe"
$pidFile = "$env:LOCALAPPDATA\YeneCut\engine.pid"

Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "     YeneCut AI - Start AI Engine (${EngineHost}:${Port})" -ForegroundColor Cyan
Write-Host "==============================================================" -ForegroundColor Cyan

# - 1. Check configuration -
Write-Host "[1/6] Configuration check" -ForegroundColor Cyan
$credFile = "$env:LOCALAPPDATA\YeneCut\engine-credentials.json"
if (-not (Test-Path $venvPython)) {
    Write-Host "      FAIL: AI engine Python venv missing at $venvPython. Run setup-yenecut.ps1 first." -ForegroundColor Red
    exit 1
}
if (-not (Test-Path "$engineDir\requirements.txt")) {
    Write-Host "      FAIL: requirements.txt missing. Run setup-yenecut.ps1 first." -ForegroundColor Red
    exit 1
}
if (-not (Test-Path "$pluginDir\dist\manifest.json")) {
    Write-Host "      WARN: Plugin build missing at $pluginDir\dist. Run setup-yenecut.ps1 or build-plugin." -ForegroundColor Yellow
}
if (-not (Test-Path $credFile)) {
    Write-Host "      FAIL: Pairing credentials missing at $credFile. Run setup-yenecut.ps1 first." -ForegroundColor Red
    exit 1
}
try { $cred = Get-Content $credFile -Raw | ConvertFrom-Json } catch { Write-Host "      WARN: Could not parse $credFile" -ForegroundColor Yellow; $cred = $null }
if ($cred -and $cred.port -and $Port -eq 8765) { $Port = [int]$cred.port }
Write-Host "      PASS: Configuration ok" -ForegroundColor Green

# - 2. Health check (is it already running?) -
Write-Host "[2/6] Health check" -ForegroundColor Cyan
$alreadyRunning = $false
try {
    $health = Invoke-RestMethod -Uri "http://${EngineHost}:${Port}/health" -UseBasicParsing -TimeoutSec 5
    if ($health.status -eq "ok") {
        $alreadyRunning = $true
        Write-Host "      Engine is already running (version $($health.version))." -ForegroundColor Yellow
    }
} catch {
    # Not running - we will start it.
}
if ($alreadyRunning) {
    Write-Host "[3/6] Plugin build location" -ForegroundColor Cyan
    if (Test-Path "$pluginDir\dist\manifest.json") { Write-Host "      $pluginDir\dist" -ForegroundColor Green }
    else { Write-Host "      Plugin build missing: $pluginDir\dist (run setup-yenecut.ps1 or build-plugin)" -ForegroundColor Yellow }
    Write-Host "`nEngine is already running. Connect the plugin in Premiere Pro:" -ForegroundColor Cyan
    Write-Host "  In UDT: Add Plugin -> select apps\premiere-plugin\dist\manifest.json -> click Load" -ForegroundColor Gray
    Write-Host "  In Premiere Pro: Window > UXP Plugins > YeneCut AI" -ForegroundColor Gray
    exit 0
}

# - 3. Load pairing token into environment -
Write-Host "[3/6] Pairing token" -ForegroundColor Cyan
if ($cred -and $cred.token) {
    $env:YENECUT_ENGINE_TOKEN = $cred.token
    Write-Host "      Loaded token from $credFile" -ForegroundColor Green
} else {
    Write-Host "      WARN: No token in $credFile - engine will generate one on first start. Paste it later in the plugin Settings tab." -ForegroundColor Yellow
}

# - 4. Start the engine (background) -
Write-Host "[4/6] Starting AI engine..." -ForegroundColor Cyan
Set-Location $engineDir
$process = $null
try {
    $quotedEngineDir = '"' + $engineDir + '"'
    $argList = @("-m", "uvicorn", "app.main:app", "--app-dir", $quotedEngineDir, "--host", "$EngineHost", "--port", "$Port", "--log-level", "info")
    $process = Start-Process -FilePath $venvPython -ArgumentList $argList -WorkingDirectory $engineDir -PassThru -ErrorAction Stop
    Write-Host "      Started uvicorn (PID $($process.Id))" -ForegroundColor Green
} catch {
    Write-Host "      FAIL: Could not start the engine: $($_)" -ForegroundColor Red
    exit 1
}

# Record the PID so stop-yenecut.ps1 only kills our process
$dir = Split-Path $pidFile -Parent
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
Set-Content -Path $pidFile -Value "$($process.Id)" -Encoding utf8
Write-Host "      PID recorded at $pidFile" -ForegroundColor Gray

# - 5. Wait for health endpoint -
Write-Host "[5/6] Waiting for health endpoint (up to 60s)..." -ForegroundColor Cyan
$healthy = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    if ($process.HasExited) {
        Write-Host "      FAIL: Engine process exited (exit code $($process.ExitCode)). Check logs in $engineDir\logs" -ForegroundColor Red
        exit 1
    }
    try {
        $health = Invoke-RestMethod -Uri "http://${EngineHost}:${Port}/health" -UseBasicParsing -TimeoutSec 5
        if ($health.status -eq "ok") { $healthy = $true; break }
    } catch {
        # Still starting up - keep polling.
    }
}
if ($healthy) {
    Write-Host "      PASS: Health check OK - engine version $($health.version), ffmpeg available: $($health.ffmpeg_available)" -ForegroundColor Green
} else {
    Write-Host "      WARN: Engine did not report healthy within 60s. See $engineDir\logs" -ForegroundColor Yellow
}

# - 6. Report -
Write-Host "[6/6] Summary" -ForegroundColor Cyan
if (Test-Path "$pluginDir\dist\manifest.json") {
    Write-Host "      Plugin build location: $pluginDir\dist" -ForegroundColor Green
    Write-Host "      In UDT: Add Plugin -> select $pluginDir\dist\manifest.json -> Load" -ForegroundColor Gray
    Write-Host "      In Premiere Pro: Window > UXP Plugins > YeneCut AI" -ForegroundColor Gray
} else {
    Write-Host "      WARN: Plugin build missing - run setup-yenecut.ps1 or build-plugin first" -ForegroundColor Yellow
}
Write-Host "      Stop with: .\stop-yenecut.ps1" -ForegroundColor Gray
Write-Host "==============================================================" -ForegroundColor Cyan
if ($healthy) { exit 0 } else { exit 1 }
