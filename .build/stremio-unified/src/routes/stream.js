import { Router } from 'express';
import { getCached } from '../middleware/cache.js';

const router = Router();

const DEFAULT_SOURCES = [
  { name: 'Comet', url: process.env.COMET_URL || 'http://localhost:3336' },
  { name: 'MediaFusion', url: process.env.MEDIAFUSION_URL || 'http://localhost:3337' },
  { name: 'AIOStreams', url: process.env.AIOSTREAMS_URL || 'http://localhost:3338' }
];

const STREAM_CACHE_TTL = 10 * 60; // 10 min
const SOURCE_TIMEOUT = 12000; // 12s per source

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

async function fetchSource(source, type, id, signal) {
  const url = `${source.url}/stream/${type}/${id}.json`;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return { name: source.name, streams: [], error: `HTTP ${res.status}` };
    const data = await res.json();
    return { name: source.name, streams: data.streams || [] };
  } catch (err) {
    if (err.name === 'AbortError') {
      return { name: source.name, streams: [], error: 'timeout' };
    }
    return { name: source.name, streams: [], error: err.message };
  }
}

function deduplicate(allStreams) {
  const seen = new Set();
  return allStreams.filter(s => {
    const key = s.infoHash || s.url || s.title || '';
    if (!key) return true;
    const normalized = key.toLowerCase().trim();
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

function getSources(config) {
  const customSources = config.streamSources || [];
  if (customSources.length > 0) {
    return customSources.map(s => ({
      name: s.name,
      url: s.url
    }));
  }
  if (config.cometUrl || config.mediafusionUrl || config.aiostreamsUrl) {
    const sources = [];
    if (config.cometUrl) sources.push({ name: 'Comet', url: config.cometUrl });
    if (config.mediafusionUrl) sources.push({ name: 'MediaFusion', url: config.mediafusionUrl });
    if (config.aiostreamsUrl) sources.push({ name: 'AIOStreams', url: config.aiostreamsUrl });
    return sources;
  }
  return DEFAULT_SOURCES;
}

// Unconfigured stream (no config)
router.get('/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const cacheKey = `stream_public_${type}_${id}`;

  const allStreams = await getCached(cacheKey, STREAM_CACHE_TTL, async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SOURCE_TIMEOUT);

    try {
      const results = await Promise.allSettled(
        DEFAULT_SOURCES.map(s => fetchSource(s, type, id, controller.signal))
      );

      const all = [];
      for (const result of results) {
        if (result.status === 'fulfilled') {
          all.push(...result.value.streams);
        }
      }
      return deduplicate(all);
    } finally {
      clearTimeout(timeout);
    }
  });

  res.json({ streams: allStreams });
});

// Configured stream (with custom source URLs from config)
router.get('/:config/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const config = decodeConfig(req.params.config);
  const sources = getSources(config);
  const cacheKey = `stream_${type}_${id}`;

  const allStreams = await getCached(cacheKey, STREAM_CACHE_TTL, async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SOURCE_TIMEOUT);

    try {
      const results = await Promise.allSettled(
        sources.map(s => fetchSource(s, type, id, controller.signal))
      );

      const all = [];
      for (const result of results) {
        if (result.status === 'fulfilled') {
          all.push(...result.value.streams);
        }
      }
      return deduplicate(all);
    } finally {
      clearTimeout(timeout);
    }
  });

  res.json({ streams: allStreams });
});

export default router;
