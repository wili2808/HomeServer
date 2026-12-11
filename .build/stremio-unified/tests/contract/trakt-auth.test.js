import { describe, it, expect, beforeAll, beforeEach, afterEach } from '@jest/globals';
import request from 'supertest';
import '../setup.js';
import { clearMemoryCache } from '../../src/middleware/cache.js';
import { jsonResponse, mockFetch, callBody, callUrl } from './helpers.js';

let app;
let refreshTokenInDb;

beforeAll(async () => {
  ({ app } = await import('../../src/app.js'));
  ({ refreshTokenInDb } = await import('../../src/auth/trakt.js'));
});

describe('contract: Trakt auth y Device Code Flow', () => {
  const originalFetch = global.fetch;

  beforeEach(() => clearMemoryCache());
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('refreshTokenInDb envía grant_type=refresh_token y devuelve perfil', async () => {
    const fetchMock = mockFetch(async url => {
      const value = String(url);
      if (value.includes('/oauth/token')) {
        return jsonResponse({
          access_token: 'new-access',
          refresh_token: 'new-refresh',
          expires_in: 3600
        });
      }
      if (value.includes('/users/settings')) {
        return jsonResponse({ user: { username: 'alice' } });
      }
      throw new Error(`URL inesperada: ${value}`);
    });

    const tokens = await refreshTokenInDb('old-refresh', 'client-id', 'client-secret');

    const body = callBody(fetchMock);
    expect(body.grant_type).toBe('refresh_token');
    expect(body.refresh_token).toBe('old-refresh');
    expect(body.client_id).toBe('client-id');
    expect(body.client_secret).toBe('client-secret');
    expect(body.redirect_uri).toBeTruthy();
    expect(tokens.username).toBe('alice');
    expect(tokens.access_token).toBe('new-access');
    expect(tokens.expires_at).toBeGreaterThan(Date.now());
  });

  it('reintenta sin redirect_uri cuando Trakt lo rechaza (Device Code Flow)', async () => {
    let tokenCalls = 0;
    const fetchMock = mockFetch(async url => {
      const value = String(url);
      if (value.includes('/oauth/token')) {
        tokenCalls += 1;
        if (tokenCalls === 1) {
          return jsonResponse({ error: 'invalid redirect_uri' }, { status: 400 });
        }
        return jsonResponse({
          access_token: 'access-2',
          refresh_token: 'refresh-2',
          expires_in: 7200
        });
      }
      return jsonResponse({ user: { username: 'bob' } });
    });

    await refreshTokenInDb('refresh-device', 'client-id');

    expect(tokenCalls).toBe(2);
    expect(callBody(fetchMock, 0).redirect_uri).toBeTruthy();
    expect(callBody(fetchMock, 1).redirect_uri).toBeUndefined();
    expect(callBody(fetchMock, 1).grant_type).toBe('refresh_token');
  });

  it('device/start devuelve userCode, sessionId y URL de verificación', async () => {
    const fetchMock = mockFetch(async url => {
      if (String(url).includes('/oauth/device/code')) {
        return jsonResponse({
          device_code: 'device-1',
          user_code: 'ABCD1234',
          verification_url: 'https://trakt.tv/activate',
          expires_in: 600,
          interval: 5
        });
      }
      throw new Error('URL inesperada');
    });

    const res = await request(app).post('/auth/trakt/device/start').expect(200);

    expect(res.body.userCode).toBe('ABCD1234');
    expect(res.body.sessionId).toMatch(/^[a-f0-9]{32}$/);
    expect(res.body.verificationUrl).toBe('https://trakt.tv/activate');
    expect(res.body.interval).toBe(5);
    expect(callBody(fetchMock).client_id).toBe('test_client_id');
  });

  it('device/start devuelve 400 si Trakt no reconoce el Client ID', async () => {
    mockFetch(async () => jsonResponse({
      error: 'invalid_client',
      error_description: 'client not found'
    }, { status: 400 }));

    const res = await request(app).post('/auth/trakt/device/start').expect(400);

    expect(res.body.error).toContain('client not found');
  });

  it('device/start devuelve 502 ante un error de red', async () => {
    mockFetch(async () => { throw new Error('offline'); });

    const res = await request(app).post('/auth/trakt/device/start').expect(502);

    expect(res.body.error).toContain('offline');
  });

  it('device/poll completa el flujo y devuelve configId', async () => {
    mockFetch(async url => {
      const value = String(url);
      if (value.includes('/oauth/device/code')) {
        return jsonResponse({
          device_code: 'device-ok',
          user_code: 'WXYZ',
          expires_in: 600,
          interval: 5
        });
      }
      if (value.includes('/oauth/device/token')) {
        return jsonResponse({
          access_token: 'access-ok',
          refresh_token: 'refresh-ok',
          expires_in: 3600
        });
      }
      if (value.includes('/users/settings')) {
        return jsonResponse({ user: { username: 'carol' } });
      }
      throw new Error(`URL inesperada: ${value}`);
    });

    const start = await request(app).post('/auth/trakt/device/start').expect(200);
    const poll = await request(app)
      .get('/auth/trakt/device/poll')
      .query({ session: start.body.sessionId })
      .expect(200);

    expect(poll.body.status).toBe('ok');
    expect(poll.body.access_token).toBe('access-ok');
    expect(poll.body.username).toBe('carol');
    expect(poll.body.configId).toMatch(/^[a-f0-9]{32}$/);
  });

  it('device/poll aplica slow_down y aumenta el intervalo', async () => {
    mockFetch(async url => {
      const value = String(url);
      if (value.includes('/oauth/device/code')) {
        return jsonResponse({
          device_code: 'device-slow',
          user_code: 'SLOW',
          expires_in: 600,
          interval: 5
        });
      }
      return jsonResponse({ error: 'slow_down' }, { status: 429 });
    });

    const start = await request(app).post('/auth/trakt/device/start').expect(200);
    const poll = await request(app)
      .get('/auth/trakt/device/poll')
      .query({ session: start.body.sessionId })
      .expect(200);

    expect(poll.body.status).toBe('pending');
    expect(poll.body.interval).toBe(8);
  });

  it('device/poll informa denied cuando el usuario cancela', async () => {
    mockFetch(async url => {
      const value = String(url);
      if (value.includes('/oauth/device/code')) {
        return jsonResponse({
          device_code: 'device-denied',
          user_code: 'DENY',
          expires_in: 600,
          interval: 5
        });
      }
      return jsonResponse({ error: 'access_denied' }, { status: 418 });
    });

    const start = await request(app).post('/auth/trakt/device/start').expect(200);
    const poll = await request(app)
      .get('/auth/trakt/device/poll')
      .query({ session: start.body.sessionId })
      .expect(200);

    expect(poll.body.status).toBe('denied');
  });

  it('device/poll con sesión inexistente responde expired sin llamar a Trakt', async () => {
    const fetchMock = mockFetch(async () => {
      throw new Error('no debería llamarse');
    });

    const res = await request(app)
      .get('/auth/trakt/device/poll')
      .query({ session: 'no-existe' })
      .expect(200);

    expect(res.body.status).toBe('expired');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(callUrl(fetchMock, 0)).toBe('');
  });
});
