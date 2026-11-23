import { getCached } from '../middleware/cache.js';
import { hashToken } from '../config.js';
import { limitedFetch, tmdbLimiter } from '../lib/limiter.js';

const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';
const tmdbRequest = limitedFetch(tmdbLimiter);

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

const FIND_TTL = 30 * 24 * 60 * 60;   // 30 días
const META_TTL = 24 * 60 * 60;        // 24 h
const CATALOG_TTL = 7 * 24 * 60 * 60; // 7 días

async function tmdbFetch(url, attempt = 0) {
  try {
    const res = await tmdbRequest(url, {
      headers: { 'User-Agent': CHROME_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    if (res.status === 429 && attempt < 1) {
      await new Promise(resolve => setTimeout(resolve, 500));
      return tmdbFetch(url, attempt + 1);
    }
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function keyTag(apiKey) {
  return hashToken(apiKey || '');
}

function image(path, size) {
  return path ? `${TMDB_IMG}/${size}${path}` : undefined;
}

export function getTmdbKey() {
  return process.env.TMDB_API_KEY;
}

export async function findByImdb(imdbId, apiKey) {
  const key = apiKey || getTmdbKey();
  if (!key || !imdbId) return null;
  return getCached(
    `tmdb_find_${imdbId}_${keyTag(key)}`,
    FIND_TTL,
    () => tmdbFetch(`${TMDB_API}/find/${imdbId}?external_source=imdb_id&api_key=${key}`)
  );
}

export async function getExternalIds(tmdbId, type = 'tv', apiKey) {
  const key = apiKey || getTmdbKey();
  if (!key || !tmdbId) return null;
  return getCached(
    `tmdb_ext_${type}_${tmdbId}_${keyTag(key)}`,
    FIND_TTL,
    () => tmdbFetch(`${TMDB_API}/${type}/${tmdbId}/external_ids?api_key=${key}`)
  );
}

export async function getMovieByTmdbId(tmdbId, apiKey, language = 'es') {
  const key = apiKey || getTmdbKey();
  if (!key || !tmdbId) return null;
  return getCached(
    `tmdb_movie_${tmdbId}_${language}_${keyTag(key)}`,
    CATALOG_TTL,
    async () => {
      const detail = await tmdbFetch(
        `${TMDB_API}/movie/${tmdbId}?language=${language}&append_to_response=external_ids&include_image_language=${language},en,null&api_key=${key}`
      );
      if (!detail) return null;
      return {
        id: detail.imdb_id || null,
        type: 'movie',
        name: detail.title,
        poster: image(detail.poster_path, 'w500'),
        background: image(detail.backdrop_path, 'w1280'),
        description: detail.overview,
        releaseInfo: detail.release_date || '',
        posterShape: 'poster',
        imdbRating: detail.vote_average?.toFixed(1),
        genres: (detail.genres || []).map(g => g.name),
        runtime: detail.runtime ? `${detail.runtime} min` : undefined
      };
    }
  );
}

export async function getSeriesByTmdbId(tmdbId, apiKey, language = 'es') {
  const key = apiKey || getTmdbKey();
  if (!key || !tmdbId) return null;
  return getCached(
    `tmdb_series_${tmdbId}_${language}_${keyTag(key)}`,
    CATALOG_TTL,
    async () => {
      const detail = await tmdbFetch(
        `${TMDB_API}/tv/${tmdbId}?language=${language}&append_to_response=external_ids&include_image_language=${language},en,null&api_key=${key}`
      );
      if (!detail) return null;
      return {
        id: detail.external_ids?.imdb_id || null,
        type: 'series',
        name: detail.name,
        poster: image(detail.poster_path, 'w500'),
        background: image(detail.backdrop_path, 'w1280'),
        description: detail.overview,
        releaseInfo: detail.first_air_date || '',
        posterShape: 'poster',
        imdbRating: detail.vote_average?.toFixed(1),
        genres: (detail.genres || []).map(g => g.name),
        runtime: detail.episode_run_time?.[0] ? `${detail.episode_run_time[0]} min` : undefined
      };
    }
  );
}

export async function getSeriesMeta(imdbId, language = 'es', apiKey) {
  const key = apiKey || getTmdbKey();
  if (!key || !imdbId) return null;

  return getCached(
    `tmdb_meta_series_${imdbId}_${language}_${keyTag(key)}`,
    META_TTL,
    async () => {
      const findData = await findByImdb(imdbId, key);
      if (!findData?.tv_results?.length) return null;

      const tmdbId = findData.tv_results[0].id;
      const detail = await tmdbFetch(
        `${TMDB_API}/tv/${tmdbId}?language=${language}&append_to_response=external_ids&include_image_language=${language},en,null&api_key=${key}`
      );
      if (!detail) return null;

      const seasonNumbers = (detail.seasons || [])
        .filter(s => s.season_number > 0)
        .map(s => s.season_number);

      const seasonData = (await mapLimit(seasonNumbers, 6, season =>
        tmdbFetch(`${TMDB_API}/tv/${tmdbId}/season/${season}?language=${language}&api_key=${key}`)
      )).filter(Boolean);

      const videos = [];
      for (const season of seasonData) {
        for (const ep of (season.episodes || [])) {
          videos.push({
            id: `${imdbId}:${season.season_number}:${ep.episode_number}`,
            title: ep.name || `Episode ${ep.episode_number}`,
            released: ep.air_date ? `${ep.air_date}T00:00:00.000Z` : undefined,
            season: season.season_number,
            episode: ep.episode_number,
            thumbnail: image(ep.still_path, 'w300'),
            overview: ep.overview
          });
        }
      }

      return {
        id: imdbId,
        type: 'series',
        name: detail.name,
        poster: image(detail.poster_path, 'w500'),
        background: image(detail.backdrop_path, 'w1280'),
        description: detail.overview,
        releaseInfo: detail.first_air_date || '',
        posterShape: 'poster',
        imdbRating: detail.vote_average?.toFixed(1),
        genres: (detail.genres || []).map(g => g.name),
        runtime: detail.episode_run_time?.[0] ? `${detail.episode_run_time[0]} min` : undefined,
        videos
      };
    }
  );
}

export async function getMovieMeta(imdbId, language = 'es', apiKey) {
  const key = apiKey || getTmdbKey();
  if (!key || !imdbId) return null;

  return getCached(
    `tmdb_meta_movie_${imdbId}_${language}_${keyTag(key)}`,
    META_TTL,
    async () => {
      const findData = await findByImdb(imdbId, key);
      if (!findData?.movie_results?.length) return null;

      const tmdbId = findData.movie_results[0].id;
      const detail = await tmdbFetch(
        `${TMDB_API}/movie/${tmdbId}?language=${language}&append_to_response=external_ids&include_image_language=${language},en,null&api_key=${key}`
      );
      if (!detail) return null;

      return {
        id: imdbId,
        type: 'movie',
        name: detail.title,
        poster: image(detail.poster_path, 'w500'),
        background: image(detail.backdrop_path, 'w1280'),
        description: detail.overview,
        releaseInfo: detail.release_date || '',
        posterShape: 'poster',
        imdbRating: detail.vote_average?.toFixed(1),
        genres: (detail.genres || []).map(g => g.name),
        runtime: detail.runtime ? `${detail.runtime} min` : undefined
      };
    }
  );
}

/**
 * Ejecuta `fn` sobre `items` con concurrencia limitada.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;
  const workers = new Array(Math.min(limit, items.length || 1)).fill(null).map(async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current]);
    }
  });
  await Promise.all(workers);
  return results;
}
