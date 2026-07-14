# Bitácora de Progreso

Registro cronológico del desarrollo del HomeServer.

---

## 2026-07-06 — Sesión 1: Setup completo + Comet + Caddy

### Objetivo
Poner en marcha infraestructura Docker + addons Stremio auto-hospedados, reemplazando servicios externos (AIOStreams, Torrentio).

### Logros

#### Fase 1: WSL + Docker Engine
- WSL2 + Ubuntu 24.04 instalado desde Microsoft Store
- Docker Engine 29.6.1 + Docker Compose v5.3.0
- Fix `iptables-legacy` requerido para que Docker funcione en WSL
- Configuración de red: Docker corre dentro de WSL, puertos accesibles desde Windows via `localhost`
- `sudo service docker start` requerido en cada sesión WSL

#### Fase 2: Infraestructura base
| Servicio | Puerto | Estado |
|---|---|---|
| Portainer | `:9000` | ✅ |
| Homepage | `:3000` | ✅ |
| Uptime Kuma | `:3001` | ✅ |
| Watchtower | - | ✅ |
| Caddy | `:8080` | ✅ |
| Cloudflare Tunnel | - | ⏸️ (sin dominio aún) |

#### Fase 3: Stremio Addons

##### trakt-sync (:3333)
- Marca como visto + califica en Trakt
- ✅ Funcionando
- Nota: App de Trakt registrada con redirect URI `urn:ietf:wg:oauth:2.0:oob`

##### trakt-catalog (:3335)
- Catálogos: Watchlist, Recommendations, Trending, Popular, Watched Movies/Series
- ✅ Funcionando
- Usa PostgreSQL 16 + Redis
- History catalogs modificados para consultar API de Trakt en vivo (sin cache 24h)
- Dockerfile personalizado en `.build/trakt-catalog/`

##### Comet (:3336)
- Agregador de torrents con verificación de caché en Real-Debrid
- ✅ Funcionando
- Scrapers: DMM, Zilean, Torrentio, Comet, MediaFusion, StremThru
- Puerto interno: 8000

##### MediaFusion (:3337)
- **v6.0.0-beta.25** (pinned — beta.26 tiene migration broken)
- ✅ Funcionando (API + Worker)
- Streams funcionales vía Real-Debrid
- RD **⏳** vs **⚡️** no funciona: endpoint `instantAvailability` de RD devuelve error 37 (disabled)
- Worker corre como servicio separado (`mediafusion-worker`)

### Puertos

| Puerto | Servicio | Interno | LAN (portproxy) |
|---|---|---|---|
| 3333 | trakt-sync | 7000 | ✅ |
| 3335 | trakt-catalog | 7000 | ✅ |
| 3336 | Comet | 8000 | ✅ |
| 3337 | MediaFusion | 8000 | ✅ |
| 8080 | Caddy (proxy) | 80 | ✅ |
| 3232 | AIOMetadata | 3232 | ✅ |
| 3000 | Homepage | 3000 | ❌ (solo localhost) |
| 3001 | Uptime Kuma | 3001 | ❌ (solo localhost) |
| 9000 | Portainer | 9000 | ❌ (solo localhost) |

---

## 2026-07-06 (cont.) — Sesión 1-2: Fix LAN + Watched catalogs + Dockerfile

### Problemas resueltos

#### Acceso desde otros dispositivos (TV)
- **Solución**: `netsh interface portproxy` para reenviar puertos de Windows → WSL2
- Reglas actuales: 3333, 3335, 3336, 3337, 8080
- Firewall rules agregadas para cada puerto
- **Importante**: la IP de WSL2 (`172.29.139.128`) cambia al reiniciar. Las reglas portproxy deben actualizarse

#### OAuth solo funcionaba con localhost
- `BASE_URL` cambiado a `http://192.168.100.13:3335`
- Dockerfile personalizado en `.build/trakt-catalog/` para persistir cambios

#### Watched History catalogs
- 4 archivos modificados (manifest.js, catalog.js, trakt.js, configure.html)
- Dockerfile build local para persistencia

---

## 2026-07-07 — Sesión 4: Homepage, Uptime Kuma y portproxy verificados

### Logros

- **Homepage**: todos los servicios ya están configurados en `configs/homepage/services.yaml` con íconos, URLs y descripciones. Incluye widgets de recursos (CPU, memoria, disco).
- **Uptime Kuma**: el servicio está en producción con base de datos activa (`kuma.db`). Monitores HTTP configurados desde la UI.
- **Auto portproxy**: script `scripts/auto-portproxy.ps1` completado con detección automática de IP LAN + WSL2, limpieza y creación de reglas para todos los puertos.

---

## 2026-07-07 — Sesión 4: AIOMetadata desplegado (metadata en español)

### Objetivo
Unificar la metadata del servidor con soporte español, reemplazando/enriqueciendo la metadata por defecto de Cinemeta.

### Logros
- **AIOMetadata** desplegado en puerto `:3232` con Redis como caché
- Fuentes: TMDB (requerida), Fanart.tv, RPDB, MDBList (opcionales)
- Idioma configurable a `es-ES` desde el panel `/configure`
- Títulos, descripciones y artwork en español
- Portal proxy configurado en Caddy (`/metadata/*`)
- Regla portproxy agregada para `:3232`
- Servicio incluido en Homepage

### Uso en Stremio
1. Ir a `http://192.168.100.13:3232/configure` (si no carga, ejecutar `auto-portproxy.ps1` como Admin)
2. Configurar idioma a `es-ES` y fuentes de metadata deseadas
3. Guardar e instalar la URL generada en Stremio
4. Opcional: desinstalar Cinemeta si ya no se necesita

### Uptime Kuma
- Agregar monitor HTTP → `http://aiometadata:3232/health` (nombre: `AIOMetadata`, intervalo: 60s)

### Próximos pasos actualizados

Ver sección abajo.

---

## 2026-07-07 — Sesión 3: MediaFusion funcional + clipboard fix

### Logros principales

#### MediaFusion desbloqueado
- **Worker**: descubrimos que `mediafusion-worker` es un binario separado que nunca se ejecutaba. Agregado como servicio en `compose/media.yml`
- **TMDB API Key**: Requerido para `live_search_streams`. Agregado a `.env` y compose
- **Streams funcionando**: Después de insertar media manual + Redis flush, aparecen 25+ streams vía Real-Debrid
- **Versión**: Pinneado a `6.0.0-beta.25` (beta.26 tiene migration panic)
- **Env vars**: `TORRENTIO_URL`, `ZILEAN_URL` agregados explícitamente

#### Fix botón de copiar (clipboard sobre HTTP)
- `navigator.clipboard.writeText()` no funciona sobre HTTP (requiere HTTPS)
- Se agregó polyfill global en `main.tsx` con fallback a `document.execCommand('copy')`
- Frontend reconstruido con pnpm en el contenedor
- **Acceso**: el frontend parcheado se sirve desde Caddy en `http://192.168.100.13:8080/app/configure`
- El puerto directo `:3337` sigue sirviendo el frontend original (sin polyfill)

#### Fix .env y volúmenes
- `.env` no se cargaba porque compose se ejecuta desde `compose/` (busca `.env` ahí)
- **Solución**: copiar `.env` a `compose/.env`
- Volumen de PostgreSQL corregido: usar `homeserver_mediafusion-db-data` (external)

### Problemas conocidos

#### Real-Debrid
- **RD OAuth device code flow**: roto en todas las betas (reqwest transport error al poll `/oauth/v2/device/credentials`)
- **`torrents/instantAvailability`**: endpoint devuelve error 37 (disabled por RD). Todos los streams muestran ⏳ aunque estén cacheados
- **Solución para cache**: pegar el API Token de RD manualmente en la config del perfil (sin OAuth). Comet sí muestra ⚡️ correctamente

#### .env no se carga automáticamente
- Docker Compose busca `.env` en el directorio donde se ejecuta
- Workaround: `cp .env compose/.env` y recrear servicios
- Los warnings como `"REAL_DEBRID_API_KEY" variable is not set` son esperados si no se copia

#### Frontend
- Clipboard polyfill solo disponible via Caddy (`:8080`), no en el puerto directo (`:3337`)
- Para arreglar definitivamente: rebuildear el binario Rust sin `embed-frontend` feature

### Servicios actuales

| Servicio | Puerto | Estado | Notas |
|---|---|---|---|
| mediafusion-api | 3337 | ✅ | v6.0.0-beta.25, pinned |
| mediafusion-worker | - | ✅ | Corre como servicio separado |
| comet | 3336 | ✅ | Scrapers: DMM, Torrentio, Zilean, MediaFusion, StremThru |
| trakt-sync | 3333 | ✅ | |
| trakt-catalog | 3335 | ✅ | Dockerfile custom |
| caddy | 8080 | ✅ | Proxy con frontend parcheado |
| aiometadata | 3232 | ✅ | Metadata español (TMDB, Fanart, etc.) |
| homepage | 3000 | ✅ | Solo localhost |
| uptime-kuma | 3001 | ✅ | Solo localhost |
| portainer | 9000 | ✅ | Solo localhost |

### Comandos útiles

```bash
# Iniciar Docker en WSL
sudo service docker start

# Ver estado
docker ps

# Logs
docker logs mediafusion -f
docker logs comet -f

# Recrear servicios después de cambios
cd /mnt/d/HomeServer
cp .env compose/.env
docker compose -f compose/docker-compose.yml up -d <servicio>

# Reconstruir frontend de MediaFusion
docker exec -u root mediafusion bash -c "cd /mediafusion/clients/frontend && pnpm build"
docker exec mediafusion tar -C /mediafusion/clients/frontend/dist -cf - . | tar -C /mnt/d/HomeServer/configs/caddy/mediafusion-dist -xf -

# Recargar Caddy
docker exec caddy caddy reload --config /etc/caddy/Caddyfile

# Reglas portproxy (Admin)
netsh interface portproxy add v4tov4 listenaddress=192.168.100.13 listenport=XXXX connectaddress=<WSL2-IP> connectport=XXXX
```

### Próximos pasos

1. ✅ **Homepage**: agregar monitoreo de servicios (mediafusion, comet, etc.)
2. ✅ **Uptime Kuma**: agregar monitors HTTP para cada servicio
3. ✅ **Fix portproxy auto**: script que detecte IP de WSL2 y actualice reglas automáticamente
4. 🔲 **RD cache check**: investigar cómo la instancia pública de MediaFusion verifica cache (alternativa a `instantAvailability`)
5. 🔲 **Tailscale** para acceso remoto (gratis, sin dominio)
6. 🔲 Dominio + Cloudflare Tunnel
7. ✅ **Spanish Metadata Addon**: AIOMetadata desplegado en `:3232` con soporte `es-ES`
8. 🔲 Eliminar AIOStreams de Stremio

---

---

## 2026-07-08 — Sesión 5: Red compartida `homeserver` + fix streams en TV

### Problema
Los streams de MediaFusion no se reproducían en la TV. Error: `ConnectionException: failed to connect to localhost/127.0.0.1:3337`.

### Causas
1. **`HOST_URL=http://localhost:3337`**: MediaFusion generaba URLs de stream con `localhost`. La TV intentaba conectarse a sí misma en vez de al servidor.
2. **Redes separadas**: Cada compose file creaba su propia red Docker. Uptime Kuma no podía resolver los nombres `comet` ni `mediafusion`.

### Soluciones
1. **HOST_URL corregido**: Cambiado a `http://192.168.100.13:3337` en `compose/media.yml`.
2. **Red compartida `homeserver`**: Agregado `networks: default: name: homeserver external: true` a todos los compose files individuales. Ahora todos los servicios comparten la misma red, independientemente de cómo se inicien.

### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `compose/media.yml` | HOST_URL → 192.168.100.13 + networks: homeserver |
| `compose/infrastructure.yml` | networks: homeserver |
| `compose/metadata.yml` | networks: homeserver |
| `compose/monitoring.yml` | networks: homeserver |
| `compose/development.yml` | networks: homeserver |
| `compose/trakt-sync.yml` | networks: homeserver |
| `compose/catalog.yml` | networks: homeserver |

Para crear la red y recrear:
```bash
docker network create homeserver
docker compose -f compose/docker-compose.yml down
docker compose -f compose/docker-compose.yml up -d
```

Luego en Uptime Kuma actualizar monitores a URLs con nombre de contenedor:
- `http://comet:8000/health`
- `http://mediafusion:8000/health`
- `http://aiometadata:3232/health`

---

⚠️ Las variables de entorno sensibles viven en `.env` (gitignored).
    `.env` debe copiarse a `compose/.env` después de cada modificación.

---

---

## 2026-07-09 — Sesión 6: Checkmarks por episodio en trakt-catalog

### Objetivo
Mostrar checkmarks (✔️) por episodio en el detalle de series en Stremio, sincronizados con el historial de Trakt.

### Problemas resueltos

#### Meta handler para episodios
- **Archivos nuevos**: `src/routes/meta.js` — endpoint `/:config/meta/series/:id.json`
- **Archivos modificados**: `index.js`, `manifest.js`, `trakt.js`
- Flujo: Toma IMDB ID → busca TMDB ID → obtiene episodios de TMDB → consulta episodios vistos en Trakt → arma array `videos` con ✔️ en los vistos

#### Trakt API v2 (cambio junio 2026)
- `/sync/watched/shows` ya no devuelve `seasons` por defecto
- **Fix**: requiere `?page=1&limit=250&extended=progress` para obtener el array `seasons` con episodios vistos
- Sin estos parámetros, la respuesta solo incluye `plays`, `last_watched_at`, `last_updated_at` y `show`

#### Stremio schema
- El campo del número de episodio debe llamarse `number` (no `episode`) en el objeto video
- `idPrefixes: ["tt"]` ya estaba en el manifiesto

#### Convivencia con AIOMetadata
- Stremio combina metadata de múltiples addons que declaren `idPrefixes: ["tt"]`
- AIOMetadata aporta metadata en español y selector de temporadas
- trakt-catalog aporta los checkmarks por episodio
- Cinemeta debe estar desactivado para que no opaque a los demás
- **No requiere reinstalar el addon** — Stremio detecta el recurso `meta` automáticamente

### Archivos modificados

| Archivo | Cambio |
|---------|--------|
| `.build/trakt-catalog/src/routes/meta.js` | **Nuevo** — meta handler con TMDB episodes + Trakt watched status |
| `.build/trakt-catalog/src/routes/index.js` | Agregado `metaRoutes` |
| `.build/trakt-catalog/src/routes/manifest.js` | Agregado `"meta"` a resources |
| `.build/trakt-catalog/src/api/trakt.js` | Agregadas `getWatchedEpisodesForShow()`, `lookupTmdbByImdb()`; early return para series en `handleTraktHistory()`; endpoint `/sync/watched/shows` con `page=1&limit=250&extended=progress` |
| `.build/trakt-catalog/Dockerfile` | COPY meta.js |
| `compose/catalog.yml` | Sin cambios |

### Cómo funciona

1. Stremio solicita `/meta/series/{imdbId}.json` al addon
2. Meta handler obtiene TMDB ID desde IMDB (via `/search/imdb/`)
3. Descarga metadata de la serie + episodios desde TMDB (con caché Redis)
4. Consulta `/sync/watched/shows?page=1&limit=250&extended=progress` en Trakt
5. Busca la serie por IMDB ID en la respuesta, extrae seasons → episodes con `plays > 0`
6. Construye array `videos` con ✔️ como prefijo en el `title` de cada episodio visto
7. Poster via RPDB, logo via Fanart.tv

### Resultado final
- 186 episodios devueltos para The Office (US)
- 6 episodios marcados con ✔️
- Temporadas y metadata en español (vía AIOMetadata)
- Checkmarks visibles en el detalle de la serie en Stremio

---

---

## 2026-07-13 — Sesión 8: AIOStreams desplegado + Comet supercharged

### Logros

#### AIOStreams self-hosted
- Desplegado en puerto `:3338` — imagen `ghcr.io/viren070/aiostreams:latest`
- Configurado con Real-Debrid + SECRET_KEY + BASE_URL
- Mismos streams que el AIOStreams público, pero corriendo en el server propio
- Agregado a Caddy (`/aiostreams/*`), portproxy (`:3338`), firewall, homepage y Uptime Kuma

#### Comet supercharged
- **PostgreSQL persistente** — migrado de SQLite efímero a `comet-db` (PostgreSQL 17)
- **Background Scraper** activo — precachea 50 películas + 25 series por hora
- **DMM Ingester optimizado** — `INTERVAL=86400`, `WORKERS=4`, `BATCH_SIZE=100`
- **HTTP Cache** habilitado (streams TTL: 1h)
- **CometNet** probado pero deshabilitado (requiere accesibilidad de red pública, incompatible con WSL2)
- **Fix workers**: `FASTAPI_WORKERS=1` para evitar race condition de PostgreSQL con múltiples workers

### Issues resueltos
- Comet crasheaba con `AssertionError: Connection is already acquired` → solución: `FASTAPI_WORKERS=1` + `DATABASE_POOL_MIN/MAX_SIZE`
- CometNet crasheaba en WSL2 porque el P2P listener requiere reachabilidad pública → deshabilitado
- AIOStreams no arrancaba por `SECRET_KEY` inválida (no era hex de 64 chars) y falta de `BASE_URL` → corregido

### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `compose/media.yml` | Comet supercharged + AIOStreams + comet-db |
| `.env` / `compose/.env` | `COMET_DB_PASSWORD`, `AIOSTREAMS_SECRET_KEY` |
| `.env.example` | Nuevas variables documentadas |
| `configs/caddy/Caddyfile` | Ruta `/aiostreams/*` |
| `scripts/auto-portproxy.ps1` | Puerto `3338` |
| `scripts/firewall-rules.bat` | Puerto `3338` |
| `configs/homepage/services.yaml` | AIOStreams |
| `docs/06-Progreso.md` | Esta entrada |

### Próximos pasos
1. 🔲 Investigar **RD cache check** alternativo para MediaFusion (instantAvailability deshabilitado por RD)
2. 🔲 **Tailscale** para acceso remoto sin dominio
3. 🔲 Dominio + **Cloudflare Tunnel**
4. 🔲 **Backups automáticos** programados
5. 🔲 Eliminar AIOStreams público de Stremio (usar el self-hosted)

---

## Acceso a servicios

| Servicio | URL | Puerto |
|---|---|---|
| MediaFusion Config (con clipboard fix) | `http://192.168.100.13:8080/app/configure` | 8080 |
| MediaFusion Config (original) | `http://192.168.100.13:3337/configure` | 3337 |
| MediaFusion Stream API | `http://192.168.100.13:3337/stream/series/{id}:{season}:{episode}` | 3337 |
| Comet | `http://192.168.100.13:3336/` | 3336 |
| **AIOStreams** | **`http://192.168.100.13:3338/`** | **3338** |
| trakt-sync | `http://192.168.100.13:3333/` | 3333 |
| trakt-catalog | `http://192.168.100.13:3335/` | 3335 |
| AIOMetadata Config | `http://192.168.100.13:3232/configure` | 3232 |
| Homepage | `http://localhost:3000/` | 3000 |
| Portainer | `http://localhost:9000/` | 9000 |
