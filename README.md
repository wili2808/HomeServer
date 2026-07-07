# HomeServer

> Infraestructura multimedia personal basada en Docker, desarrollada sobre Windows 11 + WSL Ubuntu, con el objetivo de autoalojar servicios relacionados con Stremio, Trakt y Real-Debrid.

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
| Infraestructura | Portainer, Caddy, Cloudflare Tunnel               | ✅ |
| Multimedia      | Comet, trakt-sync, trakt-catalog (custom build)   | ✅ |
|                 | MediaFusion, MyTrakt                              | ❌ Bloqueado |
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
│   ├── trakt-sync      (:3333 — marca visto en Trakt) ✅
│   ├── trakt-catalog   (:3335 — catálogos Trakt) ✅
│   ├── MediaFusion     ❌ bloqueado (bug migración Rust)
│   └── MyTrakt         ❌ imagen no disponible
│
├── Dashboard
│   └── Homepage        (:3000 — lanzador de servicios)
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
│   ├── media.yml               # MyTrakt, AIOStreams, Torrentio...
│   ├── monitoring.yml          # Watchtower, Uptime Kuma
│   └── development.yml         # Homepage, herramientas dev
├── configs/                    # Configuraciones montadas en contenedores
│   ├── caddy/
│   └── homepage/
├── scripts/                    # Automatización (backup, restore, setup)
│   ├── backup.ps1
│   └── restore.ps1
├── data/                       # Datos persistentes (gitignored)
├── backups/                    # Backups de datos (gitignored)
├── media/                      # Punto de montaje multimedia externo
├── assets/                     # Recursos visuales (logos, fondos)
├── docs/                       # Documentación
│   ├── 00-Roadmap.md
│   ├── 01-Instalacion.md
│   ├── 02-Arquitectura.md
│   ├── 03-Servicios.md
│   ├── 04-Backups.md
│   └── 05-Seguridad.md
├── .github/                    # GitHub Actions (futuro)
├── .build/                     # Dockerfiles personalizados (build local)
│   └── trakt-catalog/          #   trakt-catalog con catálogos Watched History
├── docker-compose.yml          # Thin wrapper → incluye compose/docker-compose.yml
├── .env.example                # Template de variables de entorno
├── .gitignore
├── Makefile                    # Comandos rápidos
└── README.md
```

---

## Inicio rápido

```bash
cp .env.example .env       # editar con tus credenciales
docker compose up -d       # levanta todos los servicios
```

O por fases:
```bash
docker compose -f compose/docker-compose.yml up -d
```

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

---

## Roadmap por fases

| Fase | Enfoque | Servicios |
|------|---------|-----------|
| 1 | Infraestructura | WSL, Ubuntu, Docker Engine, Git |
| 2 | Administración | Portainer, redes Docker, Homepage |
| 3 | Multimedia | MyTrakt, AIOStreams, Comet, MediaFusion, Torrentio, SubMaker |
| 4 | Integraciones | Trakt, Real-Debrid, Cloudflare Tunnel |
| 5 | Automatización | Watchtower, Uptime Kuma, Backups |
| 6 | Desarrollo propio | Dashboard React, API, addon Stremio |

Detalles en [`docs/00-Roadmap.md`](docs/00-Roadmap.md).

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

🚧 Proyecto en desarrollo — Comet + addons Trakt funcionales. Ver `docs/06-Progreso.md` para bitácora detallada.

---

## Notas

- `data/` y `backups/` están en `.gitignore` — no se versionan.
- `media/` es un punto de montaje para almacenamiento externo (NAS, disco USB).
- Los servicios multimedia (AIOStreams, Torrentio, Comet, MediaFusion) pueden requerir configuración adicional según el proveedor.
