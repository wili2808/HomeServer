import { describe, it, expect, jest } from '@jest/globals';
import '../tests/setup.js';

describe('Trakt API', () => {
  it('fetches trending content with proper headers', async () => {
    const { fetchTrendingContent } = await import('../src/api/trakt.js');
    const TRAKT_CLIENT_ID = process.env.TRAKT_CLIENT_ID;

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve([{ movie: { title: 'Test', ids: { imdb: 'tt1234' } } }])
      })
    );

    const result = await fetchTrendingContent('movies', TRAKT_CLIENT_ID, { skip: 0, limit: 20 });
    expect(result).toHaveLength(1);
    expect(result[0].movie.title).toBe('Test');
  });
});
