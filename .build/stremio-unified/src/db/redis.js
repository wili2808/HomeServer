import Redis from 'ioredis';
import { intEnv } from '../lib/env.js';

const REDIS_URL = process.env.REDIS_URL;
const REDIS_CONNECT_TIMEOUT_MS = intEnv('REDIS_CONNECT_TIMEOUT_MS', 5_000, { min: 500 });
const REDIS_MAX_RETRY_DELAY_MS = intEnv('REDIS_MAX_RETRY_DELAY_MS', 10_000, { min: 500 });

/**
 * Redis es el L2 del caché, no una dependencia dura: si cae, el addon debe
 * seguir sirviendo desde memoria. Por eso:
 *  - `maxRetriesPerRequest: 1` evita que una request quede colgada 20 s.
 *  - `enableOfflineQueue: false` hace que los comandos fallen rápido mientras
 *    la conexión no esté lista (el caller ya degrada a memoria).
 *  - `retryStrategy` devuelve backoff indefinido: antes, tras 3 intentos
 *    devolvía `null` y el contenedor quedaba sin L2 hasta reiniciar.
 */
export const redisClient = REDIS_URL
  ? new Redis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      lazyConnect: true,
      retryStrategy(times) {
        return Math.min(times * 200, REDIS_MAX_RETRY_DELAY_MS);
      },
      reconnectOnError(err) {
        // Un failover a réplica puede dejar la conexión en READONLY.
        return err.message.includes('READONLY');
      }
    })
  : {
      status: 'disabled',
      ping: async () => 'NO_REDIS',
      get: async () => null,
      set: async () => 'OK',
      del: async () => 1,
      on: () => {}
    };

if (REDIS_URL) {
  redisClient.on('error', (err) => {
    console.error('[REDIS] Error:', err.message);
  });
  redisClient.on('ready', () => {
    console.log('[REDIS] Ready');
  });
  redisClient.on('reconnecting', (delay) => {
    console.warn(`[REDIS] Reintentando en ${delay}ms`);
  });
  redisClient.on('end', () => {
    console.warn('[REDIS] Conexión cerrada — usando sólo memoria');
  });
}

/**
 * Estado real de la conexión. `hasRedis()` del caché lo usa para no pagar un
 * intento fallido por request durante una caída.
 * @returns {boolean}
 */
export function isRedisReady() {
  return Boolean(REDIS_URL) && redisClient.status === 'ready';
}

/**
 * Intenta conectar sin bloquear el arranque del HTTP. ioredis reintenta en
 * segundo plano con backoff, así que un Redis caído al arrancar ya no deja el
 * addon sin L2 hasta reiniciar el contenedor.
 * @returns {Promise<boolean>} true si quedó listo en el primer intento
 */
export async function connectRedis() {
  if (!REDIS_URL) {
    console.warn('[REDIS] No REDIS_URL set, running without cache');
    return false;
  }
  if (redisClient.status === 'ready') return true;
  if (redisClient.status !== 'wait') return isRedisReady();

  try {
    await Promise.race([
      redisClient.connect(),
      new Promise(resolve => setTimeout(resolve, REDIS_CONNECT_TIMEOUT_MS))
    ]);
  } catch (err) {
    console.error('[REDIS] Connection failed:', err.message);
  }

  if (isRedisReady()) console.log('[REDIS] Connected');
  else console.warn('[REDIS] Aún no disponible — se reintentará en segundo plano');
  return isRedisReady();
}
