import { describe, it, expect } from 'vitest';
import {
  generateSecret,
  deriveSignalingKey,
  deriveJoinToken,
  hashJoinToken,
  encryptSignaling,
  decryptSignaling,
  sha256,
} from './crypto';

describe('Web Crypto Module', () => {
  it('generates secret and derives keys and join tokens', async () => {
    const secret = generateSecret();
    expect(secret.length).toBe(16);

    const joinToken = await deriveJoinToken(secret);
    expect(joinToken.length).toBeGreaterThan(0);

    const hash = await hashJoinToken(joinToken);
    expect(hash.length).toBe(64); // SHA-256 hex string
  });

  it('encrypts and decrypts signaling payloads end-to-end', async () => {
    const secret = generateSecret();
    const key = await deriveSignalingKey(secret);

    const plaintext = JSON.stringify({ sdp: 'v=0\r\no=- 12345 2 IN IP4 127.0.0.1' });
    const encrypted = await encryptSignaling(key, plaintext);
    expect(typeof encrypted).toBe('string');
    expect(encrypted).not.toBe(plaintext);

    const decrypted = await decryptSignaling(key, encrypted);
    expect(decrypted).toBe(plaintext);
  });

  it('computes sha256 checksum of ArrayBuffer', async () => {
    const data = new TextEncoder().encode('Hello BeamDrop!').buffer;
    const hash = await sha256(data);
    expect(hash.length).toBe(64);
  });
});
