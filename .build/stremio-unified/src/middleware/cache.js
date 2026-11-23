import { redisClient, isRedisReady } from '../db/redis.js';
import { intEnv } from '../lib/env.js';

const MAX_MEMORY_ENTRIES = intEnv('CACHE_MAX_ENTRIES', 5000, { min: 100 });
const MAX_STALE_ENTRIES = intEnv('CACHE_MAX_STALE_ENTRIES', 1000, { min: 100 });
// La memoria es un L1; no hace falta guardar 24h ahí. Redis es el L2.
const MAX_MEMORY_TTL_MS = intEnv('CACHE_MAX_MEMORY_TTL_MS', 5 * 60 * 1000, { min: 30_000 });
// Un meta de serie con cientos de episodios puede pesar ~100 KB. Sin este
// techo, 5.000 entradas de ese tamaño se comerían cientos de MB de RAM.
const MAX_MEMORY_ENTRY_BYTES = intEnv('CACHE_MAX_ENTRY_BYTES', 256 * 1024, { min: 4_096 });
const DEFAULT_MEMORY_TTL_MS = 30 * 1000;

/** @type {Map<string, {data: unknown, ts: number, expiresAt: number}>} */
const memoryCache = new Map();

/**
 * Copia de larga duración para servir datos viejos si el proveedor falla.
 * Sólo se usa cuando el caller pide `staleTtl`.
 * @type {Map<string, {data: unknown, expiresAt: number}>}
 */
const staleMemory = new Map();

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

/**
 * Sólo consideramos Redis disponible si la conexión está realmente lista.
 * Antes bastaba con que `REDIS_URL` existiera: durante una caída cada request
 * pagaba un intento fallido antes de seguir con la memoria.
 */
const hasRedis = () => isRedisReady();

function memoryGet(key, ttlMs, now) {
  const entry = memoryCache.get(key);
  if (!entry) return undefined;
  const expiresAt = entry.expiresAt || (entry.ts + ttlMs);
  if (now >= expiresAt) {
    memoryCache.delete(key);
    return undefined;
  }
  // Refrescar posición LRU.
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  return entry.data;
}

function memorySet(key, data, now, ttlMs) {
  if (memoryCache.has(key)) memoryCache.delete(key);
  memoryCache.set(key, { data, ts: now, expiresAt: now + ttlMs });
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
}

function staleGet(key, now = Date.now()) {
  const entry = staleMemory.get(key);
  if (!entry) return undefined;
  if (now >= entry.expiresAt) {
    staleMemory.delete(key);
    return undefined;
  }
  return entry.data;
}

function staleSet(key, data, ttlMs) {
  if (ttlMs <= 0) return;
  if (staleMemory.has(key)) staleMemory.delete(key);
  staleMemory.set(key, { data, expiresAt: Date.now() + ttlMs });
  while (staleMemory.size > MAX_STALE_ENTRIES) {
    const oldest = staleMemory.keys().next().value;
    if (oldest === undefined) break;
    staleMemory.delete(oldest);
  }
}

async function readStale(key) {
  const cached = staleGet(key);
  if (cached !== undefined) return cached;
  if (!hasRedis()) return undefined;

  try {
    const raw = await redisClient.get(`stale:${key}`);
    if (raw === null || raw === undefined) return undefined;
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/**
 * Cache de dos niveles (memoria + Redis).
 *
 * @param {string} key
 * @param {number} ttlSeconds
 * @param {() => Promise<any>} fetcher
 * @param {{
 *   useRedis?: boolean,
 *   useMemory?: boolean,
 *   negativeTtl?: number,
 *   staleTtl?: number,
 *   isEmpty?: (value: any) => boolean,
 *   staleWhileRevalidate?: boolean
 * }} [options]
 * @returns {Promise<any>}
 */
export async function getCached(key, ttlSeconds, fetcher, {
  useRedis = true,
  useMemory = true,
  negativeTtl = 0,
  staleTtl = 0,
  isEmpty = value => Array.isArray(value) && value.length === 0,
  staleWhileRevalidate = false
} = {}) {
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
        // Entradas nuevas: { __c: 1, e: epochMs, v: data }. Las viejas se
        // guardaron como JSON plano; se aceptan para no invalidar el caché
        // existente al desplegar este cambio.
        if (parsed && parsed.__c === 1) {
          const remainingMs = parsed.e - now;
          if (remainingMs > 0) {
            if (useMemory) memorySet(key, parsed.v, now, Math.min(memoryTtl, remainingMs));
            return parsed.v;
          }
        } else {
          if (useMemory) memorySet(key, parsed, now, memoryTtl);
          return parsed;
        }
      }
    } catch {
      // Redis caído: seguimos con el fetch normal.
    }
  }

  // SWR: si la entrada expiró pero sigue dentro de la ventana stale, se
  // responde ya y se refresca en segundo plano (una sola vez: `fetchShared`
  // comparte el fetch en vuelo). Antes `stale-while-revalidate` era sólo una
  // cabecera: el servidor no revalidaba nada.
  if (staleWhileRevalidate && staleTtl > 0) {
    const stale = await readStale(key);
    if (stale !== undefined) {
      void refreshInBackground(key, ttlSeconds, fetcher, gen, {
        negativeTtl, staleTtl, isEmpty, useRedis, useMemory
      });
      return stale;
    }
  }

  let data;
  try {
    data = await fetchShared(key, fetcher);
  } catch (err) {
    // Si el proveedor falla y hay una copia stale, preferimos datos viejos a
    // romper la respuesta. El caller decide si habilita este comportamiento.
    if (staleTtl > 0) {
      const stale = await readStale(key);
      if (stale !== undefined) return stale;
    }
    throw err;
  }

  // Si mientras se resolvía el fetch alguien invalidó el caché, no lo
  // reescribimos: devolvemos el dato a quien lo pidió pero sin contaminar.
  if (gen !== generation) return data;

  return storeValue(key, data, ttlSeconds, {
    negativeTtl, staleTtl, isEmpty, useRedis, useMemory
  });
}

/**
 * Guarda el valor en Redis (L2) y memoria (L1), respetando el TTL negativo y
 * el techo de tamaño por entrada.
 */
async function storeValue(key, data, ttlSeconds, {
  negativeTtl, staleTtl, isEmpty, useRedis, useMemory
}) {
  const isNegative = typeof isEmpty === 'function' ? isEmpty(data) : false;
  const effectiveTtl = negativeTtl > 0 && isNegative ? negativeTtl : ttlSeconds;
  const effectiveMemoryTtl = Math.min(
    effectiveTtl ? effectiveTtl * 1000 : DEFAULT_MEMORY_TTL_MS,
    MAX_MEMORY_TTL_MS
  );
  // Un solo stringify sirve para medir y, si hay Redis, para el envelope.
  let serialized;
  try {
    serialized = JSON.stringify(data);
  } catch {
    serialized = '';
  }
  const fitsInMemory = serialized.length <= MAX_MEMORY_ENTRY_BYTES;

  if (useRedis && effectiveTtl && hasRedis()) {
    try {
      // Envelope con expiración absoluta: permite que L1 respete el TTL
      // negativo real (60 s) aunque el valor se lea de Redis un rato después.
      const envelope = JSON.stringify({ __c: 1, e: Date.now() + effectiveTtl * 1000, v: data });
      await redisClient.set(key, envelope, 'EX', effectiveTtl);
    } catch {
      // No bloquear la respuesta por un fallo de caché.
    }
  }
  if (useMemory && fitsInMemory) memorySet(key, data, Date.now(), effectiveMemoryTtl);

  // Guardamos una copia stale sólo de resultados buenos y con TTL definido.
  if (staleTtl > 0 && effectiveTtl > 0 && !isNegative && fitsInMemory) {
    const staleTtlSeconds = effectiveTtl + staleTtl;
    staleSet(key, data, staleTtlSeconds * 1000);
    if (useRedis && hasRedis()) {
      try {
        await redisClient.set(`stale:${key}`, serialized, 'EX', staleTtlSeconds);
      } catch {
        // La copia stale es best-effort.
      }
    }
  }

  return data;
}

/**
 * Refresca una entrada stale sin bloquear la respuesta. `fetchShared` evita
 * que dos requests disparen dos refrescos del mismo key.
 */
async function refreshInBackground(key, ttlSeconds, fetcher, gen, options) {
  try {
    const data = await fetchShared(key, fetcher);
    if (gen !== generation) return;
    await storeValue(key, data, ttlSeconds, options);
  } catch {
    // Si el refresco falla se sigue sirviendo la copia stale.
  }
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
  for (const key of staleMemory.keys()) {
    if (key.startsWith(pattern)) staleMemory.delete(key);
  }

  if (!hasRedis() || typeof redisClient.scanStream !== 'function') return;

  void (async () => {
    try {
      for (const match of [`${pattern}*`, `stale:${pattern}*`]) {
        const stream = redisClient.scanStream({ match, count: 100 });
        const keys = [];
        for await (const chunk of stream) keys.push(...chunk);
        if (!keys.length) continue;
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
  staleMemory.clear();
  inflight.clear();
}

export function cacheStats() {
  return {
    memoryEntries: memoryCache.size,
    staleEntries: staleMemory.size,
    maxMemoryEntries: MAX_MEMORY_ENTRIES,
    maxStaleEntries: MAX_STALE_ENTRIES,
    inflight: inflight.size,
    redis: hasRedis()
  };
}
