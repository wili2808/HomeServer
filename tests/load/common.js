/**
 * Utilidades compartidas por los scripts k6 (F16).
 *
 * Variables de entorno:
 *   BASE_URL    https://<host>                 (obligatoria)
 *   CONFIG_ID   <32 hex>                       (obligatoria)
 *   STREAM_ID   tt0111161:1:1                  (opcional)
 *   META_ID     tt0111161                      (opcional)
 *   CATALOG_ID  trakt-trending                 (opcional)
 */

import http from 'k6/http';
import { check } from 'k6';

export const BASE_URL = (__ENV.BASE_URL || '').replace(/\/+$/, '');
export const CONFIG_ID = __ENV.CONFIG_ID || '';
export const STREAM_ID = __ENV.STREAM_ID || 'tt0111161:1:1';
export const META_ID = __ENV.META_ID || 'tt0111161';
export const CATALOG_ID = __ENV.CATALOG_ID || 'trakt-trending';

export function requireEnv() {
  if (!BASE_URL) throw new Error('Falta BASE_URL (ej: https://host.ts.net)');
  if (!CONFIG_ID) throw new Error('Falta CONFIG_ID (32 hex de /c/<configId>)');
}

export function url(path) {
  return `${BASE_URL}/c/${CONFIG_ID}${path}`;
}

export function getJson(name, path) {
  return requestJson(name, url(path));
}

/** GET a una ruta absoluta del host (sin el prefijo /c/<configId>). */
export function getAbs(name, path) {
  return requestJson(name, `${BASE_URL}${path}`);
}

function requestJson(name, target) {
  const res = http.get(target, {
    tags: { name },
    timeout: '15s'
  });
  check(res, {
    'status 200': r => r.status === 200,
    'json válido': r => {
      try {
        JSON.parse(r.body);
        return true;
      } catch {
        return false;
      }
    }
  });
  return res;
}

/** Opciones comunes: thresholds y user-agent. */
export function baseOptions(overrides = {}) {
  return {
    thresholds: {
      http_req_failed: ['rate<0.01'],
      http_req_duration: ['p(95)<1500', 'p(99)<2500'],
      ...(overrides.thresholds || {})
    },
    ...overrides
  };
}
