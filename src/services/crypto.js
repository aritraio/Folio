/**
 * Optional client-side passphrase encryption (WebCrypto AES-GCM + PBKDF2-SHA256).
 * Passphrases never leave the browser and are never stored.
 */

const ENVELOPE_FORMAT = 'folio-encrypted-v1';
const PBKDF2_ITERATIONS = 310_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

/**
 * @param {string} b64
 * @returns {Uint8Array<ArrayBuffer>}
 */
function fromBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * @param {string} passphrase
 * @param {Uint8Array<ArrayBuffer>} salt
 * @param {KeyUsage} usage
 * @returns {Promise<CryptoKey>}
 */
async function deriveKey(passphrase, salt, usage) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto encryption is unavailable in this environment.');
  }
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

/**
 * @param {unknown} input
 * @returns {boolean}
 */
export function isEncryptedBackup(input) {
  if (!input) return false;
  /** @type {any} */
  let obj = input;
  if (typeof input === 'string') {
    try {
      obj = JSON.parse(input);
    } catch {
      return false;
    }
  }
  return !!(
    obj &&
    typeof obj === 'object' &&
    obj.format === ENVELOPE_FORMAT &&
    typeof obj.ciphertext === 'string' &&
    typeof obj.salt === 'string' &&
    typeof obj.iv === 'string'
  );
}

/**
 * @param {string} plaintext
 * @param {string} passphrase
 * @returns {Promise<string>}
 */
export async function encryptBackupText(plaintext, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters.');
  }
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('WebCrypto encryption is unavailable in this environment.');
  }
  const salt = cryptoApi.getRandomValues(new Uint8Array(new ArrayBuffer(SALT_BYTES)));
  const iv = cryptoApi.getRandomValues(new Uint8Array(new ArrayBuffer(IV_BYTES)));
  const key = await deriveKey(passphrase, salt, 'encrypt');
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return JSON.stringify(
    {
      format: ENVELOPE_FORMAT,
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      cipher: 'AES-256-GCM',
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(cipherBuffer)),
      createdAt: new Date().toISOString(),
    },
    null,
    2
  );
}

/**
 * @param {string | Record<string, unknown>} envelopeInput
 * @param {string} passphrase
 * @returns {Promise<string>}
 */
export async function decryptBackupText(envelopeInput, passphrase) {
  if (typeof passphrase !== 'string' || !passphrase) {
    throw new Error('Enter the backup passphrase to decrypt.');
  }
  /** @type {any} */
  const envelope = typeof envelopeInput === 'string' ? JSON.parse(envelopeInput) : envelopeInput;
  if (!isEncryptedBackup(envelope)) {
    throw new Error('Not a valid encrypted Folio backup.');
  }
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('WebCrypto decryption is unavailable in this environment.');
  }
  try {
    const salt = fromBase64(envelope.salt);
    const iv = fromBase64(envelope.iv);
    const ciphertext = fromBase64(envelope.ciphertext);
    const key = await deriveKey(passphrase, salt, 'decrypt');
    const plainBuffer = await cryptoApi.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    return new TextDecoder().decode(plainBuffer);
  } catch {
    const err = /** @type {Error & { code?: string }} */ (
      new Error('Incorrect passphrase or damaged encrypted backup.')
    );
    err.code = 'DECRYPT_FAILED';
    throw err;
  }
}
