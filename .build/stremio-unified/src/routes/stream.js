import { Router } from 'express';
import { getCached } from '../middleware/cache.js';
import { buildActions } from './trakt-sync.js';
import { parseConfig, hashConfig, publicBase, ALLOWED_BACKEND_OVERRIDE } from '../config.js';
import { intEnv } from '../lib/env.js';
import { getBreaker } from '../lib/breaker.js';

const router = Router();

const AIOSTREAMS_BASE = process.env.AIOSTREAMS_URL || 'http://localhost:3338';
const COMET_BASE = process.env.COMET_URL || 'http://localhost:3336';
const MF_BASE = process.env.MEDIAFUSION_URL || 'http://localhost:3337';

const STREAM_CACHE_TTL = intEnv('STREAM_CACHE_TTL', 10 * 60, { min: 0 });
// Un fallo transitorio de todos los backends no debe dejar el título sin
// streams 10 minutos: los resultados vacíos se cachean sólo 60 s.
const STREAM_NEGATIVE_CACHE_TTL = intEnv('STREAM_NEGATIVE_CACHE_TTL', 60, { min: 0 });
// Última respuesta buena: si todos los proveedores fallan, se sirve esto en
// vez de una lista vacía.
const STREAM_STALE_TTL = intEnv('STREAM_STALE_TTL', 30 * 60, { min: 0 });

// Techo duro de `fetchStreams`. Con hedge 2,5 s + gracia 3,5 s + timeout de
// proveedor 5 s, el peor caso queda por debajo de 8 s.
const TOTAL_TIMEOUT = intEnv('STREAM_TOTAL_TIMEOUT_MS', 8_000, { min: 1_000 });
const HEDGE_DELAY = intEnv('STREAM_HEDGE_DELAY_MS', 2_500, { min: 0 });
// Si AIOStreams no respondió pasado el hedge + esta gracia, devolvemos el
// fallback ya recolectado en lugar de esperar hasta TOTAL_TIMEOUT.
const AIO_GRACE_MS = intEnv('STREAM_AIO_GRACE_MS', 3_500, { min: 0 });
// Cada fuente del fallback tiene su propio presupuesto: antes se esperaba al
// más lento de Comet/MediaFusion con `Promise.allSettled`.
const PROVIDER_TIMEOUT = intEnv('STREAM_PROVIDER_TIMEOUT_MS', 5_000, { min: 500 });
// Las acciones de Trakt (ratings) no pueden retrasar la lista de vídeo.
const ACTION_TIMEOUT = intEnv('STREAM_ACTION_TIMEOUT_MS', 3_000, { min: 0 });

const USER_AGENT = 'HomeServerUnified/0.3 (+self-hosted)';
// Los backends (sobre todo Comet) devuelven miles de torrents por título.
// Stremio, y en especial la TV, se cuelga renderizando listas así.
const MAX_STREAMS = intEnv('MAX_STREAMS', 60, { min: 10 });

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

/**
 * Clave de deduplicación. Incluye `fileIdx` porque un season pack comparte
 * `infoHash` entre todos sus episodios: sin él, dos archivos del mismo torrent
 * colapsaban en uno y se perdía el episodio/calidad correctos.
 * @param {any} stream
 * @returns {string}
 */
function streamKey(stream) {
  if (stream.infoHash) {
    const fileIdx = stream.fileIdx ?? '';
    return `${stream.infoHash}:${fileIdx}`.toLowerCase().trim();
  }
  return String(stream.url || stream.externalUrl || stream.title || '')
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

/**
 * Señal combinada: aborta por el padre (timeout global de la ruta) o por el
 * presupuesto propio del proveedor. Se limpia siempre para no dejar timers.
 * @param {AbortSignal|undefined} parent
 * @param {number} timeoutMs
 */
function createSignal(parent, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;

  const timer = timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  const onParentAbort = () => controller.abort();
  if (parent) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener('abort', onParentAbort, { once: true });
  }

  return {
    signal: controller.signal,
    isTimeout: () => timedOut,
    cleanup() {
      if (timer) clearTimeout(timer);
      if (parent) parent.removeEventListener('abort', onParentAbort);
    }
  };
}

async function fetchUrl(label, url, signal, timeoutMs) {
  const combined = createSignal(signal, timeoutMs);
  try {
    const res = await fetch(url, {
      signal: combined.signal,
      headers: { 'User-Agent': USER_AGENT }
    });
    if (!res.ok) return { label, streams: [], error: `HTTP ${res.status}` };
    const data = await res.json();
    return { label, streams: Array.isArray(data.streams) ? data.streams : [] };
  } catch (err) {
    const parentAborted = Boolean(signal?.aborted) && !combined.isTimeout();
    return {
      label,
      streams: [],
      error: combined.isTimeout() ? 'timeout' : (parentAborted ? 'aborted' : err.message),
      aborted: parentAborted
    };
  } finally {
    combined.cleanup();
  }
}

/**
 * Ejecuta una fuente con circuit breaker. Un proveedor caído abre el circuito
 * y deja de pagar su timeout en cada request; a los `BREAKER_COOLDOWN_MS` pasa
 * una llamada de prueba (half-open).
 */
async function queryProvider(label, url, signal, timeoutMs) {
  const breaker = getBreaker(label);
  if (!breaker.canRequest()) {
    return { label, streams: [], error: 'circuit-open' };
  }

  const result = await fetchUrl(label, url, signal, timeoutMs);
  if (result.aborted) return result;
  if (result.error) breaker.recordFailure();
  else breaker.recordSuccess();
  return result;
}

async function queryAiostreams(config, type, id, signal) {
  const url = buildAiostreamsUrl(config, type, id);
  if (!url) return { label: 'AIOStreams', streams: [], error: 'no config' };
  return queryProvider('AIOStreams', url, signal, PROVIDER_TIMEOUT);
}

async function queryFallback(config, type, id, signal) {
  const sources = [];
  if (config.useComet !== false) {
    const cometUrl = resolveBackend(config.cometUrl, COMET_BASE);
    sources.push(queryProvider(
      'Comet',
      `${cometUrl}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`,
      signal,
      PROVIDER_TIMEOUT
    ));
  }
  if (config.useMediafusion !== false) {
    const mfUrl = resolveBackend(config.mediafusionUrl, MF_BASE);
    sources.push(queryProvider(
      'MediaFusion',
      `${mfUrl}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`,
      signal,
      PROVIDER_TIMEOUT
    ));
  }
  if (sources.length === 0) return { groups: [], errors: 0, total: 0 };

  const results = await Promise.allSettled(sources);
  const groups = [];
  let errors = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      if (r.value.error) errors += 1;
      if (r.value.streams.length) groups.push(r.value.streams.filter(isPlayable));
    } else {
      errors += 1;
    }
  }
  return { groups, errors, total: sources.length };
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

/**
 * Resuelve y devuelve streams con un techo de latencia acotado. AIOStreams es
 * primario; Comet/MediaFusion se disparan si AIO tarda más de HEDGE_DELAY.
 * @param {any} config
 * @param {string} type
 * @param {string} id
 * @returns {Promise<Array<any>>}
 */
async function fetchStreams(config, type, id) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TOTAL_TIMEOUT);
  const signal = controller.signal;

  try {
    // Sin config de AIOStreams no tiene sentido esperar el hedge: el fallback
    // es la única fuente real y el delay sólo sumaría 2,5 s a cada pedido frío.
    if (!buildAiostreamsUrl(config, type, id)) {
      const fallback = await queryFallback(config, type, id, signal);
      if (fallback.total > 0 && fallback.errors === fallback.total) {
        throw new Error('todos los proveedores fallaron');
      }
      return mergeStreams(fallback.groups);
    }

    const aiostreamsPromise = queryAiostreams(config, type, id, signal)
      .catch(err => ({ label: 'AIOStreams', streams: [], error: err.message }));

    let fallbackPromise = null;
    const startFallback = () => {
      if (!fallbackPromise) {
        fallbackPromise = queryFallback(config, type, id, signal)
          .catch(() => ({ groups: [], errors: 1, total: 1 }));
      }
      return fallbackPromise;
    };

    const hedgeTimer = setTimeout(startFallback, HEDGE_DELAY);
    if (HEDGE_DELAY === 0) startFallback();

    // No esperamos AIOStreams más allá del hedge + gracia: si está colgado, el
    // cliente ve el fallback en vez de un spinner de 8 s.
    const aiostreams = await Promise.race([
      aiostreamsPromise,
      delay(HEDGE_DELAY + AIO_GRACE_MS, signal)
        .then(() => ({ streams: [], timedOut: true }))
        .catch(() => ({ streams: [], timedOut: true }))
    ]);

    clearTimeout(hedgeTimer);

    if (aiostreams.streams.length > 0) {
      // Abortamos también el fallback en vuelo: ya tenemos respuesta y sus
      // fetches huérfanos consumían sockets hasta agotar el timeout global.
      controller.abort();
      return mergeStreams([aiostreams.streams.filter(isPlayable)]);
    }

    // AIOStreams no devolvió nada (o se agotó la gracia): usar el fallback.
    const fallback = await startFallback();
    if (fallback.total > 0 && fallback.errors === fallback.total) {
      // Distinto de "no hay fuentes": así `getCached` puede servir la copia
      // stale en vez de cachear una lista vacía por un fallo transitorio.
      throw new Error('todos los proveedores fallaron');
    }
    return mergeStreams(fallback.groups || []);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Carrera con techo de tiempo. La promesa original sigue viva pero su rechazo
 * queda capturado para no generar un unhandledRejection.
 */
function withTimeout(promise, ms, fallback) {
  const safe = promise.catch(() => fallback);
  if (!(ms > 0)) return safe;

  let timer;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([safe, timeout]).finally(() => clearTimeout(timer));
}

// Unconfigured (public) — AIOStreams only
router.get('/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const cacheKey = `stream_public_${type}_${id}`;

  let streams = [];
  try {
    streams = await getCached(cacheKey, STREAM_CACHE_TTL, () =>
      fetchStreams({}, type, id), {
      negativeTtl: STREAM_NEGATIVE_CACHE_TTL,
      staleTtl: STREAM_STALE_TTL
    });
  } catch (err) {
    console.error(`[STREAM] public ${type}/${id}: ${err.message}`);
  }

  res.set('Cache-Control', 'private, max-age=120, stale-while-revalidate=300');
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
  // Sólo los campos que cambian los streams entran en la clave: cambiar
  // `streamOrder`, `catalogs` o los flags de UI ya no invalida la caché.
  const backendKey = [
    config.aiostreamsConfig || '',
    config.aiostreamsB64 ? hashConfig(config.aiostreamsB64) : '',
    config.useComet !== false,
    config.useMediafusion !== false,
    config.cometUrl || '',
    config.mediafusionUrl || ''
  ].join('_');
  const cacheKey = `stream_${configHash}_${hashConfig(backendKey)}_${type}_${id}`;

  // Base pública real (proxy/túnel) y hash para firmar acciones.
  config._serverUrl = publicBase(req);
  config._configHash = configHash;
  // La config cruda viaja en la ruta; buildActions la necesita para construir
  // URLs /:config/trakt-action firmadas.
  config._configB64 = req.params.config;

  // Las acciones de Trakt corren en paralelo con los streams y con su propio
  // techo: si Trakt está lento, la lista de vídeo no espera.
  const actionStreamsPromise = config.access_token
    ? withTimeout(buildActions(config, type, id), ACTION_TIMEOUT, [])
    : Promise.resolve([]);

  const videoStreamsPromise = getCached(cacheKey, STREAM_CACHE_TTL, () =>
    fetchStreams(config, type, id), {
    negativeTtl: STREAM_NEGATIVE_CACHE_TTL,
    staleTtl: STREAM_STALE_TTL
  }).catch(err => {
    console.error(`[STREAM] ${type}/${id}: ${err.message}`);
    return [];
  });

  const [videoStreams, actionStreams] = await Promise.all([
    videoStreamsPromise,
    actionStreamsPromise
  ]);

  res.set('Cache-Control', 'private, max-age=120, stale-while-revalidate=300');
  res.json({ streams: [...videoStreams, ...actionStreams] });
});

export { mergeStreams, streamKey, MAX_STREAMS };
export default router;
