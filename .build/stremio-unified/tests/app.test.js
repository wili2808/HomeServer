import { describe, it, expect, beforeAll } from '@jest/globals';
import request from 'supertest';
import '../tests/setup.js';
import { hashConfig } from '../src/config.js';
import { signAction, actionExpiry } from '../src/lib/actions.js';

const config = { catalogs: ['trending_movies', 'watchlist_movies'], language: 'es' };
const configParam = Buffer.from(JSON.stringify(config)).toString('base64url');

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
