@echo off
title HomeServer - Inicio Rapido
cd /d "%~dp0"

echo ========================================
echo   HomeServer - Inicio Rapido
echo ========================================

:: 1. Iniciar Docker en WSL
echo [1/3] Iniciando Docker en WSL...
wsl -d Ubuntu -u root service docker start 2>nul
if errorlevel 1 (
    echo [!] No se pudo iniciar Docker. Asegurate de tener WSL corriendo.
    pause
    exit /b 1
)
echo   OK

:: 2. Levantar contenedores
echo [2/3] Levantando servicios...
wsl -d Ubuntu -u root -e bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml down 2>/dev/null && docker compose -f compose/docker-compose.yml up -d"
if errorlevel 1 (
    echo [!] Error al levantar servicios.
    pause
    exit /b 1
)
echo   OK

:: 3. Portproxy (requiere Admin)
echo [3/3] Configurando portproxy...
echo   NOTA: Si pide permisos, acepta para elevar a Administrador.
echo.

:: Auto-elevar a Admin si no lo es
net session >nul 2>&1
if errorlevel 1 (
    echo   Solicitando permisos de Administrador...
    powershell start-process "%~f0" -verb runas
    exit /b
)

powershell -ExecutionPolicy Bypass -File "scripts\auto-portproxy.ps1"
echo   OK

echo ========================================
echo   HomeServer listo!
echo   Dashboard: http://localhost:3000
echo ========================================
echo.
pause