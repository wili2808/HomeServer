# 02 — Roadmap Despliegue Profesional (Stremio Addon 24/7)

> **Objetivo:** Llevar `stremio-unified` de "funciona en mi LAN" a **addon publicable, operable 24/7, observable y seguro**.
> Basado en `docs/09-Auditoria.md` (Plan 90 días, Fases A-D) y `docs/10-Auditoria-2026-11-19.md` (Bloques 1-7 completados).

---

## 🎯 Meta Final (Definición de "Listo para Producción")

| Pilar | Criterio |
|-------|----------|
| **Seguridad** | Config server-side (`configId` cifrado), HMAC en actions, `/configure` protegido, SSRF mitigado, CSP + Helmet |
| **Operación** | Dockerizado + healthchecks + logging rotado + límites recursos + restart policy + backups probados |
| **Observabilidad** | Métricas Prometheus, logs JSON, health endpoints (live/ready), alertas Uptime Kuma/Healthchecks.io |
| **Despliegue** | CI/CD automatizado (GHCR), imágenes pineadas, deploy blue/green o rolling, rollback < 5 min |
| **Stremio-ready** | HTTPS válido (Tailscale/Cloudflare), `stremio://` instala en TV/PC sin warnings, multi-dispositivo |
| **Documentación** | Runbook incidentes, API docs, arquitectura actualizada, troubleshooting guide |

---

## 🗓️ Fases (Adaptadas de Auditoría)

### **FASE A — "Sanear" (Semanas 1-2) — BLOQUEANTE PARA PROD**

| # | Entregable | Docs Relacionados | Done |
|---|------------|-------------------|------|
| A1 | Rotación secretos + limpieza historial Git | `01-LIMPIEZA-SEGURIDAD-GITHUB.md` | ☐ |
| A2 | Dockerizar addon unificado (compose/unified.yml ya existe) | `03-FEATURE-BREAKDOWN.md#feat-dockerize` | ☐ |
| A3 | Config server-side: `configId` aleatorio + AES-256-GCM en BD/Redis | `03-FEATURE-BREAKDOWN.md#feat-config-server` | ☐ |
| A4 | Rutas `/c/:configId/...` + migración legacy 30 días | `03-FEATURE-BREAKDOWN.md#feat-config-server` | ☐ |
| A5 | HMAC-SHA256 en `/trakt-action` + expiración 10 min (código listo, falta deploy) | `03-FEATURE-BREAKDOWN.md#feat-security-hardening` | ☐ |
| A6 | Proteger `/configure` con `CONFIGURE_TOKEN` (header/cookie HttpOnly) | `03-FEATURE-BREAKDOWN.md#feat-security-hardening` | ☐ |
| A7 | CI/CD básico: lint + test + build + Trivy + push GHCR | `05-CI-CD-PIPELINE.md` | ☐ |
| A8 | Tests de contrato Trakt/TMDB + smoke routes | `04-TEST-STRATEGY.md` | ☐ |

**Salida Fase A:** Addon reproducible, seguro en LAN, imagen en GHCR, listo para túnel.

---

### **FASE B — "Publicar Privado" (Semanas 3-4)**

| # | Entregable | Opción Recomendada | Done |
|---|------------|-------------------|------|
| B1 | **Tailscale Serve** (0 €, privado, TLS válido) — deploy en host actual | `tailscale serve --https=443 http://localhost:3334` | ☐ |
| B2 | HTTPS gestionado automático (Let's Encrypt via Tailscale) | Habilitar "HTTPS Certificates" en admin Tailscale | ☐ |
| B3 | `/configure` accesible solo en tailnet (Cloudflare Access opcional) | Tailscale ACLs o Cloudflare Access | ☐ |
| B4 | Rate limit + WAF básico en edge (Tailscale no tiene, añadir Caddy si hace falta) | Caddy con rate_limit si se usa Cloudflare Tunnel | ☐ |
| B5 | Backups automatizados (pg_dump + redis dump + .env cifrado → restic/B2) | `docs/04-Backups.md` + scripts | ☐ |
| B6 | Uptime Kuma externo (Healthchecks.io / UptimeRobot) + alerta Telegram | Monitor `/health/ready` cada 60s | ☐ |
| B7 | Documentar runbook: "Addon caído", "Cert expirado", "Trakt rate limit" | `docs/runbooks/` | ☐ |

**Salida Fase B:** Stremio en TV/PC usando addon 24/7 **sin PC prendida** (si VPS) o con PC en tailnet.

> **Decisión clave:** Si la TV **no** soporta app Tailscale → saltar a **Opción B (Cloudflare Tunnel + dominio)**.

---

### **FASE C — "Producto" (Semanas 5-8)**

| # | Entregable | Detalle | Done |
|---|------------|---------|------|
| C1 | Panel configuración con login (magic link o Cloudflare Access) | Next.js/React o HTMX + Go, auth delegada | ☐ |
| C2 | Multi-dispositivo: un `configId` por dispositivo, revocación individual | Tabla `device_configs` en PostgreSQL | ☐ |
| C3 | Métricas Prometheus (`/metrics`) + Grafana Cloud (gratis) | `prom-client`, dashboards: latencia, errors, cache hit ratio | ☐ |
| C4 | Trazas distribuidas (OpenTelemetry → Grafana Tempo / Jaeger) | Spans: `/stream`, `/meta`, `/catalog`, Trakt/TMDB calls | ☐ |
| C5 | CI/CD completo: dependabot/renovate, SBOM (syft), cosign signing | `.github/dependabot.yml`, `syft`, `cosign` | ☐ |
| C6 | Documentación API (OpenAPI/Swagger) + runbook incidentes | `docs/api/`, `docs/runbooks/` | ☐ |
| C7 | Tests de carga (k6) + chaos engineering básico (Litmus/Gremlin) | Target: p99 < 2s en `/stream`, 100 RPS | ☐ |

**Salida Fase C:** Addon listo para compartir con familia/amigos de forma controlada.

---

### **FASE D — "Escala" (Semanas 9-12, Opcional)**

| # | Entregable | Trigger | Done |
|---|------------|---------|------|
| D1 | Multi-usuario real: cuotas, aislamiento caché, límites por token | Si se comparte fuera del círculo cercano | ☐ |
| D2 | Migrar catálogos/metadata a servicio propio (Postgres + colas BullMQ) | Si Trakt/TMDB rate limits son bottleneck | ☐ |
| D3 | Evaluar sustituir AIOStreams por agregación propia | Si AIOStreams público cambia términos | ☐ |
| D4 | Kubernetes (k3s) o Nomad para orchestration | Si > 3 VPS o necesidad HA | ☐ |

---

## 🌐 Opciones de Publicación (Decidir en Fase B)

| Opción | Coste | Privacidad | TV sin apps | PC local 24/7 | Esfuerzo | Recomendación |
|--------|-------|------------|-------------|---------------|----------|---------------|
| **A. Tailscale Serve** | 0 € | 🟢 Total (tailnet) | 🔴 Requiere app | Sí | Bajo | **Inicio inmediato** |
| **B. Cloudflare Tunnel + dominio** | ~10 €/año | 🟡 CF ve metadata | 🟢 Nativo | Sí | Medio | Cuando quieras dominio propio |
| **C. VPS 24/7 (Oracle Free ARM)** | 0 € | 🟢/🟡 | 🟢 Nativo | **No** | Medio-Alto | **Independencia total** |
| **D. VPS Hetzner/Contabo** | 4-5 €/mes | 🟢/🟡 | 🟢 Nativo | **No** | Medio | Si Oracle sin capacidad |

### Arquitectura Objetivo por Opción

#### Opción A: Tailscale (Host Actual → Tailnet)
```
TV/PC (Tailscale app) ──► https://host.tailnet.ts.net ──► stremio-unified:3334 (Docker)
                                                              │
                                          ┌───────────────────┼───────────────────┐
                                          ▼                   ▼                   ▼
                                    Comet:8000          MediaFusion:8000      AIOStreams:3000
                                          │                   │                   │
                                    Postgres             Postgres+Redis         SQLite/FS
```

#### Opción C: VPS Oracle Free (Producción Real)
```
Internet ──► Cloudflare (DNS only) ──► VPS (Oracle ARM)
                                                │
                                          Caddy:80/443 (TLS)
                                                │
                                          stremio-unified:3334
                                                │
                        ┌───────────────────────┼───────────────────────┐
                        ▼                       ▼                       ▼
                  Postgres:5432            Redis:6379              AIOStreams:3000
                        │                                               │
                        └──────────────┬──────────────────────────────┘
                                       ▼
                              (Opcional) Comet/MediaFusion en casa
                              vía Tailscale/Cloudflare Tunnel
```

**Compose Producción Mínimo (VPS):**
```yaml
# docker-compose.prod.yml
services:
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on: [unified]

  unified:
    image: ghcr.io/<usuario>/homeserver-unified:${TAG:-latest}
    restart: unless-stopped
    env_file: .env
    expose: ["3334"]
    depends_on:
      postgres: {condition: service_healthy}
      redis: {condition: service_healthy}
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3334/health/live"]
      interval: 30s; timeout: 5s; retries: 3; start_period: 20s
    logging:
      driver: json-file
      options: {max-size: "10m", max-file: "3"}
    deploy:
      resources:
        limits: {memory: 512M, cpus: "1.5"}
        reservations: {memory: 128M}

  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: unified
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: unified
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U unified"]
      interval: 10s; retries: 5

  redis:
    image: redis:8-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    volumes: [redisdata:/data]
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s; retries: 5

volumes:
  pgdata:
  redisdata:
  caddy_data:
  caddy_config:
```

**Caddyfile:**
```caddy
stremio.tudominio.com {
    encode zstd gzip
    reverse_proxy unified:3334
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
        -Server
    }
    # Rate limit básico (opcional)
    # rate_limit {
    #     zone unified 10r/s
    # }
}
```

---

## 📦 Checklist Go-Live (Producción Pública)

| ✅ Hecho (Código) | ⏳ Pendiente (Deploy/Config) | 🔴 Bloqueante |
|-------------------|-----------------------------|---------------|
| HMAC actions + expiración | Claves rotadas + historial limpio | **SEC-03: Secretos en Git** |
| `trust proxy` + `PUBLIC_URL` | Config server-side (`configId` cifrado) | **SEC-01: Secretos en URL** |
| Healthchecks (live/ready) | `/configure` protegido | **SEC-05: Endpoints públicos** |
| Rate limit + body limit | Allowlist backends (no SSRF) | **SEC-04: SSRF** |
| Helmet + CSP + compression | HTTPS válido + HSTS | |
| Cache TTL + LRU + hash config | Backups cifrados + restore probado | |
| Dockerfile Node 22 non-root | Monitorización + alertas | |
| Compose hardening (mem, cpu, pids) | Imágenes pineadas + Watchtower selectivo | |
| CI: lint, test, Trivy, build | Documentación/runbook actualizada | |
| SBOM + cosign signing | Revisión ToS Real-Debrid / uso privado | |

---

## 🔗 Dependencias entre Fases

```mermaid
graph TD
    A1[Rotar secretos] --> A2[Dockerizar addon]
    A1 --> A3[Config server-side]
    A2 --> A7[CI/CD básico]
    A3 --> A4[Rutas /c/:id]
    A4 --> A5[HMAC actions]
    A5 --> A6[Proteger /configure]
    A7 --> B1[Tailscale/Cloudflare]
    B1 --> B5[Backups auto]
    B5 --> C1[Panel config login]
    C1 --> C2[Multi-dispositivo]
    C2 --> C3[Métricas Prometheus]
    C3 --> C5[CI/CD completo]
```

---

## 📋 Estimación de Esfuerzo Total

| Fase | Semanas | Horas Estimadas | Complejidad |
|------|---------|-----------------|-------------|
| **A - Sanear** | 2 | 40-50 h | Alta (seguridad, cripto, migración) |
| **B - Publicar Privado** | 2 | 20-30 h | Media (Tailscale/Cloudflare, backups) |
| **C - Producto** | 4 | 60-80 h | Alta (panel, métricas, multi-dispositivo) |
| **D - Escala** | 4 | 40-60 h | Muy Alta (K8s, multi-usuario, colas) |
| **Total Mínimo (A+B)** | **4** | **60-80 h** | **Crítico para producción** |
| **Total Completo (A+B+C)** | **8** | **120-160 h** | **Producto compartible** |

---

## 🎯 Próximo Hito Inmediato (Esta Semana)

> **Completar Fase A1-A2** (Limpieza GitHub + Dockerizar addon)
> - Permite push a GitHub público
> - Permite CI/CD real
> - Base para todo lo demás

---

## 🔗 Referencias

- `docs/09-Auditoria.md` — Secciones 8, 9, 10, 11 (Plan 90 días, Opciones nube, Checklist go-live)
- `docs/10-Auditoria-2026-11-19.md` — Bloques 1-7 implementados, Fase 2 completada, Fase 3 pendiente
- `docs/06-Progreso.md` — Sesiones 13-15: HTTPS local, TV confirmada, auditoría
- `docs/08-Guia-Server.md` — Guía operativa actual (actualizar post-Fase A)