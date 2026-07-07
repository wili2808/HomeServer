# HomeServer - Backup completo
# Respaldos: configs/ + PostgreSQL dumps + Docker volume metadata
# Uso: .\scripts\backup.ps1

$date = Get-Date -Format "yyyyMMdd-HHmmss"
$backupDir = ".\backups"
$tmpDir = ".\tmp\backup-$date"

if (-not (Test-Path $backupDir)) {
    New-Item -ItemType Directory -Path $backupDir | Out-Null
}

if (-not (Test-Path $tmpDir)) {
    New-Item -ItemType Directory -Path $tmpDir | Out-Null
}

Write-Host "=== HomeServer Backup ($date) ===" -ForegroundColor Cyan

# 1. Configs y scripts
Write-Host "[1/4] Copiando configuraciones..." -ForegroundColor Yellow
Copy-Item -Recurse -Path ".\configs" -Destination "$tmpDir\" -Exclude "logs"
Copy-Item -Recurse -Path ".\scripts" -Destination "$tmpDir\"
Copy-Item "\.env" -Destination "$tmpDir\.env.backup" -ErrorAction SilentlyContinue
Copy-Item ".\docker-compose.yml" -Destination "$tmpDir\"

# 2. Dump PostgreSQL - catalog-db
Write-Host "[2/4] Respaldando PostgreSQL: catalog-db..." -ForegroundColor Yellow
$catalogDump = docker exec catalog-db pg_dump -U trakt trakt_catalog 2>$null
if ($LASTEXITCODE -eq 0 -and $catalogDump) {
    $catalogDump | Out-File -FilePath "$tmpDir\catalog-db.sql" -Encoding utf8
    Write-Host "  ✓ catalog-db" -ForegroundColor Green
} else {
    Write-Host "  ⚠ catalog-db: no disponible (el contenedor no corre?)" -ForegroundColor DarkYellow
}

# 3. Dump PostgreSQL - mediafusion-db
Write-Host "[3/4] Respaldando PostgreSQL: mediafusion-db..." -ForegroundColor Yellow
$mfDump = docker exec mediafusion-db pg_dump -U mediafusion mediafusion 2>$null
if ($LASTEXITCODE -eq 0 -and $mfDump) {
    $mfDump | Out-File -FilePath "$tmpDir\mediafusion-db.sql" -Encoding utf8
    Write-Host "  ✓ mediafusion-db" -ForegroundColor Green
} else {
    Write-Host "  ⚠ mediafusion-db: no disponible" -ForegroundColor DarkYellow
}

# 4. Empaquetar
Write-Host "[4/4] Empaquetando backup..." -ForegroundColor Yellow
$backupFile = "$backupDir\homeserver-backup-$date.tar.gz"
if (Get-Command tar -ErrorAction SilentlyContinue) {
    tar -czf $backupFile -C ".\tmp" "backup-$date"
} else {
    Compress-Archive -Path "$tmpDir\*" -DestinationPath "$backupDir\homeserver-backup-$date.zip" -CompressionLevel Optimal
    $backupFile = "$backupDir\homeserver-backup-$date.zip"
}

# Limpiar tmp
Remove-Item -Recurse -Force "$tmpDir" -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "✓ Backup completado: $backupFile" -ForegroundColor Green
Write-Host "  Tamaño: $((Get-Item $backupFile).Length / 1MB) MB"