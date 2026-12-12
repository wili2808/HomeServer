import { describe, it, expect } from '@jest/globals';
import { deriveKey, encryptConfig, decryptConfig, getEncryptionKey } from '../src/lib/crypto.js';
import { reencryptConfigRow } from '../src/lib/reencrypt.js';

const OLD_KEY = deriveKey('a'.repeat(64));
const NEW_KEY = deriveKey('b'.repeat(64));

describe('rotación de CONFIG_ENCRYPTION_KEY', () => {
  it('re-cifra el contenido y se puede leer con la clave nueva', () => {
    const payload = JSON.stringify({ catalogs: ['trending_movies'], language: 'es' });
    const encrypted = encryptConfig(payload, OLD_KEY);
    const row = {
      encrypted_config: encrypted.ciphertext,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag
    };

    const rotated = reencryptConfigRow(row, OLD_KEY, NEW_KEY);

    expect(decryptConfig(rotated.ciphertext, rotated.iv, rotated.authTag, NEW_KEY)).toBe(payload);
  });

  it('la clave vieja deja de descifrar la fila rotada', () => {
    const encrypted = encryptConfig('{"language":"es"}', OLD_KEY);
    const rotated = reencryptConfigRow(
      { encrypted_config: encrypted.ciphertext, iv: encrypted.iv, auth_tag: encrypted.authTag },
      OLD_KEY,
      NEW_KEY
    );

    expect(() =>
      decryptConfig(rotated.ciphertext, rotated.iv, rotated.authTag, OLD_KEY)
    ).toThrow();
  });

  it('rechaza filas incompletas', () => {
    expect(() => reencryptConfigRow({}, OLD_KEY, NEW_KEY)).toThrow('Fila de config inválida');
  });

  it('sin CONFIG_ENCRYPTION_KEY real, la clave de test es estable', () => {
    // En Jest NODE_ENV=test; getEncryptionKey devuelve una clave fija y no falla.
    expect(getEncryptionKey()).toHaveLength(32);
  });
});
