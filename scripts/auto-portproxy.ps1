# auto-portproxy.ps1 — Reenvía puertos de Windows a WSL2 automáticamente
# Ejecutar como ADMINISTRADOR cada vez que se reinicie WSL.
# Uso: PowerShell -ExecutionPolicy Bypass -File .\scripts\auto-portproxy.ps1

$ports = @(
    @{Port=3333; Dest=7000; Service="trakt-sync"},
    @{Port=3335; Dest=7000; Service="trakt-catalog"},
    @{Port=3336; Dest=8000; Service="Comet"},
    @{Port=3337; Dest=8000; Service="MediaFusion"},
    @{Port=8080; Dest=80;   Service="Caddy"},
    @{Port=3000; Dest=3000; Service="Homepage"},
    @{Port=3001; Dest=3001; Service="Uptime Kuma"},
    @{Port=9000; Dest=9000; Service="Portainer"}
)

$lanIP = "192.168.100.13"

Write-Host "=== Auto PortProxy WSL2 ===" -ForegroundColor Cyan

# Obtener IP de WSL2
$wslIP = (wsl -- sh -c "hostname -I 2>/dev/null | awk '{print \$1}'") 2>$null
if (-not $wslIP) {
    $wslIP = (wsl -- ip addr show eth0 | Select-String "inet\s+(\d+\.\d+\.\d+\.\d+)" | ForEach-Object { $_.Matches.Groups[1].Value }) 2>$null
}
if (-not $wslIP) {
    Write-Error "No se pudo obtener la IP de WSL2. ¿WSL está corriendo?"
    exit 1
}

Write-Host "WSL2 IP: $wslIP, LAN IP: $lanIP" -ForegroundColor Green

# Limpiar reglas anteriores
Write-Host "`nLimpiando reglas anteriores..."
netsh interface portproxy reset

# Crear nuevas reglas
Write-Host "Creando reglas..."
$ok = 0
$fail = 0
foreach ($p in $ports) {
    $cmd = "netsh interface portproxy add v4tov4 listenaddress=$lanIP listenport=$($p.Port) connectaddress=$wslIP connectport=$($p.Dest)"
    $result = Invoke-Expression $cmd 2>&1
    if ($LASTEXITCODE -eq 0 -or -not $LASTEXITCODE) {
        Write-Host "  -> :$($p.Port) a $($p.Service)" -ForegroundColor Green
        $ok++
    } else {
        Write-Host "  -> :$($p.Port) FALLO" -ForegroundColor Red
        $fail++
    }
}

Write-Host "`nResumen: $ok reglas OK, $fail fallos" -ForegroundColor Cyan
Write-Host "`nReglas activas:"
netsh interface portproxy show all