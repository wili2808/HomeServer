import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import '../setup.js';
import { getRpdbPosterUrl, isRpdbPosterAvailable } from '../../src/api/rpdb.js';
import { clearMemoryCache } from '../../src/middleware/cache.js';
import { mockFetch, callUrl } from './helpers.js';

describe('contract: RPDB API', () => {
  const originalFetch = global.fetch;

  beforeEach(() => clearMemoryCache());
  afterEach(() => {
    global.fetch = originalFetch;
  });

  function imageResponse(status = 200) {
    return {
      ok: status >= 200 && status < 300,
      status,
      body: { cancel: async () => {} }
    };
  }

  it('construye la URL en español', () => {
    expect(getRpdbPosterUrl('movie', 278, 'es-ES', 'clave'))
      .toBe('https://api.ratingposterdb.com/clave/img/movie/278.jpg?lang=es');
  });

  it('usa en para idiomas que no son español', () => {
    expect(getRpdbPosterUrl('series', 1399, 'fr-FR', 'clave'))
      .toBe('https://api.ratingposterdb.com/clave/img/series/1399.jpg?lang=en');
  });

  it('devuelve null sin API key o sin TMDB ID', () => {
    expect(getRpdbPosterUrl('movie', 278, 'es', '')).toBeNull();
    expect(getRpdbPosterUrl('movie', null, 'es', 'clave')).toBeNull();
  });

  it('200 significa póster disponible', async () => {
    mockFetch(async () => imageResponse(200));

    await expect(isRpdbPosterAvailable('movie', 278, 'es', 'k-ok')).resolves.toBe(true);
  });

  it('403 significa póster no disponible (clave free bloqueada)', async () => {
    mockFetch(async () => imageResponse(403));

    await expect(isRpdbPosterAvailable('movie', 278, 'es', 'k-403')).resolves.toBe(false);
  });

  it('404 significa póster no disponible', async () => {
    mockFetch(async () => imageResponse(404));

    await expect(isRpdbPosterAvailable('series', 1399, 'es', 'k-404')).resolves.toBe(false);
  });

  it('un error de red se trata como no disponible', async () => {
    mockFetch(async () => { throw new Error('timeout'); });

    await expect(isRpdbPosterAvailable('movie', 603, 'es', 'k-net')).resolves.toBe(false);
  });

  it('sólo lee cabeceras y cancela el cuerpo de la imagen', async () => {
    let cancelled = 0;
    mockFetch(async () => ({
      ok: true,
      status: 200,
      body: { cancel: async () => { cancelled += 1; } }
    }));

    await isRpdbPosterAvailable('movie', 604, 'es', 'k-body');

    expect(cancelled).toBe(1);
  });

  it('cachea el resultado positivo y no repite la request', async () => {
    const fetchMock = mockFetch(async () => imageResponse(200));

    await isRpdbPosterAvailable('movie', 605, 'es', 'k-cache');
    await isRpdbPosterAvailable('movie', 605, 'es', 'k-cache');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(callUrl(fetchMock)).toContain('/k-cache/img/movie/605.jpg');
  });
});
