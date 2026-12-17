import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from '@jest/globals';
import request from 'supertest';
import '../tests/setup.js';
import { __resetConfigStore } from '../src/db/config-store.js';

const TOKEN = 'f18-configure-token-secreto';
const originalToken = process.env.CONFIGURE_TOKEN;
process.env.CONFIGURE_TOKEN = TOKEN;

let app;

function sessionCookieFrom(res) {
  const setCookie = res.headers['set-cookie'] || [];
  const raw = setCookie.find(c => c.startsWith('configure_session='));
  return raw ? raw.split(';')[0] : null;
}

async function login() {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ token: TOKEN })
    .expect(200);
  const cookie = sessionCookieFrom(res);
  expect(cookie).toBeTruthy();
  return { res, cookie };
}

beforeAll(async () => {
  ({ app } = await import('../src/app.js'));
});

beforeEach(() => {
  __resetConfigStore();
});

afterEach(() => {
  __resetConfigStore();
});

afterAll(() => {
  if (originalToken === undefined) delete process.env.CONFIGURE_TOKEN;
  else process.env.CONFIGURE_TOKEN = originalToken;
});

describe('F18 — login con formulario y sesión firmada', () => {
  it('protege /, /index.html, /configure y la API admin con 401', async () => {
    for (const path of ['/', '/index.html', '/configure']) {
      const res = await request(app).get(path).expect(401);
      expect(res.text).toContain('loginForm');
      expect(res.text).toContain('/api/auth/login');
    }

    // Variantes normalizadas (doble slash, dot-segments, %-encoding, mayúsculas
    // en FS case-insensitive) no deben esquivar la auth vía express.static.
    for (const path of ['//index.html', '/./index.html', '/%69ndex.html', '/index.html/', '/INDEX.HTML']) {
      const res = await request(app).get(path).expect(401);
      expect(res.text).toContain('loginForm');
    }

    const info = await request(app).get('/api/server-info').expect(401);
    expect(info.body).toEqual({
      error: {
        code: 'unauthorized',
        message: expect.any(String)
      }
    });

    const cfg = await request(app).post('/api/config').send({ config: {} }).expect(401);
    expect(cfg.body.error.code).toBe('unauthorized');
  });

  it('login correcto emite cookie HttpOnly firmada que no contiene el token', async () => {
    const { res, cookie } = await login();
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toContain('configure_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).not.toContain(TOKEN);
    expect(setCookie).not.toContain('configure_token=');
    expect(cookie).not.toContain(TOKEN);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.expiresAt).toBe('string');
  });

  it('login incorrecto o vacío devuelve 401 JSON con código', async () => {
    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ token: 'incorrecto' })
      .expect(401);
    expect(wrong.body.error.code).toBe('invalid_token');

    const missing = await request(app)
      .post('/api/auth/login')
      .send({})
      .expect(401);
    expect(missing.body.error.code).toBe('invalid_token');
  });

  it('con sesión válida accede a /, /index.html, /configure, API y /auth/trakt/setup', async () => {
    const { cookie } = await login();

    const index = await request(app).get('/index.html').set('Cookie', cookie).expect(200);
    expect(index.text).toContain('panelLogoutBtn');
    expect(index.headers['cache-control']).toBe('no-store');

    const configure = await request(app).get('/configure').set('Cookie', cookie).expect(200);
    expect(configure.text).toContain('<title>HomeServer Unified — Configuración</title>');

    await request(app).get('/').set('Cookie', cookie).expect(302).expect('Location', '/configure');
    for (const path of ['//index.html', '/./index.html', '/%69ndex.html', '/INDEX.HTML']) {
      const res = await request(app).get(path).set('Cookie', cookie).expect(200);
      expect(res.text).toContain('panelLogoutBtn');
    }
    await request(app).get('/api/server-info').set('Cookie', cookie).expect(200);
    await request(app).get('/auth/trakt/setup').set('Cookie', cookie).expect(200);

    const created = await request(app)
      .post('/api/config')
      .set('Cookie', cookie)
      .send({ config: { tmdbKey: 'k', catalogs: ['trending_movies'] } })
      .expect(201);
    expect(created.body.configId).toMatch(/^[0-9a-f]{32}$/);

    const session = await request(app).get('/api/auth/session').set('Cookie', cookie).expect(200);
    expect(session.body).toMatchObject({ authenticated: true, authRequired: true });
  });

  it('rechaza una cookie manipulada', async () => {
    const { cookie } = await login();
    const [name, value] = cookie.split('=');
    const tampered = `${name}=${value.slice(0, -1)}${value.endsWith('A') ? 'B' : 'A'}`;

    const res = await request(app).get('/api/server-info').set('Cookie', tampered).expect(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  it('logout limpia la cookie y sin cookie la API vuelve a exigir login', async () => {
    const { cookie } = await login();
    const authed = await request(app).get('/api/server-info').set('Cookie', cookie).expect(200);
    expect(authed.body.version).toBeTruthy();

    const out = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .expect(200);
    expect(out.body).toEqual({ ok: true });
    const cleared = String(out.headers['set-cookie']);
    expect(cleared).toContain('configure_session=;');
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);

    await request(app).get('/api/server-info').expect(401);
    const session = await request(app).get('/api/auth/session').expect(401);
    expect(session.body.error.code).toBe('unauthorized');
  });

  it('el header X-Configure-Token sigue sirviendo a scripts y runbooks', async () => {
    await request(app)
      .get('/api/server-info')
      .set('X-Configure-Token', TOKEN)
      .expect(200);
    const res = await request(app)
      .get('/configure')
      .set('X-Configure-Token', TOKEN)
      .expect(200);
    expect(res.text).toContain('HomeServer Unified');
  });

  it('canjea ?token= sólo en GET /configure y no lo acepta en la API', async () => {
    const res = await request(app)
      .get(`/configure?token=${TOKEN}&foo=bar`)
      .expect(302);
    expect(res.headers.location).toBe('/configure?foo=bar');
    const cookie = sessionCookieFrom(res);
    expect(cookie).toBeTruthy();

    await request(app).get(`/api/server-info?token=${TOKEN}`).expect(401);
    await request(app).get(`/?token=${TOKEN}`).expect(401);
    await request(app).get(`/configure?token=incorrecto`).expect(401);
  });

  it('rechaza mutaciones /api con Origin cruzado (CSRF)', async () => {
    const { cookie } = await login();

    const csrf = await request(app)
      .post('/api/config')
      .set('Cookie', cookie)
      .set('Origin', 'https://sitio-malicioso.example')
      .send({ config: { tmdbKey: 'k' } })
      .expect(403);
    expect(csrf.body.error.code).toBe('invalid_origin');

    const headerCsrf = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://sitio-malicioso.example')
      .send({ token: TOKEN })
      .expect(403);
    expect(headerCsrf.body.error.code).toBe('invalid_origin');

    const sameOrigin = await request(app)
      .post('/api/config')
      .set('Host', 'test.local:3334')
      .set('Origin', 'http://test.local:3334')
      .set('Cookie', cookie)
      .send({ config: { tmdbKey: 'k' } })
      .expect(201);
    expect(sameOrigin.body.configId).toBeTruthy();
  });

  it('no expone CORS abierto en /api ni /configure pero sí en el plano de datos', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ token: TOKEN })
      .expect(200);
    const cookie = sessionCookieFrom(loginRes);

    const info = await request(app)
      .get('/api/server-info')
      .set('Cookie', cookie)
      .set('Origin', 'https://otro.example')
      .expect(200);
    expect(info.headers['access-control-allow-origin']).toBeUndefined();

    const configure = await request(app)
      .get('/configure')
      .set('Cookie', cookie)
      .set('Origin', 'https://otro.example')
      .expect(200);
    expect(configure.headers['access-control-allow-origin']).toBeUndefined();

    const manifest = await request(app)
      .get('/manifest.json')
      .set('Origin', 'https://otro.example')
      .expect(200);
    expect(manifest.headers['access-control-allow-origin']).toBe('*');
  });

  it('autentica antes de parsear el body y valida Origin antes del parser', async () => {
    const anon = await request(app)
      .post('/api/config')
      .set('Content-Type', 'application/json')
      .send('{"config":')
      .expect(401);
    expect(anon.body.error.code).toBe('unauthorized');

    const crossOrigin = await request(app)
      .post('/api/config')
      .set('Origin', 'https://sitio-malicioso.example')
      .set('Content-Type', 'application/json')
      .send('{"config":')
      .expect(403);
    expect(crossOrigin.body.error.code).toBe('invalid_origin');
  });
});
