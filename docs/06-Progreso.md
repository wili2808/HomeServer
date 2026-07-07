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

##### MyTrakt
- ❌ Imagen `l3v3l1/mytrakt` no existe en Docker Hub. Servicio comentado

### Puertos

| Puerto | Servicio | Interno | LAN (portproxy) |
|---|---|---|---|
| 3333 | trakt-sync | 7000 | ✅ |
| 3335 | trakt-catalog | 7000 | ✅ |
| 3336 | Comet | 8000 | ✅ |
| 3337 | MediaFusion | 8000 | ✅ |
| 8080 | Caddy (proxy) | 80 | ✅ |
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

1. 🔲 **Homepage**: agregar monitoreo de servicios (mediafusion, comet, etc.)
2. 🔲 **Uptime Kuma**: agregar monitors HTTP para cada servicio
3. 🔲 **Fix portproxy auto**: script que detecte IP de WSL2 y actualice reglas automáticamente
4. 🔲 **RD cache check**: investigar cómo la instancia pública de MediaFusion verifica cache (alternativa a `instantAvailability`)
5. 🔲 **Tailscale** para acceso remoto (gratis, sin dominio)
6. 🔲 Dominio + Cloudflare Tunnel
7. 🔲 Spanish Metadata Addon
8. 🔲 Eliminar AIOStreams de Stremio

---

⚠️ Las variables de entorno sensibles viven en `.env` (gitignored).
    `.env` debe copiarse a `compose/.env` después de cada modificación.

---

## Acceso a servicios

| Servicio | URL | Puerto |
|---|---|---|
| MediaFusion Config (con clipboard fix) | `http://192.168.100.13:8080/app/configure` | 8080 |
| MediaFusion Config (original) | `http://192.168.100.13:3337/configure` | 3337 |
| MediaFusion Stream API | `http://192.168.100.13:3337/stream/series/{id}:{season}:{episode}` | 3337 |
| Comet | `http://192.168.100.13:3336/` | 3336 |
| trakt-sync | `http://192.168.100.13:3333/` | 3333 |
| trakt-catalog | `http://192.168.100.13:3335/` | 3335 |
| Homepage | `http://localhost:3000/` | 3000 |
| Portainer | `http://localhost:9000/` | 9000 |
