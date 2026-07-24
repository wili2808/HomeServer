const RPDB_BASE = 'https://api.ratingposterdb.com';

export function getRpdbPosterUrl(type, tmdbId, language, apiKey) {
  if (!apiKey || !tmdbId) return null;
  const lang = language?.startsWith('es') ? 'es' : 'en';
  return `${RPDB_BASE}/${apiKey}/img/${type}/${tmdbId}.jpg?lang=${lang}`;
}
