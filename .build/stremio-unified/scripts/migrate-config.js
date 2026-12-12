import dotenv from 'dotenv';
import { readFileSync } from 'node:fs';

/**
 * Migra configs legacy (Base64 en la URL) a configs cifradas server-side.
 *
 * Uso:
 *   node scripts/migrate-config.js "<manifest-url-o-config>"
 *   node scripts/migrate-config.js --ttl-days 365 "<manifest-url-o-config>"
 *   node scripts/migrate-config.js --file configs.txt
 *
 * Acepta la URL de instalación de Stremio, la URL del manifest o el segmento
 * Base64. Debe ejecutarse con el mismo entorno que el addon (DATABASE_URL y
 * CONFIG_ENCRYPTION_KEY), porque crea filas cifradas en `user_configs`.
 */

dotenv.config({ path: process.env.ENV_FILE || '.env' });

const { parseConfig } = await import('../src/config.js');
const { createConfig, configStorageInfo } = await import('../src/db/config-store.js');

function usage() {
  console.error('Uso: node scripts/migrate-config.js [--ttl-days N] (<url|config> | --file <archivo>)');
  process.exit(1);
}

function extractConfig(input) {
  const value = String(input || '').trim();
  if (!value) throw new Error('config vacía');

  if (value.startsWith('stremio://')) {
    return extractConfig(`https://${value.slice('stremio://'.length)}`);
  }

  if (/^https?:\/\//i.test(value)) {
    const url = new URL(value);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'c' && parts[1]) return { serverConfigId: parts[1] };
    const manifestIndex = parts.indexOf('manifest.json');
    const raw = manifestIndex > 0 ? parts[manifestIndex - 1] : parts[parts.length - 1];
    if (!raw) throw new Error('la URL no contiene un segmento de config');
    return { raw };
  }

  return { raw: value };
}

function parseArgs(argv) {
  const args = [...argv];
  let ttlDays;
  const ttlIndex = args.indexOf('--ttl-days');
  if (ttlIndex !== -1) {
    ttlDays = Number(args[ttlIndex + 1]);
    if (!Number.isFinite(ttlDays) || ttlDays < 0) usage();
    args.splice(ttlIndex, 2);
  }

  let items = [];
  const fileIndex = args.indexOf('--file');
  if (fileIndex !== -1) {
    const file = args[fileIndex + 1];
    if (!file) usage();
    args.splice(fileIndex, 2);
    items = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#'));
  }
  items.push(...args.filter(arg => !arg.startsWith('--')));
  if (!items.length) usage();
  return { ttlDays, items };
}

async function migrateOne(input, ttlDays) {
  const extracted = extractConfig(input);
  if (extracted.serverConfigId) {
    return { input: '<server-side>', configId: extracted.serverConfigId, skipped: true };
  }

  const { config, error } = parseConfig(extracted.raw);
  if (error) throw new Error(`config inválida (${error})`);

  const created = await createConfig(config, { ttlDays });
  const base = (process.env.PUBLIC_URL || process.env.SERVER_URL || '').replace(/\/+$/, '');
  return {
    input: '<redacted>',
    configId: created.configId,
    expiresAt: created.expiresAt,
    manifestUrl: base ? `${base}/c/${created.configId}/manifest.json` : null
  };
}

const { ttlDays, items } = parseArgs(process.argv.slice(2));
const info = configStorageInfo();
if (!info.persistent) {
  console.error('[migrate] DATABASE_URL vacío: las configs quedarían sólo en memoria. Abortando.');
  process.exit(1);
}
if (!info.encryptionKey) {
  console.error('[migrate] CONFIG_ENCRYPTION_KEY vacío: no se puede cifrar. Abortando.');
  process.exit(1);
}

let failed = 0;
for (const item of items) {
  try {
    const result = await migrateOne(item, ttlDays);
    console.log(JSON.stringify(result));
  } catch (err) {
    failed += 1;
    console.error(JSON.stringify({ input: '<redacted>', error: err.message }));
  }
}

console.log(JSON.stringify({ migrated: items.length - failed, failed }));
process.exit(failed > 0 ? 1 : 0);
