import { describe, it, expect, beforeEach } from '@jest/globals';
import { CircuitBreaker, getBreaker, breakerSnapshot, resetBreakers } from '../src/lib/breaker.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

describe('CircuitBreaker', () => {
  beforeEach(() => resetBreakers());

  it('se abre tras alcanzar el umbral de fallos', () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 2, cooldownMs: 50 });
    expect(breaker.canRequest()).toBe(true);
    breaker.recordFailure();
    expect(breaker.canRequest()).toBe(true);
    breaker.recordFailure();
    expect(breaker.state).toBe('open');
    expect(breaker.canRequest()).toBe(false);
  });

  it('pasa a half-open tras el cooldown y deja una sola prueba', async () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 1, cooldownMs: 20 });
    breaker.recordFailure();
    expect(breaker.canRequest()).toBe(false);

    await sleep(30);
    expect(breaker.canRequest()).toBe(true);
    expect(breaker.state).toBe('half-open');
    // Mientras la prueba está en vuelo no se permiten más llamadas.
    expect(breaker.canRequest()).toBe(false);
  });

  it('un éxito en half-open cierra el circuito', async () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 1, cooldownMs: 10 });
    breaker.recordFailure();
    await sleep(20);
    expect(breaker.canRequest()).toBe(true);
    breaker.recordSuccess();
    expect(breaker.state).toBe('closed');
    expect(breaker.failures).toBe(0);
  });

  it('un fallo en half-open vuelve a abrir el circuito', async () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 1, cooldownMs: 10 });
    breaker.recordFailure();
    await sleep(20);
    expect(breaker.canRequest()).toBe(true);
    breaker.recordFailure();
    expect(breaker.state).toBe('open');
    expect(breaker.canRequest()).toBe(false);
  });

  it('getBreaker reutiliza instancias por nombre y snapshot las expone', () => {
    const a = getBreaker('comet');
    const b = getBreaker('comet');
    expect(a).toBe(b);
    getBreaker('mediafusion').recordFailure();
    const snapshot = breakerSnapshot();
    expect(snapshot.map(item => item.name).sort()).toEqual(['comet', 'mediafusion']);
  });
});
