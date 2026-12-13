# 04 — Estrategia de Testing (Test Strategy)

> **Objetivo:** Definir qué, cómo, cuándo y dónde testear para garantizar calidad en cada feature.
> Basado en auditoría: 93 tests/16 suites iniciales → **155 tests/21 suites** tras F02+F06. Meta: cobertura ≥ 80%, pirámide testing sólida.

> **Estado real (2026-12-13):** **211 tests** (207 passed, 4 skipped) en 28 suites;
> lint limpio; cobertura **71,36 % líneas**, 57,91 % ramas. Los 62 contract tests y los
> 5 scripts k6 existen. Lo pendiente es subir cobertura y correr la carga contra la VPS.

---

## 🎯 Principios de Testing

| Principio | Aplicación |
|-----------|------------|
| **Pirámide** | Unit (70%) → Integration (20%) → Contract/E2E (10%) |
| **Shift Left** | Tests en CI en cada PR, lint + type-check + unit en pre-commit |
| **Determinismo** | Sin flakiness: mocks deterministas, timeouts controlados, sin red real en CI |
| **Cobertura Significativa** | Branches > 80%, focus en paths de error, edge cases, security |
| **Documentación Viva** | Tests como especificación ejecutable (BDD-style names) |
| **Velocidad** | Suite unit < 30s, integration < 2min, load tests solo en staging/release |

---

## 📊 Pirámide de Testing Actual vs Objetivo

| Nivel | Actual | Objetivo | Herramientas |
|-------|--------|----------|--------------|
| **Unit** | ~50 tests | ≥ 150 | Jest, ts-jest (si TS), mocks manuales |
| **Integration** | ~20 tests | ≥ 50 | Jest + Testcontainers (PG/Redis) |
| **Contract** | **62** (F06) | ≥ 40 ✅ | Jest + mocks nativos de `fetch` (Trakt, TMDB, RPDB, Fanart) |
| **E2E** | 0 | ≥ 10 | Playwright (configure panel, install flow) |
| **Load** | 0 | 4 scripts | k6 (staging) |
| **Security** | 3 tests | ≥ 15 | Jest + custom (HMAC, SSRF, CSP, rate limit) |
| **Performance** | 0 | ≥ 5 | Jest + benchmarks (cache, dedupe, pagination) |

**Total Objetivo:** ~270 tests (vs **155 actuales**)

---

## 🧪 Por Tipo de Test

### 1. Unit Tests (Jest) — `tests/unit/`

**Qué testear:** Funciones puras, utilidades, middleware, helpers, crypto, cache logic, dedupe, pagination, rate limiting.

| Archivo | Cobertura Objetivo | Ejemplos |
|---------|-------------------|----------|
| `src/lib/crypto.js` | 100% | encrypt/decrypt round-trip, IV único, auth tag验证 |
| `src/lib/breaker.js` | 100% | state transitions (closed→open→half-open), thresholds |
| `src/lib/limiter.js` | 100% | semaphore FIFO, queue limit, slot release on error |
| `src/lib/timeout.js` | 100% | withTimeout resolve/reject/timeout |
| `src/lib/security.js` | 100% | safeEqual timing, parseCookies, sanitizeOrigin |
| `src/middleware/cache.js` | 95% | L1/L2 get/set/invalidate, TTL, stale-while-revalidate, size limit |
| `src/middleware/auth.js` | 90% | JWT verify, cookie parse, missing/invalid/expired |
| `src/routes/config-server.js` | 90% | CRUD config, TTL expiry, revocation, legacy migration |
| `src/api/trakt.js` | 85% | pagination helpers, watched cache, rate limit handling |
| `src/api/tmdb.js` | 85% | findByImdb, meta assembly, external_ids, image URLs |
| `src/streams/dedup.js` | 95% | dedupe by name+size, source order priority |
| `src/streams/proxy.js` | 80% | parallel fetch, timeout, fallback, error isolation |

**Convenciones:**
```javascript
// tests/unit/lib/crypto.test.js
describe('crypto', () => {
  describe('encryptConfig / decryptConfig', () => {
    test('round-trip: decrypt(encrypt(plaintext)) === plaintext', () => { ... })
    test('unique IV per encryption', () => { ... })
    test('tampered ciphertext throws', () => { ... })
    test('wrong key throws', () => { ... })
  })
})
```

---

### 2. Integration Tests (Jest + Testcontainers) — `tests/integration/`

**Qué testear:** Rutas HTTP completas, DB interactions, Redis cache, external API mocks, health checks.

| Archivo | Enfoque |
|---------|---------|
| `tests/integration/app.test.js` | App factory, middleware chain, error handling, CORS, Helmet headers |
| `tests/integration/manifest.test.js` | `/manifest.json`, `/c/:configId/manifest.json`, legacy deprecation |
| `tests/integration/catalog.test.js` | `/catalog/*` con/sin auth, paginación, cache, fallback empty |
| `tests/integration/meta.test.js` | `/meta/*` series/movies, checkmarks, RPDB/Fanart parallel, 6s deadline |
| `tests/integration/stream.test.js` | `/stream/*` parallel sources, hedged fallback, dedupe, cache, circuit breaker |
| `tests/integration/trakt-sync.test.js` | `/trakt-action` HMAC verify, expiry, replay, payload validation |
| `tests/integration/config-server.test.js` | Config CRUD, encryption at rest, device registration, revocation |
| `tests/integration/health.test.js` | `/health/live` (no IO), `/health/ready` (DB+Redis, cached 10s) |

**Testcontainers Setup:**
```javascript
// tests/setup/testcontainers.js
const { PostgreSqlContainer, RedisContainer } = require('@testcontainers/testcontainers')

let pgContainer, redisContainer

beforeAll(async () => {
  pgContainer = await new PostgreSqlContainer('postgres:17-alpine')
    .withDatabase('unified_test')
    .withUsername('test')
    .withPassword('test')
    .start()
  
  redisContainer = await new RedisContainer('redis:8-alpine').start()
  
  process.env.DATABASE_URL = pgContainer.getConnectionUri()
  process.env.REDIS_URL = redisContainer.getConnectionUri()
})

afterAll(async () => {
  await pgContainer?.stop()
  await redisContainer?.stop()
})
```

---

### 3. Contract Tests (Jest + Nock) — `tests/contract/`

**Qué testear:** Contratos con APIs externas (Trakt, TMDB, RPDB, Fanart) — request/response shapes, error codes, pagination, rate limits.

| API | Tests Mínimos |
|-----|---------------|
| **Trakt** | `POST /oauth/token`, `POST /oauth/device/code`, `GET /oauth/device/token`, `GET /sync/watched/shows?page=1&limit=250&extended=progress`, `GET /users/me`, 429 handling, 401 refresh |
| **TMDB** | `GET /find/{imdb_id}?external_source=imdb_id`, `GET /tv/{id}?language=es-ES&append_to_response=external_ids`, `GET /tv/{id}/season/{n}`, 404 fallback, 401 key invalid |
| **RPDB** | `GET /movie/{imdb_id}.jpg`, `GET /series/{imdb_id}.jpg`, 404 → fallback TMDB |
| **Fanart** | `GET /movies/{tmdb_id}`, `GET /tv/{tmdb_id}`, timeout 2.5s, select best background/logo |

**Patrón Nock:**
```javascript
// tests/contract/trakt.test.js
import nock from 'nock'

describe('Trakt API Contract', () => {
  const trakt = nock('https://api.trakt.tv')
  
  beforeEach(() => {
    nock.cleanAll()
    trakt.persist() // para mocks recurrentes
  })
  
  test('GET /sync/watched/shows returns seasons with episodes', async () => {
    trakt.get('/sync/watched/shows')
      .query({ page: 1, limit: 250, extended: 'progress' })
      .reply(200, [
        { show: { ids: { imdb: 'tt0111161' } }, seasons: [{ number: 1, episodes: [{ number: 1, plays: 1 }] }] }
      ], { 'x-pagination-page-count': 1 })
    
    const result = await fetchWatchedShows('token')
    expect(result).toHaveLength(1)
    expect(result[0].show.ids.imdb).toBe('tt0111161')
  })
  
  test('429 triggers retry-after', async () => {
    trakt.get('/sync/watched/shows').reply(429, {}, { 'retry-after': '5' })
    // verify exponential backoff
  })
})
```

---

### 4. E2E Tests (Playwright) — `tests/e2e/`

**Qué testear:** Flujos de usuario reales en navegador: configure panel, OAuth, install flow.

| Escenario | Pasos |
|-----------|-------|
| **Configure Panel Login** | Abrir `/configure` → redirect login → magic link email → click → cookie set → panel visible |
| **Trakt OAuth Device Flow** | Panel → "Conectar con código" → copiar código → `trakt.tv/activate` → completar → panel muestra conectado |
| **Config Save & Install** | Editar API keys → toggle catálogos → reordenar streams → "Generar URL" → copiar `stremio://` |
| **Device Revocation** | Panel → "Mis Dispositivos" → revocar TV → verificar 404 en addon TV |
| **Install en Stremio Web** | Abrir `stremio://` URL → Stremio web abre → addon instalado → catálogo visible |

**Playwright Config:**
```javascript
// playwright.config.js
export default {
  testDir: 'tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: process.env.TEST_BASE_URL || 'http://localhost:3334',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 5'] } },
  ],
  webServer: {
    command: 'docker compose -f compose/docker-compose.yml up -d stremio-unified && sleep 10',
    url: 'http://localhost:3334/health/live',
    reuseExistingServer: !process.env.CI,
  },
}
```

---

### 5. Load Tests (k6) — `tests/load/`

**Qué testear:** Latencia, throughput, error rate bajo carga realista.

| Script | VUs | Duración | Thresholds |
|--------|-----|----------|------------|
| `stream-load.js` | 100 | 5 min | p99 < 2s, error_rate < 1% |
| `catalog-load.js` | 50 | 3 min | p99 < 1s, error_rate < 0.5% |
| `meta-load.js` | 50 | 3 min | p99 < 1s, error_rate < 0.5% |
| `mixed-load.js` | 80 | 10 min | p99_stream < 2s, p99_meta < 1s, error_rate < 1% |

**k6 Script Template:**
```javascript
// tests/load/mixed-load.js
import http from 'k6/http'
import { check, sleep } from 'k6'
import { Rate, Trend } from 'k6/metrics'

const errorRate = new Rate('errors')
const streamLatency = new Trend('stream_latency')
const metaLatency = new Trend('meta_latency')

export const options = {
  stages: [
    { duration: '2m', target: 20 },
    { duration: '5m', target: 80 },
    { duration: '2m', target: 0 },
  ],
  thresholds: {
    'errors': ['rate<0.01'],
    'stream_latency': ['p(99)<2000'],
    'meta_latency': ['p(99)<1000'],
  },
}

const BASE = __ENV.BASE_URL || 'http://localhost:3334'
const CONFIG_ID = __ENV.CONFIG_ID || 'test-config-id'

export default function () {
  const endpoints = [
    { path: `/c/${CONFIG_ID}/stream/series/tt0111161:1:1.json`, weight: 0.7, trend: streamLatency },
    { path: `/c/${CONFIG_ID}/meta/series/tt0111161.json`, weight: 0.2, trend: metaLatency },
    { path: `/c/${CONFIG_ID}/catalog/movie/trakt-trending.json?skip=0&limit=20`, weight: 0.1, trend: metaLatency },
  ]
  
  const ep = weightedRandom(endpoints)
  const start = Date.now()
  const res = http.get(`${BASE}${ep.path}`, { timeout: '10s' })
  ep.trend.add(Date.now() - start)
  
  const ok = check(res, { 'status 200': (r) => r.status === 200 })
  errorRate.add(!ok)
  sleep(Math.random() * 2)
}
```

---

### 6. Security Tests (Jest) — `tests/security/`

**Qué testear:** HMAC, SSRF, CSP, Rate limit, Timing attacks, Input validation.

| Test | Archivo |
|------|---------|
| HMAC sign/verify + expiry + replay | `tests/security/actions.test.js` |
| SSRF: config URLs ignored, env vars used | `tests/security/ssrf.test.js` |
| CSP headers present, no unsafe-inline | `tests/security/csp.test.js` |
| Rate limit: 429 after threshold, headers | `tests/security/rate-limit.test.js` |
| Timing-safe compare: `safeEqual` | `tests/security/timing.test.js` |
| Input validation: Zod schemas reject malicious | `tests/security/validation.test.js` |
| Cookie security: HttpOnly, Secure, SameSite | `tests/security/cookies.test.js` |
| Error messages no stack traces in prod | `tests/security/error-leak.test.js` |

---

## 📈 Cobertura y Quality Gates

### Umbrales Mínimos (Enforce en CI)

```javascript
// jest.config.js
coverageThreshold: {
  global: {
    branches: 80,
    functions: 80,
    lines: 80,
    statements: 80,
  },
  // Por archivo crítico: 95%
  './src/lib/crypto.js': { branches: 100, functions: 100, lines: 100 },
  './src/lib/breaker.js': { branches: 100, functions: 100, lines: 100 },
  './src/lib/limiter.js': { branches: 100, functions: 100, lines: 100 },
  './src/middleware/cache.js': { branches: 90, functions: 90, lines: 90 },
  './src/routes/config-server.js': { branches: 90, functions: 90, lines: 90 },
}
```

### Quality Gates por Tipo

| Gate | Unit | Integration | Contract | E2E | Load | Security |
|------|------|-------------|----------|-----|------|----------|
| **PR a develop** | ✅ Requerido | ✅ Requerido | ✅ Requerido | ⏭️ Opcional | ❌ No | ✅ Requerido |
| **Merge a master** | ✅ | ✅ | ✅ | ✅ Requerido | ⏭️ Manual | ✅ |
| **Release tag** | ✅ | ✅ | ✅ | ✅ | ✅ Requerido | ✅ |
| **Hotfix** | ✅ | ✅ | ✅ | ⏭️ | ❌ | ✅ |

---

## 🏃 Comandos de Test (package.json scripts)

```json
{
  "scripts": {
    "test": "jest --ci --coverage",
    "test:unit": "jest --testPathPattern=tests/unit --ci --coverage",
    "test:integration": "jest --testPathPattern=tests/integration --ci --coverage",
    "test:contract": "jest --testPathPattern=tests/contract --ci",
    "test:e2e": "playwright test",
    "test:security": "jest --testPathPattern=tests/security --ci",
    "test:load": "k6 run tests/load/mixed-load.js",
    "test:watch": "jest --watch",
    "test:coverage": "jest --coverage --coverageReporters=text,lcov,html",
    "lint": "eslint src tests --ext .js",
    "typecheck": "tsc --noEmit"  // si migran a TS
  }
}
```

---

## 🎯 Tests por Feature (Trazabilidad)

| Feature | Tests Nuevos Requeridos |
|---------|------------------------|
| **F01** Security Cleanup | Ninguno (operativo), pero `gitleaks` en CI |
| **F02** Dockerize | Smoke: `health/live`, `manifest.json`, `configure` en contenedor |
| **F03** Config Server-side | `tests/unit/lib/crypto.test.js` (15), `tests/integration/config-server.test.js` (20), `tests/contract/migration.test.js` (5) |
| **F04** Security Hardening | `tests/security/actions.test.js` (10), `tests/security/ssrf.test.js` (5), `tests/security/csp.test.js` (5), `tests/security/rate-limit.test.js` (5) |
| **F05** CI/CD | Pipeline tests: build, scan, push, sbom, sign (validación manual) |
| **F06** Contract Tests | `tests/contract/trakt.test.js` (15), `tmdb.test.js` (10), `rpdb.test.js` (5), `fanart.test.js` (5) |
| **F07** Tailscale | Manual smoke test (documentado) |
| **F08** Cloudflare | Manual smoke test + Access verification |
| **F09** Backups | `tests/integration/backup-restore.test.js` (restore test en staging) |
| **F10** Monitoring | `tests/unit/jobs/heartbeat.test.js` (5) |
| **F11** Config Panel Auth | `tests/integration/configure-panel.test.js` (15), `tests/e2e/configure-login.spec.js` (5) |
| **F12** Multi-device | `tests/integration/multi-device.test.js` (15), `tests/e2e/device-revocation.spec.js` (3) |
| **F13** Metrics | `tests/unit/metrics.test.js` (15), `tests/integration/metrics-endpoint.test.js` (5) |
| **F14** Tracing | `tests/unit/telemetry.test.js` (10), `tests/integration/tracing-propagation.test.js` (5) |
| **F15** Advanced CI/CD | Pipeline validation (manual) |
| **F16** Load Testing | `tests/load/*.js` (4 scripts), thresholds en CI |
| **F17** Runbooks | Peer review validation (no automatizado) |

---

## 📋 Checklist Definition of Done por Test

| ✅ Criterio | Unit | Integration | Contract | E2E | Load | Security |
|-------------|------|-------------|----------|-----|------|----------|
| Pasa en CI | ✅ | ✅ | ✅ | ✅ | ✅ (manual) | ✅ |
| Cobertura ≥ threshold | ✅ | ✅ | N/A | N/A | N/A | ✅ |
| Sin flakiness (3 runs) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Tiempos: <30s / <2min / <1min / <5min / <15min / <1min | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Nombres descriptivos (BDD) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Mocks deterministas | ✅ | ✅ | ✅ | N/A | N/A | ✅ |
| Cleanup (afterEach/afterAll) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Documentado en `docs/testing.md` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

---

## 🔧 Tooling y Configuración

### Jest Config (`.build/stremio-unified/jest.config.js`)
```javascript
export default {
  testEnvironment: 'node',
  transform: {},
  moduleFileExtensions: ['js', 'mjs'],
  testMatch: ['**/tests/**/*.test.js'],
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/index.js', // entry point
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup/jest.setup.js'],
  testTimeout: 10000,
  maxWorkers: '50%',
  // Projects para separar tipos
  projects: [
    { displayName: 'unit', testMatch: ['<rootDir>/tests/unit/**/*.test.js'] },
    { displayName: 'integration', testMatch: ['<rootDir>/tests/integration/**/*.test.js'], setupFilesAfterEnv: ['<rootDir>/tests/setup/testcontainers.js'] },
    { displayName: 'contract', testMatch: ['<rootDir>/tests/contract/**/*.test.js'] },
    { displayName: 'security', testMatch: ['<rootDir>/tests/security/**/*.test.js'] },
  ],
}
```

### Testcontainers (Docker Desktop requerido en CI)
```yaml
# .github/workflows/ci.yml - job test
services:
  postgres:
    image: postgres:17-alpine
    env: { POSTGRES_DB: unified_test, POSTGRES_USER: test, POSTGRES_PASSWORD: test }
    ports: [5432:5432]
    options: --health-cmd="pg_isready -U test" --health-interval=10s --health-timeout=5s --health-retries=5
  redis:
    image: redis:8-alpine
    ports: [6379:6379]
    options: --health-cmd="redis-cli ping" --health-interval=10s --health-timeout=5s --health-retries=5
```

---

## 📊 Métricas de Calidad (Tracking)

| Métrica | Actual | Objetivo | Frecuencia Review |
|---------|--------|----------|-------------------|
| **Total Tests** | **155** | 270+ | Semanal |
| **Coverage (lines)** | ~70% | ≥ 80% | Por PR |
| **Coverage (branches)** | ~65% | ≥ 80% | Por PR |
| **Flaky Tests** | 0 | 0 | Diario (CI) |
| **Suite Time (unit)** | ~15s | < 30s | Por PR |
| **Suite Time (integration)** | ~45s | < 2min | Por PR |
| **Security Tests** | 3 | 15+ | Por PR |
| **Contract Tests** | 0 | 35+ | Por PR |
| **E2E Coverage (critical paths)** | 0% | 100% (5 flows) | Por Release |

---

## 🚀 Próximos Pasos Inmediatos

1. **Crear estructura de directorios:**
   ```bash
   mkdir -p tests/{unit,integration,contract,e2e,security,load}
   ```

2. **Mover tests existentes a `tests/unit/` y `tests/integration/`**

3. **Agregar `testcontainers` y `nock` como devDependencies**

4. **Implementar `tests/unit/lib/crypto.test.js` (F03 blocker)**

5. **Configurar `jest.config.js` con projects y coverage thresholds**

6. **Añadir `test:unit`, `test:integration`, `test:contract` scripts**

7. **Configurar CI para correr cada project por separado (paralelo)**

---

## 🔗 Referencias

- `docs/archive/09-Auditoria.md` — Sección 8.1 (validación: 93 tests, 16 suites, lint limpio)
- `docs/archive/10-Auditoria-2026-11-19.md` — Bloques 1-7 implementados con tests
- `docs/planning/03-FEATURE-BREAKDOWN.md` — Tests requeridos por feature
- `docs/planning/06-QUALITY-GATES.md` — Quality gates por fase