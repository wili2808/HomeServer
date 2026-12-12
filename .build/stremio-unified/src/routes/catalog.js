import { Router } from 'express';
import {
  fetchTrendingContent,
  fetchPopularContent,
  fetchWatchlist,
  fetchRecommendations,
  fetchWatchedShowsPage,
  fetchWatchedMoviesPage,
  fetchWatchedShowIds,
  fetchWatchedMovieIds
} from '../api/trakt.js';
import { getMovieByTmdbId, getSeriesByTmdbId, mapLimit } from '../api/tmdb.js';
import { hashToken } from '../config.js';
import { getCached } from '../middleware/cache.js';
import { intEnv } from '../lib/env.js';
import {
  resolveRequestConfig,
  applyLegacyDeprecation,
  configCacheIdentity,
  configErrorBody,
  configErrorStatus
} from '../lib/config-resolver.js';

const router = Router();

const PAGE_SIZE = 20;
const MAX_SKIP = 5000;
const TMDB_CONCURRENCY = 6;
// Caché de respuesta completa: evita re-mapear 20 ítems y re-aplicar los ✔️
// en cada pedido repetido. El SWR sirve la copia vieja al instante y refresca
// en segundo plano.
const CATALOG_CACHE_TTL = intEnv('CATALOG_CACHE_TTL', 120, { min: 10 });
const CATALOG_STALE_TTL = intEnv('CATALOG_STALE_TTL', 300, { min: 0 });
const CATALOG_NEGATIVE_TTL = intEnv('CATALOG_NEGATIVE_CACHE_TTL', 30, { min: 0 });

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
    trending_movies: (_config, window) => fetchTrendingContent('movies', clientId, window),
    trending_series: (_config, window) => fetchTrendingContent('shows', clientId, window),
    popular_movies: (_config, window) => fetchPopularContent('movies', clientId, window),
    popular_series: (_config, window) => fetchPopularContent('shows', clientId, window),
    watchlist_movies: (config, window) => fetchWatchlist('movies', config.access_token, clientId, window),
    watchlist_series: (config, window) => fetchWatchlist('shows', config.access_token, clientId, window),
    recommendations_movies: (config, window) => fetchRecommendations('movies', config.access_token, clientId, window),
    recommendations_series: (config, window) => fetchRecommendations('shows', config.access_token, clientId, window),
    watched_movies: (config, window) => fetchWatchedMoviesPage(config.access_token, clientId, window),
    watched_series: (config, window) => fetchWatchedShowsPage(config.access_token, clientId, window)
  };
}

const CATALOG_PATH = '/catalog/:type/:id/:extra?.json';

router.get([
  `/c/:configId${CATALOG_PATH}`,
  `/:configParam?${CATALOG_PATH}`
], async (req, res) => {
  const { id: rawId, extra } = req.params;
  const resolved = await resolveRequestConfig(req);
  if (resolved.error) {
    return res.status(configErrorStatus(resolved.error)).json(configErrorBody(resolved.error));
  }
  const { config } = resolved;
  if (resolved.legacy) applyLegacyDeprecation(res, resolved.raw);

  const { skip } = parseExtra(extra);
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
  // La clave no incluye `streamOrder` ni los catálogos elegidos: no afectan
  // la respuesta de este catálogo. El token sí, porque cambia los ✔️.
  const cacheKey = [
    `cfg_${configCacheIdentity(resolved)}`,
    'catalog',
    hashToken(config.access_token || 'anon'),
    rawId,
    skip,
    language
  ].join('_');

  try {
    const payload = await getCached(cacheKey, CATALOG_CACHE_TTL, async () => {
      // El historial de Trakt y la resolución TMDB son independientes: se piden
      // en paralelo para no pagar la suma de ambas latencias.
      const watchedPromise = config.access_token && clientId
        ? fetchWatchedIds(config, clientId, traktType).catch(err => {
            // Un fallo de Trakt no debe romper el catálogo: se muestra sin marcas.
            console.error(`[CATALOG] watched marks ${rawId}: ${err.message}`);
            return null;
          })
        : Promise.resolve(null);

      const items = await fetcher(config, { skip, limit: PAGE_SIZE });
      // Trakt ya devolvió exactamente la ventana pedida: no hay que traer 1.000
      // ítems para recortar 20 acá.
      const paginated = Array.isArray(items) ? items : [];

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
      return { metas: applyWatchedMarks(metas, watchedIds) };
    }, {
      negativeTtl: CATALOG_NEGATIVE_TTL,
      staleTtl: CATALOG_STALE_TTL,
      staleWhileRevalidate: true,
      isEmpty: value => Array.isArray(value?.metas) && value.metas.length === 0
    });

    res.set('Cache-Control', 'private, max-age=120, stale-while-revalidate=300');
    res.json(payload);
  } catch (err) {
    console.error(`[CATALOG] ${rawId}: ${err.message}`);
    // Degradar, no romper: un Trakt/TMDB caído deja el catálogo vacío, pero
    // Stremio sigue funcionando en vez de recibir un 500.
    res.set('Cache-Control', 'private, max-age=30');
    res.json({ metas: [] });
  }
});

export default router;
