# add-hosts-entry.ps1 - Agrega 'homeserver' al archivo hosts de Windows
# Ejecutar como ADMINISTRADOR.
# Uso: PowerShell -ExecutionPolicy Bypass -File .\scripts\add-hosts-entry.ps1

$hostsPath = "$env:SystemRoot\System32\drivers\etc\hosts"
$entry = "127.0.0.1`thomeserver"
$comment = "# HomeServer - homeserver resolves to localhost on PC"

if (Select-String -Path $hostsPath -Pattern "homeserver" -Quiet) {
    Write-Host "Entry 'homeserver' already exists in hosts." -ForegroundColor Yellow
} else {
    try {
        Add-Content -Path $hostsPath -Value ""
        Add-Content -Path $hostsPath -Value $comment
        Add-Content -Path $hostsPath -Value $entry
        Write-Host "Entry added: $entry" -ForegroundColor Green
        Write-Host "Now you can install addons with http://homeserver:PORT/..." -ForegroundColor Cyan
    } catch {
        Write-Error "Could not write to hosts. Run as Administrator?"
        exit 1
    }
}
