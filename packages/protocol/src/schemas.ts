import { z } from 'zod';

// ═══════════════════════════════════════════════════════════════════════════
// SIGNALING MESSAGES — HTTP API
// ═══════════════════════════════════════════════════════════════════════════

/** POST /api/v1/sessions — request body */
export const CreateSessionRequestSchema = z.object({
  joinTokenHash: z.string().min(1).describe('SHA-256 hash of the join token, hex-encoded'),
  deviceName: z.string().max(64).optional().default('Unknown Device'),
  hostLanIp: z.string().optional().describe('Local LAN IP of the host device'),
});
export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;

/** POST /api/v1/sessions — response body */
export const CreateSessionResponseSchema = z.object({
  sessionId: z.string().min(1),
  hostToken: z.string().min(1).describe('Opaque bearer token for the host WebSocket'),
  expiresAt: z.string().datetime(),
  iceServers: z.array(z.object({
    urls: z.union([z.string(), z.array(z.string())]),
    username: z.string().optional(),
    credential: z.string().optional(),
  })),
});
export type CreateSessionResponse = z.infer<typeof CreateSessionResponseSchema>;

// ═══════════════════════════════════════════════════════════════════════════
// SIGNALING MESSAGES — WebSocket
// ═══════════════════════════════════════════════════════════════════════════

/** Base envelope for all WebSocket signaling messages */
export const SignalingMessageBaseSchema = z.object({
  type: z.string(),
  ts: z.number().describe('Unix epoch ms'),
});

// ─── Host → Server ──────────────────────────────────────────────────────────

export const HostAuthSchema = z.object({
  type: z.literal('host_auth'),
  ts: z.number(),
  sessionId: z.string(),
  hostToken: z.string(),
});
export type HostAuth = z.infer<typeof HostAuthSchema>;

// ─── Guest → Server ─────────────────────────────────────────────────────────

export const GuestJoinSchema = z.object({
  type: z.literal('guest_join'),
  ts: z.number(),
  sessionId: z.string(),
  joinToken: z.string().describe('The raw join token; server hashes & compares'),
  deviceName: z.string().max(64).optional().default('Unknown Device'),
});
export type GuestJoin = z.infer<typeof GuestJoinSchema>;

// ─── Server → Host ──────────────────────────────────────────────────────────

export const GuestRequestSchema = z.object({
  type: z.literal('guest_request'),
  ts: z.number(),
  guestDeviceName: z.string(),
  guestIp: z.string().optional(),
});
export type GuestRequest = z.infer<typeof GuestRequestSchema>;

// ─── Host → Server (approval) ───────────────────────────────────────────────

export const HostDecisionSchema = z.object({
  type: z.literal('host_decision'),
  ts: z.number(),
  approved: z.boolean(),
});
export type HostDecision = z.infer<typeof HostDecisionSchema>;

// ─── Server → Guest (approval result) ───────────────────────────────────────

export const JoinResultSchema = z.object({
  type: z.literal('join_result'),
  ts: z.number(),
  approved: z.boolean(),
  reason: z.string().optional(),
  clientIp: z.string().optional(),
  hostLanIp: z.string().optional(),
  iceServers: z.array(z.object({
    urls: z.union([z.string(), z.array(z.string())]),
    username: z.string().optional(),
    credential: z.string().optional(),
  })).optional(),
});
export type JoinResult = z.infer<typeof JoinResultSchema>;

// ─── Peer ↔ Server (signaling relay) ────────────────────────────────────────

export const SignalingRelaySchema = z.object({
  type: z.literal('signal'),
  ts: z.number(),
  payload: z.string().describe('Encrypted SDP/ICE blob, opaque to server'),
});
export type SignalingRelay = z.infer<typeof SignalingRelaySchema>;

// ─── Server → Peer (errors) ─────────────────────────────────────────────────

export const SignalingErrorSchema = z.object({
  type: z.literal('error'),
  ts: z.number(),
  code: z.string(),
  message: z.string(),
});
export type SignalingError = z.infer<typeof SignalingErrorSchema>;

// ─── Server → Peer (session events) ────────────────────────────────────────

export const SessionEventSchema = z.object({
  type: z.literal('session_event'),
  ts: z.number(),
  event: z.enum(['peer_connected', 'peer_disconnected', 'session_expired']),
});
export type SessionEvent = z.infer<typeof SessionEventSchema>;

// ─── Auth success ───────────────────────────────────────────────────────────

export const AuthSuccessSchema = z.object({
  type: z.literal('auth_success'),
  ts: z.number(),
});
export type AuthSuccess = z.infer<typeof AuthSuccessSchema>;

// ─── Union of all signaling messages ────────────────────────────────────────

export const SignalingMessageSchema = z.discriminatedUnion('type', [
  HostAuthSchema,
  GuestJoinSchema,
  GuestRequestSchema,
  HostDecisionSchema,
  JoinResultSchema,
  SignalingRelaySchema,
  SignalingErrorSchema,
  SessionEventSchema,
  AuthSuccessSchema,
]);
export type SignalingMessage = z.infer<typeof SignalingMessageSchema>;

// ═══════════════════════════════════════════════════════════════════════════
// PEER-TO-PEER CONTROL CHANNEL MESSAGES (over WebRTC data channel)
// ═══════════════════════════════════════════════════════════════════════════

// ─── Hello handshake ────────────────────────────────────────────────────────

export const HelloSchema = z.object({
  type: z.literal('hello'),
  protocolVersion: z.string(),
  deviceName: z.string().max(64),
  capabilities: z.array(z.string()).default([]),
});
export type Hello = z.infer<typeof HelloSchema>;

export const HelloAckSchema = z.object({
  type: z.literal('hello_ack'),
  protocolVersion: z.string(),
  deviceName: z.string().max(64),
  capabilities: z.array(z.string()).default([]),
});
export type HelloAck = z.infer<typeof HelloAckSchema>;

// ─── File transfer ──────────────────────────────────────────────────────────

export const FileOfferSchema = z.object({
  type: z.literal('file_offer'),
  transferId: z.string().uuid(),
  fileName: z.string(),
  fileSize: z.number().int().nonnegative(),
  mimeType: z.string().default('application/octet-stream'),
  chunkSize: z.number().int().positive(),
  totalChunks: z.number().int().positive(),
  isFolder: z.boolean().default(false),
  relativePath: z.string().optional(),
});
export type FileOffer = z.infer<typeof FileOfferSchema>;

export const FileAcceptSchema = z.object({
  type: z.literal('file_accept'),
  transferId: z.string().uuid(),
});
export type FileAccept = z.infer<typeof FileAcceptSchema>;

export const FileRejectSchema = z.object({
  type: z.literal('file_reject'),
  transferId: z.string().uuid(),
  reason: z.string().optional(),
});
export type FileReject = z.infer<typeof FileRejectSchema>;

export const FileCompleteSchema = z.object({
  type: z.literal('file_complete'),
  transferId: z.string().uuid(),
  sha256: z.string().optional().describe('Hex-encoded SHA-256 of the entire file'),
});
export type FileComplete = z.infer<typeof FileCompleteSchema>;

export const FileVerifiedSchema = z.object({
  type: z.literal('file_verified'),
  transferId: z.string().uuid(),
  ok: z.boolean(),
});
export type FileVerified = z.infer<typeof FileVerifiedSchema>;

export const FileCancelSchema = z.object({
  type: z.literal('file_cancel'),
  transferId: z.string().uuid(),
  reason: z.string().optional(),
});
export type FileCancel = z.infer<typeof FileCancelSchema>;

export const FilePauseSchema = z.object({
  type: z.literal('file_pause'),
  transferId: z.string().uuid(),
});
export type FilePause = z.infer<typeof FilePauseSchema>;

export const FileResumeSchema = z.object({
  type: z.literal('file_resume'),
  transferId: z.string().uuid(),
});
export type FileResume = z.infer<typeof FileResumeSchema>;

// ─── Benchmark (Settings → Advanced speed tests) ────────────────────────────

export const BenchStartSchema = z.object({
  type: z.literal('bench_start'),
  testId: z.string().uuid(),
  mode: z.enum(['link']),
  bytes: z.number().int().positive(),
  chunkSize: z.number().int().positive(),
});
export type BenchStart = z.infer<typeof BenchStartSchema>;

export const BenchReadySchema = z.object({
  type: z.literal('bench_ready'),
  testId: z.string().uuid(),
});
export type BenchReady = z.infer<typeof BenchReadySchema>;

export const BenchResultSchema = z.object({
  type: z.literal('bench_result'),
  testId: z.string().uuid(),
  bytes: z.number().int().nonnegative(),
  receiveMs: z.number().nonnegative().describe('Receiver-side first-byte → last-byte time'),
});
export type BenchResult = z.infer<typeof BenchResultSchema>;

// ─── Text messages ──────────────────────────────────────────────────────────

export const TextMessageSchema = z.object({
  type: z.literal('text_message'),
  messageId: z.string().uuid(),
  text: z.string().max(10_000),
});
export type TextMessage = z.infer<typeof TextMessageSchema>;

// ─── Stickers ───────────────────────────────────────────────────────────────

export const StickerMessageSchema = z.object({
  type: z.literal('sticker'),
  messageId: z.string().uuid(),
  stickerId: z.string(),
  /** If custom, the sticker image data is sent as a file transfer */
  customTransferId: z.string().uuid().optional(),
});
export type StickerMessage = z.infer<typeof StickerMessageSchema>;

// ─── Presence ───────────────────────────────────────────────────────────────

export const PresenceSchema = z.object({
  type: z.literal('presence'),
  status: z.enum(['typing', 'idle']),
});
export type Presence = z.infer<typeof PresenceSchema>;

// ─── Health / Keepalive ───────────────────────────────────────────────────

export const PingSchema = z.object({
  type: z.literal('ping'),
  ts: z.number(),
});
export type Ping = z.infer<typeof PingSchema>;

export const PongSchema = z.object({
  type: z.literal('pong'),
  ts: z.number(),
});
export type Pong = z.infer<typeof PongSchema>;

// ─── Connection close ───────────────────────────────────────────────────────

export const GoodbyeSchema = z.object({
  type: z.literal('goodbye'),
  reason: z.enum(['user_close', 'session_expired', 'error']).default('user_close'),
});
export type Goodbye = z.infer<typeof GoodbyeSchema>;

// ─── Union of all peer messages ─────────────────────────────────────────────

export const PeerMessageSchema = z.discriminatedUnion('type', [
  HelloSchema,
  HelloAckSchema,
  FileOfferSchema,
  FileAcceptSchema,
  FileRejectSchema,
  FileCompleteSchema,
  FileVerifiedSchema,
  FileCancelSchema,
  FilePauseSchema,
  FileResumeSchema,
  BenchStartSchema,
  BenchReadySchema,
  BenchResultSchema,
  TextMessageSchema,
  StickerMessageSchema,
  PresenceSchema,
  PingSchema,
  PongSchema,
  GoodbyeSchema,
]);
export type PeerMessage = z.infer<typeof PeerMessageSchema>;
