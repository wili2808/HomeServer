import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Firma de URLs de acción (Trakt).
 *
 * Stremio invoca las acciones con un GET cuando el usuario hace click, por eso
 * no podemos usar un POST ni un token de sesión. Firmamos la URL con HMAC y una
 * expiración corta para que:
 *   - no se pueda fabricar una acción desde fuera
 *   - no se pueda reutilizar un enlace indefinidamente
 *   - un prefetch/crawler no marque contenido por accidente
 */

const DEV_SECRET = 'dev-only-action-secret-change-me';
export const ACTION_TTL_SECONDS = 10 * 60;

function actionSecret() {
  const secret = process.env.ACTION_SECRET || '';
  if (!secret && process.env.NODE_ENV === 'production') {
    // No abortamos el arranque para no romper una instalación existente, pero
    // queda visible en logs y en /health.
    console.warn('[SECURITY] ACTION_SECRET no está definido; usando secreto de desarrollo.');
  }
  return secret || DEV_SECRET;
}

/**
 * @param {{configHash:string,action:string,type:string,imdbId:string,season?:string|number|null,episode?:string|number|null,exp:number|string}} input
 * @returns {string}
 */
export function signAction(input) {
  return createHmac('sha256', actionSecret()).update(actionPayload(input)).digest('base64url');
}

/**
 * Comparación en tiempo constante.
 * @param {{configHash:string,action:string,type:string,imdbId:string,season?:string|number|null,episode?:string|number|null,exp:number|string}} input
 * @param {string|undefined} signature
 * @returns {boolean}
 */
export function verifyAction(input, signature) {
  if (!signature || typeof signature !== 'string') return false;
  const expected = signAction(input);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * @param {number} [ttlSeconds]
 * @returns {number} epoch en segundos
 */
export function actionExpiry(ttlSeconds = ACTION_TTL_SECONDS) {
  return Math.floor(Date.now() / 1000) + ttlSeconds;
}

/**
 * @param {number|string} exp
 * @returns {boolean}
 */
export function isActionExpired(exp) {
  const value = Number(exp);
  if (!Number.isFinite(value)) return true;
  return value < Math.floor(Date.now() / 1000);
}

function actionPayload({ configHash, action, type, imdbId, season, episode, rating, exp }) {
  return [
    configHash ?? '',
    action ?? '',
    type ?? '',
    imdbId ?? '',
    season ?? '',
    episode ?? '',
    rating ?? '',
    exp ?? ''
  ].join('|');
}
