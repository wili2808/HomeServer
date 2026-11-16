import { describe, it, expect } from '@jest/globals';
import '../tests/setup.js';
import { getCached, invalidateCache, clearMemoryCache, cacheStats } from '../src/middleware/cache.js';

describe('cache', () => {
  it('comparte un solo fetch entre pedidos concurrentes (single-flight)', async () => {
    clearMemoryCache();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      await new Promise(resolve => setTimeout(resolve, 20));
      return { value: 'x' };
    };

    const [a, b, c] = await Promise.all([
      getCached('sf_key', 60, fetcher),
      getCached('sf_key', 60, fetcher),
      getCached('sf_key', 60, fetcher)
    ]);

    expect(calls).toBe(1);
    expect(a).toEqual({ value: 'x' });
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(cacheStats().inflight).toBe(0);
  });

  it('invalidateCache descarta la memoria al instante', async () => {
    clearMemoryCache();
    const first = await getCached('inv_key', 300, async () => ({ v: 1 }));
    expect(first).toEqual({ v: 1 });

    invalidateCache('inv_key');

    const second = await getCached('inv_key', 300, async () => ({ v: 2 }));
    expect(second).toEqual({ v: 2 });
  });

  it('no reescribe datos viejos si se invalida durante el fetch', async () => {
    clearMemoryCache();
    let release;
    const pending = getCached('race_key', 300, () => new Promise(resolve => {
      release = resolve;
    }));

    await new Promise(resolve => setTimeout(resolve, 10));
    invalidateCache('race_key');
    release({ v: 'viejo' });
    await expect(pending).resolves.toEqual({ v: 'viejo' });

    const fresh = await getCached('race_key', 300, async () => ({ v: 'nuevo' }));
    expect(fresh).toEqual({ v: 'nuevo' });
  });
});
