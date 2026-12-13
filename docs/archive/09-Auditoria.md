# Auditoría técnica — HomeServer + Addon Unificado

> **Documento histórico (2026-11-11).** Refleja los hallazgos y el plan de aquel momento.
> Varios puntos ya están resueltos. Para el estado actual, usar
> [`00-ESTADO-PROYECTO.md`](../00-ESTADO-PROYECTO.md).

> Fecha: 2026-11-11 · Alcance: `compose/`, `.build/stremio-unified/`, `.build/trakt-*`,
> `configs/`, `scripts/`, documentación y estado del repositorio.
> Objetivo: detectar riesgos, mejoras de eficiencia y definir una ruta profesional
> para publicar el addon en la nube sin depender del PC local.
>
> **Actualización 2026-11-13:** los quick wins 2–10 ya están implementados y
> validados (ver §8.1). Las secciones 2–6 describen el estado original auditado y
> se conservan como referencia; el checklist de go-live (§11) refleja el avance.
>
> **Actualización 2026-11-14:** corregida una regresión de la CSP
> (`upgrade-insecure-requests`) que impedía que `/configure` obtuviera
> `PUBLIC_HTTPS_URL` al abrirse por HTTP en la LAN, y restaurado el link de
> configuración en el manifest configurado.

---

## 0. Resumen ejecutivo

El proyecto está **funcional y bien encaminado**: el addon unificado ya integra
catálogos Trakt, metadata en español, checkmarks, streams vía AIOStreams y acciones
de Trakt, con un flujo OAuth moderno (Device Code + PKCE) y documentación extensa.
La arquitectura por stacks de Compose es modular y fácil de migrar.

Pero hoy hay **tres bloques que impiden considerarlo "publicable"**:

1. **Seguridad de credenciales**: el `access_token` de Trakt, las API keys de TMDB/
   RPDB/Fanart y la config de AIOStreams viajan **dentro de la URL** en Base64 (no
   cifrado). Cualquiera con el enlace puede leerlos y además ejecutar acciones sobre
   tu cuenta de Trakt (`/trakt-action` es un GET sin firma).
2. **Operación**: el addon **no está en Docker/Compose**; corre como proceso Node
   oculto desde `start-homeserver.bat`, sin healthcheck, sin reinicio automático y
   sin logs rotados. El arranque además hace `docker rm -f` de todos los servicios.
3. **Reproducibilidad**: el `package-lock.json` está en `.gitignore`, no hay
   `.dockerignore`, no hay CI y el Dockerfile usa Node 18 (EOL). Un clon limpio no
   garantiza el mismo build.

Para la nube hay una ruta clara y de bajo costo: **Dockerizar el addon + Tailscale
Serve** (privado, 0 €) y luego, si querés dominio propio, **Cloudflare Tunnel +
Access** o un **VPS gratuito de Oracle**. El detalle está en la sección 10.

**Semáforo general**

| Área | Estado | Comentario |
|------|--------|------------|
| Funcionalidad | 🟢 | Catálogos, meta, streams y acciones implementados |
| Seguridad | 🔴 | Secretos en URL, acciones por GET, historial Git con claves |
| Rendimiento | 🟡 | Funciona, pero con N+1 a TMDB y caché mal dimensionada |
| Operación | 🟠 | Sin contenedor, sin healthcheck, sin CI |
| Documentación | 🟢 | Muy completa; algunas secciones quedaron desactualizadas |
| Portabilidad | 🟡 | IPs y contraseñas hardcodeadas en varios archivos |

---

## 1. Método

- Lectura completa del código del addon (`src/`, `public/`, `Dockerfile`, tests).
- Revisión de los 7 stacks de Compose, Caddy, scripts de arranque y docs.
- Ejecución de la suite de tests (`1/1 OK`) y `npm audit` / `npm outdated`.
- Revisión del historial Git en busca de secretos (`git log -p -- .env.unified`).
- Pruebas de concepto mentales de despliegue detrás de proxy/Túnel.

No se modificó código ni configuración durante la auditoría.

---

## 2. Arquitectura actual (real)

```
Stremio (PC / TV)
   │  HTTP :3334  (LAN)  ·  HTTPS :3443 (local-ip.co, cert manual)
   ▼
stremio-unified  ── contenedor Docker (antes: proceso Node en Windows)
   ├── /catalog  ──► Trakt API + TMDB (por cada ítem)
   ├── /meta     ──► TMDB + Fanart + RPDB + Trakt (checkmarks)
   ├── /stream   ──► AIOStreams (primario) ─► Comet / MediaFusion (fallback)
   └── /trakt-action ──► Trakt API (marca visto, puntúa, watchlist)
        │
        └── Redis/Postgres opcionales (por env; no hay servicio en Compose)

Docker (WSL2): Comet + Postgres, MediaFusion + Postgres + Redis, AIOStreams,
AIOMetadata + Redis, stremio-unified, Caddy,
Portainer, Homepage, Uptime Kuma, Watchtower.
```

Puntos importantes:

- El addon **no comparte la red Docker** con los addons internos: los llama por
  `localhost:3336/3337/3338`, lo que sólo funciona porque corre en el host Windows
  y los puertos están publicados. En un contenedor eso se rompe.
- `SERVER_URL` está fijada a la IP LAN. Detrás de un túnel/proxy, las URLs de acción
  y de callback se generan con el host equivocado.
- El modo "sin base de datos" (tokens en la URL) es el que se usa hoy.

---

## 3. Hallazgos P0 — Seguridad (corregir antes de publicar)

### SEC-01 · Secretos dentro de la URL del addon (crítico)

**Evidencia**
- `src/manifest.js:78` → el `id` del manifest incluye la config completa en Base64.
- `public/index.html:853-908` → `buildConfig()` arma un JSON con `access_token`,
  `tmdbKey`, `rpdbKey`, `fanartKey`, `aiostreamsConfig` y `aiostreamsB64`, y
  `configToBase64()` lo codifica (sin cifrar).
- `public/index.html:977-985` → la URL final es `/<base64>/manifest.json` y
  `stremio://...`.
- `src/routes/stream.js:127` → la config completa se usa como clave de caché.

**Impacto**
- El token de Trakt queda en el historial del navegador, en la colección de addons
  de Stremio (sincronizada en la nube de Stremio), en logs de Caddy/Cloudflare y en
  cualquier captura de pantalla del enlace.
- La config de AIOStreams (`aiostreamsB64`) puede contener credenciales de debrid:
  equivaldría a publicar la API key de Real-Debrid.
- No hay caducidad ni revocación: cambiar el token obliga a reinstalar el addon.

**Recomendación**
1. Guardar la config **en el servidor** y exponer sólo un `configId` aleatorio
   (mínimo 128 bits) en la URL: `/c/<configId>/manifest.json`.
2. Cifrar la config en reposo con AES-256-GCM (`CONFIG_ENCRYPTION_KEY` de 32 bytes).
3. Mantener la ruta legacy `/:config/...` sólo por 30 días para migrar instalaciones.
4. Nunca incluir tokens/API keys en `id`, logs ni claves de caché (usar hash SHA-256).

### SEC-02 · Acciones de Trakt ejecutables por GET y sin firma (crítico)

**Evidencia**
- `src/routes/trakt-sync.js:312-345`: `router.get('/:config/trakt-action', ...)`.
- Cualquiera con la URL puede llamar `?action=watched&imdbId=...` y modificar tu
  historial, puntuaciones o watchlist. No hay token CSRF ni firma HMAC.

**Impacto**
- CSRF/prefetch de navegadores, crawlers o simple fuerza bruta sobre IDs IMDb.
- Un enlace compartido por error permite borrar/marcar contenido masivamente.

**Recomendación**
- Firmar cada URL de acción con HMAC-SHA256 (`ACTION_SECRET`) incluyendo
  `configId|action|type|imdbId|season|episode|exp` (expiración 10 min).
- Validar la firma antes de ejecutar y devolver 403 si no coincide.
- Mantener GET (Stremio lo requiere) pero con firma + expiración + rate limit.

### SEC-03 · Secretos reales en el historial de Git (crítico)

**Evidencia**
- `.env.unified` estuvo versionado en `cef9c6f` y `43b7b79`; se eliminó del HEAD en
  `5aa5b6d`, pero **sigue en el historial** (`git log -p -- .env.unified`).
- Contiene valores reales de `TRAKT_CLIENT_SECRET`, `TMDB_API_KEY`,
  `FANART_API_KEY` y `RPDB_API_KEY`.

**Impacto**
- Cualquier clon del repo (o GitHub si fue publicado) expone esas claves.
- Aunque el repo sea privado hoy, el historial se replica en forks/backups.

**Recomendación**
1. **Rotar todas las claves** (Trakt secret, TMDB, Fanart, RPDB, AIOStreams,
   Real-Debrid si estuvo en algún archivo versionado).
2. Limpiar el historial con `git filter-repo --path .env.unified --invert-paths`
   (o considerar el repo comprometido y crear uno nuevo).
3. Añadir `gitleaks`/`trufflehog` en pre-commit y CI.
4. Verificar que `.env`, `CuentaPass.md` y `addonsConfigs.md` sigan fuera del índice.

### SEC-04 · SSRF por URLs configurables (alto; crítico si se publica)

**Evidencia**
- `src/routes/stream.js:7-9` y `:62-70`: `cometUrl`, `mediafusionUrl` y
  `AIOSTREAMS_URL` pueden venir de la config del usuario.
- `fetchUrl()` (`stream.js:45-54`) hace `fetch(url)` sin allowlist ni bloqueo de
  rangos privados.

**Impacto**
- Un atacante puede usar el addon como proxy hacia `169.254.169.254`, `127.0.0.1`,
  la red Docker o servicios internos (Portainer, Postgres, etc.).

**Recomendación**
- En despliegue público, **ignorar** URLs de la config y usar sólo variables de
  entorno del servidor (`COMET_URL`, `MEDIAFUSION_URL`, `AIOSTREAMS_URL`).
- Si se permite override, validar host contra allowlist y bloquear IP privadas/
  link-local con resolución DNS previa.

### SEC-05 · Endpoints sin autenticación (alto)

**Evidencia**
- `/configure` y `/:config/configure` son públicos (`src/index.js:102-108`).
- `/auth/trakt/refresh` acepta cualquier `refresh_token` y devuelve tokens
  (`src/auth/trakt.js:532-543`).
- `/auth/trakt/status?access_token=...` expone el token en query string, que queda
  en logs (`src/auth/trakt.js:545-570`; `public/index.html:632`).

**Impacto**
- Cualquiera en la red/túnel puede generar configuraciones o usar el endpoint de
  refresh como proxy OAuth.
- Tokens en query strings terminan en logs de acceso.

**Recomendación**
- Proteger `/configure` con `CONFIGURE_TOKEN` (header o cookie HttpOnly) o
  Cloudflare Access (sólo para navegador).
- Eliminar `/refresh` público o exigir firma del configId.
- Enviar el token por header `Authorization` o POST, nunca por query.

### SEC-06 · XSS / inyección HTML en páginas de error (medio)

**Evidencia**
- `src/auth/trakt.js:383-389`: `res.send(...${err.message}...)` sin escapar.
- `src/auth/trakt.js:155-195`: interpola `check.message` y la redirect URI.
- `public/index.html:589`: carga `Sortable` desde `cdn.jsdelivr.net` sin SRI ni CSP.

**Impacto**
- Un error de Trakt con contenido controlado podría inyectar HTML/JS.
- Sin CSP, cualquier XSS puede leer `localStorage` (donde vive el token de Trakt).

**Recomendación**
- Escapar todo valor interpolado (`escapeHtml`).
- Añadir `helmet` con CSP base y `script-src` propio; servir Sortable localmente o
  con `integrity` + `crossorigin`.

---

## 4. Hallazgos P1 — Funcionalidad y robustez

| ID | Hallazgo | Evidencia | Impacto | Recomendación |
|----|----------|-----------|---------|---------------|
| FUN-01 | Los tokens de Trakt no se refrescan en modo URL | `src/auth/trakt.js:274-302` sólo refresca con DB; el device flow devuelve sólo `access_token` (`:490-497`); la página no usa `refresh_token` | A los ~90 días el addon deja de funcionar y hay que reinstalar | Guardar `refresh_token` cifrado en servidor y refrescar antes de `expires_at` |
| FUN-02 | `configId` se reasigna al volver a loguear | `ON CONFLICT (user_id) DO UPDATE SET config_id=$1` (`src/auth/trakt.js:67-68`) | La instalación anterior deja de resolver tokens; una TV se rompe al conectar la PC | Un `configId` por dispositivo/config, no por usuario |
| FUN-03 | Las URLs de acción/callback usan `SERVER_URL`, no el origen real | `src/routes/trakt-sync.js:113`; `src/routes/stream.js:134`; `src/index.js:85-92` | Detrás de Túnel/Caddy las acciones apuntan a `http://IP-LAN` y fallan | `app.set('trust proxy', 1)` + `PUBLIC_URL`; usar `req.protocol`/`req.get('host')` |
| FUN-04 | Metadata ignora la `tmdbKey` de la config | `src/routes/meta.js:127-129,145-152` llama `getSeriesMeta(id, language)` sin key | Si no hay `TMDB_API_KEY` en el entorno, `/meta` falla aunque el usuario haya puesto su key | Pasar `config.tmdbKey` a `getSeriesMeta/getMovieMeta` |
| FUN-05 | Series de catálogo pueden devolver IDs `tmdb:` | `src/api/tmdb.js:56` lee `detail.external_ids` sin `append_to_response=external_ids` | `idPrefixes: ['tt']` no cubre esos IDs; el click puede no resolver | Añadir `append_to_response=external_ids` y fallback a `tt` desde Trakt |
| FUN-06 | `ratingsCache` es global de un solo slot | `src/routes/trakt-sync.js:28-36` | Con más de un usuario/dispositivo se pisan las puntuaciones | Cache por `hash(token)` con TTL; mejor en Redis |
| FUN-07 | Watchlist/Recomendaciones tope 100 y sin paginar | `src/api/trakt.js:107-119` | Listas grandes quedan truncadas | Paginar con `page`/`limit` y respetar `skip` |
| FUN-08 | Payloads de `season_watched`/`series_watched` a validar | `src/routes/trakt-sync.js:238-253` | Puede marcar mal o devolver 422 según el endpoint | Probar contra Trakt real; para temporada usar `seasons:[{number}]` sin `episodes` |
| FUN-09 | Esquema DB sin migraciones y `UNIQUE` con NULL | `src/db/postgres.js:47-56` | `UNIQUE(user_id, imdb_id, season, episode)` permite duplicados de películas (NULL≠NULL); sin versionado | Migraciones (node-pg-migrate/Prisma) y `NULLS NOT DISTINCT` o tabla aparte |
| FUN-10 | Carga de `.env` frágil | `src/index.js:7` (`dotenv/config` busca `.env` en cwd); `start-homeserver.bat:35` carga `.env.unified` a mano | `npm start` o Docker no leen `.env.unified`; variables faltantes silenciosas | `env_file: ../.env.unified` en Compose o `dotenv.config({path})` |
| FUN-11 | Errores internos devueltos al cliente | `src/routes/catalog.js:126` devuelve `err.message` | Filtra detalles de Trakt/TMDB | Log interno + mensaje genérico |
| FUN-12 | `id` del manifest incluye la config | `src/manifest.js:78` | IDs largos, addons duplicados por cambio de config, fuga de datos | `id` estable (`com.homeserver.stremio`) y config por ruta |
| FUN-13 | El manifest configurado no valida el Base64 | `src/manifest.js:49-57` devuelve `{}` ante error | Cualquier basura genera un addon “válido” sin catálogos | 400 si no decodifica/valida con Zod |
| FUN-14 | `server-info` y health no reflejan el proxy | `src/index.js:80-92` | El link de configuración puede ser HTTP detrás de HTTPS | Usar `PUBLIC_URL` y cabeceras `X-Forwarded-*` |

---

## 5. Hallazgos P2 — Eficiencia y rendimiento

### PERF-01 · N+1 contra TMDB en catálogos
`src/routes/catalog.js:106-121` hace una llamada a TMDB **por cada ítem** (20 por
página) y `getMovieByTmdbId` no cachea. En una TV con scroll infinito son cientos
de requests por sesión.

**Mejoras**
- Cachear el mapeo `tmdbId → meta` 7-30 días (Redis + memoria).
- Cachear `findByImdb` (hoy se llama en cada `/meta`, `src/routes/meta.js:36`).
- Usar `append_to_response=external_ids,images` y `include_image_language=es,en,null`.
- Limitar concurrencia (p. ej. `p-limit(6)`) para no gatillar 429.

### PERF-02 · Caché en memoria sin límite y TTL incorrecto
`src/middleware/cache.js:3-37`:
- `MEMORY_TTL` fijo de 30 s ignora el `ttlSeconds` de 24 h/7 d. **Sin Redis, la
  metadata se refetcha cada 30 s**.
- El `Map` nunca se poda: crecimiento indefinido (fuga de memoria en semanas).
- `invalidateCache()` sólo borra memoria, no Redis.

**Mejoras**
- `memoryTtl = ttlSeconds ? Math.min(ttlSeconds*1000, MAX) : 30s`.
- LRU con máximo de entradas (p. ej. 5.000) o `lru-cache`.
- Invalidar también en Redis (`SCAN`/`UNLINK` o versión de clave).
- TTLs sugeridos: catálogo 10 min, meta 24 h, arte 7 d, streams 5-10 min, watched 5 min.

### PERF-03 · Claves de caché gigantes y sensibles
`src/routes/stream.js:127` concatena la config Base64 completa (puede ser de varios
KB) en la clave de Redis. Además expone secretos en `KEYS`/logs.

**Mejora**: `sha256(config relevante).slice(0,32)` o `configId`.

### PERF-04 · Timeout secuencial de 15 s + 15 s
`src/routes/stream.js:91-108`: si AIOStreams tarda, se esperan 15 s y recién ahí
se consulta el fallback. Stremio suele cortar antes.

**Mejora**
- Lanzar AIOStreams y fallback en paralelo con *hedged requests* (fallback a los
  2-3 s si AIOStreams no respondió).
- Timeout total 8-10 s; devolver parciales en cuanto lleguen.
- Circuit breaker por backend y cache negativo corto (30 s) para IDs sin streams.

### PERF-05 · Checkmarks descargan todo el historial
`src/routes/meta.js:86` llama `fetchWatchedData` en **cada** apertura de meta; eso
pagina todo el historial de shows y movies. Con 5.000 episodios es costoso.

**Mejora**
- Cachear por usuario un `Set` de `imdb:season:episode` 10 min en Redis.
- Consultar sólo el show actual (`/sync/watched/shows/{id}`) si la API lo permite.
- Invalidar el set al ejecutar una acción (ya se intenta, pero sólo en memoria).

### PERF-06 · Sin compresión, ETag ni keep-alive
No hay `compression`, `etag` explícito ni `Cache-Control` en catálogos/manifest.
Cada request re-serializa JSON grande.

**Mejora**: `compression()`, `etag: true`, `Cache-Control: public, max-age=300`
para catálogo, `max-age=3600` para manifest, y `undici` Agent con keep-alive para
Trakt/TMDB/AIOStreams.

### PERF-07 · Tres llamadas a Trakt por cada rating
`src/routes/trakt-sync.js:43-47` pide movies/shows/episodes en cada render de
acciones cuando `showCurrentRating` está activo.

**Mejora**: cache por usuario 5-10 min y una sola llamada combinada si es posible;
si no, `Promise.allSettled` con timeout y backoff.

### PERF-08 · Imágenes en tamaño original
`src/api/tmdb.js:40,60,108` usa `/original` para backdrops. En TV 4K es pesado.

**Mejora**: `w1280` para background, `w500` poster, `w300` still.

### PERF-09 · Health costoso
`src/index.js:53-78` hace `SELECT 1` + `PING` en cada hit. Uptime Kuma puede
generar carga innecesaria.

**Mejora**: separar `/health/live` (sin IO) y `/health/ready` (con IO, cache 10 s).

---

## 6. Hallazgos P3 — Operación, build y repositorio

> Estado 2026-11-13: OPS-01 a OPS-04, OPS-10 y OPS-13 resueltos. OPS-09 resuelto
> en rotación de logs (faltan límites de memoria); OPS-12 mejorado (23 tests +
> ESLint 8, sin CI); OPS-14 actualizado para el addon.

| ID | Hallazgo | Evidencia | Recomendación |
|----|----------|-----------|---------------|
| OPS-01 | El addon no está en Compose; corre como proceso Node oculto | `start-homeserver.bat:34-35` | Servicio `unified` en `compose/unified.yml` con `restart`, healthcheck, logging y `env_file` |
| OPS-02 | Dockerfile con Node 18 (EOL), root y sin healthcheck | `.build/stremio-unified/Dockerfile:1-21` | `node:22-alpine`, `USER node`, `HEALTHCHECK`, multi-stage simplificado |
| OPS-03 | No hay `.dockerignore`; el contexto incluye `node_modules` | verificado: no existe | Crear `.dockerignore` (node_modules, tests, .env, logs) |
| OPS-04 | `package-lock.json` está ignorado por Git | `.gitignore:58` | Versionar el lockfile; usar `npm ci` reproducible |
| OPS-05 | Imágenes `latest` + Watchtower actualiza todo | `compose/media.yml:24,89`; `monitoring.yml:6-15` | Pinear versiones/digests; Watchtower con `--label-enable` y labels por servicio |
| OPS-06 | Contraseñas de DB hardcodeadas | `media.yml:110,128,155`; `catalog.yml:17,38` | Variables de entorno/secretos, sin valores por defecto |
| OPS-07 | IP LAN hardcodeada en 12+ lugares | `media.yml:100,132,157`; `catalog.yml:34`; `metadata.yml:31`; `trakt-sync.yml:16`; `configs/homepage/services.yaml` | `HOST_IP`/`PUBLIC_URL` única fuente |
| OPS-08 | Puertos publicados en `0.0.0.0` | `infrastructure.yml:11,21-22`; `media.yml:28,93,123`; `catalog.yml:31`; etc. | `127.0.0.1:PUERTO:PUERTO` para admin; sólo el addon por proxy |
| OPS-09 | Sin límites de recursos ni rotación de logs | todos los compose | `logging: {driver: json-file, options: {max-size: "10m", max-file: "3"}}` y `mem_limit`/`deploy.resources` |
| OPS-10 | Arranque destructivo | `start-homeserver.bat:27` hace `docker rm -f` de 18 contenedores | `docker compose up -d` idempotente; no borrar contenedores |
| OPS-11 | Sin CI ni pipeline de imagen | `.github/.gitkeep` | GitHub Actions: lint, test, build, Trivy, push a GHCR |
| OPS-12 | Un solo test y sin config de ESLint | `tests/auth.test.js`; no hay `.eslintrc` | Supertest + nock para rutas; ESLint 9 flat config |
| OPS-13 | Versiones inconsistentes | `package.json:3` (0.1.0), `manifest.js:16` (0.2.0), `index.js:59` (0.1.0) | Una sola fuente (`package.json`) inyectada en build |
| OPS-14 | Documentación desactualizada | `docs/02-Arquitectura.md:42` dice “Sin código propio” | Actualizar arquitectura y diagrama; incluir el addon |
| OPS-15 | Dump SQL de 162 KB en la raíz | `0001_baseline.up.sql` | Mover a `docs/db/` o `migrations/`; no es parte del runtime |
| OPS-16 | `compose/dns.yml` no incluido en el orquestador | `compose/docker-compose.yml:7-14` | Incluirlo o documentar que es opcional |
| OPS-17 | Volúmenes `external` requieren creación manual | `media.yml:173-179` | Script `make bootstrap` que cree red y volúmenes |
| OPS-18 | HTTPS local con cert de `local-ip.co` vence 2026-12-22 | docs/06, `setup-local-https.ps1`, `runbooks/cert-expiry.md` | **No renovable** (el archivo servido sigue siendo el mismo): migrar a Tailscale Funnel o Caddy + sslip.io antes de esa fecha |
| OPS-19 | ~~Sin backups del addon (tokens/config)~~ ✅ Resuelto (F09) | `scripts/backup.sh` respalda unified-db, Redis, volúmenes y `.env*` con cifrado age | Backup diario + verificación mensual (`04-Backups.md`) |
| OPS-20 | ~~Sin observabilidad~~ 🟡 Parcial (F10+F13) | logs + `/metrics` Prometheus protegido + heartbeat | Completar dashboards/alertas en Grafana Cloud |

---

## 7. Lo que ya está bien (no romper)

- **Device Code Flow + PKCE** bien implementado, con preflight y mensajes claros
  (`src/auth/trakt.js`).
- **Degradación elegante**: sin DB/Redis el addon sigue funcionando; catálogos que
  requieren auth devuelven `[]` en vez de 500.
- **Separación por capas** (`api/`, `routes/`, `db/`, `middleware/`) y stacks de
  Compose modulares con red compartida.
- **Documentación operativa** muy completa (`docs/08-Guia-Server.md`) y bitácora.
- **Addon facade**: un solo manifest para catálogos + meta + streams + acciones es
  una buena decisión de producto.
- **Secretos ya ignorados** en el HEAD (aunque queden en el historial: ver SEC-03).

---

## 8. Quick wins (48-72 h, sin reescribir nada)

> **Estado 2026-11-11:** 9 de 10 implementados y validados (23 tests, lint,
> `docker compose config`, build de imagen y smoke test de endpoints). El #1
> sigue bloqueado a la espera de confirmación para rotar claves y reescribir
> el historial Git.

Ordenados por impacto/esfuerzo:

1. ⏸️ **Rotar claves** y limpiar historial Git (`SEC-03`). Bloqueante.
   Requiere acción del usuario (`git filter-repo` reescribe SHAs).
2. ✅ **`app.set('trust proxy', 1)` + `PUBLIC_URL`** y usar el origen de la request
   para acciones/callbacks (`FUN-03`).
3. ✅ **Firmar `/trakt-action` con HMAC + expiración** (`SEC-02`).
4. ✅ **Dockerizar el addon** con `compose/unified.yml`, `env_file`, healthcheck y
   logging; sacar el proceso del `.bat` (`OPS-01/02/09`).
5. ✅ **Corregir la caché** (TTL real + LRU + hash de config) (`PERF-02/03`).
6. ✅ **Cachear `findByImdb` y las llamadas TMDB de catálogo** (`PERF-01`).
7. ✅ **Añadir `helmet`, `compression`, rate limit y límite de body** (`SEC-05/06`).
8. ✅ **Pasar `config.tmdbKey` a meta** y `append_to_response=external_ids` (`FUN-04/05`).
9. ✅ **Versionar `package-lock.json` + `.dockerignore` + Node 22** (`OPS-02/03/04`).
10. ✅ **Unificar decodeConfig/validación** en `src/config.js` con Zod (`FUN-12/13`).

### 8.1 Detalle de lo implementado

| Cambio | Archivos | Validación |
|---|---|---|
| Config validada con Zod, hash estable y `PUBLIC_URL` | `src/config.js` | `tests/config.test.js` |
| Firma HMAC + expiración de acciones | `src/lib/actions.js` | `tests/actions.test.js`, smoke test (firmada 302, manipulada 403, expirada 403) |
| `app.js` testeable + Helmet/CSP, compresión, rate limit, body 256 kb | `src/app.js`, `src/index.js` | `tests/app.test.js`, headers verificados |
| Health liviano y readiness con caché 10 s | `src/app.js` | `GET /health/live` 200, `/health/ready` 200 |
| Manifest con `id` estable y catálogos filtrados | `src/manifest.js` | `tests/manifest.test.js` |
| CSP sin `upgrade-insecure-requests` (la LAN usa HTTP; el enlace de `/configure` vuelve a usar `192-168-...:3443`) | `src/app.js` | test de headers + prueba real en `http://192.168.100.13:3334/configure` |
| `behaviorHints.configuration.link` restaurado en el manifest configurado (botón *Configure* de Stremio) | `src/manifest.js` | `tests/manifest.test.js` |
| Caché L1 LRU + TTL real + invalidación Redis por `SCAN`/`UNLINK` | `src/middleware/cache.js` | tests + revisión |
| TMDB con cachés, `append_to_response=external_ids`, concurrencia 6 | `src/api/tmdb.js`, `src/routes/catalog.js`, `src/routes/meta.js` | tests de rutas |
| Trakt con timeouts, paginación y claves hasheadas | `src/api/trakt.js`, `src/routes/trakt-sync.js` | tests |
| Streams con fallback *hedged* y backends por env | `src/routes/stream.js` | revisión + lint |
| Dockerfile Node 22 non-root + Compose con hardening | `.build/stremio-unified/Dockerfile`, `compose/unified.yml` | `docker compose config`, `docker compose build` |
| `.bat` idempotente (build + up, sin `docker rm -f`) | `start-homeserver.bat` | ejecución real |
| Nuevas variables documentadas | `.env.unified.example` | revisión |

**Pendientes conocidos**

- `SEC-01` (config en URL → `configId` cifrado) queda para la Fase A.
- `FUN-02` (`configId` reasignado) y `FUN-09` (`UNIQUE` con `NULL`) siguen abiertos.
- La ruta `/meta/:type/:id.json` sin configurar todavía usa solo la key de entorno.
- `ACTION_SECRET` se genera en `.env.unified`; en una instalación nueva hay que definirlo.
- Los enlaces de acción viejos devuelven 403; `ALLOW_LEGACY_ACTIONS=true` solo como puente temporal.

---

## 9. Plan de expansión profesional (90 días)

### Fase A — “Sanear” (semanas 1-2)
- Rotación de secretos, limpieza de historial, gitleaks en CI.
- Dockerización + Compose + healthcheck + logs.
- Config por ID en servidor (cifrada) y rutas `/c/:id/...`.
- Tests de contrato para Trakt/TMDB y smoke de rutas.

**Entregable**: addon reproducible, seguro en LAN, listo para túnel.

### Fase B — “Publicar privado” (semanas 3-4)
- Tailscale Serve o Cloudflare Tunnel (sección 10).
- HTTPS gestionado, sin abrir puertos.
- Rate limit, WAF, backups, Uptime Kuma externo.
- `/configure` protegido.

**Entregable**: Stremio en TV/PC usando el addon 24/7 sin PC prendida (si VPS).

### Fase C — “Producto” (semanas 5-8)
- Panel de configuración con login (magic link o Cloudflare Access).
- Multi-dispositivo: un `configId` por dispositivo, revocación.
- Métricas (Prometheus/Grafana Cloud), trazas, alertas.
- CI/CD con GHCR + deploy automático; Renovate/Dependabot.
- Documentación de API y runbook de incidentes.

### Fase D — “Escala” (semanas 9-12, opcional)
- Multi-usuario real (si algún día se comparte): cuotas, aislamiento de caché,
  límites por token, auditoría de acciones.
- Migrar catálogos/metadata a un servicio propio con Postgres y colas.
- Evaluar sustituir AIOStreams por agregación propia (o mantenerlo como upstream).

---

## 10. Cómo llevarlo a la nube (profesional y privado)

### 10.1 Requisito clave: HTTPS y host estable
Stremio **rechaza addons HTTP que no sean `localhost`**. Para TV hace falta una URL
HTTPS estable. Hoy se resuelve con `local-ip.co` + cert manual; eso no escala.

### 10.2 Opción A — Tailscale Serve (recomendada para “privado ya”, 0 €)

**Cómo funciona**: Tailscale crea una red privada (tailnet); `tailscale serve`
publica el addon con un certificado Let's Encrypt válido en
`https://<host>.<tailnet>.ts.net`, sin abrir puertos ni exponerlo a Internet.

**Pasos**
1. Instalar Tailscale en el host que corre Docker (o en el VPS).
2. En el admin de Tailscale, habilitar *HTTPS Certificates* (DNS).
3. Publicar el addon:
   ```bash
   tailscale serve --bg --https=443 http://127.0.0.1:3334
   ```
4. En la TV/PC: instalar Tailscale (Android TV tiene app), iniciar sesión en la
   misma tailnet y abrir:
   ```
   https://<host>.<tailnet>.ts.net/configure
   ```
5. Generar el manifest y instalar con `stremio://`.

**Ventajas**: privado de verdad, TLS válido, sin dominio, sin abrir puertos, sin
coste. **Límite**: la TV debe poder instalar Tailscale. Si no, usar Opción B.

### 10.3 Opción B — Cloudflare Tunnel + dominio (~10 €/año)

**Cómo funciona**: `cloudflared` abre una conexión saliente; Cloudflare termina TLS
y enruta `stremio.tudominio.com` al addon. No se abre ningún puerto.

**Pasos**
1. Dominio en Cloudflare (DNS).
2. Crear túnel en Zero Trust → copiar token.
3. Servicio en Compose:
   ```yaml
   cloudflared:
     image: cloudflare/cloudflared:latest
     restart: unless-stopped
     command: tunnel --no-autoupdate run
     environment:
       - TUNNEL_TOKEN=${CLOUDFLARE_TUNNEL_TOKEN}
   ```
4. Ingress:
   ```yaml
   tunnel: <id>
   credentials-file: /etc/cloudflared/<id>.json
   ingress:
     - hostname: stremio.tudominio.com
       service: http://unified:3334
     - service: http_status:404
   ```
5. DNS: CNAME `stremio` → `<id>.cfargotunnel.com` (proxied).
6. En el addon: `PUBLIC_URL=https://stremio.tudominio.com` y `trust proxy`.
7. **Privacidad**:
   - Cloudflare Access **sólo** para `stremio.tudominio.com/configure*` (Allow tu
     email). Las rutas del addon deben quedar en *Bypass* porque Stremio no puede
     autenticarse contra Access.
   - Añadir WAF/rate limit y, si es posible, regla por país/IP.
   - El secreto real pasa a ser el `configId` aleatorio (no la URL con tokens).

**Ventaja**: funciona en cualquier TV sin instalar nada. **Coste**: dominio.
**Contra**: Cloudflare ve metadatos del tráfico (puede desactivarse con DNS-only +
Caddy, pero entonces necesitás IP pública/Túnel).

### 10.4 Opción C — VPS 24/7 (sin PC local)

**Cuándo**: querés que funcione aunque la PC esté apagada.

**Proveedores**
| Proveedor | Plan | RAM/CPU | Coste | Notas |
|-----------|------|---------|-------|-------|
| Oracle Cloud | Always Free ARM | 4 OCPU / 24 GB | 0 € | Ideal; requiere tarjeta y región con capacidad |
| Hetzner | CX22 | 2 vCPU / 4 GB | ~3,79 €/mes | Fiable, Europa |
| Contabo | VPS S | 4 vCPU / 8 GB | ~5 €/mes | Más RAM, IO variable |
| Fly.io | Pay-as-you-go | 256 MB-1 GB | ~0-5 €/mes | Bueno para el addon solo; volúmenes persistentes |
| Railway/Render | Free/Starter | 512 MB | 0-5 €/mes | Fácil, pero duerme en free |

**Qué correr en el VPS**
- **Mínimo** (recomendado para empezar): `caddy + unified + postgres + redis`
  (~512 MB-1 GB). Los streams se piden a AIOStreams público o a tu AIOStreams
  self-hosted si lo movés también.
- **Completo**: + `aiostreams` (~1 GB). Comet + MediaFusion + Postgres + Redis
  requieren 4-8 GB y 2-4 vCPU; Oracle Free entra, Hetzner CX22 va justo.
- **Híbrido**: catálogos/meta/acciones en VPS; Comet/MediaFusion en casa detrás de
  Túnel. Requiere que casa esté online.

**Compose de producción (esquema)**
```yaml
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
      interval: 30s
      timeout: 5s
      retries: 3
    logging:
      driver: json-file
      options: {max-size: "10m", max-file: "3"}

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
      interval: 10s
      retries: 5

  redis:
    image: redis:8-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    volumes: [redisdata:/data]
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      retries: 5

volumes:
  pgdata:
  redisdata:
  caddy_data:
  caddy_config:
```

**Caddyfile**
```
stremio.tudominio.com {
    encode zstd gzip
    reverse_proxy unified:3334
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
        -Server
    }
}
```

**Seguridad del VPS**
- Sólo 80/443 públicos; SSH por Tailscale o IP allowlist.
- `ufw`/`nftables` + `fail2ban`.
- Updates automáticos; Docker y imágenes pineadas.
- Secretos en `.env` con `chmod 600` o Docker secrets/1Password CLI.
- Backups: `pg_dump` diario + `restic` a Backblaze B2/S3, cifrado, restore probado.
- Monitorización: Uptime Kuma externo o Healthchecks.io + alerta Telegram.
- Logs: `journalctl`/Loki; nunca loggear tokens (redaction).

### 10.5 Comparativa rápida

| Criterio | A. Tailscale | B. Cloudflare Tunnel | C. VPS |
|----------|--------------|----------------------|--------|
| Coste | 0 € | dominio (~10 €/año) | 0-5 €/mes |
| Privacidad | 🟢 total (tailnet) | 🟡 CF ve metadata | 🟢/🟡 según proxy |
| TV sin apps extra | 🔴 requiere Tailscale | 🟢 | 🟢 |
| PC local encendida | sí | sí | **no** |
| Esfuerzo | bajo | medio | medio-alto |
| Recomendado para | ahora, privado | dominio propio | 24/7 sin PC |

**Mi recomendación**: empezar por **A** esta semana (privado y gratis), y cuando
quieras independencia total, mover el stack a **C** (Oracle Free) manteniendo **B**
sólo si querés dominio y acceso desde cualquier TV sin Tailscale.

---

## 11. Checklist de go-live (público o túnel)

- [ ] Claves rotadas y fuera del historial Git.
- [ ] Tokens fuera de la URL; `configId` aleatorio + cifrado en reposo.
- [x] Acciones Trakt firmadas (HMAC) y con expiración.
- [ ] `/configure` protegido; `/refresh` cerrado.
- [x] `trust proxy` + `PUBLIC_URL` correctos (código listo; definir `PUBLIC_URL` al desplegar).
- [ ] HTTPS válido y HSTS.
- [x] Rate limit + body limit + WAF/bot protection (WAF queda a cargo del proxy).
- [x] Allowlist de backends (sin SSRF).
- [x] `helmet` + CSP; sin scripts de CDN sin SRI.
- [x] Cache con TTL y límites; sin secretos en claves.
- [x] Healthchecks + restart + logs rotados.
- [ ] Backups cifrados y restore probado.
- [ ] Monitorización y alertas.
- [ ] Imágenes pineadas; Watchtower selectivo.
- [ ] CI con tests, lint, Trivy y SBOM.
- [x] Documentación/runbook actualizados.
- [ ] Revisión de ToS de Real-Debrid / uso privado.

---

## 12. Anexos

### 12.1 Variables propuestas

```env
# Identidad pública
PUBLIC_URL=https://stremio.tudominio.com
TRUST_PROXY=1

# Configuración en servidor
CONFIG_ENCRYPTION_KEY=<64 hex chars>
CONFIG_TTL_DAYS=365
ACTION_SECRET=<random 32+>
CONFIGURE_TOKEN=<random 32+>

# Backends (sin override por usuario en producción)
AIOSTREAMS_URL=http://aiostreams:3000
COMET_URL=http://comet:8000
MEDIAFUSION_URL=http://mediafusion:8000

# Persistencia
DATABASE_URL=postgres://unified:***@postgres:5432/unified
REDIS_URL=redis://redis:6379

# Límites
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX=120
OUTBOUND_TIMEOUT_MS=8000
```

### 12.2 Comandos útiles

```bash
# Escaneo de secretos
gitleaks detect --source . --verbose

# Limpiar un archivo del historial (¡reescribe SHAs!)
git filter-repo --path .env.unified --invert-paths --force

# Tests del addon
cd .build/stremio-unified && npm ci && npm test

# Build reproducible
docker build --pull -t homeserver-unified:local .
```

### 12.3 Referencias internas
- `docs/08-Guia-Server.md` — operación y troubleshooting.
- `docs/archive/06-Progreso.md` — bitácora de decisiones (Device Flow, HTTPS local).
- `.build/stremio-unified/src/auth/trakt.js` — flujo OAuth.
- `.build/stremio-unified/src/routes/trakt-sync.js` — acciones y payloads Trakt.

---

> **Nota**: los puntos marcados “validar en vivo” (FUN-08, checkmarks) requieren
> probar contra una cuenta real de Trakt; no se pudieron confirmar sólo con el
> código. El resto surge de evidencia directa en archivos y del historial Git.
