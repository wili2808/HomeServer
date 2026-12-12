#!/usr/bin/env node
/**
 * Rotación de CONFIG_ENCRYPTION_KEY sin perder los configId instalados.
 *
 * Lee todas las filas de `user_configs`, las descifra con la clave vieja y las
 * vuelve a cifrar con la nueva. Los `configId` no cambian.
 *
 * Uso:
 *   OLD_CONFIG_ENCRYPTION_KEY=<vieja> \
 *   CONFIG_ENCRYPTION_KEY=<nueva> \
 *   DATABASE_URL=postgres://... \
 *   node scripts/rotate-config-key.js [--dry-run]
 *
 * Recomendado:
 *   1. Backup verificado (scripts/verify-backup.sh --full).
 *   2. Detener el addon (para que no haya lecturas/escrituras concurrentes).
 *   3. Ejecutar este script.
 *   4. Actualizar CONFIG_ENCRYPTION_KEY en .env.unified y arrancar el addon.
 */

import { Client } from 'pg';
import { deriveKey } from '../src/lib/crypto.js';
import { reencryptConfigRow } from '../src/lib/reencrypt.js';

const dryRun = process.argv.includes('--dry-run');

const databaseUrl = process.env.DATABASE_URL || '';
const oldRaw = process.env.OLD_CONFIG_ENCRYPTION_KEY || '';
const newRaw = process.env.CONFIG_ENCRYPTION_KEY || '';

function fail(message) {
  console.error(`[rotate] ERROR: ${message}`);
  process.exit(1);
}

if (!databaseUrl) fail('falta DATABASE_URL');
if (!oldRaw) fail('falta OLD_CONFIG_ENCRYPTION_KEY (clave actual)');
if (!newRaw) fail('falta CONFIG_ENCRYPTION_KEY (clave nueva)');
if (oldRaw === newRaw) fail('la clave nueva es igual a la vieja');

let oldKey;
let newKey;
try {
  oldKey = deriveKey(oldRaw);
  newKey = deriveKey(newRaw);
} catch (err) {
  fail(`no se pudo derivar la clave: ${err.message}`);
}

const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });

async function main() {
  await client.connect();
  console.log('[rotate] conectado a PostgreSQL');

  const { rows } = await client.query(
    `SELECT config_id, encrypted_config, iv, auth_tag
       FROM user_configs
      ORDER BY config_id`
  );

  console.log(`[rotate] filas a procesar: ${rows.length}${dryRun ? ' (dry-run)' : ''}`);

  if (rows.length === 0) {
    console.log('[rotate] no hay configs; nada que hacer');
    return;
  }

  // Validar primero TODAS las filas: si una no descifra, abortar antes de
  // escribir nada. Evita dejar la tabla a medio rotar.
  const prepared = rows.map(row => {
    let result;
    try {
      result = reencryptConfigRow(row, oldKey, newKey);
    } catch (err) {
      throw new Error(`config ${row.config_id} no descifra con la clave vieja: ${err.message}`);
    }
    return { configId: row.config_id, ...result };
  });

  if (dryRun) {
    console.log('[rotate] dry-run OK: todas las filas descifran; no se escribió nada');
    return;
  }

  await client.query('BEGIN');
  try {
    for (const item of prepared) {
      await client.query(
        `UPDATE user_configs
            SET encrypted_config = $2, iv = $3, auth_tag = $4, updated_at = NOW()
          WHERE config_id = $1`,
        [item.configId, item.ciphertext, item.iv, item.authTag]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }

  // Verificación posterior: descifrar una fila al azar con la clave nueva.
  const probe = prepared[0];
  const { rows: check } = await client.query(
    `SELECT encrypted_config, iv, auth_tag FROM user_configs WHERE config_id = $1`,
    [probe.configId]
  );
  const { decryptConfig } = await import('../src/lib/crypto.js');
  decryptConfig(check[0].encrypted_config, check[0].iv, check[0].auth_tag, newKey);
  console.log(`[rotate] OK: ${prepared.length} configs re-cifradas con la clave nueva`);
}

main()
  .catch(err => {
    console.error(`[rotate] ERROR: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => client.end().catch(() => {}));
