/**
 * Heartbeat externo (F10).
 *
 * Envía un GET periódico a un endpoint de monitoreo (Healthchecks.io o
 * compatible) para detectar caídas del addon cuando el propio servidor no
 * puede avisar. Si la URL está vacía, el job queda deshabilitado sin costo.
 *
 * Diseño:
 * - `setInterval` no solapa pings: si uno sigue en vuelo, el siguiente se
 *   saltea (`inFlight`).
 * - Cualquier error de red/HTTP se loguea y NO tumba el proceso.
 * - `stop()` es idempotente y se llama en el shutdown.
 */

import { intEnv } from '../lib/env.js';

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 5_000;

/**
 * @param {{
 *   url?: string,
 *   intervalMs?: number,
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch,
 *   logger?: {warn: Function, info?: Function},
 *   setIntervalImpl?: typeof setInterval,
 *   clearIntervalImpl?: typeof clearInterval
 * }} [options]
 */
export function createHeartbeat({
  url = process.env.HEALTHCHECKS_PING_URL || process.env.HEALTHCHECKS_IO_URL || '',
  intervalMs = intEnv('HEARTBEAT_INTERVAL_MS', DEFAULT_INTERVAL_MS, {
    min: 10_000,
    max: 86_400_000
  }),
  timeoutMs = intEnv('HEARTBEAT_TIMEOUT_MS', DEFAULT_TIMEOUT_MS, {
    min: 1_000,
    max: 60_000
  }),
  fetchImpl = globalThis.fetch,
  logger = console,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval
} = {}) {
  if (!url) {
    return {
      enabled: false,
      ping: async () => false,
      start() {},
      stop() {}
    };
  }

  let timer = null;
  let inFlight = false;

  async function ping() {
    if (inFlight) return false;
    inFlight = true;
    try {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(timeoutMs)
        : undefined;
      const response = await fetchImpl(url, {
        method: 'GET',
        signal,
        headers: { 'User-Agent': 'homeserver-unified-heartbeat' }
      });
      if (!response.ok) {
        logger.warn(`[HEARTBEAT] respuesta ${response.status}`);
        return false;
      }
      return true;
    } catch (err) {
      logger.warn(`[HEARTBEAT] ${err.message}`);
      return false;
    } finally {
      inFlight = false;
    }
  }

  function start() {
    if (timer) return;
    timer = setIntervalImpl(() => {
      void ping();
    }, intervalMs);
    timer?.unref?.();
    // Primer ping inmediato: confirma el estado al arrancar.
    void ping();
  }

  function stop() {
    if (timer) clearIntervalImpl(timer);
    timer = null;
  }

  return { enabled: true, ping, start, stop, intervalMs, timeoutMs };
}

/**
 * Crea y arranca el heartbeat. Devuelve el handle para poder detenerlo.
 */
export function startHeartbeat(options) {
  const heartbeat = createHeartbeat(options);
  heartbeat.start();
  return heartbeat;
}
