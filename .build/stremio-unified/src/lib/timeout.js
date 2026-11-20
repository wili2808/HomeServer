/**
 * Carrera con techo de tiempo.
 *
 * La promesa original sigue viva (no hay forma de cancelarla sin un
 * AbortSignal), pero su rechazo queda capturado para no generar un
 * `unhandledRejection`. Si se agota el tiempo se resuelve `fallback`.
 *
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {T} fallback
 * @returns {Promise<T>}
 */
export function withTimeout(promise, ms, fallback) {
  const safe = promise.catch(() => fallback);
  if (!(ms > 0)) return safe;

  let timer;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([safe, timeout]).finally(() => clearTimeout(timer));
}
