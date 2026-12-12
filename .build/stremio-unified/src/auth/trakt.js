import { Router } from 'express';
import crypto from 'crypto';
import { postgresPool } from '../db/postgres.js';
import { getCached } from '../middleware/cache.js';
import { serverBase } from '../config.js';
import { parseCookies, safeEqual, sanitizeOrigin, requestOrigin } from '../lib/security.js';

const TRAKT_API = 'https://api.trakt.tv';
const TRAKT_CLIENT_ID = process.env.TRAKT_CLIENT_ID;
const TRAKT_CLIENT_SECRET = process.env.TRAKT_CLIENT_SECRET;
const SERVER_URL = serverBase();
const CALLBACK_URL = `${SERVER_URL}/auth/trakt/callback`;
const REDIRECT_URI = process.env.TRAKT_REDIRECT_URI || CALLBACK_URL;
const AUTHORIZE_URL = process.env.TRAKT_AUTHORIZE_URL || 'https://auth.trakt.tv/oauth/authorize';
const HAS_DB = !!process.env.DATABASE_URL;
const TRAKT_TIMEOUT_MS = 12_000;

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const router = Router();

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/** Escapa valores interpolados en HTML (evita XSS en páginas de error). */
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}

/**
 * Los endpoints que canjean/refrescan tokens sólo deben ser accesibles desde
 * la página de configuración. Si CONFIGURE_TOKEN está definido, se exige.
 */
function requireConfigureToken(req, res, next) {
  const expected = process.env.CONFIGURE_TOKEN;
  if (!expected) return next();
  // Header o cookie HttpOnly. Ya no se acepta `?token=`: quedaba en logs de
  // acceso y en el historial del navegador.
  const provided = req.get('x-configure-token') || parseCookies(req).configure_token;
  if (!safeEqual(provided, expected)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

// ─── Estado en memoria para los flujos OAuth ─────────────────────────
// PKCE: state -> code_verifier (10 min)
const pkceStore = new Map();
const PKCE_TTL = 10 * 60 * 1000;

// Device Code Flow: sessionId -> { deviceCode, clientId, expiresAt, interval }
const deviceSessions = new Map();
const DEVICE_SESSION_TTL = 30 * 60 * 1000;

function generateConfigId() {
  return crypto.randomBytes(16).toString('hex');
}

function base64Url(buffer) {
  return Buffer.from(buffer).toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function createPkcePair() {
  // 64 caracteres del set permitido (A-Z a-z 0-9 - _), dentro de 43-128.
  const verifier = base64Url(crypto.randomBytes(48));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function cleanupPkceStore() {
  const now = Date.now();
  for (const [key, value] of pkceStore) {
    if (now - value.createdAt > PKCE_TTL) pkceStore.delete(key);
  }
}

function cleanupDeviceSessions() {
  const now = Date.now();
  for (const [key, value] of deviceSessions) {
    if (now > value.expiresAt) deviceSessions.delete(key);
  }
}

async function storeTokensInDb(configId, username, data, expiresAt) {
  if (!HAS_DB) return;
  try {
    await postgresPool.query(
      `INSERT INTO trakt_tokens (config_id, user_id, access_token, refresh_token, expires_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         config_id = $1, access_token = $3, refresh_token = $4, expires_at = $5, updated_at = NOW()`,
      [configId, username, data.access_token, data.refresh_token, expiresAt]
    );
  } catch (err) {
    console.error('[DB] Failed to store tokens:', err.message);
  }
}

async function finishLogin(data) {
  const userData = await getUserProfile(data.access_token, TRAKT_CLIENT_ID);
  const username = userData.user?.username || 'TraktUser';
  const configId = generateConfigId();
  const expiresAt = Date.now() + (data.expires_in * 1000);
  await storeTokensInDb(configId, username, data, expiresAt);
  return { username, configId, expiresAt };
}

// ─── Preflight del authorize de Trakt ──────────────────────────────────
// Evita que el usuario vea la página críptica de Trakt cuando el Client ID
// no existe o la redirect URI no cumple las reglas de Trakt.
const PREFLIGHT_TTL = 60 * 1000;
let preflightCache = { at: 0, key: '', result: null };

async function checkAuthorize(clientId, redirectUri) {
  const cacheKey = `${clientId}|${redirectUri}`;
  const now = Date.now();
  if (preflightCache.result && preflightCache.key === cacheKey && now - preflightCache.at < PREFLIGHT_TTL) {
    return preflightCache.result;
  }

  let result = { ok: true };

  // 1) Regla local de Trakt: HTTPS o loopback. Un redirect HTTP a una IP de
  //    LAN (ej. http://192.168.100.13:3334/...) siempre será rechazado.
  try {
    const parsed = new URL(redirectUri);
    const loopbackHosts = ['localhost', '127.0.0.1', '::1', '[::1]'];
    if (parsed.protocol !== 'https:' && !loopbackHosts.includes(parsed.hostname)) {
      result = {
        ok: false,
        code: 'https_required',
        message: 'Trakt solo acepta redirects HTTPS o loopback (http://localhost / http://127.0.0.1). '
          + `La redirect configurada es ${redirectUri}.`
      };
      preflightCache = { at: now, key: cacheKey, result };
      return result;
    }
  } catch {
    // URL malformada: que Trakt devuelva el error real.
  }

  // 2) Comprobación definitiva del Client ID contra el flujo de dispositivo.
  //    /oauth/device/code sí valida el cliente y devuelve
  //    {"error":"invalid_client","error_description":"client not found"}
  //    cuando la app no existe. Es la única validación fiable: ni el
  //    authorize ni /oauth/token validan el client_id antes del code.
  try {
    const res = await fetch(`${TRAKT_API}/oauth/device/code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': CHROME_UA
      },
      body: JSON.stringify({ client_id: clientId }),
      signal: AbortSignal.timeout(10000)
    });
    const raw = await res.text();
    let json = null;
    try { json = JSON.parse(raw); } catch { }

    if (json && json.error === 'invalid_client') {
      result = {
        ok: false,
        code: 'invalid_client',
        message: 'Trakt no reconoce este Client ID ("client not found"). '
          + 'La app fue eliminada o el valor copiado no es el actual.'
      };
    }
  } catch {
    // Un fallo de red no debe bloquear el login.
  }

  preflightCache = { at: now, key: cacheKey, result };
  return result;
}

function renderAuthError(check, clientId) {
  const masked = clientId
    ? `${clientId.slice(0, 8)}…${clientId.slice(-4)}`
    : '(vacío)';
  const redirect = REDIRECT_URI;
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Trakt OAuth - Error de configuración</title>
<style>
  body{font-family:system-ui,Segoe UI,sans-serif;background:#0d0d0f;color:#e8e8ed;margin:0;padding:40px;line-height:1.6}
  .box{max-width:760px;margin:0 auto;background:#141418;border:1px solid #2a2a32;border-radius:14px;padding:28px}
  h1{margin:0 0 8px;font-size:22px;color:#f06f6f}
  code{background:#0d0d0f;border:1px solid #2a2a32;border-radius:6px;padding:2px 6px;font-family:Consolas,monospace;font-size:13px}
  pre{background:#0d0d0f;border:1px solid #2a2a32;border-radius:8px;padding:14px;overflow:auto;font-size:13px}
  ol{padding-left:20px} li{margin:6px 0}
  a{color:#4bc0c0}
  .tag{display:inline-block;background:rgba(232,93,93,.12);color:#f06f6f;border-radius:6px;padding:2px 8px;font-size:12px;font-weight:600}
  .ok{color:#7ad17a}
</style></head><body><div class="box">
  <p class="tag">${escapeHtml(check.code)}</p>
  <h1>Trakt rechazó la autenticación</h1>
  <p>${escapeHtml(check.message)}</p>
  <p>Client ID en uso: <code>${escapeHtml(masked)}</code></p>
  <p>Redirect URI que envía este servidor: <code>${escapeHtml(redirect)}</code></p>
  <hr style="border:none;border-top:1px solid #2a2a32;margin:22px 0">
  <h2 style="font-size:17px">Cómo arreglarlo</h2>
  <ol>
    <li>Abrí <a href="https://app.trakt.tv/settings/apps/api" target="_blank" rel="noopener">app.trakt.tv/settings/apps/api</a> e iniciá sesión.</li>
    <li>Si te lo pide, conectá tu cuenta de <b>GitHub</b> desde el panel de desarrollador. Trakt ya no pide VIP: la verificación con GitHub es el único requisito para crear apps.</li>
    <li>Creá una app nueva (<b>New API App</b>). Alcanza con una app de <b>Development</b>.</li>
    <li>Copiá el <b>Client ID</b>. Para el flujo por código de dispositivo <b>no necesitás Client Secret ni redirect URI</b>.</li>
    <li>Actualizá <code>.env.unified</code>:
      <pre>TRAKT_CLIENT_ID=&lt;nuevo&gt;
TRAKT_CLIENT_SECRET=</pre>
      (Si la app te muestra un Secret y lo querés usar, pegalo; si no, dejalo vacío.)
    </li>
    <li>Reiniciá el addon y volvé a intentar.</li>
  </ol>
  <p style="color:#9898a8;font-size:13px">El flujo por código de dispositivo te muestra un código corto para ingresar en <a href="https://trakt.tv/activate" target="_blank" rel="noopener">trakt.tv/activate</a>. Es el recomendado por Trakt para TVs y no depende de redirect URIs.</p>
  <p><a href="/configure">← Volver a configuración</a> &nbsp;·&nbsp; <a href="/auth/trakt/login?force=1">Reintentar con navegador</a> &nbsp;·&nbsp; <a href="/auth/trakt/diagnose" target="_blank">Ver diagnóstico JSON</a></p>
</div></body></html>`;
}

async function fetchTrakt(url, options = {}) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TRAKT_TIMEOUT_MS),
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'User-Agent': CHROME_UA,
      ...options.headers
    }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Trakt API ${res.status}: ${text.substring(0, 200)}`);
  }
  return res.json();
}

async function getUserProfile(accessToken, clientId) {
  return fetchTrakt(`${TRAKT_API}/users/settings`, {
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'trakt-api-version': '2',
      'trakt-api-key': clientId || TRAKT_CLIENT_ID
    }
  });
}

export async function refreshTokenInDb(refreshToken, clientId, clientSecret) {
  const baseBody = {
    refresh_token: refreshToken,
    client_id: clientId || TRAKT_CLIENT_ID,
    grant_type: 'refresh_token'
  };
  const secret = clientSecret || TRAKT_CLIENT_SECRET;
  if (secret) baseBody.client_secret = secret;

  let data;
  try {
    data = await fetchTrakt(`${TRAKT_API}/oauth/token`, {
      method: 'POST',
      body: JSON.stringify({ ...baseBody, redirect_uri: REDIRECT_URI })
    });
  } catch (err) {
    // Los tokens del Device Code Flow no tienen una redirect URI asociada.
    // Si Trakt la rechaza, reintentamos sin ella.
    if (/redirect_uri/i.test(err.message)) {
      data = await fetchTrakt(`${TRAKT_API}/oauth/token`, {
        method: 'POST',
        body: JSON.stringify(baseBody)
      });
    } else {
      throw err;
    }
  }

  const userData = await getUserProfile(data.access_token, clientId);
  const username = userData.user?.username || 'unknown';

  const expiresAt = Date.now() + (data.expires_in * 1000);

  if (HAS_DB) {
    try {
      await postgresPool.query(
        `INSERT INTO trakt_tokens (user_id, access_token, refresh_token, expires_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           access_token = $2, refresh_token = $3, expires_at = $4, updated_at = NOW()`,
        [username, data.access_token, data.refresh_token, expiresAt]
      );
    } catch (err) {
      console.error('[DB] Failed to store tokens:', err.message);
    }
  }

  return { ...data, username, expires_at: expiresAt };
}

export async function getValidTokens(configId) {
  if (!HAS_DB) return null;

  const row = await getCached(
    `tokens:${configId}`,
    60,
    async () => {
      const result = await postgresPool.query(
        'SELECT access_token, refresh_token, expires_at, user_id FROM trakt_tokens WHERE config_id = $1',
        [configId]
      );
      return result.rows[0] || null;
    },
    { useMemory: true, useRedis: !!process.env.REDIS_URL }
  );

  if (!row) return null;

  if (row.expires_at && Date.now() >= row.expires_at) {
    try {
      const refreshed = await refreshTokenInDb(row.refresh_token, TRAKT_CLIENT_ID, TRAKT_CLIENT_SECRET);
      return refreshed;
    } catch {
      return null;
    }
  }

  return row;
}

router.get('/login', async (req, res) => {
  // El client_id es siempre el del servidor: aceptar uno arbitrario por query
  // permitía iniciar un OAuth con otra app y confundir el callback.
  const clientId = TRAKT_CLIENT_ID;
  if (!clientId) {
    return res.status(400).send('Missing TRAKT_CLIENT_ID');
  }

  if (req.query.force !== '1') {
    const check = await checkAuthorize(clientId, REDIRECT_URI);
    if (!check.ok) {
      return res.status(400).send(renderAuthError(check, clientId));
    }
  }

  cleanupPkceStore();
  const state = generateConfigId();
  const { verifier, challenge } = createPkcePair();
  // El nonce permite al opener validar el mensaje; el origen se usa como
  // `targetOrigin` concreto al devolver el token por postMessage.
  const nonce = typeof req.query.nonce === 'string' ? req.query.nonce.slice(0, 128) : '';
  const openerOrigin = requestOrigin(req);
  pkceStore.set(state, { verifier, createdAt: Date.now(), openerOrigin, nonce });

  const authUrl = `${AUTHORIZE_URL}?response_type=code`
    + `&client_id=${encodeURIComponent(clientId)}`
    + `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`
    + `&state=${state}`
    + `&code_challenge=${challenge}`
    + `&code_challenge_method=S256`;
  res.redirect(authUrl);
});

router.get('/diagnose', requireConfigureToken, async (req, res) => {
  const clientId = TRAKT_CLIENT_ID;
  if (!clientId) {
    return res.status(400).json({ ok: false, error: 'Missing TRAKT_CLIENT_ID' });
  }
  const check = await checkAuthorize(clientId, REDIRECT_URI);
  res.json({
    ...check,
    redirectUri: REDIRECT_URI,
    serverUrl: SERVER_URL,
    clientIdPrefix: clientId.slice(0, 8),
    clientIdSuffix: clientId.slice(-4),
    clientIdLength: clientId.length,
    hasSecret: !!TRAKT_CLIENT_SECRET
  });
});

router.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!code) {
    return res.status(400).send('Missing authorization code');
  }

  try {
    const pkce = state ? pkceStore.get(state) : null;
    if (state) pkceStore.delete(state);

    const tokenBody = {
      code,
      client_id: TRAKT_CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      grant_type: 'authorization_code'
    };
    if (TRAKT_CLIENT_SECRET) tokenBody.client_secret = TRAKT_CLIENT_SECRET;
    if (pkce?.verifier) tokenBody.code_verifier = pkce.verifier;

    const data = await fetchTrakt(`${TRAKT_API}/oauth/token`, {
      method: 'POST',
      body: JSON.stringify(tokenBody)
    });

    const { username, configId, expiresAt } = await finishLogin(data);

    const tokenBase64 = Buffer.from(JSON.stringify({
      ...data,
      username,
      expires_at: expiresAt,
      configId
    })).toString('base64');

    // El hash transporta el token (igual que antes), pero también el origen y
    // el nonce para que /configure pueda responder con un `targetOrigin`
    // concreto en lugar de `'*'`.
    const hash = new URLSearchParams({
      tokens: tokenBase64,
      username,
      configId
    });
    const openerOrigin = sanitizeOrigin(pkce?.openerOrigin);
    if (openerOrigin) hash.set('openerOrigin', openerOrigin);
    if (pkce?.nonce) hash.set('nonce', pkce.nonce);

    res.redirect(`${SERVER_URL}/configure#${hash.toString()}`);
  } catch (err) {
    res.send(`
      <html><body style="font-family:sans-serif;padding:40px;background:#1a1a1a;color:#e0e0e0">
        <h2>Error de autenticación</h2>
        <p>${escapeHtml(err.message)}</p>
        <p><a href="${escapeHtml(SERVER_URL)}/configure">Volver a configuración</a></p>
      </body></html>
    `);
  }
});

// ─── Device Code Flow (recomendado para TVs) ─────────────────────────
// No necesita redirect URI ni Client Secret. El usuario ingresa un código
// corto en trakt.tv/activate y el addon hace polling hasta recibir el token.

router.post('/device/start', async (req, res) => {
  if (!TRAKT_CLIENT_ID) {
    return res.status(400).json({ error: 'Falta TRAKT_CLIENT_ID en .env.unified' });
  }

  cleanupDeviceSessions();

  try {
    const r = await fetch(`${TRAKT_API}/oauth/device/code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': CHROME_UA,
        'trakt-api-version': '2',
        'trakt-api-key': TRAKT_CLIENT_ID
      },
      body: JSON.stringify({ client_id: TRAKT_CLIENT_ID }),
      signal: AbortSignal.timeout(15000)
    });

    const raw = await r.text();
    let data = null;
    try { data = JSON.parse(raw); } catch { }

    if (!r.ok || !data?.device_code) {
      const desc = data?.error_description || data?.error || raw.slice(0, 200) || `HTTP ${r.status}`;
      const invalid = data?.error === 'invalid_client' || /client not found/i.test(desc);
      return res.status(invalid ? 400 : 502).json({
        error: invalid
          ? 'Trakt no reconoce el Client ID ("client not found"). Creá la app en https://app.trakt.tv/settings/apps/api'
          : `Trakt rechazó la solicitud: ${desc}`
      });
    }

    const sessionId = generateConfigId();
    const now = Date.now();
    deviceSessions.set(sessionId, {
      deviceCode: data.device_code,
      clientId: TRAKT_CLIENT_ID,
      createdAt: now,
      expiresAt: now + Math.min((data.expires_in || 600) * 1000, DEVICE_SESSION_TTL),
      interval: data.interval || 5
    });

    res.json({
      sessionId,
      userCode: data.user_code,
      verificationUrl: data.verification_url || 'https://trakt.tv/activate',
      expiresIn: data.expires_in || 600,
      interval: data.interval || 5
    });
  } catch (err) {
    res.status(502).json({ error: `No se pudo contactar a Trakt: ${err.message}` });
  }
});

router.get('/device/poll', async (req, res) => {
  const sessionId = String(req.query.session || '');
  const session = deviceSessions.get(sessionId);

  if (!session) {
    return res.json({ status: 'expired', message: 'La sesión expiró. Generá un código nuevo.' });
  }
  if (Date.now() > session.expiresAt) {
    deviceSessions.delete(sessionId);
    return res.json({ status: 'expired', message: 'El código expiró. Generá uno nuevo.' });
  }

  const tokenBody = { code: session.deviceCode, client_id: session.clientId };
  if (TRAKT_CLIENT_SECRET) tokenBody.client_secret = TRAKT_CLIENT_SECRET;

  try {
    const r = await fetch(`${TRAKT_API}/oauth/device/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': CHROME_UA,
        'trakt-api-version': '2',
        'trakt-api-key': session.clientId
      },
      body: JSON.stringify(tokenBody),
      signal: AbortSignal.timeout(15000)
    });

    const raw = await r.text();
    let data = null;
    try { data = JSON.parse(raw); } catch { }

    if (r.ok && data?.access_token) {
      deviceSessions.delete(sessionId);
      const { username, configId, expiresAt } = await finishLogin(data);
      return res.json({
        status: 'ok',
        access_token: data.access_token,
        username,
        configId,
        expires_in: data.expires_in,
        expires_at: expiresAt
      });
    }

    const errCode = String(data?.error || '');
    const desc = String(data?.error_description || '');

    if (errCode === 'invalid_client' || /client not found/i.test(desc)) {
      deviceSessions.delete(sessionId);
      return res.json({ status: 'error', message: 'Trakt no reconoce el Client ID. Revisá la app.' });
    }
    if (errCode === 'access_denied' || r.status === 418) {
      deviceSessions.delete(sessionId);
      return res.json({ status: 'denied', message: 'Cancelaste la autorización en Trakt.' });
    }
    if (errCode === 'expired_token' || r.status === 410 || r.status === 404) {
      deviceSessions.delete(sessionId);
      return res.json({ status: 'expired', message: 'El código expiró o no es válido. Generá uno nuevo.' });
    }
    if (errCode === 'slow_down' || r.status === 429) {
      session.interval = Math.max(5, Math.round(session.interval * 1.5));
      return res.json({ status: 'pending', interval: session.interval });
    }
    if (r.status === 409) {
      deviceSessions.delete(sessionId);
      return res.json({ status: 'expired', message: 'El código ya fue usado. Generá uno nuevo.' });
    }

    // 400 / authorization_pending / sin cuerpo: seguir esperando.
    return res.json({ status: 'pending', interval: session.interval });
  } catch {
    // Error de red transitorio: seguir esperando.
    return res.json({ status: 'pending', interval: session.interval });
  }
});

router.post('/refresh', requireConfigureToken, async (req, res) => {
  const { refresh_token } = req.body;
  if (!refresh_token) {
    return res.status(400).json({ error: 'Missing refresh_token' });
  }
  try {
    // Las credenciales de la app son las del servidor: no se aceptan
    // client_id/client_secret desde el body.
    const tokens = await refreshTokenInDb(refresh_token, TRAKT_CLIENT_ID, TRAKT_CLIENT_SECRET);
    res.json({ success: true, tokens });
  } catch (err) {
    console.error(`[TRAKT] refresh failed: ${err.message}`);
    res.status(502).json({ success: false, error: 'Token refresh failed' });
  }
});

router.get('/status', async (req, res) => {
  const { configId } = req.query;
  // El token va en cabecera (Authorization o X-Trakt-Token), nunca en la query:
  // los query strings terminan en logs de acceso y proxies.
  const auth = req.get('authorization') || '';
  const accessToken = auth.toLowerCase().startsWith('bearer ')
    ? auth.slice(7).trim()
    : (req.get('x-trakt-token') || '');
  if (!configId && !accessToken) return res.json({ authenticated: false });

  try {
    if (configId && HAS_DB) {
      const tokens = await getValidTokens(configId);
      return res.json({ authenticated: !!tokens, hasTokens: !!tokens, storage: 'db' });
    }

    // URL storage mode: verify access_token by fetching user profile
    if (accessToken) {
      try {
        const userData = await getUserProfile(accessToken, TRAKT_CLIENT_ID);
        const username = userData.user?.username || null;
        return res.json({ authenticated: true, username, storage: 'url' });
      } catch {
        return res.json({ authenticated: false, storage: 'url', error: 'Token invalid or expired' });
      }
    }

    res.json({ authenticated: false, storage: 'none' });
  } catch {
    res.json({ authenticated: false });
  }
});

router.get('/setup', requireConfigureToken, (req, res) => {
  const authUrl = `https://trakt.tv/oauth/authorize?response_type=code&client_id=${TRAKT_CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`;
  res.send(`
    <html><body style="font-family:sans-serif;padding:40px;background:#1a1a1a;color:#e0e0e0">
      <h2>Autenticación con Trakt</h2>
      <ol>
        <li><a href="${authUrl}" target="_blank" style="color:#4ea8de">Autorizar en Trakt</a></li>
        <li>Copia el código que Trakt te muestra</li>
        <li>Pégalo abajo y haz clic en Intercambiar</li>
      </ol>
      <form id="form">
        <input type="text" id="code" placeholder="Código de Trakt" style="width:100%;padding:8px;margin:8px 0;background:#333;color:#fff;border:1px solid #555;border-radius:4px">
        <button type="submit" style="padding:8px 16px;background:#4ea8de;color:#000;border:none;border-radius:4px;cursor:pointer">Intercambiar</button>
      </form>
      <pre id="result" style="background:#333;padding:12px;margin-top:16px;border-radius:4px;overflow:auto"></pre>
      <script>
        document.getElementById('form').onsubmit = async (e) => {
          e.preventDefault();
          const code = document.getElementById('code').value;
          const res = await fetch('/auth/trakt/exchange', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ code })
          });
          const data = await res.json();
          document.getElementById('result').textContent = JSON.stringify(data, null, 2);
        };
      </script>
    </body></html>
  `);
});

router.post('/exchange', requireConfigureToken, async (req, res) => {
  const { code } = req.body;
  if (!code) return res.status(400).json({ error: 'Missing code' });

  try {
    const data = await fetchTrakt(`${TRAKT_API}/oauth/token`, {
      method: 'POST',
      body: JSON.stringify({
        code,
        client_id: TRAKT_CLIENT_ID,
        client_secret: TRAKT_CLIENT_SECRET,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code'
      })
    });

    const userData = await getUserProfile(data.access_token, TRAKT_CLIENT_ID);
    const username = userData.user?.username || 'TraktUser';
    const configId = generateConfigId();
    const expiresAt = Date.now() + (data.expires_in * 1000);

    if (HAS_DB) {
      try {
        await postgresPool.query(
          `INSERT INTO trakt_tokens (config_id, user_id, access_token, refresh_token, expires_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             config_id = $1, access_token = $3, refresh_token = $4, expires_at = $5, updated_at = NOW()`,
          [configId, username, data.access_token, data.refresh_token, expiresAt]
        );
      } catch (err) {
        console.error('[DB] Failed to store tokens:', err.message);
      }
    }

    res.json({
      success: true,
      configId,
      username,
      tokens: { ...data, expires_at: expiresAt },
      storage: HAS_DB ? 'db' : 'url'
    });
  } catch (err) {
    console.error(`[TRAKT] exchange failed: ${err.message}`);
    res.status(502).json({ success: false, error: 'Token exchange failed' });
  }
});

export default router;
