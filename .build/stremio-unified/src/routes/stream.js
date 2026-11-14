import { Router } from 'express';
import { getCached } from '../middleware/cache.js';
import { buildActions } from './trakt-sync.js';
import { parseConfig, hashConfig, publicBase, ALLOWED_BACKEND_OVERRIDE } from '../config.js';

const router = Router();

const AIOSTREAMS_BASE = process.env.AIOSTREAMS_URL || 'http://localhost:3338';
const COMET_BASE = process.env.COMET_URL || 'http://localhost:3336';
const MF_BASE = process.env.MEDIAFUSION_URL || 'http://localhost:3337';

const STREAM_CACHE_TTL = 10 * 60;
const TOTAL_TIMEOUT = 12_000;
const HEDGE_DELAY = 2_500;
// Si AIOStreams no respondió pasado el hedge + esta gracia, devolvemos el
// fallback ya recolectado en lugar de esperar hasta TOTAL_TIMEOUT.
const AIO_GRACE_MS = 3_500;
const USER_AGENT = 'HomeServerUnified/0.3 (+self-hosted)';
// Los backends (sobre todo Comet) devuelven miles de torrents por título.
// Stremio, y en especial la TV, se cuelga renderizando listas así.
const MAX_STREAMS = Math.max(10, parseInt(process.env.MAX_STREAMS || '60', 10));

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * En producción no aceptamos backends arbitrarios desde la config (SSRF).
 * El override queda sólo para desarrollo/LAN con ALLOW_BACKEND_OVERRIDE=true.
 */
function resolveBackend(configValue, fallback) {
  if (configValue && ALLOWED_BACKEND_OVERRIDE() && isHttpUrl(configValue)) {
    return configValue.replace(/\/+$/, '');
  }
  return fallback;
}

/**
 * Un stream es reproducible si trae URL directa, magnet/infoHash o un enlace
 * externo. Los que no, sólo ocupan lugar en la lista.
 */
function isPlayable(stream) {
  return Boolean(stream && (stream.url || stream.infoHash || stream.externalUrl));
}

function streamKey(stream) {
  return String(stream.infoHash || stream.url || stream.externalUrl || stream.title || '')
    .toLowerCase()
    .trim();
}

/**
 * Mezcla round-robin los grupos (cada backend mantiene su orden de calidad) y
 * recorta a `limit`. Así el tope no deja fuera a un backend entero y la lista
 * que recibe el cliente queda acotada.
 */
function mergeStreams(groups, limit = MAX_STREAMS) {
  const out = [];
  const seen = new Set();
  let index = 0;
  let consumedAny = true;

  while (out.length < limit && consumedAny) {
    consumedAny = false;
    for (const group of groups) {
      const stream = group[index];
      if (stream === undefined) continue;
      consumedAny = true;
      const key = streamKey(stream);
      if (key) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      out.push(stream);
      if (out.length >= limit) break;
    }
    index += 1;
  }

  return out;
}

function buildAiostreamsUrl(config, type, id) {
  const uuid = config.aiostreamsConfig || '';
  const cfgB64 = config.aiostreamsB64 || '';
  if (!uuid || !cfgB64) return null;
  return `${AIOSTREAMS_BASE}/stremio/${uuid}/${cfgB64}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
}

async function fetchUrl(label, url, signal) {
  try {
    const res = await fetch(url, { signal, headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) return { label, streams: [], error: `HTTP ${res.status}` };
    const data = await res.json();
    return { label, streams: Array.isArray(data.streams) ? data.streams : [] };
  } catch (err) {
    return { label, streams: [], error: err.name === 'AbortError' ? 'timeout' : err.message };
  }
}

async function queryAiostreams(config, type, id, signal) {
  const url = buildAiostreamsUrl(config, type, id);
  if (!url) return { label: 'AIOStreams', streams: [], error: 'no config' };
  return fetchUrl('AIOStreams', url, signal);
}

async function queryFallback(config, type, id, signal) {
  const sources = [];
  if (config.useComet !== false) {
    const cometUrl = resolveBackend(config.cometUrl, COMET_BASE);
    sources.push(fetchUrl('Comet', `${cometUrl}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`, signal));
  }
  if (config.useMediafusion !== false) {
    const mfUrl = resolveBackend(config.mediafusionUrl, MF_BASE);
    sources.push(fetchUrl('MediaFusion', `${mfUrl}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`, signal));
  }
  if (sources.length === 0) return { groups: [] };

  const results = await Promise.allSettled(sources);
  const groups = [];
  for (const r of results) {
    if (r.status === 'fulfilled') groups.push(r.value.streams.filter(isPlayable));
  }
  return { groups };
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('aborted'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchStreams(config, type, id) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TOTAL_TIMEOUT);

  try {
    // Sin config de AIOStreams no tiene sentido esperar el hedge: el fallback
    // era la única fuente real y el delay sólo sumaba 2,5 s a cada pedido frío.
    if (!buildAiostreamsUrl(config, type, id)) {
      const { groups } = await queryFallback(config, type, id, controller.signal);
      return mergeStreams(groups);
    }

    // AIOStreams es primario. El fallback se dispara en paralelo si AIOStreams
    // tarda más de HEDGE_DELAY, para no sumar timeouts secuenciales.
    const aiostreamsPromise = queryAiostreams(config, type, id, controller.signal)
      .catch(err => ({ label: 'AIOStreams', streams: [], error: err.message }));

    let fallbackPromise = null;
    const startFallback = () => {
      if (!fallbackPromise) {
        fallbackPromise = queryFallback(config, type, id, controller.signal)
          .catch(() => ({ groups: [] }));
      }
      return fallbackPromise;
    };

    delay(HEDGE_DELAY, controller.signal).then(startFallback).catch(() => {});

    // No esperamos AIOStreams más allá del hedge + gracia: si está colgado, el
    // cliente ve el fallback en vez de un spinner de 12 s.
    const aiostreams = await Promise.race([
      aiostreamsPromise,
      delay(HEDGE_DELAY + AIO_GRACE_MS, controller.signal)
        .then(() => ({ streams: [], timedOut: true }))
        .catch(() => ({ streams: [], timedOut: true }))
    ]);

    if (aiostreams.streams.length > 0) {
      controller.abort();
      return mergeStreams([aiostreams.streams.filter(isPlayable)]);
    }

    // AIOStreams no devolvió nada (o se agotó la gracia): usar el fallback.
    const fallback = await startFallback();
    return mergeStreams(fallback.groups || []);
  } finally {
    clearTimeout(timer);
  }
}

// Unconfigured (public) — AIOStreams only
router.get('/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const cacheKey = `stream_public_${type}_${id}`;

  const streams = await getCached(cacheKey, STREAM_CACHE_TTL, () =>
    fetchStreams({}, type, id)
  );

  res.set('Cache-Control', 'private, max-age=60');
  res.json({ streams });
});

// Configured stream (AIOStreams primary, Comet/MF fallback + Trakt actions)
router.get('/:config/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const { config, error } = parseConfig(req.params.config);
  if (error) {
    return res.status(400).json({ streams: [], error: 'Invalid configuration' });
  }

  const configHash = hashConfig(req.params.config);
  const backendKey = [
    config.aiostreamsConfig || '',
    config.aiostreamsB64 ? hashConfig(config.aiostreamsB64) : '',
    config.useComet !== false,
    config.useMediafusion !== false,
    config.cometUrl || '',
    config.mediafusionUrl || ''
  ].join('_');
  const cacheKey = `stream_${configHash}_${hashConfig(backendKey)}_${type}_${id}`;

  const videoStreams = await getCached(cacheKey, STREAM_CACHE_TTL, () =>
    fetchStreams(config, type, id)
  );

  // Base pública real (proxy/túnel) y hash para firmar acciones.
  config._serverUrl = publicBase(req);
  config._configHash = configHash;
  // La config cruda viaja en la ruta; buildActions la necesita para construir
  // URLs /:config/trakt-action firmadas.
  config._configB64 = req.params.config;

  // Add Trakt action streams if user has an access token
  const actionStreams = config.access_token ? await buildActions(config, type, id) : [];

  res.set('Cache-Control', 'private, max-age=60');
  res.json({ streams: [...videoStreams, ...actionStreams] });
});

export { mergeStreams, MAX_STREAMS };
export default router;
