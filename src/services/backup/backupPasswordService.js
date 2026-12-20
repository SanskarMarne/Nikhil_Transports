import { base64ToUint8Array, uint8ArrayToBase64 } from '../pdf/pdfFontLoader.js';
import { computeSha256Hex } from '../assets/assetService.js';
import { nowIsoString } from '../../utils/dates.js';
import { ValidationError } from '../../utils/errors.js';

export const BACKUP_PASSWORD_SETTING_KEY = 'backup_password_config';
const PBKDF2_ITERATIONS = 100000;

async function derivePbkdf2Base64(password, saltBytes, iterations = PBKDF2_ITERATIONS) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API is unavailable for password verification.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  return uint8ArrayToBase64(new Uint8Array(bits));
}

function generateSaltBytes(length = 16) {
  const bytes = new Uint8Array(length);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
}

/**
 * Create a salted PBKDF2-SHA256 verifier. Never stores plaintext passwords.
 */
export async function createPasswordVerifier(password) {
  const raw = String(password || '');
  if (raw.length < 4) {
    throw new ValidationError('Backup password must be at least 4 characters long.');
  }
  const saltBytes = generateSaltBytes(16);
  const hash_b64 = await derivePbkdf2Base64(raw, saltBytes, PBKDF2_ITERATIONS);
  return {
    algorithm: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt_b64: uint8ArrayToBase64(saltBytes),
    hash_b64,
    updated_at: nowIsoString()
  };
}

/**
 * Verify a candidate password against a stored PBKDF2-SHA256 verifier in constant time.
 */
export async function verifyPasswordAgainstVerifier(password, verifier) {
  if (!verifier || !verifier.salt_b64 || !verifier.hash_b64) {
    return false;
  }
  const raw = String(password || '');
  if (!raw) return false;
  const saltBytes = base64ToUint8Array(verifier.salt_b64);
  const derived = await derivePbkdf2Base64(
    raw,
    saltBytes,
    verifier.iterations || PBKDF2_ITERATIONS
  );
  if (derived.length !== verifier.hash_b64.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.length; i += 1) {
    diff |= derived.charCodeAt(i) ^ verifier.hash_b64.charCodeAt(i);
  }
  return diff === 0;
}

export async function computeTextSha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  return computeSha256Hex(bytes);
}
