#Requires -Version 5.1

<#
.SYNOPSIS
  Inicia el addon unificado en modo desarrollo con nodemon y hot-reload.
.DESCRIPTION
  - Lee variables de entorno de .env.unified (opcional)
  - Ejecuta nodemon sobre .build/stremio-unified/src/index.js
  - Puerto por defecto: 3334
#>

param(
  [string]$Port = "3334",
  [switch]$NoDotEnv
)

$ROOT = Split-Path -Parent $PSScriptRoot
$ADDON = Join-Path $ROOT ".build\stremio-unified"
$ENV_FILE = Join-Path $ROOT ".env.unified"
$NODEMON = Join-Path $ADDON "node_modules\.bin\nodemon.cmd"

if (!$NoDotEnv -and (Test-Path $ENV_FILE)) {
  Get-Content $ENV_FILE | ForEach-Object {
    if ($_ -match '^\s*([^#=]+)=(.*)\s*$') {
      [Environment]::SetEnvironmentVariable($matches[1], $matches[2])
    }
  }
  Write-Host "📄 Cargado .env.unified"
}

[Environment]::SetEnvironmentVariable("PORT", $Port)
[Environment]::SetEnvironmentVariable("NODE_ENV", "development")

Write-Host "🏠 HomeServer Unified - Desarrollo"
Write-Host "📍 Puerto: $Port"
Write-Host ""

Set-Location $ADDON
if (Test-Path $NODEMON) {
  & $NODEMON src/index.js
} else {
  node src/index.js
}
