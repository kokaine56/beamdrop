import type { WebSocket, RawData } from 'ws';
import {
  HostAuthSchema,
  GuestJoinSchema,
  HostDecisionSchema,
  SignalingRelaySchema,
} from '@beamdrop/protocol';
import type { SignalingMessage } from '@beamdrop/protocol';
import {
  getSession,
  claimSession,
  approveSession,
  denySession,
  handlePeerDisconnect,
} from './sessions.js';

// ─── Track which socket belongs to which session ────────────────────────────

interface SocketContext {
  sessionId: string;
  role: 'host' | 'guest';
}

const socketContexts = new WeakMap<WebSocket, SocketContext>();

// ─── Helpers ────────────────────────────────────────────────────────────────

function cleanClientIp(raw?: string): string | undefined {
  if (!raw) return undefined;
  const ip = raw.trim();
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  if (ip === '::1' || ip === '127.0.0.1') return undefined;
  return ip;
}

function sendError(ws: WebSocket, code: string, message: string): void {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify({ type: 'error', ts: Date.now(), code, message }));
  }
}

function sendJSON(ws: WebSocket, data: object): void {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(data));
  }
}

// ─── Message Handler ────────────────────────────────────────────────────────

export function handleWebSocketMessage(ws: WebSocket, raw: RawData): void {
  let msg: SignalingMessage;
  try {
    const parsed = JSON.parse(raw.toString());
    // We'll do per-type validation below
    msg = parsed as SignalingMessage;
  } catch {
    sendError(ws, 'E_INVALID_MESSAGE', 'Invalid JSON');
    return;
  }

  switch (msg.type) {
    case 'host_auth':
      handleHostAuth(ws, msg);
      break;
    case 'guest_join':
      handleGuestJoin(ws, msg);
      break;
    case 'host_decision':
      handleHostDecision(ws, msg);
      break;
    case 'signal':
      handleSignalRelay(ws, msg);
      break;
    default:
      sendError(ws, 'E_INVALID_MESSAGE', `Unknown message type: ${(msg as { type: string }).type}`);
  }
}

// ─── Host Auth ──────────────────────────────────────────────────────────────

function handleHostAuth(ws: WebSocket, raw: unknown): void {
  const parsed = HostAuthSchema.safeParse(raw);
  if (!parsed.success) {
    sendError(ws, 'E_INVALID_MESSAGE', 'Invalid host_auth message');
    return;
  }

  const { sessionId, hostToken } = parsed.data;
  const session = getSession(sessionId);

  if (!session) {
    sendError(ws, 'E_SESSION_NOT_FOUND', 'Session not found');
    return;
  }

  if (session.hostToken !== hostToken) {
    sendError(ws, 'E_AUTH_FAILED', 'Invalid host token');
    return;
  }

  if (session.state === 'expired') {
    sendError(ws, 'E_SESSION_EXPIRED', 'Session expired');
    return;
  }

  session.hostSocket = ws;
  socketContexts.set(ws, { sessionId, role: 'host' });

  sendJSON(ws, { type: 'auth_success', ts: Date.now() });
}

// ─── Guest Join ─────────────────────────────────────────────────────

async function handleGuestJoin(ws: WebSocket, raw: unknown): Promise<void> {
  const parsed = GuestJoinSchema.safeParse(raw);
  if (!parsed.success) {
    sendError(ws, 'E_INVALID_MESSAGE', 'Invalid guest_join message');
    return;
  }

  const { sessionId, joinToken, deviceName } = parsed.data;
  const session = getSession(sessionId);

  if (!session) {
    sendError(ws, 'E_SESSION_NOT_FOUND', 'Session not found');
    return;
  }

  if (session.state === 'expired') {
    sendError(ws, 'E_SESSION_EXPIRED', 'Session expired');
    return;
  }

  if (session.guestSocket) {
    sendError(ws, 'E_SESSION_FULL', 'Session already has a guest');
    return;
  }

  // Check token
  if (session.joinTokenHash.startsWith('UNHASHED:')) {
    // Insecure local mode fallback
    const expected = session.joinTokenHash.slice('UNHASHED:'.length);
    if (expected !== joinToken) {
      sendError(ws, 'E_INVALID_TOKEN', 'Invalid join token');
      return;
    }
  } else {
    // Hash the join token and compare
    const encoder = new TextEncoder();
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(joinToken));
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const joinTokenHash = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

    if (session.joinTokenHash !== joinTokenHash) {
      sendError(ws, 'E_INVALID_TOKEN', 'Invalid join token');
      return;
    }
  }

  // Token valid — attach guest socket and notify host
  session.guestSocket = ws;
  socketContexts.set(ws, { sessionId, role: 'guest' });
  claimSession(session, deviceName);

  const guestIp = (ws as any)._clientIp || cleanClientIp((ws as any)._socket?.remoteAddress);

  // Notify host about the guest request
  if (session.hostSocket?.readyState === 1) {
    sendJSON(session.hostSocket, {
      type: 'guest_request',
      ts: Date.now(),
      guestDeviceName: deviceName,
      guestIp,
    });
  }
}

// ─── Host Decision ──────────────────────────────────────────────────────────

function handleHostDecision(ws: WebSocket, raw: unknown): void {
  const parsed = HostDecisionSchema.safeParse(raw);
  if (!parsed.success) {
    sendError(ws, 'E_INVALID_MESSAGE', 'Invalid host_decision message');
    return;
  }

  const ctx = socketContexts.get(ws);
  if (!ctx || ctx.role !== 'host') {
    sendError(ws, 'E_AUTH_FAILED', 'Not authenticated as host');
    return;
  }

  const session = getSession(ctx.sessionId);
  if (!session) {
    sendError(ws, 'E_SESSION_NOT_FOUND', 'Session not found');
    return;
  }

  const { approved } = parsed.data;

  if (approved) {
    approveSession(session);
    const guestClientIp = (session.guestSocket as any)?._clientIp || cleanClientIp((session.guestSocket as any)?._socket?.remoteAddress);

    // Send approval to guest with ICE server config and host's actual LAN IP
    if (session.guestSocket?.readyState === 1) {
      sendJSON(session.guestSocket, {
        type: 'join_result',
        ts: Date.now(),
        approved: true,
        iceServers: session.iceServers,
        hostLanIp: session.hostLanIp,
        clientIp: guestClientIp,
      });
    }
  } else {
    denySession(session);
    if (session.guestSocket?.readyState === 1) {
      sendJSON(session.guestSocket, {
        type: 'join_result',
        ts: Date.now(),
        approved: false,
        reason: 'Host denied the connection',
      });
      session.guestSocket.close(1000, 'denied');
    }
    session.guestSocket = null;
  }
}

// ─── Signal Relay ───────────────────────────────────────────────────────────

function handleSignalRelay(ws: WebSocket, raw: unknown): void {
  const parsed = SignalingRelaySchema.safeParse(raw);
  if (!parsed.success) {
    sendError(ws, 'E_INVALID_MESSAGE', 'Invalid signal message');
    return;
  }

  const ctx = socketContexts.get(ws);
  if (!ctx) {
    sendError(ws, 'E_AUTH_FAILED', 'Not authenticated');
    return;
  }

  const session = getSession(ctx.sessionId);
  if (!session) {
    sendError(ws, 'E_SESSION_NOT_FOUND', 'Session not found');
    return;
  }

  // Relay to the other peer (server never decrypts the payload)
  const targetSocket = ctx.role === 'host' ? session.guestSocket : session.hostSocket;
  if (targetSocket?.readyState === 1) {
    sendJSON(targetSocket, {
      type: 'signal',
      ts: Date.now(),
      payload: parsed.data.payload,
    });
  }
}

// ─── Disconnect Handler ────────────────────────────────────────────────────

export function handleWebSocketClose(ws: WebSocket): void {
  const ctx = socketContexts.get(ws);
  if (!ctx) return;

  const session = getSession(ctx.sessionId);
  if (session) {
    handlePeerDisconnect(session, ctx.role);
  }

  socketContexts.delete(ws);
}
