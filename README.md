# HomeServer

> Infraestructura multimedia personal basada en Docker, desarrollada sobre Windows 11 + WSL Ubuntu, con el objetivo de autoalojar servicios relacionados con Stremio, Trakt y Real-Debrid.

> **Estado actual y próximos pasos:** [`docs/00-ESTADO-PROYECTO.md`](docs/00-ESTADO-PROYECTO.md).
> Ahí está qué está implementado, qué falta y qué bloquea el avance.

---

## Filosofía

El proyecto sigue principios de **modularidad, portabilidad y documentación**. Cada servicio debe poder instalarse, actualizarse y eliminarse de forma independiente.

Prioridades:
- Simplicidad
- Modularidad
- Portabilidad
- Documentación
- Automatización
- Seguridad

Este proyecto debe poder migrarse a otra PC, Mini PC, Raspberry Pi, VPS o servidor Linux sin modificar la arquitectura.

---

## Stack

| Categoría       | Servicios                                        | Estado |
|-----------------|---------------------------------------------------|--------|
| Infraestructura | Portainer, Caddy                                  | ✅ |
|                 | Cloudflare Tunnel                                 | ⏸️ No configurado (se usa Oracle + Funnel) |
| Multimedia      | Comet, trakt-sync, trakt-catalog (custom build)   | ✅ |
|                 | MediaFusion, AIOMetadata, AIOStreams              | ✅ |
| Addon Stremio   | stremio-unified (custom build)                    | ✅ |
| Dashboard       | Homepage                                          | ✅ |
| Monitorización  | Watchtower, Uptime Kuma                           | ✅ |

---

## Arquitectura prevista

```
Internet (futuro: Cloudflare Tunnel + dominio)
    │
HomeServer (Windows + WSL2)
    │
Docker Engine
    │
├── Infraestructura
│   ├── Portainer       (:9000 — gestión de contenedores)
│   ├── Caddy           (:8080 — reverse proxy, listo para dominio)
│   └── Cloudflare      ⏸️ (sin dominio aún)
│
├── Multimedia
│   ├── Comet           (:3336 — agregador torrents + debrid) ✅
│   ├── MediaFusion     (:3337 — streams + catálogos) ✅
│   ├── AIOStreams      (:3338 — agregador universal) ✅
│   ├── trakt-sync      (:3333 — marca visto en Trakt) ✅
│   └── trakt-catalog   (:3335 — catálogos Trakt) ✅
│
├── Dashboard
│   ├── Homepage        (:3000 — lanzador de servicios)
│   └── stremio-unified (:3334 — addon todo-en-uno, contenedor propio) ✅
│
└── Monitorización
    ├── Watchtower      (actualización automática)
    └── Uptime Kuma     (:3001 — monitor de disponibilidad)
```

---

## Estructura del proyecto

```
HomeServer/
├── compose/                    # Stacks de servicios (Docker Compose)
│   ├── docker-compose.yml      ← Orquestador principal
│   ├── infrastructure.yml      # Portainer, Caddy, Cloudflare
│   ├── media.yml               # Comet, MediaFusion, AIOStreams
│   ├── metadata.yml            # AIOMetadata
│   ├── monitoring.yml          # Watchtower, Uptime Kuma
│   ├── trakt-sync.yml          # Build de .build/trakt-sync
│   ├── catalog.yml             # Build de .build/trakt-catalog
│   ├── unified.yml             # Build de .build/stremio-unified
│   └── development.yml         # Homepage, herramientas dev
├── configs/                    # Configuraciones montadas en contenedores
│   ├── caddy/
│   └── homepage/
├── scripts/                    # Automatización (backup, restore, setup)
│   ├── backup.sh               # backup real (Linux/WSL) + wrapper backup.ps1
│   ├── restore.sh              # restore real (Linux/WSL) + wrapper restore.ps1
│   └── verify-backup.sh        # checksum, descifrado y restore de prueba
├── deploy/systemd/             # service + timer de backup para la VPS
├── data/                       # Datos persistentes (gitignored)
├── backups/                    # Backups de datos (gitignored)
├── media/                      # Punto de montaje multimedia externo
├── assets/                     # Recursos visuales (logos, fondos)
├── docs/                       # Documentación
│   ├── 00-ESTADO-PROYECTO.md   # ← estado actual y próximos pasos
│   ├── 00-Roadmap.md           # único roadmap de producto
│   ├── README.md               # índice de documentación
│   ├── 01-Instalacion.md
│   ├── 02-Arquitectura.md
│   ├── 03-Servicios.md
│   ├── 04-Backups.md
│   ├── 05-Seguridad.md
│   ├── 08-Guia-Server.md
│   ├── 11-Guia-Oracle-Cloud.md
│   ├── 12-Monitoreo-Externo.md
│   ├── 13-Metricas-Prometheus.md
│   ├── planning/              # features, tests, CI, tracker, anexo de despliegue
│   ├── api/openapi.yaml      # endpoints del addon y del panel
│   ├── runbooks/             # 7 procedimientos operativos
│   └── archive/              # bitácora y auditorías históricas
├── tests/load/                 # Scripts k6 (smoke, catalog, meta, stream, mixed)
├── .github/                    # CI/CD (workflows + dependabot)
├── .build/                     # Dockerfiles personalizados (build local)
│   ├── stremio-unified/        #   addon unificado (Node/Express + Dockerfile)
│   └── trakt-catalog/          #   trakt-catalog con catálogos Watched History
├── docker-compose.yml          # Thin wrapper → incluye compose/docker-compose.yml
├── .env.example                # Template de variables de entorno
├── .env.unified.example        # Template del addon unificado
├── .env.backup.example         # Template de backups (age, restic, alertas)
├── .gitignore
├── Makefile                    # Comandos rápidos
└── README.md
```

---

## Inicio rápido

En Windows (WSL2 + Docker Engine):

```powershell
Copy-Item .env.example .env          # editar con tus credenciales
Copy-Item .env compose\.env          # Compose lee su .env desde compose/
Copy-Item .env.unified.example .env.unified   # editar: Trakt, TMDB, ACTION_SECRET
.\start-homeserver.bat               # Docker + build del addon + servicios + portproxy
```

O manualmente:

```bash
docker compose -f compose/docker-compose.yml up -d --build
```

> **Índice de documentación:** [`docs/README.md`](docs/README.md).
> Guía completa (arranque, URLs, tests, troubleshooting): [`docs/08-Guia-Server.md`](docs/08-Guia-Server.md).
> Migración planificada a VPS gratuita: [`docs/11-Guia-Oracle-Cloud.md`](docs/11-Guia-Oracle-Cloud.md).
> Backups y restauración: [`docs/04-Backups.md`](docs/04-Backups.md).
> Monitoreo externo y runbooks: [`docs/12-Monitoreo-Externo.md`](docs/12-Monitoreo-Externo.md).
> Métricas Prometheus: [`docs/13-Metricas-Prometheus.md`](docs/13-Metricas-Prometheus.md).

---

## Comandos

```bash
make up        # levantar servicios
make down      # detener servicios
make logs      # ver logs en tiempo real
make ps        # estado de los servicios
make backup    # respaldar datos
make restore   # restaurar datos
```

Backups (Linux/WSL; en Windows los `.ps1` delegan en WSL):

```bash
./scripts/backup.sh                 # unified + volúmenes + secretos (≈76 MB)
./scripts/backup.sh --all-dbs       # incluye cachés de Comet/MediaFusion (≈1 GB)
./scripts/verify-backup.sh --full   # checksum + restore de prueba
./scripts/restore.sh --latest       # restaurar
```

> Guía completa: [`docs/04-Backups.md`](docs/04-Backups.md).

Addon unificado (build y tests):

```bash
docker compose -f compose/docker-compose.yml build stremio-unified
docker compose -f compose/docker-compose.yml up -d stremio-unified

cd .build/stremio-unified
npm test
npm run lint
```

---

## Roadmap por fases

| Fase | Enfoque | Estado |
|------|---------|--------|
| 1 | Infraestructura: WSL, Docker, red, Portainer | ✅ |
| 2 | Multimedia: Comet, MediaFusion, AIOStreams, AIOMetadata, Trakt | ✅ |
| 3 | Operación: Homepage, Uptime Kuma, backups, métricas | ✅ |
| 4 | Exposición 24/7: Oracle + Tailscale Funnel | 🟡 |
| 5 | Automatización: backups programados y restore verificado | 🟡 |
| 6 | Desarrollo propio: addon unificado + config server-side | 🟡 |
| 7 | Escala: multi-dispositivo, tracing, CI avanzado | ⬜ |

Detalles en [`docs/00-Roadmap.md`](docs/00-Roadmap.md) y opciones de despliegue en
[`docs/planning/02-ANEXO-DESPLIEGUE.md`](docs/planning/02-ANEXO-DESPLIEGUE.md).

---

## Principios de desarrollo

- **Modular**: cada servicio es independiente
- **Reversible**: todo cambio debe poder deshacerse
- **Documentado**: nada que no pueda reproducirse
- **Versionado**: todo pasa por Git

### Reglas de seguridad

Nunca subir al repositorio:
- `.env`
- Claves SSH
- Certificados *.pem, *.key
- API Keys, tokens, credenciales

Todos esos archivos se mantienen únicamente en la máquina local.

---

## Tecnologías

| Capa        | Tecnología                      |
|-------------|---------------------------------|
| SO          | Windows 11 Pro                  |
| Linux       | Ubuntu 24.04 (WSL2)             |
| Contenedores| Docker Engine + Docker Compose  |
| Versionado  | Git + GitHub                    |
| Editor      | Visual Studio Code              |

---

## Estado

🟢 **MVP funcional en LAN.** El addon unificado corre en contenedor con catálogos, metadata,
streams, acciones Trakt y config server-side cifrada. Tiene 211 tests, lint limpio, métricas,
backups y runbooks.

🟡 **Pendiente para producción 24/7:** migrar el TLS antes del 22/12 (Oracle + Tailscale Funnel),
desbloquear el CI de GitHub y cerrar la configuración externa (Healthchecks, B2, Grafana).

Ver [`docs/00-ESTADO-PROYECTO.md`](docs/00-ESTADO-PROYECTO.md) para el detalle y el backlog ordenado.

---

## Notas

- `data/` y `backups/` están en `.gitignore` — no se versionan.
- `media/` es un punto de montaje para almacenamiento externo (NAS, disco USB).
- Los servicios multimedia (AIOStreams, Torrentio, Comet, MediaFusion) pueden requerir configuración adicional según el proveedor.
