# Servicios

> Inventario de lo que corre hoy. Para el estado y pendientes, ver
> [`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md).
> Topología y dependencias: [`02-Arquitectura.md`](02-Arquitectura.md).

## Gestión e infraestructura

| Servicio | Función | Puerto | Estado |
|----------|---------|--------|--------|
| **Portainer** | Gestión de contenedores | 9000 (solo localhost) | ✅ |
| **Homepage** | Dashboard de servicios | 3000 (solo localhost) | ✅ |
| **Caddy** | Reverse proxy y frontend parcheado | 8080 | ✅ |
| **Watchtower** | Actualización automática de imágenes | — | ✅ |
| **Cloudflare Tunnel** | Exposición a Internet sin abrir puertos | — | ⏸️ No configurado (se usa Oracle + Funnel) |
| **DNS opcional** | Resuelve `homeserver` en la LAN | 53/udp | ⚙️ Opcional (`compose/dns.yml`) |

## Multimedia / streams

| Servicio | Función | Puerto | Estado |
|----------|---------|--------|--------|
| **Comet** | Agregador de torrents con debrid + PostgreSQL | 3336 | ✅ |
| **MediaFusion** | Streams + catálogos + worker | 3337 | ✅ |
| **AIOStreams** | Agregador universal self-hosted | 3338 | ✅ |
| **trakt-sync** | Marca visto/califica en Trakt | 3333 | ✅ |
| **trakt-catalog** | Catálogos Trakt (build propio) | 3335 | ✅ |
| **AIOMetadata** | Metadata multi-fuente en español | 3232 | ✅ |

## Addon propio

| Servicio | Función | Puerto | Estado |
|----------|---------|--------|--------|
| **stremio-unified** | Addon todo-en-uno: catálogos, meta, streams y acciones | 3334 HTTP / 3443 HTTPS | ✅ |

## Bases de datos y cachés

| Contenedor | Imagen | Para qué |
|------------|--------|----------|
| `unified-db` | PostgreSQL 17 | Configs cifradas (`user_configs`) |
| `comet-db` | PostgreSQL 17 | Comet persistente |
| `mediafusion-db` | PostgreSQL | MediaFusion |
| `redis` | Redis | Caché del addon y metadata |

## Monitoreo

| Servicio | Función | Puerto | Estado |
|----------|---------|--------|--------|
| **Uptime Kuma** | Monitor interno | 3001 | ✅ |
| **Healthchecks.io** | Check externo + dead man's switch | — | 🟡 Código listo, falta cuenta |
| **Prometheus `/metrics`** | Métricas del addon | 3334 | 🟡 Código listo, falta Grafana |

## Puertos de la LAN

| Puerto | Servicio | Notas |
|--------|----------|-------|
| 3232 | AIOMetadata | portproxy |
| 3333 | trakt-sync | portproxy |
| 3334 | stremio-unified | portproxy |
| 3335 | trakt-catalog | portproxy |
| 3336 | Comet | portproxy |
| 3337 | MediaFusion | portproxy |
| 3338 | AIOStreams | portproxy |
| 3443 | stremio-unified HTTPS | certificado local (vence 22/12) |
| 8080 | Caddy | portproxy |
