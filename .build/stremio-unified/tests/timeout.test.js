import { describe, it, expect } from '@jest/globals';
import { withTimeout } from '../src/lib/timeout.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

describe('withTimeout', () => {
  it('devuelve el valor si la promesa resuelve a tiempo', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 100, 'fallback')).resolves.toBe('ok');
  });

  it('devuelve el fallback si se agota el tiempo', async () => {
    const slow = sleep(100).then(() => 'tarde');
    await expect(withTimeout(slow, 10, 'fallback')).resolves.toBe('fallback');
  });

  it('devuelve el fallback si la promesa rechaza', async () => {
    await expect(withTimeout(Promise.reject(new Error('boom')), 100, 'fallback'))
      .resolves.toBe('fallback');
  });

  it('no deja un unhandledRejection si rechaza después del timeout', async () => {
    const lateRejection = sleep(30).then(() => {
      throw new Error('tarde');
    });
    await expect(withTimeout(lateRejection, 5, 'fallback')).resolves.toBe('fallback');
    // Dar tiempo a que el rechazo tardío ocurra; el handler de Jest fallaría
    // si no estuviera capturado.
    await sleep(60);
  });

  it('sin timeout (ms<=0) sólo captura el rechazo', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 0, 'fallback')).resolves.toBe('ok');
    await expect(withTimeout(Promise.reject(new Error('x')), 0, 'fallback'))
      .resolves.toBe('fallback');
  });
});
