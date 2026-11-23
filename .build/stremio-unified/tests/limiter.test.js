import { describe, it, expect } from '@jest/globals';
import { createLimiter } from '../src/lib/limiter.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

describe('createLimiter', () => {
  it('no supera la concurrencia configurada', async () => {
    const limiter = createLimiter({ concurrency: 2, name: 'test' });
    let active = 0;
    let max = 0;

    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => limiter.run(async () => {
      active += 1;
      max = Math.max(max, active);
      await wait(5);
      active -= 1;
      return i;
    })));

    expect(results).toEqual([0, 1, 2, 3, 4, 5]);
    expect(max).toBe(2);
    expect(limiter.active).toBe(0);
  });

  it('respeta el orden FIFO', async () => {
    const limiter = createLimiter({ concurrency: 1 });
    const order = [];

    await Promise.all([0, 1, 2].map(i => limiter.run(async () => {
      order.push(i);
      await wait(1);
    })));

    expect(order).toEqual([0, 1, 2]);
  });

  it('rechaza cuando la cola está llena', async () => {
    const limiter = createLimiter({ concurrency: 1, queueLimit: 1, name: 'test' });
    let release;
    const gate = new Promise(resolve => { release = resolve; });

    const first = limiter.run(() => gate);
    const second = limiter.run(async () => 'segundo');
    await expect(limiter.run(async () => 'tercero')).rejects.toThrow(/cola llena/);

    release();
    await expect(first).resolves.toBeUndefined();
    await expect(second).resolves.toBe('segundo');
  });

  it('libera el slot aunque la tarea falle', async () => {
    const limiter = createLimiter({ concurrency: 1 });

    await expect(limiter.run(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(limiter.run(async () => 'ok')).resolves.toBe('ok');
    expect(limiter.active).toBe(0);
    expect(limiter.snapshot()).toMatchObject({ active: 0, pending: 0, concurrency: 1 });
  });
});
