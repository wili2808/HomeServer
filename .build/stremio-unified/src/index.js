import express from 'express';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import cors from 'cors';
import 'dotenv/config';

import { createManifest, createConfiguredManifest } from './manifest.js';
import { postgresPool, initializeDatabase } from './db/postgres.js';
import { redisClient, connectRedis } from './db/redis.js';
import traktAuthRouter from './auth/trakt.js';
import catalogRouter from './routes/catalog.js';
import metaRouter from './routes/meta.js';
import streamRouter from './routes/stream.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = parseInt(process.env.PORT || '3334', 10);
const SERVER_URL = process.env.SERVER_URL || `http://localhost:${PORT}`;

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

app.get('/manifest.json', (req, res) => {
  res.json(createManifest(SERVER_URL));
});

app.get('/configured/:config/manifest.json', (req, res) => {
  res.json(createConfiguredManifest(SERVER_URL, req.params.config));
});

app.get('/configure', (req, res) => {
  res.sendFile(join(__dirname, '..', 'public', 'index.html'));
});

app.get('/configured/:config/configure', (req, res) => {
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
}

start().catch(err => {
  console.error(`[FATAL] ${err.message}`);
  process.exit(1);
});

export default app;
