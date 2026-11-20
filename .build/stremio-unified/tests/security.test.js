import { describe, it, expect } from '@jest/globals';
import { parseCookies, safeEqual, sanitizeOrigin, requestOrigin } from '../src/lib/security.js';

describe('parseCookies', () => {
  it('parsea varias cookies y decodifica valores', () => {
    const req = { headers: { cookie: 'a=1; configure_token=abc%20def; vacia=' } };
    expect(parseCookies(req)).toEqual({
      a: '1',
      configure_token: 'abc def',
      vacia: ''
    });
  });

  it('devuelve objeto vacío sin header', () => {
    expect(parseCookies({ headers: {} })).toEqual({});
    expect(parseCookies(null)).toEqual({});
  });
});

describe('safeEqual', () => {
  it('compara strings iguales y distintos sin lanzar', () => {
    expect(safeEqual('token', 'token')).toBe(true);
    expect(safeEqual('token', 'otro')).toBe(false);
    expect(safeEqual('token', 'token-largo')).toBe(false);
    expect(safeEqual(undefined, 'token')).toBe(false);
  });
});

describe('sanitizeOrigin', () => {
  it('acepta http/https y normaliza', () => {
    expect(sanitizeOrigin('http://192.168.1.10:3334/configure')).toBe('http://192.168.1.10:3334');
    expect(sanitizeOrigin('https://example.com/path')).toBe('https://example.com');
  });

  it('rechaza esquemas no web y valores inválidos', () => {
    expect(sanitizeOrigin('javascript:alert(1)')).toBe('');
    expect(sanitizeOrigin('file:///etc/passwd')).toBe('');
    expect(sanitizeOrigin('no es una url')).toBe('');
    expect(sanitizeOrigin(null)).toBe('');
  });
});

describe('requestOrigin', () => {
  it('construye el origen desde protocolo y Host', () => {
    const req = {
      protocol: 'http',
      get: name => (name === 'host' ? '192.168.1.10:3334' : '')
    };
    expect(requestOrigin(req)).toBe('http://192.168.1.10:3334');
  });

  it('devuelve vacío si falta Host', () => {
    expect(requestOrigin({ protocol: 'http', get: () => '' })).toBe('');
  });
});
