# HomeServer - Backup completo (wrapper Windows -> WSL)
# La lógica real vive en scripts/backup.sh para compartirla con la VPS Linux.
#
# Uso:
#   .\scripts\backup.ps1
#   .\scripts\backup.ps1 --dry-run
#   .\scripts\backup.ps1 --no-db

param(
    [Parameter()][string]$Root = "",
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$ExtraArgs
)

$ErrorActionPreference = "Stop"

if (-not $Root) {
    $Root = Split-Path -Parent $PSScriptRoot
}

$script = Join-Path $Root "scripts\backup.sh"
if (-not (Test-Path $script)) {
    throw "No se encontró $script"
}

if (Get-Command wsl -ErrorAction SilentlyContinue) {
    $wslPath = (wsl wslpath -a $script).Trim()
    & wsl -e bash $wslPath @ExtraArgs
    exit $LASTEXITCODE
}

if (Get-Command bash -ErrorAction SilentlyContinue) {
    & bash $script @ExtraArgs
    exit $LASTEXITCODE
}

throw "Se requiere WSL (o bash) para ejecutar el backup."
