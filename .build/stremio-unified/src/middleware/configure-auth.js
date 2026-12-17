import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCookies, requestOrigin, safeEqual, sanitizeOrigin } from '../lib/security.js';
import {
  SESSION_COOKIE,
  createSessionToken,
  sessionCookieOptions,
  verifySessionToken
} from '../lib/session.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOGIN_PAGE = join(__dirname, '..', '..', 'public', 'login.html');
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function requestPathname(req) {
  return String(req.originalUrl || req.url || '').split('?')[0];
}

function isApiRequest(req) {
  const path = requestPathname(req);
  return path.startsWith('/api/') || path.startsWith('/auth/');
}

function sendLoginPage(req, res) {
  res.status(401);
  res.set('Cache-Control', 'no-store');
  return res.sendFile(LOGIN_PAGE);
}

function unauthorizedJson(res, reason) {
  const expired = reason === 'expired';
  return res.status(401).json({
    error: {
      code: expired ? 'session_expired' : 'unauthorized',
      message: expired
        ? 'La sesión de configuración expiró. Iniciá sesión nuevamente.'
        : 'Autenticación requerida para el panel de configuración.'
    }
  });
}

/**
 * Protege el panel (`/configure`, `/`, `/index.html`), `/api/config`,
 * `/api/server-info` y los endpoints de auth Trakt cuando `CONFIGURE_TOKEN`
 * está definido.
 *
 * Acepta:
 *  - cookie de sesión firmada (`configure_session`),
 *  - header `X-Configure-Token` (scripts/runbooks),
 *  - `?token=` sólo en `GET /configure` como bootstrap: lo canjea por cookie
 *    de sesión y redirige sin el token en la URL.
 *
 * Sin `CONFIGURE_TOKEN` el panel queda abierto (modo LAN/desarrollo).
 */
export function requireConfigureAccess(req, res, next) {
  const expected = String(process.env.CONFIGURE_TOKEN ?? '').trim();
  if (!expected) return next();

  const cookies = parseCookies(req);
  const session = verifySessionToken(cookies[SESSION_COOKIE]);
  if (session.valid) {
    // Renovación deslizante: si queda menos de la mitad de la vida original
    // del token, se re-emite una cookie nueva.
    const lifetimeMs = (session.payload.exp - session.payload.iat) * 1000;
    if (lifetimeMs > 0 && session.remainingMs < lifetimeMs / 2) {
      const renewed = createSessionToken();
      if (renewed) res.cookie(SESSION_COOKIE, renewed.token, sessionCookieOptions(req, renewed.maxAgeMs));
    }
    return next();
  }

  const headerToken = req.get('x-configure-token');
  if (headerToken && safeEqual(headerToken, expected)) return next();

  const pathname = requestPathname(req);
  const queryToken = typeof req.query?.token === 'string' ? req.query.token : '';
  const isBootstrap = req.method === 'GET' && pathname === '/configure' && queryToken;
  if (isBootstrap && safeEqual(queryToken, expected)) {
    const created = createSessionToken();
    if (created) res.cookie(SESSION_COOKIE, created.token, sessionCookieOptions(req, created.maxAgeMs));
    const url = new URL(req.originalUrl, 'http://local');
    url.searchParams.delete('token');
    return res.redirect(url.pathname + (url.search || ''));
  }

  if (isApiRequest(req)) return unauthorizedJson(res, session.reason);
  return sendLoginPage(req, res);
}

/**
 * Rechaza mutaciones con `Origin` de otro sitio (CSRF). Los clientes sin
 * `Origin` (curl, tests, scripts con header) siguen pasando; la cookie de
 * sesión es SameSite=Lax y las rutas de API no habilitan CORS cross-origin.
 */
export function requireSameOrigin(req, res, next) {
  if (!MUTATING_METHODS.has(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next();

  const expected = requestOrigin(req);
  const provided = sanitizeOrigin(origin);
  if (expected && provided && provided === expected) return next();

  return res.status(403).json({
    error: {
      code: 'invalid_origin',
      message: 'Origen no permitido para operaciones de configuración.'
    }
  });
}
