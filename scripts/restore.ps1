# HomeServer - Restore completo
# Restaura: configs/ + PostgreSQL dumps + .env
# Uso: .\scripts\restore.ps1 [nombre-del-backup.tar.gz]
#      Si no se pasa nombre, usa el más reciente.

param(
    [string]$BackupFile = ""
)

$backupDir = ".\backups"
$tmpDir = ".\tmp\restore"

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
Write-Host "ADVERTENCIA: Esto sobrescribirá configuraciones actuales." -ForegroundColor Red
$confirm = Read-Host "¿Continuar? (s/N)"
if ($confirm -ne "s") {
    Write-Host "Cancelado." -ForegroundColor DarkYellow
    exit 0
}

# Extraer
if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir }
New-Item -ItemType Directory -Path $tmpDir | Out-Null

if ($BackupFile -match '\.tar\.gz$') {
    tar -xzf $BackupFile -C ".\tmp"
} else {
    Expand-Archive -Path $BackupFile -DestinationPath $tmpDir
}

# Buscar la carpeta extraida
$extracted = Get-ChildItem $tmpDir | Where-Object { $_.PSIsContainer } | Select-Object -First 1
if (-not $extracted) {
    $extracted = $tmpDir  # El contenido esta directamente en tmp/
}

# Restaurar configs
Write-Host "[1/3] Restaurando configuraciones..." -ForegroundColor Yellow
if (Test-Path "$extracted\configs") {
    Copy-Item -Recurse -Force "$extracted\configs\*" ".\configs\"
    Write-Host "  ✓ configs" -ForegroundColor Green
}
if (Test-Path "$extracted\scripts") {
    Copy-Item -Recurse -Force "$extracted\scripts\*" ".\scripts\"
    Write-Host "  ✓ scripts" -ForegroundColor Green
}
if (Test-Path "$extracted\.env.backup") {
    Copy-Item -Force "$extracted\.env.backup" ".\env.restore"
    Write-Host "  ⚠ .env.backup → .env.restore (revisa antes de copiar)" -ForegroundColor DarkYellow
}

# Restaurar PostgreSQL dumps
Write-Host "[2/3] Restaurando PostgreSQL..." -ForegroundColor Yellow
if (Test-Path "$extracted\catalog-db.sql") {
    $null = docker exec -i catalog-db psql -U trakt -d trakt_catalog < "$extracted\catalog-db.sql" 2>$null
    if ($LASTEXITCODE -eq 0) { Write-Host "  ✓ catalog-db" -ForegroundColor Green }
    else { Write-Host "  ⚠ catalog-db: falló (el contenedor debe estar corriendo)" -ForegroundColor DarkYellow }
}
if (Test-Path "$extracted\mediafusion-db.sql") {
    $null = docker exec -i mediafusion-db psql -U mediafusion -d mediafusion < "$extracted\mediafusion-db.sql" 2>$null
    if ($LASTEXITCODE -eq 0) { Write-Host "  ✓ mediafusion-db" -ForegroundColor Green }
    else { Write-Host "  ⚠ mediafusion-db: falló" -ForegroundColor DarkYellow }
}

# Limpiar
Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue

Write-Host "[3/3] Limpieza completada" -ForegroundColor Yellow
Write-Host ""
Write-Host "✓ Restauración completada." -ForegroundColor Green
Write-Host "  → Revisa .env.restore si existe"
Write-Host "  → Luego recrea servicios: docker compose -f compose/docker-compose.yml up -d"