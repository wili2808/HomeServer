import { describe, it, expect, beforeAll } from '@jest/globals';
import request from 'supertest';
import '../tests/setup.js';
import { hashConfig } from '../src/config.js';
import { signAction, actionExpiry } from '../src/lib/actions.js';
import { resetActionDedupe } from '../src/routes/trakt-sync.js';

const config = { catalogs: ['trending_movies', 'watchlist_movies'], language: 'es' };
const configParam = Buffer.from(JSON.stringify(config)).toString('base64url');

function authedConfig(token) {
  return Buffer.from(JSON.stringify({
    access_token: token,
    clientId: 'test-client',
    language: 'es'
  })).toString('base64url');
}

function signedActionUrl(configRaw, {
  action = 'watched',
  type = 'movie',
  imdbId = 'tt0133093',
  season = null,
  episode = null,
  rating = null
} = {}) {
  const exp = actionExpiry(60);
  const sig = signAction({
    configHash: hashConfig(configRaw), action, type, imdbId, season, episode, rating, exp
  });
  const params = new URLSearchParams({ action, type, imdbId, exp: String(exp), sig });
  if (season != null) params.set('season', String(season));
  if (episode != null) params.set('episode', String(episode));
  if (rating != null) params.set('rating', String(rating));
  return `/${configRaw}/trakt-action?${params.toString()}`;
}

let app;

beforeAll(async () => {
  ({ app } = await import('../src/app.js'));
});

describe('HTTP routes', () => {
  it('health/live responde sin IO', async () => {
    const res = await request(app).get('/health/live').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.version).toBe('0.3.0');
  });

  it('manifest público tiene id estable y headers de seguridad', async () => {
    const res = await request(app).get('/manifest.json').expect(200);
    expect(res.body.id).toBe('com.homeserver.stremio');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    // La LAN usa HTTP: no debe forzar upgrades a HTTPS (rompe /api/server-info).
    expect(res.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(res.headers['cache-control']).toContain('max-age=300');
  });

  it('manifest configurado filtra catálogos', async () => {
    const res = await request(app).get(`/${configParam}/manifest.json`).expect(200);
    expect(res.body.id).toBe('com.homeserver.stremio');
    expect(res.body.catalogs.map(c => c.id)).toEqual(['trending_movies', 'watchlist_movies']);
  });

  it('rechaza config inválida con 400', async () => {
    const res = await request(app).get('/no-es-base64!/manifest.json').expect(400);
    expect(res.body.error).toBe('Invalid configuration');
  });

  it('rechaza acción sin firma', async () => {
    const res = await request(app)
      .get(`/${configParam}/trakt-action?action=watched&type=movie&imdbId=tt0111161`)
      .expect(403);
    expect(res.text).toContain('Invalid');
  });

  it('acepta acción firmada y redirige al video silencioso', async () => {
    const exp = actionExpiry(60);
    const sig = signAction({
      configHash: hashConfig(configParam),
      action: 'watched',
      type: 'movie',
      imdbId: 'tt0111161',
      season: null,
      episode: null,
      rating: null,
      exp
    });
    const res = await request(app)
      .get(`/${configParam}/trakt-action?action=watched&type=movie&imdbId=tt0111161&exp=${exp}&sig=${sig}`)
      .expect(302);
    expect(res.headers.location).toContain('stream1.mp4');
  });

  it('devuelve 404 JSON', async () => {
    const res = await request(app).get('/ruta-inexistente').expect(404);
    expect(res.body.error).toBe('Not found');
  });

  it('HEAD no ejecuta la acción de Trakt (sondeo de Stremio)', async () => {
    const originalFetch = global.fetch;
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      return { ok: true, status: 200, json: async () => ({}) };
    };

    try {
      const raw = authedConfig('head-token');
      const res = await request(app).head(signedActionUrl(raw)).expect(405);
      expect(res.headers.allow).toBe('GET');
      expect(calls).toBe(0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('un clic repetido (varios GET de libmpv) solo registra una vez en Trakt', async () => {
    const originalFetch = global.fetch;
    const urls = [];
    global.fetch = async (url) => {
      urls.push(String(url));
      return { ok: true, status: 200, json: async () => ({}) };
    };

    try {
      resetActionDedupe();
      const raw = authedConfig('dedupe-token');
      const url = signedActionUrl(raw);

      // La app de PC (libmpv) hace varias peticiones seguidas por un clic.
      await request(app).get(url).expect(302);
      await request(app).get(url).set('Range', 'bytes=0-1').expect(302);
      await request(app).get(url).set('Range', 'bytes=0-1').expect(302);
      await new Promise(resolve => setTimeout(resolve, 60));

      expect(urls.filter(u => u.endsWith('/sync/history')).length).toBe(1);
    } finally {
      global.fetch = originalFetch;
      resetActionDedupe();
    }
  });

  it('permite desmarcar y volver a marcar seguido', async () => {
    const originalFetch = global.fetch;
    const urls = [];
    global.fetch = async (url) => {
      urls.push(String(url));
      return { ok: true, status: 200, json: async () => ({}) };
    };

    try {
      resetActionDedupe();
      const raw = authedConfig('toggle-token');
      const imdbId = 'tt0068646';
      const watched = signedActionUrl(raw, { imdbId });
      const unwatched = signedActionUrl(raw, { imdbId, action: 'unwatched' });

      await request(app).get(watched).expect(302);
      await new Promise(resolve => setTimeout(resolve, 60));
      await request(app).get(unwatched).expect(302);
      await new Promise(resolve => setTimeout(resolve, 60));
      await request(app).get(watched).expect(302);
      await new Promise(resolve => setTimeout(resolve, 60));

      expect(urls.filter(u => u.endsWith('/sync/history')).length).toBe(2);
      expect(urls.filter(u => u.endsWith('/sync/history/remove')).length).toBe(1);
    } finally {
      global.fetch = originalFetch;
      resetActionDedupe();
    }
  });

  it('puntuar envía la nota a Trakt y no suma un play por cada cambio', async () => {
    const originalFetch = global.fetch;
    const urls = [];
    const bodies = [];
    global.fetch = async (url, opts) => {
      urls.push(String(url));
      if (opts?.body) bodies.push(JSON.parse(opts.body));
      return { ok: true, status: 201, json: async () => ({ added: { movies: 1 } }) };
    };

    try {
      resetActionDedupe();
      const raw = authedConfig('rate-token');
      const imdbId = 'tt0111161';
      const rate8 = signedActionUrl(raw, { imdbId, action: 'rate', rating: 8 });
      const rate10 = signedActionUrl(raw, { imdbId, action: 'rate', rating: 10 });

      await request(app).get(rate8).expect(302);
      await new Promise(resolve => setTimeout(resolve, 60));
      await request(app).get(rate10).expect(302);
      await new Promise(resolve => setTimeout(resolve, 60));

      const ratings = bodies.filter(b => b.movies?.[0]?.rating);
      expect(ratings.map(b => b.movies[0].rating)).toEqual([8, 10]);
      expect(ratings[0].movies[0].rated_at).toBeTruthy();
      // autoMarkPlayed: dos puntuaciones seguidas no deben sumar dos plays.
      expect(urls.filter(u => u.endsWith('/sync/history')).length).toBe(1);
    } finally {
      global.fetch = originalFetch;
      resetActionDedupe();
    }
  });

  it('genera URLs de acción firmadas con la config en la ruta', async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => ({ ok: true, json: async () => ({ streams: [] }) });

    try {
      const authed = Buffer.from(JSON.stringify({
        access_token: 'test-token',
        clientId: 'test-client',
        language: 'es'
      })).toString('base64url');

      const res = await request(app)
        .get(`/${authed}/stream/movie/tt0111161.json`)
        .expect(200);

      const actionStreams = res.body.streams.filter(s => s.url?.includes('/trakt-action?'));
      expect(actionStreams.length).toBeGreaterThan(0);
      expect(actionStreams[0].url).toContain(`/${authed}/trakt-action?`);
      expect(actionStreams[0].url).toContain('sig=');
      expect(actionStreams[0].url).toContain('exp=');
    } finally {
      global.fetch = originalFetch;
    }
  });
});
