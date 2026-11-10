#Requires -Version 5.1

<#
.SYNOPSIS
  Publica el addon unificado por HTTPS dentro de la LAN (sin dominio ni cuenta).

.DESCRIPTION
  Stremio exige HTTPS para cualquier addon que no sea localhost. Este script usa
  el servicio local-ip.co:

    https://192-168-100-13.my.local-ip.co:3443/

  Ese nombre resuelve a la IP LAN (192.168.100.13) y su certificado wildcard es
  válido y emitido por una CA pública (GlobalSign). El tráfico NO sale de la red:
  el DNS apunta directo a la IP local.

  El script:
    1. Descarga el certificado y la clave de local-ip.co.
    2. Arma el fullchain (hoja + intermedio) en data\unified\certs.
    3. Agrega HTTPS_PORT / TLS_CERT / TLS_KEY / PUBLIC_HTTPS_URL a .env.unified.
    4. Abre el puerto en el firewall de Windows (si hay permisos).
    5. Reinicia el addon y comprueba https://...:3443/health.

  Limitación: la clave del certificado es pública (cualquiera puede descargarla),
  así que sirve para que Stremio acepte la URL, no como seguridad real. No
  expongas este puerto a Internet.

.PARAMETER Ip
  IP LAN del servidor. Si se omite, se detecta automáticamente.

.PARAMETER Port
  Puerto HTTPS. Por defecto 3443 (el 443 está ocupado por otro servicio).

.PARAMETER EnvFile
  Ruta alternativa a .env.unified.

.PARAMETER NoRestart
  Solo actualiza archivos y .env.unified, sin reiniciar el addon.

.PARAMETER Force
  Vuelve a descargar el certificado aunque el actual siga vigente.

.EXAMPLE
  .\scripts\setup-local-https.ps1
  .\scripts\setup-local-https.ps1 -Port 3443 -NoRestart
#>

param(
  [string]$Ip = "",
  [int]$Port = 3443,
  [string]$EnvFile = "",
  [switch]$NoRestart,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
if (-not $EnvFile) { $EnvFile = Join-Path $Root ".env.unified" }

if (-not (Test-Path $EnvFile)) {
  Write-Error "No existe $EnvFile. Copiá .env.unified.example a .env.unified primero."
  exit 1
}

function Read-EnvMap([string]$Path) {
  $map = [ordered]@{}
  $order = New-Object System.Collections.Generic.List[string]
  foreach ($line in Get-Content $Path) {
    if ($line -match '^\s*([^#=]+)=(.*)$') {
      $k = $matches[1].Trim()
      $v = $matches[2].Trim()
      if ($v.StartsWith('"') -and $v.EndsWith('"')) { $v = $v.Substring(1, $v.Length - 2) }
      if ($v.StartsWith("'") -and $v.EndsWith("'")) { $v = $v.Substring(1, $v.Length - 2) }
      if (-not $map.Contains($k)) { $order.Add($k) }
      $map[$k] = $v
    }
  }
  return [pscustomobject]@{ Map = $map; Order = $order }
}

function Get-LanIp {
  try {
    $addr = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
      Where-Object {
        $_.AddressState -eq 'Preferred' -and
        $_.IPAddress -notmatch '^(127\.|169\.254\.|0\.)' -and
        $_.InterfaceAlias -notmatch 'Loopback|WSL|Hyper-V|vEthernet|Virtual|Bluetooth'
      } |
      Select-Object -First 1
    if ($addr) { return $addr.IPAddress }
  } catch {}
  return $null
}

if (-not $Ip) {
  $Ip = Get-LanIp
  if (-not $Ip) {
    $Ip = Read-Host "No se pudo detectar la IP LAN. Ingresala (ej: 192.168.100.13)"
  }
}

$envData = Read-EnvMap $EnvFile
$map = $envData.Map
$httpPort = if ($map['PORT']) { $map['PORT'] } else { '3334' }

$certDir = Join-Path $Root "data\unified\certs"
New-Item -ItemType Directory -Force -Path $certDir | Out-Null

$leafPath = Join-Path $certDir 'server.pem'
$chainPath = Join-Path $certDir 'chain.pem'
$keyPath = Join-Path $certDir 'server.key'
$fullchainPath = Join-Path $certDir 'fullchain.pem'

# ── Descargar certificados ──────────────────────────────────
function Test-CurrentCert {
  if (-not (Test-Path $leafPath) -or -not (Test-Path $keyPath)) { return $false }
  try {
    $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($leafPath)
    $days = ($cert.NotAfter - (Get-Date)).TotalDays
    if ($days -lt 7) { return $false }
    $san = ($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.17' })
    if (-not $san -or $san.Format($false) -notmatch 'my\.local-ip\.co') { return $false }
    Write-Host "Certificado vigente hasta $($cert.NotAfter.ToString('yyyy-MM-dd')) ($([int]$days) días)." -ForegroundColor DarkGray
    return $true
  } catch { return $false }
}

if ($Force -or -not (Test-CurrentCert)) {
  Write-Host "Descargando certificado de local-ip.co..." -ForegroundColor Yellow
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  try {
    Invoke-WebRequest -Uri 'https://local-ip.co/cert/server.pem' -OutFile $leafPath -UseBasicParsing -TimeoutSec 30
    Invoke-WebRequest -Uri 'https://local-ip.co/cert/chain.pem' -OutFile $chainPath -UseBasicParsing -TimeoutSec 30
    Invoke-WebRequest -Uri 'https://local-ip.co/cert/server.key' -OutFile $keyPath -UseBasicParsing -TimeoutSec 30
  } catch {
    Write-Error "No se pudo descargar el certificado: $($_.Exception.Message)"
    exit 1
  }
}

# ── Armar fullchain ─────────────────────────────────────────
$leaf = (Get-Content $leafPath -Raw).TrimEnd()
$chain = if (Test-Path $chainPath) { (Get-Content $chainPath -Raw).TrimEnd() } else { '' }
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($fullchainPath, ($leaf + "`n" + $chain + "`n"), $utf8NoBom)

$certInfo = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($fullchainPath)
$dashed = $Ip.Replace('.', '-')
$publicUrl = "https://$dashed.my.local-ip.co`:$Port"

# ── Actualizar .env.unified ─────────────────────────────────
$updates = [ordered]@{
  HTTPS_PORT       = "$Port"
  TLS_CERT         = $fullchainPath
  TLS_KEY          = $keyPath
  PUBLIC_HTTPS_URL = $publicUrl
}

foreach ($k in $updates.Keys) {
  if (-not $map.Contains($k)) { $envData.Order.Add($k) }
  $map[$k] = $updates[$k]
}

$lines = New-Object System.Collections.Generic.List[string]
foreach ($k in $envData.Order) { $lines.Add("$k=$($map[$k])") }
[System.IO.File]::WriteAllLines($EnvFile, $lines, $utf8NoBom)

Write-Host ""
Write-Host "OK .env.unified actualizado" -ForegroundColor Green
Write-Host "   HTTPS_PORT       = $Port"
Write-Host "   TLS_CERT         = $fullchainPath"
Write-Host "   PUBLIC_HTTPS_URL = $publicUrl"
Write-Host ""

# ── Firewall ────────────────────────────────────────────────
$ruleName = "HomeServer Unified HTTPS $Port"
$existing = netsh advfirewall firewall show rule name="$ruleName" 2>$null
if ($LASTEXITCODE -ne 0) {
  netsh advfirewall firewall add rule name="$ruleName" dir=in action=allow protocol=TCP localport=$Port profile=private,domain 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) {
    Write-Host "OK regla de firewall creada para TCP $Port" -ForegroundColor Green
  } else {
    Write-Host "[!] No se pudo crear la regla de firewall (¿ejecutaste como admin?)." -ForegroundColor Yellow
    Write-Host "    Ejecutá como administrador: scripts\firewall-rules.bat" -ForegroundColor Yellow
  }
} else {
  Write-Host "OK regla de firewall ya existe (TCP $Port)" -ForegroundColor DarkGray
}

if ($NoRestart) {
  Write-Host "NoRestart: no se reinició el addon." -ForegroundColor DarkYellow
  exit 0
}

# ── Reiniciar el addon ──────────────────────────────────────
Write-Host "Reiniciando addon..." -ForegroundColor Yellow

$conn = Get-NetTCPConnection -LocalPort ([int]$httpPort) -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conn) {
  $proc = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
  if ($proc -and $proc.ProcessName -eq 'node') {
    Write-Host "  deteniendo node PID $($proc.Id)" -ForegroundColor DarkGray
    Stop-Process -Id $proc.Id -Force
  } elseif ($proc) {
    Write-Error "El puerto $httpPort lo usa $($proc.ProcessName) (PID $($proc.Id)), no node."
    exit 1
  }
}

$deadline = (Get-Date).AddSeconds(10)
while ((Get-Date) -lt $deadline) {
  if (-not (Get-NetTCPConnection -LocalPort ([int]$httpPort) -State Listen -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 300
}

foreach ($k in $map.Keys) {
  [Environment]::SetEnvironmentVariable($k, $map[$k], 'Process')
}

$addonDir = Join-Path $Root ".build\stremio-unified"
$logDir = Join-Path $Root "data\unified"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) {
  Write-Error "node.exe no está en el PATH."
  exit 1
}

Start-Process -FilePath $node -ArgumentList 'src/index.js' `
  -WorkingDirectory $addonDir -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $logDir 'unified.out.log') `
  -RedirectStandardError (Join-Path $logDir 'unified.err.log') | Out-Null

$deadline = (Get-Date).AddSeconds(20)
$up = $false
while ((Get-Date) -lt $deadline) {
  if (Get-NetTCPConnection -LocalPort ([int]$httpPort) -State Listen -ErrorAction SilentlyContinue) {
    $up = $true
    break
  }
  Start-Sleep -Milliseconds 500
}

if (-not $up) {
  Write-Host "[!] El addon no respondió. Revisá data\unified\unified.err.log" -ForegroundColor Red
  Get-Content (Join-Path $logDir 'unified.err.log') -Tail 20 -ErrorAction SilentlyContinue
  exit 1
}

# ── Verificar HTTPS ─────────────────────────────────────────
Start-Sleep -Seconds 1
$deadline = (Get-Date).AddSeconds(20)
$httpsOk = $false
while ((Get-Date) -lt $deadline) {
  try {
    $r = Invoke-WebRequest -Uri "$publicUrl/health" -UseBasicParsing -TimeoutSec 8
    if ($r.StatusCode -eq 200) { $httpsOk = $true; break }
  } catch {
    Start-Sleep -Milliseconds 500
  }
}

Write-Host ""
if ($httpsOk) {
  Write-Host "OK HTTPS funcionando: $publicUrl/health" -ForegroundColor Green
} else {
  Write-Host "[!] El addon escucha en HTTP pero HTTPS no respondió." -ForegroundColor Red
  Write-Host "    Revisá data\unified\unified.err.log (¿puerto $Port ocupado?)." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Abrí la configuración en HTTPS:" -ForegroundColor Cyan
Write-Host "  $publicUrl/configure"
Write-Host ""
Write-Host "Después generá el enlace de instalación y abrilo en la TV." -ForegroundColor Cyan
Write-Host ""
