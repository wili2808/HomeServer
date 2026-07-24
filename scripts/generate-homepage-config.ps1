# generate-homepage-config.ps1 — Genera services.yaml desde template
# Uso: PowerShell -ExecutionPolicy Bypass -File .\scripts\generate-homepage-config.ps1

$templatePath = ".\configs\homepage\services.yaml.template"
$outputPath = ".\configs\homepage\services.yaml"
$envPath = ".\compose\.env"

# Leer HOST_IP del .env
$hostIp = "192.168.100.13"  # default
if (Test-Path $envPath) {
    $envContent = Get-Content $envPath
    $match = $envContent | Select-String "^HOST_IP=(.+)$"
    if ($match) {
        $hostIp = $match.Matches.Groups[1].Value.Trim()
    }
}

if (-not (Test-Path $templatePath)) {
    Write-Error "No se encuentra $templatePath"
    exit 1
}

$template = Get-Content $templatePath -Raw
$output = $template.Replace("{{HOST_IP}}", $hostIp)
Set-Content -Path $outputPath -Value $output -NoNewline

Write-Host "services.yaml generado con HOST_IP=$hostIp" -ForegroundColor Green
