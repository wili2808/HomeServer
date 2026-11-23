import { intEnv } from './env.js';

/**
 * Semáforo FIFO con cola acotada.
 *
 * Sirve para que N catálogos concurrentes no abran cientos de conexiones
 * contra la misma API (TMDB/Trakt) y provoquen 429. La cola es FIFO para que
 * ningún pedido quede postergado indefinidamente, y está acotada para no
 * crecer sin límite si el upstream se cuelga.
 *
 * @param {{
 *   concurrency?: number,
 *   queueLimit?: number,
 *   name?: string
 * }} [options]
 */
export function createLimiter({ concurrency = 4, queueLimit = 500, name = 'limiter' } = {}) {
  let active = 0;
  const queue = [];

  function drain() {
    while (active < concurrency && queue.length > 0) {
      const entry = queue.shift();
      active += 1;
      Promise.resolve()
        .then(entry.task)
        .then(entry.resolve, entry.reject)
        .finally(() => {
          active -= 1;
          drain();
        });
    }
  }

  return {
    get active() {
      return active;
    },

    get pending() {
      return queue.length;
    },

    /**
     * Ejecuta `task` cuando haya un slot libre.
     * @template T
     * @param {() => Promise<T>} task
     * @returns {Promise<T>}
     */
    run(task) {
      if (active < concurrency && queue.length === 0) {
        active += 1;
        return Promise.resolve()
          .then(task)
          .finally(() => {
            active -= 1;
            drain();
          });
      }

      if (queue.length >= queueLimit) {
        return Promise.reject(new Error(`${name}: cola llena (${queueLimit})`));
      }

      return new Promise((resolve, reject) => {
        queue.push({ task, resolve, reject });
      });
    },

    snapshot() {
      return { name, active, pending: queue.length, concurrency, queueLimit };
    }
  };
}

/**
 * Limita una función `fetch` sin cambiar su contrato.
 * @param {ReturnType<typeof createLimiter>} limiter
 */
export function limitedFetch(limiter) {
  return (url, options) => limiter.run(() => fetch(url, options));
}

/** Límite compartido para las llamadas a Trakt. */
export const traktLimiter = createLimiter({
  name: 'trakt',
  concurrency: intEnv('TRAKT_MAX_CONCURRENCY', 4, { min: 1, max: 32 }),
  queueLimit: intEnv('API_QUEUE_LIMIT', 500, { min: 10, max: 10_000 })
});

/** Límite compartido para las llamadas a TMDB. */
export const tmdbLimiter = createLimiter({
  name: 'tmdb',
  concurrency: intEnv('TMDB_MAX_CONCURRENCY', 8, { min: 1, max: 64 }),
  queueLimit: intEnv('API_QUEUE_LIMIT', 500, { min: 10, max: 10_000 })
});
