import { hashConfig, parseConfig, publicBase } from '../config.js';
import { readConfig } from '../db/config-store.js';

/**
 * Resolución uniforme de la config de una request.
 *
 * - `/c/:configId/...`  → config cifrada en el servidor (F03).
 * - `/:config/...`      → Base64/JSON en la URL (legacy, deprecado).
 *
 * Las rutas llaman a `resolveRequestConfig` y aplican el mismo manejo de
 * errores con `configErrorStatus`/`configErrorBody`.
 */

const LEGACY_WARN_INTERVAL_MS = 10 * 60 * 1000;
const MAX_LEGACY_WARN_ENTRIES = 500;
/** @type {Map<string, number>} hash corto -> último aviso */
const lastLegacyWarning = new Map();

/**
 * @param {string} raw
 */
function warnLegacyOnce(raw) {
  const key = hashConfig(raw).slice(0, 8);
  const now = Date.now();
  const last = lastLegacyWarning.get(key) || 0;
  if (now - last < LEGACY_WARN_INTERVAL_MS) return;
  lastLegacyWarning.set(key, now);
  while (lastLegacyWarning.size > MAX_LEGACY_WARN_ENTRIES) {
    const oldest = lastLegacyWarning.keys().next().value;
    if (oldest === undefined) break;
    lastLegacyWarning.delete(oldest);
  }
  console.warn(`[CONFIG] URL legacy en uso cfg=${key}; reconfigurá para obtener /c/<configId>/…`);
}

/**
 * Marca la respuesta legacy como deprecada (30 días de convivencia).
 * @param {import('express').Response} res
 * @param {string} raw
 */
export function applyLegacyDeprecation(res, raw) {
  res.set('Deprecation', 'true');
  res.set('Warning', '299 - "Legacy config URLs are deprecated; reconfigure to use /c/<configId>/"');
  warnLegacyOnce(raw);
}

/**
 * @param {import('express').Request} req
 * @returns {Promise<{config:object,error:string|null,configId?:string|null,raw?:string,legacy?:boolean}>}
 */
export async function resolveRequestConfig(req) {
  const configId = req.params?.configId;
  if (configId) {
    const result = await readConfig(configId);
    if (!result.config) {
      return { config: {}, error: result.error || 'not_found', configId, legacy: false };
    }
    return { config: result.config, error: null, configId, legacy: false };
  }

  const raw = req.params?.configParam ?? req.params?.config;
  const { config, error } = parseConfig(raw);
  if (error) return { config: {}, error, raw, legacy: true };
  return { config, error: null, configId: null, raw, legacy: true };
}

/**
 * Decora la config con lo que necesitan las acciones de Trakt: base pública,
 * hash estable para firmar y el path real (`/c/<id>` o `/<base64>`).
 * @param {import('express').Request} req
 * @param {object} config
 * @param {{configId?: string|null, raw?: string}} resolved
 */
export function decorateForActions(req, config, { configId, raw }) {
  config._serverUrl = publicBase(req);
  config._configHash = hashConfig(configId || raw || '');
  config._configPath = configId ? `/c/${configId}` : `/${raw || ''}`;
  return config;
}

/**
 * Identidad estable para claves de caché e invalidación.
 * @param {{configId?: string|null, raw?: string}} resolved
 * @returns {string}
 */
export function configCacheIdentity({ configId, raw }) {
  return configId ? configId : `legacy_${hashConfig(raw || '')}`;
}

/**
 * @param {string|null|undefined} error
 * @returns {number}
 */
export function configErrorStatus(error) {
  if (error === 'store_error') return 503;
  if (error === 'not_found' || error === 'expired' || error === 'revoked') return 404;
  if (error === 'decrypt_failed' || error === 'invalid_stored_config') return 500;
  return 400;
}

/**
 * @param {string|null|undefined} error
 * @returns {{error: string}}
 */
export function configErrorBody(error) {
  if (error === 'store_error') return { error: 'Configuration store unavailable' };
  if (error === 'not_found' || error === 'expired' || error === 'revoked') {
    return { error: 'Configuration not found' };
  }
  if (error === 'decrypt_failed' || error === 'invalid_stored_config') {
    return { error: 'Configuration unavailable' };
  }
  return { error: 'Invalid configuration' };
}
