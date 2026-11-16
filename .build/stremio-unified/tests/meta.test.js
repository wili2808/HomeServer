import { jest } from '@jest/globals';
import '../tests/setup.js';
import { addWatchedCheckmarks } from '../src/routes/meta.js';
import { clearMemoryCache } from '../src/middleware/cache.js';

describe('meta: checkmarks de vistos', () => {
  const originalFetch = global.fetch;

  beforeEach(() => clearMemoryCache());
  afterEach(() => {
    global.fetch = originalFetch;
  });

  function mockTrakt(items) {
    return jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => '1' },
      json: async () => items
    }));
  }

  it('marca una película vista y quita el logo para que se vea el ✔️', async () => {
    global.fetch = mockTrakt([{ movie: { ids: { imdb: 'tt0133093' } } }]);
    const meta = {
      id: 'tt0133093',
      type: 'movie',
      name: 'Matrix',
      logo: 'https://example.com/logo.png'
    };

    const result = await addWatchedCheckmarks(meta, 'token', 'client');
    expect(result.name).toBe('✔️ Matrix');
    expect(result.logo).toBeUndefined();
    expect(meta.name).toBe('Matrix');
  });

  it('no marca una película que no está vista', async () => {
    global.fetch = mockTrakt([{ movie: { ids: { imdb: 'tt0111161' } } }]);
    const meta = { id: 'tt0133093', type: 'movie', name: 'Matrix' };

    const result = await addWatchedCheckmarks(meta, 'token', 'client');
    expect(result.name).toBe('Matrix');
  });

  it('marca solo los episodios vistos de una serie', async () => {
    global.fetch = mockTrakt([
      {
        show: { ids: { imdb: 'tt1111111' } },
        seasons: [{ number: 1, episodes: [{ number: 1 }, { number: 2 }] }]
      }
    ]);
    const meta = {
      id: 'tt1111111',
      type: 'series',
      name: 'Serie',
      videos: [
        { season: 1, episode: 1, title: 'Episodio 1' },
        { season: 1, episode: 2, title: 'Episodio 2' },
        { season: 1, episode: 3, title: 'Episodio 3' }
      ]
    };

    const result = await addWatchedCheckmarks(meta, 'token', 'client');
    expect(result.videos.map(v => v.title)).toEqual([
      '✔️ Episodio 1',
      '✔️ Episodio 2',
      'Episodio 3'
    ]);
  });

  it('no hace nada sin token', async () => {
    const meta = { id: 'tt0133093', type: 'movie', name: 'Matrix' };
    expect(await addWatchedCheckmarks(meta, null, 'client')).toBe(meta);
  });
});
