import { describe, it, expect } from 'vitest';
import {
  CreateSessionRequestSchema,
  GuestJoinSchema,
  SignalingRelaySchema,
  FileOfferSchema,
  TextMessageSchema,
  StickerMessageSchema,
} from './schemas';

describe('Protocol Schemas', () => {
  it('validates CreateSessionRequestSchema', () => {
    const valid = { joinTokenHash: 'a'.repeat(64), deviceName: 'MacBook Pro' };
    const parsed = CreateSessionRequestSchema.safeParse(valid);
    expect(parsed.success).toBe(true);

    const invalid = { joinTokenHash: '' };
    const invalidParsed = CreateSessionRequestSchema.safeParse(invalid);
    expect(invalidParsed.success).toBe(false);
  });

  it('validates GuestJoinSchema', () => {
    const valid = {
      type: 'guest_join',
      ts: Date.now(),
      sessionId: 'sess_123',
      joinToken: 'a'.repeat(64),
      deviceName: 'Pixel 9',
    };
    const parsed = GuestJoinSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });

  it('validates SignalingRelaySchema', () => {
    const valid = {
      type: 'signal',
      ts: Date.now(),
      payload: 'base64ciphertext...',
    };
    const parsed = SignalingRelaySchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });

  it('validates FileOfferSchema', () => {
    const valid = {
      type: 'file_offer',
      transferId: crypto.randomUUID(),
      fileName: 'photo.jpg',
      fileSize: 1024 * 1024,
      mimeType: 'image/jpeg',
      chunkSize: 64 * 1024,
      totalChunks: 16,
      isFolder: false,
    };
    const parsed = FileOfferSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });

  it('validates TextMessageSchema', () => {
    const valid = {
      type: 'text_message',
      messageId: crypto.randomUUID(),
      text: 'Hello, World!',
    };
    const parsed = TextMessageSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });

  it('validates StickerMessageSchema', () => {
    const valid = {
      type: 'sticker',
      messageId: crypto.randomUUID(),
      stickerId: 'rocket',
    };
    const parsed = StickerMessageSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });
});
