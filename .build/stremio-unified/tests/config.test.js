import { describe, it, expect } from '@jest/globals';
import '../tests/setup.js';
import { parseConfig, hashConfig, publicBase, MAX_CONFIG_LENGTH } from '../src/config.js';

function toBase64Url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

describe('config', () => {
  it('decodifica base64url y valida el esquema', () => {
    const raw = toBase64Url({ access_token: 'tok', catalogs: ['trending_movies'], useComet: false });
    const { config, error } = parseConfig(raw);
    expect(error).toBeNull();
    expect(config.access_token).toBe('tok');
    expect(config.catalogs).toEqual(['trending_movies']);
    expect(config.useComet).toBe(false);
  });

  it('acepta JSON plano', () => {
    const raw = JSON.stringify({ tmdbKey: 'abc' });
    const { config, error } = parseConfig(raw);
    expect(error).toBeNull();
    expect(config.tmdbKey).toBe('abc');
  });

  it('rechaza configs inválidas o gigantes', () => {
    expect(parseConfig('no-es-base64!').error).toBe('invalid_config');
    expect(parseConfig('x'.repeat(MAX_CONFIG_LENGTH + 1)).error).toBe('config_too_large');
    expect(parseConfig('').error).toBe('missing_config');
  });

  it('descarta campos desconocidos y tipos inválidos', () => {
    const raw = toBase64Url({ access_token: 'tok', unknown: 'x', useComet: 'no' });
    const { config, error } = parseConfig(raw);
    expect(error).toBe('invalid_config_schema');
    expect(config).toEqual({});
  });

  it('genera un hash estable de 32 hex', () => {
    const a = hashConfig('abc');
    expect(a).toBe(hashConfig('abc'));
    expect(a).toHaveLength(32);
    expect(a).not.toBe(hashConfig('abd'));
  });

  it('publicBase prioriza PUBLIC_URL y cae al request', () => {
    const original = process.env.PUBLIC_URL;
    process.env.PUBLIC_URL = 'https://addon.example.com/';
    expect(publicBase()).toBe('https://addon.example.com');

    delete process.env.PUBLIC_URL;
    const req = { protocol: 'https', get: () => 'addon.local' };
    expect(publicBase(req)).toBe('https://addon.local');

    process.env.PUBLIC_URL = original;
  });
});
