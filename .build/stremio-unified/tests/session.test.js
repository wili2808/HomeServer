import { describe, it, expect } from '@jest/globals';
import {
  SESSION_COOKIE,
  getSessionKey,
  getSessionTtlSeconds,
  createSessionToken,
  verifySessionToken,
  sessionCookieOptions,
  clearSessionCookieOptions
} from '../src/lib/session.js';

const KEY = 'unit-session-secret';
const TOKEN = 'configure-token-value';

describe('F18 — sesión firmada del panel', () => {
  it('prefiere SESSION_SECRET y si falta deriva la clave de CONFIGURE_TOKEN', () => {
    expect(getSessionKey({ SESSION_SECRET: 's', CONFIGURE_TOKEN: 't' })).toBe('s');
    const derived = getSessionKey({ CONFIGURE_TOKEN: 't' });
    expect(Buffer.isBuffer(derived)).toBe(true);
    expect(derived).toHaveLength(32);
    expect(getSessionKey({})).toBeNull();
  });

  it('limita el TTL entre 60 s y 24 h con default 2 h', () => {
    expect(getSessionTtlSeconds({})).toBe(7200);
    expect(getSessionTtlSeconds({ SESSION_TTL_SECONDS: '900' })).toBe(900);
    expect(getSessionTtlSeconds({ SESSION_TTL_SECONDS: '10' })).toBe(7200);
    expect(getSessionTtlSeconds({ SESSION_TTL_SECONDS: '999999' })).toBe(7200);
  });

  it('emite un token firmado sin incluir el token de configuración', () => {
    const created = createSessionToken({ key: KEY, ttlSeconds: 3600, now: 1_700_000_000_000 });
    expect(created.token.split('.')).toHaveLength(2);
    expect(created.token).not.toContain(TOKEN);
    expect(created.payload.sub).toBe('admin');
    expect(created.payload.exp - created.payload.iat).toBe(3600);
    expect(created.expiresAt).toBe(new Date(1_700_003_600_000).toISOString());

    const verified = verifySessionToken(created.token, { key: KEY, now: 1_700_000_100_000 });
    expect(verified.valid).toBe(true);
    expect(verified.payload).toEqual(created.payload);
  });

  it('rechaza tokens manipulados, malformados y con otra clave', () => {
    const { token } = createSessionToken({ key: KEY, now: 1_700_000_000_000 });
    const [payload, signature] = token.split('.');
    const tampered = `${payload}.${signature.slice(0, -1)}${signature.endsWith('A') ? 'B' : 'A'}`;

    expect(verifySessionToken(tampered, { key: KEY }).valid).toBe(false);
    expect(verifySessionToken(token, { key: 'otra-clave' }).valid).toBe(false);
    expect(verifySessionToken('no-es-un-token', { key: KEY }).valid).toBe(false);
    expect(verifySessionToken(`${payload}.`, { key: KEY }).valid).toBe(false);
    expect(verifySessionToken(token, { key: null }).valid).toBe(false);
  });

  it('rechaza sesiones vencidas', () => {
    const now = 1_700_000_000_000;
    const { token } = createSessionToken({ key: KEY, ttlSeconds: 60, now });
    expect(verifySessionToken(token, { key: KEY, now: now + 59_999 }).valid).toBe(true);
    const expired = verifySessionToken(token, { key: KEY, now: now + 60_000 });
    expect(expired.valid).toBe(false);
    expect(expired.reason).toBe('expired');
  });

  it('rechaza un iat emitido en el futuro más allá de la tolerancia', () => {
    const now = 1_700_000_000_000;
    const { token } = createSessionToken({ key: KEY, now: now + 120_000 });
    const result = verifySessionToken(token, { key: KEY, now });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('invalid_iat');
  });

  it('arma opciones de cookie HttpOnly SameSite=Lax y Secure según TLS', () => {
    const opts = sessionCookieOptions({ secure: true }, 1000);
    expect(opts).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
      maxAge: 1000
    });
    expect(sessionCookieOptions({ secure: false }, 1000).secure).toBe(false);
    expect(clearSessionCookieOptions({ secure: true })).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/'
    });
    expect(SESSION_COOKIE).toBe('configure_session');
  });
});
