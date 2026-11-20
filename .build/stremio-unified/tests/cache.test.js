import { describe, it, expect } from '@jest/globals';
import '../tests/setup.js';
import { getCached, invalidateCache, clearMemoryCache, cacheStats } from '../src/middleware/cache.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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

  it('cachea resultados vacíos con TTL negativo corto', async () => {
    clearMemoryCache();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return [];
    };

    await getCached('neg_key', 300, fetcher, { negativeTtl: 0.15 });
    await getCached('neg_key', 300, fetcher, { negativeTtl: 0.15 });
    expect(calls).toBe(1);

    await sleep(250);
    await getCached('neg_key', 300, fetcher, { negativeTtl: 0.15 });
    expect(calls).toBe(2);
  });

  it('usa isEmpty para decidir el TTL negativo', async () => {
    clearMemoryCache();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { streams: [] };
    };
    const options = { negativeTtl: 0.15, isEmpty: value => !value?.streams?.length };

    await getCached('empty_obj', 300, fetcher, options);
    await getCached('empty_obj', 300, fetcher, options);
    expect(calls).toBe(1);
  });

  it('sirve la última respuesta buena si el proveedor falla (stale)', async () => {
    clearMemoryCache();
    const first = await getCached('stale_key', 0.02, async () => ({ v: 'bueno' }), { staleTtl: 5 });
    expect(first).toEqual({ v: 'bueno' });

    await sleep(60);

    const second = await getCached('stale_key', 0.02, async () => {
      throw new Error('proveedor caído');
    }, { staleTtl: 5 });
    expect(second).toEqual({ v: 'bueno' });
  });

  it('invalidateCache también descarta la copia stale', async () => {
    clearMemoryCache();
    await getCached('stale_inv', 0.02, async () => ({ v: 'viejo' }), { staleTtl: 5 });
    invalidateCache('stale_inv');

    await expect(getCached('stale_inv', 0.02, async () => {
      throw new Error('caído');
    }, { staleTtl: 5 })).rejects.toThrow('caído');
  });
});
