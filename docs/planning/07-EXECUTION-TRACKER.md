# 07 — Execution Tracker (Seguimiento de Ejecución)

> **Propósito:** Visibilidad diaria de progreso, bloqueos, decisiones y próximo pasos.
> Actualizar **diariamente** al final de la jornada. Compartir en standup/async.

---

## 📊 Resumen Ejecutivo (Actualizar Semanalmente)

| Métrica | Valor Actual | Target | Tendencia |
|---------|--------------|--------|-----------|
| **Fase Actual** | Fase A cerrada · Fase B (despliegue) en curso | Fase B completa | 🟡 |
| **Features Completadas** | **10 completas** (F01–F06, F09, F10, F17, F18) + **2 parciales** (F13 código, F16 scripts) + F07/F08 cubiertas por Oracle | 18 | 🟡 |
| **Tests Totales** | **231** (227 passed, 4 skipped; 20 nuevos F18) | 270+ | 📈 |
| **Coverage Global** | 72,81 % lines (60,10 % branches) | ≥ 80 % | 🟡 |
| **Security Gates** | gitleaks + Trivy + tests locales OK; CI sin validar por billing | 6/6 Pass | 🟡 |
| **CI/CD Pipeline** | Workflow completo; runs bloqueados por billing de GitHub | Completo + Release | 🔴 |
| **Deploy Status** | Local LAN only (guía Oracle + `compose/vps.yml` listos) | Oracle VPS + Tailscale Funnel | 🟡 |
| **Blockers Activos** | 3 (cert vence 22/12, billing GitHub, Oracle) | 0 | 🔴 |

---

## 🗓️ Log Diario (Actualizar Diario)

### Semana 1 (Fase A - Inicio)

| Fecha | Feature | Avance | Bloqueos | Decisiones | Próximo Paso |
|-------|---------|--------|----------|------------|--------------|
| 2026-12-10 | F01 | ✅ **COMPLETADO** - secretos rotados, historial limpiado (`filter-repo`), push a GitHub (master en remoto), gitleaks 0 leaks, `.gitignore`/`.dockerignore`/`.env*.example` actualizados | Remoto estaba vacío (sin force push destructivo) | filter-repo reseteó 2 tweaks menores (docs/05 port + .env.example HOMEPAGE_PORT) — restaurados | Revisar si falta algún cambio menor; pasar a **F02 (dockerize)** |
| 2026-12-10 | F02 | ✅ **COMPLETADO** - build reproducible, contenedor healthy, HTTP+HTTPS OK, logs rotados, 93 tests en Node 22, backends por DNS Docker, `.bat` sin Node legacy | Comet en crash-loop por `COMET_DB_PASSWORD` rotado vs volumen viejo | `ALTER USER comet` vía socket local (sin perder datos) | Commit + push; seguir con **F06 (contract tests)** antes de F03 |
| 2026-12-10 | F06 | ✅ **COMPLETADO** - 62 tests de contrato sin red (Trakt 27, TMDB 16, RPDB 9, Fanart 10) + 4 integración skipped; suite total 155; lint limpio | Ninguno | Mocks nativos de `fetch` (cero dependencias) en vez de nock/msw | Commit + push; seguir con **F05 (CI)** para correr contract tests en cada PR |
| 2026-12-10 | F05 | ✅ **COMPLETADO** - CI con gitleaks, lint, 155 tests+cobertura, audit, build, Trivy (0 HIGH/CRITICAL), SBOM y push GHCR; Dependabot semanal | Trivy detectó 35 HIGH/CRITICAL en `npm`/`corepack` de la imagen base | Eliminar npm/npx/corepack del runtime (no se usan) → 0 vulns | Push y validar primer run; activar branch protection; pasar a **F03** |
| 2026-12-11 | F05 | Repo hecho **público**. El push de prueba ya disparó el workflow `CI` real (`449203805`, run `48706483138`), pero ambos jobs fallaron en 3 s sin ejecutar steps: **"The job was not started because your account is locked due to a billing issue."** GHCR sigue sin paquete (404) | Cuenta de GitHub bloqueada por facturación (no es el workflow) | Usuario: regularizar billing en <https://github.com/settings/billing> y relanzar el run | `CI` verde + imagen publicada en GHCR |
| 2026-12-11 | F03 | ✅ **COMPLETADO** - configId 128 bits + AES-256-GCM en PostgreSQL dedicado (`unified-db`); API `/api/config`; rutas `/c/:id`; legacy con `Deprecation`; `/configure` guarda en servidor; migrador `npm run migrate:config`; 22 tests nuevos (177 total, 68.5% lines) | Sin tarjeta para destrabar billing de GitHub Actions (no afecta F03) | Fallback en memoria sólo para tests; en producción se exige Postgres. Caché de lectura 60 s + invalidación por `cfg_<id>_*` | Validar en Stremio con el enlace nuevo; seguir con **F04 (security-hardening)** |
| 2026-12-12 | F04 | ✅ **COMPLETADO** - `/api` limitado a 120 req/min; `/refresh` y `/exchange` sólo con credenciales del servidor y errores genéricos; `/diagnose` y `/setup` protegidos; SSRF bloqueado salvo override explícito; JSON inválido 400 y payload grande 413; 15 tests nuevos (192 total, 70.5% lines) | Billing de GitHub sigue bloqueado (se usa `scripts/ci-local.ps1`) | TTL de acciones en 7 días (no 10 min) por caché de Stremio; sigue firmado y atado a la config | Renovar cert `local-ip.co` antes del 22/12; seguir con **F07 (Tailscale)** |
| 2026-12-12 | Oracle (plan) | ✅ **GUÍA CREADA** - `docs/11-Guia-Oracle-Cloud.md`: cuenta/región São Paulo, `VM.Standard.A1.Flex` 2 OCPU/12 GB, Ubuntu 24.04 ARM, Docker, migración de `unified-db` + volúmenes, Tailscale Funnel, alternativa Caddy + `sslip.io`, backups, rollback y troubleshooting | Falta tarjeta para verificar Oracle; capacidad ARM no garantizada; cuenta GitHub sigue bloqueada | Funnel como HTTPS inicial sin dominio; stack mínimo `compose/vps.yml` (sin Caddy para evitar conflicto en 443); preservar `CONFIG_ENCRYPTION_KEY` + dump de `unified-db` | Ejecutar cuando el usuario tenga la tarjeta; antes, cerrar features pendientes |
| 2026-12-12 | F09 | ✅ **COMPLETADO** - `backup.sh`/`restore.sh`/`verify-backup.sh` + wrappers `.ps1`: dumps PG, Redis BGSAVE, volúmenes AIOStreams/AIOMetadata, envs/certs, checksum SHA256, cifrado age, retención 30 días, restic remoto, alertas Telegram, systemd timer y restore `--dry-run` | `age`/`restic` no están instalados por defecto; se documentó la instalación | Excluir por defecto Comet/MediaFusion (6.5 GB + 1 GB de caché); backup lean medido: **76 MB en 19 s**; `--all-dbs` para incluirlas | Probar restore en la VPS al migrar; configurar B2/age |
| 2026-12-12 | F10 | ✅ **COMPLETADO** - heartbeat externo `HEALTHCHECKS_PING_URL` cada 5 min (sin solape, no tumba el proceso), 6 tests nuevos, guía de Healthchecks.io/Telegram, SLO/SLI y runbooks `addon-down`/`high-latency` | Falta crear la cuenta Healthchecks.io y configurar el ping real | El check HTTP externo + heartbeat cubren caída de VPS y proceso colgado; Uptime Kuma queda como dashboard interno | Configurar el ping al desplegar; probar `docker stop` y alerta |
| 2026-12-13 | ARM64 | ✅ **VERIFICADO** - build `linux/arm64` del addon con QEMU en 37 s; la imagen arranca y responde `/health/live` + `/health/ready` 200; sin dependencias nativas | — | Se elimina el riesgo de que la VPS falle al construir la imagen | Repetir el build en la VPS al migrar |
| 2026-12-13 | F16 | 🟡 **SCRIPTS COMPLETOS** - 5 scripts k6 (`smoke`, `catalog`, `meta`, `stream`, `mixed`) con thresholds, `requireEnv` en `setup()` y guía; `k6 inspect` OK y smoke local 0% errores (p95 27 ms) | Carga completa contra la VPS y job de CI (billing bloqueado) | Los thresholds permiten comparar PC vs VPS al migrar sin saturar Trakt/Real-Debrid | Correr `mixed-load` con VUs=10 contra la VPS |
| 2026-12-12 | F13 | 🟡 **CÓDIGO COMPLETO** - `/metrics` con `prom-client` (HTTP + proceso), protegido por `METRICS_TOKEN` (404 sin token, 401 con Bearer inválido), labels por patrón de ruta sin `configId`, 5 tests y guía Grafana Cloud | Falta crear la cuenta Grafana y los dashboards/alertas | Cardinalidad acotada; el scrape no necesita exponer nada extra | Generar `METRICS_TOKEN` y configurar el scrape al desplegar |
| 2026-12-12 | F17 | ✅ **COMPLETADO** - 7 runbooks (addon-down, high-latency, trakt-rate-limit, cert-expiry, backup-restore, config-revocation, secret-rotation), OpenAPI 3.0 (`docs/api/openapi.yaml`, 16 paths), `docs/02-Arquitectura.md` reescrita y rotación de `CONFIG_ENCRYPTION_KEY` (`rotate-config-key.js` + 4 tests) | Nada | Los runbooks cubren los incidentes reales del stack; la rotación re-cifra sin cambiar los `configId` | Usar los runbooks al migrar y en la primera caída real |
| 2026-12-13 | Docs | ✅ **REORGANIZACIÓN** - nuevo `docs/00-ESTADO-PROYECTO.md` como fuente de verdad; `docs/README.md` como índice; `00-Roadmap` único (fases 1–7); `planning/02` convertido en **anexo de despliegue** sin checklists; históricos (06/07/09/10) movidos a `docs/archive/`; enlaces y README actualizados | Confusión entre estado, planificación e históricos | Separar **vivos** (docs/, planning/) de **archivo** (archive/); estado en un solo lugar | Seguir el backlog de `00-ESTADO-PROYECTO.md` (§4) |
| 2026-12-14 | | | | | |
| 2026-12-15 | | | | | |
| 2026-12-16 | | | | | |
| 2026-12-17 | F18 | ✅ **COMPLETADO** — login del panel con formulario (`POST /api/auth/login`), cookie de sesión firmada HMAC-SHA256 (`configure_session`, HttpOnly/SameSite=Lax/Secure/TTL 2 h), logout/session, rate limit login, CSRF `Origin`, CORS sólo en plano de datos, `/` e `/index.html` protegidos, front con login y redirect 401, auth Trakt unificada; 20 tests nuevos (231 total, 72,81 % lines) | Ninguno | `SESSION_SECRET` con fallback derivado de `CONFIGURE_TOKEN`; sesión stateless (logout borra cookie; rotar `SESSION_SECRET` invalida todo); `X-Configure-Token` se mantiene para scripts | Contenedor reconstruido y verificado en vivo (29/29 checks); F11 extendido/F12 siguen para multiusuario |

### Semana 2 (Fase A - Cierre)

| Fecha | Feature | Avance | Bloqueos | Decisiones | Próximo Paso |
|-------|---------|--------|----------|------------|--------------|
| 2026-12-18 | | | | | |
| 2026-12-19 | | | | | |
| 2026-12-20 | | | | | |
| 2026-12-21 | | | | | |
| 2026-12-22 | | | | | |
| 2026-12-23 | | | | | |

### Semana 3-4 (Fase B)

| Fecha | Feature | Avance | Bloqueos | Decisiones | Próximo Paso |
|-------|---------|--------|----------|------------|--------------|
| 2026-12-24 | | | | | |
| ... | | | | | |

---

## ✅ Feature Tracker (Detalle por Feature)

### FASE A — SANEAR

| Feature | Estado | Rama | PR | CI | Tests Nuevos | Coverage | Docs | Done |
|---------|--------|------|----|----|--------------|----------|------|------|
| **F01: security-github-cleanup** | ✅ **DONE** | `master` (commit `2f57307`) | pushed | n/a (no test) | 0 | — | 01-LIMPIEZA... | ☑ |
| **F02: dockerize-unified-addon** | ✅ **DONE** | `master` | pushed (`11ef4e1`) | smoke OK (build+health+HTTPS) | 93 existentes | — | compose/unified.yml, 08-Guia | ☑ |
| **F03: config-server-side** | ✅ **DONE** | `master` | pushed (cierre F03) | tests locales OK (CI bloqueado por billing) | **22** | 68.5% lines | crypto, config-server, 08-Guia | ☑ |
| **F04: security-hardening** | ✅ **DONE** | `master` | pushed (cierre F04) | tests locales OK (CI bloqueado por billing) | **15** | 70.5% lines | actions, ssrf, csp | ☑ |
| **F05: ci-cd-pipeline** | ✅ **DONE** | `master` | push pendiente | YAML OK; 1er run pendiente | 0 | — | ci.yml, dependabot | ☑ |
| **F06: contract-tests** | ✅ **DONE** | `master` | pushed (`f8257f3`) | ✅ 62 contract + 4 skipped | **62** | — | tests/contract, 08-Guia | ☑ |

### FASE B — PUBLICAR PRIVADO

| Feature | Estado | Rama | PR | CI | Tests | Docs | Done |
|---------|--------|------|----|----|-------|------|------|
| **F07: tailscale-deploy** | 🔀 Cubierta por migración Oracle (Tailscale Funnel) | — | — | — | Manual | `11-Guia-Oracle-Cloud.md` | ☑ |
| **F08: cloudflare-tunnel** | 🔀 No se ejecuta: el destino es Oracle + Funnel; Cloudflare queda para cuando haya dominio | — | — | — | Manual | `11-Guia-Oracle-Cloud.md` | ☑ |
| **F09: automated-backups** | ✅ **DONE** | `master` | push | backups verificados (76 MB, restore full OK) | Restore test + checksum | `04-Backups.md` | ☑ |
| **F10: external-monitoring** | ✅ **DONE** (código/docs; falta cuenta externa) | `master` | push | 6 tests nuevos | Heartbeat test | `12-Monitoreo-Externo.md` + runbooks | ☑ |
| **F13: observability-metrics** | 🟡 **DONE código** (falta Grafana Cloud) | `master` | push | 5 tests nuevos (211 total) | `/metrics` 200/401/404 | `13-Metricas-Prometheus.md` | ☑ |
| **F16: load-testing** | 🟡 **DONE scripts** (falta carga real en VPS) | `master` | push | 5 scripts k6 | `k6 inspect` + smoke local | `tests/load/README.md` | ☑ |
| **F17: runbooks-docs** | ✅ **DONE** | `master` | push | 7 runbooks + OpenAPI + arquitectura | OpenAPI/YAML válido | `runbooks/`, `api/openapi.yaml` | ☑ |

### FASE C — PRODUCTO

| Feature | Estado | Rama | PR | CI | Tests | Docs | Done |
|---------|--------|------|----|----|-------|------|------|
| **F11: config-panel-auth** | 🟡 Parcial (F18 cubre login con token + sesión firmada; falta magic link/owner/multiusuario) | `feature/config-panel-session-auth` (F18) | - | - | 20 (int+e2e) | API, Runbooks | ☐ |
| **F12: multi-device-config** | ⬜ Not Started (post-migración) | - | - | - | 18 (int+e2e) | API | ☐ |
| **F14: observability-tracing** | ⏸️ Deferida (costo/beneficio) | - | - | - | 15 (unit+int) | Tempo setup | ☐ |
| **F15: advanced-ci-cd** | ⏸️ Deferida (requiere CI de GitHub) | - | - | - | Pipeline | Release.yml | ☐ |
| **F18: config-panel-session-auth** | ✅ **DONE** | `master` (merge FF de `feature/config-panel-session-auth`, `423209f`) | — (push directo) | lint + 231 tests locales + vivo 29/29 OK (CI bloqueado por billing) | **20** nuevos (session/panel/rate-limit) | 72,81 % lines | Seguridad, OpenAPI, Guía, Runbook | ☑ |

> F13, F16 y F17 ya figuran en la tabla de Fase B para no duplicar su estado.

---

## 🔴 Blockers Activos (Actualizar Inmediatamente)

| # | Blocker | Feature Afectada | Dueño | Desde | Acción Requerida | Resuelto |
|---|---------|------------------|-------|-------|------------------|----------|
| 1 | ~~Secretos en historial Git~~ | F01, F05 | — | 2026-11-19 | `git filter-repo` + rotar secretos | ☑ (2026-12-10) |
| 2 | ~~`package-lock.json` no versionado~~ | F01, F05 | — | 2026-11-19 | `npm ci` + commit lockfile | ☑ (ya estaba en Git) |
| 3 | ~~CI/CD incompleto (falta Trivy, SBOM, Sign, Release)~~ | F05 | — | 2026-11-19 | Completar `.github/workflows/ci.yml` | ☑ (2026-12-10) |
| 4 | ~~Config en URL (SEC-01)~~ | F03 | — | 2026-11-19 | Implementar configId + AES-GCM | ☑ (2026-12-11) |
| 5 | Cert `local-ip.co` vence 2026-12-22 | F07 | — | 2026-11-19 | **No renovable**: el certificado del propio `local-ip.co/cert/server.pem` también vence el 2026-12-22 (verificado el 13/12). Opciones: migrar a Oracle + Tailscale Funnel (cert automático) o Caddy + sslip.io | ☐ |
| 6 | **Cuenta de GitHub bloqueada por facturación**: los jobs del `CI` (run `48706483138`) fallan en 3 s sin ejecutar steps con `The job was not started because your account is locked due to a billing issue`. Por eso tampoco hay imagen en GHCR (404) | F05 | Usuario | 2026-12-11 | Abrir ticket en GitHub Support (texto en `05-CI-CD-PIPELINE.md`) y, mientras tanto, correr `scripts/ci-local.ps1` (validado: gitleaks 0, 192 tests, Trivy 0 HIGH/CRITICAL) | 🟡 |
| 7 | **Migración Oracle pendiente**: falta tarjeta para verificar la cuenta y la capacidad ARM Always Free no está garantizada en São Paulo | Migración VPS | Usuario | 2026-12-12 | Seguir `docs/11-Guia-Oracle-Cloud.md`; si aparece "Out of capacity", reintentar o crear 1 OCPU/6 GB y redimensionar | ☐ |

---

## 📈 Métricas de Velocidad (Sprint/Week)

| Semana | Features Planificadas | Features Done | Tests Añadidos | Coverage Δ | Bugs Introducidos | Bugs Cerrados |
|--------|----------------------|---------------|----------------|------------|-------------------|---------------|
| 1 (12-18 Dic) | F01, F02 | 2 | 0 (93 existentes) | — | 0 | 1 (Comet DB) |
| 2 (19-25 Dic) | F03, F04, F06 | 3 (F03, F04, F06) | 99 | +7 pp | 0 | 1 (CI billing) |
| 3 (26 Dic-1 Ene) | F05, F07/F08 | 1 (F05) | 0 | 63.5% | 0 | 0 |
| 4 (2-8 Ene) | F09, F10, F13, F17 | **3+1 (F09, F10, F13 código, F17)** | 15 | +0.9 pp (71.4%) | 0 | 0 |

---

## 🎯 Próximos 3 Pasos Inmediatos (Prioridad Absoluta)

| Prioridad | Acción | Feature | Estimación | Responsable | Due |
|-----------|--------|---------|------------|-------------|-----|
| **1** | **Resolver el TLS antes del 22/12**: migrar a Oracle + Tailscale Funnel o publicar con Caddy + `sslip.io` | F07/Oracle | 2-4 h | Usuario | **2026-12-20** |
| **2** | Abrir ticket de billing en GitHub (o usar `scripts/ci-local.ps1`) y relanzar el `CI` | F05 | 10 min | Usuario | Hoy |
| **3** | Configurar backup remoto (age + B2), ping de Healthchecks.io y Grafana Cloud | F09/F10/F13 | 3-4 h | — | 2026-12-21 |
| **4** | Migrar a Oracle, restaurar backup, correr `smoke` + `mixed-load` y validar SLO | Oracle/F16 | 4-6 h | — | Cuando haya tarjeta |

---

## 📝 Decisiones Técnicas Registradas (ADR Log)

| ADR | Fecha | Decisión | Contexto | Alternativas Rechazadas |
|-----|-------|----------|----------|------------------------|
| ADR-001 | 2026-11-19 | Config server-side con `configId` + AES-256-GCM | SEC-01 crítico | JWT en URL, encrypt solo client-side |
| ADR-002 | 2026-11-19 | HMAC-SHA256 en `/trakt-action` con expiración 10 min | SEC-02 | JWT, OAuth2, CSRF token |
| ADR-003 | 2026-11-19 | Tailscale Serve para HTTPS LAN (Fase B) | 0 €, privado, TLS auto | Cloudflare Tunnel (cuesta), Caddy + ACME (complejo) |
| ADR-004 | 2026-11-19 | Node 22 Alpine non-root Dockerfile | Node 18 EOL, seguridad | Node 20, distroless |
| ADR-005 | 2026-11-19 | Testcontainers para integration tests | Realismo, aislamiento | Mocks-only, Docker Compose en CI |
| ADR-006 | 2026-12-12 | Migrar el stack completo a Oracle Always Free + Tailscale Funnel | PC 24/7, cert local vence 22/12, costo $0 | Cloudflare Tunnel (requiere dominio), VPS x86 paga, seguir en la PC |
| ADR-007 | 2026-12-12 | Backups diarios sin Comet/MediaFusion DB por defecto | Son cachés de 6.5 GB/1 GB reconstruibles; el backup lean baja a 76 MB | Respaldar todo (1 GB/día), sólo unified (perder historial de caché) |
| ADR-008 | 2026-12-17 | Sesión del panel en cookie firmada HMAC-SHA256 (`configure_session`), login por formulario, CSRF por `Origin` y CORS sólo en plano de datos | F18: evitar token crudo en cookie/localStorage, cerrar bypass de `/` y `/index.html`, aislar `/api/*` | JWT con estado en DB, cookie con token crudo, magic link (queda en F11) |

---

## 📅 Hitos (Milestones)

| Hito | Target Date | Criterio | Estado |
|------|-------------|----------|--------|
| **M1: Repo GitHub-Safe** | 2026-12-12 | F01 Done (secrets rotados, historia limpia, lockfile, gitleaks 0) | ✅ (2026-12-10) |
| **M2: Addon Dockerizado + Hardened** | 2026-12-15 | F02+F04 Done (build, scan, security tests pass) | ✅ (2026-12-12) |
| **M3: Config Server-Side** | 2026-12-20 | F03 Done (configId, encrypt, legacy, revoke, tests) | ✅ (2026-12-11) |
| **M4: CI/CD Completo** | 2026-12-22 | F05+F06 Done (pipeline verde, contract tests, sbom, sign) | 🟡 (F05+F06 done; falta 1er run + cosign) |
| **M5: Fase A Completa** | 2026-12-23 | **Todos M1-M4 + Quality Gates A1-A10 Pass** | ⬜ |
| **M6: Addon 24/7 (Tailscale)** | 2027-01-05 | F07 Done (HTTPS válido, TV instala, monitoring) | 🔀 Se cumple al migrar a Oracle con Tailscale Funnel |
| **M7: Backups + Monitoring** | 2027-01-10 | F09+F10 Done (restore probado, alertas funcionando) | 🟡 (F09+F10 código/docs OK; falta cuenta externa y B2) |
| **M8: Fase B Completa** | 2027-01-12 | **M5+M6+M7 + Quality Gates B1-B5 Pass** | ⬜ |
| **M9: GA v1.0.0** | 2027-02-15 | **Fase C completa + Quality Gates C1-C7 Pass** | ⬜ |

---

## 🔄 Retrospectiva Semanal (Template)

### Semana del [FECHA]

**¿Qué fue bien?**
- 

**¿Qué se puede mejorar?**
- 

**¿Qué empezamos/hacemos distinto la próxima semana?**
- 

**Action Items:**
- [ ] 
- [ ] 

---

## 📋 Checklist Diario (End of Day)

- [ ] Actualizar `07-EXECUTION-TRACKER.md` (log diario, blockers, métricas)
- [ ] Commits pushed a feature branch
- [ ] CI verde en feature branch (o documentado por qué no)
- [ ] Tests nuevos escritos para código nuevo
- [ ] Documentación actualizada (`docs/` + `CHANGELOG.md`)
- [ ] Próximo paso claro para mañana (escrito en tracker)
- [ ] Blockers comunicados (si aplica)

---

## 🔗 Referencias Rápidas

| Documento | Link |
|-----------|------|
| Estado del proyecto | `docs/00-ESTADO-PROYECTO.md` |
| Roadmap único | `docs/00-Roadmap.md` |
| Índice Planificación | `docs/planning/00-INDICE-PLANIFICACION.md` |
| Limpieza Seguridad | `docs/planning/01-LIMPIEZA-SEGURIDAD-GITHUB.md` |
| Anexo Despliegue | `docs/planning/02-ANEXO-DESPLIEGUE.md` |
| Feature Breakdown | `docs/planning/03-FEATURE-BREAKDOWN.md` |
| Test Strategy | `docs/planning/04-TEST-STRATEGY.md` |
| CI/CD Pipeline | `docs/planning/05-CI-CD-PIPELINE.md` |
| Quality Gates | `docs/planning/06-QUALITY-GATES.md` |
| Auditoría Técnica | `docs/archive/09-Auditoria.md` |
| Auditoría 2026-11-19 | `docs/archive/10-Auditoria-2026-11-19.md` |
| Guía Operativa | `docs/08-Guia-Server.md` |
| Migración Oracle Cloud | `docs/11-Guia-Oracle-Cloud.md` |
| Monitoreo externo | `docs/12-Monitoreo-Externo.md` |
| Runbooks | `docs/runbooks/` |