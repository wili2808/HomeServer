# Arquitectura

> Última revisión: 2026-12-13.
> Estado actual: PC con Windows 11 + WSL2. Destino: VPS Oracle Always Free
> (`docs/11-Guia-Oracle-Cloud.md`). Estado y pendientes:
> [`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md).
> ⚠️ El cert `*.my.local-ip.co` de `:3443` vence el 2026-12-22.

## 1. Topología actual (PC)

```text
   TV / PC / celular (Stremio)
              │
              │ HTTPS (cert *.my.local-ip.co)
              ▼
   ┌──────────────────────────┐
   │  Windows 11 + WSL2       │
   │  Docker Engine           │
   │                          │
   │  stremio-unified :3334   │◄──── Caddy / proxy local (opcional)
   │  unified-db (Postgres)   │
   │                          │
   │  Comet         :3336     │
   │  MediaFusion   :3337     │
   │  AIOStreams    :3338     │
   │  AIOMetadata   :3232     │
   │                          │
   │  Homepage      :3000     │
   │  Uptime Kuma   :3001     │
   │  Portainer     :9000     │
   └────────────┬─────────────┘
                │
                ▼
   Trakt · TMDB · Fanart · RPDB · Real-Debrid
```

- El addon corre en un contenedor propio (`compose/unified.yml`).
- La TV instala el addon por URL HTTPS: `https://<host>:3443/c/<configId>/manifest.json`.
- Las configuraciones se guardan **cifradas** en `unified-db`; la URL sólo
  lleva un `configId` de 128 bits.

## 2. Topología destino (VPS Oracle)

```text
   TV / PC / celular (Stremio)
              │
              │ HTTPS (cert Tailscale, *.ts.net)
              ▼
   ┌────────────────────────────────────┐
   │  Oracle Cloud Always Free          │
   │  VM.Standard.A1.Flex (ARM)         │
   │  Ubuntu 24.04 + Docker             │
   │                                    │
   │  Tailscale Funnel :443 → :3334     │
   │  127.0.0.1:3334 stremio-unified    │
   │  unified-db + Comet + MediaFusion  │
   │  AIOStreams + AIOMetadata          │
   └────────────────────────────────────┘
```

- Sólo el addon publica `127.0.0.1:3334`; Funnel lo expone por HTTPS.
- El stack mínimo excluye Portainer/Caddy/Homepage/Uptime Kuma/Watchtower para
  ahorrar RAM y evitar conflictos en el puerto 443.
- El compose versionado es `compose/vps.yml`.
- Migración y rollback: `docs/11-Guia-Oracle-Cloud.md`.

## 3. Componentes

| Componente | Imagen / build | Puerto | Rol |
|---|---|---|---|
| `stremio-unified` | `.build/stremio-unified` | 3334 | Addon todo-en-uno (catálogos, meta, streams, acciones Trakt) |
| `unified-db` | `postgres:17-alpine` | interno | Configs cifradas (`user_configs`) |
| `comet` | `ghcr.io/g0ldyy/comet` | 3336 | Agregador torrents + debrid |
| `mediafusion` | `mhdzumair/mediafusion` | 3337 | Streams + catálogos |
| `aiostreams` | `ghcr.io/viren070/aiostreams` | 3338 | Agregador universal |
| `aiometadata` | `ghcr.io/cedya77/aiometadata` | 3232 | Metadata enriquecida |
| `mediafusion-worker` | `mhdzumair/mediafusion` | — | Scraping en background |
| `caddy` | `caddy:latest` | 80/443/8080 | Reverse proxy local (PC) |
| `homepage` | `ghcr.io/gethomepage/homepage` | 3000 | Dashboard |
| `uptime-kuma` | `louislam/uptime-kuma` | 3001 | Monitor interno |
| `portainer` | `portainer/portainer-ce` | 9000 | Gestión Docker |
| `watchtower` | `containrrr/watchtower` | — | Actualización de imágenes |

> En la VPS no se despliegan Caddy, Portainer, Homepage, Uptime Kuma ni
> Watchtower (ver `compose/vps.yml`).

## 4. Flujo de una petición

```text
Stremio
  │ GET /c/<configId>/catalog/movie/trakt-trending.json
  ▼
stremio-unified
  ├─ readConfig(configId)  → unified-db → AES-256-GCM → config validada
  ├─ caché L1 (memoria) / L2 (Redis si está)
  ├─ Trakt / TMDB / Fanart / RPDB
  └─ backends (Comet / MediaFusion / AIOStreams) para /stream
  ▼
respuesta JSON (con Cache-Control adecuado)
```

Reglas de diseño:

- **Degradación elegante:** sin DB/Redis el addon sigue sirviendo catálogos
  públicos; las funciones que requieren config devuelven vacío, no 500.
- **Timeouts y circuit breaker** por proveedor para no colgar la TV.
- **Caché SWR:** sirve una copia stale al instante y refresca en background.
- **Secretos fuera de la URL:** la config vive cifrada en Postgres.

## 5. Config server-side (F03)

```text
/configure ──POST /api/config──► validateConfig
                                   │
                                   ▼
                          AES-256-GCM (CONFIG_ENCRYPTION_KEY)
                                   │
                                   ▼
                   user_configs(config_id, encrypted_config, iv, auth_tag)
                                   │
                                   ▼
                   https://<host>/c/<configId>/manifest.json
```

- `configId`: 128 bits en hex (32 caracteres).
- `CONFIG_TTL_DAYS`: 365 por defecto (`0` = sin expiración).
- Revocación: soft delete (`revoked = TRUE`) → 404 inmediato.
- Rotación de clave: `npm run rotate:config-key` (re-cifra sin cambiar el
  `configId`); ver `docs/runbooks/secret-rotation.md`.

## 6. Persistencia y backups

| Dato | Dónde | Backup |
|---|---|---|
| Configs cifradas | `unified-db` | ✅ siempre |
| Cachés Comet/MediaFusion | `comet-db`, `mediafusion-db` | ⚠️ sólo `--all-dbs` |
| AIOStreams | volumen `compose_aiostreams-data` | ✅ |
| AIOMetadata | volumen `compose_aiometadata-data` | ✅ |
| Redis | `mediafusion-cache`, `aiometadata-redis` | ✅ |
| Secretos | `.env*`, `configs/` | ✅ cifrado age |

Procedimiento: `docs/04-Backups.md`. Automatización: systemd timer en
`deploy/systemd/`. Verificación mensual con `scripts/verify-backup.sh --full`.

## 7. Observabilidad

| Capa | Herramienta | Qué cubre |
|---|---|---|
| Externo | Healthchecks.io / UptimeRobot | VPS caída, TLS, addon sin respuesta |
| Heartbeat | `src/jobs/heartbeat.js` | Proceso vivo pero colgado |
| Interno | Uptime Kuma | Estado de contenedores en la LAN |
| Logs | `docker logs` / `data/unified/*.log` | Diagnóstico puntual |

Guía: `docs/12-Monitoreo-Externo.md`. Runbooks: `docs/runbooks/`.

## 8. Puertos

| Puerto | Servicio | Exposición |
|---|---|---|
| 3334 | stremio-unified | LAN (PC) / loopback + Funnel (VPS) |
| 3443 | HTTPS local del addon | LAN (sólo PC) |
| 3336 | Comet | LAN |
| 3337 | MediaFusion | LAN |
| 3338 | AIOStreams | LAN |
| 3232 | AIOMetadata | LAN |
| 3000 | Homepage | LAN |
| 3001 | Uptime Kuma | LAN |
| 9000 | Portainer | LAN |
| 443 | Tailscale Funnel (VPS) | Internet |

## 9. Principios

- **Un servicio por contenedor**, con volúmenes y redes explícitos.
- **Red compartida** `homeserver` (bridge).
- **Configuración externa** en `.env*` (nunca en la imagen).
- **Datos persistentes separados** en volúmenes nombrados y `data/`.
- **Código propio acotado**: el addon unificado y los scripts de operación.
- **Portabilidad**: los mismos scripts sirven en Windows/WSL y en Linux/VPS.
