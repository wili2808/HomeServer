import { describe, it, expect } from '@jest/globals';
import '../tests/setup.js';
import { signAction, verifyAction, actionExpiry, isActionExpired, ACTION_TTL_SECONDS } from '../src/lib/actions.js';

const base = {
  configHash: 'abc123',
  action: 'watched',
  type: 'movie',
  imdbId: 'tt0111161',
  season: null,
  episode: null,
  rating: null,
  exp: 9999999999
};

describe('action signatures', () => {
  it('firma y verifica una acción', () => {
    const sig = signAction(base);
    expect(sig).toHaveLength(43); // sha256 base64url
    expect(verifyAction(base, sig)).toBe(true);
  });

  it('rechaza una firma alterada', () => {
    const sig = signAction(base);
    expect(verifyAction({ ...base, action: 'unwatched' }, sig)).toBe(false);
    expect(verifyAction({ ...base, imdbId: 'tt0000001' }, sig)).toBe(false);
    expect(verifyAction({ ...base, rating: 10 }, sig)).toBe(false);
  });

  it('rechaza firmas ausentes o vacías', () => {
    expect(verifyAction(base, undefined)).toBe(false);
    expect(verifyAction(base, '')).toBe(false);
  });

  it('maneja expiración', () => {
    expect(isActionExpired(actionExpiry(60))).toBe(false);
    expect(isActionExpired(1)).toBe(true);
    expect(isActionExpired('no-numero')).toBe(true);
  });

  it('usa una TTL larga por defecto para listas de Stremio abiertas', () => {
    // Stremio puede reutilizar una lista de streams mucho después de pedirla.
    expect(ACTION_TTL_SECONDS).toBeGreaterThanOrEqual(24 * 60 * 60);
    expect(isActionExpired(actionExpiry())).toBe(false);
  });
});
