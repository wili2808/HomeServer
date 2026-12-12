import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import request from 'supertest';
import '../tests/setup.js';
import {
  deriveKey,
  encryptConfig,
  decryptConfig,
  generateConfigId,
  isConfigId
} from '../src/lib/crypto.js';
import {
  createConfig,
  readConfig,
  updateConfig,
  revokeConfig,
  __resetConfigStore
} from '../src/db/config-store.js';
import { createApp } from '../src/app.js';
import { clearMemoryCache } from '../src/middleware/cache.js';

const HEX_KEY = '0123456789abcdef'.repeat(4);

function toBase64Url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

describe('crypto (AES-256-GCM)', () => {
  it('deriva 32 bytes desde una clave hex de 64 caracteres', () => {
    const key = deriveKey(HEX_KEY);
    expect(key).toHaveLength(32);
    expect(deriveKey(HEX_KEY).equals(key)).toBe(true);
  });

  it('round-trip encrypt/decrypt', () => {
    const plaintext = JSON.stringify({ access_token: 'tok', tmdbKey: 'abc' });
    const { ciphertext, iv, authTag } = encryptConfig(plaintext);
    expect(ciphertext.toString('utf8')).not.toContain('tok');
    expect(decryptConfig(ciphertext, iv, authTag)).toBe(plaintext);
  });

  it('rechaza ciphertext o authTag manipulados', () => {
    const { ciphertext, iv, authTag } = encryptConfig('{"a":1}');
    const tampered = Buffer.from(ciphertext);
    tampered[0] ^= 0xff;
    expect(() => decryptConfig(tampered, iv, authTag)).toThrow();
    expect(() => decryptConfig(ciphertext, iv, Buffer.alloc(16))).toThrow();
  });

  it('genera configId de 128 bits, URL-safe y único', () => {
    const ids = new Set();
    for (let i = 0; i < 200; i += 1) {
      const id = generateConfigId();
      expect(id).toMatch(/^[0-9a-f]{32}$/);
      expect(id).not.toMatch(/[=+/]/);
      expect(isConfigId(id)).toBe(true);
      ids.add(id);
    }
    expect(ids.size).toBe(200);
    expect(isConfigId('no-es-un-id')).toBe(false);
  });
});

describe('config store', () => {
  beforeEach(() => {
    __resetConfigStore();
  });

  afterEach(() => {
    __resetConfigStore();
    clearMemoryCache();
    jest.useRealTimers();
  });

  it('crea, lee y descifra una config (round-trip con BD en memoria)', async () => {
    const original = { tmdbKey: 'tmdb-key', catalogs: ['trending_movies'], useComet: false };
    const { configId, expiresAt } = await createConfig(original);
    expect(isConfigId(configId)).toBe(true);
    expect(expiresAt).not.toBeNull();

    const read = await readConfig(configId);
    expect(read.error).toBeUndefined();
    expect(read.config).toEqual(original);
    // No comparte referencia: las rutas agregan campos privados `_...`.
    expect(read.config).not.toBe(original);
  });

  it('descarta campos desconocidos antes de cifrar', async () => {
    const { configId } = await createConfig({ tmdbKey: 'k', evil: 'x' });
    const { config } = await readConfig(configId);
    expect(config.tmdbKey).toBe('k');
    expect(config.evil).toBeUndefined();
  });

  it('rechaza configs inválidas', async () => {
    await expect(createConfig({ useComet: 'no' })).rejects.toThrow('invalid_config_schema');
    await expect(createConfig(null)).rejects.toThrow('invalid_config');
  });

  it('devuelve not_found para ids inexistentes o con formato inválido', async () => {
    expect((await readConfig('0'.repeat(32))).error).toBe('not_found');
    expect((await readConfig('ruta-invalida')).error).toBe('not_found');
  });

  it('actualiza la config y refleja el cambio al leer', async () => {
    const { configId } = await createConfig({ tmdbKey: 'viejo' });
    expect(await updateConfig(configId, { tmdbKey: 'nuevo' })).toBe(true);
    expect((await readConfig(configId)).config.tmdbKey).toBe('nuevo');
  });

  it('revoca (soft delete) y deja de servir la config', async () => {
    const { configId } = await createConfig({ tmdbKey: 'k' });
    expect(await revokeConfig(configId)).toBe(true);
    expect((await readConfig(configId)).error).toBe('not_found');
    expect(await revokeConfig(configId)).toBe(false);
  });

  it('expira automáticamente por TTL', async () => {
    jest.useFakeTimers();
    const { configId } = await createConfig({ tmdbKey: 'k' }, { ttlSeconds: 60 });
    expect((await readConfig(configId)).config.tmdbKey).toBe('k');

    jest.setSystemTime(Date.now() + 61_000);
    expect((await readConfig(configId)).error).toBe('expired');
  });

  it('update/revoke devuelven false para ids inexistentes', async () => {
    expect(await updateConfig('1'.repeat(32), { tmdbKey: 'k' })).toBe(false);
    expect(await revokeConfig('1'.repeat(32))).toBe(false);
  });
});

describe('API /api/config', () => {
  let app;

  beforeEach(() => {
    __resetConfigStore();
    app = createApp();
  });

  afterEach(() => {
    __resetConfigStore();
    clearMemoryCache();
  });

  it('POST crea la config y devuelve configId', async () => {
    const res = await request(app)
      .post('/api/config')
      .send({ config: { tmdbKey: 'k', catalogs: ['trending_movies'] } })
      .expect(201);
    expect(isConfigId(res.body.configId)).toBe(true);

    const read = await request(app).get(`/api/config/${res.body.configId}`).expect(200);
    expect(read.body.config.tmdbKey).toBe('k');
  });

  it('POST valida el esquema y el TTL', async () => {
    await request(app).post('/api/config').send({ config: { useComet: 'no' } }).expect(400);
    await request(app).post('/api/config').send({ config: {}, ttlDays: -1 }).expect(400);
    await request(app).post('/api/config').send({ config: {}, ttlDays: 99999 }).expect(400);
  });

  it('GET/PATCH/DELETE funcionan y DELETE revoca', async () => {
    const created = await request(app)
      .post('/api/config')
      .send({ config: { tmdbKey: 'k' } })
      .expect(201);
    const { configId } = created.body;

    await request(app).patch(`/api/config/${configId}`).send({ config: { tmdbKey: 'k2' } }).expect(200);
    const read = await request(app).get(`/api/config/${configId}`).expect(200);
    expect(read.body.config.tmdbKey).toBe('k2');

    await request(app).delete(`/api/config/${configId}`).expect(200);
    await request(app).get(`/api/config/${configId}`).expect(404);
    await request(app).patch(`/api/config/${configId}`).send({ config: {} }).expect(404);
  });

  it('GET de un id inexistente devuelve 404', async () => {
    await request(app).get(`/api/config/${'a'.repeat(32)}`).expect(404);
  });
});

describe('rutas /c/:configId y compatibilidad legacy', () => {
  let app;
  let configId;
  let originalFetch;

  beforeEach(async () => {
    __resetConfigStore();
    app = createApp();
    const created = await createConfig({
      tmdbKey: 'k',
      catalogs: ['trending_movies', 'watchlist_movies'],
      language: 'es'
    });
    configId = created.configId;

    originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => []
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    __resetConfigStore();
    clearMemoryCache();
  });

  it('sirve el manifest desde /c/:configId con id estable', async () => {
    const res = await request(app).get(`/c/${configId}/manifest.json`).expect(200);
    expect(res.body.id).toBe('com.homeserver.stremio');
    expect(res.body.catalogs.map(c => c.id)).toEqual(['trending_movies', 'watchlist_movies']);
    expect(res.headers.deprecation).toBeUndefined();
    expect(res.headers['cache-control']).toContain('max-age=300');
  });

  it('devuelve 404 para configId desconocido', async () => {
    const res = await request(app).get(`/c/${'b'.repeat(32)}/manifest.json`).expect(404);
    expect(res.body.error).toBe('Configuration not found');
  });

  it('mantiene la URL legacy con header Deprecation', async () => {
    const raw = toBase64Url({ catalogs: ['trending_movies'] });
    const res = await request(app).get(`/${raw}/manifest.json`).expect(200);
    expect(res.body.catalogs.map(c => c.id)).toEqual(['trending_movies']);
    expect(res.headers.deprecation).toBe('true');
    expect(res.headers.warning).toContain('299');
  });

  it('sirve catálogo, meta y stream desde /c/:configId', async () => {
    const catalog = await request(app).get(`/c/${configId}/catalog/movie/trending_movies.json`).expect(200);
    expect(catalog.body.metas).toEqual([]);

    await request(app).get(`/c/${configId}/meta/movie/tt0111161.json`).expect(200);
    await request(app).get(`/c/${configId}/stream/movie/tt0111161.json`).expect(200);
  });

  it('HEAD /c/:configId/trakt-action devuelve 405 y GET sin firma 403', async () => {
    await request(app).head(`/c/${configId}/trakt-action?action=watched&type=movie&imdbId=tt0111161`).expect(405);
    await request(app)
      .get(`/c/${configId}/trakt-action?action=watched&type=movie&imdbId=tt0111161`)
      .expect(403);
  });

  it('la config revocada deja de servir el manifest', async () => {
    await revokeConfig(configId);
    await request(app).get(`/c/${configId}/manifest.json`).expect(404);
  });
});
