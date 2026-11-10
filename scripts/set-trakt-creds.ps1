#Requires -Version 5.1

<#
.SYNOPSIS
  Configura las credenciales de Trakt del addon unificado y lo reinicia.

.DESCRIPTION
  - Actualiza TRAKT_CLIENT_ID, TRAKT_CLIENT_SECRET, SERVER_URL y
    TRAKT_REDIRECT_URI en .env.unified (UTF-8 sin BOM).
  - Reinicia el proceso Node que escucha en el puerto del addon.
  - Consulta /auth/trakt/diagnose y muestra si Trakt acepta las credenciales.

  Trakt solo acepta redirects HTTPS o loopback, por eso la redirect URI es
  http://localhost:3334/auth/trakt/callback y SERVER_URL queda en la IP LAN.

.PARAMETER ClientId
  Client ID de la app de Trakt (64 caracteres hex).

.PARAMETER ClientSecret
  Client Secret de la app de Trakt. Es opcional: las apps nuevas usan
  Device Code Flow + PKCE y no necesitan secret. Si no lo tenés, dejalo vacío.

.PARAMETER NoSecret
  No pedir Client Secret (apps nuevas sin secret).

.PARAMETER ServerUrl
  URL con la que se abre el addon desde la LAN. Si se omite, se detecta la IP.

.PARAMETER RedirectUri
  Redirect URI registrada en Trakt. Solo se usa en el flujo por navegador.
  Por defecto loopback en el puerto 3334.

.PARAMETER EnvFile
  Ruta alternativa al .env.unified (útil para pruebas).

.PARAMETER NoRestart
  Solo actualiza el archivo, sin reiniciar el addon.

.EXAMPLE
  .\scripts\set-trakt-creds.ps1
  .\scripts\set-trakt-creds.ps1 -ClientId 0123... -NoSecret -NoRestart
#>

param(
  [string]$ClientId = "",
  [string]$ClientSecret = "",
  [string]$ServerUrl = "",
  [string]$RedirectUri = "",
  [string]$EnvFile = "",
  [switch]$NoSecret,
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
    $ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
      Where-Object {
        $_.AddressState -eq 'Preferred' -and
        $_.IPAddress -notmatch '^(127\.|169\.254\.|0\.)' -and
        $_.InterfaceAlias -notmatch 'Loopback|WSL|Hyper-V|vEthernet|Virtual|Bluetooth'
      } |
      Select-Object -First 1
    if ($ip) { return $ip.IPAddress }
  } catch {}
  return $null
}

# ── Pedir / validar credenciales ─────────────────────────────
if (-not $ClientId) {
  $ClientId = Read-Host "Pegá el Client ID de Trakt"
}
if ($NoSecret) {
  $ClientSecret = ""
} elseif (-not $ClientSecret) {
  Write-Host "El Client Secret es opcional. Si tu app no lo muestra, presioná Enter." -ForegroundColor DarkGray
  $secure = Read-Host "Pegá el Client Secret de Trakt (opcional)" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    $ClientSecret = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

$ClientId = $ClientId.Trim().Trim('"').Trim("'")
$ClientSecret = $ClientSecret.Trim().Trim('"').Trim("'")

$idValid = $ClientId -match '^[A-Za-z0-9]{32,128}$'
$secretValid = (-not $ClientSecret) -or ($ClientSecret -match '^[A-Za-z0-9]{32,128}$')
$valid = $idValid -and $secretValid

if (-not $valid -and -not $Force) {
  Write-Host ""
  Write-Host "[!] El Client ID o el Secret no parecen válidos." -ForegroundColor Yellow
  Write-Host "    Trakt usa Client ID de 64 caracteres hexadecimales." -ForegroundColor Yellow
  $secretInfo = if ($ClientSecret) { "$($ClientSecret.Length) caracteres" } else { "(vacío)" }
  Write-Host "    Client ID: $($ClientId.Length) caracteres | Secret: $secretInfo" -ForegroundColor Yellow
  $answer = Read-Host "¿Guardar igual? (s/N)"
  if ($answer -ne 's') {
    Write-Host "Cancelado." -ForegroundColor DarkYellow
    exit 1
  }
}

# ── Leer env actual ─────────────────────────────────────────
$envData = Read-EnvMap $EnvFile
$map = $envData.Map
$port = if ($map['PORT']) { $map['PORT'] } else { '3334' }

if (-not $ServerUrl) {
  $lan = Get-LanIp
  if ($lan) {
    $ServerUrl = "http://${lan}:$port"
  } else {
    Write-Host "[!] No se pudo detectar la IP LAN." -ForegroundColor Yellow
    $ServerUrl = Read-Host "Ingresá la URL del servidor (ej: http://192.168.100.13:$port)"
  }
}
if (-not $RedirectUri) {
  $RedirectUri = "http://localhost:$port/auth/trakt/callback"
}

# ── Reescribir el archivo conservando el resto ─────────────
$updates = [ordered]@{
  PORT                = $port
  SERVER_URL          = $ServerUrl.TrimEnd('/')
  TRAKT_CLIENT_ID     = $ClientId
  TRAKT_CLIENT_SECRET = $ClientSecret
  TRAKT_REDIRECT_URI  = $RedirectUri
}

foreach ($k in $updates.Keys) {
  if (-not $map.Contains($k)) { $envData.Order.Add($k) }
  $map[$k] = $updates[$k]
}

$lines = New-Object System.Collections.Generic.List[string]
foreach ($k in $envData.Order) {
  $lines.Add("$k=$($map[$k])")
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllLines($EnvFile, $lines, $utf8NoBom)

Write-Host ""
Write-Host "OK .env.unified actualizado" -ForegroundColor Green
Write-Host "   SERVER_URL          = $($updates['SERVER_URL'])"
Write-Host "   TRAKT_REDIRECT_URI  = $($updates['TRAKT_REDIRECT_URI'])"
Write-Host "   TRAKT_CLIENT_ID     = $($ClientId.Substring(0, 8))…$($ClientId.Substring($ClientId.Length - 4))"
Write-Host ""

if ($NoRestart) {
  Write-Host "NoRestart: no se reinició el addon." -ForegroundColor DarkYellow
  exit 0
}

# ── Reiniciar el addon ──────────────────────────────────────
Write-Host "Reiniciando addon en puerto $port..." -ForegroundColor Yellow

$conn = Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conn) {
  $proc = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
  if ($proc -and $proc.ProcessName -eq 'node') {
    Write-Host "  deteniendo node PID $($proc.Id)" -ForegroundColor DarkGray
    Stop-Process -Id $proc.Id -Force
  } elseif ($proc) {
    Write-Error "El puerto $port lo usa $($proc.ProcessName) (PID $($proc.Id)), no node. Cerralo manualmente."
    exit 1
  }
}

# Esperar a que el puerto quede libre
$deadline = (Get-Date).AddSeconds(10)
while ((Get-Date) -lt $deadline) {
  if (-not (Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 300
}

# Cargar el env como variables de proceso para que el hijo las herede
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

# Esperar a que escuche
$deadline = (Get-Date).AddSeconds(20)
$up = $false
while ((Get-Date) -lt $deadline) {
  if (Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue) {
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

Write-Host "OK addon escuchando en http://localhost:$port" -ForegroundColor Green

# ── Diagnóstico de Trakt ────────────────────────────────────
try {
  $diag = Invoke-RestMethod -Uri "http://127.0.0.1:$port/auth/trakt/diagnose" -TimeoutSec 40
  Write-Host ""
  if ($diag.ok) {
    Write-Host "OK Trakt reconoce el Client ID y la redirect URI" -ForegroundColor Green
  } else {
    Write-Host "[!] Trakt rechazó la configuración: $($diag.code)" -ForegroundColor Red
    Write-Host "    $($diag.message)" -ForegroundColor Red
    Write-Host "    Revisá https://app.trakt.tv/settings/apps/api (verificá GitHub si te lo pide)" -ForegroundColor Yellow
  }
} catch {
  Write-Host ""
  Write-Host "[!] No se pudo consultar /auth/trakt/diagnose: $($_.Exception.Message)" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Abrí la configuración y conectá Trakt:" -ForegroundColor Cyan
Write-Host "  $($updates['SERVER_URL'])/configure"
Write-Host ""
