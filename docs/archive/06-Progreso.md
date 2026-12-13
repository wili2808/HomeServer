# Bitácora de Progreso

Registro cronológico del desarrollo del HomeServer.

> **Documento histórico.** Registra las sesiones 1–16 y las decisiones de cada momento.
> Para el estado actual y lo que falta, usar [`00-ESTADO-PROYECTO.md`](../00-ESTADO-PROYECTO.md).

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
| **HomeServer Unified** | **`http://192.168.100.13:3334/configure`** | **3334** |
| Homepage | `http://localhost:3000/` | 3000 |
| Portainer | `http://localhost:9000/` | 9000 |

---

## 2026-11-09 — Sesión 9: Auditoría, fixes y guía operativa

### Objetivo
Retomar el proyecto tras una pausa, revisar el estado real y dejar una guía
reproducible de arranque, acceso y testing.

### Fixes aplicados

| Archivo | Cambio |
|---|---|
| `.build/stremio-unified/package.json` | `npm test` ahora usa `node_modules/jest/bin/jest.js` (funciona en Windows) y se agregó `test:watch` |
| `.build/stremio-unified/tests/auth.test.js` | Importa `jest` desde `@jest/globals`; el test vuelve a pasar |
| `.build/stremio-unified/src/routes/stream.js` | Timeout independiente para AIOStreams y para el fallback; la clave de caché incluye toggles/fuentes |
| `.build/stremio-unified/src/routes/catalog.js` | Catálogos que requieren auth devuelven `{metas:[]}` sin token; paginación correcta en watchlist/recommendations/watched |
| `.build/stremio-unified/src/routes/meta.js` + `src/api/tmdb.js` | Fanart.tv usa TVDB ID para series (antes usaba TMDB ID) |
| `.build/stremio-unified/public/index.html` | Muestra el username real devuelto por `/auth/trakt/status` |
| `start-homeserver.bat` | Tolera la ausencia de `.env.unified` |
| `scripts/firewall-rules.bat` | Agregado puerto 3334 (el addon unificado corre nativo en Windows y no necesita portproxy) |
| `scripts/backup.ps1` | Corrige ruta de `.env`, agrega dumps de `comet-db`, usa Docker nativo o WSL, UTF-8 sin BOM |
| `scripts/restore.ps1` | Corrige extracción de `.tar.gz` y el operador `<` inválido en PowerShell; restaura también `comet-db` |
| `.env.unified.example` | Nuevo template para el addon unificado |
| `configs/homepage/services.yaml` | Agregado HomeServer Unified al dashboard |
| `docs/08-Guia-Server.md` | **Nueva guía completa** de operación, URLs, tests y troubleshooting |

### Estado verificado

- `npm test` → 1 suite, 1 test, **PASS**.
- `/health`, `/manifest.json`, `/configure`, catálogos y streams del addon unificado responden.
- Sintaxis de los scripts PowerShell validada con el parser.
- Docker no estaba corriendo al momento de la auditoría (normal tras reiniciar Windows).

### Próximos pasos

1. 🔲 Dockerizar el addon unificado (`compose/unified.yml`, Etapa 6).
2. 🔲 Ampliar tests (health, manifest, cache, stream proxy, config).
3. 🔲 Probar `backup.ps1` / `restore.ps1` con los contenedores levantados.
4. 🔲 Automatizar backups con Task Scheduler.
5. 🔲 Acceso remoto (Tailscale o Cloudflare Tunnel).

---

## 2026-11-10 — Sesión 10: Diagnóstico del OAuth de Trakt

### Síntoma

Al pulsar **Iniciar sesión en Trakt** en `/configure`, Trakt mostraba:

```
ERROR — Something went wrong
CODE: invalid_client
client_id is required
```

### Diagnóstico

| Prueba | Resultado |
|---|---|
| Redirect de `/auth/trakt/login` | El servidor **sí** enviaba `client_id` y `redirect_uri` correctamente |
| `POST /oauth/token` con code falso | `invalid_grant` **también con credenciales random** → esa prueba no valida nada |
| `GET /oauth/authorize` (real vs random) | Misma página `invalid_client` para ambos |
| `POST /oauth/device/code` | `{"error":"invalid_client","error_description":"client not found"}` |

**Conclusión:** el Client ID de `.env.unified` no existe en Trakt (app eliminada
o valor viejo). Además, Trakt ahora **solo acepta redirects HTTPS o loopback**:
un `http://192.168.100.13:3334/...` devuelve
`invalid_request: Redirect URI must use HTTPS`.

### Cambios aplicados

| Archivo | Cambio |
|---|---|
| `src/auth/trakt.js` | Preflight real contra `/oauth/device/code`; detecta `invalid_client` y `https_required` antes de redirigir a Trakt; página de error en español con los pasos a seguir; nuevo endpoint `/auth/trakt/diagnose` |
| `public/index.html` | El `postMessage` del popup OAuth usa `targetOrigin: '*'`; antes fallaba si el popup volvía por localhost y la página estaba abierta por IP LAN |
| `.env.unified` | `SERVER_URL` → IP LAN; agregado `TRAKT_REDIRECT_URI=http://localhost:3334/auth/trakt/callback` |
| `.env.unified.example` | Documentada la restricción HTTPS/loopback de Trakt |
| `scripts/set-trakt-creds.ps1` | **Nuevo**: pide Client ID/Secret, actualiza `.env.unified`, reinicia el addon y ejecuta el diagnóstico |
| `docs/08-Guia-Server.md` | Corregida la sección de OAuth (antes recomendaba una redirect LAN inválida) |

### Estado

- El addon corre con el código nuevo y `/auth/trakt/diagnose` devuelve
  `ok: false, code: invalid_client` con las credenciales actuales.
- **Pendiente del usuario:** crear/recuperar la app en
  <https://trakt.tv/oauth/applications> con redirect
  `http://localhost:3334/auth/trakt/callback` y ejecutar
  `scripts\set-trakt-creds.ps1`.

---

## 2026-11-10 - Sesión 11: Trakt 2026, Device Code Flow y PKCE

### Contexto

El usuario sospechaba que Trakt ya no permitía crear apps con cuenta gratis.
Se verificó la documentación oficial actualizada (octubre 2026).

### Hallazgos

| Tema | Resultado |
|---|---|
| ¿Crear app requiere VIP? | **No.** El requisito es verificar una cuenta de **GitHub** desde el panel de desarrollador. Una app **Development** alcanza. |
| Portal de apps | Ahora es <https://app.trakt.tv/settings/apps/api> (antes `trakt.tv/oauth/applications`). |
| `trakt.tv/oauth/authorize` | Responde **307** hacia `/api/auth/oauth2/authorize` en `auth.trakt.tv`; si no se envía `code_challenge`, Trakt inyecta el suyo (PKCE obligatorio). |
| Client Secret | Las apps nuevas pueden no mostrarlo. El Device Code Flow y PKCE no lo necesitan. |
| Validación de Client ID | Solo `POST /oauth/device/code` rechaza clientes inexistentes (`client not found`). `authorize` y `/oauth/token` no validan el cliente antes del code. |
| Credenciales del proyecto | Las tres (`.env`, `compose/.env`, `.env.unified`) devuelven `invalid_client` → apps borradas o IDs viejos. |

### Cambios aplicados

| Archivo | Cambio |
|---|---|
| `src/auth/trakt.js` | **Device Code Flow**: `POST /auth/trakt/device/start` y `GET /auth/trakt/device/poll` (maneja `authorization_pending`, `slow_down`, `access_denied`, `expired_token`, `invalid_client`). **PKCE** en el flujo de navegador: `code_verifier`/`code_challenge` S256 contra `https://auth.trakt.tv/oauth/authorize`; `client_secret` opcional; refresh tolerante a tokens de device flow (reintenta sin `redirect_uri`). Helpers `storeTokensInDb` / `finishLogin`. Página de error actualizada al portal nuevo. |
| `public/index.html` | Botón **Conectar con código** con panel de código grande, copiar, polling y cancelar; oculta/muestra según el estado de auth; estilos `.device-panel`, `.device-code`. El flujo por navegador queda como opción secundaria. |
| `scripts/set-trakt-creds.ps1` | Client Secret **opcional** (`-NoSecret`); valida ID sin exigir secret; mensajes actualizados. |
| `.env.unified.example` | Instrucciones nuevas: portal `app.trakt.tv`, verificación GitHub, device flow, PKCE, secret opcional. |
| `docs/08-Guia-Server.md` | Sección de credenciales y troubleshooting de OAuth reescritas para el portal nuevo, device flow y PKCE. |

### Pruebas realizadas

- `node --check src/auth/trakt.js` → OK.
- `npm test` → pasa.
- `/auth/trakt/login?force=1` → redirige a `auth.trakt.tv`, `code_challenge` de 43 caracteres, `S256`.
- `POST /auth/trakt/device/start` → error claro de `invalid_client` con las credenciales viejas.
- `/configure` contiene el panel de código de dispositivo.
- Servidor en vivo `:3334` reiniciado con el código nuevo.

### Estado

- **Bloqueado hasta que el usuario cree una app nueva** en
  <https://app.trakt.tv/settings/apps/api> (verificando GitHub) y pase el
  Client ID.
- Pasos siguientes: `.\scripts\set-trakt-creds.ps1` → **Conectar con código**
  en `/configure` → ingresar el código en <https://trakt.tv/activate> →
  generar la URL de instalación → probar en la TV.

---

## 2026-11-10 - Sesión 12: Instalación en Stremio (bloqueo HTTPS)

### Síntoma

Trakt quedó conectado, pero al abrir el enlace
`stremio://192.168.100.13:3334/<config>/manifest.json` la PC y la TV mostraban
**"failed to fetch"**.

### Diagnóstico

| Prueba | Resultado |
|---|---|
| `GET http://192.168.100.13:3334/<config>/manifest.json` | `200`, JSON válido (`id`, `version=0.2.0`, `resources=catalog,meta,stream`) |
| `GET http://127.0.0.1:3334/health` | `200` |
| Política de Stremio | Solo permite addons **HTTP** en `localhost`. Cualquier otra dirección debe ser **HTTPS** (issue #687 de stremio-features, confirmado por maintainers) |

`stremio://` se resuelve como `https://`, por eso el cliente intenta TLS contra
el puerto 3334 y falla. El addon estaba bien.

### Cambios aplicados

| Archivo | Cambio |
|---|---|
| `src/index.js` | Nuevo `GET /api/server-info` → devuelve `SERVER_URL` real (LAN), para que `/configure` genere URLs correctas aunque se abra por localhost |
| `public/index.html` | Sección de instalación reescrita: **URL del manifest**, **Instalar en mi cuenta de Stremio** (login → `addonCollectionGet` → `addonCollectionSet`, addon al principio de la lista) y enlace `stremio://` con aviso de que requiere HTTPS. Aviso si `SERVER_URL` es loopback. |
| `docs/08-Guia-Server.md` | Sección 7.1 y nuevo troubleshooting "failed to fetch" |

### Pruebas realizadas

- `node --check src/index.js` y sintaxis del script inline de `index.html` → OK.
- `curl http://api.strem.io/api/login` y `addonCollectionGet` → CORS `*`, forma de error `{error:{code,message}}` (compatible con el manejo implementado).
- `/api/server-info` → `{"serverUrl":"http://192.168.100.13:3334","port":3334}`.
- `/configure` contiene el formulario nuevo.
- Servidor `:3334` reiniciado; manifest y health responden `200`.

### Estado

- **Pendiente del usuario:** generar el enlace en `/configure` e instalar con
  **Instalar en mi cuenta** (PC y TV con la misma cuenta de Stremio).
- Alternativa a futuro: publicar el addon por HTTPS (dominio + Caddy/Cloudflare
  o Tailscale) para que el enlace `stremio://` funcione en cualquier cliente.

---

## 2026-11-10 - Sesión 13: HTTPS local para la TV

### Contexto

La instalación por cuenta de Stremio funciona, pero el usuario quiere el
`stremio://` clásico en la TV. Stremio exige HTTPS para todo addon que no sea
`localhost`, así que se publicó el addon por HTTPS **dentro de la LAN** sin
dominio ni cuentas.

### Solución

`local-ip.co` provee:

- DNS: `192-168-100-13.my.local-ip.co` → `192.168.100.13` (tráfico solo LAN).
- Certificado wildcard `*.my.local-ip.co` emitido por GlobalSign (válido hasta
  2026-12-22).

### Cambios aplicados

| Archivo | Cambio |
|---|---|
| `src/index.js` | Listener HTTPS opcional (`HTTPS_PORT`, `TLS_CERT`, `TLS_KEY`, `PUBLIC_HTTPS_URL`); `/api/server-info` devuelve `httpsUrl` |
| `scripts/setup-local-https.ps1` | **Nuevo**: descarga certificados, arma `fullchain.pem`, actualiza `.env.unified`, crea regla de firewall TCP 3443, reinicia el addon y verifica `/health` por HTTPS |
| `public/index.html` | Campo editable **Dirección del addon**; usa `httpsUrl` automáticamente; avisos según HTTP/HTTPS/loopback |
| `.env.unified.example` | Bloque nuevo de HTTPS local |
| `scripts/firewall-rules.bat` | Agregado puerto 3443 |
| `docs/08-Guia-Server.md` | Sección "HTTPS local para instalar en la TV" y troubleshooting actualizado |

### Estado

- **Verificado:** `https://192-168-100-13.my.local-ip.co:3443/health` → `200`,
  `curl` con `ssl_verify=0` (cadena completa y CA pública), `/configure` → `200`,
  manifest con `configuration.link` en HTTPS. Puertos 3334 y 3443 escuchando.
- Firewall: el perfil de red es **Público** y ya existe una regla de entrada
  para `node.exe` (TCP cualquier puerto), así que 3443 es alcanzable. Para
  dejarlo explícito, ejecutar `scripts\firewall-rules.bat` como administrador.
- Próximo paso: generar el enlace en `/configure` y probarlo en la TV con
  `stremio://192-168-100-13.my.local-ip.co:3443/<config>/manifest.json`.
- Certificado vence el **2026-12-22** y **no es renovable** con el script: el
  archivo publicado por `local-ip.co` sigue siendo el mismo (verificado el
  2026-12-13). Antes de esa fecha hay que migrar a Tailscale Funnel
  (`docs/11-Guia-Oracle-Cloud.md`) o publicar con Caddy + sslip.io.

---

## 2026-11-10 - Sesión 14: Instalación en la TV confirmada y guía de `/configure`

### Resultado

- El usuario instaló el addon en la TV con el enlace
  `stremio://192-168-100-13.my.local-ip.co:3443/<config>/manifest.json`.
  **Funciona.**
- `configuration.link` del manifest ahora respeta el esquema de la petición
  (`https://` cuando se pide por HTTPS), corregido en `src/index.js`.

### Documentación

- `docs/08-Guia-Server.md`: nueva tabla **"Qué poner en cada campo de
  `/configure`"** y sección **"URL de instalación de AIOStreams"** con el paso a
  paso para obtenerla en `http://192.168.100.13:3338`.
- Verificado que, sin AIOStreams, Comet (938 streams) y MediaFusion (25 streams)
  responden para `tt0111161` con la config actual de Real-Debrid.

### Estado

Versión estable: HTTP `:3334` + HTTPS `:3443`, Trakt por device code, catálogos,
metadata y streams (AIOStreams + fallbacks) funcionando en PC y TV.

---

## 2026-11-19 - Sesión 15: Auditoría y Fase 1.1 (estabilidad del núcleo)

### Auditoría

- Nuevo `docs/10-Auditoria-2026-11-19.md`: diagnóstico por pilar, 13 hallazgos
  con archivo/línea, Top 5 de mejoras, 6 features propuestas y roadmap en tres
  fases.
- Hallazgo principal: `/stream` no tenía techo duro de latencia (hasta ~22 s
  con Trakt lento) y los secretos seguían viajando en la URL.

### Bloque 1 implementado

| Área | Cambio |
|---|---|
| `src/lib/env.js` | **Nuevo**: `intEnv()`/`boolEnv()`; elimina los `NaN` de `MAX_STREAMS`, `CACHE_MAX_ENTRIES` y `RATE_LIMIT_MAX` |
| `src/lib/breaker.js` | **Nuevo**: circuit breaker `closed/open/half-open` por proveedor |
| `src/routes/stream.js` | Techo real de 8 s, abort del fallback huérfano, acciones de Trakt en paralelo (3 s), timeout por proveedor (5 s), breaker, TTL negativo 60 s, stale 30 min, dedupe por `infoHash:fileIdx`, clave de caché sólo con campos de stream, `Cache-Control` con `stale-while-revalidate` |
| `src/middleware/cache.js` | Envelope Redis con expiración absoluta, `hasRedis()` por estado real, `negativeTtl`/`staleTtl`/`isEmpty`, invalidación de `stale:*` |
| `src/db/redis.js` | Reconexión indefinida con backoff, `maxRetriesPerRequest: 1`, `enableOfflineQueue: false`, `connectTimeout`, `isRedisReady()`; el arranque HTTP ya no se bloquea si Redis está caído |
| `src/app.js` | `intEnv` en límites, `safePath()` en el error handler, readiness DB/Redis en paralelo con estado `degraded` |
| `src/index.js` | `BIND_HOST` configurable y `intEnv` para puertos |

### Validación

- `npm test`: **68 tests en 13 suites** (antes 50/11).
- `npm run lint`: limpio.
- Tests nuevos: `tests/env.test.js`, `tests/breaker.test.js`, TTL negativo,
  stale e invalidación en `tests/cache.test.js`, dedupe `infoHash:fileIdx` en
  `tests/stream.test.js`.

### Bloque 2 implementado (catálogo y metadata)

| Área | Cambio |
|---|---|
| `src/api/trakt.js` | **Nuevo** `fetchWatchedShowIds()`/`fetchWatchedMovieIds()` sin `extended=progress`; devuelven `Set` de IMDb. `clearWatchedCache()` invalida también las claves ligeras. Timeout configurable |
| `src/routes/catalog.js` | Historial de Trakt y TMDB en paralelo; un fallo devuelve 200 con `metas: []` en vez de 500; `stale-while-revalidate` |
| `src/routes/meta.js` | RPDB y Fanart en paralelo; arte y checkmarks en paralelo; deadline de 6 s que devuelve la metadata base de TMDB |
| `src/api/fanart.js` | Timeout de 2,5 s (antes podía colgar `/meta` indefinidamente) |
| `src/api/rpdb.js` | Timeout de 1 s (antes 2,5 s) |
| `src/lib/timeout.js` | **Nuevo**: `withTimeout()` compartido por `/stream` y `/meta` |

### Validación

- `npm test`: **75 tests en 14 suites**.
- `npm run lint`: limpio.
- Tests nuevos: `tests/timeout.test.js` y casos de historial ligero en
  `tests/trakt.test.js`.

### Bloque 3 implementado (seguridad)

| Área | Cambio |
|---|---|
| `src/lib/security.js` | **Nuevo**: `parseCookies()`, `safeEqual()` (timing-safe), `sanitizeOrigin()`/`requestOrigin()` |
| `src/auth/trakt.js` | `/status` recibe el token por `Authorization`/`X-Trakt-Token`, no por query; `/login` guarda origen del opener + nonce; `/callback` los devuelve en el hash; `requireConfigureToken` usa header/cookie |
| `public/index.html` | Estado de Trakt por cabecera; nonce de un solo uso; el listener de `message` valida origen y nonce; `postMessage` con `targetOrigin` concreto (nunca `'*'`) |
| `src/app.js` | `requireConfigureAccess`: token para `/configure` y `/api/server-info`, cookie `HttpOnly` de 12 h y rate limit propio |
| `compose/unified.yml` | Se quitó `TRUST_PROXY: "1"` hardcodeado; ahora se decide en `.env.unified` |
| `.env.unified.example` | `TRUST_PROXY=0` por defecto (1 sólo con proxy de confianza) |

### Validación

- `npm test`: **82 tests en 15 suites**.
- `npm run lint`: limpio.
- Test nuevo: `tests/security.test.js`.

### Bloque 4 implementado (paginación de catálogos)

| Área | Cambio |
|---|---|
| `src/api/trakt.js` | **Nuevo** `fetchWindow()`: pide `page`/`limit` y recorta; máximo 2 requests si `skip` no cae en el borde |
| `src/api/trakt.js` | `fetchTrendingContent`/`fetchPopularContent`/`fetchWatchlist`/`fetchRecommendations` aceptan `{ skip, limit }` y cachean por ventana |
| `src/api/trakt.js` | **Nuevas** `fetchWatchedShowsPage()`/`fetchWatchedMoviesPage()` sin `extended=progress`; el desglose de episodios queda sólo para `/meta` |
| `src/routes/catalog.js` | `buildFetchers()` devuelve la ventana exacta; se eliminó el `slice()` local y el cálculo de `page` |

### Validación

- `npm test`: **86 tests en 15 suites**.
- `npm run lint`: limpio.
- Tests nuevos: ventana en el borde, ventana que cruza dos páginas y series
  sin `extended=progress`.

### Bloque 5 implementado (límite de concurrencia)

| Área | Cambio |
|---|---|
| `src/lib/limiter.js` | **Nuevo**: `createLimiter()` (semáforo FIFO con cola acotada), `limitedFetch()`, `traktLimiter` (4 slots) y `tmdbLimiter` (8) |
| `src/api/trakt.js` | `traktGet`, `fetchAllPages` y `fetchWindow` usan `traktFetch`; un hit de caché no consume slot |
| `src/api/tmdb.js` | `tmdbFetch` usa `tmdbRequest`; se mantiene el retry ante 429 |
| `.env.example` / `.env.unified.example` | `TRAKT_MAX_CONCURRENCY=4`, `TMDB_MAX_CONCURRENCY=8`, `API_QUEUE_LIMIT=500` |

### Validación

- `npm test`: **90 tests en 16 suites**.
- `npm run lint`: limpio.
- Test nuevo: `tests/limiter.test.js` (concurrencia máxima, FIFO, cola llena y
  liberación del slot cuando la tarea falla).

### Bloque 6 implementado (caché de respuesta + SWR)

| Área | Cambio |
|---|---|
| `src/middleware/cache.js` | `getCached()` acepta `staleWhileRevalidate`: sirve la copia stale al instante y refresca en background con un solo fetch; `CACHE_MAX_ENTRY_BYTES` limita el tamaño por entrada |
| `src/routes/catalog.js` | La respuesta completa se cachea por token/catálogo/skip/idioma (120 s + 300 s stale + 30 s negativo) |
| `src/routes/meta.js` | `{ meta }` cacheado 10 min + 30 min stale, con fingerprint de claves de arte; la cabecera sigue `no-store` |
| `src/api/trakt.js` | `clearWatchedCache()` invalida `catalog_<token>` y `meta_<token>` |

### Validación

- `npm test`: **93 tests en 16 suites**.
- `npm run lint`: limpio.
- Tests nuevos: SWR sirviendo stale y refrescando, ventana stale agotada y
  techo de tamaño por entrada.

### Bloque 7 implementado (límites de recursos + CI)

| Área | Cambio |
|---|---|
| `compose/unified.yml` | `mem_limit: 512m`, `mem_reservation: 128m`, `cpus: 1.5`, `pids_limit: 256` y `NODE_OPTIONS=--max-old-space-size=320` |
| `.github/workflows/ci.yml` | **Nuevo**: `npm ci`, lint, tests, `npm audit --omit=dev --audit-level=critical` y `docker build` en push/PR a `master` |
| Medición | `docker stats` en reposo: 49,9 MiB y 12 PIDs; pico esperado con caché: 150-250 MB |

### Validación

- `docker compose config --quiet`: OK.
- YAML del workflow parseado.
- `npm test`: **93 tests en 16 suites**; `npm run lint`: limpio.

### Pendiente

- Fase 2 completada.
- Fase 3: config server-side con `configId` cifrado y revocación
  (elimina los tokens de la URL), tokens fuera de `localStorage` y CSP sin
  `'unsafe-inline'`. Es bloqueante sólo si el addon se expone fuera de la LAN.

---

## 2026-12-12 — Sesión 16: F09 backups automáticos + F10 monitoreo externo

### Contexto

Antes de migrar a la VPS Oracle hacía falta que los datos fueran recuperables y
que una caída se detectara desde afuera. Se completaron **F09** y **F10**, y se
dejó documentada la migración (`docs/11-Guia-Oracle-Cloud.md`).

### F09 — Backups

| Archivo | Cambio |
|---|---|
| `scripts/backup.sh` | Backup real para Linux/WSL: `unified-db`, Redis (BGSAVE), volúmenes AIOStreams/AIOMetadata, `.env*`, `configs/`, compose y certs; checksum SHA256, cifrado `age`, retención, restic y alertas Telegram |
| `scripts/restore.sh` | Verifica checksum, descifra, restaura PG/Redis/volúmenes y deja los entornos como `*.restore`; `--dry-run` y `--list` |
| `scripts/verify-backup.sh` | Checksum + descifrado + contenido mínimo; `--full` restaura `unified.sql` en un Postgres temporal |
| `scripts/backup.ps1` / `scripts/restore.ps1` | Ahora son wrappers que delegan en WSL |
| `.env.backup.example` | Template de `BACKUP_*`, age, restic/B2 y Telegram |
| `deploy/systemd/` | `homeserver-backup.service` + `.timer` diario 03:00 |
| `docs/04-Backups.md` | Guía completa reescrita |

Decisión: **no** respaldar Comet/MediaFusion por defecto (son cachés de ~6.5 GB
y ~1 GB que se repueblan). El backup lean pesa **76 MB y tarda ~19 s**; con
`--all-dbs` sube a ~1 GB.

### F10 — Monitoreo externo

| Archivo | Cambio |
|---|---|
| `src/jobs/heartbeat.js` | Ping a Healthchecks.io cada 5 min, sin solape, con timeout y sin tumbar el proceso |
| `src/index.js` | Arranca/detiene el heartbeat junto con los servidores |
| `tests/heartbeat.test.js` | 6 tests: deshabilitado, 2xx, error HTTP, error de red, no solape, start/stop |
| `docs/12-Monitoreo-Externo.md` | Healthchecks.io + Telegram, SLO/SLI, pruebas y checklist |
| `docs/runbooks/` | `addon-down.md` y `high-latency.md` |

### Validación

- `npm test`: **198 tests en 25 suites** (4 skipped); coverage 70.8% líneas.
- `npm run lint`: limpio.
- Backup real verificado: `verify-backup.sh --latest --full` → `user_configs=2`.
- Cifrado `age` probado de punta a punta (backup → verify con `--full`).

### F17 — Runbooks y documentación operativa

| Archivo | Cambio |
|---|---|
| `docs/runbooks/` | 7 runbooks (addon-down, high-latency, trakt-rate-limit, cert-expiry, backup-restore, config-revocation, secret-rotation) + índice |
| `docs/api/openapi.yaml` | OpenAPI 3.0 con 16 paths del addon y del panel |
| `docs/02-Arquitectura.md` | Reescrita: topología PC y VPS, config server-side, persistencia y puertos |
| `src/lib/reencrypt.js` + `scripts/rotate-config-key.js` | Rotación de `CONFIG_ENCRYPTION_KEY` re-cifrando sin cambiar los `configId` (dry-run + transacción) |
| `tests/reencrypt.test.js` | 4 tests de re-cifrado |

### F13 — Métricas Prometheus (código)

| Archivo | Cambio |
|---|---|
| `src/metrics.js` | `prom-client` con `homeserver_http_requests_total`, histograma de duración y métricas de proceso |
| `src/app.js` | `/metrics` protegido con `METRICS_TOKEN` (404 sin token, 401 con Bearer inválido); labels por patrón de ruta |
| `tests/metrics.test.js` | 5 tests (deshabilitado, 401, 200, cardinalidad, request exitoso) |
| `docs/13-Metricas-Prometheus.md` | Scrape de Grafana Cloud, PromQL y alertas |

### F16 — Tests de carga (scripts)

| Archivo | Cambio |
|---|---|
| `tests/load/common.js` | `BASE_URL`/`CONFIG_ID`, helpers de request y thresholds comunes |
| `tests/load/smoke.js` | 1 VU; valida el addon antes de cargar |
| `tests/load/catalog-load.js`, `meta-load.js`, `stream-load.js` | Ramp-up configurable con `VUS` |
| `tests/load/mixed-load.js` | 70% streams / 20% meta / 10% catálogos |
| `tests/load/README.md` | Uso, Docker, umbrales e interpretación |

`requireEnv()` corre en `setup()` para que `k6 inspect` parsee sin variables y
la ejecución falle con un mensaje claro si falta configuración.

### Verificación ARM64 previa a la migración

| Prueba | Resultado |
|---|---|
| `docker buildx build --platform linux/arm64` del addon | ✅ 37 s con QEMU (`tonistiigi/binfmt`) |
| Arranque de la imagen ARM64 (`PORT=3399`) | ✅ `/health/live` y `/health/ready` 200 |
| Dependencias nativas | ✅ ninguna; todo es JavaScript puro |

Reduce el riesgo de que la VPS Oracle falle al construir la imagen.

### Validación

- `npm test`: **207 passed + 4 skipped** (211 total); coverage 71.4% líneas.
- `npm run lint`: limpio.
- OpenAPI parseado (16 paths, 4 schemas).
- Imagen Docker reconstruida con `prom-client`.
- `k6 inspect`: 5/5 scripts OK.
- `smoke.js` local: 2 requests, 0% errores, p95 27 ms.

### Pendiente

- Configurar en producción el ping real de Healthchecks.io y el backup remoto
  (age + B2).
- Migración Oracle bloqueada hasta obtener la tarjeta; ver
  `docs/11-Guia-Oracle-Cloud.md`.
