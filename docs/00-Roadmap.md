# 00 — Roadmap (único)

> **Estado actual y backlog:** [`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md).
> **Detalle de despliegue:** [`planning/02-ANEXO-DESPLIEGUE.md`](planning/02-ANEXO-DESPLIEGUE.md).
> **Tareas por feature:** [`planning/03-FEATURE-BREAKDOWN.md`](planning/03-FEATURE-BREAKDOWN.md).
>
> Este es el **único roadmap de producto**. El resto de documentos no repite fases:
> describe cómo se ejecuta el trabajo (planning) o cómo se opera el sistema (docs).

**Leyenda:** ✅ hecho · 🟡 parcial · 🔴 bloqueado · ⬜ no iniciado.

---

## Vista general

| Fase | Objetivo | Estado | Entregable clave |
|------|----------|--------|------------------|
| **1. Infraestructura** | Base reproducible | ✅ | WSL2 + Docker + red `homeserver` |
| **2. Multimedia** | Streams y metadata | ✅ | Comet, MediaFusion, AIOStreams, AIOMetadata, Trakt |
| **3. Operación** | Observable y recuperable | ✅ | Backups, heartbeat, métricas, runbooks |
| **4. Exposición** | 24/7 con HTTPS válido | 🟡 | Oracle + Tailscale Funnel |
| **5. Automatización** | Sin intervención manual | 🟡 | Backups programados; falta destino remoto |
| **6. Producto propio** | Addon unificado | 🟡 | Catálogos, meta, streams, config server-side |
| **7. Escala** | Compartir y crecer | ⬜ | Multi-dispositivo, tracing, CI avanzado |

---

## Fase 1 — Infraestructura ✅

- [x] Estructura del proyecto y convenciones
- [x] Docker Engine + Compose en WSL2
- [x] Red compartida `homeserver`
- [x] Portainer, Caddy y Homepage
- [x] Scripts de backup/restore

## Fase 2 — Servicios multimedia ✅

- [x] Comet con PostgreSQL persistente
- [x] MediaFusion + worker
- [x] AIOStreams self-hosted
- [x] trakt-sync + trakt-catalog
- [x] AIOMetadata (metadata en español)

## Fase 3 — Operación ✅

- [x] Homepage y Uptime Kuma
- [x] Watchtower
- [x] Backups con checksum, `age`, restic y verificación
- [x] Heartbeat externo (Healthchecks.io)
- [x] Métricas Prometheus y 7 runbooks

## Fase 4 — Exposición 24/7 🟡

Objetivo: que la TV use el addon **sin depender de la PC** y con TLS válido.

| Track | Cuándo usarlo | Estado |
|-------|---------------|--------|
| **A. LAN + `local-ip.co`** | Mientras dure el certificado (vence 2026-12-22) | ✅ activo |
| **B. Oracle Always Free + Tailscale Funnel** | Recomendado: 0 €, TLS automático, sin dominio | 🟡 guía y `compose/vps.yml` listos |
| **C. Caddy + `sslip.io`** | Sin VPS; sigue dependiendo de la PC | ⬜ alternativa |
| **D. Cloudflare Tunnel + dominio** | Si se compra un dominio propio | ⬜ alternativa |

- [ ] Decidir track (recomendado: B) antes del 22/12.
- [ ] Migrar, restaurar backup y verificar `/health/live` + `/health/ready`.
- [ ] Reinstalar el addon en TV/PC con la URL nueva.

> Detalle de cada opción, diagramas y variables: [`planning/02-ANEXO-DESPLIEGUE.md`](planning/02-ANEXO-DESPLIEGUE.md).

## Fase 5 — Automatización 🟡

- [x] Backups diarios (systemd timer / Task Scheduler)
- [x] Restore con checksum y `--dry-run`
- [x] Rotación de secretos documentada
- [ ] Backup remoto en B2/restic (falta configurar la cuenta)

## Fase 6 — Producto propio 🟡

- [x] Addon unificado (`stremio-unified`): catálogos, meta, streams y acciones
- [x] Config server-side con `configId` cifrado
- [x] Panel `/configure` con OAuth Trakt
- [x] Tests (231), lint y métricas Prometheus
- [x] Login propio del panel con formulario y sesión firmada (F18)
- [ ] Magic link/owner/multiusuario (F11 extendido)
- [ ] Multi-dispositivo (F12)

## Fase 7 — Escala ⬜

- [ ] Observabilidad avanzada (tracing OTel, dashboards Grafana)
- [ ] CI/CD completo con firma de imágenes y releases
- [ ] Multi-usuario y cuotas (solo si se comparte fuera del círculo cercano)
- [ ] Sustituir agregadores externos por agregación propia (evaluar)

---

## Qué hacer ahora

1. **Antes del 2026-12-22:** ejecutar el track de exposición elegido.
2. **En paralelo:** configurar Healthchecks.io, backup remoto y Grafana Cloud.
3. **Cuando GitHub esté desbloqueado:** CI verde → Branch Protection → GHCR → cosign.

El backlog priorizado con criterios de aceptación está en
[`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md#4-qué-falta-backlog-ordenado).
