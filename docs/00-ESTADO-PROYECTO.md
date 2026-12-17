# 00 — Estado del Proyecto y Próximos Pasos

> **Última revisión:** 2026-12-17 · **HEAD:** `423209f` (`master`, F18 mergeada y pusheada)
> **Este documento es la fuente de verdad del estado.** Si algo no coincide con otro doc,
> vale esto (y se corrige el otro doc).

---

## 1. Estado en una frase

El addon `stremio-unified` está **funcional, dockerizado y endurecido**, con catálogos,
metadata, streams, config server-side y tests. Corre **solo en la LAN**. Lo que falta para
"producción 24/7" no es código nuevo: es **migrar el TLS antes del 22/12**, desbloquear el
CI de GitHub y terminar la configuración externa (backups remotos, Healthchecks, Grafana).

---

## 2. Semáforo general

| Área | Estado | Evidencia |
|------|--------|-----------|
| Funcionalidad del addon | 🟢 | Catálogos, `/meta`, `/stream`, acciones Trakt, `/configure` y `/api/config` operativos |
| Seguridad | 🟢 (LAN) / 🟡 (Internet) | `configId` + AES-256-GCM, HMAC en acciones, SSRF, rate limit, CSP, `/configure` con token |
| Operación | 🟢 | Docker, healthchecks, límites, logs rotados, backups, heartbeat, runbooks |
| Resiliencia | 🟢 | Circuit breaker, timeouts por proveedor, techo de 8 s en `/stream`, caché con SWR |
| Calidad | 🟡 | 231 tests (227 pass / 4 skipped), lint limpio, cobertura **72,81 %** (target 80 %) |
| CI/CD | 🟡 | Workflow completo, pero **GitHub Actions bloqueado por billing** |
| Despliegue | 🟡 | Solo LAN; guía Oracle + `compose/vps.yml` listos; ARM64 verificado |
| Documentación | 🟢 | Planning, runbooks, OpenAPI, guías y esta consolidación |

**Leyenda:** 🟢 listo · 🟡 parcial o bloqueado · 🔴 pendiente crítico.

---

## 3. Qué está implementado

### 3.1 Addon (`stremio-unified`, `:3334` / HTTPS `:3443`)

- Manifiesto estable `com.homeserver.stremio` con recursos `catalog`, `meta` y `stream`.
- **Catálogos** desde Trakt: watchlist, recommendations, trending, popular, watched movies/series.
- **Metadata** en español con TMDB, posters RPDB, arte/logos Fanart.tv y checkmarks por episodio.
- **Streams** con proxy a AIOStreams + Comet + MediaFusion, dedupe por `infoHash:fileIdx`,
  timeouts por proveedor y fallback.
- **Acciones Trakt** firmadas con HMAC-SHA256 (TTL 7 días).
- **Config server-side**: `configId` de 128 bits, cifrado AES-256-GCM en PostgreSQL,
  caché de lectura e invalidación; rutas `/c/:configId/...` y legacy con `Deprecation`.
- **Panel `/configure`**: login por formulario con `CONFIGURE_TOKEN` + cookie de sesión firmada (F18), OAuth Trakt (Device Code + PKCE) y guardado vía API.
- **Métricas** `/metrics` protegidas con `METRICS_TOKEN`.

### 3.2 Infraestructura

- Docker Engine en WSL2 + red compartida `homeserver`.
- Stacks: `infrastructure.yml`, `media.yml`, `metadata.yml`, `monitoring.yml`,
  `unified.yml`, `development.yml` y `vps.yml` (stack mínimo para Oracle).
- Servicios: Portainer, Caddy, Homepage, Uptime Kuma, Watchtower, Comet, MediaFusion,
  AIOStreams, AIOMetadata, `comet-db`, `unified-db` y Redis.
- `compose/dns.yml` opcional (resuelve `homeserver`); **no** se levanta por defecto.

### 3.3 Seguridad

- Secretos fuera del repositorio; `gitleaks` sin hallazgos tras la limpieza de historial.
- `CONFIGURE_TOKEN` con login por formulario/header; cookie de sesión firmada HMAC-SHA256 (`HttpOnly`, `SameSite=Lax`, `Secure` en HTTPS, TTL 2 h configurable) sin guardar el token crudo; rate limit estricto de login.
- `Origin` validado en mutaciones `/api/*` (CSRF); CORS abierto sólo para el plano de datos (`/manifest.json`, `/c/:configId/...`); `/`, `/index.html`, `/configure` y `/api/*` protegidos.
- SSRF mitigado: las URLs de backends solo se aceptan con `ALLOW_BACKEND_OVERRIDE=true`.
- Helmet + CSP, body limit 256 kb, errores 500 genéricos, JSON inválido 400 / payload 413.
- Rotación de `CONFIG_ENCRYPTION_KEY` sin cambiar `configId` (`rotate-config-key.js`).

### 3.4 Operación y observabilidad

- `backup.sh` / `restore.sh` / `verify-backup.sh` + wrappers `.ps1`: PostgreSQL, Redis,
  volúmenes, `.env*`, `configs/` y certs; checksum, cifrado `age`, retención, restic y Telegram.
- Heartbeat externo a Healthchecks.io cada 5 min.
- Runbooks: addon-down, high-latency, trakt-rate-limit, cert-expiry, backup-restore,
  config-revocation, secret-rotation.
- OpenAPI 3.0 en `docs/api/openapi.yaml`.

### 3.5 Calidad y CI

- **231 tests** (227 passed, 4 skipped) en 31 suites (30 ejecutadas); **lint limpio**.
- Cobertura medida el 2026-12-17: **72,81 % líneas**, 60,10 % ramas (incluye F18).
- 62 contract tests sin red (Trakt, TMDB, RPDB, Fanart) + 4 de integración opcionales.
- `ci.yml` con gitleaks, lint, tests+cobertura, audit, build, Trivy, SBOM y push a GHCR;
  Dependabot semanal. **Bloqueado por billing de GitHub, no por el workflow.**
- Scripts k6 (`smoke`, `catalog`, `meta`, `stream`, `mixed`) listos; smoke local OK.

---

## 4. Qué falta (backlog ordenado)

### P0 — Bloqueantes (antes del 2026-12-22)

- [ ] **Resolver el TLS**: el certificado `*.my.local-ip.co` **vence el 22/12 y no es renovable**.
      Opciones: migrar a Oracle + Tailscale Funnel (recomendado, `docs/11-Guia-Oracle-Cloud.md`)
      o publicar con Caddy + `sslip.io`.
- [ ] **Desbloquear GitHub Actions** (billing) para validar el primer run real y publicar en GHCR.
- [ ] **Verificar cuenta Oracle** (tarjeta) y capacidad ARM en la región elegida.

### P1 — Cerrar Fase A/B (operación real)

- [ ] Configurar el ping real de **Healthchecks.io** y las alertas de Telegram.
- [ ] Configurar **backup remoto** (`age` + restic/B2) y probar un restore completo.
- [ ] Crear la cuenta **Grafana Cloud**, generar `METRICS_TOKEN` y montar dashboards/alertas.
- [ ] Activar **Branch Protection** en `master` (CI + review).
- [ ] Ejecutar `mixed-load` con VUs=10 contra la VPS y comparar con la PC.
- [ ] Repetir el build ARM64 en la VPS y validar `/health/live` y `/health/ready`.

### P2 — Fase C / producto

- [x] ~~**F18 — `config-panel-session-auth`**: login del panel con sesión firmada, CSRF/CORS y front de login.~~ (2026-12-17)
- [ ] **F11 — `config-panel-auth` extendido**: magic link, owner binding y multiusuario (el login básico del panel ya está en F18).
- [ ] **F12 — `multi-device-config`**: un `configId` por dispositivo, listado y revocación individual.
- [ ] **F14 — `observability-tracing`**: OpenTelemetry → Tempo (deferida por costo/beneficio).
- [ ] **F15 — `advanced-ci-cd`**: SBOM, cosign, release automation (requiere CI desbloqueado).
- [ ] Subir cobertura de **72,81 % → ≥ 80 %**.
- [ ] Decidir si el **DNS opcional** se integra al arranque o se elimina.

### P3 — Ideas / deuda técnica

- [ ] Perfiles multi-debrid y failover de agregadores (idea de `archive/09-Auditoria.md`).
- [ ] Subtítulos y catálogos de búsqueda en el manifiesto.
- [ ] Revisar `docs/archive/09-Auditoria.md` y `docs/archive/10-Auditoria-2026-11-19.md` solo como histórico.

---

## 5. Blockers activos

| # | Blocker | Impacto | Acción |
|---|---------|---------|--------|
| 1 | Cert `local-ip.co` vence 2026-12-22 y no se renueva | La TV pierde HTTPS y no instala `stremio://` | Migrar a Oracle + Tailscale Funnel o Caddy + `sslip.io` |
| 2 | GitHub Actions bloqueado por billing | No hay CI verde ni imagen en GHCR | Regularizar billing o usar `scripts/ci-local.ps1` mientras tanto |
| 3 | Falta tarjeta/capacidad para Oracle | No se puede migrar a 24/7 | Verificar cuenta y reintentar la instancia ARM |

---

## 6. Próximos pasos recomendados (en orden)

1. **Hoy:** decidir la ruta TLS y reservar 2–4 h para ejecutarla antes del 22/12.
2. **En paralelo:** configurar Healthchecks.io, backup remoto y Grafana Cloud (no requieren CI).
3. **Cuando GitHub esté desbloqueado:** CI verde → Branch Protection → imagen GHCR → cosign.
4. **Migrar a Oracle** siguiendo `docs/11-Guia-Oracle-Cloud.md` y restaurar el backup.
5. **Correr carga** (`mixed-load`) y verificar SLO en la VPS.
6. **Recién después:** F11 extendido (magic link/owner) y F12 (multi-dispositivo).

---

## 7. Inventario de features (F01–F18)

| ID | Feature | Estado | Nota |
|----|---------|--------|------|
| F01 | security-github-cleanup | ✅ DONE | Historial limpio, gitleaks 0 |
| F02 | dockerize-unified-addon | ✅ DONE | Contenedor healthy, HTTP+HTTPS |
| F03 | config-server-side | ✅ DONE | `configId` + AES-256-GCM |
| F04 | security-hardening | ✅ DONE | HMAC, SSRF, rate limit, CSP |
| F05 | ci-cd-pipeline | ✅ DONE (código) | Primer run bloqueado por billing |
| F06 | contract-tests | ✅ DONE | 62 tests sin red |
| F07 | tailscale-deploy | 🔀 Cubierta por Oracle | Tailscale Funnel en la guía |
| F08 | cloudflare-tunnel | 🔀 No se ejecuta | Solo si hay dominio propio |
| F09 | automated-backups | ✅ DONE | Falta configurar destino remoto |
| F10 | external-monitoring | ✅ DONE | Falta cuenta Healthchecks real |
| F11 | config-panel-auth | 🟡 Parcial | F18 cubre login con token + sesión; falta magic link/owner |
| F12 | multi-device-config | ⬜ No iniciada | Post-migración |
| F13 | observability-metrics | 🟡 Código OK | Falta Grafana Cloud |
| F14 | observability-tracing | ⏸️ Deferida | Costo/beneficio |
| F15 | advanced-ci-cd | ⏸️ Deferida | Requiere CI desbloqueado |
| F16 | load-testing | 🟡 Scripts OK | Falta carga real en VPS |
| F17 | runbooks-docs | ✅ DONE | 7 runbooks + OpenAPI |
| F18 | config-panel-session-auth | ✅ DONE | Login formulario, cookie firmada, CSRF/CORS, 20 tests nuevos |

---

## 8. Mapa de documentación (qué leer y cuándo)

| Documento | Tipo | Para qué |
|-----------|------|----------|
| **`docs/00-ESTADO-PROYECTO.md`** | **Vivo** | **Estado actual, backlog y próximos pasos** |
| `docs/00-Roadmap.md` | Vivo | **Único roadmap de producto** (fases 1–7) |
| `docs/README.md` | Vivo | Índice de toda la documentación |
| `docs/01-Instalacion.md` | Vivo | Instalación desde cero |
| `docs/02-Arquitectura.md` | Vivo | Topología, config server-side, puertos |
| `docs/03-Servicios.md` | Vivo | Inventario de servicios y puertos |
| `docs/04-Backups.md` | Vivo | Backup y restore |
| `docs/05-Seguridad.md` | Vivo | Postura de seguridad actual |
| `docs/08-Guia-Server.md` | Vivo | Guía operativa y troubleshooting |
| `docs/11-Guia-Oracle-Cloud.md` | Vivo | Migración a VPS |
| `docs/12-Monitoreo-Externo.md` | Vivo | Healthchecks, SLO/SLI |
| `docs/13-Metricas-Prometheus.md` | Vivo | Scrape, PromQL y alertas |
| `docs/runbooks/` | Vivo | Incidentes paso a paso |
| `docs/api/openapi.yaml` | Vivo | Contrato HTTP |
| `docs/planning/02-ANEXO-DESPLIEGUE.md` | Vivo | Opciones de despliegue y TLS |
| `docs/planning/03-FEATURE-BREAKDOWN.md` | Vivo | Detalle ejecutable por feature |
| `docs/planning/04-TEST-STRATEGY.md` | Vivo | Estrategia de pruebas |
| `docs/planning/05-CI-CD-PIPELINE.md` | Vivo | Pipeline y gates |
| `docs/planning/06-QUALITY-GATES.md` | Vivo | Definition of Done |
| `docs/planning/07-EXECUTION-TRACKER.md` | Vivo | Bitácora de ejecución |
| `docs/archive/06-Progreso.md` | Histórico | Sesiones 1–16 (no reescribir) |
| `docs/archive/07-Desarrollo.md` | Histórico | Plan original del addon |
| `docs/archive/09-Auditoria.md` | Histórico | Auditoría 2026-11-11 |
| `docs/archive/10-Auditoria-2026-11-19.md` | Histórico | Auditoría y bloques 1–7 |
| `docs/archive/README.md` | Histórico | Índice del archivo |

---

## 9. Decisiones clave (resumen de ADR)

- **ADR-001:** config server-side con `configId` + AES-256-GCM (elimina secretos de la URL).
- **ADR-002:** HMAC-SHA256 en acciones Trakt (TTL 7 días por caché de Stremio).
- **ADR-006:** migrar el stack a **Oracle Always Free + Tailscale Funnel** (0 €, TLS automático).
- **ADR-007:** backups diarios **sin** Comet/MediaFusion por defecto (son cachés reconstruibles).
- **ADR-008:** sesión del panel en cookie firmada HMAC-SHA256 (`configure_session`) emitida por login; sin token crudo en navegador, `Origin`/CSRF y CORS sólo en plano de datos (F18).

---

## 10. Reglas para no volver a perderse

1. **Estado:** se actualiza **aquí** y, si hubo trabajo, en `planning/07-EXECUTION-TRACKER.md`.
2. **Rumbo:** solo en `00-Roadmap.md`; el despliegue vive en `planning/02-ANEXO-DESPLIEGUE.md`.
3. **Features:** el detalle ejecutable vive en `planning/03-FEATURE-BREAKDOWN.md`; no duplicar checklists.
4. **Histórico:** `archive/` no se reescribe; solo se consulta o se le añade un banner.
5. **Operación:** todo incidente nuevo debe terminar en un runbook de `docs/runbooks/`.
6. **Cierre de feature:** código + tests + doc actualizada + este estado y el tracker al día.
