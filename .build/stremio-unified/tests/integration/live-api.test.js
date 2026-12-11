import { describe, it, expect, jest } from '@jest/globals';
import dotenv from 'dotenv';
import path from 'node:path';
import { findByImdb, getMovieByTmdbId } from '../../src/api/tmdb.js';
import { fetchTrendingContent } from '../../src/api/trakt.js';
import { isRpdbPosterAvailable } from '../../src/api/rpdb.js';
import { getFanartLogo } from '../../src/api/fanart.js';

// Carga .env.unified (o ENV_FILE) sólo para esta suite manual.
dotenv.config({
  path: path.resolve(process.cwd(), process.env.ENV_FILE || '../../.env.unified')
});

const ENABLED = /^(1|true|yes)$/i.test(process.env.LIVE_API_TESTS || '');
const live = ENABLED ? describe : describe.skip;

jest.setTimeout(30_000);

const TMDB_KEY = process.env.TMDB_API_KEY;
const TRAKT_CLIENT_ID = process.env.TRAKT_CLIENT_ID;
const RPDB_KEY = process.env.RPDB_API_KEY;
const FANART_KEY = process.env.FANART_API_KEY;

/**
 * Suite de integración REAL (no corre por defecto ni en CI).
 *
 * Uso manual:
 *   LIVE_API_TESTS=1 npm run test:integration
 *
 * Requiere secretos válidos en ../../.env.unified (TMDB, Trakt, RPDB, Fanart).
 * Golpea las APIs reales: sólo para verificar contratos cuando cambian.
 */
live('integration: APIs reales', () => {
  it('TMDB encuentra una película por IMDb y devuelve el detalle', async () => {
    expect(TMDB_KEY).toBeTruthy();

    const found = await findByImdb('tt0133093', TMDB_KEY);
    expect(found?.movie_results?.length).toBeGreaterThan(0);

    const movie = await getMovieByTmdbId(found.movie_results[0].id, TMDB_KEY, 'es');
    expect(movie.name).toBeTruthy();
    expect(movie.poster).toContain('image.tmdb.org');
  });

  it('Trakt devuelve tendencias públicas con el Client ID real', async () => {
    expect(TRAKT_CLIENT_ID).toBeTruthy();

    const trending = await fetchTrendingContent('movies', TRAKT_CLIENT_ID, { skip: 0, limit: 5 });
    expect(Array.isArray(trending)).toBe(true);
    expect(trending.length).toBeGreaterThan(0);
    expect(trending[0].movie?.ids?.imdb).toBeTruthy();
  });

  it('RPDB responde con un booleano coherente', async () => {
    expect(RPDB_KEY).toBeTruthy();

    const available = await isRpdbPosterAvailable('movie', 603, 'es', RPDB_KEY);
    expect(typeof available).toBe('boolean');
  });

  it('Fanart devuelve una URL de logo o null (sin romper)', async () => {
    expect(FANART_KEY).toBeTruthy();

    const logo = await getFanartLogo(603, 'es', FANART_KEY, 'movie');
    expect(logo === null || typeof logo === 'string').toBe(true);
  });
});
