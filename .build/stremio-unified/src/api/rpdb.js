import { getCached } from '../middleware/cache.js';
import { intEnv } from '../lib/env.js';

const RPDB_BASE = 'https://api.ratingposterdb.com';
const RPDB_CHECK_TTL = 6 * 60 * 60;
// El póster es un extra: 1 s es suficiente para las cabeceras y evita sumar
// 2,5 s a /meta cuando RPDB está lento o bloqueando.
const RPDB_CHECK_TIMEOUT = intEnv('RPDB_TIMEOUT_MS', 1_000, { min: 200 });

export function getRpdbPosterUrl(type, tmdbId, language, apiKey) {
  if (!apiKey || !tmdbId) return null;
  const lang = language?.startsWith('es') ? 'es' : 'en';
  return `${RPDB_BASE}/${apiKey}/img/${type}/${tmdbId}.jpg?lang=${lang}`;
}

/**
 * Comprueba si RPDB sirve realmente el póster. La clave gratuita
 * (`t0-free-rpdb`) empezó a devolver 403, y un póster roto es peor que el de
 * TMDB. El resultado se cachea para no golpear RPDB en cada /meta.
 *
 * @returns {Promise<boolean>}
 */
export async function isRpdbPosterAvailable(type, tmdbId, language, apiKey) {
  const url = getRpdbPosterUrl(type, tmdbId, language, apiKey);
  if (!url) return false;

  return getCached(`rpdb_ok_${apiKey}_${type}_${tmdbId}`, RPDB_CHECK_TTL, async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(RPDB_CHECK_TIMEOUT) });
      // Sólo interesan las cabeceras: no descargamos la imagen.
      await res.body?.cancel();
      return res.ok;
    } catch {
      return false;
    }
  });
}
