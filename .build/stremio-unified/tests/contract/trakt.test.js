import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import '../setup.js';
import {
  fetchWatchedShows,
  fetchWatchedMovies,
  fetchWatchedShowsPage,
  fetchWatchedMoviesPage,
  fetchWatchlist,
  fetchRecommendations,
  fetchTrendingContent,
  fetchUserSettings,
  fetchWatchedShowIds,
  fetchWatchedMovieIds
} from '../../src/api/trakt.js';
import { clearMemoryCache } from '../../src/middleware/cache.js';
import { jsonResponse, mockFetch, callUrl, callHeaders } from './helpers.js';

describe('contract: Trakt API', () => {
  const originalFetch = global.fetch;

  beforeEach(() => clearMemoryCache());
  afterEach(() => {
    global.fetch = originalFetch;
  });

  function mockTraktPages(totalPages, itemsForPage = () => []) {
    return mockFetch(async url => {
      const page = Number(new URL(String(url)).searchParams.get('page') || '1');
      return jsonResponse(itemsForPage(page), {
        headers: { 'x-pagination-page-count': totalPages }
      });
    });
  }

  it('watched/shows pide extended=progress y limit=100', async () => {
    const fetchMock = mockTraktPages(1);

    await fetchWatchedShows('token-a', 'client-a');

    const url = callUrl(fetchMock);
    expect(url).toContain('https://api.trakt.tv/users/me/watched/shows');
    expect(url).toContain('extended=progress');
    expect(url).toContain('limit=100');
  });

  it('envía los headers de Trakt y el Bearer del usuario', async () => {
    const fetchMock = mockTraktPages(1);

    await fetchWatchedShows('token-b', 'client-b');

    const headers = callHeaders(fetchMock);
    expect(headers.Authorization).toBe('Bearer token-b');
    expect(headers['trakt-api-key']).toBe('client-b');
    expect(headers['trakt-api-version']).toBe('2');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['User-Agent']).toContain('Mozilla/5.0');
  });

  it('watched/movies usa el endpoint de películas', async () => {
    const fetchMock = mockTraktPages(1);

    await fetchWatchedMovies('token-c', 'client-c');

    const url = callUrl(fetchMock);
    expect(url).toContain('/users/me/watched/movies');
    expect(url).toContain('limit=100');
    expect(url).not.toContain('extended=progress');
  });

  it('recorre todas las páginas indicadas por x-pagination-page-count', async () => {
    mockTraktPages(3, page => [{ movie: { ids: { imdb: `tt-page-${page}` } } }]);

    const data = await fetchWatchedMovies('token-d', 'client-d');

    expect(global.fetch).toHaveBeenCalledTimes(3);
    expect(data).toHaveLength(3);
    expect(data.map(item => item.movie.ids.imdb)).toEqual([
      'tt-page-1', 'tt-page-2', 'tt-page-3'
    ]);
  });

  it('corta la paginación cuando una página vuelve vacía', async () => {
    mockTraktPages(5, () => []);

    const data = await fetchWatchedShows('token-e', 'client-e');

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(data).toEqual([]);
  });

  it('limita la paginación a 10 páginas aunque el proveedor anuncie más', async () => {
    mockTraktPages(50, page => [{ movie: { ids: { imdb: `tt-${page}` } } }]);

    const data = await fetchWatchedMovies('token-f', 'client-f');

    expect(global.fetch).toHaveBeenCalledTimes(10);
    expect(data).toHaveLength(10);
  });

  it('ventana alineada: una sola request y sin recortes', async () => {
    mockTraktPages(10, page => Array.from({ length: 20 }, (_, i) => ({
      movie: { ids: { imdb: `tt${page}-${i}` } }
    })));

    const data = await fetchWatchedMoviesPage('token-g', 'client-g', { skip: 40, limit: 20 });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const url = new URL(callUrl(global.fetch));
    expect(url.searchParams.get('page')).toBe('3');
    expect(url.searchParams.get('limit')).toBe('20');
    expect(data).toHaveLength(20);
    expect(data[0].movie.ids.imdb).toBe('tt3-0');
  });

  it('ventana desalineada: pide dos páginas y recorta el sobrante', async () => {
    mockTraktPages(10, page => Array.from({ length: 20 }, (_, i) => ({
      show: { ids: { imdb: `tt${page}-${i}` } }
    })));

    const data = await fetchWatchedShowsPage('token-h', 'client-h', { skip: 50, limit: 20 });

    const pages = global.fetch.mock.calls.map(call =>
      new URL(String(call[0])).searchParams.get('page')
    );
    expect(pages).toEqual(['3', '4']);
    expect(data).toHaveLength(20);
    expect(data[0].show.ids.imdb).toBe('tt3-10');
    expect(data[19].show.ids.imdb).toBe('tt4-9');
  });

  it('ventana: corta cuando el lote es menor que el limit pedido', async () => {
    mockTraktPages(10, () => Array.from({ length: 5 }, (_, i) => ({
      movie: { ids: { imdb: `tt-short-${i}` } }
    })));

    const data = await fetchWatchedMoviesPage('token-i', 'client-i', { skip: 0, limit: 20 });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(data).toHaveLength(5);
  });

  it('watchlist usa el tipo y la paginación correctos', async () => {
    const fetchMock = mockTraktPages(1);

    await fetchWatchlist('shows', 'token-j', 'client-j', { skip: 0, limit: 20 });

    const url = new URL(callUrl(fetchMock));
    expect(url.pathname).toBe('/users/me/watchlist/shows');
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('limit')).toBe('20');
  });

  it('recommendations pide ignorar lo ya recolectado y la watchlist', async () => {
    const fetchMock = mockTraktPages(1);

    await fetchRecommendations('movies', 'token-k', 'client-k', { skip: 20, limit: 20 });

    const url = new URL(callUrl(fetchMock));
    expect(url.pathname).toBe('/recommendations/movies');
    expect(url.searchParams.get('ignore_collected')).toBe('true');
    expect(url.searchParams.get('ignore_watchlisted')).toBe('true');
    expect(url.searchParams.get('page')).toBe('2');
  });

  it('trending es público: usa trakt-api-key y no manda Authorization', async () => {
    const fetchMock = mockTraktPages(1, () => [{ movie: { ids: { imdb: 'tt0133093' } } }]);

    const data = await fetchTrendingContent('movies', 'public-client', { skip: 0, limit: 20 });

    const headers = callHeaders(fetchMock);
    expect(headers['trakt-api-key']).toBe('public-client');
    expect(headers.Authorization).toBeUndefined();
    expect(data).toHaveLength(1);
  });

  it('users/settings se cachea y no repite la request', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({ user: { username: 'alice' } }));

    const first = await fetchUserSettings('token-l', 'client-l');
    const second = await fetchUserSettings('token-l', 'client-l');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.user.username).toBe('alice');
    expect(second.user.username).toBe('alice');
  });

  it('un 401 explica que hay que reconectar Trakt', async () => {
    mockFetch(async () => jsonResponse({ error: 'unauthorized' }, { status: 401 }));

    const err = await fetchWatchedMovies('token-m', 'client-m').catch(error => error);

    expect(err.message).toContain('401');
    expect(err.message).toContain('reconecta Trakt');
  });

  it('un 500 propaga el status del proveedor', async () => {
    mockFetch(async () => jsonResponse({ error: 'server' }, { status: 500 }));

    await expect(fetchWatchedShows('token-n', 'client-n'))
      .rejects.toThrow('Trakt API error: 500');
  });

  it('un error de red se propaga al caller', async () => {
    mockFetch(async () => { throw new Error('socket hang up'); });

    await expect(fetchWatchedMovies('token-o', 'client-o'))
      .rejects.toThrow('socket hang up');
  });

  it('watched show ids ignora entradas sin IMDb', async () => {
    mockFetch(async () => jsonResponse([
      { show: { ids: { imdb: 'tt1111111' } } },
      { show: { ids: { tmdb: 123 } } }
    ]));

    const ids = await fetchWatchedShowIds('token-p', 'client-p');

    expect(ids).toBeInstanceOf(Set);
    expect([...ids]).toEqual(['tt1111111']);
  });

  it('watched movie ids devuelve un Set y se cachea', async () => {
    const fetchMock = mockFetch(async () => jsonResponse([
      { movie: { ids: { imdb: 'tt0133093' } } }
    ]));

    const ids = await fetchWatchedMovieIds('token-q', 'client-q');
    await fetchWatchedMovieIds('token-q', 'client-q');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect([...ids]).toEqual(['tt0133093']);
  });
});
