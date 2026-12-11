import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import '../setup.js';
import {
  findByImdb,
  getExternalIds,
  getMovieByTmdbId,
  getSeriesByTmdbId,
  getSeriesMeta,
  getMovieMeta,
  mapLimit
} from '../../src/api/tmdb.js';
import { clearMemoryCache } from '../../src/middleware/cache.js';
import { jsonResponse, mockFetch, callUrl } from './helpers.js';

describe('contract: TMDB API', () => {
  const originalFetch = global.fetch;

  beforeEach(() => clearMemoryCache());
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('find usa external_source=imdb_id y la api_key', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({
      movie_results: [{ id: 603 }],
      tv_results: []
    }));

    const data = await findByImdb('tt0133093', 'key-find');

    const url = new URL(callUrl(fetchMock));
    expect(url.pathname).toBe('/3/find/tt0133093');
    expect(url.searchParams.get('external_source')).toBe('imdb_id');
    expect(url.searchParams.get('api_key')).toBe('key-find');
    expect(data.movie_results[0].id).toBe(603);
  });

  it('mapea el detalle de película (título, imágenes, rating, géneros, runtime)', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({
      id: 603,
      imdb_id: 'tt0133093',
      title: 'The Matrix',
      poster_path: '/poster.jpg',
      backdrop_path: '/backdrop.jpg',
      overview: 'Un hacker descubre la verdad.',
      release_date: '1999-03-31',
      vote_average: 8.2,
      genres: [{ name: 'Acción' }, { name: 'Ciencia ficción' }],
      runtime: 136,
      external_ids: { imdb_id: 'tt0133093' }
    }));

    const movie = await getMovieByTmdbId(603, 'key-movie', 'es');

    const url = new URL(callUrl(fetchMock));
    expect(url.pathname).toBe('/3/movie/603');
    expect(url.searchParams.get('language')).toBe('es');
    expect(url.searchParams.get('append_to_response')).toBe('external_ids');
    expect(url.searchParams.get('include_image_language')).toBe('es,en,null');

    expect(movie).toMatchObject({
      id: 'tt0133093',
      type: 'movie',
      name: 'The Matrix',
      poster: 'https://image.tmdb.org/t/p/w500/poster.jpg',
      background: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
      releaseInfo: '1999-03-31',
      posterShape: 'poster',
      imdbRating: '8.2',
      genres: ['Acción', 'Ciencia ficción'],
      runtime: '136 min'
    });
  });

  it('mapea el detalle de serie usando external_ids.imdb_id', async () => {
    mockFetch(async () => jsonResponse({
      id: 1399,
      name: 'Game of Thrones',
      poster_path: '/got.jpg',
      backdrop_path: '/got-back.jpg',
      overview: 'Nobleza y dragones.',
      first_air_date: '2011-04-17',
      vote_average: 8.4,
      genres: [{ name: 'Drama' }],
      episode_run_time: [57],
      external_ids: { imdb_id: 'tt0944947' }
    }));

    const series = await getSeriesByTmdbId(1399, 'key-series', 'es');

    expect(series).toMatchObject({
      id: 'tt0944947',
      type: 'series',
      name: 'Game of Thrones',
      releaseInfo: '2011-04-17',
      imdbRating: '8.4',
      runtime: '57 min'
    });
  });

  it('external_ids usa el tipo correcto', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({ imdb_id: 'tt0133093' }));

    const ids = await getExternalIds(603, 'movie', 'key-ext');

    const url = new URL(callUrl(fetchMock));
    expect(url.pathname).toBe('/3/movie/603/external_ids');
    expect(url.searchParams.get('api_key')).toBe('key-ext');
    expect(ids.imdb_id).toBe('tt0133093');
  });

  it('getSeriesMeta arma videos con temporadas y episodios (ignora temporada 0)', async () => {
    const fetchMock = mockFetch(async url => {
      const path = new URL(String(url)).pathname;
      if (path === '/3/find/tt0944947') {
        return jsonResponse({ tv_results: [{ id: 1399 }] });
      }
      if (path === '/3/tv/1399') {
        return jsonResponse({
          name: 'Game of Thrones',
          poster_path: '/got.jpg',
          backdrop_path: '/got-back.jpg',
          overview: 'Nobleza y dragones.',
          first_air_date: '2011-04-17',
          vote_average: 8.4,
          genres: [{ name: 'Drama' }],
          episode_run_time: [57],
          seasons: [
            { season_number: 0 },
            { season_number: 1 }
          ]
        });
      }
      if (path === '/3/tv/1399/season/1') {
        return jsonResponse({
          season_number: 1,
          episodes: [{
            episode_number: 1,
            name: 'Winter Is Coming',
            air_date: '2011-04-17',
            still_path: '/ep.jpg',
            overview: 'El invierno llega.'
          }]
        });
      }
      throw new Error(`URL inesperada: ${path}`);
    });

    const meta = await getSeriesMeta('tt0944947', 'es', 'key-meta-series');

    expect(meta.id).toBe('tt0944947');
    expect(meta.type).toBe('series');
    expect(meta.videos).toHaveLength(1);
    expect(meta.videos[0]).toMatchObject({
      id: 'tt0944947:1:1',
      title: 'Winter Is Coming',
      released: '2011-04-17T00:00:00.000Z',
      season: 1,
      episode: 1,
      thumbnail: 'https://image.tmdb.org/t/p/w300/ep.jpg'
    });
    // No se pidió la temporada 0 (especiales).
    const seasonCalls = fetchMock.mock.calls
      .map(call => new URL(String(call[0])).pathname)
      .filter(path => path.includes('/season/'));
    expect(seasonCalls).toEqual(['/3/tv/1399/season/1']);
  });

  it('getMovieMeta resuelve find + detalle y devuelve el IMDb original', async () => {
    mockFetch(async url => {
      const path = new URL(String(url)).pathname;
      if (path === '/3/find/tt0133093') {
        return jsonResponse({ movie_results: [{ id: 603 }] });
      }
      if (path === '/3/movie/603') {
        return jsonResponse({
          title: 'The Matrix',
          poster_path: '/poster.jpg',
          backdrop_path: '/backdrop.jpg',
          overview: 'Un hacker descubre la verdad.',
          release_date: '1999-03-31',
          vote_average: 8.2,
          genres: [{ name: 'Acción' }],
          runtime: 136
        });
      }
      throw new Error(`URL inesperada: ${path}`);
    });

    const meta = await getMovieMeta('tt0133093', 'es', 'key-meta-movie');

    expect(meta.id).toBe('tt0133093');
    expect(meta.type).toBe('movie');
    expect(meta.name).toBe('The Matrix');
  });

  it('sin API key devuelve null sin tocar la red', async () => {
    const previous = process.env.TMDB_API_KEY;
    delete process.env.TMDB_API_KEY;
    const fetchMock = mockFetch(async () => {
      throw new Error('no debería llamarse');
    });

    try {
      await expect(findByImdb('tt0133093', '')).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      process.env.TMDB_API_KEY = previous;
    }
  });

  it('sin IMDb ID devuelve null sin tocar la red', async () => {
    const fetchMock = mockFetch(async () => {
      throw new Error('no debería llamarse');
    });

    await expect(getMovieMeta('', 'es', 'key')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('un 404 del proveedor devuelve null', async () => {
    mockFetch(async () => jsonResponse({ status_message: 'Not found' }, { status: 404 }));

    await expect(findByImdb('tt0000404', 'key-404')).resolves.toBeNull();
  });

  it('un 429 se reintenta una vez y luego devuelve el dato', async () => {
    let calls = 0;
    const fetchMock = mockFetch(async () => {
      calls += 1;
      if (calls === 1) {
        return jsonResponse({ status_message: 'rate limited' }, { status: 429 });
      }
      return jsonResponse({ movie_results: [{ id: 603 }] });
    });

    const data = await findByImdb('tt0000429', 'key-429');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(data.movie_results[0].id).toBe(603);
  });

  it('si el 429 persiste devuelve null tras el reintento', async () => {
    const fetchMock = mockFetch(async () => (
      jsonResponse({ status_message: 'rate limited' }, { status: 429 })
    ));

    await expect(findByImdb('tt0000428', 'key-429b')).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('un error de red devuelve null (no rompe /meta)', async () => {
    mockFetch(async () => { throw new Error('ECONNRESET'); });

    await expect(findByImdb('tt0000500', 'key-net')).resolves.toBeNull();
  });

  it('respeta el idioma pedido y el fallback por defecto a es', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({
      title: 'Título',
      genres: [],
      vote_average: 0
    }));

    await getMovieByTmdbId(603, 'key-lang', 'en');
    await getMovieByTmdbId(604, 'key-lang');

    const languages = fetchMock.mock.calls.map(call =>
      new URL(String(call[0])).searchParams.get('language')
    );
    expect(languages).toEqual(['en', 'es']);
  });

  it('cachea find y no repite la request', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({ movie_results: [{ id: 603 }] }));

    await findByImdb('tt0000603', 'key-cache');
    await findByImdb('tt0000603', 'key-cache');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('las imágenes ausentes quedan undefined, sin URLs rotas', async () => {
    mockFetch(async () => jsonResponse({
      title: 'Sin arte',
      poster_path: null,
      backdrop_path: null,
      genres: [],
      vote_average: 0
    }));

    const movie = await getMovieByTmdbId(999, 'key-null-img');

    expect(movie.poster).toBeUndefined();
    expect(movie.background).toBeUndefined();
  });

  it('mapLimit respeta el orden de entrada', async () => {
    const result = await mapLimit([1, 2, 3, 4, 5], 2, async value => {
      await new Promise(resolve => setTimeout(resolve, value % 2 ? 5 : 1));
      return value * 2;
    });

    expect(result).toEqual([2, 4, 6, 8, 10]);
  });
});
