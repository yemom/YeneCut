# YeneCut AI - AI Engine Pairing Configuration
param(
    [switch]$Force = $false
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Resolve-Path "$scriptDir\..\.."

$configDir = "$env:LOCALAPPDATA\YeneCut"
if (-not (Test-Path $configDir)) {
    New-Item -ItemType Directory -Path $configDir -Force | Out-Null
}

$credentialFile = "$configDir\engine-credentials.json"

$existingToken = $null
if (-not $Force -and (Test-Path $credentialFile)) {
    try {
        $existing = Get-Content $credentialFile -Raw | ConvertFrom-Json
        if ($existing.token) { $existingToken = $existing.token }
    } catch {
        $existingToken = $null
    }
}

if ($existingToken) {
    Write-Host "Keeping existing pairing credential at: $credentialFile" -ForegroundColor Green
    Write-Host "(Use -Force to regenerate it. The token value is never printed.)" -ForegroundColor Gray
} else {
    # Generate a cryptographically secure pairing token.
    $bytes = New-Object byte[] 24
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $token = [System.Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_").TrimEnd("=")

    @{
        token = $token
        port = 8765
        host = "127.0.0.1"
        created_at = (Get-Date).ToString("o")
    } | ConvertTo-Json | Set-Content -Path $credentialFile -Encoding utf8

    Write-Host "Generated unique pairing credential at: $credentialFile" -ForegroundColor Green
    Write-Host "Paste the token from that file into the plugin Settings tab (it is not printed here)." -ForegroundColor Yellow
}

# Ensure models directory exists
$modelsDir = "$rootDir\apps\ai-engine\models"
if (-not (Test-Path $modelsDir)) {
    New-Item -ItemType Directory -Path $modelsDir -Force | Out-Null
}

Write-Host "AI Engine configuration complete!" -ForegroundColor Green
