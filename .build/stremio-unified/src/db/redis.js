import Redis from 'ioredis';

const REDIS_URL = process.env.REDIS_URL;

export const redisClient = REDIS_URL
  ? new Redis(REDIS_URL, {
      maxRetriesPerRequest: 3,
      retryStrategy(times) {
        if (times > 3) return null;
        return Math.min(times * 200, 2000);
      },
      lazyConnect: true
    })
  : {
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
}

export async function connectRedis() {
  if (!REDIS_URL) {
    console.warn('[REDIS] No REDIS_URL set, running without cache');
    return false;
  }
  try {
    await redisClient.connect();
    console.log('[REDIS] Connected');
    return true;
  } catch (err) {
    console.error('[REDIS] Connection failed:', err.message);
    return false;
  }
}
