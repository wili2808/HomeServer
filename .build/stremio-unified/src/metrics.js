/**
 * Métricas Prometheus (F13).
 *
 * - `/metrics` queda **deshabilitado** si `METRICS_TOKEN` está vacío.
 * - Con token, exige `Authorization: Bearer <METRICS_TOKEN>`.
 * - Las etiquetas de ruta usan el patrón de Express (`/c/:configId/...`), no la
 *   URL real: evita cardinalidad alta y no filtra el `configId`.
 *
 * El endpoint se scrapea desde Grafana Cloud / Prometheus:
 *   scrape_configs:
 *     - job_name: homeserver
 *       authorization: { credentials: <METRICS_TOKEN> }
 *       static_configs: [{ targets: ['<host>:443'] }]
 *       scheme: https
 */

import { collectDefaultMetrics, Counter, Histogram, register } from 'prom-client';

export { register };

// En tests no se recolectan métricas de proceso (evita timers abiertos).
if (process.env.NODE_ENV !== 'test') {
  collectDefaultMetrics({ register, prefix: 'homeserver_' });
}

export const httpRequestsTotal = new Counter({
  name: 'homeserver_http_requests_total',
  help: 'Total de requests HTTP',
  labelNames: ['method', 'route', 'status']
});

export const httpRequestDuration = new Histogram({
  name: 'homeserver_http_request_duration_seconds',
  help: 'Duración de los requests HTTP en segundos',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10]
});

/**
 * Middleware que registra cada request al terminar la respuesta.
 * @param {(req: import('express').Request) => string} routeResolver
 * @returns {import('express').RequestHandler}
 */
export function metricsMiddleware(routeResolver) {
  return function metrics(req, res, next) {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      try {
        const route = routeResolver ? routeResolver(req) : (req.route?.path || 'unmatched');
        const labels = {
          method: req.method,
          route,
          status: String(res.statusCode)
        };
        const seconds = Number(process.hrtime.bigint() - start) / 1e9;
        httpRequestsTotal.inc(labels);
        httpRequestDuration.observe(labels, seconds);
      } catch {
        // La observabilidad nunca debe romper una request.
      }
    });
    next();
  };
}

/**
 * Respuesta del endpoint `/metrics`.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {(a: string, b: string) => boolean} safeEqual
 * @returns {Promise<void>}
 */
export async function handleMetrics(req, res, safeEqual) {
  const token = process.env.METRICS_TOKEN || '';
  if (!token) {
    return res.status(404).json({ error: 'Not found' });
  }

  const header = req.get('authorization') || '';
  const provided = header.replace(/^Bearer\s+/i, '');
  if (!safeEqual(provided, token)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  res.set('Cache-Control', 'no-store');
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
}
