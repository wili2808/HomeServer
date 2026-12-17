import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import '../tests/setup.js';

// El límite se lee al construir la app: hay que fijarlo antes del import.
const TOKEN = 'login-rate-limit-token';
const previous = {
  CONFIGURE_TOKEN: process.env.CONFIGURE_TOKEN,
  LOGIN_RATE_LIMIT_MAX: process.env.LOGIN_RATE_LIMIT_MAX
};
process.env.CONFIGURE_TOKEN = TOKEN;
process.env.LOGIN_RATE_LIMIT_MAX = '3';

let app;

beforeAll(async () => {
  ({ app } = await import('../src/app.js'));
});

afterAll(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('F18 — rate limit estricto de login', () => {
  it('permite 3 intentos por minuto y bloquea el 4º con 429 JSON', async () => {
    for (let i = 0; i < 3; i += 1) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ token: 'incorrecto' })
        .expect(401);
      expect(res.body.error.code).toBe('invalid_token');
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ token: TOKEN })
      .expect(429);
    expect(blocked.body.error.code).toBe('rate_limited');
    expect(blocked.headers['retry-after']).toBeTruthy();
  });
});
