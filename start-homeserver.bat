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

echo [1/6] Iniciando Docker en WSL...
wsl -u root service docker start >nul 2>&1
wsl docker ps >nul 2>&1
if errorlevel 1 (
    echo [!] Docker no responde. Abre WSL manual y ejecuta: sudo service docker start
    pause
    exit /b 1
)
echo   OK

echo [2/6] Levantando servicios...
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml build stremio-unified && docker compose -f compose/docker-compose.yml up -d --remove-orphans"
if errorlevel 1 (
    echo [!] Fallo docker compose. Revisa el error de arriba.
    pause
    exit /b 1
)
echo   OK

echo [3/6] Deteniendo addon Node legacy (si existe)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$legacy = Get-NetTCPConnection -LocalPort 3334 -State Listen -ErrorAction SilentlyContinue; foreach ($c in $legacy) { $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force; Write-Host '   proceso Node legacy detenido' } }"
echo   OK

echo [4/6] Configurando portproxy...
powershell -ExecutionPolicy Bypass -File "scripts\auto-portproxy.ps1"
echo   OK

echo [5/6] Verificando addon unificado (puerto 3334)...
wsl docker ps --filter "name=stremio-unified" --filter "status=running" --format "{{.Names}}" | findstr /i "stremio-unified" >nul
if errorlevel 1 (
    echo   [!] El contenedor no esta corriendo. Revisa: wsl docker logs stremio-unified
) else (
    echo   OK - http://localhost:3334/manifest.json
)

:: Kuma cachea la IP de cada hostname monitoreado (cacheable-lookup). Si los
:: contenedores se recrean y cambian de IP, Kuma sigue apuntando a la vieja y
:: los marca caidos. Reiniciarlo aca refresca el cache DNS.
echo [6/6] Reiniciando Uptime Kuma (refresco de cache DNS)...
wsl docker restart uptime-kuma >nul 2>&1
if errorlevel 1 (
    echo   [!] No se pudo reiniciar uptime-kuma
) else (
    echo   OK - http://localhost:3001
)

echo ========================================
echo   HomeServer listo!
echo   Dashboard: http://localhost:3000
echo ========================================
echo.
pause
