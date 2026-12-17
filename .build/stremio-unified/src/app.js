import express from 'express';
import { fileURLToPath } from 'url';
import { dirname, join, posix } from 'path';
import { readFileSync } from 'fs';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';

import { createManifest, createConfiguredManifest } from './manifest.js';
import { publicBase, hashConfig } from './config.js';
import { postgresPool } from './db/postgres.js';
import { redisClient, isRedisReady } from './db/redis.js';
import { configStorageInfo } from './db/config-store.js';
import { intEnv } from './lib/env.js';
import { safeEqual } from './lib/security.js';
import { requireConfigureAccess, requireSameOrigin } from './middleware/configure-auth.js';
import {
  resolveRequestConfig,
  applyLegacyDeprecation,
  configErrorBody,
  configErrorStatus
} from './lib/config-resolver.js';
import authPanelRouter from './routes/auth-panel.js';
import traktAuthRouter from './auth/trakt.js';
import configServerRouter from './routes/config-server.js';
import catalogRouter from './routes/catalog.js';
import metaRouter from './routes/meta.js';
import streamRouter from './routes/stream.js';
import traktSyncRouter from './routes/trakt-sync.js';
import { metricsMiddleware, handleMetrics } from './metrics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const publicDir = join(__dirname, '..', 'public');

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
export const VERSION = pkg.version;

const PORT = intEnv('PORT', 3334, { min: 0, max: 65_535 });
const TRUST_PROXY = process.env.TRUST_PROXY;
// `Math.max(30, parseInt('abc'))` era `NaN`; con `intEnv` un valor inválido
// vuelve al default en lugar de romper el rate limit.
const rateLimitMax = intEnv('RATE_LIMIT_MAX', 600, { min: 30 });
const authRateLimitMax = intEnv('AUTH_RATE_LIMIT_MAX', 30, { min: 10 });
const configureRateLimitMax = intEnv('CONFIGURE_RATE_LIMIT_MAX', 60, { min: 5 });
const apiRateLimitMax = intEnv('API_RATE_LIMIT_MAX', 120, { min: 10 });
const loginRateLimitMax = intEnv('LOGIN_RATE_LIMIT_MAX', 10, { min: 3 });

/** El plano de administración no se expone a orígenes de terceros. */
function isAdminPlane(pathname) {
  return pathname === '/api'
    || pathname.startsWith('/api/')
    || pathname === '/configure'
    || pathname.startsWith('/configure/')
    || pathname === '/'
    || pathname === '/index.html'
    || pathname === '/login.html'
    || pathname === '/auth'
    || pathname.startsWith('/auth/');
}

const dataPlaneCors = cors({
  origin: '*',
  methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  maxAge: 86400
});

/**
 * Construye la app Express. No abre puertos ni inicializa DB/Redis.
 * @returns {import('express').Express}
 */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('json escape', true);
  app.set('etag', 'strong');

  if (TRUST_PROXY === '1' || TRUST_PROXY === 'true') {
    app.set('trust proxy', 1);
  }

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", 'https://api.strem.io'],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        // No forzar HTTPS en subrecursos: el addon también se sirve por HTTP
        // en la LAN (p. ej. http://192.168.100.13:3334/configure). Con
        // upgrade-insecure-requests, el navegador intentaba
        // https://<LAN>:3334/api/server-info, fallaba y la página generaba el
        // enlace con el host HTTP en lugar del HTTPS de 3443.
        upgradeInsecureRequests: null
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  }));
  app.use(compression());
  // CORS abierto sólo para el plano de datos (manifest, catálogo, meta, stream,
  // acciones firmadas). `/api/*`, `/configure` y `/auth/*` son same-origin.
  app.use((req, res, next) => {
    if (isAdminPlane(req.path)) return next();
    return dataPlaneCors(req, res, next);
  });

  // Log mínimo sin secretos. La config (con tokens) viaja en la URL, así que
  // nunca logueamos el path crudo: usamos el patrón de ruta de Express y, para
  // 404, enmascaramos el primer segmento si no es una ruta conocida.
  const KNOWN_ROOTS = new Set([
    'health', 'auth', 'api', 'configure', 'manifest.json',
    'meta', 'catalog', 'stream', 'trakt-action', 'metrics'
  ]);
  const safePath = req => {
    if (req.route?.path) return `${req.baseUrl || ''}${req.route.path}`;
    const parts = req.path.split('/');
    if (parts[1] === 'c' && parts[2]) {
      // /c/<configId>/... — el identificador también es un secreto portador.
      parts[2] = ':configId';
    } else if (parts.length > 1 && parts[1] && !KNOWN_ROOTS.has(parts[1])) {
      parts[1] = ':config';
    }
    return parts.join('/') || '/';
  };

  // Métricas Prometheus: etiquetas con patrón de ruta (sin configId).
  app.use(metricsMiddleware(safePath));

  app.use((req, res, next) => {
    if (process.env.NODE_ENV === 'test') return next();
    const started = Date.now();
    // Identificadores no reversibles para separar tráfico de PC y TV sin
    // exponer la config (que contiene tokens) ni el configId.
    const parts = req.path.split('/');
    const segment = parts[1] === 'c' ? (parts[2] || '') : (parts[1] || '');
    const isConfigSegment = parts[1] === 'c' || (segment && !KNOWN_ROOTS.has(segment));
    const cfgId = isConfigSegment ? hashConfig(segment).slice(0, 8) : '-';
    const ua = (req.get('user-agent') || '').replace(/\s+/g, ' ').slice(0, 40);
    res.on('finish', () => {
      if (req.path.startsWith('/health')) return;
      console.log(`${req.method} ${safePath(req)} ${res.statusCode} ${Date.now() - started}ms cfg=${cfgId} ua="${ua}"`);
    });
    next();
  });

  app.use(rateLimit({
    windowMs: 60_000,
    limit: rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: req => req.path === '/health' || req.path.startsWith('/health/'),
    message: { error: 'Too many requests' }
  }));

  // Límite propio para la API de configuración: no necesita el mismo caudal que
  // los endpoints del addon (catálogo/streams) y es la superficie más sensible.
  app.use('/api', rateLimit({
    windowMs: 60_000,
    limit: apiRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many API requests' }
  }));

  // CSRF: las mutaciones de `/api/*` sólo aceptan el mismo origen cuando viene
  // header Origin (clientes sin Origin como curl/scripts siguen funcionando).
  // Va antes de parsear el body para no procesar payloads de otro origen.
  app.use('/api', requireSameOrigin);

  // ─── Autenticación del panel (F18) ──────────────────
  app.use('/api/auth/login', rateLimit({
    windowMs: 60_000,
    limit: loginRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: {
        code: 'rate_limited',
        message: 'Demasiados intentos de inicio de sesión. Esperá un minuto.'
      }
    }
  }));
  app.use('/api/auth', express.json({ limit: '256kb' }), authPanelRouter);

  // `/`, `/index.html` y `/configure` exigen sesión cuando hay CONFIGURE_TOKEN.
  // El guard normaliza la ruta (decode %, //, /./, \\ y mayúsculas en FS
  // case-insensitive) para que ninguna variante de /index.html esquive la auth
  // al caer en express.static.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let decoded;
    try {
      decoded = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    const normalized = posix.normalize(
      decoded.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
    ).replace(/\/+$/, '') || '/';

    if (normalized === '/') {
      return requireConfigureAccess(req, res, () => res.redirect('/configure'));
    }
    if (normalized.toLowerCase() === '/index.html') {
      return requireConfigureAccess(req, res, () => {
        res.set('Cache-Control', 'no-store');
        res.sendFile(join(publicDir, 'index.html'));
      });
    }
    next();
  });
  app.use(express.static(publicDir, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
    }
  }));

  // ─── Health ─────────────────────────────────────────
  app.get('/health/live', (req, res) => {
    res.json({ status: 'ok', version: VERSION, uptime: process.uptime() });
  });

  app.get(['/health', '/health/ready'], async (req, res) => {
    const checks = await readiness();
    res.status(checks.healthy ? 200 : 503).json(checks);
  });

  // Info para /configure: la página necesita la URL pública/LAN.
  app.get('/api/server-info', requireConfigureAccess, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      serverUrl: publicBase(req),
      port: PORT,
      httpsUrl: process.env.PUBLIC_HTTPS_URL || null,
      httpsPort: process.env.HTTPS_PORT ? intEnv('HTTPS_PORT', 0, { min: 0, max: 65_535 }) : null,
      version: VERSION
    });
  });

  // ─── Métricas ───────────────────────────────────────
  // Deshabilitado sin METRICS_TOKEN; con token exige Bearer.
  app.get('/metrics', (req, res) => handleMetrics(req, res, safeEqual));

  // ─── Manifest ───────────────────────────────────────
  app.get('/manifest.json', (req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    res.json(createManifest(publicBase(req)));
  });

  app.get(['/c/:configId/manifest.json', '/:config/manifest.json'], async (req, res) => {
    const resolved = await resolveRequestConfig(req);
    if (resolved.error) {
      return res.status(configErrorStatus(resolved.error)).json(configErrorBody(resolved.error));
    }
    if (resolved.legacy) applyLegacyDeprecation(res, resolved.raw);
    res.set('Cache-Control', 'public, max-age=300');
    res.json(createConfiguredManifest(publicBase(req), resolved.config));
  });

  // ─── Config server-side (F03) ───────────────────────
  // Protegida por sesión firmada (F18) o header X-Configure-Token. El body se
  // parsea después de autenticar para no aceptar payloads anónimos.
  app.use('/api/config', requireConfigureAccess, express.json({ limit: '256kb' }), configServerRouter);

  // ─── Configuración ──────────────────────────────────
  app.use('/configure', rateLimit({
    windowMs: 60_000,
    limit: configureRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many configure requests' }
  }));

  app.get('/configure', requireConfigureAccess, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(join(publicDir, 'index.html'));
  });

  app.get(['/c/:configId/configure', '/:config/configure'], (req, res) => {
    res.redirect('/configure');
  });

  // ─── Trakt Auth ─────────────────────────────────────
  app.use('/auth', rateLimit({
    windowMs: 60_000,
    limit: authRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many auth requests' }
  }));
  app.use('/auth/trakt', traktAuthRouter);

  // ─── Addon routes ───────────────────────────────────
  app.use(catalogRouter);
  app.use(metaRouter);
  app.use(streamRouter);
  app.use(traktSyncRouter);

  // ─── 404 / Errors ───────────────────────────────────
  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err, req, res, _next) => {
    // Nunca loguear `req.path` crudo: en rutas configuradas incluye el Base64
    // con tokens (access_token, tmdbKey, aiostreamsB64...).
    console.error(`[ERROR] ${req.method} ${safePath(req)}: ${err.message}`);
    if (res.headersSent) return;

    // Errores del body parser: 400/413 en vez de un 500 genérico.
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
    if (err.type === 'entity.too.large' || err.status === 413) {
      return res.status(413).json({ error: 'Payload too large' });
    }

    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

let healthCache = { at: 0, payload: null };

async function readiness() {
  if (healthCache.payload && Date.now() - healthCache.at < 10_000) {
    return healthCache.payload;
  }

  const hasDb = !!process.env.DATABASE_URL;
  const hasRedis = !!process.env.REDIS_URL;
  const checks = {
    status: 'ok',
    healthy: true,
    degraded: false,
    timestamp: new Date().toISOString(),
    version: VERSION,
    uptime: Math.round(process.uptime()),
    db: null,
    redis: null,
    security: {
      actionSecret: !!process.env.ACTION_SECRET,
      configureToken: !!process.env.CONFIGURE_TOKEN,
      publicUrl: !!process.env.PUBLIC_URL,
      trustProxy: TRUST_PROXY === '1' || TRUST_PROXY === 'true'
    },
    config: configStorageInfo()
  };

  // En paralelo: antes DB y Redis se comprobaban en serie y una caída de
  // Redis sumaba su timeout al healthcheck.
  const [dbResult, redisResult] = await Promise.all([
    hasDb
      ? postgresPool.query('SELECT 1').then(() => true).catch(() => false)
      : Promise.resolve(null),
    hasRedis
      ? redisClient.ping().then(() => true).catch(() => false)
      : Promise.resolve(null)
  ]);

  checks.db = dbResult;
  if (dbResult === false) {
    // Postgres es una dependencia real (config server-side, acciones).
    checks.healthy = false;
  }

  checks.redis = redisResult;
  if (redisResult === false) {
    // Redis es sólo L2: el addon sigue sirviendo desde memoria. Se reporta
    // como degradado, no como caído, para no reiniciar el contenedor en bucle.
    checks.degraded = true;
  }
  if (!isRedisReady() && hasRedis) checks.degraded = true;

  if (!checks.healthy) checks.status = 'error';
  else if (checks.degraded) checks.status = 'degraded';

  healthCache = { at: Date.now(), payload: checks };
  return checks;
}

export const app = createApp();
