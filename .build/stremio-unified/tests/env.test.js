import { describe, it, expect, afterEach } from '@jest/globals';
import { intEnv, boolEnv } from '../src/lib/env.js';

const ORIGINAL = { ...process.env };

afterEach(() => {
  for (const key of ['TEST_INT', 'TEST_BOOL']) delete process.env[key];
  Object.assign(process.env, ORIGINAL);
});

describe('intEnv', () => {
  it('devuelve el fallback si la variable no existe o está vacía', () => {
    delete process.env.TEST_INT;
    expect(intEnv('TEST_INT', 42)).toBe(42);
    process.env.TEST_INT = '   ';
    expect(intEnv('TEST_INT', 42)).toBe(42);
  });

  it('no propaga NaN con valores no numéricos', () => {
    process.env.TEST_INT = 'abc';
    expect(intEnv('TEST_INT', 60)).toBe(60);
    process.env.TEST_INT = '12abc';
    expect(intEnv('TEST_INT', 60)).toBe(12);
  });

  it('respeta los límites min/max', () => {
    process.env.TEST_INT = '5';
    expect(intEnv('TEST_INT', 60, { min: 10 })).toBe(10);
    process.env.TEST_INT = '9999';
    expect(intEnv('TEST_INT', 60, { max: 100 })).toBe(100);
  });

  it('parsea valores válidos', () => {
    process.env.TEST_INT = '123';
    expect(intEnv('TEST_INT', 0)).toBe(123);
  });
});

describe('boolEnv', () => {
  it('acepta las formas habituales de true', () => {
    for (const value of ['1', 'true', 'TRUE', 'yes', 'on']) {
      process.env.TEST_BOOL = value;
      expect(boolEnv('TEST_BOOL')).toBe(true);
    }
  });

  it('trata cualquier otro valor como false y usa el fallback', () => {
    process.env.TEST_BOOL = '0';
    expect(boolEnv('TEST_BOOL', true)).toBe(false);
    delete process.env.TEST_BOOL;
    expect(boolEnv('TEST_BOOL', true)).toBe(true);
  });
});
