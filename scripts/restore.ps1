# HomeServer - Restore completo (wrapper Windows -> WSL)
# La lógica real vive en scripts/restore.sh para compartirla con la VPS Linux.
#
# Uso:
#   .\scripts\restore.ps1
#   .\scripts\restore.ps1 homeserver-backup-20261212-030000.tar.gz
#   .\scripts\restore.ps1 --latest --dry-run
#   .\scripts\restore.ps1 --latest --yes

param(
    [Parameter()][string]$Root = "",
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$ExtraArgs
)

$ErrorActionPreference = "Stop"

if (-not $Root) {
    $Root = Split-Path -Parent $PSScriptRoot
}

$script = Join-Path $Root "scripts\restore.sh"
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

throw "Se requiere WSL (o bash) para ejecutar el restore."
