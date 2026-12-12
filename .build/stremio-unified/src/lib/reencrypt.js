import { decryptConfig, encryptConfig } from './crypto.js';

/**
 * Re-cifra una fila de `user_configs` con una clave nueva.
 *
 * Se usa al rotar `CONFIG_ENCRYPTION_KEY`: primero se descifra con la clave
 * vieja y se vuelve a cifrar con la nueva, sin tocar el `configId` (la URL
 * instalada en Stremio sigue siendo válida).
 *
 * @param {{encrypted_config: Buffer, iv: Buffer, auth_tag: Buffer}} row
 * @param {Buffer} oldKey
 * @param {Buffer} newKey
 * @returns {{ciphertext: Buffer, iv: Buffer, authTag: Buffer}}
 */
export function reencryptConfigRow(row, oldKey, newKey) {
  if (!row || !row.encrypted_config || !row.iv || !row.auth_tag) {
    throw new Error('Fila de config inválida');
  }
  const plaintext = decryptConfig(row.encrypted_config, row.iv, row.auth_tag, oldKey);
  return encryptConfig(plaintext, newKey);
}
