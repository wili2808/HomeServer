import { getCached, invalidateCache } from '../middleware/cache.js';
import { hashToken } from '../config.js';
import { intEnv } from '../lib/env.js';
import { limitedFetch, traktLimiter } from '../lib/limiter.js';

const TRAKT_API = 'https://api.trakt.tv';
const TIMEOUT_MS = intEnv('TRAKT_TIMEOUT_MS', 8_000, { min: 1_000 });
const traktFetch = limitedFetch(traktLimiter);

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function defaultHeaders(clientId) {
  return {
    'Content-Type': 'application/json',
    'trakt-api-version': '2',
    'trakt-api-key': clientId,
    'User-Agent': CHROME_UA,
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9'
  };
}

function authHeaders(token, clientId) {
  return {
    ...defaultHeaders(clientId),
    Authorization: `Bearer ${token}`
  };
}

const WATCHED_CACHE_TTL = 5 * 60; // 5 min
const LIST_CACHE_TTL = 5 * 60;
const PUBLIC_CACHE_TTL = 10 * 60;

// 401 = el token que viaja en la URL instalada ya no sirve para la app de
// Trakt configurada (expiró a los ~90 días o se emitió con otro Client ID).
const AUTH_401_HINT = ' (token invalido/expirado o de otra app de Trakt: reconecta Trakt en /configure)';

function traktError(status) {
  return new Error(`Trakt API error: ${status}${status === 401 ? AUTH_401_HINT : ''}`);
}

async function traktGet(url, headers) {
  const res = await traktFetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw traktError(res.status);
  return res.json();
}

async function fetchAllPages(urlBuilder, headers, { maxPages = 10 } = {}) {
  const allItems = [];
  for (let page = 1; page <= maxPages; page++) {
    const res = await traktFetch(urlBuilder(page), { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw traktError(res.status);
    const items = await res.json();
    if (!Array.isArray(items) || items.length === 0) break;
    allItems.push(...items);
    const totalPages = parseInt(res.headers.get('x-pagination-page-count') || '1', 10);
    if (page >= totalPages) break;
  }
  return allItems;
}

/**
 * Pide la ventana `[skip, skip + limit)` sin descargar la lista completa.
 *
 * Trakt pagina de a `limit`; si `skip` no cae justo en el borde de página
 * hacen falta como máximo dos requests y se recorta el sobrante. Antes cada
 * catálogo traía hasta 10 páginas × 100 ítems y recién ahí hacía `slice()`.
 */
async function fetchWindow(urlBuilder, headers, { skip = 0, limit = 20 } = {}) {
  const startPage = Math.floor(skip / limit) + 1;
  const offset = skip % limit;
  const wanted = offset + limit;
  const items = [];

  for (let index = 0; index < 2 && items.length < wanted; index++) {
    const page = startPage + index;
    const res = await traktFetch(urlBuilder(page, limit), {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!res.ok) throw traktError(res.status);
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    items.push(...batch);
    if (batch.length < limit) break;
  }

  return items.slice(offset, offset + limit);
}

export async function fetchWatchedShows(accessToken, clientId) {
  const cacheKey = `watched_shows_${hashToken(accessToken)}`;
  // Trakt cambió sus endpoints "watched" (enforced desde junio 2026): por
  // defecto ya NO devuelven el desglose de temporadas/episodios, solo el show.
  // Hay que pedir extended=progress para recibir seasons[].episodes[] y poder
  // marcar episodios vistos. Ese modo está limitado a 100 ítems por página.
  return getCached(cacheKey, WATCHED_CACHE_TTL, () => fetchAllPages(
    page => `${TRAKT_API}/users/me/watched/shows?page=${page}&limit=100&extended=progress`,
    authHeaders(accessToken, clientId)
  ));
}

export async function fetchWatchedMovies(accessToken, clientId) {
  const cacheKey = `watched_movies_${hashToken(accessToken)}`;
  return getCached(cacheKey, WATCHED_CACHE_TTL, () => fetchAllPages(
    page => `${TRAKT_API}/users/me/watched/movies?page=${page}&limit=100`,
    authHeaders(accessToken, clientId)
  ));
}

/**
 * Ventana del historial de series para los catálogos.
 *
 * No pide `extended=progress`: los catálogos sólo necesitan `show.ids` y
 * metadatos, no temporadas/episodios. El desglose completo sigue en
 * `fetchWatchedShows()`, que usan los ✔️ de `/meta`.
 */
export async function fetchWatchedShowsPage(accessToken, clientId, { skip = 0, limit = 20 } = {}) {
  const cacheKey = `watched_shows_${hashToken(accessToken)}_page_${skip}_${limit}`;
  return getCached(cacheKey, WATCHED_CACHE_TTL, () => fetchWindow(
    (page, perPage) => `${TRAKT_API}/users/me/watched/shows?page=${page}&limit=${perPage}`,
    authHeaders(accessToken, clientId),
    { skip, limit }
  ));
}

/** Ventana del historial de películas para los catálogos. */
export async function fetchWatchedMoviesPage(accessToken, clientId, { skip = 0, limit = 20 } = {}) {
  const cacheKey = `watched_movies_${hashToken(accessToken)}_page_${skip}_${limit}`;
  return getCached(cacheKey, WATCHED_CACHE_TTL, () => fetchWindow(
    (page, perPage) => `${TRAKT_API}/users/me/watched/movies?page=${page}&limit=${perPage}`,
    authHeaders(accessToken, clientId),
    { skip, limit }
  ));
}

/**
 * IDs IMDb de series vistas, sin `extended=progress`.
 *
 * `fetchWatchedShows()` descarga temporadas y episodios de cada serie; los
 * catálogos sólo necesitan saber si el título está visto. Este endpoint
 * devuelve el show "pelado" y reduce mucho el payload y la latencia.
 *
 * @returns {Promise<Set<string>>}
 */
export async function fetchWatchedShowIds(accessToken, clientId) {
  const cacheKey = `watched_show_ids_${hashToken(accessToken)}`;
  const items = await getCached(cacheKey, WATCHED_CACHE_TTL, () => fetchAllPages(
    page => `${TRAKT_API}/users/me/watched/shows?page=${page}&limit=100`,
    authHeaders(accessToken, clientId)
  ));
  const ids = new Set();
  for (const entry of items || []) {
    const imdb = entry?.show?.ids?.imdb;
    if (imdb) ids.add(imdb);
  }
  return ids;
}

/**
 * IDs IMDb de películas vistas. La respuesta ya es ligera, pero devolver un
 * `Set` evita reconstruirlo en cada catálogo.
 * @returns {Promise<Set<string>>}
 */
export async function fetchWatchedMovieIds(accessToken, clientId) {
  const cacheKey = `watched_movie_ids_${hashToken(accessToken)}`;
  const items = await getCached(cacheKey, WATCHED_CACHE_TTL, () => fetchAllPages(
    page => `${TRAKT_API}/users/me/watched/movies?page=${page}&limit=100`,
    authHeaders(accessToken, clientId)
  ));
  const ids = new Set();
  for (const entry of items || []) {
    const imdb = entry?.movie?.ids?.imdb;
    if (imdb) ids.add(imdb);
  }
  return ids;
}

export function clearWatchedCache(accessToken) {
  const token = hashToken(accessToken);
  invalidateCache(`watched_shows_${token}`);
  invalidateCache(`watched_movies_${token}`);
  invalidateCache(`watched_show_ids_${token}`);
  invalidateCache(`watched_movie_ids_${token}`);
  // Respuestas de ruta que embeben ✔️: catálogo y ficha.
  invalidateCache(`catalog_${token}`);
  invalidateCache(`meta_${token}`);
}

export async function fetchTrendingContent(type, clientId, { skip = 0, limit = 20 } = {}) {
  const key = `trakt_trending_${type}_${skip}_${limit}_${hashToken(clientId)}`;
  return getCached(key, PUBLIC_CACHE_TTL, () => fetchWindow(
    (page, perPage) => `${TRAKT_API}/${type}/trending?page=${page}&limit=${perPage}`,
    defaultHeaders(clientId),
    { skip, limit }
  ));
}

export async function fetchPopularContent(type, clientId, { skip = 0, limit = 20 } = {}) {
  const key = `trakt_popular_${type}_${skip}_${limit}_${hashToken(clientId)}`;
  return getCached(key, PUBLIC_CACHE_TTL, () => fetchWindow(
    (page, perPage) => `${TRAKT_API}/${type}/popular?page=${page}&limit=${perPage}`,
    defaultHeaders(clientId),
    { skip, limit }
  ));
}

export async function fetchUserSettings(accessToken, clientId) {
  const key = `trakt_settings_${hashToken(accessToken)}`;
  return getCached(key, 60 * 60, () =>
    traktGet(`${TRAKT_API}/users/settings`, authHeaders(accessToken, clientId))
  );
}

export async function fetchWatchlist(type, accessToken, clientId, { skip = 0, limit = 20 } = {}) {
  const key = `watchlist_${type}_${hashToken(accessToken)}_page_${skip}_${limit}`;
  return getCached(key, LIST_CACHE_TTL, () => fetchWindow(
    (page, perPage) => `${TRAKT_API}/users/me/watchlist/${type}?page=${page}&limit=${perPage}`,
    authHeaders(accessToken, clientId),
    { skip, limit }
  ));
}

export async function fetchRecommendations(type, accessToken, clientId, { skip = 0, limit = 20 } = {}) {
  const key = `recommendations_${type}_${hashToken(accessToken)}_page_${skip}_${limit}`;
  return getCached(key, LIST_CACHE_TTL, () => fetchWindow(
    (page, perPage) => `${TRAKT_API}/recommendations/${type}?ignore_collected=true&ignore_watchlisted=true&page=${page}&limit=${perPage}`,
    authHeaders(accessToken, clientId),
    { skip, limit }
  ));
}
