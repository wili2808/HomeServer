import { Router } from 'express';
import { invalidateCache } from '../middleware/cache.js';

const router = Router();

const TRAKT_API = 'https://api.trakt.tv';
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const SILENT_VIDEO = 'https://cdn.jsdelivr.net/gh/ericvlog/material@main/stream1.mp4';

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

// In-memory cache for user ratings (keyed by token prefix)
let ratingsCache = { data: null, tokenPrefix: null, time: 0 };
const RATINGS_CACHE_TTL = 5 * 60 * 1000;

async function fetchUserRatings(token, clientId) {
  const prefix = token.substring(0, 10);
  const now = Date.now();
  if (ratingsCache.tokenPrefix === prefix && ratingsCache.data && (now - ratingsCache.time) < RATINGS_CACHE_TTL) {
    return ratingsCache.data;
  }

  const headers = authHeaders(token, clientId);
  const ratings = { movies: {}, episodes: {} };

  try {
    const [movieRes, showRes, epRes] = await Promise.all([
      fetch(`${TRAKT_API}/sync/ratings/movies?limit=1000`, { headers }),
      fetch(`${TRAKT_API}/sync/ratings/shows?limit=1000`, { headers }),
      fetch(`${TRAKT_API}/sync/ratings/episodes?limit=1000`, { headers })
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

    ratingsCache = { data: ratings, tokenPrefix: prefix, time: now };
  } catch (err) {
    console.error('[TRAKT-RATINGS] Error:', err.message);
  }

  return ratings;
}

function authHeaders(token, clientId) {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    'trakt-api-version': '2',
    'trakt-api-key': clientId,
    'User-Agent': CHROME_UA,
    'Accept': 'application/json'
  };
}

async function callTrakt(method, path, body, token, clientId) {
  const opts = { method, headers: authHeaders(token, clientId) };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`${TRAKT_API}${path}`, opts);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Trakt ${res.status}: ${text.substring(0, 200)}`);
  }
  if (res.status === 204) return { success: true };
  return res.json();
}

function parseId(type, id) {
  const parts = id.split(':');
  const imdbId = parts[0];
  const season = parts[1] ? parseInt(parts[1]) : null;
  const episode = parts[2] ? parseInt(parts[2]) : null;
  return { imdbId, season, episode };
}

async function buildActions(config, type, id) {
  const { imdbId, season, episode } = parseId(type, id);
  const order = config.streamOrder || DEFAULT_ORDER;
  const baseUrl = `${config._serverUrl || ''}/${config._configB64 || ''}/trakt-action`;
  const params = `type=${type}&imdbId=${imdbId}${season != null ? `&season=${season}` : ''}${episode != null ? `&episode=${episode}` : ''}`;
  const streams = [];

  // Toggle defaults
  const enableRatings = config.enableRatings !== false;
  const showCurrentRating = config.showCurrentRating || false;
  const enableRemoveRating = config.enableRemoveRating !== false;

  // Fetch current rating if needed
  let currentRating = null;
  if (showCurrentRating && config.access_token) {
    const ratings = await fetchUserRatings(config.access_token, config.clientId || config.client_id || process.env.TRAKT_CLIENT_ID);
    const isEpisode = episode != null && season != null;
    if (isEpisode) {
      currentRating = ratings.episodes[`${imdbId}:${season}:${episode}`] || null;
    } else {
      currentRating = ratings.movies[imdbId] || null;
    }
  }

  for (const action of order) {
    const st = STREAM_TYPES[action];
    if (!st) continue;

    // current_rating — show only if user has a rating
    if (action === 'current_rating') {
      if (!showCurrentRating || !currentRating) continue;
      streams.push({
        name: st.icon,
        title: `${st.icon} Puntuación actual: ${currentRating}/10\nHaz clic para eliminar`,
        url: `${baseUrl}?action=remove_rating&${params}`,
        behaviorHints: { notWebReady: true }
      });
      continue;
    }

    // remove_rating — gated by toggle
    if (action === 'remove_rating') {
      if (!enableRemoveRating) continue;
      streams.push({
        name: st.icon,
        title: `${st.icon} ${st.label}`,
        url: `${baseUrl}?action=${action}&${params}`,
        behaviorHints: { notWebReady: true }
      });
      continue;
    }

    // rating scale — gated by toggle
    if (action === 'rating') {
      if (!enableRatings) continue;
      for (let r = 2; r <= 10; r += 2) {
        const stars = '★'.repeat(r / 2) + '☆'.repeat(5 - r / 2);
        streams.push({
          name: st.icon,
          title: `${stars}\n${r}/10`,
          url: `${baseUrl}?action=rate&rating=${r}&${params}`,
          behaviorHints: { notWebReady: true }
        });
      }
      continue;
    }

    // season_watched only makes sense for episodes
    if (action === 'season_watched' && episode == null) continue;

    streams.push({
      name: st.icon,
      title: `${st.icon} ${st.label}${action === 'season_watched' ? ` (S${season})` : ''}`,
      url: `${baseUrl}?action=${action}&${params}`,
      behaviorHints: { notWebReady: true }
    });
  }

  return streams;
}

async function processAction(action, type, imdbId, token, clientId, rating, season, episode, opts = {}) {
  const { keepLatestWatched, autoMarkPlayed } = opts;

  // Helper to remove old watched entries (for keepLatestWatched)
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
  }

  switch (action) {
    case 'watched': {
      if (keepLatestWatched) await removeOldWatched();
      await markAsWatched();
      break;
    }
    case 'unwatched': {
      if (episode != null && season != null) {
        await callTrakt('POST', '/sync/history/remove', {
          shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ number: episode }] }] }]
        }, token, clientId);
      } else {
        await callTrakt('POST', '/sync/history/remove', {
          movies: [{ ids: { imdb: imdbId } }]
        }, token, clientId);
      }
      break;
    }
    case 'season_watched': {
      if (season != null) {
        const now = new Date().toISOString();
        await callTrakt('POST', '/sync/history', {
          shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ watched_at: now }] }] }]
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
      const r = parseInt(rating);
      if (!r || r < 1 || r > 10) break;

      if (keepLatestWatched) await removeOldWatched();
      if (autoMarkPlayed !== false) await markAsWatched();

      if (episode != null && season != null) {
        await callTrakt('POST', '/sync/ratings', {
          shows: [{ ids: { imdb: imdbId }, seasons: [{ number: season, episodes: [{ number: episode, rating: r }] }] }]
        }, token, clientId);
      } else {
        await callTrakt('POST', '/sync/ratings', {
          movies: [{ ids: { imdb: imdbId }, rating: r }]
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

// Action handler route — called when user clicks an action stream
router.get('/:config/trakt-action', async (req, res) => {
  const { action, type, imdbId, rating, season, episode } = req.query;
  if (!action || !imdbId) return res.redirect(SILENT_VIDEO);

  // Decode config to get tokens
  let configObj = {};
  try {
    const decoded = decodeURIComponent(req.params.config);
    const buf = decoded.startsWith('{') ? decoded : Buffer.from(decoded, 'base64').toString('utf8');
    configObj = JSON.parse(buf);
  } catch {}

  const token = configObj.access_token;
  const clientId = configObj.clientId || configObj.client_id || process.env.TRAKT_CLIENT_ID;

  if (token && clientId) {
    const s = season ? parseInt(season) : null;
    const e = episode ? parseInt(episode) : null;
    processAction(action, type, imdbId, token, clientId, rating, s, e, {
      keepLatestWatched: configObj.keepLatestWatched || false,
      autoMarkPlayed: configObj.autoMarkPlayed !== false
    })
      .then(() => {
        const prefix = token.substring(0, 10);
        invalidateCache(`watched_${prefix}`);
        if (action === 'rate' || action === 'remove_rating') {
          ratingsCache = { data: null, tokenPrefix: null, time: 0 };
        }
      })
      .catch(err => console.error(`[TRAKT-ACTION] ${action} error: ${err.message}`));
  }

  res.redirect(SILENT_VIDEO);
});

export { buildActions, STREAM_TYPES, DEFAULT_ORDER };
export default router;
