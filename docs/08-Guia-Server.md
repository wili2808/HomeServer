# Guía completa del HomeServer

> Última revisión: 2026-12-13
> Entorno: Windows 11 + WSL2 (Ubuntu) + Docker Engine + addon unificado en contenedor.
> **Estado y pendientes:** [`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md).
> ⚠️ El certificado `local-ip.co` de `:3443` vence el **2026-12-22** y no se renueva;
> la ruta de reemplazo es Oracle + Tailscale Funnel ([`11-Guia-Oracle-Cloud.md`](11-Guia-Oracle-Cloud.md)).

---

## 1. Qué hace este servidor

HomeServer es una infraestructura multimedia autoalojada para **Stremio + Trakt + Real-Debrid**.
No descarga películas: agrega torrents, verifica la caché en Real-Debrid y sirve streams,
catálogos y metadata a los clientes de Stremio.

Tiene cuatro capas:

| Capa | Qué aporta |
|---|---|
| Infraestructura | Portainer, Caddy, red Docker `homeserver` |
| Streams | Comet, MediaFusion, AIOStreams |
| Metadata y catálogos | AIOMetadata, addon unificado (Trakt integrado) |
| Gestión | Homepage, Uptime Kuma, Watchtower, addon unificado |

El addon **stremio-unified** (`:3334`) es un *facade*: expone un único manifiesto a Stremio
y por dentro consulta catálogos de Trakt, metadata de TMDB y streams de AIOStreams/Comet/MediaFusion.

---

## 2. Servicios y puertos

### Contenedores Docker

| Servicio | Contenedor | URL desde Windows | URL desde LAN/TV | Puerto host → contenedor |
|---|---|---|---|---|
| Portainer | `portainer` | http://localhost:9000 | http://IP_LAN:9000 | 9000 → 9000 |
| Homepage | `homepage` | http://localhost:3000 | http://IP_LAN:3000 | 3000 → 3000 |
| Uptime Kuma | `uptime-kuma` | http://localhost:3001 | http://IP_LAN:3001 | 3001 → 3001 |
| Caddy | `caddy` | http://localhost:8080 | http://IP_LAN:8080 | 8080 → 80 |
| Comet | `comet` | http://localhost:3336 | http://IP_LAN:3336 | 3336 → 8000 |
| MediaFusion | `mediafusion` | http://localhost:3337 | http://IP_LAN:3337 | 3337 → 8000 |
| AIOMetadata | `aiometadata` | http://localhost:3232 | http://IP_LAN:3232 | 3232 → 3232 |
| AIOStreams | `aiostreams` | http://localhost:3338 | http://IP_LAN:3338 | 3338 → 3000 |
| Addon unificado | `stremio-unified` | http://localhost:3334 | http://IP_LAN:3334 | 3334 → 3334 |
| Cloudflare Tunnel | — | desactivado | — | — |

### Addon unificado

El addon **stremio-unified** corre como un contenedor más (`compose/unified.yml`).
Se construye desde `.build/stremio-unified/Dockerfile` (Node 22 Alpine, usuario
`node`, filesystem de solo lectura, `cap_drop: ALL` y healthcheck). Habla con
AIOStreams/Comet/MediaFusion por nombre de servicio dentro de la red `homeserver`.

| Servicio | URL | Cómo corre |
|---|---|---|
| stremio-unified | http://localhost:3334 | Contenedor `stremio-unified` (build local). Expone `3334:3334`; para la LAN hace falta `portproxy` (lo configura `start-homeserver.bat`). |
| stremio-unified (HTTPS) | https://IP_LAN:3443 | Mismo contenedor, `3443:3443`, con los certificados de `data/unified/certs` montados en `/certs` (solo lectura). |

### Bases de datos y cachés

| Contenedor | Imagen | Para qué |
|---|---|---|
| `comet-db` | PostgreSQL 17 | Comet |
| `mediafusion-db` | PostgreSQL 17 | MediaFusion |
| `unified-db` | PostgreSQL 17 | Configs cifradas del addon (F03) |
| `mediafusion-cache` | Redis 7 | MediaFusion |
| `aiometadata-redis` | Redis 8 | AIOMetadata |
| `comet-db-data`, `mediafusion-db-data` | volúmenes externos | Datos persistentes |
| `unified-db-data` | volumen Docker | Configs cifradas (AES-256-GCM) |
| `aiostreams-data` | volumen Docker | Config de AIOStreams |

> `IP_LAN` en este repo es `192.168.100.13`. Si tu PC cambia de IP, actualizá
> `.env` (`HOST_IP`), `compose/.env`, `compose/media.yml` (`HOST_URL`, `BASE_URL`),
> `compose/metadata.yml` (`HOST_NAME`), `configs/homepage/services.yaml` y
> `configs/caddy/Caddyfile`.

---

## 3. Estructura del proyecto

```
HomeServer/
├── docker-compose.yml          # Wrapper que incluye compose/docker-compose.yml
├── compose/
│   ├── docker-compose.yml      # Orquestador (include de los stacks)
│   ├── infrastructure.yml      # Portainer, Caddy, Cloudflare
│   ├── media.yml               # Comet, MediaFusion, AIOStreams + DBs
│   ├── metadata.yml            # AIOMetadata + Redis
│   ├── monitoring.yml          # Watchtower, Uptime Kuma
│   ├── development.yml         # Homepage
│   ├── unified.yml             # Build de .build/stremio-unified
│   └── dns.yml                 # DNS opcional (no incluido por defecto)
├── .build/
│   ├── stremio-unified/        # Addon unificado (Node/Express + Dockerfile)
│   └── dns-server/             # DNS en Python (resuelve "homeserver")
├── configs/
│   ├── caddy/Caddyfile         # Rutas del reverse proxy
│   └── homepage/               # Dashboard
├── scripts/
│   ├── start/portproxy/backup/restore
│   └── dev-unified.ps1         # Desarrollo del addon unificado
├── data/                       # Datos persistentes (gitignored)
├── backups/                    # Backups (gitignored)
├── .env                        # Secretos para scripts (gitignored)
├── .env.unified                # Entorno del addon unificado (gitignored)
└── compose/.env                # Secretos que lee Docker Compose (gitignored)
```

---

## 4. Primera puesta en marcha

### 4.1 Requisitos

- Windows 11 con WSL2 y Ubuntu instalado.
- Docker Engine dentro de WSL (no Docker Desktop).
- Node.js 20+ **solo para desarrollo local** del addon (tests/lint). El addon en producción corre en su contenedor.
- Git.

Verificar:

```powershell
wsl --status
wsl -u root service docker start
wsl docker version
node --version
```

### 4.2 Variables de entorno

Hay **tres** archivos y cada uno tiene su función:

| Archivo | Lo usa | Contenido |
|---|---|---|
| `.env` | Scripts y referencia | API keys, contraseñas, IP |
| `compose/.env` | Docker Compose | Copia de `.env` (Compose busca `.env` junto al compose) |
| `.env.unified` | Addon unificado | `PORT`, `SERVER_URL`, Trakt, TMDB, URLs de addons |

Primera vez:

```powershell
cd D:\HomeServer
Copy-Item .env.example .env            # editar con tus claves
Copy-Item .env.unified.example .env.unified   # editar con tus claves
Copy-Item .env compose\.env
```

Cada vez que cambies `.env`, sincronizalo con Compose:

```powershell
Copy-Item .env compose\.env
```

Variables mínimas para que todo funcione:

- `REAL_DEBRID_API_KEY`
- `TMDB_API_KEY`
- `COMET_DB_PASSWORD`
- `AIOSTREAMS_SECRET_KEY` (64 caracteres hex)
- `MEDIAFUSION_API_PASSWORD` / `MEDIAFUSION_SECRET_KEY`

En `.env.unified`:

- `TRAKT_CLIENT_ID` / `TRAKT_CLIENT_SECRET`
- `TMDB_API_KEY`
- `SERVER_URL` (IP LAN: a dónde vuelve el navegador tras el login y host de la URL de instalación)
- `TRAKT_REDIRECT_URI` (loopback: `http://localhost:3334/auth/trakt/callback`)

> **Fase 1 (estabilidad).** `.env.unified.example` incorpora knobs nuevos con
> valores por defecto seguros: `BIND_HOST` (poner `127.0.0.1` si hay proxy/túnel
> delante), `STREAM_TOTAL_TIMEOUT_MS=8000`, `STREAM_PROVIDER_TIMEOUT_MS=5000`,
> `STREAM_NEGATIVE_CACHE_TTL=60`, `STREAM_STALE_TTL=1800`,
> `BREAKER_FAILURE_THRESHOLD`/`BREAKER_COOLDOWN_MS`,
> `REDIS_CONNECT_TIMEOUT_MS`/`REDIS_MAX_RETRY_DELAY_MS`,
> `TRAKT_TIMEOUT_MS=8000`, `FANART_TIMEOUT_MS=2500`, `RPDB_TIMEOUT_MS=1000` y
> `META_DEADLINE_MS=6000`. No hace falta definirlos para migrar; sólo cambian el
> comportamiento si querés ajustarlos.
>
> **Fase 2 (eficiencia).** `TRAKT_MAX_CONCURRENCY=4`, `TMDB_MAX_CONCURRENCY=8` y
> `API_QUEUE_LIMIT=500` acotan cuántos pedidos simultáneos se hacen a cada API.
> Los valores por defecto alcanzan para 3-4 clientes; subilos sólo si ves colas
> largas en los logs y el upstream no devuelve 429. La caché de respuesta usa
> `CATALOG_CACHE_TTL=120`/`CATALOG_STALE_TTL=300` y
> `META_ROUTE_CACHE_TTL=600`/`META_ROUTE_STALE_TTL=1800`; `CACHE_MAX_ENTRY_BYTES`
> evita que una ficha enorme se guarde en memoria.

### 4.3 Crear red y volúmenes (solo la primera vez)

```powershell
wsl docker network create homeserver
wsl docker volume create homeserver_comet-db-data
wsl docker volume create homeserver_mediafusion-db-data
```

Sin esto, `docker compose up` falla porque `media.yml` declara esos volúmenes como `external: true`.

### 4.4 Arrancar todo

**Opción rápida (recomendada):**

```powershell
D:\HomeServer\start-homeserver.bat
```

El script se auto-eleva a administrador y hace:

1. `wsl -u root service docker start`
2. `docker compose build stremio-unified` + `docker compose up -d --remove-orphans`
   (idempotente: no borra contenedores ni volúmenes)
3. Configura `portproxy` (incluye 3334 y 3443) para acceder desde la LAN
4. Verifica que el contenedor `stremio-unified` esté corriendo (healthcheck)
5. Reinicia Uptime Kuma para refrescar la caché DNS de los contenedores

**Opción manual:**

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml build stremio-unified && docker compose -f compose/docker-compose.yml up -d"
```

La primera vez tarda porque construye `stremio-unified`.

### 4.5 Firewall (una vez, como administrador)

```powershell
D:\HomeServer\scripts\firewall-rules.bat
```

Abre los puertos `3000 3001 3232 3334 3336 3337 3338 3443 8080 9000`.
Sin esto la TV no puede conectarse aunque `portproxy` esté configurado.

### 4.6 Addon unificado

El `start-homeserver.bat` lo construye y lo levanta como contenedor. Logs:

```powershell
wsl docker logs -f stremio-unified
```

Verificar salud:

```powershell
curl.exe -s http://localhost:3334/health/live
curl.exe -s http://localhost:3334/health/ready
```

Para desarrollo con hot-reload (proceso Node local, sin contenedor):

```powershell
D:\HomeServer\scripts\dev-unified.ps1
```

Para probarlo manualmente:

```powershell
cd D:\HomeServer\.build\stremio-unified
npm install
$env:ENV_FILE = "..\..\.env.unified"; node src/index.js
```

> Para desarrollo local hace falta Node 20+. El contenedor ya trae Node 22 y lee
> `.env.unified` vía `env_file` (opcional). Si ese archivo no existe, arranca con
> valores por defecto y emite advertencias de seguridad.

---

## 5. Arranque diario, parada y logs

### Arrancar

```powershell
wsl -u root service docker start
D:\HomeServer\start-homeserver.bat
```

### Parar

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml down"
```

El `docker compose down` detiene también el contenedor `stremio-unified`. Para
detener solo el addon:

```powershell
wsl docker stop stremio-unified
```

### Reiniciar un solo servicio

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml up -d --force-recreate comet"
```

### Ver estado

```powershell
wsl docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
wsl docker compose -f compose/docker-compose.yml ps
```

### Logs

```powershell
wsl docker logs -f comet
wsl docker logs -f mediafusion
wsl docker logs -f stremio-unified
wsl docker logs -f aiostreams
wsl docker logs -f caddy
```

Todos a la vez:

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml logs -f --tail=100"
```

Addon unificado:

```powershell
wsl docker logs -f stremio-unified
wsl docker logs --tail 100 stremio-unified
```

---

## 6. Dónde ver todo

### 6.1 Dashboard (Homepage)

```
http://localhost:3000
```

Agrupa todos los servicios con enlaces, iconos y widgets de CPU/RAM/disco.
Los enlaces están en `configs/homepage/services.yaml`. Si agregás un servicio, editalo ahí.

### 6.2 Portainer (gestión de contenedores)

```
http://localhost:9000
```

Desde acá podés ver logs, reiniciar, inspeccionar variables y volúmenes.
La contraseña inicial sale de `PORTAINER_ADMIN_PASSWORD`.

### 6.3 Uptime Kuma (monitoreo)

```
http://localhost:3001
```

Monitores recomendados (usar nombres de contenedor, no localhost):

| Monitor | URL |
|---|---|
| Comet | `http://comet:8000/health` |
| MediaFusion | `http://mediafusion:8000/health` |
| AIOMetadata | `http://aiometadata:3232/health` |
| AIOStreams | `http://aiostreams:3000/manifest.json` |
| HomeServer Unified | `http://192.168.100.13:3334/health` |

### 6.4 Addons en Stremio

| Addon | Página de configuración | Manifiesto |
|---|---|---|
| HomeServer Unified | `http://IP_LAN:3334/configure` | `http://IP_LAN:3334/manifest.json` |
| Comet | `http://IP_LAN:3336/configure` | `http://IP_LAN:3336/manifest.json` |
| MediaFusion | `http://IP_LAN:3337/configure` | `http://IP_LAN:3337/manifest.json` |
| AIOMetadata | `http://IP_LAN:3232/configure` | `http://IP_LAN:3232/manifest.json` |
| AIOStreams | `http://IP_LAN:3338/` | `http://IP_LAN:3338/manifest.json` |

### 6.5 Caddy

```
http://localhost:8080
```

Rutas útiles:

| Ruta | Destino |
|---|---|
| `/app/*` | Frontend parcheado de MediaFusion |
| `/comet/*` | Comet |
| `/metadata/*` | AIOMetadata |
| `/aiostreams/*` | AIOStreams |
| `/homepage/*` | Homepage |
| `/uptime/*` | Uptime Kuma |
| `/portainer/*` | Portainer |
| `/*` | MediaFusion (catch-all) |

> Las rutas por *subpath* no funcionan bien como addons de Stremio.
> Para eso hacen falta subdominios y un dominio real.

---

## 7. Configurar Stremio

### 7.1 Addon unificado (recomendado)

1. Abrí `http://IP_LAN:3334/configure`.
2. Conectá Trakt (**Conectar con código** es lo más simple).
3. Completá `TMDB API Key` (obligatoria), RPDB y Fanart (opcionales).
4. Pegá la **URL de instalación de AIOStreams** (la que copia AIOStreams en su configuración).
5. Elegí catálogos, fuentes de respaldo y acciones de Trakt.
6. Pulsá **Generar enlace de instalación**.
7. Instalalo de una de estas dos formas:

**A. En tu cuenta de Stremio (recomendado para LAN/TV).**
   Completá email y contraseña de Stremio y pulsá **Instalar en mi cuenta**.
   El addon se guarda en tu colección y se sincroniza con la PC y la TV
   (siempre que usen la misma cuenta). Las credenciales van directo a
   `api.strem.io`, no pasan por este servidor.

**B. Enlace `stremio://`.**
   Solo sirve si el addon está publicado por **HTTPS** (dominio o túnel), o si
   Stremio corre en la misma PC y usás `localhost`.

> **Por qué falla `stremio://` con la IP LAN.** Stremio exige HTTPS para todo
> addon que no sea `localhost` (política de seguridad, no es un bug del addon).
> Un `stremio://192.168.100.13:3334/...` se interpreta como `https://...:3334`
> y devuelve *failed to fetch*. El servidor responde bien por HTTP; el que
> bloquea es Stremio. La opción A evita el problema sin certificados.

#### Qué poner en cada campo de `/configure`

| Campo | ¿Obligatorio? | Qué poner |
|---|---|---|
| **Trakt** → *Conectar con código* | Recomendado | Pulsá el botón, abrí <https://trakt.tv/activate> e ingresá el código. Habilita watchlist, recomendaciones, vistos y puntuaciones. |
| **TMDB API Key** | **Sí** | Se obtiene gratis en <https://www.themoviedb.org/settings/api> (tipo *Developer*, plan gratuito). Es la clave v3 (`a1b2c3...`). |
| **RPDB API Key** | No | <https://rpdbkey.com/> → dashboard. Mejora los posters (4K/ratings). |
| **Fanart.tv API Key** | No | <https://fanart.tv/get-an-api-key/>. Agrega logos HD. |
| **URL de instalación de AIOStreams** | No (recomendado) | Ver abajo. Si la dejás vacía, se usan Comet y MediaFusion. |
| **Comet / MediaFusion** | No | Dejalos activados: ya están configurados con Real-Debrid en `compose/media.yml`. |
| **Catálogos** | Al menos uno | Marcá los que quieras ver en el inicio de Stremio. Los de watchlist/recomendaciones/vistos necesitan Trakt. |
| **Acciones Trakt** | No | Orden de los botones en la lista de streams. Los valores por defecto están bien. |
| **Puntuaciones** | No | `Habilitar puntuaciones` y `Eliminar puntuación` vienen activos. |
| **Estado de Visto** | No | `Mantener solo el último estado visto` evita duplicados. |
| **Token de acceso** | No | Se autocompleta al conectar Trakt. Solo se pega a mano si ya tenés un `access_token`. |
| **Dirección del addon** | Automática | Se completa con `PUBLIC_HTTPS_URL` (`https://192-168-100-13.my.local-ip.co:3443`). |

#### URL de instalación de AIOStreams

Ese campo no es una URL inventada: es la que genera AIOStreams al configurarlo.

1. Abrí <http://192.168.100.13:3338> (AIOStreams).
2. Si pide login: usuario `admin`, contraseña = valor de `AIOSTREAMS_SECRET_KEY`
   en `.env`.
3. Revisá que Real-Debrid esté tomado (ya viene por `REAL_DEBRID_API_KEY`) y
   elegí los addons/proveedores que quieras.
4. Guardá y pulsá **Install** / **Copy manifest URL** (o *Copy install URL*).
5. Pegá la URL completa en el campo. Tiene esta forma:

   ```
   http://192.168.100.13:3338/stremio/<uuid>/<config>/manifest.json
   ```

El addon unificado **solo extrae `<uuid>` y `<config>`**; el host lo ignora y
usa `AIOSTREAMS_URL` (por defecto `http://localhost:3338`). Por eso funciona
aunque AIOStreams te dé la URL con otra IP.

Si preferís no configurar AIOStreams, dejá el campo vacío: el addon consulta
Comet y MediaFusion como respaldo (verificado con Real-Debrid: devuelven
streams). AIOStreams se consulta primero y, si responde, no se llaman los
respaldo.

> Cada cambio de configuración genera una URL nueva. Después de regenerarla hay
> que reinstalar el addon en la TV (Stremio no actualiza la config instalada).
>
> Desde la v0.3.0 el `id` del addon es estable (`com.homeserver.stremio`). Si
> tenías instalada una versión anterior, desinstalala y reinstalá una vez: así
> Stremio no muestra dos addons duplicados. Los enlaces de acción de Trakt viejos
> (sin firma) dejan de funcionar; solo por migración se puede poner
> `ALLOW_LEGACY_ACTIONS=true` y luego volver a `false`.

> **El addon viejo `trakt-sync` (`:3333`) se retiró del stack.** Era el upstream
> *Trakt Sync & Rate v2.4.0* y su OAuth exige `client_secret`; las apps nuevas de
> Trakt (PKCE/device flow) no muestran secret, así que nunca podría conectarse.
> Lo mismo aplica a `trakt-catalog` (`:3335`): sus funciones ya están en el
> unificado. Si quedaron instalados en Stremio, desinstalalos y dejá solo
> `HomeServer Unified`.
>
> Si al hacer clic en “Marcar como Visto” ves un `403`, revisá los logs del
> contenedor. Un enlace expirado es lo más común cuando Stremio mantiene la
> lista de streams abierta mucho tiempo; desde la v0.3.1 la validez es de 7 días
> (`ACTION_TTL_SECONDS`, configurable).
>
> **Checkmarks de vistos (junio 2026):** Trakt dejó de devolver el desglose de
> temporadas/episodios en `/users/me/watched/shows` salvo que se pida
> `extended=progress` (con tope de 100 ítems por página). El addon ya lo solicita
> y pagina todo el historial; sin eso, las series se veían sin ✔️ aunque
> estuvieran vistas en Trakt.
>
> **Checkmarks en películas y catálogos:** además de la ficha (`meta`), el addon
> prefija el nombre con ✔️ en los catálogos. La app de PC de Stremio arma la
> cabecera con el preview del catálogo, así que sin esto el check de una película
> no se veía en PC (en la TV sí). Si el título tiene logo de Fanart, la ficha
> muestra la imagen y oculta el texto: para las películas vistas se omite el logo.
> Las respuestas de `meta` van con `Cache-Control: private, no-store` para que al
> marcar/desmarcar no se siga viendo el estado viejo desde la caché del cliente.
>
> **Anti-duplicado en acciones:** la app de PC de Stremio abre el enlace de la
> acción con `libmpv`, que hace varias peticiones seguidas (unos 3 `GET` por
> clic). Para que un solo clic no registre varios “plays” en Trakt, una misma
> acción se ignora si se repite dentro de `ACTION_DEDUPE_MS` (10 s por defecto).
> La ventana es por acción y nota: cambiar la puntuación (2/10 → 8/10) sí se
> aplica, solo se descartan los `GET` repetidos idénticos del mismo clic.
> Los `HEAD` (sondeos de Stremio) responden `405` y nunca ejecutan la acción;
> marcar/desmarcar seguido sí funciona porque cada acción distinta libera a las
> demás del mismo ítem al completarse.
>
> **Puntuaciones:** se envían a `POST /sync/ratings` con `rated_at` (ahora) para
> que Trakt conserve la fecha real del voto. Con “Marcar automáticamente como
> visto al puntuar” activo, el primer voto agrega un play y los siguientes
> cambios de nota dentro de 5 min (`AUTOMARK_WINDOW_MS`) no suman más plays.
> Cada respuesta de `/sync/*` se loguea resumida (`added` / `deleted` /
> `not_found`): si Trakt ignora un ítem se ve ahí, aunque responda `2xx`.
> “Puntuación actual en Stremio” está desactivada por defecto; activala en
> `/configure` si querés ver el ⭐ con tu nota en las acciones.
>
> **Caché:** el addon cachea en memoria (5 min) el historial de vistos y usa
> *single-flight* para que varios pedidos simultáneos de la misma clave hagan una
> sola llamada a Trakt/TMDB. Al marcar o desmarcar se invalidan las claves del
> usuario (`watched_*`, `ratings_*`) y se descarta cualquier respuesta que se
> estuviera calculando con datos viejos.

#### HTTPS local para instalar en la TV (sin dominio ni cuentas)

Para que el enlace `stremio://` funcione en la TV sin pasar por la cuenta de
Stremio, el addon se publica por HTTPS dentro de la LAN usando
[local-ip.co](https://local-ip.co/):

- El nombre `192-168-100-13.my.local-ip.co` resuelve a `192.168.100.13`
  (tráfico solo en la LAN, no sale a Internet).
- El certificado wildcard `*.my.local-ip.co` lo emite GlobalSign, así que
  Stremio lo acepta como HTTPS válido.

Preparación en un paso:

```powershell
.\scripts\setup-local-https.ps1
```

El script:

1. Descarga `server.pem`, `chain.pem` y `server.key` en `data\unified\certs`.
2. Arma el `fullchain.pem` (hoja + intermedio).
3. Agrega a `.env.unified`:

   ```env
   HTTPS_PORT=3443
   TLS_CERT=D:\HomeServer\data\unified\certs\fullchain.pem
   TLS_KEY=D:\HomeServer\data\unified\certs\server.key
   PUBLIC_HTTPS_URL=https://192-168-100-13.my.local-ip.co:3443
   ```

4. Abre TCP 3443 en el firewall (requiere consola de administrador).
5. Reinicia el addon y verifica `https://...:3443/health`.

Después abrí la configuración por HTTPS:

```
https://192-168-100-13.my.local-ip.co:3443/configure
```

> En la versión dockerizada, `compose/unified.yml` monta `data/unified/certs`
> en `/certs` (solo lectura) y fuerza `HTTPS_PORT=3443`, `TLS_CERT=/certs/fullchain.pem`
> y `TLS_KEY=/certs/server.key`. Las rutas de Windows del `.env.unified` quedan
> para ejecución local con `dev-unified.ps1`. Si faltan los certificados, el
> contenedor arranca igual y solo desactiva HTTPS con una advertencia.

Generá el enlace y usalo en la TV: `stremio://192-168-100-13.my.local-ip.co:3443/<config>/manifest.json`.

> **Limitaciones.** La clave privada del certificado es pública (cualquiera
> puede descargarla), así que cifra el tránsito pero no autentica al servidor:
> no expongas el puerto 3443 a Internet. Algunos routers bloquean la resolución
> de nombres públicos hacia IPs privadas (*DNS rebinding protection*); si la TV
> no resuelve el nombre, agregá `192-168-100-13.my.local-ip.co` en el DNS del
> router apuntando a `192.168.100.13`. El certificado vence el 22/12/2026 y no
> se renueva reejecutando el script (el archivo de `local-ip.co` es uno solo y
> compartido): para seguir con HTTPS hay que migrar a Tailscale Funnel o Caddy +
> sslip.io antes de esa fecha.

La configuración viaja comprimida en la URL; no hay base de datos obligatoria.

#### Credenciales de Trakt

Trakt cambió su registro de apps:

- Portal nuevo: <https://app.trakt.tv/settings/apps/api>
- **No hace falta VIP.** Alcanza con verificar una cuenta de **GitHub** desde el
  panel de desarrollador y crear una app de tipo **Development**.
- Las apps nuevas pueden no tener Client Secret.

**Método recomendado: código de dispositivo (Device Code Flow).**
En `/configure` pulsá **Conectar con código**, abrí
<https://trakt.tv/activate> en el teléfono o PC e ingresá el código corto que
muestra la página. No usa redirect URI ni Client Secret, y es el método que
Trakt recomienda para TVs.

**Método alternativo: navegador (PKCE).**
Registrá esta redirect en la app de Trakt:

```
http://localhost:3334/auth/trakt/callback
```

Trakt solo acepta redirects HTTPS o loopback (`localhost`/`127.0.0.1`). Un
`http://192.168.100.13:3334/...` es rechazado.

`.env.unified` mínimo:

```env
SERVER_URL=http://192.168.100.13:3334
TRAKT_CLIENT_ID=<client id de la app>
TRAKT_CLIENT_SECRET=
TRAKT_REDIRECT_URI=http://localhost:3334/auth/trakt/callback
# Obligatorio en producción: firma HMAC de las acciones de Trakt.
ACTION_SECRET=<openssl rand -hex 32>
# Validez de los enlaces de acción (segundos). Default 604800 (7 días).
ACTION_TTL_SECONDS=604800
# Opcional: URL pública si hay túnel/proxy (tiene prioridad sobre SERVER_URL).
PUBLIC_URL=
# 1 sólo si hay un proxy de confianza delante (Caddy/Cloudflare/Tailscale).
# Con los puertos publicados directamente en la LAN, dejar 0.
TRUST_PROXY=0
# Opcional: protege /configure y /api/server-info. El login del panel usa el
# token (formulario o X-Configure-Token); también se puede abrir una vez
# /configure?token=... y se canjea por una cookie de sesión firmada.
CONFIGURE_TOKEN=
# Opcional: clave HMAC de la cookie de sesión del panel (si falta se deriva del token).
SESSION_SECRET=
# Validez de la sesión del panel en segundos (default 7200 = 2 h).
SESSION_TTL_SECONDS=7200
# Rate limit del login del panel (intentos/minuto).
LOGIN_RATE_LIMIT_MAX=10
```

Para actualizar las credenciales y reiniciar el addon en un paso:

```powershell
.\scripts\set-trakt-creds.ps1
```

El script pide el Client ID (y opcionalmente el Secret), actualiza
`.env.unified`, reinicia el contenedor de `:3334` y consulta
`/auth/trakt/diagnose`. Si Trakt no reconoce el Client ID, lo indica antes de
que abras la página de error.

> El token de Trakt viaja dentro de la URL de instalación. La TV no necesita
> autenticarse: solo abre esa URL.

### 7.2 Addons individuales

Se pueden usar por separado, pero el unificado ya los orquesta:

1. **AIOMetadata** (`:3232/configure`): elegir `es-ES`, TMDB, Fanart, RPDB y guardar.
2. **AIOStreams** (`:3338`): configurar Real-Debrid, ordenar fuentes y copiar la URL de instalación.
3. **Comet** (`:3336/configure`): Real-Debrid y scrapers.
4. **MediaFusion** (`:3337/configure`): Real-Debrid y catálogos.

> Los addons legacy **trakt-sync** (`:3333`) y **trakt-catalog** (`:3335`) se
> retiraron del stack: las acciones de Trakt (visto, puntuar, watchlist) y los
> catálogos de Trakt ya los cubre el unificado.

### 7.3 Orden recomendado en Stremio

1. HomeServer Unified (catálogos + meta + streams + acciones de Trakt)
2. AIOMetadata (si usás metadata por separado)
3. AIOStreams / Comet / MediaFusion (como respaldo)

> Si usás el unificado, podés desinstalar los addons individuales para evitar
> catálogos y streams duplicados. Cinemeta debe quedar desactivado si usás
> AIOMetadata o el unificado para metadata en español.

---

## 8. Cómo testear

### 8.1 Tests automáticos (addon unificado)

```powershell
cd D:\HomeServer\.build\stremio-unified
npm test
```

Modo watch:

```powershell
npm run test:watch
```

Un archivo concreto:

```powershell
npm test -- tests/auth.test.js
```

El script usa `node --experimental-vm-modules` porque el proyecto es ESM.

Estado actual: **231 tests en 31 suites** (227 passed, 4 skipped; config, firma HMAC,
manifest, rutas HTTP, Trakt, caché, breaker, timeouts, limiter, seguridad,
sesión del panel, login rate limit y contratos de APIs).

**Tests de contrato (sin red, mocks de `fetch`):**

```powershell
npm run test:contract
```

Cubren Trakt (paginación, ventanas `skip/limit`, 401/500, Device Code Flow y
refresh de tokens), TMDB (find, detalle de película/serie, temporadas, 429),
RPDB (200/403/404/timeout) y Fanart (fallbacks de logo). No requieren secretos
ni conexión; son los que corren en CI.

**Integración real (manual, opcional):**

```powershell
$env:LIVE_API_TESTS = "1"
npm run test:integration
```

Golpea las APIs reales usando `../../.env.unified` (TMDB, Trakt, RPDB, Fanart).
No corre por defecto ni en CI: sin `LIVE_API_TESTS` los 4 tests quedan
`skipped`. Usalo sólo cuando cambie un contrato externo o se roten las claves.

GitHub Actions corre en cada push/PR (`.github/workflows/ci.yml`):

1. `gitleaks` sobre el historial completo (falla si aparece un secreto).
2. `npm ci` + lint + **231 tests** con cobertura (artifact).
3. `npm audit --omit=dev --audit-level=critical`.
4. Build de la imagen + **Trivy** (falla en HIGH/CRITICAL, `ignore-unfixed`).
5. **SBOM** SPDX con Syft (artifact).
6. En `master`/tags: push a `ghcr.io/<owner>/homeserver-unified` con tags `sha`,
   `latest` y semver.

> La imagen final elimina `npm`, `npx` y `corepack` (no se usan en runtime):
> eso bajó el escaneo de **35 HIGH/CRITICAL a 0**.

> **Si un run falla en segundos sin ejecutar ningún step** con el mensaje
> `The job was not started because your account is locked due to a billing
> issue`, el problema no es el workflow: la cuenta de GitHub está bloqueada
> por facturación. Se destraba en <https://github.com/settings/billing>
> (método de pago, facturas pendientes, límite de gasto); luego se relanza
> el run con **Re-run all jobs** o con un push nuevo.
>
> Mientras la cuenta siga bloqueada, correr los mismos gates en local antes de
> cada push:
>
> ```powershell
> powershell -ExecutionPolicy Bypass -File D:\HomeServer\scripts\ci-local.ps1
> ```
>
> El script replica gitleaks, `npm ci`, lint, tests + cobertura, `npm audit`,
> build de la imagen y Trivy. Usar `-SkipImage` para saltear Docker o
> `-SkipSecrets` si el historial ya está limpio.

Lint (ESLint 8, configuración en `.eslintrc.cjs`):

```powershell
cd D:\HomeServer\.build\stremio-unified
npm run lint
```

Validar que la imagen Docker compila:

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml build stremio-unified"
```

### 8.2 Health checks

```powershell
curl.exe -s http://localhost:3334/health/live    # liveness (sin IO)
curl.exe -s http://localhost:3334/health/ready   # readiness (DB/Redis si están configurados)
curl.exe -s http://localhost:3334/manifest.json
curl.exe -s http://localhost:3336/health
curl.exe -s http://localhost:3337/health
curl.exe -s http://localhost:3232/health
```

Para ver solo el código HTTP:

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" http://localhost:3336/health
```

Para ver JSON formateado:

```powershell
Invoke-RestMethod http://localhost:3334/health | ConvertTo-Json -Depth 5
```

### 8.3 Verificar la Fase 1 (estabilidad)

Los cambios de código **no se aplican solos**: hay que reconstruir la imagen.
`up -d` sin `build` reutiliza la imagen anterior.

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml build stremio-unified && docker compose -f compose/docker-compose.yml up -d --force-recreate stremio-unified"
```

Después, en este orden:

**a) Salud y flags de seguridad**

```powershell
curl.exe -s http://localhost:3334/health/ready
```

Esperado: `status: "ok"`, `healthy: true`, `degraded: false` y el bloque
`security` con `actionSecret`, `configureToken`, `publicUrl` y `trustProxy`
según tu `.env.unified`. Si ves `status: "degraded"` con `redis.ok: false`, el
addon sigue sirviendo desde memoria (sólo pasa si definiste `REDIS_URL`). Si
`status: "error"`, el problema es Postgres (HTTP 503).

**b) Deadline de `/stream`**

```powershell
curl.exe -s -o NUL -w "http=%{http_code} total=%{time_total}s`n" "http://localhost:3334/stream/movie/tt0111161.json"
```

Esperado: `http=200` y `total` por debajo de **8 s** incluso con un proveedor
caído. Repetilo 3 veces: la segunda y la tercera deben ser casi instantáneas
(caché L1 en memoria).

**c) Cabeceras de caché**

```powershell
curl.exe -s -D - -o NUL "http://localhost:3334/stream/movie/tt0111161.json" |
  Select-String "HTTP/|cache-control"
```

Esperado: `Cache-Control: private, max-age=120, stale-while-revalidate=300`.

**d) Circuit breaker**

```powershell
wsl docker stop comet
# 3 peticiones seguidas para superar BREAKER_FAILURE_THRESHOLD (default 3)
1..3 | ForEach-Object { curl.exe -s -o NUL -w "%{time_total}s`n" "http://localhost:3334/stream/movie/tt0111161.json" }
wsl docker logs --tail 40 stremio-unified | Select-String "BREAKER"
wsl docker start comet
```

Esperado: `[BREAKER] Comet: abierto tras 3 fallos (cooldown 30000ms)`. Las
peticiones siguientes ya no pagan los 5 s de timeout de Comet. Al levantarlo y
esperar el cooldown, la primera petición de prueba devuelve
`[BREAKER] Comet: cerrado`.

**e) Caché negativa**

Pedí dos veces un título sin streams y compará el tiempo de la primera contra
la segunda. La segunda se sirve de memoria durante 60 s
(`STREAM_NEGATIVE_CACHE_TTL`) sin volver a consultar proveedores.

**f) Catálogo y metadata tolerantes a fallos**

```powershell
curl.exe -s -o NUL -w "catalog=%{http_code}`n" "http://localhost:3334/catalog/movie/trending_movies.json"
curl.exe -s -o NUL -w "meta=%{http_code}`n"    "http://localhost:3334/meta/movie/tt0111161.json"
```

Esperado: **200** en ambos. Si Trakt falla, el catálogo devuelve `metas: []`
con 200 y deja `[CATALOG] watched marks ...` en los logs; no un 500. `/meta`
tiene 6 s de presupuesto (`META_DEADLINE_MS`) y, si se agota, devuelve la
metadata base de TMDB.

**g) Paginación de catálogos (Fase 2)**

```powershell
curl.exe -s -o NUL -w "skip4000=%{http_code} total=%{time_total}s`n" "http://localhost:3334/catalog/movie/trending_movies/skip=4000.json"
```

Esperado: 200 y una latencia parecida a `skip=0`. Antes ese pedido descargaba
hasta 1.000 ítems de Trakt para mostrar 20; ahora pide una sola página.

Repetí el mismo comando: la segunda respuesta debe ser casi instantánea
(caché de respuesta) y no generar tráfico nuevo a Trakt/TMDB. `/meta` mantiene
`Cache-Control: private, no-store` aunque el servidor lo cachee 10 min: la
cabecera evita que Stremio muestre checkmarks viejos.

**h) Redis (opcional)**

Sólo si `REDIS_URL` está definido. Pará el contenedor de Redis y mirá:

```powershell
wsl docker logs --tail 20 stremio-unified | Select-String "REDIS"
```

Esperado: `[REDIS] Reintentando en ...ms` sin que el addon deje de responder.
`/health/ready` pasa a `degraded` (HTTP 200) y vuelve solo al levantar Redis.

### 8.4 Verificar los manifiestos

Todos los addons deben devolver un JSON con `id`, `version`, `resources` y `catalogs`:

```powershell
$addons = 3334,3336,3337,3232,3338
foreach ($p in $addons) {
    try {
        $m = Invoke-RestMethod "http://localhost:$p/manifest.json" -TimeoutSec 10
        "{0}: OK -> {1}" -f $p, $m.name
    } catch {
        "{0}: ERROR -> {1}" -f $p, $_.Exception.Message
    }
}
```

### 8.5 Verificar contenedores

```powershell
wsl docker ps --format "table {{.Names}}\t{{.Status}}"
```

Todos deben estar `Up`. Si alguno está `Restarting`, revisá sus logs.

Límites del addon (Fase 2):

```powershell
wsl docker inspect stremio-unified --format "mem={{.HostConfig.Memory}} cpus={{.HostConfig.NanoCpus}} pids={{.HostConfig.PidsLimit}}"
```

Esperado: `mem=536870912` (512 MB), `cpus=1500000000` (1,5), `pids=256`.
Si el contenedor reinicia en bucle con `OOMKilled` en `docker inspect`,
subí `mem_limit` y `--max-old-space-size` en `compose/unified.yml`.

### 8.6 Prueba funcional en Stremio

1. Instalar el addon unificado.
2. Abrir **Discover** y comprobar que aparecen los catálogos de Trakt.
3. Abrir una película y verificar:
   - poster en español,
   - sinopsis,
   - streams de Comet/MediaFusion/AIOStreams,
   - acciones de Trakt (✅, ⭐, 📥).
4. Abrir una serie y verificar los ✔️ por episodio.
5. Reproducir un stream y confirmar que Real-Debrid responde.

### 8.7 Probar backup y restore

```powershell
powershell -ExecutionPolicy Bypass -File D:\HomeServer\scripts\backup.ps1
```

Genera `backups\homeserver-backup-<fecha>.tar.gz` (+ `.sha256`) con `unified-db`,
Redis, volúmenes de AIOStreams/AIOMetadata, `.env`, `configs/` y certificados.
Comet/MediaFusion se respaldan con `--all-dbs` (son cachés de varios GB).

Verificar el último backup (checksum + restore de prueba en un Postgres temporal):

```powershell
wsl -e bash scripts/verify-backup.sh --latest --full
```

Restaurar el más reciente:

```powershell
powershell -ExecutionPolicy Bypass -File D:\HomeServer\scripts\restore.ps1 --latest
```

> Guía completa: [`docs/04-Backups.md`](04-Backups.md).

### 8.8 Config server-side (`configId` + AES-256-GCM)

Desde F03 la config ya no viaja en la URL: `/configure` la guarda cifrada en
PostgreSQL y devuelve un `configId` de 128 bits (`/c/<configId>/manifest.json`).

- Almacenamiento: `unified-db` (PostgreSQL 17) → tabla `user_configs`
  (`encrypted_config` BYTEA, `iv`, `auth_tag`, `expires_at`, `revoked`).
- Clave: `CONFIG_ENCRYPTION_KEY` (64 hex). Sin ella, `/c/...` no puede descifrar.
- TTL: `CONFIG_TTL_DAYS` (default 365; `0` = sin expiración).
- API: `POST/GET/PATCH/DELETE /api/config` (protegida por sesión firmada del panel o `X-Configure-Token`).
- Legacy: `/<base64>/...` sigue funcionando con header `Deprecation: true` y un
  warning en logs (convivencia de 30 días).

Verificar el circuito completo (sin imprimir el token):

```powershell
$h = @{ 'X-Configure-Token' = (Get-Content .\.env.unified | Where-Object { $_ -match '^CONFIGURE_TOKEN=' } | ForEach-Object { $_.Split('=',2)[1] }) }
$r = Invoke-RestMethod http://localhost:3334/api/config -Method Post -Headers $h `
  -ContentType 'application/json' `
  -Body '{"config":{"tmdbKey":"tu-key","catalogs":["trending_movies"]}}'
$r.configId
curl.exe -s "http://localhost:3334/c/$($r.configId)/manifest.json"
Invoke-RestMethod "http://localhost:3334/api/config/$($r.configId)" -Method Delete -Headers $h
```

Comprobar que en la BD no queda texto plano:

```powershell
wsl -u root docker exec unified-db psql -U unified -d unified -tAc `
  "SELECT count(*), bool_or(strpos(encode(encrypted_config,'escape'),'tu-key') > 0) FROM user_configs;"
# Esperado: 1|f  (hay filas, pero sin el JSON en claro)
```

Migrar un enlace viejo (requiere `DATABASE_URL` y `CONFIG_ENCRYPTION_KEY`):

```powershell
cd D:\HomeServer\.build\stremio-unified
npm run migrate:config -- "http://192.168.100.13:3334/<base64>/manifest.json"
```

El script imprime el `configId` y la nueva URL. En Docker:
`docker exec stremio-unified node scripts/migrate-config.js "<url>"`.

---

## 9. Problemas comunes

### Docker no responde

```powershell
wsl -u root service docker start
```

Docker Engine corre dentro de WSL y **no arranca solo** al reiniciar Windows.

### Uptime Kuma marca caidos AIOMetadata / AIOStreams (o cualquier monitor)

Kuma cachea la IP resuelta de cada hostname (`cacheable-lookup`) y no la
refresca aunque el contenedor se recree con otra IP. Los heartbeats muestran
algo como `connect ECONNREFUSED 172.18.0.2:3000`, una IP que ahora pertenece a
otro contenedor (por ejemplo `comet-db`).

```powershell
wsl docker restart uptime-kuma
```

`start-homeserver.bat` ya lo reinicia al final del arranque. Si pasa durante el
dia (Watchtower recreó un contenedor), reiniciá `uptime-kuma` igual.

### La TV no conecta pero localhost sí

1. Ejecutá `scripts\auto-portproxy.ps1` como administrador.
2. Ejecutá `scripts\firewall-rules.bat` como administrador.
3. Verificá que la IP LAN no cambió:

```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like "192.168.*" }
```

4. Revisá las reglas:

```powershell
netsh interface portproxy show all
```

### Error `external volume ... not found`

```powershell
wsl docker volume create homeserver_comet-db-data
wsl docker volume create homeserver_mediafusion-db-data
```

### Error `network homeserver not found`

```powershell
wsl docker network create homeserver
```

### Variables de entorno vacías en los contenedores

Compose lee `.env` desde `compose/`, no desde la raíz:

```powershell
Copy-Item D:\HomeServer\.env D:\HomeServer\compose\.env
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml up -d --force-recreate"
```

### Los streams intentan conectarse a `localhost`

`HOST_URL`/`BASE_URL`/`HOST_NAME` deben apuntar a la IP LAN (`192.168.100.13`),
no a `localhost`, porque la TV interpreta `localhost` como ella misma.

### OAuth de Trakt falla

**Cambios de Trakt (2026).** El portal de apps es ahora
<https://app.trakt.tv/settings/apps/api>. Para crear una app hay que verificar
una cuenta de **GitHub** desde el panel de desarrollador; **no hace falta VIP**.
Las apps nuevas pueden no mostrar Client Secret, y el login está migrando a
`https://auth.trakt.tv/oauth/authorize` (el viejo `trakt.tv/oauth/authorize`
redirige allí y agrega PKCE por su cuenta).

**Método recomendado: código de dispositivo.**

1. En `/configure`, pulsá **Conectar con código**.
2. Abrí <https://trakt.tv/activate> en el teléfono o la PC.
3. Ingresá el código corto que muestra la página y confirmá.
4. La página de configuración detecta la confirmación sola.

Este método no usa redirect URI ni Client Secret, por eso es el ideal para TV.

**Método alternativo: navegador con PKCE.**

Trakt **solo acepta redirects HTTPS o loopback** (`http://localhost` /
`http://127.0.0.1`). Un `http://192.168.100.13:3334/...` es rechazado con
`invalid_request: Redirect URI must use HTTPS`. Por eso:

1. Registrar en la app de Trakt: `http://localhost:3334/auth/trakt/callback`
2. Hacer el login **en la PC**, abriendo `http://localhost:3334/configure`
   o `http://192.168.100.13:3334/configure` (ambas funcionan).
3. Configuración recomendada en `.env.unified`:

```env
SERVER_URL=http://192.168.100.13:3334
TRAKT_CLIENT_ID=<client id de la app>
TRAKT_CLIENT_SECRET=
TRAKT_REDIRECT_URI=http://localhost:3334/auth/trakt/callback
```

`SERVER_URL` (LAN) es a donde vuelve el navegador después del login y de donde
sale la URL de instalación. `TRAKT_REDIRECT_URI` (loopback) es la que Trakt
acepta. El token viaja en la URL de instalación, así que la TV no necesita
hacer OAuth.

**Si Trakt muestra `invalid_client` / `client not found`:**

- La app fue borrada o el Client ID copiado no es el actual. Trakt devuelve
  exactamente `{"error":"invalid_client","error_description":"client not found"}`
  cuando el `client_id` no existe.
- Entrá a <https://app.trakt.tv/settings/apps/api>, verificá GitHub si te lo
  pide, y creá una app nueva (**New API App**, tipo **Development**).
- Copiá el **Client ID** vigente. El Secret es opcional.
- Actualizá `.env.unified` y reiniciá el addon (o usá
  `.\scripts\set-trakt-creds.ps1`).
- Comprobá el estado con:

```powershell
curl.exe -s http://localhost:3334/auth/trakt/diagnose
```

Ese endpoint valida el Client ID contra `POST /oauth/device/code` (el único
endpoint de Trakt que rechaza clientes inexistentes) y también revisa la
redirect URI. Devuelve `{ ok: true }` si todo está bien; si devuelve
`ok: false`, el `code` indica el problema exacto (`invalid_client`,
`https_required`).

**Comprobación manual del Client ID:**

```powershell
curl.exe -s -X POST https://api.trakt.tv/oauth/device/code `
  -H "Content-Type: application/json" `
  -d '{\"client_id\":\"TU_CLIENT_ID\"}'
```

Si responde con `user_code` y `device_code`, el Client ID sirve. Si responde
`client not found`, la app no existe o fue borrada.

### Catálogos de Trakt en 500 / "failed to fetch"

Síntoma en el log del addon:

```
[CATALOG] watchlist_movies: Trakt API error: 401
GET /:configParam?/catalog/movie/watchlist_movies.json 500 ...
```

Los catálogos **públicos** (Trending, Populares) siguen funcionando porque no
llevan token; los que usan tu cuenta (Watchlist, Recomendados, Vistos) fallan.

Causa: el token viaja dentro de la URL instalada del addon. Trakt lo invalida
cuando expira (~90 días) **o cuando el `TRAKT_CLIENT_ID` cambia** (por ejemplo
al crear una app nueva). La URL vieja sigue instalada en Stremio y ya no sirve.

Solución — regenerar e instalar la URL con el token actual:

1. Abrí `http://localhost:3334/configure` en la PC.
2. Si el estado de Trakt no muestra tu usuario, pulsá **Conectar con código** y
   confirmá en <https://trakt.tv/activate>.
3. Generá el enlace y pulsá **Instalar en mi cuenta** (email/contraseña de
   Stremio). Ese botón borra las versiones viejas del mismo addon
   (`com.homeserver.stremio`) y deja solo la nueva.
4. Reiniciá Stremio en la PC y en la TV.

Verificación: los logs deben mostrar un `cfg=<hash nuevo>` y ningún 401.

### Stremio dice "failed to fetch" al instalar

No es el addon: **Stremio solo permite addons por HTTP en `localhost`**. Para
cualquier otra dirección (incluida la IP LAN) exige HTTPS. El enlace
`stremio://IP:3334/...` se abre como `https://IP:3334/...` y falla.

Comprobá que el servidor sí responde:

```powershell
curl.exe -s -o NUL -w "%{http_code}" "http://192.168.100.13:3334/manifest.json"
```

Si devuelve `200`, el problema es solo el bloqueo de Stremio. Soluciones:

1. **HTTPS local (recomendado)**: `.\scripts\setup-local-https.ps1` y usá la
   dirección `https://192-168-100-13.my.local-ip.co:3443/...`. Ver 7.1.
2. **Instalar en la cuenta de Stremio** desde `/configure` (opción A de la
   sección 7.1). Se sincroniza con PC y TV.
3. **Publicar el addon por HTTPS** con dominio: Caddy/Let's Encrypt, Cloudflare
   Tunnel o Tailscale.
4. **Solo en la PC del servidor**: abrí `/configure` por `http://localhost:3334`
   y usá el enlace `stremio://localhost:3334/...` (Stremio acepta loopback).

### `/configure` genera el enlace con la IP HTTP en vez de `192-168-...:3443`

La página pide `/api/server-info` para obtener `PUBLIC_HTTPS_URL`. Si la CSP
fuerza `upgrade-insecure-requests` en una página servida por HTTP en la LAN, el
navegador intenta `https://<IP_LAN>:3334/api/server-info`, falla y la página cae
al host HTTP. Desde la v0.3.0 esa directiva está deshabilitada a propósito.

Verificá que la CSP no la incluya:

```powershell
curl.exe -s -D - -o NUL http://192.168.100.13:3334/manifest.json |
  Select-String "content-security-policy"
```

Si aparece `upgrade-insecure-requests`, estás con una imagen vieja: reconstruí
`stremio-unified` (sección 4.4).

### El addon unificado no arranca

```powershell
wsl docker logs --tail 50 stremio-unified
wsl docker inspect --format "{{.State.Health.Status}}" stremio-unified
```

Causas típicas: `.env.unified` con valores inválidos, `ACTION_SECRET` ausente
(solo advertir), o el puerto 3334 ya está ocupado:

```powershell
Get-NetTCPConnection -LocalPort 3334 -State Listen
```

Si el puerto lo ocupa un proceso Node viejo de una instalación anterior:

```powershell
Get-NetTCPConnection -LocalPort 3334 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force } }
```

Luego recreá el contenedor:

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml up -d --force-recreate stremio-unified"
```

---

## 10. Mantenimiento

### Actualizar imágenes

Watchtower revisa y actualiza contenedores todos los días a las 06:00.
Para actualizar a mano:

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml pull && docker compose -f compose/docker-compose.yml up -d"
```

### Actualizar los addons propios

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml up -d --build stremio-unified"
```

Addon unificado (tras cambiar código o dependencias):

```powershell
wsl -u root bash -c "cd /mnt/d/HomeServer && docker compose -f compose/docker-compose.yml build stremio-unified && docker compose -f compose/docker-compose.yml up -d stremio-unified"
```

### Backup

```powershell
powershell -ExecutionPolicy Bypass -File D:\HomeServer\scripts\backup.ps1
```

### Verify

```powershell
wsl -e bash scripts/verify-backup.sh --latest --full
```

### Restore

```powershell
powershell -ExecutionPolicy Bypass -File D:\HomeServer\scripts\restore.ps1 --latest
```

> Detalle, cifrado age, restic y automatización: [`docs/04-Backups.md`](04-Backups.md).

### Limpieza de espacio

```powershell
wsl docker system df
wsl docker image prune -a
wsl docker builder prune
```

> Ojo: `docker system prune -a --volumes` borra datos persistentes. No usarlo sin backup.

---

## 11. Seguridad

- `.env`, `.env.unified` y `compose/.env` **nunca** se suben a Git.
- No exponer Portainer ni Uptime Kuma a Internet sin autenticación fuerte.
- Cloudflare Tunnel está desactivado; no hay exposición pública todavía.
- Real-Debrid API key y tokens de Trakt son credenciales sensibles: rotarlas si se filtran.
- Si se publica el servidor, usar HTTPS (Tailscale Funnel o Caddy + dominio) y contraseñas únicas.
- El DNS propio (`compose/dns.yml`) solo resuelve `homeserver`; no es obligatorio.
- **`TRUST_PROXY=1` sólo con un proxy de confianza delante.** El contenedor
  publica 3334/3443 directamente en la LAN; con `TRUST_PROXY=1` un cliente puede
  falsear `X-Forwarded-For` y saltar el rate limit.
- **`CONFIGURE_TOKEN`**: si el addon se expone por túnel/dominio, definilo. El
  panel `/configure` muestra un formulario de login; al ingresar el token se
  emite una cookie de sesión **firmada HMAC-SHA256** (`configure_session`,
  `HttpOnly`, `SameSite=Lax`, `Secure` en HTTPS, TTL 2 h) que **no guarda el
  token crudo**. También se puede abrir una vez `/configure?token=...`: se
  canjea por la sesión y redirige sin el token en la URL. Los scripts usan
  `X-Configure-Token`. Definir `SESSION_SECRET` (64 hex) permite rotar todas
  las sesiones sin cambiar el token del panel.
- **CSRF/CORS:** las mutaciones `/api/*` con `Origin` de otro sitio devuelven
  403; CORS abierto (`*`) queda sólo para el plano de datos (`/manifest.json`,
  `/c/:configId/...`). `/configure`, `/api/*` y `/auth/*` son same-origin.
- **Trakt OAuth**: el token ya no se valida por query string (`/auth/trakt/status`
  usa `Authorization: Bearer`). El callback usa `postMessage` con un
  `targetOrigin` concreto y un nonce de un solo uso, nunca `'*'`.
- **Config server-side (resuelto):** la URL solo lleva un `configId` de 128 bits;
  la config (incluidos tokens) está cifrada con AES-256-GCM en PostgreSQL.
  F18 implementó login de panel con sesión firmada; F11 (magic link/owner) y
  F12 (multi-dispositivo) siguen pendientes para uso multiusuario.

---

## 12. Estado actual y pendientes

> Resumen vivo: [`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md).

### Funcionando

- [x] Docker + WSL2 + red `homeserver`
- [x] Portainer, Homepage, Uptime Kuma, Watchtower
- [x] Comet con PostgreSQL, scrapers y background scraper
- [x] MediaFusion API + worker (v6.0.0-beta.25)
- [x] AIOMetadata en español
- [x] AIOStreams self-hosted
- [x] Addon unificado: catálogos, metadata, streams y acciones Trakt
- [x] Addon unificado dockerizado (`compose/unified.yml`) con healthcheck y hardening
- [x] Tests del addon unificado (**231 tests**: 227 passed, 4 skipped) y lint limpio
- [x] Acciones Trakt firmadas con HMAC + expiración
- [x] `helmet` + CSP, compresión, rate limit y límite de body
- [x] Config server-side con `configId` cifrado (F03)
- [x] Backup/restore con checksum, `age`, restic y verificación
- [x] Heartbeat externo y métricas Prometheus (código)

### Pendiente / mejoras

- [ ] **Resolver el TLS antes del 2026-12-22**: el cert `local-ip.co` no se renueva
- [ ] Migrar el stack a Oracle Cloud Always Free con Tailscale Funnel
      (guía paso a paso en `docs/11-Guia-Oracle-Cloud.md`)
- [ ] Configurar backup remoto real (age + B2) y probar restore en la VPS
- [ ] Crear la cuenta de Healthchecks.io y configurar el ping real
- [ ] Crear Grafana Cloud, generar `METRICS_TOKEN` y montar dashboards/alertas
- [ ] Subir cobertura de 72,81 % a ≥ 80 %
- [ ] Resolver el cache check de Real-Debrid en MediaFusion (`instantAvailability` deshabilitado)
- [ ] Revisar el DNS opcional (`compose/dns.yml`) e integrarlo al arranque si se usa
- [ ] F11 extendido (magic link/owner) y F12 (multi-dispositivo) antes de compartir fuera de la LAN

---

## 13. Referencias

- `docs/00-ESTADO-PROYECTO.md` — estado actual y próximos pasos
- `README.md` — visión general y stack
- `docs/00-Roadmap.md` — fases de producto
- `docs/archive/06-Progreso.md` — bitácora histórica
- `docs/archive/07-Desarrollo.md` — plan original del addon
- `docs/11-Guia-Oracle-Cloud.md` — migración a VPS Oracle Always Free + Tailscale Funnel
- `docs/runbooks/` — incidentes paso a paso
- `configs/homepage/services.yaml` — enlaces del dashboard
- `configs/caddy/Caddyfile` — rutas del proxy
