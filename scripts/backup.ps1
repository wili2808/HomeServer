# HomeServer - Backup completo
# Respaldos: configs/ + .env + PostgreSQL dumps
# Uso: .\scripts\backup.ps1

param(
    [string]$Root = ""
)

if (-not $Root) { $Root = Split-Path -Parent $PSScriptRoot }
Set-Location $Root

$date = Get-Date -Format "yyyyMMdd-HHmmss"
$backupDir = ".\backups"
$tmpDir = ".\tmp\backup-$date"

# Usa el CLI de Docker nativo si existe; si no, delega en WSL.
function Invoke-Docker {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$DockerArgs)
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        & docker @DockerArgs
    } else {
        & wsl docker @DockerArgs
    }
}

function Save-DockerDump {
    param(
        [string]$Container,
        [string]$User,
        [string]$Database,
        [string]$FilePath
    )
    $dump = Invoke-Docker exec $Container pg_dump -U $User $Database 2>$null
    if ($LASTEXITCODE -eq 0 -and $dump) {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($FilePath, ($dump -join "`n"), $utf8NoBom)
        Write-Host "  OK $Container" -ForegroundColor Green
    } else {
        Write-Host "  WARN ${Container}: no disponible (el contenedor no corre?)" -ForegroundColor DarkYellow
    }
}

if (-not (Test-Path $backupDir)) {
    New-Item -ItemType Directory -Path $backupDir | Out-Null
}

if (-not (Test-Path $tmpDir)) {
    New-Item -ItemType Directory -Path $tmpDir | Out-Null
}

Write-Host "=== HomeServer Backup ($date) ===" -ForegroundColor Cyan

# 1. Configs, scripts y variables de entorno
Write-Host "[1/5] Copiando configuraciones..." -ForegroundColor Yellow
Copy-Item -Recurse -Path ".\configs" -Destination "$tmpDir\" -Exclude "logs"
Copy-Item -Recurse -Path ".\scripts" -Destination "$tmpDir\"
Copy-Item ".\.env" -Destination "$tmpDir\.env.backup" -ErrorAction SilentlyContinue
Copy-Item ".\.env.unified" -Destination "$tmpDir\.env.unified.backup" -ErrorAction SilentlyContinue
Copy-Item ".\compose\.env" -Destination "$tmpDir\compose.env.backup" -ErrorAction SilentlyContinue
Copy-Item ".\docker-compose.yml" -Destination "$tmpDir\"

# 2-5. Dumps PostgreSQL
Write-Host "[2/6] Respaldando PostgreSQL: catalog-db..." -ForegroundColor Yellow
Save-DockerDump -Container "catalog-db" -User "trakt" -Database "trakt_catalog" -FilePath "$tmpDir\catalog-db.sql"

Write-Host "[3/6] Respaldando PostgreSQL: mediafusion-db..." -ForegroundColor Yellow
Save-DockerDump -Container "mediafusion-db" -User "mediafusion" -Database "mediafusion" -FilePath "$tmpDir\mediafusion-db.sql"

Write-Host "[4/6] Respaldando PostgreSQL: comet-db..." -ForegroundColor Yellow
Save-DockerDump -Container "comet-db" -User "comet" -Database "comet" -FilePath "$tmpDir\comet-db.sql"

Write-Host "[5/6] Respaldando PostgreSQL: unified-db..." -ForegroundColor Yellow
Save-DockerDump -Container "unified-db" -User "unified" -Database "unified" -FilePath "$tmpDir\unified-db.sql"

# 6. Empaquetar
Write-Host "[6/6] Empaquetando backup..." -ForegroundColor Yellow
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
Write-Host "OK Backup completado: $backupFile" -ForegroundColor Green
Write-Host "  Tamano: $([math]::Round((Get-Item $backupFile).Length / 1MB, 2)) MB"
