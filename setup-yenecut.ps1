<#
  YeneCut AI - One-Command Windows Setup (idempotent)

  Checks prerequisites, creates the Python venv, installs Python + Node
  dependencies, validates configuration, generates the secure pairing token
  when required, builds the plugin, and reports results.

  Run as:  .\setup-yenecut.ps1
  Options: [-SkipBuild]  [-ForceReinstall]
#>

param(
    [switch]$SkipBuild = $false,
    [switch]$ForceReinstall = $false
)

$ErrorActionPreference = "Continue"

function Step([string]$msg)   { Write-Host "[1/8] $msg" -ForegroundColor Cyan }
function Ok([string]$msg)      { Write-Host "      PASS  $msg" -ForegroundColor Green }
function Warn([string]$msg)   { Write-Host "      WARN  $msg" -ForegroundColor Yellow }
function Fail([string]$msg)   { Write-Host "      FAIL  $msg" -ForegroundColor Red }

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = (Resolve-Path "$scriptDir").Path
$engineDir = "$rootDir\apps\ai-engine"
$pluginDir = "$rootDir\apps\premiere-plugin"
$failures = 0
$warnings = 0

Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "     YeneCut AI - One-Command Windows Setup                 " -ForegroundColor Cyan
Write-Host "     $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')                          " -ForegroundColor Gray
Write-Host "==============================================================" -ForegroundColor Cyan

# - 1. Prerequisites check -
Write-Host "`n[1/8] Prerequisites check" -ForegroundColor Cyan
$prereqScript = "$scriptDir\scripts\windows\check-prerequisites.ps1"
if (Test-Path $prereqScript) {
    $prereqExit = 0
    try {
        & powershell -NoProfile -ExecutionPolicy Bypass -File $prereqScript
        $prereqExit = $LASTEXITCODE
    } catch { $prereqExit = 1 }
    if ($prereqExit -ne 0) {
        Write-Host "      WARN  Core prerequisites failed - continuing so you can see what's missing." -ForegroundColor Yellow
        $warnings++
    } else {
        Ok "Prerequisites check passed"
    }
} else {
    Warn "Prerequisites checker not found at $prereqScript"
    $warnings++
}

# - 2. Python virtual environment -
Write-Host "`n[2/8] Python virtual environment" -ForegroundColor Cyan
$venvDir = "$engineDir\.venv"
$venvPython = "$venvDir\Scripts\python.exe"
if (-not (Test-Path $venvPython)) {
    Write-Host "      Creating Python venv at $venvDir..." -ForegroundColor Cyan
    try {
        & python -m venv "$venvDir"
        if (Test-Path $venvPython) { Ok "Virtual environment created" } else { Fail "Venv creation did not produce $venvPython"; $failures++ }
    } catch {
        Fail "Failed to create virtual environment: $($_)"
        $failures++
    }
} else {
    Ok "Virtual environment already exists ($venvDir)"
}

# - 3. Python requirements -
Write-Host "`n[3/8] Python dependencies (pip install -r requirements.txt)" -ForegroundColor Cyan
$requirements = "$engineDir\requirements.txt"
if (-not (Test-Path $requirements)) {
    Fail "requirements.txt not found at $requirements"
    $failures++
} else {
    try {
        Write-Host "      Upgrading pip..." -ForegroundColor Cyan
        & $venvPython -m pip install --upgrade pip -q 2>&1 | Out-Null
        Write-Host "      Installing Python packages..." -ForegroundColor Cyan
        & $venvPython -m pip install -r $requirements -q 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { Fail "pip install reported exit code $LASTEXITCODE"; $failures++ }
        else { Ok "Python dependencies installed" }
    } catch {
        Fail "pip install error: $($_)"
        $failures++
    }
}

# - 4. Node dependencies -
Write-Host "`n[4/8] Node.js dependencies (npm install)" -ForegroundColor Cyan
$packageJson = "$rootDir\package.json"
if (Test-Path $packageJson) {
    try {
        # Always install from the repository root, regardless of the caller's cwd.
        Push-Location $rootDir
        try {
            if ($ForceReinstall) {
                Write-Host "      Forcing reinstall..." -ForegroundColor Cyan
                & npm install --force 2>&1 | Out-Null
            } else {
                & npm install --no-audit --no-fund 2>&1 | Out-Null
            }
            if ($LASTEXITCODE -ne 0) { Fail "npm install reported exit code $LASTEXITCODE"; $failures++ }
            else { Ok "Node.js dependencies installed" }
        } finally {
            Pop-Location
        }
    } catch {
        Fail "npm install error: $($_)"
        $failures++
    }
} else {
    Fail "package.json not found at $packageJson"
    $failures++
}

# - 5. Configuration validation + token generation -
Write-Host "`n[5/8] Configuration validation & pairing token" -ForegroundColor Cyan
$configDir = "$env:LOCALAPPDATA\YeneCut"
if (-not (Test-Path $configDir)) { New-Item -ItemType Directory -Path $configDir -Force | Out-Null }
$credFile = "$configDir\engine-credentials.json"
if (-not (Test-Path $credFile)) {
    try {
        $bytes = New-Object byte[] 24
        [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        $token = [System.Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_").TrimEnd("=")
        @{ token = $token; port = 8765; host = "127.0.0.1"; created_at = (Get-Date).ToString("o") } | ConvertTo-Json | Set-Content -Path $credFile -Encoding utf8
        Write-Host "      Generated pairing token at: $credFile" -ForegroundColor Yellow
        Write-Host "      (The token is a local-only secret - it authenticates the engine to this plugin.)" -ForegroundColor Gray
    } catch {
        Fail "Could not generate pairing token: $($_)"
        $failures++
    }
} else {
    Ok "Pairing credentials already exist: $credFile"
}
$envDirs = @("$engineDir\models", "$engineDir\logs", "$engineDir\tools")
foreach ($d in $envDirs) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null; Ok "Created directory: $d" }
}

# - 6. Build the plugin -
if (-not $SkipBuild) {
    Write-Host "`n[6/8] Building the Premiere Pro plugin (dist/)" -ForegroundColor Cyan
    $manifestSrc = "$pluginDir\public\manifest.json"
    if (Test-Path $manifestSrc) {
        try {
            & npm run build --prefix $pluginDir 2>&1 | Out-Null
            if ($LASTEXITCODE -ne 0) { Fail "Plugin build failed (exit code $LASTEXITCODE)"; $failures++ }
            else { Ok "Plugin build succeeded: $pluginDir\dist" }
        } catch { Fail "Plugin build error: $($_)"; $failures++ }
    } else {
        Warn "Source manifest missing at $manifestSrc - build may not have run"
        $warnings++
    }
    $distManifest = "$pluginDir\dist\manifest.json"
    if (Test-Path $distManifest) { Ok "UXP manifest present: $distManifest" } else { Fail "UXP manifest missing: $distManifest"; $failures++ }
} else {
    Write-Host "`n[6/8] Building the Premiere Pro plugin - SKIPPED (-SkipBuild)" -ForegroundColor Cyan
}

# - 7. Health check of the AI engine (no service started here) -
Write-Host "`n[7/8] AI engine health check" -ForegroundColor Cyan
if (Test-Path $venvPython) { Ok "AI engine Python venv is ready" } else { Warn "AI engine venv missing"; $warnings++ }

# - 8. Summary -
Write-Host "`n[8/8] Setup summary" -ForegroundColor Cyan
Write-Host "      Warnings: $warnings | Failures: $failures" -ForegroundColor Gray
if ($failures -eq 0) {
    Write-Host "`nSetup complete! Next steps:" -ForegroundColor Green
    Write-Host "  1. Run .\start-yenecut.ps1 to start the AI engine." -ForegroundColor Gray
    Write-Host "  2. In UDT (UXP Developer Tool): Add Plugin -> select apps\premiere-plugin\dist\manifest.json -> click Load." -ForegroundColor Gray
    Write-Host "  3. In Premiere Pro (25.6+): Window > UXP Plugins > YeneCut AI." -ForegroundColor Gray
    Write-Host "  4. Paste the engine token from: $credFile" -ForegroundColor Gray
    exit 0
} else {
    Write-Host "`nSetup completed with $failures failure(s). See FAIL lines above." -ForegroundColor Red
    exit 1
}
