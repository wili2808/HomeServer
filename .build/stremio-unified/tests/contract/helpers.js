import { jest } from '@jest/globals';

/**
 * Respuesta compatible con `fetch` (lo mínimo que consumen los módulos).
 * Evita agregar dependencias (nock/msw) para los tests de contrato.
 */
export function jsonResponse(body, { status = 200, headers = {} } = {}) {
  const headerMap = new Map(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)])
  );

  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: name => headerMap.get(String(name).toLowerCase()) ?? null
    },
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    body: { cancel: async () => {} }
  };
}

/** Instala `global.fetch` con la implementación dada y devuelve el mock. */
export function mockFetch(impl) {
  const fn = jest.fn(impl);
  global.fetch = fn;
  return fn;
}

/** URL de la llamada `n` a fetch (como string). */
export function callUrl(fetchMock, index = 0) {
  return String(fetchMock.mock.calls[index]?.[0] ?? '');
}

/** Body JSON de la llamada `n` a fetch. */
export function callBody(fetchMock, index = 0) {
  const init = fetchMock.mock.calls[index]?.[1];
  return init?.body ? JSON.parse(init.body) : undefined;
}

/** Cabeceras de la llamada `n` a fetch (objeto plano). */
export function callHeaders(fetchMock, index = 0) {
  const init = fetchMock.mock.calls[index]?.[1];
  return init?.headers || {};
}
