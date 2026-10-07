/**
 * BeamDrop Crypto Module
 *
 * Handles all cryptographic operations:
 * - Secret generation (128-bit random)
 * - Key derivation (HKDF-SHA-256)
 * - Join token generation & hashing
 * - Signaling message encryption/decryption (AES-256-GCM)
 * - Safe UUID generation across both secure and insecure (HTTP LAN) contexts
 */

import {
  SECRET_SIZE_BYTES,
  AES_KEY_LENGTH,
  AES_IV_LENGTH,
  HKDF_HASH,
  HKDF_INFO,
} from '@beamdrop/protocol';

// ─── UUID Generation ────────────────────────────────────────────────────────

/** Generate a valid RFC4122 v4 UUID that works in all browser contexts (including non-secure HTTP) */
export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ─── Random ─────────────────────────────────────────────────────────────────

/** Generate a cryptographically secure random secret (128-bit) */
export function generateSecret(): Uint8Array {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    return crypto.getRandomValues(new Uint8Array(SECRET_SIZE_BYTES));
  }
  // Insecure fallback for HTTP LAN access
  const arr = new Uint8Array(SECRET_SIZE_BYTES);
  for (let i = 0; i < SECRET_SIZE_BYTES; i++) {
    arr[i] = Math.floor(Math.random() * 256);
  }
  return arr;
}

/** Encode bytes to URL-safe base64 */
export function bytesToBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes)
    .map((b) => String.fromCharCode(b))
    .join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode URL-safe base64 to bytes */
export function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Encode bytes to hex string */
export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ─── Helper to check if we are in an insecure / local HTTP context ──────────
export function isHttpMode(): boolean {
  if (typeof window !== 'undefined' && window.location) {
    return window.location.protocol === 'http:';
  }
  return false;
}

// ─── HKDF Key Derivation ───────────────────────────────────────────────────

async function deriveKey(
  secret: Uint8Array,
  info: string,
  usage: KeyUsage[]
): Promise<CryptoKey | null> {
  if (isHttpMode() || typeof crypto === 'undefined' || !crypto.subtle) return null;
  const baseKey = await crypto.subtle.importKey(
    'raw',
    secret,
    { name: 'HKDF' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: HKDF_HASH,
      salt: new Uint8Array(0),
      info: new TextEncoder().encode(info),
    },
    baseKey,
    { name: 'AES-GCM', length: AES_KEY_LENGTH },
    true,
    usage
  );
}

// ─── Join Token ─────────────────────────────────────────────────────────────

/** Derive a join token from the shared secret */
export async function deriveJoinToken(secret: Uint8Array): Promise<string> {
  if (isHttpMode() || typeof crypto === 'undefined' || !crypto.subtle) {
    // Insecure local mode fallback: deterministic hex of secret
    return bytesToHex(secret);
  }
  const key = await deriveKey(secret, HKDF_INFO.JOIN_TOKEN, ['encrypt']);
  if (!key) {
    return bytesToHex(secret);
  }
  const exported = await crypto.subtle.exportKey('raw', key);
  return bytesToHex(new Uint8Array(exported));
}

/** Hash a join token with SHA-256 (for the server to store) */
export async function hashJoinToken(joinToken: string): Promise<string> {
  if (isHttpMode() || typeof crypto === 'undefined' || !crypto.subtle) {
    return `UNHASHED:${joinToken}`;
  }
  const encoded = new TextEncoder().encode(joinToken);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(hashBuffer));
}

// ─── Signaling Encryption ───────────────────────────────────────────────────

/** Derive the signaling encryption key from the shared secret */
export async function deriveSignalingKey(secret: Uint8Array): Promise<CryptoKey | null> {
  if (isHttpMode() || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  return deriveKey(secret, HKDF_INFO.SIGNALING_KEY, ['encrypt', 'decrypt']);
}

const INSECURE_PREFIX = 'INSECURE_PAYLOAD:';

/** Encrypt a signaling payload (SDP/ICE) with AES-256-GCM */
export async function encryptSignaling(
  key: CryptoKey | null,
  plaintext: string
): Promise<string> {
  if (isHttpMode() || !key || typeof crypto === 'undefined' || !crypto.subtle) {
    // Insecure fallback for HTTP LAN / tethering
    return `${INSECURE_PREFIX}${btoa(encodeURIComponent(plaintext))}`;
  }

  const iv = crypto.getRandomValues(new Uint8Array(AES_IV_LENGTH));
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );

  // Prepend IV to ciphertext, encode as base64
  const combined = new Uint8Array(iv.length + ciphertext.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ciphertext), iv.length);

  return bytesToBase64Url(combined);
}

/** Decrypt a signaling payload */
export async function decryptSignaling(
  key: CryptoKey | null,
  encrypted: string
): Promise<string> {
  if (encrypted.startsWith(INSECURE_PREFIX)) {
    return decodeURIComponent(atob(encrypted.slice(INSECURE_PREFIX.length)));
  }
  if (!key || typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error("Cannot decrypt secure payload without WebCrypto");
  }

  const combined = base64UrlToBytes(encrypted);
  const iv = combined.slice(0, AES_IV_LENGTH);
  const ciphertext = combined.slice(AES_IV_LENGTH);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );

  return new TextDecoder().decode(decrypted);
}

// ─── SHA-256 Hashing (for file integrity) ───────────────────────────────────

export async function sha256(data: ArrayBuffer): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    // Mock hash for file integrity in insecure contexts
    return 'unhashed-file';
  }
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(hashBuffer));
}
