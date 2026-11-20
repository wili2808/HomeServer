import { intEnv } from './env.js';

/**
 * Circuit breaker mínimo por proveedor.
 *
 * Objetivo: cuando Comet, MediaFusion o AIOStreams están caídos, no seguir
 * pagando el timeout completo en cada request. El breaker se abre tras N
 * fallos consecutivos, permanece abierto `cooldownMs` y deja pasar una única
 * llamada de prueba en estado half-open.
 *
 * No reemplaza a un cliente HTTP con reintentos: es una capa de aislamiento
 * para que un proveedor enfermo no degrade a los demás.
 */

const DEFAULT_FAILURE_THRESHOLD = intEnv('BREAKER_FAILURE_THRESHOLD', 3, { min: 1, max: 20 });
const DEFAULT_COOLDOWN_MS = intEnv('BREAKER_COOLDOWN_MS', 30_000, { min: 1_000, max: 10 * 60_000 });

export class CircuitBreaker {
  /**
   * @param {string} name
   * @param {{failureThreshold?: number, cooldownMs?: number}} [options]
   */
  constructor(name, { failureThreshold = DEFAULT_FAILURE_THRESHOLD, cooldownMs = DEFAULT_COOLDOWN_MS } = {}) {
    this.name = name;
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    this.failures = 0;
    this.openedAt = 0;
    this.halfOpenInFlight = 0;
    /** @type {'closed'|'open'|'half-open'} */
    this.state = 'closed';
  }

  /**
   * @returns {boolean}
   */
  canRequest() {
    const now = Date.now();

    if (this.state === 'open') {
      if (now - this.openedAt < this.cooldownMs) return false;
      this.state = 'half-open';
      this.halfOpenInFlight = 0;
    }

    if (this.state === 'half-open') {
      if (this.halfOpenInFlight >= 1) return false;
      this.halfOpenInFlight += 1;
    }

    return true;
  }

  recordSuccess() {
    const wasOpen = this.state !== 'closed';
    this.failures = 0;
    this.halfOpenInFlight = 0;
    this.state = 'closed';
    if (wasOpen && process.env.NODE_ENV !== 'test') {
      console.log(`[BREAKER] ${this.name}: cerrado`);
    }
  }

  recordFailure() {
    this.failures += 1;
    this.halfOpenInFlight = 0;

    if (this.state === 'half-open' || this.failures >= this.failureThreshold) {
      const wasOpen = this.state === 'open';
      this.state = 'open';
      this.openedAt = Date.now();
      if (!wasOpen && process.env.NODE_ENV !== 'test') {
        console.warn(`[BREAKER] ${this.name}: abierto tras ${this.failures} fallos (cooldown ${this.cooldownMs}ms)`);
      }
    }
  }

  /**
   * @returns {{name: string, state: string, failures: number, openedAt: number, cooldownMs: number}}
   */
  snapshot() {
    return {
      name: this.name,
      state: this.state,
      failures: this.failures,
      openedAt: this.openedAt,
      cooldownMs: this.cooldownMs
    };
  }
}

/** @type {Map<string, CircuitBreaker>} */
const registry = new Map();

/**
 * @param {string} name
 * @param {{failureThreshold?: number, cooldownMs?: number}} [options]
 * @returns {CircuitBreaker}
 */
export function getBreaker(name, options) {
  let breaker = registry.get(name);
  if (!breaker) {
    breaker = new CircuitBreaker(name, options);
    registry.set(name, breaker);
  }
  return breaker;
}

/**
 * @returns {Array<ReturnType<CircuitBreaker['snapshot']>>}
 */
export function breakerSnapshot() {
  return [...registry.values()].map(breaker => breaker.snapshot());
}

/** Solo para tests. */
export function resetBreakers() {
  registry.clear();
}
