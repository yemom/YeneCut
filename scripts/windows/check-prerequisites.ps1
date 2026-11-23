<#
  YeneCut AI - Comprehensive Windows Prerequisites Checker (v2)

  Verifies: Windows version, PowerShell version, Node.js, npm, Python,
  FFmpeg, Python venv, engine requirements, AI engine port availability,
  plugin build availability, environment variables, Premiere Pro running
  state, and UDT availability.

  Output: PASS / WARNING / FAIL lines. Exit code 1 if any FAIL; 0 otherwise.
#>

param(
    [switch]$Quiet = $false
)

$ErrorActionPreference = "Continue"

function P([string]$msg) { if (-not $Quiet) { Write-Host $msg -ForegroundColor Gray } }
function Ok([string]$msg) { if (-not $Quiet) { Write-Host "    [PASS] $msg" -ForegroundColor Green } }
function Warn([string]$msg) { if (-not $Quiet) { Write-Host "    [WARN] $msg" -ForegroundColor Yellow } }
function Fail([string]$msg) { if (-not $Quiet) { Write-Host "    [FAIL] $msg" -ForegroundColor Red } }

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = (Resolve-Path "$scriptDir\..\..").Path
$engineDir = "$rootDir\apps\ai-engine"
$pluginDir = "$rootDir\apps\premiere-plugin"

$failCount = 0
$warnCount = 0

Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "     YeneCut AI - Prerequisites Check (Comprehensive)" -ForegroundColor Cyan
Write-Host "==============================================================" -ForegroundColor Cyan

# - 1. OS & Platform -
try {
    $os = Get-CimInstance Win32_OperatingSystem
    $caption = $os.Caption
    $version = $os.Version
    if ($caption -match "Windows 1[01]") { Ok "OS: $caption" }
    elseif ($caption -match "Windows [78]") { Warn "OS: $caption (Windows 11 recommended)" }
    else { Warn "OS: $caption" }
} catch {
    Fail "Could not detect operating system"
    $failCount++
}

# - 2. PowerShell -
$psVer = $PSVersionTable.PSVersion
if ($psVer.Major -ge 7) { Ok "PowerShell: $psVer (7+ recommended)" }
elseif ($psVer.Major -eq 5 -and $psVer.Minor -ge 1) { Warn "PowerShell: $psVer (5.1 works, 7 recommended)" }
else { Fail "PowerShell: $psVer is too old"; $failCount++ }

# - 3. Node.js -
try {
    $nodeVersion = (node -v 2>$null).Trim()
    $cleanVer = $nodeVersion -replace '^v',''
    $parts = $cleanVer.Split('.')
    $nodeMajor = [int]$parts[0]
    $nodeMinor = if ($parts.Length -gt 1) { [int]$parts[1] } else { 0 }
    # Vite 8 requirement: Node 20.19+ or 22.12+ (or newer major like 23+)
    $nodeSupported = ($nodeMajor -eq 20 -and $nodeMinor -ge 19) -or ($nodeMajor -eq 22 -and $nodeMinor -ge 12) -or ($nodeMajor -ge 23)
    if ($nodeSupported) {
        Ok "Node.js: $nodeVersion (Vite 8 compatible: 20.19+ or 22.12+)"
    } else {
        Fail "Node.js 20.19+ or 22.12+ required by Vite 8, found: $nodeVersion"
        $failCount++
    }
} catch { Fail "Node.js not found on PATH"; $failCount++ }

# - 4. npm -
try {
    $npmVersion = (npm -v 2>$null).Trim()
    if ($npmVersion) { Ok "npm: $npmVersion" } else { Fail "npm not found on PATH"; $failCount++ }
} catch { Fail "npm not found on PATH"; $failCount++ }

# - 5. Python -
try {
    $pyVersion = (python --version 2>&1).ToString().Trim()
    $match = [regex]::Match($pyVersion, "Python (\d+)\.(\d+)")
    if ($match.Success -and ([int]$match.Groups[1].Value -ge 3 -or $match.Groups[2].Value) -ge 0) {
        $ok = [int]$match.Groups[1].Value -eq 3 -and [int]$match.Groups[2].Value -ge 10
        if ($ok) { Ok "$pyVersion" } else { Fail "Python 3.10+ required, found: $pyVersion"; $failCount++ }
    } else { Fail "Python version not detected: $pyVersion"; $failCount++ }
} catch { Fail "Python not found on PATH"; $failCount++ }

# - 6. FFmpeg -
try {
    $ffmpegVersion = (ffmpeg -version 2>$null | Select-Object -First 1).ToString().Trim()
    if ($ffmpegVersion -match "ffmpeg version") { Ok "FFmpeg: $ffmpegVersion" }
    else { Warn "FFmpeg not on PATH ($ffmpegVersion) - non-WAV media extraction will fail"; $warnCount++ }
} catch { Warn "FFmpeg not found on PATH - non-WAV media extraction will fail"; $warnCount++ }

# - 7. Virtual environment -
$venvPython = "$engineDir\.venv\Scripts\python.exe"
if (Test-Path $venvPython) {
    Ok "Python venv: exists ($engineDir\.venv)"
    try {
        $venvMajor = ([regex]::Match((& $venvPython -m pip --version 2>&1).ToString(), "pip (\d+)").Groups[1].Value)
        if ($venvMajor) { Ok "pip in venv: v$venvMajor" }
    } catch { Warn "pip not detected inside venv" ; $warnCount++ }
} else {
    Warn "Python venv missing at $engineDir\.venv - run setup-yenecut.ps1"; $warnCount++
}

# - 8. Engine requirements present -
if (Test-Path "$engineDir\requirements.txt") { Ok "Engine requirements.txt present" }
else { Fail "Engine requirements.txt missing at $engineDir\requirements.txt"; $failCount++ }

# - 9. AI engine port availability -
$portInUse = Get-NetTCPConnection -LocalAddress "127.0.0.1" -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
if ($portInUse) {
    $pid = $portInUse.OwningProcess
    $proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
    if ($proc) {
        # Check if it's already a YeneCut engine (health OK)
        $healthy = $false
        try { $h = Invoke-RestMethod -Uri "http://127.0.0.1:8765/health" -UseBasicParsing -TimeoutSec 3; $healthy = ($h.status -eq "ok") } catch { }
        if ($healthy) { Warn "Port 8765 is already serving the YeneCut engine (PID $pid)" }
        else { Warn "Port 8765 is already in use by process '$($proc.ProcessName)' (PID $pid) - YeneCut may not start" }
    }
    $warnCount++
} else {
    Ok "Port 8765 is free"
}

# - 10. Plugin build availability -
$distManifest = "$pluginDir\dist\manifest.json"
if (Test-Path $distManifest) { Ok "Plugin build present: $pluginDir\dist\manifest.json" }
else { Warn "Plugin build missing at $pluginDir\dist - run setup-yenecut.ps1 or build-plugin"; $warnCount++ }

# - 11. Environment variables -
$envVars = @("YENECUT_ENGINE_TOKEN", "YENECUT_TEMP_DIR", "YENECUT_MODEL_DIR", "YENECUT_FFMPEG_PATH")
$envIssues = 0
foreach ($var in $envVars) {
    if ($null -eq (Get-ChildItem Env:$var -ErrorAction SilentlyContinue)) {
        P "    Note: Env var $var is not set (optional - has safe defaults)"
    }
}
$credFile = "$env:LOCALAPPDATA\YeneCut\engine-credentials.json"
if (Test-Path $credFile) { Ok "Pairing credentials present: $credFile" }
else { Warn "Pairing credentials missing at $credFile - setup-yenecut.ps1 will generate them"; $warnCount++ }

# - 12. Adobe Premiere Pro running? -
$ppro = Get-Process -Name "Premiere Pro*" -ErrorAction SilentlyContinue
if ($ppro) {
    Ok "Adobe Premiere Pro is running: $($ppro.ProcessName) (PID $($ppro.Id))"
} else {
    Warn "Adobe Premiere Pro is not currently running (start it to test the plugin)"
    $warnCount++
}

# - 13. UDT (Adobe UXP Developer Tool) availability -
$udt = Get-Process -Name "*udt*" -ErrorAction SilentlyContinue
if ($udt) { Ok "UXP Developer Tool (UDT) is running: $($udt[0].ProcessName)" }
else { Warn "UXP Developer Tool (UDT) is not running - install it from Adobe CC to develop plugins" ; $warnCount++ }

# - 14. FFmpeg port of whisper availability via venv (optional) -
# (faster-whisper is checked lazily by /health - skip here)

Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "Summary: FAIL: $failCount, WARN: $warnCount" -ForegroundColor $(if ($failCount -gt 0) { "Red" } elseif ($warnCount -gt 0) { "Yellow" } else { "Green" })
if ($failCount -gt 0) { exit 1 } else { exit 0 }
