import { redisClient } from '../db/redis.js';

const memoryCache = new Map();
const MEMORY_TTL = 30 * 1000;

export async function getCached(key, ttlSeconds, fetcher, { useRedis = true, useMemory = true } = {}) {
  const now = Date.now();

  if (useMemory) {
    const mem = memoryCache.get(key);
    if (mem && (now - mem.ts) < MEMORY_TTL) {
      return mem.data;
    }
  }

  if (useRedis) {
    try {
      const raw = await redisClient.get(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (useMemory) memoryCache.set(key, { data: parsed, ts: now });
        return parsed;
      }
    } catch { }
  }

  const data = await fetcher();

  if (useRedis && ttlSeconds) {
    try {
      await redisClient.set(key, JSON.stringify(data), 'EX', ttlSeconds);
    } catch { }
  }
  if (useMemory) memoryCache.set(key, { data, ts: now });

  return data;
}

export function invalidateCache(pattern) {
  for (const key of memoryCache.keys()) {
    if (key.startsWith(pattern)) {
      memoryCache.delete(key);
    }
  }
}

export function clearMemoryCache() {
  memoryCache.clear();
}
