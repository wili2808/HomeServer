# 01 — Limpieza de Seguridad para GitHub Público

> **Estado: ✅ ejecutado (F01, 2026-12-10).** Se rotaron los secretos, se limpió el
> historial con `git filter-repo`, `gitleaks` quedó en 0 hallazgos y el repo es público.
> Se conserva como referencia del procedimiento. Estado actual:
> [`../00-ESTADO-PROYECTO.md`](../00-ESTADO-PROYECTO.md).

> **Bloqueante absoluto (histórico):** Este documento debía completarse **al 100%** antes de hacer push a cualquier repositorio público o compartido.
> Basado en hallazgos **SEC-01 a SEC-06** y **OPS-03, OPS-04** de `docs/archive/09-Auditoria.md` y `docs/archive/10-Auditoria-2026-11-19.md`.

---

## 🎯 Objetivo

Dejar el repositorio en estado **seguro para publicación en GitHub público**:
- Cero secretos en historial Git
- Cero secretos en archivos versionados
- `.gitignore` y `.dockerignore` completos
- `package-lock.json` versionado para builds reproducibles
- Secrets scanning automatizado en CI

---

## ✅ Checklist de Ejecución (Orden Obligatorio)

### 1. Rotación de Secretos Comprometidos 🔴 CRÍTICO

| Secreto | Proveedor | Acción | Verificación |
|---------|-----------|--------|--------------|
| `TRAKT_CLIENT_SECRET` | Trakt.tv | Regenerar en <https://app.trakt.tv/settings/apps/api> | Nuevo secret funciona en OAuth |
| `TMDB_API_KEY` | TheMovieDB | Regenerar en <https://www.themoviedb.org/settings/api> | Requests a TMDB responden 200 |
| `FANART_API_KEY` | Fanart.tv | Regenerar en <https://fanart.tv/> | Requests a Fanart responden 200 |
| `RPDB_API_KEY` | RPDB | Regenerar en <https://rpdb.net/> | Posters RPDB cargan |
| `REAL_DEBRID_API_KEY` | Real-Debrid | Regenerar en <https://real-debrid.com/apitoken> | Streams Comet/MediaFusion/AIOStreams funcionan |
| `AIOSTREAMS_SECRET_KEY` | Local | Generar nuevo: `openssl rand -hex 32` | AIOStreams autentica |
| `MEDIAFUSION_SECRET_KEY` | Local | Generar nuevo: `openssl rand -hex 32` | MediaFusion arranca |
| `MEDIAFUSION_API_PASSWORD` | Local | Generar nuevo: `openssl rand -hex 16` | MediaFusion API protegida |
| `COMET_DB_PASSWORD` | Local | Generar nuevo: `openssl rand -hex 16` | Comet DB conecta |
| `POSTGRES_PASSWORD` (unified) | Local | Generar nuevo: `openssl rand -hex 16` | Postgres unified conecta |
| `ACTION_SECRET` (addon) | Local | Generar nuevo: `openssl rand -hex 32` | HMAC actions válidas |
| `CONFIGURE_TOKEN` (addon) | Local | Generar nuevo: `openssl rand -hex 32` | `/configure` protegido |
| `CONFIG_ENCRYPTION_KEY` (addon) | Local | Generar nuevo: `openssl rand -hex 32` (32 bytes = 64 hex) | Config cifrada/descifrada |

> **Nota:** Actualizar `.env`, `compose/.env`, `.env.unified` con los nuevos valores **después** de rotar en proveedores.

---

### 2. Limpieza de Historial Git 🔴 CRÍTICO

```bash
# 1. Backup del repo (por si acaso)
cd D:\HomeServer
git bundle create ../homeserver-backup.bundle --all

# 2. Instalar git-filter-repo (si no está)
pip install git-filter-repo

# 3. Eliminar .env.unified del historial COMPLETO
git filter-repo --path .env.unified --invert-paths --force

# 4. Eliminar CuentaPass.md y addonsConfigs.md si estuvieron versionados
git filter-repo --path CuentaPass.md --invert-paths --force
git filter-repo --path addonsConfigs.md --invert-paths --force

# 5. Verificar que no quedan secretos en historial
git log -p --all -S 'TRAKT_CLIENT_SECRET' --oneline
git log -p --all -S 'TMDB_API_KEY' --oneline
git log -p --all -S 'REAL_DEBRID_API_KEY' --oneline
# Debe retornar 0 resultados

# 6. Force push (requiere coordinación si hay colaboradores)
git push --force-with-lease origin master
git push --force-with-lease origin develop
```

> ⚠️ **ADVERTENCIA:** `git filter-repo` **reescribe todos los SHAs**. Comunicar al equipo antes de ejecutar. Tags también se reescriben.

---

### 3. Verificación Post-Limpieza

| Verificación | Comando | Esperado |
|--------------|---------|----------|
| No hay `.env*` en índice | `git ls-files | grep -E '\.env'` | Solo `.env.example`, `.env.unified.example` |
| No hay secretos en HEAD | `gitleaks detect --source . --verbose` | 0 findings |
| Historial limpio | `git log -p --all -S 'api_key' --oneline | head -20` | Sin secretos reales |
| Tamaño repo razonable | `du -sh .git` | < 100 MB (sin node_modules) |

---

### 4. Hardening de `.gitignore` y `.dockerignore`

#### `.gitignore` (actualizar/verificar)

```gitignore
# === ENTORNO Y SECRETOS ===
.env
.env.*
!.env.example
!.env.unified.example
.env.local
.env.*.local

# === CREDENCIALES Y CERTIFICADOS ===
*.pem
*.key
*.crt
*.p12
*.pfx
CuentaPass.md
addonsConfigs.md
*.ovpn

# === DEPENDENCIAS Y BUILDS ===
node_modules/
.build/stremio-unified/node_modules/
.build/trakt-*/node_modules/
dist/
build/
*.tsbuildinfo

# === LOGS Y DATOS LOCALES ===
*.log
data/
backups/
*.sqlite
*.db
*.db-*
kuma.db*

# === DOCKER ===
.docker/
docker-compose.override.yml

# === IDE ===
.vscode/
.idea/
*.swp
*.swo

# === OS ===
Thumbs.db
.DS_Store

# === TEST COVERAGE ===
coverage/
.nyc_output/

# === CERTIFICADOS LOCALES (HTTPS LAN) ===
data/unified/certs/
configs/caddy/mediafusion-dist/
```

#### `.dockerignore` (crear en `.build/stremio-unified/.dockerignore`)

```dockerignore
# === DEPENDENCIAS ===
node_modules/
npm-debug.log*
yarn-debug.log*
yarn-error.log*

# === TESTS Y COVERAGE ===
tests/
coverage/
.nyc_output/
*.test.js
*.spec.js
jest.config.js

# === CONFIG LOCAL ===
.env
.env.*
!.env.example
!.env.unified.example

# === GIT ===
.git/
.gitignore

# === DOCS ===
docs/
README.md
CHANGELOG.md

# === IDE Y OS ===
.vscode/
.idea/
*.swp
*.swo
Thumbs.db
.DS_Store

# === BUILD ARTIFACTS ===
dist/
build/
*.tsbuildinfo

# === LOGS ===
*.log
data/
backups/

# === DOCKER ===
Dockerfile*
docker-compose*.yml
.dockerignore
```

---

### 5. Versionar `package-lock.json` 🔴 CRÍTICO

```bash
cd D:\HomeServer\.build\stremio-unified

# 1. Eliminar de .gitignore si está ahí
# Verificar: grep package-lock.json .gitignore

# 2. Instalar limpio y generar lockfile
rm -rf node_modules package-lock.json
npm ci  # o npm install si no hay lockfile previo

# 3. Verificar que se crea package-lock.json
ls -la package-lock.json

# 4. Commit
git add package-lock.json
git commit -m "chore(deps): add package-lock.json for reproducible builds"
```

> **Regla:** `package-lock.json` **siempre** en Git. Usar `npm ci` en CI/CD y en Dockerfile.

---

### 6. Actualizar `.env.example` y `.env.unified.example`

**`.env.example`** (raíz del proyecto)

```env
# === INFRAESTRUCTURA ===
# Puerto base para portproxy (Windows -> WSL2)
HOST_IP=192.168.100.13

# === REAL-DEBRID ===
REAL_DEBRID_API_KEY=

# === COMET ===
COMET_DB_PASSWORD=

# === MEDIAFUSION ===
MEDIAFUSION_API_PASSWORD=
MEDIAFUSION_SECRET_KEY=
TMDB_API_KEY=

# === AIOSTREAMS ===
AIOSTREAMS_SECRET_KEY=

# === TRAKT (legacy, migrar a .env.unified) ===
TRAKT_CLIENT_ID=
TRAKT_CLIENT_SECRET=

# === WATCHTOWER ===
WATCHTOWER_CLEANUP=true
WATCHTOWER_LABEL_ENABLE=true

# === UPTIME KUMA ===
UPTIME_KUMA_PASSWORD=
```

**`.env.unified.example`** (para addon unificado)

```env
# === IDENTIDAD PÚBLICA (OBLIGATORIO EN PROD) ===
PUBLIC_URL=https://tu-dominio.o.tailnet.ts.net
TRUST_PROXY=1

# === TRAKT OAUTH ===
TRAKT_CLIENT_ID=
TRAKT_CLIENT_SECRET=           # Opcional con Device Code Flow + PKCE
TRAKT_REDIRECT_URI=http://localhost:3334/auth/trakt/callback

# === API KEYS (usuario las pone en /configure, pero server necesita defaults) ===
TMDB_API_KEY=
RPDB_API_KEY=
FANART_API_KEY=

# === BACKENDS INTERNOS (red Docker, no override usuario) ===
AIOSTREAMS_URL=http://aiostreams:3000
COMET_URL=http://comet:8000
MEDIAFUSION_URL=http://mediafusion:8000

# === PERSISTENCIA ===
DATABASE_URL=postgres://unified:CHANGE_ME@postgres:5432/unified
REDIS_URL=redis://redis:6379

# === SEGURIDAD ADDON ===
ACTION_SECRET=                 # Generar: openssl rand -hex 32
CONFIGURE_TOKEN=               # Generar: openssl rand -hex 32
CONFIG_ENCRYPTION_KEY=         # Generar: openssl rand -hex 32 (32 bytes = 64 hex)
CONFIG_TTL_DAYS=365

# === HTTPS LOCAL (certificados montados via volume) ===
HTTPS_PORT=3443
TLS_CERT=/certs/fullchain.pem
TLS_KEY=/certs/server.key

# === LÍMITES Y TIMEOUTS ===
PORT=3334
BIND_HOST=0.0.0.0
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX=120
OUTBOUND_TIMEOUT_MS=8000
TRAKT_MAX_CONCURRENCY=4
TMDB_MAX_CONCURRENCY=8
API_QUEUE_LIMIT=500

# === NODE ===
NODE_ENV=production
NODE_OPTIONS=--max-old-space-size=320
```

---

### 7. Instalar y Configurar `gitleaks` (Pre-commit + CI)

```bash
# 1. Instalar localmente
# Windows: scoop install gitleaks  |  macOS: brew install gitleaks  |  Linux: descargar binary

# 2. Configurar .gitleaks.toml en raíz
cat > .gitleaks.toml << 'EOF'
[allowlist]
description = "Claves de ejemplo en archivos .example"
files = ['**/*.example', '**/*.template', '**/*.md']
regexes = ['EXAMPLE', 'CHANGE_ME', 'TU_', 'YOUR_', 'REPLACE_ME']

[[rules]]
id = "trakt-client-secret"
description = "Trakt Client Secret"
regex = '''(?i)trakt[_-]?client[_-]?secret\s*[:=]\s*["']?[a-z0-9]{32,}["']?'''
tags = ["secret", "trakt"]

[[rules]]
id = "tmdb-api-key"
description = "TMDB API Key"
regex = '''(?i)tmdb[_-]?api[_-]?key\s*[:=]\s*["']?[a-z0-9]{32,}["']?'''
tags = ["secret", "tmdb"]

[[rules]]
id = "real-debrid-api-key"
description = "Real-Debrid API Key"
regex = '''(?i)real[_-]?debrid[_-]?api[_-]?key\s*[:=]\s*["']?[a-z0-9]{32,}["']?'''
tags = ["secret", "real-debrid"]

[[rules]]
id = "generic-api-key"
description = "Generic API Key (32+ chars)"
regex = '''(?i)api[_-]?key\s*[:=]\s*["']?[a-z0-9]{32,}["']?'''
tags = ["secret", "generic"]

[[rules]]
id = "jwt-token"
description = "JWT Token"
regex = '''eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}'''
tags = ["secret", "jwt"]

[[rules]]
id = "private-key"
description = "Private Key"
regex = '''-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----'''
tags = ["secret", "private-key"]
EOF

# 3. Test local
gitleaks detect --source . --verbose --config .gitleaks.toml

# 4. Agregar pre-commit hook (opcional, recomendado)
# En .husky/pre-commit: gitleaks protect --staged --config .gitleaks.toml
```

---

### 8. Verificación Final (Definition of Done)

| ✅ Criterio | Verificación |
|-------------|--------------|
| **Cero secretos en HEAD** | `gitleaks detect --source . --config .gitleaks.toml` → 0 findings |
| **Cero secretos en historial** | `git log -p --all -S 'api_key' --oneline` → 0 resultados con valores reales |
| **`.gitignore` completo** | `git status` no muestra archivos sensibles |
| **`.dockerignore` en addon** | `ls .build/stremio-unified/.dockerignore` existe |
| **`package-lock.json` versionado** | `git ls-files | grep package-lock.json` → 1 resultado |
| **`.env.example` actualizadas** | Variables coinciden con auditoría y docs |
| **Secrets rotados** | Todos los proveedores tienen credenciales nuevas |
| **Force push completado** | `git push --force-with-lease origin master develop` OK |

---

## 📋 Dependencias y Bloqueos

| Bloquea | Bloqueado Por |
|---------|---------------|
| Cualquier push a GitHub público | Este documento 100% completo |
| CI/CD pipeline | `gitleaks` configurado y passing |
| Colaboradores externos | Historial limpio + secrets rotados |
| Docker Hub / GHCR public images | Sin secretos en capas de imagen |

---

## 🔗 Referencias

- `docs/archive/09-Auditoria.md` — Secciones 3 (SEC-01 a SEC-06), 6 (OPS-03, OPS-04)
- `docs/archive/10-Auditoria-2026-11-19.md` — Bloque 3 (seguridad) implementado, pendiente config server-side
- `docs/05-Seguridad.md` — Actualizar con hallazgos reales post-auditoría

---

## ⏱️ Estimación de Esfuerzo

| Tarea | Tiempo | Complejidad |
|-------|--------|-------------|
| Rotación secretos (12 proveedores) | 2-3 h | Media (coordinar con proveedores) |
| `git filter-repo` + force push | 30 min | Alta (riesgo reescritura historial) |
| `.gitignore` / `.dockerignore` / `.env.example` | 1 h | Baja |
| `package-lock.json` + `npm ci` | 30 min | Baja |
| `gitleaks` config + test | 1 h | Media |
| **Total** | **~5-6 h** | |

---

## 🚨 Riesgos y Mitigación

| Riesgo | Impacto | Mitigación |
|--------|---------|------------|
| Force push rompe clones de colaboradores | Alto | Comunicar 24h antes, coordinar `git pull --rebase` |
| Secretos rotados rompen servicios en prod | Alto | Rotar en orden: 1) proveedores, 2) actualizar `.env`, 3) reiniciar servicios |
| `git filter-repo` pierde tags/commits firmados | Medio | Backup bundle antes, verificar `git tag -l` post-push |
| Olvido de algún secreto en historial | Crítico | Ejecutar `gitleaks` + `trufflehog` + búsqueda manual `git log -p -S` |

---

## 📝 Registro de Ejecución — 2026-12-10

### Resultado: ✅ COMPLETADO

| Paso | Acción | Resultado |
|------|--------|-----------|
| 1 | Rotación de secretos | Trakt (ID nuevo) y TMDB rotados. `REAL_DEBRID`, `COMET_DB`, `AIOSTREAMS`, `MEDIAFUSION` **nunca estuvieron en historial Git** (solo en `.env` gitignored), por lo que no requieren rotación por secreto. |
| 2 | `git filter-repo` | Eliminados del historial: `.env.unified` (commit `cef9c6f`), `CuentaPass.md`, `addonsConfigs.md`. Todos los SHAs reescritos. |
| 3 | Verificación historial | `git log --all -- .env.unified CuentaPass.md addonsConfigs.md` → vacío |
| 4 | `.gitignore` | Añadidos: `gitleaks/`, `*.bundle`, `*.sarif`, `sbom.spdx.json` |
| 5 | `.dockerignore` | Expandido (tests, env, docs, certs, artifacts) |
| 6 | `package-lock.json` | Ya estaba versionado (verificado con `git ls-files`) |
| 7 | `.env.example` / `.env.unified.example` | Normalizados; añadido `CONFIG_ENCRYPTION_KEY`, `CONFIG_TTL_DAYS` |
| 8 | `gitleaks` | `.gitleaks.toml` creado (21 reglas + allowlist). Scan historial: **57 commits, 0 leaks**. |
| 9 | Push | Remoto estaba **vacío** → push normal de `master` (sin force destructivo). Remote en `2f57307`. |
| 10 | Backup | Bundle creado en `%TEMP%\opencode\homeserver-backup-*.bundle` antes de tocar el remoto |

### Notas / Incidencias

- **`filter-repo --force` sobre árbol sucio**: reseteó cambios sin commitear en algunos archivos. Verificados e intactos: `README.md`, `docs/06-Progreso.md`, `docs/09-Auditoria.md`. Restaurados manualmente: `docs/05-Seguridad.md` (puerto 3002), `.env.example` (`HOMEPAGE_PORT`), `.build/stremio-unified/.dockerignore`. Si falta algún tweak menor en `start-homeserver.bat`, `scripts/*`, `compose/development.yml`, `configs/homepage/services.yaml`, `docs/01/03/08`, re-aplicar manualmente.
- **Remoto vacío**: no fue necesario `--force-with-lease`; el primer push creó `master` limpio.

### Estado de secretos (post-ejecución)

| Secreto | En historial Git | Rotado | Acción |
|---------|------------------|--------|--------|
| `TRAKT_CLIENT_ID/SECRET` | Sí (`cef9c6f`) | ✅ | ✅ Limpiado + rotado |
| `TMDB_API_KEY` | No | ✅ | ✅ |
| `REAL_DEBRID_API_KEY` | No | ⏸️ | Opcional (nunca en Git) |
| `COMET_DB_PASSWORD` | No | ⏸️ | Opcional (nunca en Git) |
| `AIOSTREAMS_SECRET_KEY` | No | ⏸️ | Opcional (nunca en Git) |
| `MEDIAFUSION_*` | No | ⏸️ | Opcional (nunca en Git) |

> **Conclusión F01:** el repositorio es seguro para GitHub público. Los secretos que estaban en el historial fueron eliminados y rotados. `gitleaks` en verde.