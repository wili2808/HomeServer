import { postgresPool } from '../db/postgres.js';
import { getCached, invalidateCache } from '../middleware/cache.js';

const TRAKT_API = 'https://api.trakt.tv';

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function defaultHeaders(clientId) {
  return {
    'Content-Type': 'application/json',
    'trakt-api-version': '2',
    'trakt-api-key': clientId,
    'User-Agent': CHROME_UA,
    'Accept': 'application/json',
    'Accept-Language': 'en-US,en;q=0.9'
  };
}

function authHeaders(token, clientId) {
  return {
    ...defaultHeaders(clientId),
    'Authorization': `Bearer ${token}`
  };
}

const WATCHED_CACHE_TTL = 5 * 60; // 5 min in seconds

export async function fetchWatchedShows(accessToken, clientId) {
  const cacheKey = `watched_shows_${accessToken.substring(0, 10)}`;
  return getCached(cacheKey, WATCHED_CACHE_TTL, async () => {
    const allItems = [];
    let page = 1;
    const limit = 100;
    while (true) {
      const url = `${TRAKT_API}/users/me/watched/shows?page=${page}&limit=${limit}&extended=progress`;
      const res = await fetch(url, { headers: authHeaders(accessToken, clientId) });
      if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
      const items = await res.json();
      if (!items || items.length === 0) break;
      allItems.push(...items);
      const totalPages = parseInt(res.headers.get('x-pagination-page-count') || '1', 10);
      if (page >= totalPages) break;
      page++;
    }
    return allItems;
  }, { useMemory: false });
}

export async function fetchWatchedMovies(accessToken, clientId) {
  const cacheKey = `watched_movies_${accessToken.substring(0, 10)}`;
  return getCached(cacheKey, WATCHED_CACHE_TTL, async () => {
    const allItems = [];
    let page = 1;
    const limit = 100;
    while (true) {
      const url = `${TRAKT_API}/users/me/watched/movies?page=${page}&limit=${limit}`;
      const res = await fetch(url, { headers: authHeaders(accessToken, clientId) });
      if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
      const items = await res.json();
      if (!items || items.length === 0) break;
      allItems.push(...items);
      const totalPages = parseInt(res.headers.get('x-pagination-page-count') || '1', 10);
      if (page >= totalPages) break;
      page++;
    }
    return allItems;
  }, { useMemory: false });
}

export async function fetchWatchedData(accessToken, clientId) {
  const cacheKey = `watched_all_${accessToken.substring(0, 10)}`;
  return getCached(cacheKey, WATCHED_CACHE_TTL, async () => {
    const [shows, movies] = await Promise.all([
      fetchWatchedShows(accessToken, clientId),
      fetchWatchedMovies(accessToken, clientId)
    ]);
    return { shows, movies };
  });
}

export function clearWatchedCache(accessToken) {
  const prefix = accessToken.substring(0, 10);
  invalidateCache(`watched_${prefix}`);
}

export async function fetchTrendingContent(type, page = 1, limit = 20, clientId) {
  const url = `${TRAKT_API}/${type}/trending?page=${page}&limit=${limit}`;
  const res = await fetch(url, { headers: defaultHeaders(clientId) });
  if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
  return res.json();
}

export async function fetchPopularContent(type, page = 1, limit = 20, clientId) {
  const url = `${TRAKT_API}/${type}/popular?page=${page}&limit=${limit}`;
  const res = await fetch(url, { headers: defaultHeaders(clientId) });
  if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
  return res.json();
}

export async function fetchUserSettings(accessToken, clientId) {
  const url = `${TRAKT_API}/users/settings`;
  const res = await fetch(url, { headers: authHeaders(accessToken, clientId) });
  if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
  return res.json();
}

export async function fetchWatchlist(type, accessToken, clientId) {
  const url = `${TRAKT_API}/users/me/watchlist/${type}?limit=100`;
  const res = await fetch(url, { headers: authHeaders(accessToken, clientId) });
  if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
  return res.json();
}

export async function fetchRecommendations(type, accessToken, clientId) {
  const url = `${TRAKT_API}/recommendations/${type}?ignore_collected=true&ignore_watchlisted=true&limit=100`;
  const res = await fetch(url, { headers: authHeaders(accessToken, clientId) });
  if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
  return res.json();
}
