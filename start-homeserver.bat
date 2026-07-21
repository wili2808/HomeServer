@echo off
title HomeServer - Inicio Rapido
cd /d "%~dp0"

:: Auto-elevar a Admin si no lo es
net session >nul 2>&1
if errorlevel 1 (
    powershell start-process "%~f0" -verb runas
    exit /b
)

echo ========================================
echo   HomeServer - Inicio Rapido
echo ========================================

echo [1/3] Iniciando Docker en WSL...
wsl -u root service docker start >nul 2>&1
wsl docker ps >nul 2>&1
if errorlevel 1 (
    echo [!] Docker no responde. Abre WSL manual y ejecuta: sudo service docker start
    pause
    exit /b 1
)
echo   OK

echo [2/3] Levantando servicios...
wsl -u root bash -c "cd /mnt/d/HomeServer && for c in portainer caddy comet comet-db mediafusion mediafusion-worker mediafusion-db mediafusion-cache trakt-catalog trakt-sync homepage uptime-kuma catalog-db catalog-cache watchtower aiometadata aiometadata-redis aiostreams; do docker rm -f \$c 2>/dev/null; done; docker compose -f compose/docker-compose.yml up -d"
echo   OK

echo [3/3] Configurando portproxy...
powershell -ExecutionPolicy Bypass -File "scripts\auto-portproxy.ps1"
echo   OK

echo ========================================
echo   HomeServer listo!
echo   Dashboard: http://localhost:3000
echo ========================================
echo.
pause