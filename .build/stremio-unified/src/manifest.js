const CATALOG_TYPES = [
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

const BASE_MANIFEST = {
  id: 'com.homeserver.stremio',
  version: '0.2.0',
  name: 'HomeServer Unified',
  description: 'Catálogos Trakt, metadata en español y streams unificados',
  resources: ['catalog', 'meta', 'stream'],
  types: ['movie', 'series'],
  catalogs: CATALOG_TYPES.map(c => ({
    type: c.type,
    id: c.id,
    name: c.name,
    extra: [
      { name: 'skip', isRequired: false }
    ]
  })),
  idPrefixes: ['tt'],
  behaviorHints: {
    configurable: true,
    configurationRequired: true
  }
};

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

function decodeConfig(raw) {
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded.startsWith('{')) return JSON.parse(decoded);
    return JSON.parse(Buffer.from(decoded, 'base64').toString('utf8'));
  } catch {
    return {};
  }
}

export function createConfiguredManifest(serverUrl, rawConfig) {
  const config = decodeConfig(rawConfig);
  const selected = config.catalogs;
  const catalogs = selected && selected.length > 0
    ? CATALOG_TYPES.filter(c => selected.includes(c.id)).map(c => ({
        type: c.type,
        id: c.id,
        name: c.name,
        extra: [{ name: 'skip', isRequired: false }]
      }))
    : CATALOG_TYPES.map(c => ({
        type: c.type,
        id: c.id,
        name: c.name,
        extra: [{ name: 'skip', isRequired: false }]
      }));

  return {
    ...BASE_MANIFEST,
    id: `com.homeserver.stremio.${rawConfig}`,
    catalogs,
    behaviorHints: {
      ...BASE_MANIFEST.behaviorHints,
      configurationRequired: false,
      configuration: {
        type: 'link',
        link: `${serverUrl}/${rawConfig}/configure`
      }
    }
  };
}
