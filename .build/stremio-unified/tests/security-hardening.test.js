import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import '../tests/setup.js';
import { hashConfig } from '../src/config.js';
import { signAction } from '../src/lib/actions.js';

const TOKEN = 'test-configure-token';
const previousToken = process.env.CONFIGURE_TOKEN;
process.env.CONFIGURE_TOKEN = TOKEN;

let app;

function toBase64Url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

beforeAll(async () => {
  ({ app } = await import('../src/app.js'));
});

afterAll(() => {
  if (previousToken === undefined) delete process.env.CONFIGURE_TOKEN;
  else process.env.CONFIGURE_TOKEN = previousToken;
});

describe('F04 — protección de /configure', () => {
  it('sin token responde 401', async () => {
    await request(app).get('/configure').expect(401);
    await request(app).get('/api/server-info').expect(401);
    await request(app).post('/api/config').send({ config: {} }).expect(401);
  });

  it('acepta el token por header', async () => {
    const res = await request(app)
      .get('/configure')
      .set('X-Configure-Token', TOKEN)
      .expect(200);
    expect(res.text).toContain('<!DOCTYPE html>');
  });

  it('acepta la cookie de sesión firmada tras login', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ token: TOKEN })
      .expect(200);
    const setCookie = login.headers['set-cookie'];
    expect(setCookie).toBeTruthy();
    const cookiePair = String(setCookie[0]).split(';')[0];
    expect(cookiePair).toMatch(/^configure_session=/);
    expect(cookiePair).not.toContain(TOKEN);

    await request(app)
      .get('/configure')
      .set('Cookie', cookiePair)
      .expect(200);
  });

  it('rechaza la cookie vieja con el token crudo', async () => {
    await request(app)
      .get('/configure')
      .set('Cookie', [`configure_token=${TOKEN}`])
      .expect(401);
  });

  it('canjea ?token= por cookie de sesión y redirige sin el token en la URL', async () => {
    const res = await request(app)
      .get(`/configure?token=${TOKEN}`)
      .expect(302);
    expect(res.headers.location).toBe('/configure');
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toContain('configure_session=');
    expect(setCookie).not.toContain(TOKEN);
    expect(setCookie).not.toContain('configure_token=');
    expect(setCookie).toContain('HttpOnly');
  });

  it('rechaza un token incorrecto', async () => {
    await request(app)
      .get('/configure')
      .set('X-Configure-Token', 'token-equivocado')
      .expect(401);
  });
});

describe('F04 — headers de seguridad', () => {
  it('incluye CSP, nosniff y no expone X-Powered-By', async () => {
    const res = await request(app).get('/manifest.json').expect(200);
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("object-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['referrer-policy']).toBeTruthy();
  });
});

describe('F04 — endpoints de Trakt', () => {
  it('/auth/trakt/refresh exige configure token', async () => {
    await request(app)
      .post('/auth/trakt/refresh')
      .send({ refresh_token: 'x' })
      .expect(401);
  });

  it('/auth/trakt/refresh sin refresh_token responde 400 (sin llamar a Trakt)', async () => {
    const originalFetch = global.fetch;
    let calls = 0;
    global.fetch = async () => { calls += 1; return { ok: true, json: async () => ({}) }; };
    try {
      await request(app)
        .post('/auth/trakt/refresh')
        .set('X-Configure-Token', TOKEN)
        .send({})
        .expect(400);
      expect(calls).toBe(0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('/auth/trakt/diagnose y /setup exigen configure token', async () => {
    await request(app).get('/auth/trakt/diagnose').expect(401);
    await request(app).get('/auth/trakt/setup').expect(401);
    await request(app)
      .get('/auth/trakt/setup')
      .set('X-Configure-Token', TOKEN)
      .expect(200);
  });
});

describe('F04 — acciones firmadas', () => {
  const raw = toBase64Url({ catalogs: ['trending_movies'], language: 'es' });
  const base = {
    configHash: hashConfig(raw),
    action: 'watched',
    type: 'movie',
    imdbId: 'tt0111161',
    season: null,
    episode: null,
    rating: null
  };

  it('rechaza una firma manipulada', async () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const sig = signAction({ ...base, exp });
    const tampered = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A');
    const res = await request(app)
      .get(`/${raw}/trakt-action?action=watched&type=movie&imdbId=tt0111161&exp=${exp}&sig=${tampered}`)
      .expect(403);
    expect(res.text).toContain('Invalid');
  });

  it('rechaza un enlace expirado', async () => {
    const exp = Math.floor(Date.now() / 1000) - 10;
    const sig = signAction({ ...base, exp });
    const res = await request(app)
      .get(`/${raw}/trakt-action?action=watched&type=movie&imdbId=tt0111161&exp=${exp}&sig=${sig}`)
      .expect(403);
    expect(res.text).toContain('Expired');
  });
});

describe('F04 — SSRF en backends', () => {
  it('ignora cometUrl/mediafusionUrl de la config y usa la env del servidor', async () => {
    const raw = toBase64Url({
      language: 'es',
      useComet: true,
      useMediafusion: false,
      cometUrl: 'http://169.254.169.254/latest/meta-data'
    });

    const originalFetch = global.fetch;
    const urls = [];
    global.fetch = async url => {
      urls.push(String(url));
      return { ok: true, status: 200, json: async () => ({ streams: [] }) };
    };

    try {
      await request(app).get(`/${raw}/stream/movie/tt0111161.json`).expect(200);
      expect(urls.length).toBeGreaterThan(0);
      expect(urls.every(u => !u.includes('169.254.169.254'))).toBe(true);
      expect(urls.some(u => u.startsWith('http://localhost:3336/stream/'))).toBe(true);
    } finally {
      global.fetch = originalFetch;
    }
  });
});

describe('F04 — errores sin filtrar internals', () => {
  it('JSON inválido responde 400 genérico', async () => {
    const res = await request(app)
      .post('/api/config')
      .set('X-Configure-Token', TOKEN)
      .set('Content-Type', 'application/json')
      .send('{"config":')
      .expect(400);
    expect(res.body).toEqual({ error: 'Invalid JSON' });
  });

  it('payload mayor a 256kb responde 413', async () => {
    const res = await request(app)
      .post('/api/config')
      .set('X-Configure-Token', TOKEN)
      .set('Content-Type', 'application/json')
      .send('x'.repeat(300_000))
      .expect(413);
    expect(res.body).toEqual({ error: 'Payload too large' });
  });
});
