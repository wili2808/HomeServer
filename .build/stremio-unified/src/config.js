import { createHash } from 'node:crypto';
import { z } from 'zod';

/**
 * Config compartida del addon.
 *
 * La configuración viaja en la URL (modo legacy). Este módulo centraliza:
 *  - decodificación Base64/Base64URL o JSON
 *  - validación de esquema y tamaños máximos (evita DoS por configs gigantes)
 *  - hash estable para claves de caché y firmas
 *  - resolución de la URL pública (proxy/túnel)
 *
 * La migración a configId + cifrado en servidor está planificada en
 * docs/archive/09-Auditoria.md (SEC-01). Mientras tanto, nunca loguear el valor crudo.
 */

export const MAX_CONFIG_LENGTH = 24_000;

const ConfigSchema = z.object({
  // Trakt
  access_token: z.string().max(4096).optional(),
  refresh_token: z.string().max(4096).optional(),
  expires_at: z.union([z.number(), z.string().max(32)]).optional(),
  clientId: z.string().max(128).optional(),
  client_id: z.string().max(128).optional(),

  // APIs externas
  tmdbKey: z.string().max(128).optional(),
  rpdbKey: z.string().max(128).optional(),
  fanartKey: z.string().max(128).optional(),
  language: z.string().max(16).optional(),

  // AIOStreams
  aiostreamsConfig: z.string().max(256).optional(),
  aiostreamsB64: z.string().max(16_000).optional(),

  // Backends opcionales (solo si ALLOW_BACKEND_OVERRIDE=true)
  cometUrl: z.string().max(512).optional(),
  mediafusionUrl: z.string().max(512).optional(),
  useComet: z.boolean().optional(),
  useMediafusion: z.boolean().optional(),

  // Catálogos y UI
  catalogs: z.array(z.string().max(40)).max(20).optional(),
  streamOrder: z.array(z.string().max(40)).max(20).optional(),
  enableRatings: z.boolean().optional(),
  showCurrentRating: z.boolean().optional(),
  enableRemoveRating: z.boolean().optional(),
  autoMarkPlayed: z.boolean().optional(),
  keepLatestWatched: z.boolean().optional()
});

export const CONFIG_SCHEMA = ConfigSchema;

/**
 * Valida un objeto de configuración ya decodificado (API server-side, BD).
 * Descarta campos desconocidos y tipos inválidos.
 * @param {unknown} json
 * @returns {{ config: object, error: string|null }}
 */
export function validateConfig(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { config: {}, error: 'invalid_config' };
  }
  const result = ConfigSchema.safeParse(json);
  if (!result.success) {
    return { config: {}, error: 'invalid_config_schema' };
  }
  return { config: result.data, error: null };
}

/**
 * @param {string|undefined|null} raw
 * @returns {{ config: object, error: string|null }}
 */
export function parseConfig(raw) {
  if (!raw || typeof raw !== 'string') {
    return { config: {}, error: 'missing_config' };
  }
  if (raw.length > MAX_CONFIG_LENGTH) {
    return { config: {}, error: 'config_too_large' };
  }

  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Express ya suele haber decodificado el parámetro; seguimos con el valor crudo.
  }

  let json;
  try {
    if (decoded.trimStart().startsWith('{')) {
      json = JSON.parse(decoded);
    } else {
      const buf = Buffer.from(decoded, 'base64url');
      if (!buf.length) return { config: {}, error: 'invalid_config' };
      json = JSON.parse(buf.toString('utf8'));
    }
  } catch {
    return { config: {}, error: 'invalid_config' };
  }

  return validateConfig(json);
}

/**
 * Compatibilidad con llamadas antiguas.
 * @param {string|undefined|null} raw
 * @returns {object}
 */
export function decodeConfig(raw) {
  return parseConfig(raw).config;
}

/**
 * Hash estable (128 bits) para usar como clave de caché o firma.
 * No expone la config original (que puede contener secretos).
 * @param {string} raw
 * @returns {string}
 */
export function hashConfig(raw) {
  return createHash('sha256').update(String(raw ?? '')).digest('hex').slice(0, 32);
}

/**
 * Prefijo corto y no reversible para cachear datos por usuario sin guardar
 * el token completo en la clave de Redis.
 * @param {string} token
 * @returns {string}
 */
export function hashToken(token) {
  return createHash('sha256').update(String(token ?? '')).digest('hex').slice(0, 16);
}

/**
 * URL pública del addon. Prioriza PUBLIC_URL (túnel/proxy) y si no existe
 * usa el origen real de la request (respeta X-Forwarded-* con trust proxy).
 * @param {import('express').Request} [req]
 * @returns {string}
 */
export function publicBase(req) {
  const configured = (process.env.PUBLIC_URL || '').trim();
  if (configured) return configured.replace(/\/+$/, '');
  try {
    const host = req?.get?.('host');
    if (host) return `${req.protocol}://${host}`.replace(/\/+$/, '');
  } catch {
    // fallback abajo
  }
  const port = parseInt(process.env.PORT || '3334', 10);
  return `http://localhost:${port}`;
}

/**
 * Base usada para redirecciones OAuth.
 * @returns {string}
 */
export function serverBase() {
  return (process.env.PUBLIC_URL || process.env.SERVER_URL || '').replace(/\/+$/, '')
    || `http://localhost:${parseInt(process.env.PORT || '3334', 10)}`;
}

export const ALLOWED_BACKEND_OVERRIDE = () =>
  process.env.ALLOW_BACKEND_OVERRIDE === 'true' || process.env.ALLOW_BACKEND_OVERRIDE === '1';
