import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

/**
 * Cifrado de la configuración server-side (F03).
 *
 * - AES-256-GCM con IV aleatorio de 12 bytes y AAD fijo. El authTag detecta
 *   cualquier manipulación del ciphertext (o de la clave).
 * - `CONFIG_ENCRYPTION_KEY` acepta 64 hex (32 bytes) o una passphrase, que se
 *   deriva con scrypt. En producción la clave debe ser aleatoria (openssl rand -hex 32).
 * - Los `configId` son 128 bits en hex: 32 caracteres URL-safe, sin `=`, `/` ni `+`.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const AAD = Buffer.from('homeserver-config-v1');
const HEX_KEY_RE = /^[0-9a-fA-F]{64}$/;
const SCRYPT_SALT = 'homeserver-config-kdf-v1';
const CONFIG_ID_BYTES = 16;
const CONFIG_ID_RE = /^[0-9a-f]{32}$/;

let cachedKey = null;
let cachedRawKey = null;

/**
 * Deriva una clave de 32 bytes a partir del valor configurado.
 * @param {string} raw
 * @returns {Buffer}
 */
export function deriveKey(raw) {
  const value = String(raw ?? '').trim();
  if (!value) throw new Error('CONFIG_ENCRYPTION_KEY is required');
  if (HEX_KEY_RE.test(value)) return Buffer.from(value, 'hex');
  // Passphrase: scrypt con parámetros moderados (16 MB de memoria).
  return scryptSync(value, SCRYPT_SALT, KEY_BYTES, { N: 16_384, r: 8, p: 1 });
}

/**
 * Clave activa. En tests usa una clave determinista para no exigir entorno.
 * @returns {Buffer}
 */
export function getEncryptionKey() {
  const raw = process.env.CONFIG_ENCRYPTION_KEY || '';
  if (!raw) {
    if (process.env.NODE_ENV === 'test') return Buffer.alloc(KEY_BYTES, 7);
    throw new Error('CONFIG_ENCRYPTION_KEY is required for server-side config');
  }
  if (!cachedKey || cachedRawKey !== raw) {
    cachedKey = deriveKey(raw);
    cachedRawKey = raw;
  }
  return cachedKey;
}

/** Sólo para tests: olvida la clave cacheada tras cambiar el entorno. */
export function resetEncryptionKeyCache() {
  cachedKey = null;
  cachedRawKey = null;
}

/**
 * @param {string} plaintext
 * @param {Buffer} [key]
 * @returns {{ciphertext: Buffer, iv: Buffer, authTag: Buffer}}
 */
export function encryptConfig(plaintext, key = getEncryptionKey()) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final()
  ]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

/**
 * @param {Buffer} ciphertext
 * @param {Buffer} iv
 * @param {Buffer} authTag
 * @param {Buffer} [key]
 * @returns {string}
 */
export function decryptConfig(ciphertext, iv, authTag, key = getEncryptionKey()) {
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(AAD);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/**
 * 128 bits aleatorios en hex (32 caracteres URL-safe).
 * @returns {string}
 */
export function generateConfigId() {
  return randomBytes(CONFIG_ID_BYTES).toString('hex');
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isConfigId(value) {
  return typeof value === 'string' && CONFIG_ID_RE.test(value);
}
