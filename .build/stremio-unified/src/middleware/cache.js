import { redisClient } from '../db/redis.js';

const memoryCache = new Map();
const MEMORY_TTL = 30 * 1000; // 30s

export async function getCached(key, ttl, fetcher, { useRedis = true, useMemory = true } = {}) {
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
    } catch { /* fallthrough */ }
  }

  const data = await fetcher();

  if (useRedis && ttl) {
    try {
      await redisClient.set(key, JSON.stringify(data), 'EX', ttl);
    } catch { /* ignore */ }
  }
  if (useMemory) memoryCache.set(key, { data, ts: now });

  return data;
}

export function invalidateCache(pattern) {
  memoryCache.clear();
  // Redis pattern-based invalidation requires SCAN which is async
}
