# 06 — Quality Gates (Definition of Done por Fase)

> **Objetivo:** Criterios objetivos, medibles y obligatorios para considerar una feature/phase "Done".
> Sin quality gates → no hay merge a `develop` ni release a `master`.

> **Estado real (2026-12-17):** los gates de lint, tests, contract tests, audit,
> build, Trivy y gitleaks se cumplen localmente. **El gate de cobertura ≥ 80 %
> no se cumple** (72,81 %). El pipeline de CI no puede validarse por el billing
> de GitHub. Los gates de deploy/release quedan para después de Oracle.

---

## 🎯 Filosofía

| Principio | Regla |
|-----------|-------|
| **Automatizado** | Gates se validan en CI, no manualmente |
| **Binario** | Pass/Fail, sin "casi pasa" |
| **Transparente** | Resultados visibles en PR checks |
| **Inquebrantable** | No se pueden saltar (excepto hotfix crítico con post-fix obligatorio) |
| **Evolutivo** | Gates se endurecen con el tiempo, nunca se relajan |

---

## 📋 Quality Gates por Fase

### FASE A — SANEAR (Bloqueante para Producción)

| Gate | Criterio | Validación | Bloquea |
|------|----------|------------|---------|
| **A1: Secrets Clean** | `gitleaks detect --config .gitleaks.toml` → 0 findings | CI job `audit` | Push a master, PR a develop |
| **A2: Git History Clean** | `git log -p --all -S 'api_key'` → 0 valores reales | Manual (pre-merge checklist) | Push a master |
| **A3: Reproducible Build** | `package-lock.json` en Git, `npm ci` pasa, Docker build determinaístico | CI jobs `lint` + `build` | Push a master, PR a develop |
| **A4: Unit Tests** | 93+ tests passing, coverage ≥ 80% (lines/branches/functions) | CI job `test:unit` | PR a develop |
| **A5: Integration Tests** | Testcontainers PG/Redis up, healthchecks passing, rutas core 200 | CI job `test:integration` | PR a develop |
| **A6: Contract Tests** | Trakt/TMDB/RPDB/Fanart mocks passing, error paths covered | CI job `test:contract` | PR a develop |
| **A7: Security Tests** | HMAC, SSRF, CSP, Rate limit, Timing-safe tests passing | CI job `test:security` | PR a develop |
| **A8: Docker Hardening** | Non-root, read-only, no-new-privileges, mem_limit, healthcheck | CI job `build` + `scan` (Trivy 0 HIGH/CRITICAL) | Push a master |
| **A9: Config Server-Side** | `configId` round-trip encrypt/decrypt, legacy 30d, revocation | `test:unit` + `test:integration` (config-server) | PR a develop |
| **A10: CI/CD Green** | Pipeline completo (lint→test→audit→build→scan→sbom) passing | CI workflow `ci.yml` | Merge a develop/master |

**Exit Criteria Fase A:** **TODOS los gates A1-A10 Pass** → Tag `v0.3.0-sanear` → Ready para Fase B.

---

### FASE B — PUBLICAR PRIVADO

| Gate | Criterio | Validación | Bloquea |
|------|----------|------------|---------|
| **B1: Tailscale/Cloudflare Deploy** | Addon accesible via HTTPS válido, `stremio://` instala en TV/PC | Manual smoke test (documentado) | Go-live Fase B |
| **B2: External Monitoring** | Healthchecks.io/UptimeRobot alerta en < 2 min caída | Manual test: `docker stop` → alerta | Go-live Fase B |
| **B3: Automated Backups** | `backup.ps1` genera `.tar.gz.age`, `restore.ps1` restaura en staging, verify pasa | CI job `deploy-staging` + script `verify-backup.ps1` | Go-live Fase B |
| **B4: Runbooks** | `addon-down.md`, `cert-expiry.md` seguibles por otro dev | Peer review (otro dev ejecuta en staging) | Go-live Fase B |
| **B5: Zero-Downtime Deploy** | Rolling update `docker compose up -d` sin errors 5xx | Deploy staging automático en PR | PR a develop |

**Exit Criteria Fase B:** **TODOS los gates B1-B5 Pass** → Addon 24/7 operativo → Tag `v0.4.0-private`.

---

### FASE C — PRODUCTO

| Gate | Criterio | Validación | Bloquea |
|------|----------|------------|---------|
| **C1: Auth Panel** | Magic link login → cookie HttpOnly → panel editable → device list → revoke works | `test:e2e` (Playwright) + `test:integration` | PR a develop |
| **C2: Multi-Device** | 2+ `configId` simultáneos, revocar uno no afecta otro, auto-expiry 90d | `test:integration` + `test:e2e` | PR a develop |
| **C3: Metrics** | `/metrics` expone counters/histograms/gauges, Grafana dashboards muestran data | `test:unit` (metrics) + manual Grafana check | PR a develop |
| **C4: Tracing** | Traza completa en Tempo para `/stream`, spans con atributos, sampling 10% | `test:unit` (telemetry) + manual Tempo check | PR a develop |
| **C5: Advanced CI/CD** | SBOM generado, cosign sign/verify pasa, release automation crea GH Release | `release.yml` workflow | Tag `v1.0.0` |
| **C6: Load Testing** | k6 mixed-load pasa thresholds (p99 stream < 2s, error < 1%) en staging | `load-test.yml` manual trigger | Release `v1.0.0` |
| **C7: Docs Complete** | OpenAPI spec válida, runbooks 7/7, arquitectura actualizada | `swagger-codegen validate` + peer review | Release `v1.0.0` |

**Exit Criteria Fase C:** **TODOS los gates C1-C7 Pass** → Tag `v1.0.0` → **GA (General Availability)**.

---

## 📋 Quality Gates por Tipo de Cambio

### Pull Request a `develop` (Feature/Bugfix)

| Gate | Requerido | Excepción |
|------|-----------|-----------|
| Lint (ESLint 9) | ✅ | Nunca |
| Unit Tests | ✅ | Hotfix: post-fix en 24h |
| Integration Tests | ✅ | Hotfix: post-fix en 24h |
| Contract Tests | ✅ | Solo si toca APIs externas |
| Security Tests | ✅ | Nunca |
| Coverage ≥ 80% | ✅ | Hotfix: post-fix en 24h |
| Docker Build | ✅ | Solo si toca Dockerfile/compose |
| Trivy Scan | ✅ | Solo si toca Dockerfile/compose |
| SBOM | ❌ | Solo en master/tags |

### Push a `master` / Tag `v*`

| Gate | Requerido |
|------|-----------|
| Todos los de PR | ✅ |
| Trivy 0 HIGH/CRITICAL | ✅ |
| Cosign Sign + Verify | ✅ |
| SBOM Upload | ✅ |
| Release Automation (si tag) | ✅ |

### Hotfix (branch `hotfix/*` → `master`)

| Gate | Requerido | Post-fix (24h) |
|------|-----------|----------------|
| Lint | ✅ | - |
| Unit Tests (afectados) | ✅ | Suite completa |
| Integration Tests (afectados) | ✅ | Suite completa |
| Security Tests | ✅ | - |
| Docker Build + Scan | ✅ | - |
| Deploy Staging | ✅ | - |
| Deploy Prod (manual approval) | ✅ | - |
| **Coverage completa** | ❌ | ✅ (obligatorio en siguiente PR) |

---

## 🚫 Hard Gates (No Negociables)

| Gate | Por Qué | Cómo Saltar (Nunca) |
|------|---------|---------------------|
| **Secrets en Git** | Fuga credenciales = compromiso total | **NUNCA** — rotate + filter-repo obligatorio |
| **Trivy CRITICAL** | Vulnerabilidad explotable en prod | **NUNCA** — fix base image o dependencia |
| **HMAC Actions Roto** | CSRF en Trakt actions = toma de cuenta | **NUNCA** — test `security` bloquea |
| **SSRF Posible** | Acceso metadata cloud / red interna | **NUNCA** — test `security` bloquea |
| **Config en URL** | Secretos en historial navegador/Stremio | **NUNCA** — F03 bloquea merge sin esto |
| **Coverage < 80% en libs críticas** | Crypto, breaker, limiter, cache = seguridad | **NUNCA** — threshold 100% en esos archivos |

---

## 📊 Dashboard de Quality Gates (Visibilidad)

### En GitHub PR Checks
```
✅ Lint (ESLint 9)                    12s
✅ Test: Unit (93 tests, 82% cov)     18s
✅ Test: Integration (28 tests)       42s
✅ Test: Contract (35 tests)          15s
✅ Test: Security (15 tests)          8s
✅ Audit: npm audit (0 critical)      10s
✅ Audit: gitleaks (0 findings)       5s
✅ Build: Docker (amd64/arm64)        2m 30s
✅ Scan: Trivy (0 HIGH/CRITICAL)      1m 15s
✅ SBOM: Generated (spdx-json)        30s
```

### En Grafana (Pipeline Metrics)
- **Pipeline Duration** (p50, p95, p99)
- **Success Rate** (últimos 30 días)
- **Flaky Tests** (tests que fallan intermitentemente)
- **Coverage Trend** (por archivo crítico)

---

## 📝 Checklist de Merge (Para Revisores)

### Código
- [ ] Commits convencionales (`feat(scope):`, `fix(scope):`)
- [ ] Sin `console.log` / `debugger` en código producción
- [ ] Types/Interfaces actualizadas (si TS) / JSDoc (si JS)
- [ ] No código comentado muerto (usar Git history)
- [ ] Variables de entorno nuevas en `.env.example` + `.env.unified.example`

### Tests
- [ ] Tests nuevos para funcionalidad nueva
- [ ] Tests de error paths (400, 401, 404, 429, 500, timeout)
- [ ] Tests de edge cases (empty, null, boundary, overflow)
- [ ] Mocks deterministas (sin `Math.random`, `Date.now` sin mock)
- [ ] Cleanup en `afterEach`/`afterAll` (DB, Redis, timers, listeners)

### Seguridad
- [ ] Sin secretos hardcodeados
- [ ] Input validation (Zod) en endpoints públicos
- [ ] Rate limit en endpoints de escritura/auth
- [ ] CSP headers en respuestas HTML
- [ ] Cookies: HttpOnly, Secure, SameSite
- [ ] Error messages genéricos en prod (no stack traces)

### Documentación
- [ ] `CHANGELOG.md` actualizado (Keep a Changelog)
- [ ] `docs/` actualizado si cambia arquitectura/API/operación
- [ ] README/Guías si cambia UX/configuración
- [ ] Comentarios en código complejo (por qué, no qué)

### Operación
- [ ] Healthchecks actualizados si cambia dependencias
- [ ] Logs estructurados (JSON) en nuevos paths
- [ ] Métricas (Prometheus) en nuevos paths críticos
- [ ] Runbook actualizado si cambia procedimiento de incidente

---

## 🔄 Gate Evolution (Endurecimiento Programado)

| Fecha | Gate Nuevo / Endurecido |
|-------|-------------------------|
| **Semana 1** | Coverage global ≥ 80% (actual ~70%) |
| **Semana 2** | Contract tests obligatorios en PR (actual opcional) |
| **Semana 3** | E2E tests en PR (actual solo release) |
| **Semana 4** | Trivy 0 HIGH (actual 0 CRITICAL) |
| **Mes 2** | Mutation testing (Stryker) ≥ 60% en libs críticas |
| **Mes 3** | Performance budgets (bundle size, startup time, memory) |
| **Mes 6** | Chaos engineering gate (Litmus) en staging pre-release |

---

## 🚨 Excepciones (Proceso Formal)

**Solo para:** Hotfix crítico de seguridad/producción caída.

**Proceso:**
1. Crear `hotfix/*` branch desde `master`
2. Fix mínimo + test mínimo del fix
3. PR a `master` con label `hotfix`
4. **Aprobar con 1 review + CI verde (jobs reducidos: lint, test:unit:affected, build, scan)**
5. Merge + tag `vX.Y.Z+1`
6. **Crear PR `chore/post-hotfix` a `develop` en 24h con:**
   - Suite completa de tests
   - Coverage restaurado ≥ 80%
   - Documentación actualizada
   - Post-mortem en `docs/postmortems/`

**Registro:** Todas las excepciones en `docs/exceptions.md` con fecha, autor, justificación, post-fix link.

---

## 🔗 Referencias

- `docs/planning/03-FEATURE-BREAKDOWN.md` — Tests requeridos por feature
- `docs/planning/04-TEST-STRATEGY.md` — Umbrales de cobertura, comandos
- `docs/planning/05-CI-CD-PIPELINE.md` — Jobs de CI que validan gates
- `docs/archive/09-Auditoria.md` — Sección 11 (Checklist go-live)
- `docs/archive/10-Auditoria-2026-11-19.md` — Bloques 1-7 validados