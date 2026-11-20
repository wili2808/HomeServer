import { timingSafeEqual } from 'node:crypto';

/**
 * Parseo mínimo de cookies sin agregar `cookie-parser`.
 * @param {import('express').Request} req
 * @returns {Record<string, string>}
 */
export function parseCookies(req) {
  const header = req?.headers?.cookie;
  if (!header) return {};

  const out = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    const raw = part.slice(index + 1).trim();
    try {
      out[name] = decodeURIComponent(raw);
    } catch {
      out[name] = raw;
    }
  }
  return out;
}

/**
 * Comparación en tiempo constante para tokens de configuración.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Normaliza un valor a origen http(s), o cadena vacía si no es válido.
 * Evita usar `'*'` como `targetOrigin` de `postMessage`.
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeOrigin(value) {
  if (!value) return '';
  try {
    const url = new URL(String(value));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.origin;
  } catch {
    return '';
  }
}

/**
 * Origen que el navegador usó para llegar al addon. Con `TRUST_PROXY=1`,
 * Express ya resuelve `req.protocol` a partir de `X-Forwarded-Proto`; el host
 * se toma del header `Host` (o `X-Forwarded-Host` si el proxy lo reescribe).
 * @param {import('express').Request} req
 * @returns {string}
 */
export function requestOrigin(req) {
  try {
    const host = req.get('host');
    if (!host) return '';
    return sanitizeOrigin(`${req.protocol}://${host}`);
  } catch {
    return '';
  }
}
