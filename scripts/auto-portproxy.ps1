# auto-portproxy.ps1 — Reenvía puertos de Windows a WSL2 automáticamente
# Ejecutar como ADMINISTRADOR cada vez que se reinicie WSL.
# Uso: PowerShell -ExecutionPolicy Bypass -File .\scripts\auto-portproxy.ps1
#
# NOTA: connectaddress=127.0.0.1 porque portproxy directo al IP de WSL2
# falla con "Connection reset by peer". Al usar 127.0.0.1 pasa por wslhost.exe
# que sí reenvía correctamente (bug conocido de WSL2 + portproxy).

$ports = @(
    @{Port=3333; Service="trakt-sync"},
    @{Port=3334; Service="Stremio Unified (HTTP)"},
    @{Port=3443; Service="Stremio Unified (HTTPS)"},
    @{Port=3335; Service="trakt-catalog"},
    @{Port=3336; Service="Comet"},
    @{Port=3337; Service="MediaFusion"},
    @{Port=8080; Service="Caddy"},
    @{Port=3232; Service="AIOMetadata"},
    @{Port=3338; Service="AIOStreams"},
    @{Port=3000; Service="Homepage"},
    @{Port=3001; Service="Uptime Kuma"},
    @{Port=9000; Service="Portainer"}
)

Write-Host "=== Auto PortProxy WSL2 ===" -ForegroundColor Cyan

# Detectar IP LAN automáticamente
$lanIP = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
    $_.InterfaceAlias -notmatch "Loopback|WSL|Hyper-V|vEthernet|Virtual|Bluetooth|VMware|Docker" -and
    $_.IPAddress -match "^\d+\.\d+\.\d+\.\d+$" -and
    $_.IPAddress -notlike "127.*" -and
    $_.IPAddress -notlike "169.254.*" -and
    $_.PrefixOrigin -eq "Dhcp"
} | Select-Object -First 1 -ExpandProperty IPAddress)
if (-not $lanIP) {
    $lanIP = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
        $_.IPAddress -like "192.168.*"
    } | Select-Object -First 1 -ExpandProperty IPAddress)
}
if (-not $lanIP) {
    Write-Error "No se pudo detectar la IP LAN del servidor."
    exit 1
}

Write-Host "LAN IP: $lanIP  (detectada automáticamente)" -ForegroundColor Green

# Limpiar reglas anteriores
Write-Host "`nLimpiando reglas anteriores..."
netsh interface portproxy reset

# Crear nuevas reglas (connectaddress=127.0.0.1 para usar wslhost.exe)
Write-Host "Creando reglas..."
foreach ($p in $ports) {
    netsh interface portproxy add v4tov4 listenaddress=$lanIP listenport=$($p.Port) connectaddress=127.0.0.1 connectport=$($p.Port)
    Write-Host "  -> :$($p.Port) a $($p.Service)" -ForegroundColor Green
}

Write-Host "`nReglas activas:"
netsh interface portproxy show all