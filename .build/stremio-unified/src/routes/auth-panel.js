import { Router } from 'express';
import { parseCookies, safeEqual } from '../lib/security.js';
import {
  SESSION_COOKIE,
  clearSessionCookieOptions,
  createSessionToken,
  sessionCookieOptions,
  verifySessionToken
} from '../lib/session.js';

/**
 * Autenticación del panel de configuración (F18).
 *
 * `POST /api/auth/login` recibe `{ token }` en el body y lo canjea por una
 * cookie de sesión firmada (`configure_session`). Nunca se loguea el token.
 * El rate limit específico de login se monta en `app.js`.
 */

const router = Router();

router.post('/login', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const expected = String(process.env.CONFIGURE_TOKEN ?? '').trim();
  if (!expected) {
    return res.status(503).json({
      error: {
        code: 'auth_not_configured',
        message: 'CONFIGURE_TOKEN no está configurado; el panel está abierto en la LAN.'
      }
    });
  }

  const provided = typeof req.body?.token === 'string' ? req.body.token : '';
  if (!provided || !safeEqual(provided, expected)) {
    return res.status(401).json({
      error: {
        code: 'invalid_token',
        message: 'Token de configuración incorrecto.'
      }
    });
  }

  const created = createSessionToken();
  if (!created) {
    return res.status(503).json({
      error: {
        code: 'session_not_configured',
        message: 'No se pudo crear la sesión de configuración.'
      }
    });
  }

  res.cookie(SESSION_COOKIE, created.token, sessionCookieOptions(req, created.maxAgeMs));
  return res.json({ ok: true, expiresAt: created.expiresAt });
});

router.post('/logout', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.clearCookie(SESSION_COOKIE, clearSessionCookieOptions(req));
  res.json({ ok: true });
});

router.get('/session', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const expected = String(process.env.CONFIGURE_TOKEN ?? '').trim();
  if (!expected) {
    return res.json({ authenticated: true, authRequired: false });
  }

  const verified = verifySessionToken(parseCookies(req)[SESSION_COOKIE]);
  if (!verified.valid) {
    return res.status(401).json({
      error: {
        code: verified.reason === 'expired' ? 'session_expired' : 'unauthorized',
        message: verified.reason === 'expired'
          ? 'La sesión de configuración expiró.'
          : 'No hay una sesión de configuración válida.'
      }
    });
  }

  return res.json({
    authenticated: true,
    authRequired: true,
    expiresAt: verified.expiresAt
  });
});

export default router;
