/**
 * Carga de streams (el endpoint más caro: consulta backends + Trakt).
 *
 *   k6 run tests/load/stream-load.js \
 *     -e BASE_URL=https://host -e CONFIG_ID=<id> [-e STREAM_ID=tt0111161:1:1]
 *
 * Objetivo: p99 < 2.5 s, error rate < 1%. Si Real-Debrid limita, el addon
 * devuelve 200 con lista vacía; se mide latencia, no cantidad de streams.
 */

import { sleep } from 'k6';
import { requireEnv, getJson, baseOptions } from './common.js';

export function setup() {
  requireEnv();
}

const VUS = Number(__ENV.VUS || 10);
const STREAM_ID = __ENV.STREAM_ID || 'tt0111161:1:1';

export const options = baseOptions({
  scenarios: {
    streams: {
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
    http_req_duration: ['p(95)<1800', 'p(99)<2500']
  }
});

export default function () {
  getJson('stream', `/stream/series/${STREAM_ID}.json`);
  sleep(2);
}
