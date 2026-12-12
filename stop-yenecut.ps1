<#
  YeneCut AI - One-Command Windows Stop

  Stops ONLY the YeneCut AI engine process started by start-yenecut.ps1
  (tracked by PID file at $LOCALAPPDATA\YeneCut\engine.pid). It never kills
  unrelated Python, Node, FFmpeg, or Adobe processes.

  Usage:   .\stop-yenecut.ps1
#>

$ErrorActionPreference = "Continue"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = (Resolve-Path "$scriptDir").Path
$pidFile = "$env:LOCALAPPDATA\YeneCut\engine.pid"

Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "     YeneCut AI - Stop AI Engine" -ForegroundColor Cyan
Write-Host "==============================================================" -ForegroundColor Cyan

Write-Host "[1/4] Reading YeneCut process record" -ForegroundColor Cyan
$enginePid = $null
if (Test-Path $pidFile) {
    try {
        $enginePid = [int](Get-Content $pidFile -Raw).Trim()
        if ($enginePid -le 0) { $enginePid = $null; Write-Host "      WARN: PID file contains invalid value" -ForegroundColor Yellow }
    } catch { $enginePid = $null; Write-Host "      WARN: Could not parse $pidFile" -ForegroundColor Yellow }
}

Write-Host "[2/4] Checking engine status" -ForegroundColor Cyan
$proc = $null
$refused = $false
if ($enginePid) {
    $proc = Get-Process -Id $enginePid -ErrorAction SilentlyContinue
    if ($proc) {
        # PID reuse guard: never kill a process that is not our uvicorn engine.
        $cmdLine = $null
        try {
            $cmdLine = (Get-CimInstance Win32_Process -Filter "ProcessId = $enginePid" -ErrorAction Stop).CommandLine
        } catch { }
        if ($cmdLine -and ($cmdLine -notmatch 'uvicorn' -or $cmdLine -notmatch 'app\.main:app')) {
            Write-Host "      WARN: PID $enginePid is '$($proc.ProcessName)' and does not look like the YeneCut engine. Refusing to stop it." -ForegroundColor Yellow
            Write-Host "            Command line: $cmdLine" -ForegroundColor Gray
            $proc = $null
            $refused = $true
        }
    }
    if ($proc) {
        Write-Host "      Found YeneCut engine process (PID $enginePid, name '$($proc.ProcessName)'). Stopping..." -ForegroundColor Green
        Write-Host "[3/4] Stopping engine" -ForegroundColor Cyan
        try {
            Stop-Process -Id $enginePid -Force -ErrorAction Stop
            # Verify it exited
            $gone = $false
            for ($i = 0; $i -lt 10; $i++) {
                Start-Sleep -Milliseconds 500
                if (-not (Get-Process -Id $enginePid -ErrorAction SilentlyContinue)) { $gone = $true; break }
            }
            if ($gone) { Write-Host "      PASS: Engine process $enginePid stopped." -ForegroundColor Green }
            else { Write-Host "      WARN: Process $enginePid still running after 5s - it may take longer to shut down." -ForegroundColor Yellow }
        } catch {
            Write-Host "      WARN: Could not stop process ${enginePid}: $($_)" -ForegroundColor Yellow
        }
    } elseif (-not $refused) {
        Write-Host "      PASS: Engine was not running (PID $enginePid already exited)." -ForegroundColor Green
    }
} else {
    Write-Host "      PASS: No YeneCut engine process tracked (none started by YeneCut, or already stopped)." -ForegroundColor Green
    # Check if something listens on 8765 - report but do NOT kill (not ours)
    try {
        $conn = Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
        if ($conn) {
            $owners = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
            if ($owners) {
                Write-Host "      NOTE: A process '$($owners.ProcessName)' (PID $($owners.Id)) still listens on 127.0.0.1:8765." -ForegroundColor Gray
                Write-Host "            Stop it manually, or run from a YeneCut-started session so stop-yenecut tracks it." -ForegroundColor Gray
            } else {
                Write-Host "      NOTE: Something still listens on 127.0.0.1:8765." -ForegroundColor Gray
            }
        }
    } catch {
        # No listener.
    }
}

# Clean up the PID file only when we actually resolved/stopped it.
# If we refused to kill a reused PID, keep the file for the user to inspect.
if ((Test-Path $pidFile) -and -not $refused) {
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}
Write-Host "[4/4] Cleanup" -ForegroundColor Cyan
Write-Host "      PID file cleaned up." -ForegroundColor Gray
Write-Host "==============================================================" -ForegroundColor Cyan
exit 0
