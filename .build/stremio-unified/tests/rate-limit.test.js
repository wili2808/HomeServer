import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import '../tests/setup.js';

// El límite se lee al construir la app: hay que fijarlo antes del import.
const TOKEN = 'rate-limit-token';
const previous = {
  CONFIGURE_TOKEN: process.env.CONFIGURE_TOKEN,
  API_RATE_LIMIT_MAX: process.env.API_RATE_LIMIT_MAX
};
process.env.CONFIGURE_TOKEN = TOKEN;
process.env.API_RATE_LIMIT_MAX = '10';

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

describe('F04 — rate limit de /api', () => {
  it('permite 10 req/min y bloquea la 11ª con 429', async () => {
    const headers = { 'X-Configure-Token': TOKEN };

    const first = await request(app).get('/api/server-info').set(headers).expect(200);
    expect(first.headers.ratelimit).toContain('limit=10');

    // La primera ya consumió 1 de 10.
    for (let i = 2; i <= 10; i += 1) {
      await request(app).get('/api/server-info').set(headers).expect(200);
    }

    const blocked = await request(app).get('/api/server-info').set(headers).expect(429);
    expect(blocked.body).toEqual({ error: 'Too many API requests' });
    expect(blocked.headers['retry-after']).toBeTruthy();
  });
});
