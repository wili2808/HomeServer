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

echo [1/4] Iniciando Docker en WSL...
wsl -u root service docker start >nul 2>&1
wsl docker ps >nul 2>&1
if errorlevel 1 (
    echo [!] Docker no responde. Abre WSL manual y ejecuta: sudo service docker start
    pause
    exit /b 1
)
echo   OK

echo [2/4] Levantando servicios...
wsl -u root bash -c "cd /mnt/d/HomeServer && for c in portainer caddy comet comet-db mediafusion mediafusion-worker mediafusion-db mediafusion-cache trakt-catalog trakt-sync homepage uptime-kuma catalog-db catalog-cache watchtower aiometadata aiometadata-redis aiostreams; do docker rm -f \$c 2>/dev/null; done; docker compose -f compose/docker-compose.yml up -d"
echo   OK

echo [3/4] Configurando portproxy...
powershell -ExecutionPolicy Bypass -File "scripts\auto-portproxy.ps1"
echo   OK

echo [4/4] Iniciando addon unificado (puerto 3334)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$root='%~dp0'; $inUse=[bool](Get-NetTCPConnection -State Listen -LocalPort 3334 -ErrorAction SilentlyContinue); if($inUse){Write-Host '   ya esta corriendo - OK'; exit}; $envFile=$root+'.env.unified'; if(Test-Path $envFile){Get-Content $envFile | ForEach-Object { if($_ -match '^\s*([^#=]+)=(.*)\s*$'){[Environment]::SetEnvironmentVariable($matches[1].Trim(),$matches[2].Trim())} }}else{Write-Host '   [!] .env.unified no existe - usando defaults'}; $node=(Get-Command node.exe -ErrorAction SilentlyContinue).Source; if(-not $node){Write-Host '   [!] node no encontrado, salta addon'; exit}; New-Item -ItemType Directory -Force -Path ($root+'data\unified') | Out-Null; Start-Process -FilePath $node -ArgumentList 'src/index.js' -WorkingDirectory ($root+'.build\stremio-unified') -RedirectStandardOutput ($root+'data\unified\unified.out.log') -RedirectStandardError ($root+'data\unified\unified.err.log') -WindowStyle Hidden; Start-Sleep -Seconds 3; if(Get-NetTCPConnection -State Listen -LocalPort 3334 -ErrorAction SilentlyContinue){Write-Host '   OK - http://localhost:3334/manifest.json'}else{Write-Host '   [!] no respondio - revisa data\unified\unified.err.log'}"
echo   OK

echo ========================================
echo   HomeServer listo!
echo   Dashboard: http://localhost:3000
echo ========================================
echo.
pause