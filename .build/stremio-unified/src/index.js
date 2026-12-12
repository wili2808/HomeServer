import dotenv from 'dotenv';
import { existsSync, readFileSync } from 'node:fs';

// Cargar entorno antes de importar la app (las constantes leen process.env).
dotenv.config({ path: process.env.ENV_FILE || '.env' });

const { app, VERSION } = await import('./app.js');
const { initializeDatabase, postgresPool } = await import('./db/postgres.js');
const { connectRedis, redisClient } = await import('./db/redis.js');
const { configStorageInfo } = await import('./db/config-store.js');
const { intEnv } = await import('./lib/env.js');
const { startHeartbeat } = await import('./jobs/heartbeat.js');

const PORT = intEnv('PORT', 3334, { min: 0, max: 65_535 });
// Permite publicar sólo en loopback cuando hay un proxy/túnel delante
// (BIND_HOST=127.0.0.1) en vez de exponer el addon en toda la LAN.
const BIND_HOST = process.env.BIND_HOST || '0.0.0.0';
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.SERVER_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');

const HTTPS_PORT = process.env.HTTPS_PORT ? intEnv('HTTPS_PORT', 0, { min: 0, max: 65_535 }) : null;
const TLS_CERT = process.env.TLS_CERT || '';
const TLS_KEY = process.env.TLS_KEY || '';
const HTTPS_URL = process.env.PUBLIC_HTTPS_URL
  || (HTTPS_PORT ? `https://localhost:${HTTPS_PORT}` : null);

function loadTls() {
  if (!HTTPS_PORT || !TLS_CERT || !TLS_KEY) return null;
  try {
    if (!existsSync(TLS_CERT) || !existsSync(TLS_KEY)) {
      console.warn(`[HTTPS] Faltan los archivos TLS (${TLS_CERT} / ${TLS_KEY}) — HTTPS deshabilitado`);
      return null;
    }
    return { key: readFileSync(TLS_KEY), cert: readFileSync(TLS_CERT) };
  } catch (err) {
    console.warn(`[HTTPS] No se pudo leer el certificado: ${err.message}`);
    return null;
  }
}

async function start() {
  await initializeDatabase();
  const redisOk = await connectRedis();
  if (redisOk) console.log('[REDIS] Connected');

  const server = app.listen(PORT, BIND_HOST, () => {
    console.log(`🏠 HomeServer Unified v${VERSION}`);
    console.log(`📍 ${PUBLIC_URL}`);
    console.log(`📋 ${PUBLIC_URL}/manifest.json`);
    console.log(`🔧 ${PUBLIC_URL}/configure`);
    console.log(`💚 ${PUBLIC_URL}/health/live`);
    if (process.env.TRAKT_CLIENT_ID) {
      console.log(`🔐 ${PUBLIC_URL}/auth/trakt/login`);
    } else {
      console.warn('[TRAKT] TRAKT_CLIENT_ID not set — OAuth disabled');
    }
    if (!process.env.ACTION_SECRET) {
      console.warn('[SECURITY] ACTION_SECRET no definido — se usa un secreto de desarrollo');
    }
    if (!process.env.CONFIGURE_TOKEN) {
      console.warn('[SECURITY] CONFIGURE_TOKEN no definido — /configure accesible sin token');
    }
    const configInfo = configStorageInfo();
    if (!configInfo.encryptionKey) {
      console.warn('[SECURITY] CONFIG_ENCRYPTION_KEY no definido — /c/<configId>/ no disponible');
    }
    if (!configInfo.persistent) {
      console.warn('[CONFIG] DATABASE_URL vacío — las configs server-side viven en memoria');
    }
    if (!process.env.PUBLIC_URL) {
      console.warn('[CONFIG] PUBLIC_URL no definido — se usa el origen de cada request');
    }
  });

  server.on('error', err => {
    console.error(`[HTTP] No se pudo escuchar en :${PORT} — ${err.message}`);
    process.exit(1);
  });

  let httpsServer = null;
  const tls = await loadTls();
  if (tls) {
    const { createServer } = await import('node:https');
    httpsServer = createServer(tls, app).listen(HTTPS_PORT, BIND_HOST, () => {
      console.log(`🔒 HTTPS ${HTTPS_URL} (puerto ${HTTPS_PORT})`);
    });
    httpsServer.on('error', err => {
      console.error(`[HTTPS] No se pudo escuchar en :${HTTPS_PORT} — ${err.message}`);
    });
  }

  const heartbeat = startHeartbeat();
  if (heartbeat.enabled) {
    console.log(`[HEARTBEAT] cada ${Math.round(heartbeat.intervalMs / 1000)} s`);
  }

  return { server, httpsServer, heartbeat };
}

let shuttingDown = false;

async function shutdown(signal, servers) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[SHUTDOWN] ${signal} — cerrando…`);

  const timeout = setTimeout(() => {
    console.error('[SHUTDOWN] Forzando salida');
    process.exit(1);
  }, 10_000);
  timeout.unref();

  try {
    servers?.heartbeat?.stop();
    await Promise.all([
      new Promise(resolve => servers?.server?.close(resolve)),
      new Promise(resolve => servers?.httpsServer?.close(resolve))
    ]);
    await redisClient.quit?.();
    await postgresPool.end?.();
  } catch (err) {
    console.error(`[SHUTDOWN] ${err.message}`);
  }

  clearTimeout(timeout);
  process.exit(0);
}

process.on('unhandledRejection', reason => {
  console.error('[FATAL] Unhandled rejection:', reason);
});
process.on('uncaughtException', err => {
  console.error('[FATAL] Uncaught exception:', err);
  process.exit(1);
});

start()
  .then(servers => {
    process.on('SIGINT', () => shutdown('SIGINT', servers));
    process.on('SIGTERM', () => shutdown('SIGTERM', servers));
  })
  .catch(err => {
    console.error(`[FATAL] ${err.message}`);
    process.exit(1);
  });

export default app;
