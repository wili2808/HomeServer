const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

async function tmdbFetch(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': CHROME_UA, 'Accept': 'application/json' }
  });
  if (!res.ok) return null;
  return res.json();
}

export function getTmdbKey() {
  return process.env.TMDB_API_KEY;
}

export async function findByImdb(imdbId, apiKey) {
  const key = apiKey || getTmdbKey();
  if (!key) return null;
  return tmdbFetch(`${TMDB_API}/find/${imdbId}?external_source=imdb_id&api_key=${key}`);
}

export async function getExternalIds(tmdbId, type = 'tv', apiKey) {
  const key = apiKey || getTmdbKey();
  if (!key || !tmdbId) return null;
  return tmdbFetch(`${TMDB_API}/${type}/${tmdbId}/external_ids?api_key=${key}`);
}

export async function getMovieByTmdbId(tmdbId, apiKey, language = 'es') {
  const key = apiKey || getTmdbKey();
  if (!key) return null;
  const detail = await tmdbFetch(`${TMDB_API}/movie/${tmdbId}?language=${language}&api_key=${key}`);
  if (!detail) return null;
  return {
    id: detail.imdb_id,
    type: 'movie',
    name: detail.title,
    poster: detail.poster_path ? `${TMDB_IMG}/w500${detail.poster_path}` : undefined,
    background: detail.backdrop_path ? `${TMDB_IMG}/original${detail.backdrop_path}` : undefined,
    description: detail.overview,
    releaseInfo: detail.release_date || '',
    posterShape: 'poster',
    imdbRating: detail.vote_average?.toFixed(1),
    genres: (detail.genres || []).map(g => g.name),
    runtime: detail.runtime ? `${detail.runtime} min` : undefined
  };
}

export async function getSeriesByTmdbId(tmdbId, apiKey, language = 'es') {
  const key = apiKey || getTmdbKey();
  if (!key) return null;
  const detail = await tmdbFetch(`${TMDB_API}/tv/${tmdbId}?language=${language}&api_key=${key}`);
  if (!detail) return null;
  return {
    id: detail.external_ids?.imdb_id || `tmdb:${tmdbId}`,
    type: 'series',
    name: detail.name,
    poster: detail.poster_path ? `${TMDB_IMG}/w500${detail.poster_path}` : undefined,
    background: detail.backdrop_path ? `${TMDB_IMG}/original${detail.backdrop_path}` : undefined,
    description: detail.overview,
    releaseInfo: detail.first_air_date || '',
    posterShape: 'poster',
    imdbRating: detail.vote_average?.toFixed(1),
    genres: (detail.genres || []).map(g => g.name),
    runtime: detail.episode_run_time?.[0] ? `${detail.episode_run_time[0]} min` : undefined
  };
}

export async function getSeriesMeta(imdbId, language = 'es') {
  const key = getTmdbKey();
  if (!key) return null;

  const findData = await findByImdb(imdbId);
  if (!findData?.tv_results?.length) return null;

  const tmdbId = findData.tv_results[0].id;
  const detail = await tmdbFetch(`${TMDB_API}/tv/${tmdbId}?language=${language}&api_key=${key}`);
  if (!detail) return null;

  const seasonPromises = (detail.seasons || [])
    .filter(s => s.season_number > 0)
    .map(s =>
      tmdbFetch(`${TMDB_API}/tv/${tmdbId}/season/${s.season_number}?language=${language}&api_key=${key}`)
    );
  const seasonData = (await Promise.all(seasonPromises)).filter(Boolean);

  const videos = [];
  for (const season of seasonData) {
    for (const ep of (season.episodes || [])) {
      videos.push({
        id: `${imdbId}:${season.season_number}:${ep.episode_number}`,
        title: ep.name || `Episode ${ep.episode_number}`,
        released: ep.air_date ? `${ep.air_date}T00:00:00.000Z` : undefined,
        season: season.season_number,
        episode: ep.episode_number,
        thumbnail: ep.still_path ? `${TMDB_IMG}/w300${ep.still_path}` : undefined,
        overview: ep.overview
      });
    }
  }

  return {
    id: imdbId,
    type: 'series',
    name: detail.name,
    poster: detail.poster_path ? `${TMDB_IMG}/w500${detail.poster_path}` : undefined,
    background: detail.backdrop_path ? `${TMDB_IMG}/original${detail.backdrop_path}` : undefined,
    description: detail.overview,
    releaseInfo: detail.first_air_date || '',
    posterShape: 'poster',
    imdbRating: detail.vote_average?.toFixed(1),
    genres: (detail.genres || []).map(g => g.name),
    runtime: detail.episode_run_time?.[0] ? `${detail.episode_run_time[0]} min` : undefined,
    videos
  };
}

export async function getMovieMeta(imdbId, language = 'es') {
  const key = getTmdbKey();
  if (!key) return null;

  const findData = await findByImdb(imdbId);
  if (!findData?.movie_results?.length) return null;

  const tmdbId = findData.movie_results[0].id;
  const detail = await tmdbFetch(`${TMDB_API}/movie/${tmdbId}?language=${language}&api_key=${key}`);
  if (!detail) return null;

  return {
    id: imdbId,
    type: 'movie',
    name: detail.title,
    poster: detail.poster_path ? `${TMDB_IMG}/w500${detail.poster_path}` : undefined,
    background: detail.backdrop_path ? `${TMDB_IMG}/original${detail.backdrop_path}` : undefined,
    description: detail.overview,
    releaseInfo: detail.release_date || '',
    posterShape: 'poster',
    imdbRating: detail.vote_average?.toFixed(1),
    genres: (detail.genres || []).map(g => g.name),
    runtime: detail.runtime ? `${detail.runtime} min` : undefined
  };
}
