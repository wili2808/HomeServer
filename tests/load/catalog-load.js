/**
 * Carga de catálogos.
 *
 *   k6 run tests/load/catalog-load.js \
 *     -e BASE_URL=https://host -e CONFIG_ID=<id> [-e CATALOG_ID=trakt-trending]
 *
 * Objetivo: p99 < 1.5 s, error rate < 1%.
 */

import { sleep } from 'k6';
import { requireEnv, getJson, baseOptions } from './common.js';

export function setup() {
  requireEnv();
}

const VUS = Number(__ENV.VUS || 10);

export const options = baseOptions({
  scenarios: {
    catalogs: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: VUS },
        { duration: '2m', target: VUS },
        { duration: '30s', target: 0 }
      ]
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<800', 'p(99)<1500']
  }
});

export default function () {
  getJson('catalog', `/catalog/movie/${__ENV.CATALOG_ID || 'trakt-trending'}.json`);
  getJson('catalog-skip', `/catalog/movie/${__ENV.CATALOG_ID || 'trakt-trending'}/skip=100.json`);
  sleep(1);
}
