import { Router } from 'express';
import { getCached, invalidateCache } from '../middleware/cache.js';
import { clearWatchedCache } from '../api/trakt.js';
import { hashConfig, hashToken } from '../config.js';
import { signAction, verifyAction, actionExpiry, isActionExpired } from '../lib/actions.js';
import { resolveRequestConfig, configErrorStatus } from '../lib/config-resolver.js';

const router = Router();

const TRAKT_API = 'https://api.trakt.tv';
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const SILENT_VIDEO = 'https://cdn.jsdelivr.net/gh/ericvlog/material@main/stream1.mp4';
const TRAKT_TIMEOUT_MS = 10_000;

// Ventana anti-duplicado para las acciones.
// La app de PC de Stremio abre la URL de la acción con libmpv y hace varias
// peticiones seguidas (3 GET idénticos por clic); sin esto, un solo clic podía
// registrar la misma película/episodio varias veces en Trakt.
const ACTION_DEDUPE_MS = (() => {
  const raw = parseInt(process.env.ACTION_DEDUPE_MS || '', 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 10_000;
})();
const MAX_TRACKED_ACTIONS = 5000;
/** @type {Map<string, number>} acción -> timestamp del último procesamiento */
const recentActions = new Map();

// Puntuar con `autoMarkPlayed` agrega un play. Si el usuario cambia la
// puntuación varias veces, no queremos un play por cada cambio.
const AUTOMARK_WINDOW_MS = 5 * 60 * 1000;
/** @type {Map<string, number>} ítem -> último auto-marcado como visto */
const autoMarked = new Map();

// El ítem va primero para poder limpiar "otras acciones" del mismo contenido
// (marcar visto -> desmarcar enseguida debe funcionar).
function actionKey({ configHash, action, type, imdbId, season, episode, rating }) {
  return [configHash, type, imdbId, season ?? '', episode ?? '', action, rating ?? ''].join('|');
}

function actionPrefix({ configHash, type, imdbId, season, episode }) {
  return [configHash, type, imdbId, season ?? '', episode ?? '', ''].join('|');
}

/**
 * Devuelve true si la acción ya se procesó dentro de la ventana. Si no, la
 * registra para bloquear duplicados concurrentes.
 */
function isDuplicateAction(key) {
  const now = Date.now();
  if (ACTION_DEDUPE_MS > 0) {
    const last = recentActions.get(key);
    if (last !== undefined && now - last < ACTION_DEDUPE_MS) return true;
  }
  recentActions.delete(key);
  recentActions.set(key, now);
  if (recentActions.size > MAX_TRACKED_ACTIONS) {
    const oldest = recentActions.keys().next().value;
    if (oldest !== undefined) recentActions.delete(oldest);
  }
  return false;
}

function forgetAction(key) {
  recentActions.delete(key);
}

/**
 * Al completar una acción, libera las demás acciones del mismo ítem para que
 * marcar y desmarcar seguido no quede bloqueado por la ventana anti-duplicado.
 */
function forgetOtherActions(prefix, keepKey) {
  for (const key of recentActions.keys()) {
    if (key.startsWith(prefix) && key !== keepKey) recentActions.delete(key);
  }
}

/** Solo para tests. */
export function resetActionDedupe() {
  recentActions.clear();
  autoMarked.clear();
}

const STREAM_TYPES = {
  watched:           { icon: '✅', label: 'Marcar como Visto', desc: 'Marcar como visto en Trakt' },
  unwatched:         { icon: '❌', label: 'Marcar como No Visto', desc: 'Quitar estado de visto en Trakt' },
  season_watched:    { icon: '📅', label: 'Marcar Temp. Vista', desc: 'Marcar temporada completa como vista' },
  series_watched:    { icon: '📺', label: 'Marcar Serie Vista', desc: 'Marcar serie completa como vista' },
  rating:            { icon: '⭐', label: 'Puntuar', desc: 'Puntuar este contenido' },
  current_rating:    { icon: '⭐', label: 'Puntuación Actual', desc: 'Tu puntuación actual de este contenido' },
  remove_rating:     { icon: '🗑️', label: 'Eliminar Puntuación', desc: 'Eliminar tu puntuación' },
  add_watchlist:     { icon: '📥', label: 'Agregar a Lista', desc: 'Agregar a lista de seguimiento' },
  remove_watchlist:  { icon: '📤', label: 'Quitar de Lista', desc: 'Quitar de lista de seguimiento' }
};

const DEFAULT_ORDER = [
  'watched', 'season_watched', 'series_watched', 'unwatched',
  'current_rating', 'remove_rating', 'rating',
  'add_watchlist', 'remove_watchlist'
];

async function fetchUserRatings(token, clientId) {
  const cacheKey = `ratings_${hashToken(token)}`;
  return getCached(cacheKey, 5 * 60, async () => {
    const headers = authHeaders(token, clientId);
    const ratings = { movies: {}, episodes: {} };

    const [movieRes, showRes, epRes] = await Promise.all([
      fetch(`${TRAKT_API}/sync/ratings/movies?limit=1000`, { headers, signal: AbortSignal.timeout(TRAKT_TIMEOUT_MS) }),
      fetch(`${TRAKT_API}/sync/ratings/shows?limit=1000`, { headers, signal: AbortSignal.timeout(TRAKT_TIMEOUT_MS) }),
      fetch(`${TRAKT_API}/sync/ratings/episodes?limit=1000`, { headers, signal: AbortSignal.timeout(TRAKT_TIMEOUT_MS) })
    ]);

    if (movieRes.ok) {
      const data = await movieRes.json();
      for (const item of data) {
        if (item.movie?.ids?.imdb) ratings.movies[item.movie.ids.imdb] = item.rating;
      }
    }
    if (showRes.ok) {
      const data = await showRes.json();
      for (const item of data) {
        if (item.show?.ids?.imdb) ratings.movies[item.show.ids.imdb] = item.rating;
      }
    }
    if (epRes.ok) {
      const data = await epRes.json();
      for (const item of data) {
        const showImdb = item.show?.ids?.imdb;
        if (showImdb && item.episode) {
          ratings.episodes[`${showImdb}:${item.episode.season}:${item.episode.number}`] = item.rating;
        }
      }
    }

    return ratings;
  });
}

function authHeaders(token, clientId) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    'trakt-api-version': '2',
    'trakt-api-key': clientId,
    'User-Agent': CHROME_UA,
    Accept: 'application/json'
  };
}

async function callTrakt(method, path, body, token, clientId) {
  const opts = {
    method,
    headers: authHeaders(token, clientId),
    signal: AbortSignal.timeout(TRAKT_TIMEOUT_MS)
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`${TRAKT_API}${path}`, opts);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Trakt ${method} ${path} -> ${res.status}: ${text.substring(0, 200)}`);
  }
  if (res.status === 204) return { success: true };
  const data = await res.json();

  // Trakt responde 2xx incluso cuando no encontró el ítem (lo informa en
  // `not_found`) o cuando no agregó nada. Sin este log es imposible distinguir
  // "se aplicó" de "se ignoró en silencio".
  if (path.startsWith('/sync/')) {
    const summary = {};
    for (const key of ['added', 'deleted', 'not_found']) {
      if (data?.[key]) summary[key] = data[key];
    }
    console.log(`[TRAKT] ${method} ${path} -> ${JSON.stringify(summary).slice(0, 240)}`);
  }

  return data;
}

function parseId(type, id) {
  const parts = String(id).split(':');
  const imdbId = parts[0];
  const season = parts[1] ? parseInt(parts[1], 10) : null;
  const episode = parts[2] ? parseInt(parts[2], 10) : null;
  return { imdbId, season, episode };
}

function isValidImdbId(value) {
  return /^tt\d{5,10}$/.test(String(value || ''));
}

function buildActionUrl({ baseUrl, configHash, action, type, imdbId, season, episode, rating }) {
  const exp = actionExpiry();
  const sig = signAction({ configHash, action, type, imdbId, season, episode, rating, exp });
  const params = new URLSearchParams({ action, type, imdbId });
  if (season != null) params.set('season', String(season));
  if (episode != null) params.set('episode', String(episode));
  if (rating != null) params.set('rating', String(rating));
  params.set('exp', String(exp));
  params.set('sig', sig);
  return `${baseUrl}?${params.toString()}`;
}

async function buildActions(config, type, id) {
  const { imdbId, season, episode } = parseId(type, id);
  if (!isValidImdbId(imdbId)) return [];

  const order = Array.isArray(config.streamOrder) && config.streamOrder.length
    ? config.streamOrder
    : DEFAULT_ORDER;
  const configPath = config._configPath || (config._configB64 ? `/${config._configB64}` : '');
  const configHash = config._configHash || hashConfig(configPath);
  const baseUrl = `${config._serverUrl || ''}${configPath}/trakt-action`;
  const streams = [];

  const enableRatings = config.enableRatings !== false;
  const showCurrentRating = config.showCurrentRating === true;
  const enableRemoveRating = config.enableRemoveRating !== false;

  let currentRating = null;
  if (showCurrentRating && config.access_token) {
    const ratings = await fetchUserRatings(
      config.access_token,
      config.clientId || config.client_id || process.env.TRAKT_CLIENT_ID
    );
    const isEpisode = episode != null && season != null;
    currentRating = isEpisode
      ? ratings.episodes[`${imdbId}:${season}:${episode}`] || null
      : ratings.movies[imdbId] || null;
  }

  const urlFor = (action, extra = {}) => buildActionUrl({
    baseUrl,
    configHash,
    action,
    type,
    imdbId,
    season,
    episode,
    ...extra
  });

  for (const action of order) {
    const st = STREAM_TYPES[action];
    if (!st) continue;

    if (action === 'current_rating') {
      if (!showCurrentRating || !currentRating) continue;
      streams.push({
        name: st.icon,
        title: `${st.icon} Puntuación actual: ${currentRating}/10\nHaz clic para eliminar`,
        url: urlFor('remove_rating'),
        behaviorHints: { notWebReady: true }
      });
      continue;
    }

    if (action === 'remove_rating') {
      if (!enableRemoveRating) continue;
      streams.push({
        name: st.icon,
        title: `${st.icon} ${st.label}`,
        url: urlFor(action),
        behaviorHints: { notWebReady: true }
      });
      continue;
    }

    if (action === 'rating') {
      if (!enableRatings) continue;
      for (let r = 2; r <= 10; r += 2) {
        const stars = '★'.repeat(r / 2) + '☆'.repeat(5 - r / 2);
        streams.push({
          name: st.icon,
          title: `${stars}\n${r}/10`,
          url: urlFor('rate', { rating: r }),
          behaviorHints: { notWebReady: true }
        });
      }
      continue;
    }

    if (action === 'season_watched' && episode == null) continue;

    streams.push({
      name: st.icon,
      title: `${st.icon} ${st.label}${action === 'season_watched' ? ` (S${season})` : ''}`,
      url: urlFor(action),
      behaviorHints: { notWebReady: true }
    });
  }

  return streams;
}

async function processAction(action, type, imdbId, token, clientId, rating, season, episode, opts = {}) {
  const { keepLatestWatched, autoMarkPlayed } = opts;

  const itemKey = [type, imdbId, season ?? '', episode ?? ''].join('|');

  async function removeOldWatched() {
    if (episode != null && season != null) {
      await callTrakt('POST', '/sync/history/remove', {
        shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ number: episode }] }] }]
      }, token, clientId);
    } else {
      await callTrakt('POST', '/sync/history/remove', {
        movies: [{ ids: { imdb: imdbId } }]
      }, token, clientId);
    }
    autoMarked.delete(itemKey);
  }

  async function markAsWatched() {
    const now = new Date().toISOString();
    if (episode != null && season != null) {
      await callTrakt('POST', '/sync/history', {
        shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ number: episode, watched_at: now }] }] }]
      }, token, clientId);
    } else {
      await callTrakt('POST', '/sync/history', {
        movies: [{ ids: { imdb: imdbId }, watched_at: now }]
      }, token, clientId);
    }
    autoMarked.set(itemKey, Date.now());
  }

  // Igual que markAsWatched, pero sólo una vez por ítem/ventana: puntuar varias
  // veces no debe sumar varios "plays".
  async function autoMarkWatchedOnce() {
    const last = autoMarked.get(itemKey);
    if (last !== undefined && Date.now() - last < AUTOMARK_WINDOW_MS) return;
    await markAsWatched();
  }

  switch (action) {
    case 'watched': {
      if (keepLatestWatched) await removeOldWatched();
      await markAsWatched();
      break;
    }
    case 'unwatched': {
      await removeOldWatched();
      break;
    }
    case 'season_watched': {
      if (season != null) {
        await callTrakt('POST', '/sync/history', {
          shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season }] }]
        }, token, clientId);
      }
      break;
    }
    case 'series_watched': {
      const now = new Date().toISOString();
      await callTrakt('POST', '/sync/history', {
        shows: [{ ids: { imdb: imdbId }, watched_at: now }]
      }, token, clientId);
      break;
    }
    case 'rate': {
      const r = parseInt(rating, 10);
      if (!r || r < 1 || r > 10) break;

      if (keepLatestWatched) await removeOldWatched();
      if (autoMarkPlayed !== false) await autoMarkWatchedOnce();

      const ratedAt = new Date().toISOString();
      if (episode != null && season != null) {
        await callTrakt('POST', '/sync/ratings', {
          shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ number: episode, rating: r, rated_at: ratedAt }] }] }]
        }, token, clientId);
      } else {
        await callTrakt('POST', '/sync/ratings', {
          movies: [{ ids: { imdb: imdbId }, rating: r, rated_at: ratedAt }]
        }, token, clientId);
      }
      break;
    }
    case 'remove_rating': {
      if (episode != null && season != null) {
        await callTrakt('POST', '/sync/ratings/remove', {
          shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ number: episode }] }] }]
        }, token, clientId);
      } else {
        await callTrakt('POST', '/sync/ratings/remove', {
          movies: [{ ids: { imdb: imdbId } }]
        }, token, clientId);
      }
      break;
    }
    case 'add_watchlist': {
      if (episode != null && season != null) {
        await callTrakt('POST', '/sync/watchlist', {
          shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ number: episode }] }] }]
        }, token, clientId);
      } else {
        await callTrakt('POST', '/sync/watchlist', {
          movies: [{ ids: { imdb: imdbId } }]
        }, token, clientId);
      }
      break;
    }
    case 'remove_watchlist': {
      if (episode != null && season != null) {
        await callTrakt('POST', '/sync/watchlist/remove', {
          shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ number: episode }] }] }]
        }, token, clientId);
      } else {
        await callTrakt('POST', '/sync/watchlist/remove', {
          movies: [{ ids: { imdb: imdbId } }]
        }, token, clientId);
      }
      break;
    }
  }
}

// Acciones de Trakt: sólo se ejecutan con un GET real del usuario.
// Stremio (PC) sondea streams con HEAD: Express rutea HEAD al handler GET, lo
// que marcaba el contenido sin que el usuario hiciera clic. Se corta acá.
router.head(['/c/:configId/trakt-action', '/:config/trakt-action'], (_req, res) => {
  res.set('Allow', 'GET');
  res.status(405).end();
});

// Action handler route — called when user clicks an action stream.
// La URL viene firmada por buildActions (HMAC + expiración).
router.get(['/c/:configId/trakt-action', '/:config/trakt-action'], async (req, res) => {
  const { action, type, imdbId, rating, season, episode, exp, sig } = req.query;

  if (!action || !imdbId) return res.redirect(SILENT_VIDEO);
  if (!isValidImdbId(imdbId)) return res.status(400).send('Invalid imdb id');
  if (type !== 'movie' && type !== 'series') return res.status(400).send('Invalid type');

  const resolved = await resolveRequestConfig(req);
  if (resolved.error) {
    return res.status(configErrorStatus(resolved.error)).send(
      configErrorStatus(resolved.error) === 404 ? 'Configuration not found' : 'Invalid configuration'
    );
  }

  const configHash = hashConfig(resolved.configId || resolved.raw);
  const signatureOk = verifyAction(
    { configHash, action, type, imdbId, season, episode, rating, exp },
    sig
  );
  const legacyAllowed = process.env.ALLOW_LEGACY_ACTIONS === 'true' || process.env.ALLOW_LEGACY_ACTIONS === '1';

  if (!signatureOk && !legacyAllowed) {
    console.warn(`[TRAKT-ACTION] rejected: invalid signature cfg=${configHash.slice(0, 8)} action=${action}`);
    return res.status(403).send('Invalid action link');
  }
  if (signatureOk && isActionExpired(exp)) {
    console.warn(`[TRAKT-ACTION] rejected: expired link cfg=${configHash.slice(0, 8)} action=${action} exp=${exp}`);
    return res.status(403).send('Expired action link. Reopen the stream list and try again.');
  }

  // `resolveRequestConfig` ya descifró (o decodificó) la config; nunca se loguea.
  const { config } = resolved;
  const token = config.access_token;
  const clientId = config.clientId || config.client_id || process.env.TRAKT_CLIENT_ID;

  if (token && clientId) {
    const s = season ? parseInt(season, 10) : null;
    const e = episode ? parseInt(episode, 10) : null;
    const key = actionKey({ configHash, action, type, imdbId, season: s, episode: e, rating });
    const prefix = actionPrefix({ configHash, type, imdbId, season: s, episode: e });

    if (isDuplicateAction(key)) {
      console.log(`[TRAKT-ACTION] duplicate ignored cfg=${configHash.slice(0, 8)} action=${action} ${type}/${imdbId}`);
    } else {
      processAction(action, type, imdbId, token, clientId, rating, s, e, {
        keepLatestWatched: config.keepLatestWatched === true,
        autoMarkPlayed: config.autoMarkPlayed !== false
      })
        .then(() => {
          // El estado cambió: que la próxima ficha/catálogo no use datos viejos.
          clearWatchedCache(token);
          invalidateCache(`ratings_${hashToken(token)}`);
          forgetOtherActions(prefix, key);
          console.log(`[TRAKT-ACTION] ok cfg=${configHash.slice(0, 8)} action=${action}${rating ? ` rating=${rating}` : ''} ${type}/${imdbId}${s != null ? `:${s}:${e}` : ''}`);
        })
        .catch(err => {
          // Si falló, permitir reintento inmediato.
          forgetAction(key);
          console.error(`[TRAKT-ACTION] ${action} error: ${err.message}`);
        });
    }
  }

  res.redirect(SILENT_VIDEO);
});

export { buildActions, STREAM_TYPES, DEFAULT_ORDER };
export default router;
