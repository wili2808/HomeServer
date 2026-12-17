# 03 — Feature Breakdown (Desglose de Tareas Ejecutables)

> **Formato:** Cada feature es una **rama `feature/<slug>`** con PR a `develop`.
> Incluye: checklist, criterios de aceptación, tests requeridos, archivos afectados, dependencias.
> Ordenadas por dependencias (topológicas).

> **Estado real (2026-12-17):** F01-F06, F09, F10, F17 y F18 completas; F07/F08 se
> sustituyen por la migración a Oracle + Tailscale Funnel; F13 y F16 tienen el
> código/scripts listos pero falta la parte externa (Grafana, VPS); F11, F12,
> F14 y F15 quedan en Fase C. Ver [`../00-ESTADO-PROYECTO.md`](../00-ESTADO-PROYECTO.md).

---

## 📦 Índice de Features

| ID | Feature | Rama | Fase | Dependencias | Estimación |
|----|---------|------|------|--------------|------------|
| **F01** | `security-github-cleanup` | `feature/security-github-cleanup` | A | — | 5-6 h |
| **F02** | `dockerize-unified-addon` | `feature/dockerize-unified-addon` | A | F01 | 4-6 h |
| **F03** | `config-server-side` | `feature/config-server-side` | A | F02 | 12-16 h |
| **F04** | `security-hardening` | `feature/security-hardening` | A | F02 | 8-10 h |
| **F05** | `ci-cd-pipeline` | `feature/ci-cd-pipeline` | A | F01, F02 | 6-8 h |
| **F06** | `contract-tests` | `feature/contract-tests` | A | F02 | 4-6 h |
| **F07** | `tailscale-deploy` | `feature/tailscale-deploy` | B | F02, F04 | 4-6 h |
| **F08** | `cloudflare-tunnel` | `feature/cloudflare-tunnel` | B | F02, F04 | 6-8 h |
| **F09** | `automated-backups` | `feature/automated-backups` | B | F02 | 4-6 h |
| **F10** | `external-monitoring` | `feature/external-monitoring` | B | F02 | 3-4 h |
| **F11** | `config-panel-auth` | `feature/config-panel-auth` | C | F03, F04 | 16-20 h |
| **F12** | `multi-device-config` | `feature/multi-device-config` | C | F03, F11 | 12-16 h |
| **F13** | `observability-metrics` | `feature/observability-metrics` | C | F02 | 8-12 h |
| **F14** | `observability-tracing` | `feature/observability-tracing` | C | F13 | 6-8 h |
| **F15** | `advanced-ci-cd` | `feature/advanced-ci-cd` | C | F05 | 8-10 h |
| **F16** | `load-testing` | `feature/load-testing` | C | F13 | 6-8 h |
| **F17** | `runbooks-docs` | `feature/runbooks-docs` | C | F07/F08 | 4-6 h |
| **F18** | `config-panel-session-auth` | `feature/config-panel-session-auth` | C | F03, F04 | 4-6 h |

---

## 🔴 FASE A — SANEAR (Bloqueante para Producción)

---

### **F01: security-github-cleanup** 🔴 CRÍTICO
**Rama:** `feature/security-github-cleanup`  
**Documento:** `docs/planning/01-LIMPIEZA-SEGURIDAD-GITHUB.md` (ejecución completa)

#### Checklist
- [ ] Rotar 12 secretos en proveedores (Trakt, TMDB, Fanart, RPDB, Real-Debrid, AIOStreams, MediaFusion x2, Comet DB, Postgres Unified, ACTION_SECRET, CONFIGURE_TOKEN, CONFIG_ENCRYPTION_KEY)
- [ ] `git filter-repo --path .env.unified --invert-paths --force`
- [ ] `git filter-repo --path CuentaPass.md --invert-paths --force`
- [ ] `git filter-repo --path addonsConfigs.md --invert-paths --force`
- [ ] Force push coordinado: `git push --force-with-lease origin master develop`
- [ ] Actualizar `.gitignore` (raíz) y `.dockerignore` (`.build/stremio-unified/`)
- [ ] Versionar `package-lock.json` en `.build/stremio-unified/`
- [ ] Actualizar `.env.example` y `.env.unified.example` con nuevas variables
- [ ] Crear `.gitleaks.toml` y verificar `gitleaks detect --source . --config .gitleaks.toml` → 0 findings
- [ ] Actualizar `docs/05-Seguridad.md` con hallazgos reales post-auditoría

#### Criterios de Aceptación
- `gitleaks` 0 findings en HEAD e historial
- `git log -p --all -S 'api_key'` sin valores reales
- `git status` no muestra archivos sensibles
- `package-lock.json` en Git
- CI puede correr `gitleaks` sin falsos positivos

#### Tests Requeridos
- Ninguno (tarea operativa), pero validar que servicios arrancan con nuevos secrets

#### Archivos Afectados
- `.gitignore`, `.build/stremio-unified/.dockerignore`
- `.env.example`, `.env.unified.example`
- `.gitleaks.toml` (nuevo)
- `docs/05-Seguridad.md`
- `.build/stremio-unified/package-lock.json` (nuevo en Git)

---

### **F02: dockerize-unified-addon** 🔴 CRÍTICO
**Rama:** `feature/dockerize-unified-addon`  
**Base:** `compose/unified.yml` YA EXISTE (ver auditoría Bloque 7), Dockerfile en `.build/stremio-unified/Dockerfile`

#### Checklist
- [x] Verificar `Dockerfile` usa `node:22-alpine` (no 18 EOL), non-root user, multi-stage
- [x] Verificar `compose/unified.yml` tiene: healthcheck, logging rotado, mem_limit 512m, cpus 1.5, pids_limit 256, security_opt, read_only, tmpfs
- [x] Verificar `env_file: ../.env.unified` y variables de backends internos (AIOSTREAMS_URL, COMET_URL, MEDIAFUSION_URL)
- [x] Verificar puertos: `3334:3334` (HTTP) + `3443:3443` (HTTPS)
- [x] Verificar volúmenes certs RO: `../data/unified/certs:/certs:ro`
- [x] Probar build local: `docker compose -f compose/docker-compose.yml build stremio-unified`
- [x] Probar up: `docker compose -f compose/docker-compose.yml up -d stremio-unified`
- [x] Validar healthcheck: `curl http://localhost:3334/health/live` → 200
- [x] Validar HTTPS local: `curl -k https://localhost:3443/health/live` → 200
- [x] Validar rotación de logs: `docker inspect` → `json-file`, `max-size=10m`, `max-file=3` (la app emite texto plano)
- [x] Actualizar `start-homeserver.bat` para NO lanzar proceso Node (solo `docker compose up -d`)
- [x] Verificar que addon en Docker resuelve backends por nombre de servicio (red `homeserver`)

#### Criterios de Aceptación
- `docker compose build stremio-unified` exitoso
- `docker compose up -d stremio-unified` → contenedor healthy en < 60s
- `/health/live` y `/health/ready` responden 200
- Logs en JSON con `max-size: 10m`, `max-file: 3`
- No hay proceso Node corriendo en Windows host
- Addon accesible en `http://192.168.100.13:3334` y `https://192-168-100-13.my.local-ip.co:3443`

#### Tests Requeridos
- `npm test` en contenedor (93 tests passing)
- Smoke test: `GET /manifest.json`, `GET /configure`, `GET /health/live`

#### Archivos Afectados
- `.build/stremio-unified/Dockerfile` (verificar/actualizar)
- `compose/unified.yml` (verificar)
- `start-homeserver.bat` (modificar: quitar `node src/index.js`)

#### 📝 Registro de Ejecución — 2026-12-10

| Validación | Resultado |
|------------|-----------|
| `docker compose build stremio-unified` | ✅ Imagen `homeserver-stremio-unified:local` construida |
| Contenedor `stremio-unified` | ✅ `healthy`, `restart=unless-stopped` |
| `GET /health/live` (HTTP 3334) | ✅ `200 {"status":"ok","version":"0.3.0"}` |
| `GET /health/ready` | ✅ `200 {"healthy":true,"degraded":false}` |
| `GET /manifest.json` | ✅ `200` manifiesto `com.homeserver.stremio` |
| HTTPS local 3443 | ✅ `200` (certificados montados RO) |
| Rotación de logs | ✅ `json-file` `max-size=10m` `max-file=3` |
| Tests | ✅ `93/93` en host (Node 20) **y** en contenedor `node:22-alpine` |
| Backends por DNS Docker | ✅ `comet:8000`, `mediafusion:8000`, `aiostreams:3000` responden desde el contenedor |
| Sin Node en host | ✅ puerto 3334 lo atiende Docker/WSL (`wslhost`), no `node.exe` |
| `start-homeserver.bat` | ✅ Ya no lanza Node; se quitó el paso legacy de matar el proceso |

#### Incidencia resuelta durante F02

La rotación de secretos de F01 cambió `COMET_DB_PASSWORD`, pero el volumen `comet-db-data`
conservaba la contraseña anterior → **Comet en crash-loop** (`password authentication failed`).
Se corrigió sin perder datos ejecutando `ALTER USER comet WITH PASSWORD ...` vía socket local
(trust) dentro de `comet-db`, y se validó que `comet` volviera a `healthy`.

---

### **F03: config-server-side** 🔴 CRÍTICO (Elimina SEC-01)
**Rama:** `feature/config-server-side`  
**Objetivo:** Config via `configId` aleatorio (128 bits) en URL, config cifrada AES-256-GCM en PostgreSQL/Redis. Elimina secretos de la URL.

#### Checklist
- [x] **Esquema BD:** Tabla `user_configs` (config_id PK, encrypted_config BYTEA, iv BYTEA, auth_tag BYTEA, created_at, expires_at, user_id FK, device_id, revoked BOOLEAN)
- [x] **Crypto lib:** `src/lib/crypto.js` → `encryptConfig(plaintext, key)`, `decryptConfig(ciphertext, key, iv, authTag)` usando `crypto.aes-256-gcm`
- [x] **Key derivation:** `CONFIG_ENCRYPTION_KEY` (64 hex) → `crypto.scrypt` o HKDF para key de 32 bytes
- [x] **Config API:** `src/routes/config-server.js`
  - `POST /api/config` → crea config, devuelve `configId`
  - `GET /api/config/:configId` → descifra y devuelve (solo si no revocado, no expirado)
  - `PATCH /api/config/:configId` → actualiza (requiere `CONFIGURE_TOKEN`)
  - `DELETE /api/config/:configId` → revoca (soft delete)
- [x] **Migración rutas:** Cambiar `/ :config/...` → `/c/:configId/...` en `manifest.js`, `catalog.js`, `meta.js`, `stream.js`, `trakt-sync.js`
- [x] **Legacy support:** Mantener `/ :config/...` 30 días con header `Deprecation: true` y log warning
- [x] **Manifest ID estable:** `com.homeserver.stremio` (sin config en ID)
- [x] **Configuración en `/configure`:** Generar `configId` al guardar, mostrar URL `stremio://{PUBLIC_URL}/c/{configId}/manifest.json`
- [x] **Invalidación caché:** `clearConfigCache(configId)` invalida Redis keys `config:{configId}:*`
- [x] **Migración datos:** Script para migrar configs existentes (Base64 URL → BD cifrada)

#### Criterios de Aceptación
- `POST /api/config` con config válida → 201 + `{"configId": "abc123..."}`
- `GET /c/{configId}/manifest.json` → 200, manifest válido, `id: "com.homeserver.stremio"`
- Config descifrada coincide con original (test round-trip)
- Config revocada → 404 en `/c/{configId}/...`
- Config expirada (TTL) → 404 automático
- Legacy `/:config/...` funciona 30 días con warning
- **Ningún secreto en URL** (verificar: `configId` es 32+ chars aleatorios, sin `=`, `/`, `+`)

#### Tests Requeridos (Nuevos en `tests/config-server.test.js`)
- [ ] Round-trip encrypt/decrypt con AES-256-GCM
- [ ] `configId` generation: entropía, unicidad, formato URL-safe
- [ ] CRUD config API (create, read, update, revoke)
- [ ] TTL expiración automática (mock time)
- [ ] Legacy route deprecation header
- [ ] Migración script: config Base64 → BD cifrada
- [ ] Integración: `/c/{configId}/manifest.json` + `/c/{configId}/stream/...` + `/c/{configId}/meta/...`

#### Archivos Afectados
- `src/db/postgres.js` (nueva tabla, migración)
- `src/lib/crypto.js` (nuevo)
- `src/routes/config-server.js` (nuevo)
- `src/routes/manifest.js` (rutas `/c/:configId`)
- `src/routes/catalog.js`, `meta.js`, `stream.js`, `trakt-sync.js` (rutas)
- `src/middleware/cache.js` (invalidación por configId)
- `public/index.html` (generar URL con configId)
- `tests/config-server.test.js` (nuevo)

#### Ejecución (2026-12-11) — ✅ Completada
- `src/lib/crypto.js`: AES-256-GCM (IV 12 B + AAD), clave desde 64 hex o passphrase vía scrypt, `configId` de 128 bits en hex.
- `src/db/config-store.js`: CRUD cifrado; tabla `user_configs` en Postgres y fallback en memoria para tests/dev; caché de lectura 60 s; `clearConfigCache` invalida `cfg_<id>_*` (memoria + Redis).
- `src/routes/config-server.js`: `POST/GET/PATCH/DELETE /api/config`, protegido por `CONFIGURE_TOKEN` cuando está definido.
- Rutas `/c/:configId/...` en manifest, catálogo, meta, stream y trakt-action. Legacy `/:config/...` sigue funcionando con `Deprecation: true` y warning rate-limited.
- `/configure` guarda vía API (POST y reutiliza PATCH) y genera `stremio://…/c/<configId>/manifest.json`.
- `scripts/migrate-config.js` + `npm run migrate:config` para convertir una URL/manifest legacy.
- Compose: `unified-db` (PostgreSQL 17, volumen `unified-db-data`, sólo red interna). `DATABASE_URL` se inyecta en el contenedor del addon.
- Tests: 22 nuevos (crypto 4, store 8, API 4, rutas 6). Suite: **177 passed / 4 skipped**; coverage **68.5% lines**.
- Verificado en el entorno real: fila cifrada sin plaintext (`strpos(...)=0`), manifest 200, PATCH actualiza y refleja el cambio (invalidación de caché), DELETE deja 404.

---

### **F04: security-hardening** 🔴 CRÍTICO
**Rama:** `feature/security-hardening`  
**Base:** Código ya implementado en auditoría (Bloques 3, 7), falta deploy y validación

#### Checklist
- [x] **HMAC Actions:** `src/lib/actions.js` firma cada URL de acción con HMAC-SHA256 (`signAction`/`verifyAction`, comparación en tiempo constante) y `ACTION_SECRET`. TTL configurable con `ACTION_TTL_SECONDS`; se subió el default a **7 días** porque Stremio reutiliza la lista de streams y con 10 min los botones daban 403 "expired". Sigue siendo un enlace firmado y ligado a la config.
- [x] **Proteger `/configure`:** `requireConfigureAccess` valida `CONFIGURE_TOKEN` por header `X-Configure-Token`, cookie HttpOnly o `?token=` (se canjea por cookie y redirige).
- [x] **Cerrar `/auth/trakt/refresh`:** exige `CONFIGURE_TOKEN`; usa siempre `TRAKT_CLIENT_ID`/`TRAKT_CLIENT_SECRET` del servidor (ignora credenciales del body) y devuelve 502 genérico sin filtrar `err.message`. `/exchange`, `/diagnose` y `/setup` también quedaron protegidos.
- [x] **SSRF Mitigation:** `cometUrl`/`mediafusionUrl` de la config sólo se usan si `ALLOW_BACKEND_OVERRIDE=true` (default `false`); en caso contrario se usan `COMET_URL`/`MEDIAFUSION_URL`/`AIOSTREAMS_URL` del servidor.
- [x] **Helmet + CSP:** CSP con `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, sin `upgrade-insecure-requests` (la LAN usa HTTP en 3334).
- [x] **Rate Limit:** global 600/min, `/configure` 60/min, `/auth/*` 30/min y `/api/*` 120/min (`API_RATE_LIMIT_MAX`); body limit 256 kb.
- [x] **Cookie Security:** `configure_token` con `HttpOnly`, `SameSite=lax`, `Secure` cuando la request es HTTPS y `maxAge` 12 h.
- [x] **Error Handling:** 500 genérico sin stack ni detalles internos; JSON inválido → 400 y payload grande → 413.
- [x] **Trust Proxy:** `trust proxy` sólo con `TRUST_PROXY=1` (Caddy/Cloudflare/Tailscale).

#### Criterios de Aceptación
- `GET /c/{id}/trakt-action?action=watched&imdbId=tt123&sig=...&exp=...` → 200/302 si firma válida y no expirada
- Manipulación de `sig` o `exp` → 403
- Enlace expirado (`exp` en el pasado) → 403 (TTL default 7 días, ajustable)
- `/configure` sin token → 401
- `/auth/trakt/refresh` sin `CONFIGURE_TOKEN` → 401
- Request a `http://169.254.169.254` via config → ignorada; se usa la env del servidor
- Headers CSP/nosniff presentes y sin `X-Powered-By`
- Rate limit de `/api/*` activa tras 120 req/min (429 + `Retry-After`)

#### Tests Requeridos (Validar `tests/actions.test.js`, `tests/app.test.js`, `tests/security.test.js` existentes)
- [x] HMAC sign/verify round-trip
- [x] Expiración (firma pasada → 403) y manipulación de firma
- [x] `/configure` auth: header, cookie, `?token=`, missing → 401
- [x] SSRF: config con URL interna → ignorada, usa env var
- [x] CSP/headers de seguridad en respuesta
- [x] Rate limit (`RateLimit` + `Retry-After`)

#### Ejecución (2026-12-12) — ✅ Completada
- `src/app.js`: limiter propio de `/api` (`API_RATE_LIMIT_MAX`, default 120/min); errores de body parser 400/413; el 500 sigue siendo genérico.
- `src/auth/trakt.js`: `/refresh` y `/exchange` usan sólo credenciales del servidor, devuelven errores genéricos y loguean el detalle; `/diagnose` y `/setup` exigen `CONFIGURE_TOKEN`; `/login` ignora `client_id` arbitrario por query.
- SSRF: `resolveBackend` sólo acepta `cometUrl`/`mediafusionUrl` con `ALLOW_BACKEND_OVERRIDE=true` (default `false`); AIOStreams sólo desde `AIOSTREAMS_URL`.
- Tests nuevos: `tests/security-hardening.test.js` (auth, headers, acciones, SSRF, errores) y `tests/rate-limit.test.js` (429 + `Retry-After`). Suite: **192 passed / 4 skipped**, cobertura **70.5% lines**.
- Verificado en vivo: `/configure` 401 sin token, 200 con cookie; CSP/nosniff presentes; `/api/config` 401 sin token; rate limit activo.

#### Archivos Afectados
- `src/lib/actions.js` (verificar)
- `src/app.js` (middleware auth, rate limit, helmet, trust proxy)
- `src/routes/stream.js` (SSRF fix)
- `src/auth/trakt.js` (cerrar `/refresh` o firmar)
- `tests/actions.test.js`, `tests/app.test.js`, `tests/security.test.js` (validar/extender)

---

### **F05: ci-cd-pipeline** 🟡 ALTO
**Rama:** `feature/ci-cd-pipeline`  
**Base:** `.github/workflows/ci.yml` YA CREADO en auditoría (Bloque 7), validar y completar

#### Checklist
- [x] **Workflow `.github/workflows/ci.yml`:**
  - `on: [push, pull_request]` branches: `[master, develop]` (+ `workflow_dispatch`)
  - Jobs: `secrets` (gitleaks) → `verify` (lint+test+coverage+audit) → `image` (build+Trivy+SBOM) → `publish` (GHCR, solo master/tags)
  - `lint`: `npm run lint` (ESLint 8, config actual del proyecto)
  - `test`: `npm ci && npm test -- --coverage` (**155 tests**; cobertura reportada, gate 80% pendiente de F03/F04)
  - `audit`: `npm audit --omit=dev --audit-level=critical`
  - `build`: `docker build --pull -t $IMAGE_NAME:ci .build/stremio-unified`
  - `scan`: Trivy con `exit-code 1`, `ignore-unfixed`, severidad HIGH/CRITICAL
  - `push`: GHCR con `GITHUB_TOKEN` (no requiere PAT), tags `sha`, `latest`, `develop`, semver
  - `sbom`: `anchore/sbom-action` (Syft) → SPDX JSON subido como artifact
  - `cosign`: Firma keyless diferida a fase C (opcional)
- [x] **Dependabot:** `.github/dependabot.yml` para npm + Docker + GitHub Actions
- [ ] **Renovate:** `renovate.json` (opcional, no incluido)
- [ ] **Branch Protection:** Requerir CI pass + 1 review (configuración manual del repo)
- [x] **Secrets GHCR:** no hace falta PAT; `permissions: packages: write` + `GITHUB_TOKEN`

#### Criterios de Aceptación
- PR a `develop`/`master` → CI verde (secrets, lint, test, audit, build, scan)
- Merge a `master` → imagen en `ghcr.io/<owner>/homeserver-unified:latest` + tag SHA
- Trivy 0 HIGH/CRITICAL vulns en imagen ✅ (ver log)
- `npm audit` 0 critical ✅
- Coverage ≥ 80%: **pendiente** (actual 63.5% lines; se activa el gate al cerrar F03/F04)
- Dependabot PRs semanales ✅

#### Tests Requeridos
- Pipeline completo en PR de prueba (pendiente del primer push a GitHub)
- Verificar imagen en GHCR pullable y corrable (pendiente)

#### Archivos Afectados
- `.github/workflows/ci.yml` (reescrito)
- `.github/dependabot.yml` (nuevo)
- `.build/stremio-unified/Dockerfile` (endurecido: sin npm/corepack en runtime)
- `.build/stremio-unified/.dockerignore` (verificado)

#### 📝 Registro de Ejecución — 2026-12-10

| Validación | Resultado |
|------------|-----------|
| Sintaxis YAML | ✅ `ci.yml` y `dependabot.yml` parsean correctamente |
| Trivy (imagen previa) | ❌ **35 HIGH/CRITICAL** — todos en `npm`/`corepack` global (tar, pacote, cross-spawn, brace-expansion) |
| Mitigación | ✅ Se eliminó `npm`, `npx` y `corepack` de la etapa final del Dockerfile (no se usan en runtime) |
| Trivy (imagen nueva) | ✅ **0 HIGH/CRITICAL** (`--ignore-unfixed`) |
| Contenedor recreado | ✅ `healthy`; `/health/ready` OK |
| Tests | ✅ 155 passed / 4 skipped |
| Cobertura actual | 63.5% lines, 49.6% branches (reportada como artifact, sin bloqueo aún) |

**Pendiente manual (requiere acceso al repo en GitHub):**
1. Primer push para validar el pipeline real y la publicación en GHCR.
2. Activar Branch Protection en `master` (require CI + review).
3. Opcional fase C: firmar imagen con Cosign keyless.

---

### **F06: contract-tests** 🟡 ALTO
**Rama:** `feature/contract-tests`  
**Objetivo:** Tests de contrato contra APIs externas (Trakt, TMDB, RPDB, Fanart) sin red (mocks de `fetch`) + tests de integración reales opcionales

> **Decisión:** se usaron mocks nativos de `global.fetch` (cero dependencias) en lugar de
> `nock`/`msw`. Mismo objetivo —validar el contrato HTTP— con menos superficie de ataque
> en devDependencies y coherente con los tests existentes.

#### Checklist
- [x] **Trakt Contract Tests:** `tests/contract/trakt.test.js` + `tests/contract/trakt-auth.test.js`
  - Mock `/users/me/watched/*`, `/watchlist/*`, `/recommendations/*`, `/users/settings`
  - Validar paginación (`x-pagination-page-count`, tope 10), ventanas `skip/limit`, 401/500/red
  - Device Code Flow: `device/start`, `device/poll`, `slow_down` (429), `access_denied`
  - Refresh de token (`grant_type=refresh_token`) y reintento sin `redirect_uri`
- [x] **TMDB Contract Tests:** `tests/contract/tmdb.test.js`
  - Mock `/find/{imdb_id}`, `/movie/{id}`, `/tv/{id}`, `/tv/{id}/season/{n}`, `/external_ids`
  - Validar `append_to_response=external_ids`, `include_image_language`, `language` es/en
  - Validar 404, 429 con reintento, 429 persistente y error de red → `null`
- [x] **RPDB Contract Tests:** `tests/contract/rpdb.test.js`
  - Mock póster `img/{type}/{tmdbId}.jpg`
  - Validar 200/403/404/red, lectura sólo de cabeceras (cancel del body) y caché
- [x] **Fanart Contract Tests:** `tests/contract/fanart.test.js`
  - Mock `/movies/{tmdb_id}`, `/tv/{tmdb_id}`
  - Validar orden de fallback de logos (movie/tv), 404, error de red y ausencia de key
- [x] **Integración Real (Opcional, manual):** `tests/integration/live-api.test.js`, se activa con `LIVE_API_TESTS=1`, requiere secretos reales

#### Criterios de Aceptación
- Todos los contract tests pasan en CI (mock, sin red)
- Cobertura de paths de error: 401, 404, 429, 500, timeout/red
- Integración real documentada en `docs/08-Guia-Server.md` (cómo correr manual)

#### Tests Requeridos (Nuevos) — reales
- `tests/contract/trakt.test.js` (**18**) + `trakt-auth.test.js` (**9**) = 27
- `tests/contract/tmdb.test.js` (**16**)
- `tests/contract/rpdb.test.js` (**9**)
- `tests/contract/fanart.test.js` (**10**)
- **Total contrato: 62 tests** (sin red) + 4 de integración (skipped por defecto)

#### Archivos Afectados
- `tests/contract/` (nuevo directorio + `helpers.js`)
- `tests/integration/` (nuevo directorio)
- `package.json` (scripts `test:contract`, `test:integration`)
- No se requirió `jest.config.js`: el `testMatch` por defecto ya incluye subdirectorios

#### 📝 Registro de Ejecución — 2026-12-10

| Validación | Resultado |
|------------|-----------|
| `npm run test:contract` | ✅ **62/62** en 5 suites (~3 s) |
| `npm test` (suite completa) | ✅ **155 passed**, 4 skipped (integración) |
| `npm run test:integration` sin flag | ✅ 4 skipped (no toca red) |
| `npm run lint` | ✅ sin errores |
| Cobertura de errores | ✅ 401, 404, 429 (con reintento), 500, red, timeouts |
| CI-ready | ✅ sin secretos, sin red, determinista |

---

## 🟡 FASE B — PUBLICAR PRIVADO

---

### **F07: tailscale-deploy** 🟡 ALTO
**Rama:** `feature/tailscale-deploy`  
**Objetivo:** Deploy addon via Tailscale Serve (HTTPS válido, 0 €, privado)

#### Checklist
- [ ] Instalar Tailscale en host (Windows/WSL2 o VPS): `tailscale up`
- [ ] En admin.tailscale.com → habilitar **"HTTPS Certificates"** (DNS)
- [ ] Verificar certificado: `tailscale cert <host>.<tailnet>.ts.net` → válido
- [ ] Publicar addon: `tailscale serve --bg --https=443 http://127.0.0.1:3334`
- [ ] Verificar acceso: `curl https://<host>.<tailnet>.ts.net/health/live` → 200
- [ ] Configurar addon: `PUBLIC_URL=https://<host>.<tailnet>.ts.net`, `TRUST_PROXY=1`
- [ ] Reiniciar addon: `docker compose restart stremio-unified`
- [ ] Probar en TV/PC con Tailscale app: abrir `/configure`, generar manifest, instalar `stremio://`
- [ ] Documentar en `docs/08-Guia-Server.md`: sección "Despliegue Tailscale"

#### Criterios de Aceptación
- `https://<host>.<tailnet>.ts.net/configure` carga en TV/PC (con Tailscale app)
- `stremio://<host>.<tailnet>.ts.net/c/{configId}/manifest.json` instala en Stremio TV
- Certificado válido (Let's Encrypt via Tailscale), sin warnings TLS
- Acceso solo para dispositivos en tailnet (ACLs por defecto)

#### Tests Requeridos
- Smoke test manual: TV + PC instalando addon
- Verificar logs: `docker logs stremio-unified` sin errores TLS

#### Archivos Afectados
- `docs/08-Guia-Server.md` (nueva sección)
- `.env.unified` (actualizar `PUBLIC_URL`, `TRUST_PROXY`)

---

### **F08: cloudflare-tunnel** 🟡 ALTO (Alternativa a F07)
**Rama:** `feature/cloudflare-tunnel`  
**Objetivo:** Deploy via Cloudflare Tunnel + dominio propio

#### Checklist
- [ ] Dominio en Cloudflare (DNS proxied)
- [ ] Crear túnel en Zero Trust Dashboard → copiar token
- [ ] Servicio `cloudflared` en `compose/infrastructure.yml` (descomentar + configurar)
- [ ] Ingress config: `stremio.tudominio.com` → `http://unified:3334`
- [ ] DNS: CNAME `stremio` → `<tunnel-id>.cfargotunnel.com` (proxied)
- [ ] Cloudflare Access: Política **solo** para `stremio.tudominio.com/configure*` (Allow tu email)
- [ ] Rutas addon (`/c/*`, `/manifest.json`, `/stream/*`, `/meta/*`, `/catalog/*`) → **Bypass** Access
- [ ] Configurar addon: `PUBLIC_URL=https://stremio.tudominio.com`, `TRUST_PROXY=1`
- [ ] WAF/Rate Limit: Regla managed challenge para `/configure`, rate limit 10r/s global
- [ ] Probar: `curl https://stremio.tudominio.com/health/live` → 200
- [ ] Probar en TV/PC sin Tailscale: instalar via `stremio://`

#### Criterios de Aceptación
- Addon accesible en `https://stremio.tudominio.com` sin Tailscale
- `/configure` protegido por Cloudflare Access (login email)
- Rutas addon públicas (Stremio puede acceder sin auth)
- TLS válido (Cloudflare managed), HSTS header presente
- WAF bloquea bots conocidos en `/configure`

#### Tests Requeridos
- Smoke test: TV/PC sin Tailscale instala addon
- Verificar Access: `/configure` pide login, `/manifest.json` no
- Verificar headers: `Strict-Transport-Security`, `X-Content-Type-Options`

#### Archivos Afectados
- `compose/infrastructure.yml` (cloudflared service)
- `cloudflare/ingress.yml` (nuevo, config túnel)
- `docs/08-Guia-Server.md` (sección Cloudflare Tunnel)

---

### **F09: automated-backups** 🟡 ALTO
**Rama:** `feature/automated-backups`  
**Base:** `scripts/backup.ps1`, `scripts/restore.ps1` existentes (auditoría Sesión 9), completar y automatizar

#### Checklist
- [x] **Backup Script (`scripts/backup.sh` + wrapper `.ps1`):**
  - Dump PostgreSQL: `unified` siempre; `comet`/`mediafusion` con `--all-dbs`
  - Dump Redis: `redis-cli BGSAVE` + copia de `dump.rdb`
  - Backup `.env`, `.env.unified`, `compose/.env`, `configs/`, compose YAML
  - Backup `data/unified/certs/` y volúmenes AIOStreams/AIOMetadata
  - Output: `backups/homeserver-backup-<timestamp>.tar.gz[.age]` + `.sha256`
  - Retención local: 30 días (`BACKUP_RETENTION_DAYS`)
- [x] **Restore Script (`scripts/restore.sh` + wrapper `.ps1`):**
  - Desencriptar → extraer → restaurar PG (`psql`), Redis (`dump.rdb`), volúmenes
  - Validar integridad: checksum SHA256
  - Dry-run mode: `--dry-run` y `--list`
- [x] **Cifrado:** `age` con `BACKUP_AGE_RECIPIENT` / `BACKUP_AGE_IDENTITY_FILE` (no en repo)
- [x] **Destino:** Local + remoto con `restic` (B2/S3/ruta local)
- [x] **Automatización:** Task Scheduler (Windows) o systemd timer (`deploy/systemd/`) → daily 03:00
- [x] **Verificación:** `scripts/verify-backup.sh` → checksum + decrypt + restore real (`--full`)
- [x] **Alertas:** fallo/éxito → Telegram (`TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`)

#### Criterios de Aceptación
- `scripts/backup.ps1` ejecuta sin errores → genera `.tar.gz.age` válido
- `scripts/restore.ps1` restaura en entorno limpio → servicios arrancan
- `scripts/verify-backup.ps1` pasa (restore test mensual)
- Backup remoto verificable en B2/S3
- Alerta dispara en fallo (test: romper script intencionalmente)

#### Tests Requeridos
- Integration test: backup → restore → verify services up (en staging/VPS)
- Test cifrado: archivo `.age` no legible sin clave

#### Archivos Afectados
- `scripts/backup.ps1` (completar)
- `scripts/restore.ps1` (completar)
- `scripts/verify-backup.ps1` (nuevo)
- `scripts/backup-restore-test.ps1` (nuevo, para CI/staging)
- `.env.backup.example` (nuevo; reemplaza las variables sueltas en `.env.example`)
- `docs/04-Backups.md` (procedimiento real)

#### 📝 Registro de Ejecución — 2026-12-12

| Validación | Resultado |
|------------|-----------|
| `backup.sh` (lean) | ✅ **76 MB en 19 s**; unified + Redis + volúmenes + envs/certs |
| `backup.sh --all-dbs` | ✅ incluye Comet/MediaFusion (medido: ~1 GB comprimido) |
| Cifrado age | ✅ `.tar.gz.age` generado y descifrado con la clave privada |
| `verify-backup.sh --full` | ✅ restauró `unified.sql` en Postgres temporal (`user_configs=2`) |
| `restore.sh --dry-run` | ✅ lista contenido y manifest sin tocar nada |
| Retención | ✅ 30 días local + restic 7/4/6 |
| Automatización | ✅ systemd service/timer + instrucciones Task Scheduler |
| Alertas | ✅ Telegram en fallo; éxito opt-in |

**Decisión:** excluir Comet/MediaFusion DB por defecto. Son cachés de 6.5 GB y
1 GB que se repueblan solas; el backup diario baja de ~1 GB a 76 MB.

---

### **F10: external-monitoring** 🟡 ALTO
**Rama:** `feature/external-monitoring`  
**Objetivo:** Monitoreo externo (fuera del host) + alertas

#### Checklist
- [x] **Uptime Kuma Externo:** guía para Healthchecks.io (gratis 20 checks) / UptimeRobot
- [x] Checks HTTP cada 60s documentados:
  - `https://<host>/health/ready`
  - `https://<host>/health/live`
  - `https://<host>/c/{configId}/manifest.json` (con config de prueba)
- [x] **Alertas:** Telegram bot + webhook Healthchecks.io documentado (< 2 min)
- [x] **Heartbeat:** `src/jobs/heartbeat.js` envía ping cada 5 min (`HEALTHCHECKS_PING_URL`)
- [x] **Dashboard:** Uptime Kuma interno + externo
- [x] **SLO/SLI:** 99.5% availability, p95 stream < 2 s, error rate < 1%
- [x] **Runbook:** `docs/runbooks/addon-down.md`, `docs/runbooks/high-latency.md`

#### Criterios de Aceptación
- Caída addon → alerta Telegram en < 2 min
- Recuperación → alerta "resolved"
- Heartbeat missing → alerta "dead man's switch"
- Dashboard externo muestra uptime 99.9%+ histórico

#### Tests Requeridos
- Simular caída: `docker stop stremio-unified` → alerta llega
- Simular latencia: `tc qdisc add dev eth0 root netem delay 5s` → alerta latency

#### Archivos Afectados
- `src/jobs/heartbeat.js` (nuevo, job interno)
- `docs/runbooks/` (nuevos)
- `.env.unified.example` (añadir `HEALTHCHECKS_IO_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`)

---

## 🟢 FASE C — PRODUCTO (Multi-dispositivo, Observabilidad, CI/CD Avanzado)

---

### **F18: config-panel-session-auth** ✅ BAJO
**Rama:** `feature/config-panel-session-auth` (merge FF a `master` y push el 2026-12-17, `423209f`)
**Objetivo:** login real del panel con formulario + cookie de sesión firmada; proteger `/`, `/index.html`, `/configure` y `/api/*` sin guardar el token crudo; separar CORS del plano de datos y validar `Origin` (CSRF).

#### Checklist
- [x] **Sesión firmada (`src/lib/session.js`):** HMAC-SHA256 sobre payload `{sub:'admin',iat,exp}`; clave `SESSION_SECRET` (fallback derivado de `CONFIGURE_TOKEN`); TTL 60 s–24 h (default 2 h); verificación en tiempo constante y `iat` con tolerancia de reloj.
- [x] **Middleware (`src/middleware/configure-auth.js`):** `requireConfigureAccess` para `/`, `/index.html`, `/configure`, `/api/config`, `/api/server-info` y auth Trakt; devuelve login HTML 401 en páginas y JSON `{error:{code,message}}` en API. Acepta cookie firmada, header `X-Configure-Token` y bootstrap `?token=` sólo en `GET /configure`.
- [x] **Login/logout (`src/routes/auth-panel.js`):** `POST /api/auth/login` valida token en body y emite `configure_session` (`HttpOnly`, `SameSite=Lax`, `Secure` en HTTPS, Path `/`); `POST /api/auth/logout` limpia cookie; `GET /api/auth/session` informa estado. Rate limit estricto `LOGIN_RATE_LIMIT_MAX` (default 10/min).
- [x] **CSRF y CORS (`src/app.js`):** `requireSameOrigin` en mutaciones `/api/*` (403 `invalid_origin`); CORS `*` sólo en plano de datos; `/api/*`, `/configure`, `/index.html`, `/`, `/auth/*` sin `Access-Control-Allow-Origin`.
- [x] **Orden de rutas:** `express.static({index:false})` después de las rutas guardadas; guard de ruta normalizada (decode %, `//`, `./`, `\`, mayúsculas) para que ninguna variante de `/index.html` o `/` esquive `requireConfigureAccess`; se eliminó el bypass de `/` e `/index.html`.
- [x] **Front (`public/login.html`, `public/index.html`):** formulario de login; logout en el panel; los 401 redirigen a `/configure`; extracción de `error.message` real de la API en errores no-JSON/JSON.
- [x] **Auth Trakt:** `/auth/trakt/refresh`, `/exchange`, `/diagnose` y `/setup` usan `requireConfigureAccess` (sesión o header; sin cookie `configure_token` cruda).
- [x] **Docs y entorno:** `SESSION_SECRET`, `SESSION_TTL_SECONDS`, `LOGIN_RATE_LIMIT_MAX` en `.env` de ejemplo; OpenAPI, seguridad, guía, runbook de rotación y tracker actualizados.

#### Criterios de Aceptación
- Sin sesión: `/`, `/index.html`, `/configure` → 401 con formulario; `/api/server-info` y `/api/config` → 401 JSON estructurado.
- Login correcto devuelve cookie firmada que **no contiene** `CONFIGURE_TOKEN`; manipulada, vencida o con otra clave → 401.
- `X-Configure-Token` sigue funcionando para scripts y runbooks; `/c/:configId/...` no cambia.
- Mutación `/api/*` con `Origin` ajeno → 403; `/api/*` no expone CORS abierto; manifest/catálogo sí.
- Logout limpia cookie; el front vuelve al login ante 401 y muestra el mensaje real de error.
- Suite completa y `lint` verdes en local; contenedor reconstruido y flujo verificado en vivo (o pendiente explícito en el registro).

#### Tests Requeridos
- `tests/session.test.js`: firma, expiración, manipulación, `iat` futuro, TTL y flags de cookie.
- `tests/panel-auth.test.js`: login OK/malo, protección de rutas (incluye variantes normalizadas de `/` e `/index.html`), cookie firmada, bootstrap `?token=`, header legacy, logout, CSRF/Origin, CORS, API con sesión y rutas Trakt.
- `tests/panel-login-rate-limit.test.js`: 3 intentos/min y 4º 429 JSON.
- Regresión: `tests/security-hardening.test.js` actualizado (cookie vieja cruda rechazada) y `tests/config-server.test.js` sin cambios de comportamiento.

#### Archivos Afectados
- `src/lib/session.js` (nuevo)
- `src/middleware/configure-auth.js` (nuevo)
- `src/routes/auth-panel.js` (nuevo)
- `src/app.js`, `src/auth/trakt.js`
- `public/login.html` (nuevo), `public/index.html`
- `.env.unified.example`, `.build/stremio-unified/.env.example`
- `tests/session.test.js`, `tests/panel-auth.test.js`, `tests/panel-login-rate-limit.test.js`, `tests/security-hardening.test.js`, `tests/setup.js`
- Docs: `docs/00-ESTADO-PROYECTO.md`, `docs/00-Roadmap.md`, `docs/README.md`, `docs/01-Instalacion.md`, `docs/04-Backups.md`, `docs/05-Seguridad.md`, `docs/08-Guia-Server.md`, `docs/11-Guia-Oracle-Cloud.md`, `docs/api/openapi.yaml`, `docs/planning/03-FEATURE-BREAKDOWN.md`, `docs/planning/04-TEST-STRATEGY.md`, `docs/planning/06-QUALITY-GATES.md`, `docs/planning/07-EXECUTION-TRACKER.md`, `docs/planning/00-INDICE-PLANIFICACION.md`, `docs/runbooks/secret-rotation.md`, `docs/runbooks/config-revocation.md`

#### 📋 Registro de Ejecución - 2026-12-17

| Validación | Resultado |
|------------|-----------|
| `npm test` | ✅ 231 tests (227 passed, 4 skipped), 31 suites; cobertura 72,81 % líneas |
| `npm run lint` | ✅ limpio |
| Verificación en vivo | ✅ contenedor reconstruido y verificado en `:3334`: 29/29 checks OK (401/302, login+cookie firmada, bootstrap `?token=`, CSRF/Origin, CORS, logout, header legacy, variantes de `/index.html`) |

#### Fuera de alcance (sigue en F11/F12)
- Magic link, owner binding por email, tabla de dispositivos y revocación desde UI.
- Logout con revocación server-side instantánea: la cookie es stateless; se invalida rotando `SESSION_SECRET`.

---

### **F11: config-panel-auth** 🟡 PARCIAL (F18 cubre login básico)
**Rama:** `feature/config-panel-auth`  
**Objetivo:** Panel `/configure` multiusuario con magic link/Cloudflare Access, owner binding y devices (F12), sin tokens en localStorage

#### Checklist
- [ ] **Auth Strategy:** Delegar a Cloudflare Access (si túnel) o Magic Link email (si Tailscale/VPS directo)
- [ ] **Session:** JWT en cookie HttpOnly + SameSite=Lax, 24h expiry, refresh silencioso
- [ ] **Frontend:** `public/index.html` → `public/configure/` (mini SPA: login, config, devices)
  - Login: email → magic link → callback → set cookie → redirect `/configure`
  - Config: formulario reactivo, validación client + server
  - Devices: lista `configId` activos, botón revocar
- [ ] **Backend:** `src/routes/configure-panel.js`
  - `GET /configure` → sirve SPA si autenticado, 401/redirect login si no
  - `POST /api/auth/magic-link` → envía email (SendGrid/Resend/Postmark)
  - `GET /api/auth/callback?token=` → valida, set cookie
  - `GET /api/devices` → lista configs del usuario (owner)
  - `DELETE /api/devices/:configId` → revoca
- [ ] **Owner binding:** `user_configs` tabla → `owner_email` (email verificado via magic link)
- [ ] **Migración:** Configs existentes sin owner → marcar `legacy=true`, migración asistida en UI

#### Criterios de Aceptación
- `/configure` sin auth → redirect a login
- Magic link email llega en < 30s, click → cookie set → acceso panel
- Panel muestra config actual, permite editar API keys, catálogos, streams
- Lista devices con `configId`, último uso, botón revocar funciona
- Revocar → `configId` invalidado inmediatamente (404 en addon)
- No tokens en localStorage (solo cookie HttpOnly)

#### Tests Requeridos
- `tests/configure-panel.test.js`: login flow, config CRUD, device revocation
- E2E con Playwright (opcional): login → edit → save → verify addon works

#### Archivos Afectados
- `public/configure/` (nuevo: index.html, app.js, style.css)
- `src/routes/configure-panel.js` (nuevo)
- `src/db/postgres.js` (tabla `user_configs` + `owner_email`, `verified_at`)
- `src/middleware/auth.js` (nuevo: JWT verify, cookie parse)
- `tests/configure-panel.test.js` (nuevo)

---

### **F12: multi-device-config** 🟢 MEDIO
**Rama:** `feature/multi-device-config`  
**Objetivo:** Un `configId` por dispositivo, revocación individual, sin romper otros

#### Checklist
- [ ] **Device Registration:** Al instalar addon (`GET /c/{configId}/manifest.json`), si `configId` nuevo → registrar device: `device_id` (hash UA + IP), `last_seen`, `name` (editable)
- [ ] **Device List:** En panel `/configure` → sección "Mis Dispositivos"
- [ ] **Revocación Individual:** `DELETE /api/devices/:configId` → soft delete, addon devuelve 404 solo para ese `configId`
- [ ] **Config Compartida (Opcional):** "Clonar config a nuevo dispositivo" → nuevo `configId` con misma config cifrada
- [ ] **Expiración por Inactividad:** `configId` sin `last_seen` > 90 días → auto-revocado (job diario)
- [ ] **Audit Log:** Tabla `config_audit` (config_id, action, ip, user_agent, timestamp)

#### Criterios de Aceptación
- Instalar addon en TV → aparece en "Mis Dispositivos" con nombre "Living Room TV"
- Instalar en PC → aparece "Office PC"
- Revocar TV → TV muestra "Addon no encontrado", PC sigue funcionando
- Clonar config → nuevo `configId` instalable, config idéntica
- Inactividad 90 días → auto-limpieza (job verificado)

#### Tests Requeridos
- `tests/multi-device.test.js`: registro, listado, revocación, clonación, expiración
- Integración: 2 `configId` simultáneos, revocar uno, otro sigue vivo

#### Archivos Afectados
- `src/db/postgres.js` (tablas `devices`, `config_audit`)
- `src/routes/manifest.js` (device registration en `/c/:configId/manifest.json`)
- `src/routes/configure-panel.js` (device management endpoints)
- `src/jobs/device-cleanup.js` (nuevo, cron diario)
- `tests/multi-device.test.js` (nuevo)

---

### **F13: observability-metrics** 🟢 MEDIO
**Rama:** `feature/observability-metrics`  
**Objetivo:** Métricas Prometheus (`/metrics`) + Grafana Cloud dashboards

#### Checklist
- [x] **Prom Client:** `prom-client` en `src/metrics.js`
  - Counters: `homeserver_http_requests_total{method,route,status}`
  - Histograms: `homeserver_http_request_duration_seconds{method,route,status}`
  - Gauges/counters de proceso: `homeserver_process_*` (CPU, memoria, event loop, GC)
  - `stream_*`/`cache_*`/`trakt_*` quedan cubiertos por logs y por la latencia HTTP (se pueden agregar después)
- [x] **Endpoint:** `GET /metrics` con `Authorization: Bearer <METRICS_TOKEN>`; 404 si el token está vacío
- [ ] **Grafana Cloud:** Crear dashboards (documentado en `docs/13-Metricas-Prometheus.md`; falta la cuenta):
  - **Overview:** RPS, latency p50/p95/p99, error rate
  - **Streams:** Latencia por fuente (Comet/MediaFusion/AIOStreams), cache hit ratio, fallback rate
  - **Trakt/TMDB:** API calls, rate limit hits, latency
  - **System:** Memory, CPU, Redis/Postgres connections
- [ ] **Alertas Grafana:** Error rate > 5% 5m, p99 latency > 5s 5m (expresiones documentadas)

#### Criterios de Aceptación
- [x] `curl -H 'Authorization: Bearer ...' http://localhost:3334/metrics` → métricas Prometheus válidas
- [ ] Dashboards Grafana Cloud muestran datos en tiempo real
- [ ] Alertas disparan en condiciones de test (inyectar errores/latencia)
- [x] Cardinalidad controlada (labels: method, route, status — NO configId ni tokens)

#### 📝 Registro de Ejecución — 2026-12-12

| Validación | Resultado |
|------------|-----------|
| `/metrics` sin token | ✅ 404 (deshabilitado) |
| `/metrics` con token incorrecto | ✅ 401 |
| `/metrics` con Bearer correcto | ✅ 200 `text/plain` + `homeserver_http_requests_total` |
| Cardinalidad | ✅ test confirma `/c/:configId/manifest.json` y que el ID no aparece |
| Tests | ✅ 5 tests nuevos (`tests/metrics.test.js`) |

#### Tests Requeridos
- `tests/metrics.test.js`: counters incrementan, histograms registran, labels correctos
- Verificar cardinalidad: `promtool query instant 'count by (__name__)({__name__=~".+"})'`

#### Archivos Afectados
- `src/metrics.js` (nuevo)
- `src/app.js` (middleware metrics + `/metrics` endpoint)
- `src/routes/stream.js`, `catalog.js`, `meta.js`, `trakt-sync.js` (instrumentación)
- `src/middleware/cache.js` (cache hits/misses)
- `grafana/dashboards/` (nuevo: JSON dashboards)
- `tests/metrics.test.js` (nuevo)

---

### **F14: observability-tracing** 🟢 MEDIO
**Rama:** `feature/observability-tracing`  
**Objetivo:** Trazas distribuidas OpenTelemetry → Grafana Tempo / Jaeger

#### Checklist
- [ ] **OTel SDK:** `@opentelemetry/sdk-node`, `@opentelemetry/auto-instrumentations-node`
- [ ] **Exporter:** OTLP HTTP → Grafana Cloud Tempo endpoint (gratis)
- [ ] **Instrumentación Automática:** Express, fetch, pg, ioredis, axios
- [ ] **Spans Personalizados:**
  - `/stream` → child spans: `fetch_comet`, `fetch_mediafusion`, `fetch_aiostreams`, `dedupe`, `cache_set`
  - `/meta` → child spans: `tmdb_find`, `tmdb_detail`, `tmdb_seasons`, `rpdb_poster`, `fanart_art`, `trakt_checkmarks`
  - `/catalog` → child spans: `trakt_fetch`, `tmdb_enrich`, `cache_set`
- [ ] **Contexto:** `traceparent` propagado a llamadas salientes (Trakt, TMDB, backends)
- [ ] **Sampling:** `ParentBasedTraceIdRatio` 0.1 (10%) + always sample errors

#### Criterios de Aceptación
- Traza completa visible en Grafana Tempo para request `/stream`
- Latencia por span identificable (cuello de botella visible)
- Errores marcados en span (status: error, exception event)
- Sampling respeta 10% + errores

#### Tests Requeridos
- `tests/tracing.test.js`: spans creados, atributos correctos, propagación `traceparent`
- Verificar en Tempo: buscar trace por `http.route=/stream`

#### Archivos Afectados
- `src/telemetry.js` (nuevo: setup OTel)
- `src/index.js` (inicializar telemetry al inicio)
- `src/routes/stream.js`, `meta.js`, `catalog.js` (spans manuales)
- `package.json` (deps OTel)
- `.env.unified.example` (OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_SERVICE_NAME)

---

### **F15: advanced-ci-cd** 🟢 MEDIO
**Rama:** `feature/advanced-ci-cd`  
**Base:** F05 completado, añadir: SBOM, signing, deploy staging, release automation

#### Checklist
- [ ] **SBOM:** `syft ghcr.io/<usuario>/homeserver-unified:<tag> -o spdx-json=sbom.spdx.json` → upload artifact
- [ ] **Cosign Signing:** `cosign sign --yes ghcr.io/<usuario>/homeserver-unified:<tag>` (keyless con GitHub OIDC)
- [ ] **Verify:** `cosign verify --certificate-identity-regexp 'https://github.com/<usuario>/homeserver' ghcr.io/...`
- [ ] **Staging Deploy:** Job `deploy-staging` en PRs a `develop` → deploy a VPS staging (SSH + compose)
- [ ] **Release Automation:** `release.yml` en tag `v*` → changelog auto (conventional-changelog), GH Release, imagen `vX.Y.Z` + `latest`
- [ ] **Rollback:** Job manual `rollback` → deploy tag anterior en prod
- [ ] **Dependabot Auto-merge:** Para `patch` + `minor` con CI verde + tests passing

#### Criterios de Aceptación
- Imagen en GHCR tiene SBOM artifact descargable
- `cosign verify` pasa para imagen `latest` y tags `v*`
- PR a `develop` → staging deploy automático (URL efímera)
- Tag `v1.2.3` → Release GitHub + imágenes `v1.2.3` + `latest` firmadas
- Rollback manual funciona en < 5 min

#### Tests Requeridos
- Pipeline completo en release tag de prueba
- Verificar SBOM: `syft` output válido SPDX
- Verificar firma: `cosign verify` + `crane manifest`

#### Archivos Afectados
- `.github/workflows/ci.yml` (añadir sbom, sign, staging)
- `.github/workflows/release.yml` (nuevo)
- `.github/dependabot.yml` (auto-merge config)
- `renovate.json` (si usado)

---

### **F16: load-testing** 🟢 MEDIO
**Rama:** `feature/load-testing`  
**Objetivo:** Tests de carga k6 + chaos engineering básico

#### Checklist
- [x] **k6 Scripts:** `tests/load/`
  - `stream-load.js`: ramp-up configurable (`VUS`, default 10), `GET /c/{id}/stream/series/tt0111161:1:1.json`
  - `catalog-load.js`: ramp-up, catálogo + `skip=100`
  - `meta-load.js`: ramp-up, metadata de película
  - `mixed-load.js`: 70% stream, 20% meta, 10% catalog
  - `smoke.js`: 1 VU, valida el addon antes de cargar
- [x] **Thresholds:** p99 < 2.5 s (stream), p99 < 1.5 s (catalog) / < 1 s (meta), error rate < 1%
- [ ] **CI Integration:** Job `load-test` en `release.yml` (bloqueado por billing de GitHub; ejecución manual documentada)
- [ ] **Chaos (Opcional):** Litmus/Gremlin: kill pod `stremio-unified`, latency injection, Redis down
- [x] **Resultados:** `k6 run --summary-export` (documentado en `tests/load/README.md`)

#### 📝 Registro de Ejecución — 2026-12-13

| Validación | Resultado |
|------------|-----------|
| `k6 inspect` (5 scripts) | ✅ parsean con el módulo `common.js` |
| `smoke.js` contra el stack local | ✅ 2 requests, 0% errores, p95 27 ms |
| `requireEnv` en `setup()` | ✅ falla claro si falta `BASE_URL`/`CONFIG_ID` |
| Carga completa | ⏳ pendiente contra la VPS (evitar saturar Trakt/Real-Debrid) |

#### Criterios de Aceptación
- [ ] `k6 run tests/load/mixed-load.js` pasa thresholds en staging
- [x] Scripts y thresholds versionados; `smoke.js` validado localmente
- [ ] Reporte HTML generado y subido a CI artifacts (requiere CI)
- [ ] Chaos experiment: kill pod → recovery < 30s (healthcheck + restart policy)

#### Tests Requeridos
- `tests/load/*.js` (4 scripts k6)
- CI job ejecuta en staging pre-release

#### Archivos Afectados
- `tests/load/` (nuevo directorio: `common.js`, `smoke.js`, `catalog-load.js`, `meta-load.js`, `stream-load.js`, `mixed-load.js`, `README.md`)
- `.github/workflows/load-test.yml` (pendiente; bloqueado por billing)
- `docs/load-test-results/` (reportes archivados, opcional)

---

### **F17: runbooks-docs** 🟢 BAJO
**Rama:** `feature/runbooks-docs`  
**Objetivo:** Documentación operativa completa para producción

#### Checklist
- [x] **Runbooks (`docs/runbooks/`):**
  - `addon-down.md`: diagnóstico healthcheck, logs, restart, rollback
  - `high-latency.md`: identificar fuente (Trakt/TMDB/backends), cache, circuit breaker
  - `trakt-rate-limit.md`: backoff, cache negativo, reducir concurrencia
  - `cert-expiry.md`: renovar cert Tailscale/Cloudflare, verificar HSTS
  - `backup-restore.md`: procedimiento restore punto en el tiempo
  - `config-revocation.md`: revocar dispositivo comprometido
  - `secret-rotation.md`: rotar keys sin downtime
- [x] **API Docs:** OpenAPI 3.0 spec en `docs/api/openapi.yaml` (endpoints internos + addon)
- [x] **Arquitectura Actualizada:** `docs/02-Arquitectura.md` con addon unificado, config server-side, despliegue
- [x] **Troubleshooting:** `docs/08-Guia-Server.md` actualizado con Fase A/B/C cambios

#### 📝 Registro de Ejecución — 2026-12-12

| Validación | Resultado |
|------------|-----------|
| Runbooks | ✅ 7 runbooks + índice en `docs/runbooks/` |
| OpenAPI | ✅ `docs/api/openapi.yaml` parsea (16 paths, 4 schemas) |
| Arquitectura | ✅ reescrita con topología PC/VPS, config server-side y observabilidad |
| Rotación de clave | ✅ `src/lib/reencrypt.js` + `scripts/rotate-config-key.js` (dry-run y transacción) |
| Tests | ✅ 4 tests nuevos de re-cifrado |

#### Criterios de Aceptación
- Runbooks seguibles por otro dev (paso a paso, comandos exactos)
- OpenAPI spec válida (`swagger-codegen validate`)
- Arquitectura refleja estado real post-Fase A/B

#### Tests Requeridos
- Validar OpenAPI: `swagger-codegen validate -i docs/api/openapi.yaml`
- Peer review: otro dev sigue runbook `addon-down.md` en staging

#### Archivos Afectados
- `docs/runbooks/` (7 archivos nuevos)
- `docs/api/openapi.yaml` (nuevo)
- `docs/02-Arquitectura.md` (actualizar)
- `docs/08-Guia-Server.md` (actualizar)

---

## 📋 Matriz de Dependencias (Orden de Ejecución)

```mermaid
graph TD
    F01 --> F02
    F01 --> F05
    F02 --> F03
    F02 --> F04
    F02 --> F05
    F02 --> F06
    F02 --> F07
    F02 --> F08
    F02 --> F09
    F02 --> F10
    F03 --> F04
    F03 --> F11
    F04 --> F11
    F03 --> F12
    F11 --> F12
    F05 --> F15
    F07 --> F17
    F08 --> F17
    F13 --> F14
    F13 --> F16
    F15 --> F16
```

---

## 🎯 Quick Wins (Pueden Hacerse en Paralelo, Sin Bloquear)

| Quick Win | Rama | Esfuerzo | Valor |
|-----------|------|----------|-------|
| Actualizar `docs/05-Seguridad.md` | `docs/update-security-doc` | 1 h | Contexto equipo |
| Añadir `.editorconfig` | `chore/editorconfig` | 15 min | Consistencia |
| Migrar el TLS antes del vencimiento de `local-ip.co` (2026-12-22, no renovable) | `chore/renew-cert` | 2-4 h | Evitar breaking TV |
| Hardening `start-homeserver.bat` (idempotente, sin `docker rm -f`) | `chore/start-script` | 1 h | DX |
| Unificar versiones `package.json` / `manifest.js` / `index.js` | `chore/version-sync` | 30 min | Release limpio |

---

## 📝 Convenciones por Feature

| Convención | Detalle |
|------------|---------|
| **Rama** | `feature/<slug>` desde `develop` |
| **Commits** | `feat(<slug>): descripción` / `fix(<slug>): descripción` |
| **PR Title** | `[F##] <Título>` ej: `[F03] Config server-side: configId + AES-GCM` |
| **PR Description** | Checklist del feature + criterios aceptación + cómo testear |
| **Review** | 1 approval mínimo, CI verde, tests nuevos pasan |
| **Merge** | Squash & merge a `develop`, borrar rama |
| **Changelog** | Actualizar `CHANGELOG.md` en mismo PR (Keep a Changelog format) |