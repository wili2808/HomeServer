import { Router } from 'express';
import { fetchTrendingContent, fetchPopularContent, fetchWatchlist, fetchRecommendations, fetchWatchedData } from '../api/trakt.js';
import { getMovieByTmdbId, getSeriesByTmdbId } from '../api/tmdb.js';

const router = Router();

function decodeConfig(configParam) {
  try {
    const decoded = decodeURIComponent(configParam);
    if (decoded.startsWith('{')) return JSON.parse(decoded);
    const buf = Buffer.from(decoded, 'base64').toString('utf8');
    return JSON.parse(buf);
  } catch {
    return {};
  }
}

function resolveClientId(config) {
  return config.clientId || config.client_id || process.env.TRAKT_CLIENT_ID;
}

function parseExtra(extra) {
  const result = { skip: 0 };
  if (!extra) return result;
  const parts = extra.split('&');
  for (const part of parts) {
    const [key, value] = part.split('=');
    if (key === 'skip') result.skip = parseInt(value) || 0;
  }
  return result;
}

function toStremioMeta(item, tmdbMeta) {
  if (!tmdbMeta) return null;
  return {
    id: item?.ids?.imdb || tmdbMeta.id,
    type: tmdbMeta.type,
    name: tmdbMeta.name,
    poster: tmdbMeta.poster,
    background: tmdbMeta.background,
    description: tmdbMeta.description,
    releaseInfo: tmdbMeta.releaseInfo,
    posterShape: 'poster',
    imdbRating: tmdbMeta.imdbRating,
    genres: tmdbMeta.genres,
    runtime: tmdbMeta.runtime
  };
}

function buildFetchers(clientId) {
  return {
    trending_movies: (config, page) => fetchTrendingContent('movies', page, 20, clientId),
    trending_series: (config, page) => fetchTrendingContent('shows', page, 20, clientId),
    popular_movies: (config, page) => fetchPopularContent('movies', page, 20, clientId),
    popular_series: (config, page) => fetchPopularContent('shows', page, 20, clientId),
    watchlist_movies: (config, page) => fetchWatchlist('movies', config.access_token, clientId),
    watchlist_series: (config, page) => fetchWatchlist('shows', config.access_token, clientId),
    recommendations_movies: (config, page) => fetchRecommendations('movies', config.access_token, clientId),
    recommendations_series: (config, page) => fetchRecommendations('shows', config.access_token, clientId),
    watched_movies: async (config, page) => {
      const data = await fetchWatchedData(config.access_token, clientId);
      return (data.movies || []).map(m => ({ movie: m.movie }));
    },
    watched_series: async (config, page) => {
      const data = await fetchWatchedData(config.access_token, clientId);
      return (data.shows || []).map(s => ({ show: s.show }));
    }
  };
}

router.get('/:configParam?/catalog/:type/:id/:extra?.json', async (req, res) => {
  const { type, id: rawId, extra } = req.params;
  const config = decodeConfig(req.params.configParam);
  const { skip } = parseExtra(extra);
  const page = Math.floor(skip / 20) + 1;
  const limit = 20;
  const clientId = resolveClientId(config);

  if (!clientId) {
    return res.status(400).json({ error: 'TRAKT_CLIENT_ID not configured' });
  }

  // These catalogs need a Trakt access token. Return an empty list instead of
  // a 500 so Stremio degrades gracefully when the user is not authenticated.
  const requiresAuth = /^(watchlist|recommendations|watched)_/.test(rawId);
  if (requiresAuth && !config.access_token) {
    return res.json({ metas: [] });
  }

  const FETCHERS = buildFetchers(clientId);
  const fetcher = FETCHERS[rawId];
  if (!fetcher) {
    return res.status(400).json({ error: `Unknown catalog: ${rawId}` });
  }

  const traktType = rawId.endsWith('movies') ? 'movie' : 'series';

  try {
    const items = await fetcher(config, page);
    // Trending/popular are paginated server-side by the Trakt page param.
    // Watchlist/recommendations/watched return the full list, so paginate here.
    const paginated = requiresAuth
      ? items.slice(skip, skip + limit)
      : items.slice(0, limit);

    const metas = (await Promise.all(
      paginated.map(async (item) => {
        const media = item.movie || item.show || item;
        if (!media?.ids?.tmdb) return null;

        try {
          const tmdbMeta = traktType === 'movie'
            ? await getMovieByTmdbId(media.ids.tmdb, config.tmdbKey, config.language || 'es')
            : await getSeriesByTmdbId(media.ids.tmdb, config.tmdbKey, config.language || 'es');

          return toStremioMeta(media, tmdbMeta);
        } catch {
          return null;
        }
      })
    )).filter(Boolean);

    res.json({ metas });
  } catch (err) {
    console.error(`[CATALOG] ${rawId}: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

export default router;
