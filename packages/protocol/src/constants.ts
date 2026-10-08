// ─── BeamDrop Application Constants ─────────────────────────────────────────

export const APP_NAME = 'BeamDrop';
export const APP_VERSION = '1.0.0';
export const PROTOCOL_VERSION = 'BAP/1';

// ─── Session ────────────────────────────────────────────────────────────────

/** Max peers per session (host + guest) */
export const MAX_PEERS_PER_SESSION = 2;

/** Unclaimed session lifetime in milliseconds (5 minutes) */
export const SESSION_UNCLAIMED_TTL_MS = 5 * 60 * 1000;

/** Idle session lifetime after both peers disconnect (10 minutes) */
export const SESSION_IDLE_TTL_MS = 10 * 60 * 1000;

/** Hard max session age (24 hours) */
export const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// ─── Transfer ───────────────────────────────────────────────────────────────

/**
 * Default message size in bytes (64 KiB incl. 4-byte header).
 * Interop-safe floor: every browser must accept ≥64 KiB messages, and the
 * benchmark sweep shows no throughput penalty on typical links. A tuned
 * larger size (per browser pair) can override this via localStorage.
 */
export const DEFAULT_CHUNK_SIZE = 256 * 1024;

/** Fallback chunk size when maxMessageSize is small (64 KiB) */
export const FALLBACK_CHUNK_SIZE = 64 * 1024;

/** Max concurrent active transfers */
export const MAX_CONCURRENT_TRANSFERS = 3;

/** Backpressure high-water mark, normal mode (4 MiB buffer) */
export const BACKPRESSURE_HIGH_WATER = 4 * 1024 * 1024;

/** Backpressure low-water mark, normal mode (1 MiB buffer) */
export const BACKPRESSURE_LOW_WATER = 1 * 1024 * 1024;

/** Backpressure high-water mark, speed mode (8 MiB buffer for high-RTT links) */
export const SPEED_BACKPRESSURE_HIGH = 8 * 1024 * 1024;

/** Backpressure low-water mark, speed mode (2 MiB buffer) */
export const SPEED_BACKPRESSURE_LOW = 2 * 1024 * 1024;

/** Sender read-block size, normal mode (1 MiB) */
export const NORMAL_BLOCK_SIZE = 1024 * 1024;

/** Sender read-block size, speed mode (4 MiB) — fewer, larger file reads */
export const SPEED_BLOCK_SIZE = 4 * 1024 * 1024;

/** Receiver→writer-worker flush threshold: flush batches ≥1 MiB */
export const RECEIVER_BATCH_BYTES = 1024 * 1024;

/** Receiver→writer-worker flush deadline for partial batches (ms) */
export const RECEIVER_BATCH_MS = 25;

/** Files larger than this skip SHA-256 when speed mode is on (1 GiB) */
export const HASH_MAX_BYTES = 1024 * 1024 * 1024;

/** Max bytes held in the receiver worker's reorder window for inline hashing;
 *  beyond this the worker falls back to a single read-back pass (64 MiB) */
export const HASH_PENDING_MAX_BYTES = 64 * 1024 * 1024;

/** Sender waits at most this long for the peer's file_verified (ms) */
export const VERIFY_TIMEOUT_MS = 10_000;

/** localStorage key holding the benchmark-tuned message size (bytes) */
export const TUNED_CHUNK_STORAGE_KEY = 'beamdrop_tuned_chunk';

// ─── Crypto ─────────────────────────────────────────────────────────────────

/** Secret size in bytes (128-bit) */
export const SECRET_SIZE_BYTES = 16;

/** AES-GCM key length in bits */
export const AES_KEY_LENGTH = 256;

/** AES-GCM IV length in bytes */
export const AES_IV_LENGTH = 12;

/** HKDF hash algorithm */
export const HKDF_HASH = 'SHA-256';

/** HKDF info strings for key derivation */
export const HKDF_INFO = {
  JOIN_TOKEN: 'beamdrop-join-token',
  SIGNALING_KEY: 'beamdrop-signaling-key',
  FILE_KEY: 'beamdrop-file-key',
} as const;

// ─── WebRTC ─────────────────────────────────────────────────────────────────

/** Data channel labels */
export const CHANNEL_LABELS = {
  CONTROL: 'beamdrop-control',
  FILE_PREFIX: 'beamdrop-file-',
} as const;

// ─── TURN ───────────────────────────────────────────────────────────────────

/** Default relay data cap per session in bytes (2 GiB) */
export const RELAY_DATA_CAP_BYTES = 2 * 1024 * 1024 * 1024;

// ─── Signaling ──────────────────────────────────────────────────────────────

/** Signaling API version prefix */
export const API_PREFIX = '/api/v1';

/** WebSocket path */
export const WS_PATH = '/ws';

/** Heartbeat / ping interval (30s) */
export const HEARTBEAT_INTERVAL_MS = 30 * 1000;

/** Heartbeat timeout (10s after a missed pong) */
export const HEARTBEAT_TIMEOUT_MS = 10 * 1000;
