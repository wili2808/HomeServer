import { jest } from '@jest/globals';
import { getRpdbPosterUrl, isRpdbPosterAvailable } from '../src/api/rpdb.js';
import { clearMemoryCache } from '../src/middleware/cache.js';

describe('rpdb', () => {
  const originalFetch = global.fetch;

  beforeEach(() => clearMemoryCache());

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('construye la URL en español', () => {
    expect(getRpdbPosterUrl('movie', 278, 'es-ES', 'clave'))
      .toBe('https://api.ratingposterdb.com/clave/img/movie/278.jpg?lang=es');
  });

  it('devuelve false si RPDB responde 403', async () => {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 403,
      body: { cancel: async () => {} }
    }));
    await expect(isRpdbPosterAvailable('movie', 278, 'es', 't0-free-rpdb')).resolves.toBe(false);
  });

  it('devuelve true si RPDB responde 200', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      body: { cancel: async () => {} }
    }));
    await expect(isRpdbPosterAvailable('movie', 278, 'es', 'clave')).resolves.toBe(true);
  });

  it('devuelve false ante error de red', async () => {
    global.fetch = jest.fn(async () => { throw new Error('network'); });
    await expect(isRpdbPosterAvailable('movie', 278, 'es', 'clave')).resolves.toBe(false);
  });
});
