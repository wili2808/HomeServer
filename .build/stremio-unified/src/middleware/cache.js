import { redisClient } from '../db/redis.js';

const MAX_MEMORY_ENTRIES = Math.max(100, parseInt(process.env.CACHE_MAX_ENTRIES || '5000', 10));
// La memoria es un L1; no hace falta guardar 24h ahí. Redis es el L2.
const MAX_MEMORY_TTL_MS = 5 * 60 * 1000;
const DEFAULT_MEMORY_TTL_MS = 30 * 1000;

/** @type {Map<string, {data: unknown, ts: number}>} */
const memoryCache = new Map();

/**
 * Fetches en vuelo por clave. Stremio pide la misma metadata varias veces en
 * paralelo (ficha + previews); sin esto cada request disparaba su propia
 * llamada a Trakt/TMDB. Con single-flight se comparte una sola.
 * @type {Map<string, Promise<unknown>>}
 */
const inflight = new Map();

/**
 * Generación global del caché. `invalidateCache` la incrementa para que un
 * fetch que empezó antes de la invalidación no vuelva a escribir datos viejos
 * (típico al marcar/desmarcar como visto).
 */
let generation = 0;

const hasRedis = () => !!process.env.REDIS_URL && typeof redisClient.get === 'function';

function memoryGet(key, ttlMs, now) {
  const entry = memoryCache.get(key);
  if (!entry) return undefined;
  if (now - entry.ts >= ttlMs) {
    memoryCache.delete(key);
    return undefined;
  }
  // Refrescar posición LRU.
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  return entry.data;
}

function memorySet(key, data, now) {
  if (memoryCache.has(key)) memoryCache.delete(key);
  memoryCache.set(key, { data, ts: now });
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
}

/**
 * Cache de dos niveles (memoria + Redis).
 *
 * @param {string} key
 * @param {number} ttlSeconds
 * @param {() => Promise<any>} fetcher
 * @param {{useRedis?: boolean, useMemory?: boolean}} [options]
 * @returns {Promise<any>}
 */
export async function getCached(key, ttlSeconds, fetcher, { useRedis = true, useMemory = true } = {}) {
  const now = Date.now();
  const gen = generation;
  const memoryTtl = Math.min(
    ttlSeconds ? ttlSeconds * 1000 : DEFAULT_MEMORY_TTL_MS,
    MAX_MEMORY_TTL_MS
  );

  if (useMemory) {
    const cached = memoryGet(key, memoryTtl, now);
    if (cached !== undefined) return cached;
  }

  if (useRedis && hasRedis()) {
    try {
      const raw = await redisClient.get(key);
      if (raw !== null && raw !== undefined) {
        const parsed = JSON.parse(raw);
        if (useMemory) memorySet(key, parsed, now);
        return parsed;
      }
    } catch {
      // Redis caído: seguimos con el fetch normal.
    }
  }

  const data = await fetchShared(key, fetcher);

  // Si mientras se resolvía el fetch alguien invalidó el caché, no lo
  // reescribimos: devolvemos el dato a quien lo pidió pero sin contaminar.
  if (gen !== generation) return data;

  if (useRedis && ttlSeconds && hasRedis()) {
    try {
      await redisClient.set(key, JSON.stringify(data), 'EX', ttlSeconds);
    } catch {
      // No bloquear la respuesta por un fallo de caché.
    }
  }
  if (useMemory) memorySet(key, data, Date.now());

  return data;
}

async function fetchShared(key, fetcher) {
  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    try {
      return await fetcher();
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}

/**
 * Invalida memoria de forma inmediata y Redis en segundo plano.
 * Redis SCAN puede ser costoso; se hace con UNLINK por lotes.
 *
 * @param {string} pattern prefijo de clave (sin `*`)
 */
export function invalidateCache(pattern) {
  generation += 1;
  for (const key of memoryCache.keys()) {
    if (key.startsWith(pattern)) memoryCache.delete(key);
  }

  if (!hasRedis() || typeof redisClient.scanStream !== 'function') return;

  void (async () => {
    try {
      const stream = redisClient.scanStream({ match: `${pattern}*`, count: 100 });
      const keys = [];
      for await (const chunk of stream) keys.push(...chunk);
      if (keys.length) {
        const unique = [...new Set(keys)];
        for (let i = 0; i < unique.length; i += 100) {
          await redisClient.unlink(...unique.slice(i, i + 100));
        }
      }
    } catch (err) {
      console.error('[CACHE] No se pudo invalidar Redis:', err.message);
    }
  })();
}

export function clearMemoryCache() {
  generation += 1;
  memoryCache.clear();
  inflight.clear();
}

export function cacheStats() {
  return {
    memoryEntries: memoryCache.size,
    maxMemoryEntries: MAX_MEMORY_ENTRIES,
    inflight: inflight.size,
    redis: hasRedis()
  };
}
