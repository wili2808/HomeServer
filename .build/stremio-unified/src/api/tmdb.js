const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';

export function getTmdbKey() {
  return process.env.TMDB_API_KEY;
}

export async function findByImdb(imdbId) {
  const key = getTmdbKey();
  if (!key) throw new Error('TMDB_API_KEY not set');
  const res = await fetch(
    `${TMDB_API}/find/${imdbId}?external_source=imdb_id&api_key=${key}`
  );
  if (!res.ok) return null;
  return res.json();
}

export async function getSeriesMeta(imdbId, language = 'es') {
  const key = getTmdbKey();
  if (!key) return null;

  const findData = await findByImdb(imdbId);
  if (!findData?.tv_results?.length) return null;

  const tmdbId = findData.tv_results[0].id;
  const detailRes = await fetch(
    `${TMDB_API}/tv/${tmdbId}?language=${language}&api_key=${key}`
  );
  if (!detailRes.ok) return null;
  const detail = await detailRes.json();

  const seasonPromises = (detail.seasons || [])
    .filter(s => s.season_number > 0)
    .map(s =>
      fetch(`${TMDB_API}/tv/${tmdbId}/season/${s.season_number}?language=${language}&api_key=${key}`)
        .then(r => r.ok ? r.json() : null)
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
  const detailRes = await fetch(
    `${TMDB_API}/movie/${tmdbId}?language=${language}&api_key=${key}`
  );
  if (!detailRes.ok) return null;
  const detail = await detailRes.json();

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
