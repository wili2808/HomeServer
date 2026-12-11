import { describe, it, expect, afterEach } from '@jest/globals';
import '../setup.js';
import { getFanartLogo } from '../../src/api/fanart.js';
import { jsonResponse, mockFetch, callUrl } from './helpers.js';

describe('contract: Fanart.tv API', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('usa el endpoint movies y la api_key', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({
      hdmovielogo: [{ url: 'https://fanart/movie-logo.png' }]
    }));

    const logo = await getFanartLogo(603, 'es', 'fanart-key', 'movie');

    expect(callUrl(fetchMock)).toBe(
      'https://webservice.fanart.tv/v3/movies/603?api_key=fanart-key'
    );
    expect(logo).toBe('https://fanart/movie-logo.png');
  });

  it('prefiere hdmovielogo sobre el resto', async () => {
    mockFetch(async () => jsonResponse({
      hdmovielogo: [{ url: 'https://fanart/hd.png' }],
      hdmovielogoclear: { new: { url: 'https://fanart/clear.png' } },
      movielogo: [{ url: 'https://fanart/plain.png' }]
    }));

    await expect(getFanartLogo(603, 'es', 'key', 'movie'))
      .resolves.toBe('https://fanart/hd.png');
  });

  it('cae a hdmovielogoclear.new cuando falta hdmovielogo', async () => {
    mockFetch(async () => jsonResponse({
      hdmovielogoclear: { new: { url: 'https://fanart/clear-new.png' } },
      movielogo: [{ url: 'https://fanart/plain.png' }]
    }));

    await expect(getFanartLogo(603, 'es', 'key', 'movie'))
      .resolves.toBe('https://fanart/clear-new.png');
  });

  it('cae a movielogo como último recurso de película', async () => {
    mockFetch(async () => jsonResponse({
      movielogo: [{ url: 'https://fanart/plain.png' }]
    }));

    await expect(getFanartLogo(603, 'es', 'key', 'movie'))
      .resolves.toBe('https://fanart/plain.png');
  });

  it('usa el endpoint tv y hdtvlogo para series', async () => {
    const fetchMock = mockFetch(async () => jsonResponse({
      hdtvlogo: [{ url: 'https://fanart/tv-hd.png' }]
    }));

    const logo = await getFanartLogo(1399, 'es', 'key', 'series');

    expect(callUrl(fetchMock)).toBe(
      'https://webservice.fanart.tv/v3/tv/1399?api_key=key'
    );
    expect(logo).toBe('https://fanart/tv-hd.png');
  });

  it('cae a hdtvlogoclear.old cuando falta hdtvlogo', async () => {
    mockFetch(async () => jsonResponse({
      hdtvlogoclear: { old: { url: 'https://fanart/tv-clear-old.png' } },
      tvbanner: [{ url: 'https://fanart/banner.png' }]
    }));

    await expect(getFanartLogo(1399, 'es', 'key', 'series'))
      .resolves.toBe('https://fanart/tv-clear-old.png');
  });

  it('cae a tvbanner como último recurso de serie', async () => {
    mockFetch(async () => jsonResponse({
      tvbanner: [{ url: 'https://fanart/banner.png' }]
    }));

    await expect(getFanartLogo(1399, 'es', 'key', 'series'))
      .resolves.toBe('https://fanart/banner.png');
  });

  it('un 404 devuelve null', async () => {
    mockFetch(async () => jsonResponse({ error: 'not found' }, { status: 404 }));

    await expect(getFanartLogo(999, 'es', 'key', 'movie')).resolves.toBeNull();
  });

  it('un error de red devuelve null sin romper /meta', async () => {
    mockFetch(async () => { throw new Error('timeout'); });

    await expect(getFanartLogo(603, 'es', 'key', 'movie')).resolves.toBeNull();
  });

  it('sin api key o sin id no toca la red', async () => {
    const fetchMock = mockFetch(async () => {
      throw new Error('no debería llamarse');
    });

    await expect(getFanartLogo(603, 'es', '', 'movie')).resolves.toBeNull();
    await expect(getFanartLogo(null, 'es', 'key', 'movie')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
