import { Router } from 'express';
import { createConfig, readConfig, updateConfig, revokeConfig } from '../db/config-store.js';
import { validateConfig } from '../config.js';

/**
 * API de configuración server-side (F03).
 *
 * Montada bajo `/api/config` y protegida por `requireConfigureAccess` (cuando
 * `CONFIGURE_TOKEN` está definido). Nunca loguea el contenido de la config:
 * puede incluir tokens de Trakt y claves de API.
 */

const router = Router();
const MAX_TTL_DAYS = 3650;

function parseTtlDays(body) {
  const raw = body?.ttlDays;
  if (raw === undefined || raw === null || raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > MAX_TTL_DAYS) return NaN;
  return Math.floor(value);
}

function parseConfigBody(body) {
  const { config, error } = validateConfig(body?.config);
  return { config, error };
}

router.post('/', async (req, res) => {
  const { config, error } = parseConfigBody(req.body);
  if (error) return res.status(400).json({ error: 'Invalid configuration' });

  const ttlDays = parseTtlDays(req.body);
  if (Number.isNaN(ttlDays)) return res.status(400).json({ error: 'Invalid ttlDays' });

  try {
    const created = await createConfig(config, {
      ttlDays,
      userId: typeof req.body?.userId === 'string' ? req.body.userId.slice(0, 64) : undefined,
      deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId.slice(0, 128) : undefined
    });
    res.set('Cache-Control', 'no-store');
    res.status(201).json(created);
  } catch (err) {
    console.error(`[CONFIG-API] create: ${err.message}`);
    res.status(503).json({ error: 'Configuration store unavailable' });
  }
});

router.get('/:configId', async (req, res) => {
  const result = await readConfig(req.params.configId);
  res.set('Cache-Control', 'no-store');
  if (!result.config) {
    const status = result.error === 'store_error' ? 503 : 404;
    return res.status(status).json({
      error: status === 503 ? 'Configuration store unavailable' : 'Configuration not found'
    });
  }
  res.json({ configId: result.configId, config: result.config });
});

router.patch('/:configId', async (req, res) => {
  const { config, error } = parseConfigBody(req.body);
  if (error) return res.status(400).json({ error: 'Invalid configuration' });

  const ttlDays = parseTtlDays(req.body);
  if (Number.isNaN(ttlDays)) return res.status(400).json({ error: 'Invalid ttlDays' });

  try {
    const updated = await updateConfig(req.params.configId, config, { ttlDays });
    if (!updated) return res.status(404).json({ error: 'Configuration not found' });
    res.set('Cache-Control', 'no-store');
    res.json({ configId: req.params.configId, updated: true });
  } catch (err) {
    console.error(`[CONFIG-API] update: ${err.message}`);
    res.status(503).json({ error: 'Configuration store unavailable' });
  }
});

router.delete('/:configId', async (req, res) => {
  try {
    const revoked = await revokeConfig(req.params.configId);
    if (!revoked) return res.status(404).json({ error: 'Configuration not found' });
    res.set('Cache-Control', 'no-store');
    res.json({ configId: req.params.configId, revoked: true });
  } catch (err) {
    console.error(`[CONFIG-API] revoke: ${err.message}`);
    res.status(503).json({ error: 'Configuration store unavailable' });
  }
});

export default router;
