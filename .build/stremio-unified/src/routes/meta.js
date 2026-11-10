import { Router } from 'express';
import { getSeriesMeta, getMovieMeta, findByImdb, getExternalIds } from '../api/tmdb.js';
import { fetchWatchedData } from '../api/trakt.js';
import { getFanartLogo } from '../api/fanart.js';
import { getRpdbPosterUrl } from '../api/rpdb.js';
import { getCached } from '../middleware/cache.js';

const router = Router();

const TMDB_IMG = 'https://image.tmdb.org/t/p';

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

// 24h cache for TMDB metadata (series with videos)
const META_CACHE_TTL = 24 * 60 * 60;
// 7d cache for posters/logos (they rarely change)
const ART_CACHE_TTL = 7 * 24 * 60 * 60;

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

  if (tmdbId) {
    if (rpdbKey) {
      const rpdbUrl = getRpdbPosterUrl(meta.type, tmdbId, language, rpdbKey);
      if (rpdbUrl) meta.poster = rpdbUrl;
    }
    if (fanartKey) {
      const artType = meta.type === 'series' ? 'tv' : 'movie';

      // Fanart.tv uses TMDB IDs for movies, but TVDB IDs for series.
      let artId = tmdbId;
      if (artType === 'tv') {
        artId = await getCached(
          `tvdb_${tmdbId}`,
          ART_CACHE_TTL,
          async () => {
            const externalIds = await getExternalIds(tmdbId, 'tv', tmdbKey);
            return externalIds?.tvdb_id || null;
          }
        );
      }

      if (artId) {
        const logo = await getCached(
          `fanart_logo_${artType}_${artId}`,
          ART_CACHE_TTL,
          () => getFanartLogo(artId, language, fanartKey, artType)
        );
        if (logo) meta.logo = logo;
      }
    }
  }

  return meta;
}

async function addWatchedCheckmarks(meta, accessToken, clientId) {
  if (!accessToken || !clientId) return meta;

  // Don't mutate the original
  const result = { ...meta, videos: meta.videos ? [...meta.videos] : undefined };

  try {
    const watchedData = await fetchWatchedData(accessToken, clientId);

    if (meta.type === 'series' && result.videos) {
      const watchedShow = watchedData.shows.find(s => s.show.ids.imdb === meta.id);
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
      const watchedMovie = watchedData.movies.find(m => m.movie.ids.imdb === meta.id);
      if (watchedMovie) {
        result.name = `✔️ ${result.name}`;
      }
    }
  } catch (err) {
    console.error(`[META] Checkmark error for ${meta.id}: ${err.message}`);
  }

  return result;
}

// Unconfigured meta (no auth, no extra art)
router.get('/meta/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const language = 'es';

  try {
    const metaData = type === 'series'
      ? await getSeriesMeta(id, language)
      : await getMovieMeta(id, language);
    res.json({ meta: metaData || null });
  } catch (err) {
    console.error(`[META] Error: ${err.message}`);
    res.json({ meta: null });
  }
});

// Configured meta (with auth, RPDB, Fanart)
router.get('/:config/meta/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const config = decodeConfig(req.params.config);
  const language = config.language || 'es';
  const accessToken = config.access_token;
  const clientId = config.clientId || config.client_id || process.env.TRAKT_CLIENT_ID;

  try {
    const cacheKey = `meta_${id}_${type}_${language}`;

    let metaData = await getCached(cacheKey, META_CACHE_TTL, async () => {
      return type === 'series'
        ? await getSeriesMeta(id, language)
        : await getMovieMeta(id, language);
    });

    if (!metaData) {
      return res.json({ meta: null });
    }

    metaData = await enrichWithArt({ ...metaData }, config);

    if (accessToken && clientId) {
      metaData = await addWatchedCheckmarks(metaData, accessToken, clientId);
    }

    res.json({ meta: metaData });
  } catch (err) {
    console.error(`[META] Error: ${err.message}`);
    res.json({ meta: null });
  }
});

export default router;
