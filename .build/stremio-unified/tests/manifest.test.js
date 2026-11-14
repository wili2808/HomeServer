import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'node:fs';
import '../tests/setup.js';
import { createManifest, createConfiguredManifest, ADDON_ID, CATALOG_TYPES } from '../src/manifest.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

describe('manifest', () => {
  it('usa un id estable y la versión del package', () => {
    const manifest = createManifest('https://addon.example.com');
    expect(manifest.id).toBe(ADDON_ID);
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.behaviorHints.configuration.link).toBe('https://addon.example.com/configure');
    expect(manifest.catalogs).toHaveLength(CATALOG_TYPES.length);
  });

  it('no filtra la config en el id', () => {
    const manifest = createConfiguredManifest('https://x', { catalogs: ['trending_movies'] });
    expect(manifest.id).toBe(ADDON_ID);
    expect(JSON.stringify(manifest)).not.toContain('trending_movies%');
  });

  it('filtra catálogos seleccionados', () => {
    const manifest = createConfiguredManifest('https://x', {
      catalogs: ['trending_movies', 'watchlist_series', 'inexistente']
    });
    expect(manifest.catalogs.map(c => c.id)).toEqual(['trending_movies', 'watchlist_series']);
    expect(manifest.behaviorHints.configurationRequired).toBe(false);
    expect(manifest.behaviorHints.configuration).toEqual({
      type: 'link',
      link: 'https://x/configure'
    });
  });

  it('si no hay selección devuelve todos', () => {
    const manifest = createConfiguredManifest('https://x', {});
    expect(manifest.catalogs).toHaveLength(CATALOG_TYPES.length);
  });
});
