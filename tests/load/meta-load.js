/**
 * Carga de metadata.
 *
 *   k6 run tests/load/meta-load.js \
 *     -e BASE_URL=https://host -e CONFIG_ID=<id> [-e META_ID=tt0111161]
 *
 * Objetivo: p99 < 1 s (con caché caliente).
 */

import { sleep } from 'k6';
import { requireEnv, getJson, baseOptions } from './common.js';

export function setup() {
  requireEnv();
}

const VUS = Number(__ENV.VUS || 10);
const META_ID = __ENV.META_ID || 'tt0111161';

export const options = baseOptions({
  scenarios: {
    meta: {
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
    http_req_duration: ['p(95)<600', 'p(99)<1000']
  }
});

export default function () {
  getJson('meta', `/meta/movie/${META_ID}.json`);
  sleep(1);
}
