import express from 'express';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync, existsSync } from 'fs';
import https from 'https';
import cors from 'cors';
import 'dotenv/config';

import { createManifest, createConfiguredManifest } from './manifest.js';
import { postgresPool, initializeDatabase } from './db/postgres.js';
import { redisClient, connectRedis } from './db/redis.js';
import traktAuthRouter from './auth/trakt.js';
import catalogRouter from './routes/catalog.js';
import metaRouter from './routes/meta.js';
import streamRouter from './routes/stream.js';
import traktSyncRouter from './routes/trakt-sync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = parseInt(process.env.PORT || '3334', 10);
const SERVER_URL = process.env.SERVER_URL || `http://localhost:${PORT}`;

// HTTPS opcional. Stremio exige HTTPS para addons que no sean localhost, así que
// con esto la TV puede instalar el addon directo (sin pasar por la cuenta).
const HTTPS_PORT = process.env.HTTPS_PORT ? parseInt(process.env.HTTPS_PORT, 10) : null;
const TLS_CERT = process.env.TLS_CERT || '';
const TLS_KEY = process.env.TLS_KEY || '';
const HTTPS_URL = process.env.PUBLIC_HTTPS_URL
  || (HTTPS_PORT ? `https://localhost:${HTTPS_PORT}` : null);

function loadTls() {
  if (!HTTPS_PORT || !TLS_CERT || !TLS_KEY) return null;
  if (!existsSync(TLS_CERT) || !existsSync(TLS_KEY)) {
    console.warn(`[HTTPS] Faltan los archivos TLS (${TLS_CERT} / ${TLS_KEY}) — HTTPS deshabilitado`);
    return null;
  }
  try {
    return { key: readFileSync(TLS_KEY), cert: readFileSync(TLS_CERT) };
  } catch (err) {
    console.warn(`[HTTPS] No se pudo leer el certificado: ${err.message}`);
    return null;
  }
}

// ─── Middleware ────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.static(join(__dirname, '..', 'public')));

// ─── Routes ───────────────────────────────────────────
app.get('/health', async (req, res) => {
  const hasDb = !!process.env.DATABASE_URL;
  const hasRedis = !!process.env.REDIS_URL;
  const checks = {
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '0.1.0',
    server: SERVER_URL,
    db: null,
    redis: null
  };
  if (hasDb) {
    try {
      await postgresPool.query('SELECT 1');
      checks.db = true;
    } catch { checks.db = false; }
  }
  if (hasRedis) {
    try {
      await redisClient.ping();
      checks.redis = true;
    } catch { checks.redis = false; }
  }
  const healthy = (!hasDb || checks.db) && (!hasRedis || checks.redis);
  res.status(healthy ? 200 : 503).json(checks);
});

// Info para /configure: la página necesita la URL LAN aunque se abra por localhost.
app.get('/api/server-info', (req, res) => {
  res.json({ serverUrl: SERVER_URL, port: PORT, httpsUrl: HTTPS_URL, httpsPort: HTTPS_PORT });
});

function requestBase(req) {
  // Usa el origen real de la petición (http o https) para los enlaces internos.
  try {
    return `${req.protocol}://${req.get('host')}`;
  } catch {
    return SERVER_URL;
  }
}

app.get('/manifest.json', (req, res) => {
  res.json(createManifest(requestBase(req)));
});

app.get('/:config/manifest.json', (req, res) => {
  res.json(createConfiguredManifest(requestBase(req), req.params.config));
});

app.get('/configure', (req, res) => {
  res.sendFile(join(__dirname, '..', 'public', 'index.html'));
});

app.get('/:config/configure', (req, res) => {
  res.redirect('/configure');
});

app.get('/', (req, res) => {
  res.redirect('/configure');
});

// ─── Trakt Auth ───────────────────────────────────────
app.use('/auth/trakt', traktAuthRouter);

// ─── Catalog ──────────────────────────────────────────
app.use(catalogRouter);

// ─── Meta ─────────────────────────────────────────────
app.use(metaRouter);

// ─── Stream ───────────────────────────────────────────
app.use(streamRouter);

// ─── Trakt Actions ────────────────────────────────────
app.use(traktSyncRouter);

// ─── Error Handler ────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error(`[ERROR] ${err.message}`);
  res.status(500).json({ error: 'Internal server error' });
});

// ─── Startup ──────────────────────────────────────────
async function start() {
  await initializeDatabase();
  const redisOk = await connectRedis();
  if (redisOk) console.log('[REDIS] Connected');

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🏠 HomeServer Unified v0.1.0`);
    console.log(`📍 ${SERVER_URL}`);
    console.log(`📋 ${SERVER_URL}/manifest.json`);
    console.log(`🔧 ${SERVER_URL}/configure`);
    console.log(`💚 ${SERVER_URL}/health`);
    if (process.env.TRAKT_CLIENT_ID) {
      console.log(`🔐 ${SERVER_URL}/auth/trakt/login`);
    } else {
      console.warn('[TRAKT] TRAKT_CLIENT_ID not set — OAuth disabled');
    }
  });

  const tls = loadTls();
  if (tls) {
    https.createServer(tls, app).listen(HTTPS_PORT, '0.0.0.0', () => {
      console.log(`🔒 HTTPS ${HTTPS_URL} (puerto ${HTTPS_PORT})`);
    }).on('error', err => {
      console.error(`[HTTPS] No se pudo escuchar en :${HTTPS_PORT} — ${err.message}`);
    });
  }
}

start().catch(err => {
  console.error(`[FATAL] ${err.message}`);
  process.exit(1);
});

export default app;
