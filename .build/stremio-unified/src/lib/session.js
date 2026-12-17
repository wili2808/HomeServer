import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Sesión del panel de configuración (F18).
 *
 * La cookie no contiene el `CONFIGURE_TOKEN`: es un token firmado con
 * HMAC-SHA256 (`<payload base64url>.<firma base64url>`) con expiración.
 * La clave sale de `SESSION_SECRET` o, si no está definida, se deriva de
 * `CONFIGURE_TOKEN` (rotar el token invalida las sesiones igual).
 */

export const SESSION_COOKIE = 'configure_session';
const SESSION_CONTEXT = 'homeserver-configure-session-v1';
const DEFAULT_TTL_SECONDS = 7200;
const MAX_TTL_SECONDS = 86_400;
const MIN_TTL_SECONDS = 60;
// Tolerancia mínima por relojes desfasados entre réplicas/equipos.
const CLOCK_SKEW_SECONDS = 60;

function sign(data, key) {
  return createHmac('sha256', key).update(data).digest('base64url');
}

function signatureMatches(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Clave para firmar/verificar sesiones. `null` si no hay auth configurada.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string|Buffer|null}
 */
export function getSessionKey(env = process.env) {
  const explicit = String(env.SESSION_SECRET ?? '').trim();
  if (explicit) return explicit;
  const token = String(env.CONFIGURE_TOKEN ?? '').trim();
  if (!token) return null;
  return createHmac('sha256', token).update(SESSION_CONTEXT).digest();
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {number} segundos
 */
export function getSessionTtlSeconds(env = process.env) {
  const raw = Number(env.SESSION_TTL_SECONDS);
  if (!Number.isFinite(raw) || raw < MIN_TTL_SECONDS || raw > MAX_TTL_SECONDS) {
    return DEFAULT_TTL_SECONDS;
  }
  return Math.floor(raw);
}

/**
 * @param {{key?: string|Buffer|null, ttlSeconds?: number, now?: number}} [options]
 * @returns {{token: string, payload: {sub: string, iat: number, exp: number}, expiresAt: string, maxAgeMs: number}|null}
 */
export function createSessionToken({
  key = getSessionKey(),
  ttlSeconds = getSessionTtlSeconds(),
  now = Date.now()
} = {}) {
  if (!key) return null;
  const issuedAt = Math.floor(now / 1000);
  const ttl = Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, Math.floor(ttlSeconds) || DEFAULT_TTL_SECONDS));
  const payload = { sub: 'admin', iat: issuedAt, exp: issuedAt + ttl };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const token = `${encoded}.${sign(encoded, key)}`;
  return {
    token,
    payload,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    maxAgeMs: ttl * 1000
  };
}

/**
 * @param {unknown} token
 * @param {{key?: string|Buffer|null, now?: number}} [options]
 * @returns {{valid: true, payload: {sub: string, iat: number, exp: number}, expiresAt: string, remainingMs: number}|{valid: false, reason: string}}
 */
export function verifySessionToken(token, {
  key = getSessionKey(),
  now = Date.now()
} = {}) {
  if (!key) return { valid: false, reason: 'not_configured' };
  if (typeof token !== 'string' || token.length < 16 || token.length > 2048) {
    return { valid: false, reason: 'malformed' };
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'malformed' };
  }
  const [encoded, signature] = parts;
  if (!signatureMatches(signature, sign(encoded, key))) {
    return { valid: false, reason: 'invalid_signature' };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'malformed' };
  }
  if (
    !payload || typeof payload !== 'object' || Array.isArray(payload)
    || payload.sub !== 'admin'
    || !Number.isFinite(payload.iat)
    || !Number.isFinite(payload.exp)
  ) {
    return { valid: false, reason: 'malformed' };
  }

  const nowSeconds = Math.floor(now / 1000);
  if (payload.iat > nowSeconds + CLOCK_SKEW_SECONDS) {
    return { valid: false, reason: 'invalid_iat' };
  }
  if (payload.exp <= nowSeconds) {
    return { valid: false, reason: 'expired' };
  }

  return {
    valid: true,
    payload,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    remainingMs: payload.exp * 1000 - now
  };
}

/**
 * Opciones de cookie para Express (`res.cookie`).
 * @param {{secure?: boolean}} req
 * @param {number} maxAgeMs
 */
export function sessionCookieOptions(req, maxAgeMs) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: !!req?.secure,
    path: '/',
    maxAge: maxAgeMs
  };
}

/**
 * Opciones equivalentes para `res.clearCookie`.
 * @param {{secure?: boolean}} req
 */
export function clearSessionCookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: !!req?.secure,
    path: '/'
  };
}
