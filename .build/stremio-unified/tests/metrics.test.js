import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import '../tests/setup.js';

const TOKEN = 'test-metrics-token';
const previous = process.env.METRICS_TOKEN;

let app;

beforeAll(async () => {
  process.env.METRICS_TOKEN = TOKEN;
  ({ app } = await import('../src/app.js'));
});

afterAll(() => {
  if (previous === undefined) delete process.env.METRICS_TOKEN;
  else process.env.METRICS_TOKEN = previous;
});

describe('F13 — endpoint /metrics', () => {
  it('queda deshabilitado (404) sin METRICS_TOKEN', async () => {
    const saved = process.env.METRICS_TOKEN;
    delete process.env.METRICS_TOKEN;
    try {
      await request(app).get('/metrics').expect(404);
    } finally {
      process.env.METRICS_TOKEN = saved;
    }
  });

  it('exige Bearer token', async () => {
    await request(app).get('/metrics').expect(401);
    await request(app)
      .get('/metrics')
      .set('Authorization', 'Bearer wrong')
      .expect(401);
  });

  it('devuelve métricas Prometheus con el token correcto', async () => {
    const res = await request(app)
      .get('/metrics')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(200);

    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.text).toContain('homeserver_http_requests_total');
  });

  it('usa el patrón de ruta y no filtra el configId', async () => {
    const configId = '0123456789abcdef0123456789abcdef';

    await request(app).get(`/c/${configId}/manifest.json`).expect(404);

    const res = await request(app)
      .get('/metrics')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(200);

    expect(res.text).toContain('/c/:configId/manifest.json');
    expect(res.text).not.toContain(configId);
  });

  it('registra requests exitosos', async () => {
    await request(app).get('/health/live').expect(200);

    const res = await request(app)
      .get('/metrics')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(200);

    expect(res.text).toMatch(/homeserver_http_requests_total\{[^}]*route="\/health\/live"[^}]*status="200"/);
  });
});
