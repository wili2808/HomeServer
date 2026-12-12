<#
.SYNOPSIS
    Ejecuta localmente los mismos gates que .github/workflows/ci.yml.

.DESCRIPTION
    GitHub Actions está bloqueado por un problema de facturación de la cuenta.
    Mientras eso se resuelve, este script replica el pipeline en la máquina de
    desarrollo para no mergear cambios sin pasar por los mismos controles:

      1. Gitleaks        → escaneo de secretos en todo el historial
      2. npm ci          → instalación reproducible
      3. lint            → ESLint
      4. tests           → Jest + cobertura
      5. npm audit       → vulnerabilidades de dependencias de producción
      6. docker build    → imagen de producción
      7. Trivy           → HIGH/CRITICAL en la imagen

    Los pasos de Docker se ejecutan dentro de WSL (el daemon vive ahí); Node y
    npm corren en Windows. Es una aproximación, no un reemplazo del CI real.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\ci-local.ps1
    powershell -ExecutionPolicy Bypass -File scripts\ci-local.ps1 -SkipImage
#>
param(
    [switch]$SkipSecrets,
    [switch]$SkipImage,
    [switch]$SkipAudit
)

$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$addon = Join-Path $repo '.build\stremio-unified'
$addonRelative = '.build/stremio-unified'

function ConvertTo-WslPath {
    param([string]$Path)
    $full = [IO.Path]::GetFullPath($Path)
    $drive = $full.Substring(0, 1).ToLowerInvariant()
    $rest = $full.Substring(2).Replace('\', '/')
    return "/mnt/$drive$rest"
}

$wslRepo = ConvertTo-WslPath $repo

$results = [System.Collections.Generic.List[object]]::new()

function Invoke-Gate {
    param(
        [string]$Name,
        [scriptblock]$Action
    )

    Write-Host ""
    Write-Host "=== $Name ===" -ForegroundColor Cyan
    $start = Get-Date
    try {
        & $Action
        if ($LASTEXITCODE -ne 0) {
            throw "comando terminó con exit code $LASTEXITCODE"
        }
        $elapsed = [int]((Get-Date) - $start).TotalSeconds
        Write-Host "OK  $Name ($elapsed s)" -ForegroundColor Green
        $results.Add([pscustomobject]@{ Gate = $Name; Result = 'OK'; Seconds = $elapsed })
    }
    catch {
        $elapsed = [int]((Get-Date) - $start).TotalSeconds
        Write-Host "FAIL $Name ($elapsed s): $($_.Exception.Message)" -ForegroundColor Red
        $results.Add([pscustomobject]@{ Gate = $Name; Result = 'FAIL'; Seconds = $elapsed })
    }
}

function Invoke-Wsl {
    param([string]$Command)
    & wsl -u root bash -lc $Command
}

# ─── 1. Secretos ────────────────────────────────────────────────
if (-not $SkipSecrets) {
    Invoke-Gate 'Gitleaks (historial completo)' {
        Invoke-Wsl "docker run --rm -v '${wslRepo}:/repo' zricethezav/gitleaks:latest detect --source /repo --config /repo/.gitleaks.toml --no-banner --redact"
    }
}

# ─── 2-5. Calidad (Windows) ─────────────────────────────────────
Push-Location $addon
try {
    Invoke-Gate 'npm ci' {
        & npm ci
    }

    Invoke-Gate 'Lint' {
        & npm run lint
    }

    Invoke-Gate 'Tests + cobertura' {
        & npm test -- --coverage --coverageReporters=text-summary --coverageReporters=lcov
    }

    if (-not $SkipAudit) {
        Invoke-Gate 'npm audit (producción)' {
            & npm audit --omit=dev --audit-level=critical
        }
    }
}
finally {
    Pop-Location
}

# ─── 6-7. Imagen (WSL + Docker) ─────────────────────────────────
if (-not $SkipImage) {
    $image = 'homeserver-unified:ci'

    Invoke-Gate 'docker build' {
        Invoke-Wsl "cd '$wslRepo' && docker build --pull -t '$image' '$addonRelative'"
    }

    Invoke-Gate 'Trivy (HIGH/CRITICAL)' {
        Invoke-Wsl "docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:latest image --exit-code 1 --ignore-unfixed --severity HIGH,CRITICAL --no-progress '$image'"
    }
}

# ─── Resumen ────────────────────────────────────────────────────
Write-Host ""
Write-Host "════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host " Resumen CI local" -ForegroundColor Cyan
Write-Host "════════════════════════════════════════════════" -ForegroundColor Cyan
$results | Format-Table -AutoSize

$failed = @($results | Where-Object { $_.Result -eq 'FAIL' })
if ($failed.Count -gt 0) {
    Write-Host "Gates fallidos: $($failed.Count)" -ForegroundColor Red
    exit 1
}

Write-Host "Todos los gates pasaron." -ForegroundColor Green
exit 0
