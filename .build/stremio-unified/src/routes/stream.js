import { Router } from 'express';
import { getCached } from '../middleware/cache.js';

const router = Router();

const AIOSTREAMS_BASE = process.env.AIOSTREAMS_URL || 'http://localhost:3338';
const COMET_BASE = process.env.COMET_URL || 'http://localhost:3336';
const MF_BASE = process.env.MEDIAFUSION_URL || 'http://localhost:3337';

const STREAM_CACHE_TTL = 10 * 60;
const SOURCE_TIMEOUT = 15000;

function decodeConfig(configParam) {
  try {
    const decoded = decodeURIComponent(configParam);
    if (decoded.startsWith('{')) return JSON.parse(decoded);
    const buf = Buffer.from(decoded, 'base64').toString('utf8');
    return JSON.parse(buf);
  } catch {
    return {};
  }
}

function deduplicate(streams) {
  const seen = new Set();
  return streams.filter(s => {
    const key = s.infoHash || s.url || s.title || '';
    if (!key) return true;
    const nk = key.toLowerCase().trim();
    if (seen.has(nk)) return false;
    seen.add(nk);
    return true;
  });
}

function buildAiostreamsUrl(config, type, id) {
  const cfg = config.aiostreamsConfig || '';
  let base = cfg ? `${AIOSTREAMS_BASE}/${cfg}` : AIOSTREAMS_BASE;
  const params = new URLSearchParams();
  if (config.aiostreamsQuality) params.set('quality', config.aiostreamsQuality);
  if (config.aiostreamsLanguage) params.set('language', config.aiostreamsLanguage);
  const qs = params.toString();
  return `${base}/stream/${type}/${id}.json${qs ? '?' + qs : ''}`;
}

async function fetchUrl(label, url, signal) {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return { label, streams: [], error: `HTTP ${res.status}` };
    const data = await res.json();
    return { label, streams: data.streams || [] };
  } catch (err) {
    return { label, streams: [], error: err.name === 'AbortError' ? 'timeout' : err.message };
  }
}

async function queryAiostreams(config, type, id, signal) {
  const url = buildAiostreamsUrl(config, type, id);
  return fetchUrl('AIOStreams', url, signal);
}

async function queryFallback(config, type, id, signal) {
  const sources = [];
  if (config.useComet !== false) {
    const cometUrl = config.cometUrl || COMET_BASE;
    sources.push(fetchUrl('Comet', `${cometUrl}/stream/${type}/${id}.json`, signal));
  }
  if (config.useMediafusion !== false) {
    const mfUrl = config.mediafusionUrl || MF_BASE;
    sources.push(fetchUrl('MediaFusion', `${mfUrl}/stream/${type}/${id}.json`, signal));
  }
  if (sources.length === 0) return [];
  const results = await Promise.allSettled(sources);
  const all = [];
  for (const r of results) {
    if (r.status === 'fulfilled') all.push(...r.value.streams);
  }
  return all;
}

async function fetchStreams(config, type, id) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT);

  try {
    // 1) Query AIOStreams first (primary)
    const aiostreams = await queryAiostreams(config, type, id, controller.signal);

    if (aiostreams.streams.length > 0) {
      return aiostreams.streams;
    }

    // 2) Fallback to Comet/MF if AIOStreams returned nothing
    const fallback = await queryFallback(config, type, id, controller.signal);
    return deduplicate(fallback);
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

  res.json({ streams });
});

// Configured stream (AIOStreams primary, Comet/MF fallback)
router.get('/:config/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const config = decodeConfig(req.params.config);
  const cacheKey = `stream_${config.aiostreamsConfig || 'default'}_${type}_${id}`;

  const streams = await getCached(cacheKey, STREAM_CACHE_TTL, () =>
    fetchStreams(config, type, id)
  );

  res.json({ streams });
});

export default router;
