import { Router } from 'express';
import { getSeriesMeta, getMovieMeta, findByImdb, getExternalIds } from '../api/tmdb.js';
import { fetchWatchedShows, fetchWatchedMovies } from '../api/trakt.js';
import { getFanartLogo } from '../api/fanart.js';
import { getRpdbPosterUrl, isRpdbPosterAvailable } from '../api/rpdb.js';
import { getCached } from '../middleware/cache.js';
import { hashToken } from '../config.js';
import { intEnv } from '../lib/env.js';
import { withTimeout } from '../lib/timeout.js';
import {
  resolveRequestConfig,
  applyLegacyDeprecation,
  configCacheIdentity,
  configErrorBody,
  configErrorStatus
} from '../lib/config-resolver.js';

const router = Router();

// 7d cache for posters/logos (they rarely change)
const ART_CACHE_TTL = 7 * 24 * 60 * 60;
// Presupuesto de /meta: si Trakt/Fanart/RPDB no responden a tiempo, se devuelve
// la metadata base de TMDB antes que dejar la ficha colgada.
const META_DEADLINE_MS = intEnv('META_DEADLINE_MS', 6_000, { min: 1_000 });
// Caché de la respuesta enriquecida (arte + ✔️). La cabecera sigue siendo
// `no-store` para que Stremio no muestre checkmarks viejos desde su caché
// local; esto es sólo del lado servidor y se invalida al marcar en Trakt.
const META_ROUTE_TTL = intEnv('META_ROUTE_CACHE_TTL', 600, { min: 30 });
const META_ROUTE_STALE_TTL = intEnv('META_ROUTE_STALE_TTL', 1_800, { min: 0 });

async function enrichWithArt(meta, config) {
  const tmdbKey = config.tmdbKey || process.env.TMDB_API_KEY;
  const fanartKey = config.fanartKey || process.env.FANART_API_KEY;
  const rpdbKey = config.rpdbKey || process.env.RPDB_API_KEY;
  const language = config.language || 'es';

  let tmdbId = null;
  try {
    const findData = await findByImdb(meta.id, tmdbKey);
    if (meta.type === 'series' && findData?.tv_results?.length) {
      tmdbId = findData.tv_results[0].id;
    } else if (meta.type === 'movie' && findData?.movie_results?.length) {
      tmdbId = findData.movie_results[0].id;
    }
  } catch { /* ignore */ }

  if (!tmdbId) return meta;

  // RPDB y Fanart son independientes: antes se encadenaban y el peor caso
  // sumaba el timeout de RPDB + la resolución TVDB + el logo de Fanart.
  const rpdbPromise = rpdbKey
    ? isRpdbPosterAvailable(meta.type, tmdbId, language, rpdbKey)
      .then(ok => (ok ? getRpdbPosterUrl(meta.type, tmdbId, language, rpdbKey) : null))
      .catch(() => null)
    : Promise.resolve(null);

  const fanartPromise = fanartKey
    ? (async () => {
      const artType = meta.type === 'series' ? 'tv' : 'movie';

      // Fanart.tv usa TMDB IDs para películas, pero TVDB IDs para series.
      let artId = tmdbId;
      if (artType === 'tv') {
        artId = await getCached(
          `tvdb_${tmdbId}`,
          ART_CACHE_TTL,
          async () => {
            const externalIds = await getExternalIds(tmdbId, 'tv', tmdbKey);
            return externalIds?.tvdb_id || null;
          }
        ).catch(() => null);
      }

      if (!artId) return null;
      return getCached(
        `fanart_logo_${artType}_${artId}`,
        ART_CACHE_TTL,
        () => getFanartLogo(artId, language, fanartKey, artType)
      );
    })().catch(() => null)
    : Promise.resolve(null);

  const [rpdbUrl, logo] = await Promise.all([rpdbPromise, fanartPromise]);
  if (rpdbUrl) meta.poster = rpdbUrl;
  if (logo) meta.logo = logo;

  return meta;
}

export async function addWatchedCheckmarks(meta, accessToken, clientId) {
  if (!accessToken || !clientId) return meta;

  // Don't mutate the original
  const result = { ...meta, videos: meta.videos ? [...meta.videos] : undefined };

  try {
    // Solo se pide el historial del tipo que se está abriendo: el de series
    // (con extended=progress) es mucho más pesado que el de películas.
    if (meta.type === 'series') {
      if (!result.videos?.length) return result;

      const watchedShows = await fetchWatchedShows(accessToken, clientId);
      const watchedShow = watchedShows.find(s => s.show.ids.imdb === meta.id);
      if (watchedShow?.seasons) {
        const watchedEpisodes = new Set();
        for (const season of watchedShow.seasons) {
          if (season.episodes) {
            for (const ep of season.episodes) {
              watchedEpisodes.add(`${season.number}:${ep.number}`);
            }
          }
        }
        if (watchedEpisodes.size > 0) {
          result.videos = result.videos.map(v => {
            if (v.season != null && v.episode != null && watchedEpisodes.has(`${v.season}:${v.episode}`)) {
              return { ...v, title: `✔️ ${v.title}` };
            }
            return v;
          });
        }
      }
    } else if (meta.type === 'movie') {
      const watchedMovies = await fetchWatchedMovies(accessToken, clientId);
      const watchedMovie = watchedMovies.find(m => m.movie.ids.imdb === meta.id);
      if (watchedMovie && !result.name.startsWith('✔️ ')) {
        result.name = `✔️ ${result.name}`;
        // Si hay logo (Fanart), Stremio muestra la imagen en vez del título y
        // el ✔️ quedaría oculto. Sin logo, se ve el nombre con la marca.
        delete result.logo;
      }
    }
  } catch (err) {
    console.error(`[META] Checkmark error for ${meta.id}: ${err.message}`);
  }

  return result;
}

/**
 * Arte y checkmarks en paralelo. Antes eran secuenciales (RPDB → Fanart →
 * Trakt), así que el peor caso sumaba todos los timeouts.
 */
async function buildEnrichedMeta(base, config, accessToken, clientId) {
  const [art, checked] = await Promise.all([
    enrichWithArt({ ...base }, config),
    accessToken && clientId
      ? addWatchedCheckmarks({ ...base }, accessToken, clientId)
      : Promise.resolve(null)
  ]);

  if (!checked) return art;

  const merged = { ...checked };
  if (art.poster) merged.poster = art.poster;
  // addWatchedCheckmarks borra el logo de películas vistas para que se vea el
  // ✔️; en ese caso no lo re-agregamos.
  if (art.logo && !String(merged.name || '').startsWith('✔️ ')) merged.logo = art.logo;
  return merged;
}

// Unconfigured meta (no auth, no extra art)
router.get('/meta/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const language = 'es';

  try {
    const metaData = type === 'series'
      ? await getSeriesMeta(id, language)
      : await getMovieMeta(id, language);
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ meta: metaData || null });
  } catch (err) {
    console.error(`[META] Error: ${err.message}`);
    res.json({ meta: null });
  }
});

// Configured meta (with auth, RPDB, Fanart)
router.get([
  '/c/:configId/meta/:type/:id.json',
  '/:config/meta/:type/:id.json'
], async (req, res) => {
  const { type, id } = req.params;
  const resolved = await resolveRequestConfig(req);
  if (resolved.error) {
    return res.status(configErrorStatus(resolved.error)).json({
      meta: null,
      ...configErrorBody(resolved.error)
    });
  }
  const { config } = resolved;
  if (resolved.legacy) applyLegacyDeprecation(res, resolved.raw);

  const language = config.language || 'es';
  const accessToken = config.access_token;
  const clientId = config.clientId || config.client_id || process.env.TRAKT_CLIENT_ID;
  // El arte depende de las claves del usuario; los ✔️, del token. El resto de
  // la config (orden de catálogos, etc.) no cambia esta respuesta.
  const artFingerprint = hashToken([config.rpdbKey, config.fanartKey, config.tmdbKey].join('|'));
  const cacheKey = `cfg_${configCacheIdentity(resolved)}_meta_${hashToken(accessToken || 'anon')}_${artFingerprint}_${type}_${id}_${language}`;

  try {
    const payload = await getCached(cacheKey, META_ROUTE_TTL, async () => {
      const base = type === 'series'
        ? await getSeriesMeta(id, language, config.tmdbKey)
        : await getMovieMeta(id, language, config.tmdbKey);

      if (!base) return { meta: null };

      const metaData = await withTimeout(
        buildEnrichedMeta(base, config, accessToken, clientId),
        META_DEADLINE_MS,
        base
      );
      return { meta: metaData };
    }, {
      negativeTtl: 60,
      staleTtl: META_ROUTE_STALE_TTL,
      staleWhileRevalidate: true,
      isEmpty: value => !value?.meta
    });

    // El resultado depende del usuario (checkmarks) y cambia al marcar o
    // desmarcar en Trakt. `no-store` evita que Stremio (sobre todo la app de
    // PC) siga mostrando el estado viejo desde su caché local.
    res.set('Cache-Control', 'private, no-store');
    res.json(payload);
  } catch (err) {
    console.error(`[META] Error: ${err.message}`);
    res.json({ meta: null });
  }
});

export default router;
