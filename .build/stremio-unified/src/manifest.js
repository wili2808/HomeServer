const BASE_MANIFEST = {
  id: 'com.homeserver.stremio',
  version: '0.1.0',
  name: 'HomeServer Unified',
  description: 'Catálogos Trakt, metadata en español y streams unificados',
  resources: ['catalog', 'meta', 'stream'],
  types: ['movie', 'series'],
  catalogs: [],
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

export function createConfiguredManifest(serverUrl, config) {
  return {
    ...BASE_MANIFEST,
    id: `com.homeserver.stremio.${config}`,
    behaviorHints: {
      ...BASE_MANIFEST.behaviorHints,
      configurationRequired: false,
      configuration: {
        type: 'link',
        link: `${serverUrl}/configured/${config}/configure`
      }
    }
  };
}
