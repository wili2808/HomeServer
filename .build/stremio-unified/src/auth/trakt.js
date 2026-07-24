import { Router } from 'express';
import crypto from 'crypto';
import { postgresPool } from '../db/postgres.js';
import { redisClient } from '../db/redis.js';
import { getCached } from '../middleware/cache.js';

const TRAKT_API = 'https://api.trakt.tv';
const TRAKT_CLIENT_ID = process.env.TRAKT_CLIENT_ID;
const TRAKT_CLIENT_SECRET = process.env.TRAKT_CLIENT_SECRET;
const SERVER_URL = process.env.SERVER_URL || `http://localhost:${parseInt(process.env.PORT || '3334', 10)}`;
const CALLBACK_URL = `${SERVER_URL}/auth/trakt/callback`;
const REDIRECT_URI = process.env.TRAKT_REDIRECT_URI || CALLBACK_URL;
const HAS_DB = !!process.env.DATABASE_URL;

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const router = Router();

function generateConfigId() {
  return crypto.randomBytes(16).toString('hex');
}

async function fetchTrakt(url, options = {}) {
  const res = await fetch(url, {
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
  const data = await fetchTrakt(`${TRAKT_API}/oauth/token`, {
    method: 'POST',
    body: JSON.stringify({
      refresh_token: refreshToken,
      client_id: clientId || TRAKT_CLIENT_ID,
      client_secret: clientSecret || TRAKT_CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
      grant_type: 'refresh_token'
    })
  });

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

router.get('/login', (req, res) => {
  const clientId = req.query.client_id || TRAKT_CLIENT_ID;
  if (!clientId) {
    return res.status(400).send('Missing TRAKT_CLIENT_ID');
  }

  const state = generateConfigId();
      const authUrl = `https://trakt.tv/oauth/authorize?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&state=${state}`;
  res.redirect(authUrl);
});

router.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!code) {
    return res.status(400).send('Missing authorization code');
  }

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

    const tokenBase64 = Buffer.from(JSON.stringify({
      ...data,
      username,
      expires_at: expiresAt,
      configId
    })).toString('base64');

    res.redirect(`${SERVER_URL}/configure#tokens=${encodeURIComponent(tokenBase64)}&username=${encodeURIComponent(username)}&configId=${configId}`);
  } catch (err) {
    res.send(`
      <html><body style="font-family:sans-serif;padding:40px;background:#1a1a1a;color:#e0e0e0">
        <h2>Error de autenticación</h2>
        <p>${err.message}</p>
        <p><a href="${SERVER_URL}/configure">Volver a configuración</a></p>
      </body></html>
    `);
  }
});

router.post('/refresh', async (req, res) => {
  const { refresh_token, client_id, client_secret } = req.body;
  if (!refresh_token) {
    return res.status(400).json({ error: 'Missing refresh_token' });
  }
  try {
    const tokens = await refreshTokenInDb(refresh_token, client_id, client_secret);
    res.json({ success: true, tokens });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/status', async (req, res) => {
  const { configId, access_token } = req.query;
  if (!configId && !access_token) return res.json({ authenticated: false });

  try {
    if (configId && HAS_DB) {
      const tokens = await getValidTokens(configId);
      return res.json({ authenticated: !!tokens, hasTokens: !!tokens, storage: 'db' });
    }

    // URL storage mode: verify access_token by fetching user profile
    if (access_token) {
      try {
        const userData = await getUserProfile(access_token, TRAKT_CLIENT_ID);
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

router.get('/setup', (req, res) => {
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

router.post('/exchange', async (req, res) => {
  const { code, client_id, client_secret } = req.body;
  if (!code) return res.status(400).json({ error: 'Missing code' });

  try {
    const data = await fetchTrakt(`${TRAKT_API}/oauth/token`, {
      method: 'POST',
      body: JSON.stringify({
        code,
        client_id: client_id || TRAKT_CLIENT_ID,
        client_secret: client_secret || TRAKT_CLIENT_SECRET,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code'
      })
    });

    const userData = await getUserProfile(data.access_token, client_id || TRAKT_CLIENT_ID);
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
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
