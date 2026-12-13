/**
 * Smoke test: 1 VU, 1 iteración. Valida que el addon responde antes de cargar.
 *
 *   k6 run tests/load/smoke.js -e BASE_URL=https://host -e CONFIG_ID=<id>
 */

import { sleep } from 'k6';
import { requireEnv, getJson, getAbs, baseOptions } from './common.js';

export function setup() {
  requireEnv();
}

export const options = baseOptions({
  vus: 1,
  iterations: 1,
  thresholds: {
    http_req_failed: ['rate==0'],
    http_req_duration: ['p(95)<1000']
  }
});

export default function () {
  getJson('manifest', '/manifest.json');
  getAbs('health', '/health/ready');
  sleep(1);
}
