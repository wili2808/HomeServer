# auto-portproxy.ps1 — Reenvía puertos de Windows → WSL2 automáticamente
# Ejecutar como ADMINISTRADOR cada vez que se reinicie WSL o cambie la IP.
# Uso: PowerShell -ExecutionPolicy Bypass -File .\scripts\auto-portproxy.ps1

# Puertos a reenviar (local:docker)
$ports = @(
    @{ Port = 3333; Dest = 7000; Service = "trakt-sync" },
    @{ Port = 3335; Dest = 7000; Service = "trakt-catalog" },
    @{ Port = 3336; Dest = 8000; Service = "Comet" },
    @{ Port = 3337; Dest = 8000; Service = "MediaFusion" },
    @{ Port = 8080; Dest = 80;   Service = "Caddy" },
    @{ Port = 3000; Dest = 3000; Service = "Homepage" },
    @{ Port = 3001; Dest = 3001; Service = "Uptime Kuma" },
    @{ Port = 9000; Dest = 9000; Service = "Portainer" }
)

$lanIP = "192.168.100.13"

Write-Host "=== Auto PortProxy WSL2 ===" -ForegroundColor Cyan

# Obtener IP actual de WSL2
$wslIP = (wsl -- sh -c "hostname -I 2>/dev/null | awk '{print \$1}'") 2>$null
if (-not $wslIP) {
    $wslIP = (wsl -- ip addr show eth0 2>/dev/null | Select-String -Pattern "inet\s+(\d+\.\d+\.\d+\.\d+)" | ForEach-Object { $_.Matches.Groups[1].Value }) 2>$null
}
if (-not $wslIP) {
    Write-Error "No se pudo obtener la IP de WSL2. ¿WSL está corriendo?"
    exit 1
}

Write-Host "WSL2 IP detectada: $wslIP" -ForegroundColor Green
Write-Host "LAN IP: $lanIP" -ForegroundColor Green

# Limpiar reglas existentes
Write-Host "`nLimpiando reglas portproxy anteriores..." -ForegroundColor Yellow
netsh interface portproxy reset | Out-Null

# Crear nuevas reglas
Write-Host "Creando reglas portproxy..." -ForegroundColor Yellow
foreach ($p in $ports) {
    $cmd = "netsh interface portproxy add v4tov4 listenaddress=$lanIP listenport=$($p.Port) connectaddress=$wslIP connectport=$($p.Dest)"
    Invoke-Expression $cmd
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  ✓ :$($p.Port) → $wslIP`:$($p.Dest)  ($($p.Service))" -ForegroundColor Green
    } else {
        Write-Host "  ✗ :$($p.Port) → falló" -ForegroundColor Red
    }
}

# Verificar reglas
Write-Host "`nReglas activas:" -ForegroundColor Yellow
netsh interface portproxy show all

Write-Host "`n✓ Portproxy configurado. Los servicios están accesibles desde $lanIP" -ForegroundColor Green
Write-Host "  Si no funciona, verifica que el Firewall de Windows permita los puertos."