import { postgresPool } from './postgres.js';
import { encryptConfig, decryptConfig, generateConfigId, isConfigId } from '../lib/crypto.js';
import { validateConfig } from '../config.js';
import { invalidateCache } from '../middleware/cache.js';
import { intEnv } from '../lib/env.js';

/**
 * Persistencia de configuraciones server-side (F03).
 *
 * Tabla `user_configs` en PostgreSQL cuando `DATABASE_URL` está definido.
 * Sin base de datos usa un Map en memoria (tests/desarrollo): las configs se
 * pierden al reiniciar, por eso en producción se exige Postgres.
 *
 * El valor guardado es el JSON validado y cifrado con AES-256-GCM. La lectura
 * descifra y vuelve a validar el esquema antes de entregarlo a las rutas.
 */

const DEFAULT_TTL_DAYS = intEnv('CONFIG_TTL_DAYS', 365, { min: 0, max: 3650 });
const LOOKUP_TTL_MS = intEnv('CONFIG_LOOKUP_CACHE_TTL_MS', 60_000, { min: 0, max: 600_000 });
const NEGATIVE_TTL_MS = Math.min(5_000, Math.max(0, LOOKUP_TTL_MS));
const MAX_LOOKUP_ENTRIES = 5_000;

const hasDatabase = () => Boolean(process.env.DATABASE_URL);

/** @type {Map<string, object>} filas en memoria (sin DATABASE_URL) */
const memoryRows = new Map();
/** @type {Map<string, {config?: object, error?: string, expiresAt: number}>} */
const lookupCache = new Map();
let warnedMemoryBackend = false;

function warnMemoryBackend() {
  if (warnedMemoryBackend || hasDatabase()) return;
  warnedMemoryBackend = true;
  if (process.env.NODE_ENV !== 'test') {
    console.warn('[CONFIG] Sin DATABASE_URL: las configs server-side viven en memoria y se pierden al reiniciar');
  }
}

function resolveExpiresAt({ ttlDays, ttlSeconds } = {}) {
  if (ttlSeconds !== undefined && ttlSeconds !== null) {
    const seconds = Number(ttlSeconds);
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid ttlSeconds');
    return seconds > 0 ? Date.now() + seconds * 1000 : null;
  }
  const days = ttlDays === undefined || ttlDays === null ? DEFAULT_TTL_DAYS : Number(ttlDays);
  if (!Number.isFinite(days) || days < 0) throw new Error('Invalid ttlDays');
  return days > 0 ? Date.now() + days * 86_400_000 : null;
}

function cacheSet(configId, entry) {
  if (lookupCache.has(configId)) lookupCache.delete(configId);
  lookupCache.set(configId, { ...entry, expiresAt: Date.now() + (entry.error ? NEGATIVE_TTL_MS : LOOKUP_TTL_MS) });
  while (lookupCache.size > MAX_LOOKUP_ENTRIES) {
    const oldest = lookupCache.keys().next().value;
    if (oldest === undefined) break;
    lookupCache.delete(oldest);
  }
}

function cacheGet(configId) {
  const entry = lookupCache.get(configId);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    lookupCache.delete(configId);
    return undefined;
  }
  return entry;
}

function rowToExpiry(row) {
  if (!row?.expires_at) return null;
  const value = row.expires_at instanceof Date
    ? row.expires_at.getTime()
    : new Date(row.expires_at).getTime();
  return Number.isFinite(value) ? value : null;
}

async function loadRow(configId) {
  if (!hasDatabase()) return memoryRows.get(configId) || null;
  const { rows } = await postgresPool.query(
    `SELECT config_id, encrypted_config, iv, auth_tag, revoked, expires_at
       FROM user_configs
      WHERE config_id = $1`,
    [configId]
  );
  return rows[0] || null;
}

/**
 * Crea una config cifrada y devuelve su identificador.
 * @param {object} config configuración ya validada o validable
 * @param {{ttlDays?: number, ttlSeconds?: number, userId?: string, deviceId?: string}} [options]
 * @returns {Promise<{configId: string, expiresAt: string|null}>}
 */
export async function createConfig(config, options = {}) {
  const { config: valid, error } = validateConfig(config);
  if (error) throw new Error(error);

  const expiresAtMs = resolveExpiresAt(options);
  const payload = JSON.stringify(valid);
  const encrypted = encryptConfig(payload);

  let configId = generateConfigId();
  // Colisión de 128 bits: probabilísticamente imposible, pero no cuesta nada.
  for (let attempt = 0; attempt < 5 && await loadRow(configId); attempt += 1) {
    configId = generateConfigId();
  }

  // Misma forma que una fila de Postgres: `loadRow`/`readConfig` no distinguen
  // el backend y así el fallback en memoria no cambia el contrato.
  const row = {
    config_id: configId,
    encrypted_config: encrypted.ciphertext,
    iv: encrypted.iv,
    auth_tag: encrypted.authTag,
    user_id: options.userId || null,
    device_id: options.deviceId || null,
    revoked: false,
    expires_at: expiresAtMs
  };

  if (hasDatabase()) {
    await postgresPool.query(
      `INSERT INTO user_configs
         (config_id, encrypted_config, iv, auth_tag, user_id, device_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        row.config_id,
        row.encrypted_config,
        row.iv,
        row.auth_tag,
        row.user_id,
        row.device_id,
        row.expires_at ? new Date(row.expires_at) : null
      ]
    );
  } else {
    warnMemoryBackend();
    memoryRows.set(row.config_id, row);
  }

  cacheSet(configId, { config: valid });
  return {
    configId,
    expiresAt: expiresAtMs ? new Date(expiresAtMs).toISOString() : null
  };
}

/**
 * Lee y descifra una config. Devuelve `{config:null}` si no existe, está
 * revocada o expiró.
 * @param {string} configId
 * @returns {Promise<{configId?: string, config?: object, error?: string}>}
 */
export async function readConfig(configId) {
  if (!isConfigId(configId)) return { config: null, error: 'not_found' };

  const cached = cacheGet(configId);
  if (cached) {
    return cached.error
      ? { config: null, error: cached.error }
      : { configId, config: { ...cached.config } };
  }

  let row;
  try {
    row = await loadRow(configId);
  } catch (err) {
    console.error(`[CONFIG] No se pudo leer la config: ${err.message}`);
    return { config: null, error: 'store_error' };
  }

  if (!row || row.revoked) {
    cacheSet(configId, { error: 'not_found' });
    return { config: null, error: 'not_found' };
  }

  const expiresAt = rowToExpiry(row);
  if (expiresAt !== null && Date.now() >= expiresAt) {
    cacheSet(configId, { error: 'expired' });
    return { config: null, error: 'expired' };
  }

  let raw;
  try {
    raw = decryptConfig(row.encrypted_config, row.iv, row.auth_tag);
  } catch {
    console.error('[CONFIG] No se pudo descifrar la config (clave incorrecta o dato corrupto)');
    return { config: null, error: 'decrypt_failed' };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { config: null, error: 'invalid_stored_config' };
  }

  const { config, error } = validateConfig(parsed);
  if (error) return { config: null, error: 'invalid_stored_config' };

  cacheSet(configId, { config });
  return { configId, config: { ...config } };
}

/**
 * Actualiza (re-cifra) una config existente. Devuelve false si no existe o fue revocada.
 * @param {string} configId
 * @param {object} config
 * @param {{ttlDays?: number, ttlSeconds?: number}} [options]
 * @returns {Promise<boolean>}
 */
export async function updateConfig(configId, config, options = {}) {
  if (!isConfigId(configId)) return false;
  const { config: valid, error } = validateConfig(config);
  if (error) throw new Error(error);

  const encrypted = encryptConfig(JSON.stringify(valid));
  const expiresAtMs = options.ttlDays === undefined && options.ttlSeconds === undefined
    ? undefined
    : resolveExpiresAt(options);

  if (hasDatabase()) {
    const base = [
      configId,
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.authTag
    ];
    let sql = `UPDATE user_configs
                  SET encrypted_config = $2,
                      iv = $3,
                      auth_tag = $4,
                      updated_at = NOW()`;
    if (expiresAtMs !== undefined) {
      sql += ', expires_at = $5';
      base.push(expiresAtMs ? new Date(expiresAtMs) : null);
    }
    sql += ' WHERE config_id = $1 AND revoked = FALSE';
    const { rowCount } = await postgresPool.query(sql, base);
    if (!rowCount) return false;
  } else {
    const row = memoryRows.get(configId);
    if (!row || row.revoked) return false;
    row.encrypted_config = encrypted.ciphertext;
    row.iv = encrypted.iv;
    row.auth_tag = encrypted.authTag;
    if (expiresAtMs !== undefined) row.expires_at = expiresAtMs;
  }

  clearConfigCache(configId);
  cacheSet(configId, { config: valid });
  return true;
}

/**
 * Revoca (soft delete) una config.
 * @param {string} configId
 * @returns {Promise<boolean>}
 */
export async function revokeConfig(configId) {
  if (!isConfigId(configId)) return false;

  if (hasDatabase()) {
    const { rowCount } = await postgresPool.query(
      `UPDATE user_configs
          SET revoked = TRUE, updated_at = NOW()
        WHERE config_id = $1 AND revoked = FALSE`,
      [configId]
    );
    if (!rowCount) return false;
  } else {
    const row = memoryRows.get(configId);
    if (!row || row.revoked) return false;
    row.revoked = true;
  }

  clearConfigCache(configId);
  return true;
}

/**
 * Invalida la copia en memoria y las respuestas cacheadas de esa config.
 * @param {string} configId
 */
export function clearConfigCache(configId) {
  lookupCache.delete(configId);
  if (isConfigId(configId)) invalidateCache(`cfg_${configId}_`);
}

/** @returns {{persistent: boolean, encryptionKey: boolean, ttlDays: number}} */
export function configStorageInfo() {
  return {
    persistent: hasDatabase(),
    encryptionKey: Boolean(process.env.CONFIG_ENCRYPTION_KEY),
    ttlDays: DEFAULT_TTL_DAYS
  };
}

/** Sólo para tests. */
export function __resetConfigStore() {
  memoryRows.clear();
  lookupCache.clear();
  warnedMemoryBackend = false;
}
