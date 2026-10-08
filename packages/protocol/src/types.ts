// ─── Session States ─────────────────────────────────────────────────────────

export type SessionState =
  | 'created'        // Session created, awaiting guest
  | 'claimed'        // Guest joined, awaiting host approval
  | 'approved'       // Host approved, signaling in progress
  | 'connected'      // WebRTC connection established
  | 'disconnected'   // Peer disconnected, may reconnect
  | 'expired'        // Session expired or closed
  | 'denied';        // Host denied the guest

// ─── Transfer States ────────────────────────────────────────────────────────

export type TransferState =
  | 'offered'        // Offer sent, awaiting accept
  | 'accepted'       // Accepted, data channel opening
  | 'transferring'   // Actively sending/receiving chunks
  | 'paused'         // Paused by either side
  | 'verifying'      // Transfer done, checking integrity
  | 'completed'      // Transfer verified and complete
  | 'cancelled'      // Cancelled by either side
  | 'failed';        // Transfer failed with error

export type TransferDirection = 'sending' | 'receiving';

// ─── Connection Types ───────────────────────────────────────────────────────

export type ConnectionType = 'direct' | 'relayed';

export type PeerRole = 'host' | 'guest';

// ─── Timeline Item Types ────────────────────────────────────────────────────

export type TimelineItemType =
  | 'file_transfer'
  | 'text_message'
  | 'sticker'
  | 'system_event';

export interface TimelineItem {
  id: string;
  type: TimelineItemType;
  timestamp: number;
  direction: 'sent' | 'received' | 'system';
}

export interface FileTransferItem extends TimelineItem {
  type: 'file_transfer';
  transferId: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  state: TransferState;
  progress: number;       // 0–1
  speed: number;          // bytes/sec
  eta: number;            // seconds remaining
  sha256?: string;
  isFolder: boolean;
  relativePath?: string;
}

export interface TextMessageItem extends TimelineItem {
  type: 'text_message';
  text: string;
}

export interface StickerItem extends TimelineItem {
  type: 'sticker';
  stickerId: string;
  customTransferId?: string;
}

export interface SystemEventItem extends TimelineItem {
  type: 'system_event';
  event: string;
  detail?: string;
}

// ─── Device Info ────────────────────────────────────────────────────────────

export interface DeviceInfo {
  name: string;
  capabilities: string[];
}

// ─── ICE Server Config ──────────────────────────────────────────────────────

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

// ─── Session Info ───────────────────────────────────────────────────────────

export interface SessionInfo {
  sessionId: string;
  hostToken: string;
  secret: string;
  expiresAt: string;
  iceServers: IceServerConfig[];
  state: SessionState;
  role: PeerRole;
}

// ─── Settings ───────────────────────────────────────────────────────────────

export type AutoAcceptMode = 'always' | 'ask_above_size' | 'ask_always';

export interface UserSettings {
  deviceName: string;
  autoAccept: AutoAcceptMode;
  autoAcceptThresholdMB: number;
  enableHash: boolean;
  /** Maximum-throughput mode: larger send buffers, larger read blocks, and
   *  SHA-256 skipped for files above HASH_MAX_BYTES. */
  speedMode: boolean;
  iceTransportPolicy: 'all' | 'relay';
  theme: 'dark' | 'light' | 'system';
}

export const DEFAULT_SETTINGS: UserSettings = {
  deviceName: '',
  autoAccept: 'always',
  autoAcceptThresholdMB: 100,
  enableHash: true,
  speedMode: true,
  iceTransportPolicy: 'all',
  theme: 'dark',
};

// ─── Error Codes ────────────────────────────────────────────────────────────

export const ErrorCodes = {
  // Session errors
  E_SESSION_NOT_FOUND: 'E_SESSION_NOT_FOUND',
  E_SESSION_EXPIRED: 'E_SESSION_EXPIRED',
  E_SESSION_FULL: 'E_SESSION_FULL',
  E_INVALID_TOKEN: 'E_INVALID_TOKEN',
  E_AUTH_FAILED: 'E_AUTH_FAILED',

  // Connection errors
  E_WEBRTC_FAILED: 'E_WEBRTC_FAILED',
  E_ICE_FAILED: 'E_ICE_FAILED',
  E_SIGNALING_LOST: 'E_SIGNALING_LOST',
  E_PEER_DISCONNECTED: 'E_PEER_DISCONNECTED',

  // Transfer errors
  E_TRANSFER_FAILED: 'E_TRANSFER_FAILED',
  E_INTEGRITY_MISMATCH: 'E_INTEGRITY_MISMATCH',
  E_STORAGE_FULL: 'E_STORAGE_FULL',
  E_FILE_TOO_LARGE: 'E_FILE_TOO_LARGE',
  E_CHANNEL_CLOSED: 'E_CHANNEL_CLOSED',

  // General
  E_UNKNOWN: 'E_UNKNOWN',
  E_INVALID_MESSAGE: 'E_INVALID_MESSAGE',
  E_DENIED: 'E_DENIED',
} as const;

export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes];
