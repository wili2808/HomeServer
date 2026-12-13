/**
 * Carga mixta realista: 70% streams, 20% meta, 10% catálogos.
 *
 *   k6 run tests/load/mixed-load.js \
 *     -e BASE_URL=https://host -e CONFIG_ID=<id>
 *
 * Objetivo: p99 < 2.5 s, error rate < 1%.
 */

import { sleep } from 'k6';
import { requireEnv, getJson, baseOptions, STREAM_ID, META_ID } from './common.js';

export function setup() {
  requireEnv();
}

const VUS = Number(__ENV.VUS || 15);

export const options = baseOptions({
  scenarios: {
    mixed: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: VUS },
        { duration: '3m', target: VUS },
        { duration: '30s', target: 0 }
      ]
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1500', 'p(99)<2500']
  }
});

export default function () {
  const roll = Math.random();

  if (roll < 0.7) {
    getJson('stream', `/stream/series/${STREAM_ID}.json`);
  } else if (roll < 0.9) {
    getJson('meta', `/meta/movie/${META_ID}.json`);
  } else {
    getJson('catalog', '/catalog/movie/trakt-trending.json');
  }

  sleep(1);
}
