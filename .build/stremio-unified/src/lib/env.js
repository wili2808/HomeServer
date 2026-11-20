/**
 * Lectura segura de variables de entorno numéricas/booleanas.
 *
 * `parseInt('abc')` devuelve `NaN` y `Math.max(10, NaN)` también es `NaN`.
 * Ese patrón estaba repetido en `stream.js`, `cache.js` y `app.js` y podía
 * dejar `MAX_STREAMS=NaN` (lista de streams vacía) o límites de rate limit
 * impredecibles. Centralizarlo evita esa clase de bugs.
 */

/**
 * @param {string} name
 * @param {number} fallback
 * @param {{min?: number, max?: number}} [options]
 * @returns {number}
 */
export function intEnv(name, fallback, { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/**
 * @param {string} name
 * @param {boolean} [fallback]
 * @returns {boolean}
 */
export function boolEnv(name, fallback = false) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const value = String(raw).trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}
