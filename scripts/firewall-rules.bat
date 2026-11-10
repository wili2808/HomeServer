@echo off
title HomeServer - Firewall Rules
echo Agregando reglas de firewall para HomeServer...
set PORTS=3000 3001 3232 3333 3334 3335 3336 3337 3338 3443 8080 9000
for %%p in (%PORTS%) do (
    netsh advfirewall firewall add rule name="HomeServer-%%p" dir=in action=allow protocol=TCP localport=%%p >nul 2>&1
    echo   Puerto %%p -- OK
)
echo.
echo Reglas de firewall configuradas.
pause