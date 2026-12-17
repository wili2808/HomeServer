# Instalación

> Para el estado del proyecto y qué falta, ver [`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md).
> Para operación diaria y troubleshooting, ver [`08-Guia-Server.md`](08-Guia-Server.md).

## Requisitos

- **Windows 11 + WSL2 (Ubuntu 24.04)** o Linux
- **Docker Engine** (v24.0+)
- **Docker Compose** (v2.24+; `compose/vps.yml` usa `!override` / `!reset`)
- **Git**
- **Node 20+** solo para correr los tests del addon fuera de Docker

## Pasos

1. Clonar el repositorio:
   ```bash
   git clone git@github.com:wili2808/HomeServer.git
   cd HomeServer
   ```

2. Crear los archivos de entorno:
   ```bash
   cp .env.example .env
   cp .env.unified.example .env.unified
   cp .env.backup.example .env.backup   # opcional: backups remotos
   cp .env compose/.env                 # Compose lee su .env desde compose/
   ```
   Editar `.env` con Real-Debrid, TMDB, Trakt y contraseñas de bases de datos.
   Editar `.env.unified` con Trakt, TMDB, `ACTION_SECRET`, `CONFIGURE_TOKEN`,
   `SESSION_SECRET` y `CONFIG_ENCRYPTION_KEY`.

3. Crear la red y los volúmenes externos:
   ```bash
   docker network create homeserver
   docker volume create homeserver_comet-db-data
   docker volume create homeserver_mediafusion-db-data
   ```

4. Iniciar el stack:
   ```bash
   docker compose -f compose/docker-compose.yml up -d --build
   ```

5. Verificar:
   ```bash
   docker compose -f compose/docker-compose.yml ps
   curl http://localhost:3334/health/live
   curl http://localhost:3334/health/ready
   ```

## Acceso a los servicios

| Servicio | URL local | Notas |
|----------|-----------|-------|
| Addon unificado | http://localhost:3334 | HTTP en LAN; HTTPS en `:3443` |
| Panel `/configure` | http://localhost:3334/configure | Requiere `CONFIGURE_TOKEN` (login con formulario) |
| Portainer | http://localhost:9000 | Solo localhost |
| Homepage | http://localhost:3000 | Solo localhost |
| Uptime Kuma | http://localhost:3001 | Solo localhost |
| Comet | http://localhost:3336 | Streams |
| MediaFusion | http://localhost:3337 | Streams + catálogos |
| AIOStreams | http://localhost:3338 | Agregador |
| AIOMetadata | http://localhost:3232 | Metadata |

> En Windows, la LAN/TV necesita `portproxy`; lo configura `start-homeserver.bat`
> o `scripts/auto-portproxy.ps1` (como administrador).

## HTTPS local (solo mientras dure el certificado)

`scripts/setup-local-https.ps1` descarga el certificado de `local-ip.co` y habilita
`:3443`. **Ese certificado vence el 2026-12-22 y no es renovable**; la alternativa
es migrar a Oracle + Tailscale Funnel ([`11-Guia-Oracle-Cloud.md`](11-Guia-Oracle-Cloud.md)).
