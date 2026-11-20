import { Router } from 'express';
import {
  fetchTrendingContent,
  fetchPopularContent,
  fetchWatchlist,
  fetchRecommendations,
  fetchWatchedShows,
  fetchWatchedMovies,
  fetchWatchedShowIds,
  fetchWatchedMovieIds
} from '../api/trakt.js';
import { getMovieByTmdbId, getSeriesByTmdbId, mapLimit } from '../api/tmdb.js';
import { parseConfig } from '../config.js';

const router = Router();

const PAGE_SIZE = 20;
const MAX_SKIP = 5000;
const TMDB_CONCURRENCY = 6;

function resolveClientId(config) {
  return config.clientId || config.client_id || process.env.TRAKT_CLIENT_ID;
}

function parseExtra(extra) {
  const result = { skip: 0 };
  if (!extra) return result;
  for (const [key, value] of new URLSearchParams(extra)) {
    if (key === 'skip') result.skip = Math.max(0, Math.min(parseInt(value, 10) || 0, MAX_SKIP));
  }
  return result;
}

function toStremioMeta(item, tmdbMeta) {
  if (!tmdbMeta) return null;
  const imdbId = item?.ids?.imdb
    || (typeof tmdbMeta.id === 'string' && tmdbMeta.id.startsWith('tt') ? tmdbMeta.id : null);
  if (!imdbId) return null;

  return {
    id: imdbId,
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

/**
 * Marca con ✔️ los metas ya vistos en Trakt.
 *
 * Stremio (sobre todo la app de PC) usa el `name` del preview del catálogo para
 * la cabecera de la ficha, así que marcar sólo la metadata no siempre se ve.
 * Hacerlo también acá deja el check visible en la rejilla y en la ficha.
 *
 * @param {Array<{id: string, name: string}>} metas
 * @param {Set<string>} watchedIds IMDb ids vistos
 * @returns {Array<object>}
 */
export function applyWatchedMarks(metas, watchedIds) {
  if (!watchedIds || watchedIds.size === 0) return metas;
  return metas.map(meta =>
    watchedIds.has(meta.id) && !meta.name.startsWith('✔️ ')
      ? { ...meta, name: `✔️ ${meta.name}` }
      : meta
  );
}

async function fetchWatchedIds(config, clientId, traktType) {
  // Versión ligera: no descarga temporadas/episodios sólo para marcar el ✔️.
  return traktType === 'movie'
    ? fetchWatchedMovieIds(config.access_token, clientId)
    : fetchWatchedShowIds(config.access_token, clientId);
}

function buildFetchers(clientId) {
  return {
    trending_movies: (_config, page) => fetchTrendingContent('movies', page, PAGE_SIZE, clientId),
    trending_series: (_config, page) => fetchTrendingContent('shows', page, PAGE_SIZE, clientId),
    popular_movies: (_config, page) => fetchPopularContent('movies', page, PAGE_SIZE, clientId),
    popular_series: (_config, page) => fetchPopularContent('shows', page, PAGE_SIZE, clientId),
    watchlist_movies: config => fetchWatchlist('movies', config.access_token, clientId),
    watchlist_series: config => fetchWatchlist('shows', config.access_token, clientId),
    recommendations_movies: config => fetchRecommendations('movies', config.access_token, clientId),
    recommendations_series: config => fetchRecommendations('shows', config.access_token, clientId),
    watched_movies: async config => {
      const data = await fetchWatchedMovies(config.access_token, clientId);
      return (data || []).map(m => ({ movie: m.movie }));
    },
    watched_series: async config => {
      const data = await fetchWatchedShows(config.access_token, clientId);
      return (data || []).map(s => ({ show: s.show }));
    }
  };
}

router.get('/:configParam?/catalog/:type/:id/:extra?.json', async (req, res) => {
  const { id: rawId, extra } = req.params;
  const { config, error } = parseConfig(req.params.configParam);
  if (error) {
    return res.status(400).json({ error: 'Invalid configuration' });
  }

  const { skip } = parseExtra(extra);
  const page = Math.floor(skip / PAGE_SIZE) + 1;
  const clientId = resolveClientId(config);

  if (!clientId) {
    return res.status(400).json({ error: 'TRAKT_CLIENT_ID not configured' });
  }

  const requiresAuth = /^(watchlist|recommendations|watched)_/.test(rawId);
  if (requiresAuth && !config.access_token) {
    return res.json({ metas: [] });
  }

  const fetcher = buildFetchers(clientId)[rawId];
  if (!fetcher) {
    return res.status(400).json({ error: `Unknown catalog: ${rawId}` });
  }

  const traktType = rawId.endsWith('movies') ? 'movie' : 'series';
  const language = config.language || 'es';

  try {
    // El historial de Trakt y la resolución TMDB son independientes: se piden
    // en paralelo para no pagar la suma de ambas latencias.
    const watchedPromise = config.access_token && clientId
      ? fetchWatchedIds(config, clientId, traktType).catch(err => {
          // Un fallo de Trakt no debe romper el catálogo: se muestra sin marcas.
          console.error(`[CATALOG] watched marks ${rawId}: ${err.message}`);
          return null;
        })
      : Promise.resolve(null);

    const items = await fetcher(config, page);
    // Tendencias/populares ya vienen paginadas por Trakt; las listas propias
    // (watchlist/recomendaciones/visto) se paginan acá.
    const paginated = Array.isArray(items)
      ? (requiresAuth ? items.slice(skip, skip + PAGE_SIZE) : items.slice(0, PAGE_SIZE))
      : [];

    const [metasRaw, watchedIds] = await Promise.all([
      mapLimit(paginated, TMDB_CONCURRENCY, async item => {
        const media = item?.movie || item?.show || item;
        if (!media?.ids?.tmdb) return null;

        try {
          const tmdbMeta = traktType === 'movie'
            ? await getMovieByTmdbId(media.ids.tmdb, config.tmdbKey, language)
            : await getSeriesByTmdbId(media.ids.tmdb, config.tmdbKey, language);

          return toStremioMeta(media, tmdbMeta);
        } catch {
          return null;
        }
      }),
      watchedPromise
    ]);

    const metas = metasRaw.filter(Boolean);

    res.set('Cache-Control', 'private, max-age=120, stale-while-revalidate=300');
    res.json({ metas: applyWatchedMarks(metas, watchedIds) });
  } catch (err) {
    console.error(`[CATALOG] ${rawId}: ${err.message}`);
    // Degradar, no romper: un Trakt/TMDB caído deja el catálogo vacío, pero
    // Stremio sigue funcionando en vez de recibir un 500.
    res.set('Cache-Control', 'private, max-age=30');
    res.json({ metas: [] });
  }
});

export default router;
