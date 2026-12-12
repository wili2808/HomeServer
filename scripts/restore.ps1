# HomeServer - Restore completo
# Restaura: configs/ + PostgreSQL dumps + .env
# Uso: .\scripts\restore.ps1 [nombre-del-backup.tar.gz]
#      Si no se pasa nombre, usa el mas reciente.

param(
    [string]$BackupFile = "",
    [string]$Root = ""
)

if (-not $Root) { $Root = Split-Path -Parent $PSScriptRoot }
Set-Location $Root

# Necesario para enviar SQL por stdin a los contenedores sin BOM.
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$backupDir = ".\backups"
$tmpDir = ".\tmp\restore-$(Get-Date -Format 'yyyyMMdd-HHmmss')"

function Invoke-Docker {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$DockerArgs)
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        & docker @DockerArgs
    } else {
        & wsl docker @DockerArgs
    }
}

function Invoke-DockerWithStdin {
    param(
        [string]$FilePath,
        [Parameter(ValueFromRemainingArguments = $true)][string[]]$DockerArgs
    )
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        Get-Content -Raw $FilePath | & docker @DockerArgs
    } else {
        Get-Content -Raw $FilePath | & wsl docker @DockerArgs
    }
}

function Restore-DockerDump {
    param(
        [string]$FilePath,
        [string]$Container,
        [string]$User,
        [string]$Database
    )
    if (-not (Test-Path $FilePath)) { return }
    Invoke-DockerWithStdin $FilePath exec -i $Container psql -U $User -d $Database 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  OK $Container" -ForegroundColor Green
    } else {
        Write-Host "  WARN ${Container}: fallo (el contenedor debe estar corriendo)" -ForegroundColor DarkYellow
    }
}

# Buscar backup
if (-not $BackupFile) {
    $latest = Get-ChildItem "$backupDir\homeserver-backup-*.tar.gz" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $latest) {
        $latest = Get-ChildItem "$backupDir\homeserver-backup-*.zip" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    }
    if (-not $latest) {
        Write-Error "No se encontraron backups en $backupDir"
        exit 1
    }
    $BackupFile = $latest.FullName
}

Write-Host "=== HomeServer Restore ===" -ForegroundColor Cyan
Write-Host "Backup: $BackupFile" -ForegroundColor Yellow
Write-Host "ADVERTENCIA: Esto sobrescribira configuraciones actuales." -ForegroundColor Red
$confirm = Read-Host "Continuar? (s/N)"
if ($confirm -ne "s") {
    Write-Host "Cancelado." -ForegroundColor DarkYellow
    exit 0
}

# Extraer
if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir }
New-Item -ItemType Directory -Path $tmpDir | Out-Null

if ($BackupFile -match '\.tar\.gz$') {
    tar -xzf $BackupFile -C $tmpDir
} else {
    Expand-Archive -Path $BackupFile -DestinationPath $tmpDir -Force
}

# El backup contiene una carpeta backup-<fecha>/
$extracted = Get-ChildItem $tmpDir | Where-Object { $_.PSIsContainer } | Select-Object -First 1
if (-not $extracted) { $extracted = Get-Item $tmpDir }
$extractedPath = $extracted.FullName

# Restaurar configs
Write-Host "[1/3] Restaurando configuraciones..." -ForegroundColor Yellow
if (Test-Path "$extractedPath\configs") {
    Copy-Item -Recurse -Force "$extractedPath\configs\*" ".\configs\"
    Write-Host "  OK configs" -ForegroundColor Green
}
if (Test-Path "$extractedPath\scripts") {
    Copy-Item -Recurse -Force "$extractedPath\scripts\*" ".\scripts\"
    Write-Host "  OK scripts" -ForegroundColor Green
}
if (Test-Path "$extractedPath\.env.backup") {
    Copy-Item -Force "$extractedPath\.env.backup" ".\.env.restore"
    Write-Host "  WARN .env.backup -> .env.restore (revisa antes de copiar)" -ForegroundColor DarkYellow
}
if (Test-Path "$extractedPath\.env.unified.backup") {
    Copy-Item -Force "$extractedPath\.env.unified.backup" ".\.env.unified.restore"
    Write-Host "  WARN .env.unified.backup -> .env.unified.restore (revisa antes de copiar)" -ForegroundColor DarkYellow
}
if (Test-Path "$extractedPath\compose.env.backup") {
    Copy-Item -Force "$extractedPath\compose.env.backup" ".\compose\.env.restore"
    Write-Host "  WARN compose.env.backup -> compose/.env.restore (revisa antes de copiar)" -ForegroundColor DarkYellow
}

# Restaurar PostgreSQL dumps
Write-Host "[2/3] Restaurando PostgreSQL..." -ForegroundColor Yellow
Restore-DockerDump -FilePath "$extractedPath\catalog-db.sql" -Container "catalog-db" -User "trakt" -Database "trakt_catalog"
Restore-DockerDump -FilePath "$extractedPath\mediafusion-db.sql" -Container "mediafusion-db" -User "mediafusion" -Database "mediafusion"
Restore-DockerDump -FilePath "$extractedPath\comet-db.sql" -Container "comet-db" -User "comet" -Database "comet"
Restore-DockerDump -FilePath "$extractedPath\unified-db.sql" -Container "unified-db" -User "unified" -Database "unified"

# Limpiar
Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue

Write-Host "[3/3] Limpieza completada" -ForegroundColor Yellow
Write-Host ""
Write-Host "OK Restauracion completada." -ForegroundColor Green
Write-Host "  Revisa los archivos .restore antes de reemplazar los .env"
Write-Host "  Luego recrea servicios: wsl docker compose -f compose/docker-compose.yml up -d"
