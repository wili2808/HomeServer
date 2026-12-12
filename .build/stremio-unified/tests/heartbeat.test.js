import { describe, it, expect, jest } from '@jest/globals';
import { createHeartbeat } from '../src/jobs/heartbeat.js';

function makeLogger() {
  return { warn: jest.fn(), info: jest.fn() };
}

describe('F10 — heartbeat externo', () => {
  it('queda deshabilitado sin URL', async () => {
    const heartbeat = createHeartbeat({ url: '' });
    expect(heartbeat.enabled).toBe(false);
    expect(await heartbeat.ping()).toBe(false);
    expect(() => heartbeat.start()).not.toThrow();
    expect(() => heartbeat.stop()).not.toThrow();
  });

  it('hace GET a la URL y devuelve true con 2xx', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    const heartbeat = createHeartbeat({
      url: 'https://hc-ping.com/test',
      timeoutMs: 1000,
      fetchImpl,
      logger: makeLogger()
    });

    await expect(heartbeat.ping()).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://hc-ping.com/test');
    expect(options.method).toBe('GET');
    expect(options.headers['User-Agent']).toContain('homeserver');
  });

  it('devuelve false y avisa si el endpoint responde error', async () => {
    const logger = makeLogger();
    const heartbeat = createHeartbeat({
      url: 'https://hc-ping.com/test',
      fetchImpl: jest.fn().mockResolvedValue({ ok: false, status: 503 }),
      logger
    });

    await expect(heartbeat.ping()).resolves.toBe(false);
    expect(logger.warn).toHaveBeenCalledWith('[HEARTBEAT] respuesta 503');
  });

  it('devuelve false y no propaga errores de red', async () => {
    const logger = makeLogger();
    const heartbeat = createHeartbeat({
      url: 'https://hc-ping.com/test',
      fetchImpl: jest.fn().mockRejectedValue(new Error('network down')),
      logger
    });

    await expect(heartbeat.ping()).resolves.toBe(false);
    expect(logger.warn).toHaveBeenCalledWith('[HEARTBEAT] network down');
  });

  it('no solapa pings si el anterior sigue en vuelo', async () => {
    let resolveFetch;
    const fetchImpl = jest.fn().mockReturnValue(
      new Promise(resolve => { resolveFetch = resolve; })
    );
    const heartbeat = createHeartbeat({
      url: 'https://hc-ping.com/test',
      fetchImpl,
      logger: makeLogger()
    });

    const first = heartbeat.ping();
    await expect(heartbeat.ping()).resolves.toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    resolveFetch({ ok: true, status: 200 });
    await expect(first).resolves.toBe(true);
  });

  it('programa el intervalo, hace el primer ping y se detiene', async () => {
    let scheduled;
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    const clearIntervalImpl = jest.fn();
    const heartbeat = createHeartbeat({
      url: 'https://hc-ping.com/test',
      intervalMs: 60_000,
      fetchImpl,
      logger: makeLogger(),
      setIntervalImpl: (fn, ms) => {
        scheduled = { fn, ms };
        return { unref: jest.fn() };
      },
      clearIntervalImpl
    });

    heartbeat.start();
    await new Promise(resolve => setImmediate(resolve));

    expect(scheduled.ms).toBe(60_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    scheduled.fn();
    await new Promise(resolve => setImmediate(resolve));
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    heartbeat.stop();
    expect(clearIntervalImpl).toHaveBeenCalledTimes(1);
  });
});
