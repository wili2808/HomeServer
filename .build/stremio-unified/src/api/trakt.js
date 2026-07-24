export const TRAKT_API = 'https://api.trakt.tv';

const DEFAULT_HEADERS = (clientId) => ({
  'Content-Type': 'application/json',
  'trakt-api-version': '2',
  'trakt-api-key': clientId,
  'User-Agent': 'HomeServerUnified/0.1.0',
  'Accept': 'application/json'
});

const AUTH_HEADERS = (token, clientId) => ({
  ...DEFAULT_HEADERS(clientId),
  'Authorization': `Bearer ${token}`
});

export async function fetchWatchedShows(accessToken, clientId) {
  const allItems = [];
  let page = 1;
  const limit = 100;
  while (true) {
    const url = `${TRAKT_API}/users/me/watched/shows?page=${page}&limit=${limit}&extended=progress`;
    const res = await fetch(url, { headers: AUTH_HEADERS(accessToken, clientId) });
    if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
    const items = await res.json();
    if (!items || items.length === 0) break;
    allItems.push(...items);
    const totalPages = parseInt(res.headers.get('x-pagination-page-count') || '1', 10);
    if (page >= totalPages) break;
    page++;
  }
  return allItems;
}

export async function fetchWatchedMovies(accessToken, clientId) {
  const allItems = [];
  let page = 1;
  const limit = 100;
  while (true) {
    const url = `${TRAKT_API}/users/me/watched/movies?page=${page}&limit=${limit}`;
    const res = await fetch(url, { headers: AUTH_HEADERS(accessToken, clientId) });
    if (!res.ok) throw new Error(`Trakt API error: ${res.status}`);
    const items = await res.json();
    if (!items || items.length === 0) break;
    allItems.push(...items);
    const totalPages = parseInt(res.headers.get('x-pagination-page-count') || '1', 10);
    if (page >= totalPages) break;
    page++;
  }
  return allItems;
}
