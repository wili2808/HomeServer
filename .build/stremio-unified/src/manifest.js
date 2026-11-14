import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const ADDON_ID = 'com.homeserver.stremio';

export const CATALOG_TYPES = [
  { id: 'trending_movies', type: 'movie', name: 'Tendencias - Películas' },
  { id: 'trending_series', type: 'series', name: 'Tendencias - Series' },
  { id: 'popular_movies', type: 'movie', name: 'Populares - Películas' },
  { id: 'popular_series', type: 'series', name: 'Populares - Series' },
  { id: 'watchlist_movies', type: 'movie', name: 'Watchlist - Películas' },
  { id: 'watchlist_series', type: 'series', name: 'Watchlist - Series' },
  { id: 'recommendations_movies', type: 'movie', name: 'Recomendadas - Películas' },
  { id: 'recommendations_series', type: 'series', name: 'Recomendadas - Series' },
  { id: 'watched_movies', type: 'movie', name: 'Visto - Películas' },
  { id: 'watched_series', type: 'series', name: 'Visto - Series' }
];

const CATALOG_EXTRA = [{ name: 'skip', isRequired: false }];

const BASE_MANIFEST = {
  id: ADDON_ID,
  version: pkg.version,
  name: 'HomeServer Unified',
  description: 'Catálogos Trakt, metadata en español y streams unificados',
  resources: ['catalog', 'meta', 'stream'],
  types: ['movie', 'series'],
  catalogs: CATALOG_TYPES.map(c => ({
    type: c.type,
    id: c.id,
    name: c.name,
    extra: CATALOG_EXTRA
  })),
  idPrefixes: ['tt'],
  behaviorHints: {
    configurable: true,
    configurationRequired: true
  }
};

/**
 * @param {string} serverUrl
 * @returns {object}
 */
export function createManifest(serverUrl) {
  return {
    ...BASE_MANIFEST,
    behaviorHints: {
      ...BASE_MANIFEST.behaviorHints,
      configuration: {
        type: 'link',
        link: `${serverUrl}/configure`
      }
    }
  };
}

/**
 * Manifest con los catálogos elegidos. El `id` se mantiene estable para que
 * Stremio no trate cada configuración como un addon distinto.
 *
 * @param {string} serverUrl
 * @param {object} config configuración ya validada
 * @returns {object}
 */
export function createConfiguredManifest(serverUrl, config = {}) {
  const selected = Array.isArray(config.catalogs) ? config.catalogs : null;
  const catalogs = selected && selected.length > 0
    ? CATALOG_TYPES
        .filter(c => selected.includes(c.id))
        .map(c => ({ type: c.type, id: c.id, name: c.name, extra: CATALOG_EXTRA }))
    : CATALOG_TYPES.map(c => ({ type: c.type, id: c.id, name: c.name, extra: CATALOG_EXTRA }));

  return {
    ...BASE_MANIFEST,
    catalogs,
    behaviorHints: {
      ...BASE_MANIFEST.behaviorHints,
      configurationRequired: false,
      // El botón "Configure" de Stremio necesita un link válido. Apunta a la
      // página genérica: la config viaja en la URL del manifest, no acá.
      configuration: {
        type: 'link',
        link: `${serverUrl}/configure`
      }
    }
  };
}
