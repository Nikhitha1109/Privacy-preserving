import { VaultMeta } from '../types';

const PBKDF2_ITERATIONS = 210_000;
const VERIFIER_PLAINTEXT = 'ENCLAVE_VAULT_OK_V1';

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data =
    typeof input === 'string'
      ? new TextEncoder().encode(input)
      : input;
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(data));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false, // Non-extractable key stays inside Web Crypto boundary
    ['encrypt', 'decrypt']
  );
}

export async function encryptJson(
  key: CryptoKey,
  payload: unknown
): Promise<{ iv: string; ciphertext: string; byteLength: number; sha256: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext)
  );
  const cipherBytes = new Uint8Array(encryptedBuffer);
  const ciphertext = bytesToBase64(cipherBytes);
  const hash = await sha256Hex(cipherBytes);
  return {
    iv: bytesToBase64(iv),
    ciphertext,
    byteLength: cipherBytes.byteLength,
    sha256: hash,
  };
}

export async function decryptJson<T>(
  key: CryptoKey,
  ivB64: string,
  ciphertextB64: string
): Promise<T> {
  const iv = base64ToBytes(ivB64);
  const cipherBytes = base64ToBytes(ciphertextB64);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(cipherBytes)
  );
  const text = new TextDecoder().decode(plainBuffer);
  return JSON.parse(text) as T;
}

export async function createVaultMeta(
  secret: string,
  usesPassphrase: boolean,
  deviceSecretB64?: string
): Promise<{ meta: VaultMeta; key: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveAesKey(secret, salt, PBKDF2_ITERATIONS);
  const verifier = await encryptJson(key, { check: VERIFIER_PLAINTEXT });
  const fpSource = await sha256Hex(
    `${bytesToBase64(salt)}:${verifier.sha256}:${usesPassphrase ? 'user' : 'device'}`
  );
  const meta: VaultMeta = {
    version: 1,
    salt: bytesToBase64(salt),
    iterations: PBKDF2_ITERATIONS,
    keyFingerprint: fpSource.slice(0, 16).toUpperCase().match(/.{1,4}/g)?.join('-') ?? fpSource.slice(0, 16),
    usesPassphrase,
    verifierIv: verifier.iv,
    verifierCiphertext: verifier.ciphertext,
    createdAt: Date.now(),
    ...(deviceSecretB64 ? { deviceSecretB64 } : {}),
  };
  return { meta, key };
}

export async function verifyAndUnlockVault(
  meta: VaultMeta,
  passphrase: string
): Promise<CryptoKey | null> {
  try {
    const salt = base64ToBytes(meta.salt);
    const key = await deriveAesKey(passphrase, salt, meta.iterations);
    const result = await decryptJson<{ check: string }>(
      key,
      meta.verifierIv,
      meta.verifierCiphertext
    );
    if (result.check === VERIFIER_PLAINTEXT) {
      return key;
    }
    return null;
  } catch {
    return null;
  }
}

export function generateLocalDeviceSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64(bytes);
}
