import { getCached, invalidateCache } from '../middleware/cache.js';
import { hashToken } from '../config.js';

const TRAKT_API = 'https://api.trakt.tv';
const TIMEOUT_MS = 10_000;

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

async function traktGet(url, headers) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
  return res.json();
}

async function fetchAllPages(urlBuilder, headers, { maxPages = 10 } = {}) {
  const allItems = [];
  for (let page = 1; page <= maxPages; page++) {
    const res = await fetch(urlBuilder(page), { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
    const items = await res.json();
    if (!Array.isArray(items) || items.length === 0) break;
    allItems.push(...items);
    const totalPages = parseInt(res.headers.get('x-pagination-page-count') || '1', 10);
    if (page >= totalPages) break;
  }
  return allItems;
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
  ), { useMemory: false });
}

export async function fetchWatchedMovies(accessToken, clientId) {
  const cacheKey = `watched_movies_${hashToken(accessToken)}`;
  return getCached(cacheKey, WATCHED_CACHE_TTL, () => fetchAllPages(
    page => `${TRAKT_API}/users/me/watched/movies?page=${page}&limit=100`,
    authHeaders(accessToken, clientId)
  ), { useMemory: false });
}

export async function fetchWatchedData(accessToken, clientId) {
  const cacheKey = `watched_all_${hashToken(accessToken)}`;
  return getCached(cacheKey, WATCHED_CACHE_TTL, async () => {
    const [shows, movies] = await Promise.all([
      fetchWatchedShows(accessToken, clientId),
      fetchWatchedMovies(accessToken, clientId)
    ]);
    return { shows, movies };
  });
}

export function clearWatchedCache(accessToken) {
  const token = hashToken(accessToken);
  invalidateCache(`watched_shows_${token}`);
  invalidateCache(`watched_movies_${token}`);
  invalidateCache(`watched_all_${token}`);
}

export async function fetchTrendingContent(type, page = 1, limit = 20, clientId) {
  const key = `trakt_trending_${type}_${page}_${limit}_${hashToken(clientId)}`;
  return getCached(key, PUBLIC_CACHE_TTL, () =>
    traktGet(`${TRAKT_API}/${type}/trending?page=${page}&limit=${limit}`, defaultHeaders(clientId))
  );
}

export async function fetchPopularContent(type, page = 1, limit = 20, clientId) {
  const key = `trakt_popular_${type}_${page}_${limit}_${hashToken(clientId)}`;
  return getCached(key, PUBLIC_CACHE_TTL, () =>
    traktGet(`${TRAKT_API}/${type}/popular?page=${page}&limit=${limit}`, defaultHeaders(clientId))
  );
}

export async function fetchUserSettings(accessToken, clientId) {
  const key = `trakt_settings_${hashToken(accessToken)}`;
  return getCached(key, 60 * 60, () =>
    traktGet(`${TRAKT_API}/users/settings`, authHeaders(accessToken, clientId))
  );
}

export async function fetchWatchlist(type, accessToken, clientId) {
  const key = `watchlist_${type}_${hashToken(accessToken)}`;
  return getCached(key, LIST_CACHE_TTL, () => fetchAllPages(
    page => `${TRAKT_API}/users/me/watchlist/${type}?page=${page}&limit=100`,
    authHeaders(accessToken, clientId)
  ));
}

export async function fetchRecommendations(type, accessToken, clientId) {
  const key = `recommendations_${type}_${hashToken(accessToken)}`;
  return getCached(key, LIST_CACHE_TTL, () => fetchAllPages(
    page => `${TRAKT_API}/recommendations/${type}?ignore_collected=true&ignore_watchlisted=true&page=${page}&limit=100`,
    authHeaders(accessToken, clientId)
  ));
}
