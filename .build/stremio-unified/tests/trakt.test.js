import { jest } from '@jest/globals';
import {
  fetchWatchedShows,
  fetchWatchedMovies,
  fetchWatchedShowIds,
  fetchWatchedMovieIds
} from '../src/api/trakt.js';
import { clearMemoryCache } from '../src/middleware/cache.js';

describe('trakt watched', () => {
  const originalFetch = global.fetch;

  beforeEach(() => clearMemoryCache());

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function mockPages(totalPages, itemsForPage = () => []) {
    return jest.fn(async (url) => {
      const page = Number(new URL(String(url)).searchParams.get('page'));
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => (name.toLowerCase() === 'x-pagination-page-count' ? String(totalPages) : null) },
        json: async () => itemsForPage(page)
      };
    });
  }

  it('pide extended=progress para recibir episodios vistos', async () => {
    global.fetch = mockPages(1);
    await fetchWatchedShows('token', 'client');
    const url = String(global.fetch.mock.calls[0][0]);
    expect(url).toContain('/users/me/watched/shows');
    expect(url).toContain('extended=progress');
    expect(url).toContain('limit=100');
  });

  it('recorre todas las páginas del historial', async () => {
    global.fetch = mockPages(2, page => [
      { show: { ids: { imdb: `tt000000${page}` } }, seasons: [] }
    ]);
    const data = await fetchWatchedShows('token', 'client');
    const pages = global.fetch.mock.calls.map(c => Number(new URL(String(c[0])).searchParams.get('page')));
    expect(pages).toEqual([1, 2]);
    expect(data).toHaveLength(2);
  });

  it('pagina también las películas vistas', async () => {
    global.fetch = mockPages(1);
    await fetchWatchedMovies('token', 'client');
    const url = String(global.fetch.mock.calls[0][0]);
    expect(url).toContain('/users/me/watched/movies');
    expect(url).toContain('limit=100');
  });

  it('fetchWatchedShowIds no pide extended=progress y devuelve un Set', async () => {
    global.fetch = mockPages(1, () => [
      { show: { ids: { imdb: 'tt1111111' } } },
      { show: { ids: { imdb: 'tt2222222' } } }
    ]);

    const ids = await fetchWatchedShowIds('token-ids', 'client');
    const url = String(global.fetch.mock.calls[0][0]);
    expect(url).toContain('/users/me/watched/shows');
    expect(url).not.toContain('extended=progress');
    expect(ids).toBeInstanceOf(Set);
    expect([...ids]).toEqual(['tt1111111', 'tt2222222']);
  });

  it('fetchWatchedMovieIds devuelve un Set de IMDb', async () => {
    global.fetch = mockPages(1, () => [
      { movie: { ids: { imdb: 'tt0133093' } } }
    ]);

    const ids = await fetchWatchedMovieIds('token-movie-ids', 'client');
    expect([...ids]).toEqual(['tt0133093']);
  });
});
