import { nanoid } from 'nanoid';
import {
  SESSION_UNCLAIMED_TTL_MS,
  SESSION_IDLE_TTL_MS,
  SESSION_MAX_AGE_MS,
} from '@beamdrop/protocol';
import type { SessionState, IceServerConfig } from '@beamdrop/protocol';
import type { WebSocket } from 'ws';

// ─── Session Store ──────────────────────────────────────────────────────────

export interface Session {
  id: string;
  hostToken: string;
  joinTokenHash: string;
  hostDeviceName: string;
  guestDeviceName?: string;
  state: SessionState;
  createdAt: number;
  expiresAt: number;
  hostSocket: WebSocket | null;
  guestSocket: WebSocket | null;
  iceServers: IceServerConfig[];
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

const sessions = new Map<string, Session>();

// ─── ICE Server Config ──────────────────────────────────────────────────────

function getIceServers(): IceServerConfig[] {
  const turnUrl = process.env.TURN_URL;
  const turnUser = process.env.TURN_USERNAME;
  const turnCred = process.env.TURN_CREDENTIAL;

  const servers: IceServerConfig[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  if (turnUrl && turnUser && turnCred) {
    servers.push({
      urls: turnUrl,
      username: turnUser,
      credential: turnCred,
    });
  } else {
    // Inject fallback public TURN server (OpenRelay) for testing
    // to guarantee NAT traversal success if local firewall or symmetric NAT blocks STUN
    servers.push({
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    });
    servers.push({
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    });
    servers.push({
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    });
  }

  return servers;
}

// ─── Session Lifecycle ──────────────────────────────────────────────────────

export function createSession(joinTokenHash: string, deviceName: string): Session {
  const id = nanoid(21);
  const hostToken = nanoid(32);
  const now = Date.now();
  const iceServers = getIceServers();

  const session: Session = {
    id,
    hostToken,
    joinTokenHash,
    hostDeviceName: deviceName,
    state: 'created',
    createdAt: now,
    expiresAt: now + SESSION_UNCLAIMED_TTL_MS,
    hostSocket: null,
    guestSocket: null,
    iceServers,
    cleanupTimer: null,
  };

  // Schedule cleanup for unclaimed sessions
  session.cleanupTimer = setTimeout(() => {
    expireSession(id);
  }, SESSION_UNCLAIMED_TTL_MS);

  sessions.set(id, session);
  return session;
}

export function getSession(id: string): Session | undefined {
  return sessions.get(id);
}

export function findSessionByHostToken(hostToken: string): Session | undefined {
  for (const session of sessions.values()) {
    if (session.hostToken === hostToken) {
      return session;
    }
  }
  return undefined;
}

export function claimSession(session: Session, guestDeviceName: string): void {
  session.state = 'claimed';
  session.guestDeviceName = guestDeviceName;

  // Extend expiry — the session is now active
  if (session.cleanupTimer) {
    clearTimeout(session.cleanupTimer);
    session.cleanupTimer = null;
  }

  session.expiresAt = session.createdAt + SESSION_MAX_AGE_MS;

  // Set a hard max-age cleanup
  session.cleanupTimer = setTimeout(() => {
    expireSession(session.id);
  }, SESSION_MAX_AGE_MS);
}

export function approveSession(session: Session): void {
  session.state = 'approved';
}

export function denySession(session: Session): void {
  session.state = 'denied';
}

export function setConnected(session: Session): void {
  session.state = 'connected';
}

export function expireSession(id: string): void {
  const session = sessions.get(id);
  if (!session) return;

  session.state = 'expired';

  // Notify connected peers
  const expireMsg = JSON.stringify({
    type: 'session_event',
    ts: Date.now(),
    event: 'session_expired',
  });

  if (session.hostSocket?.readyState === 1) {
    session.hostSocket.send(expireMsg);
    session.hostSocket.close(1000, 'session_expired');
  }
  if (session.guestSocket?.readyState === 1) {
    session.guestSocket.send(expireMsg);
    session.guestSocket.close(1000, 'session_expired');
  }

  if (session.cleanupTimer) {
    clearTimeout(session.cleanupTimer);
  }

  sessions.delete(id);
}

export function handlePeerDisconnect(session: Session, role: 'host' | 'guest'): void {
  if (role === 'host') {
    session.hostSocket = null;
  } else {
    session.guestSocket = null;
  }

  // Notify the other peer
  const otherSocket = role === 'host' ? session.guestSocket : session.hostSocket;
  if (otherSocket?.readyState === 1) {
    otherSocket.send(JSON.stringify({
      type: 'session_event',
      ts: Date.now(),
      event: 'peer_disconnected',
    }));
  }

  // If both disconnected, start idle timer
  if (!session.hostSocket && !session.guestSocket) {
    if (session.cleanupTimer) {
      clearTimeout(session.cleanupTimer);
    }
    session.state = 'disconnected';
    session.cleanupTimer = setTimeout(() => {
      expireSession(session.id);
    }, SESSION_IDLE_TTL_MS);
  }
}

// ─── Cleanup ────────────────────────────────────────────────────────────────

/** Periodically clean expired sessions (safety net) */
export function startCleanupInterval(): ReturnType<typeof setInterval> {
  return setInterval(() => {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (now > session.expiresAt) {
        expireSession(id);
      }
    }
  }, 60_000); // every minute
}

export function getSessionCount(): number {
  return sessions.size;
}
