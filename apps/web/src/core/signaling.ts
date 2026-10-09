/**
 * BeamDrop Signaling Client
 *
 * Manages WebSocket connection to the signaling server.
 * Handles: session creation, host/guest auth, approval flow,
 * encrypted signal relay, reconnection.
 */

import type {
  SignalingMessage,
  CreateSessionResponse,
  IceServerConfig,
} from '@beamdrop/protocol';
import { API_PREFIX } from '@beamdrop/protocol';
import {
  generateSecret,
  bytesToBase64Url,
  deriveJoinToken,
  hashJoinToken,
  deriveSignalingKey,
  encryptSignaling,
  decryptSignaling,
} from './crypto';
import { diagnostics } from './diagnostics';

// ─── Types ──────────────────────────────────────────────────────────────────

export type SignalingEventType =
  | 'auth_success'
  | 'guest_request'
  | 'join_result'
  | 'signal'
  | 'session_event'
  | 'error'
  | 'ws_open'
  | 'ws_close';

export interface SignalingEvent {
  type: SignalingEventType;
  data: SignalingMessage | { code?: number; reason?: string };
}

type SignalingListener = (event: SignalingEvent) => void;

// ─── Signaling Client ───────────────────────────────────────────────────────

export class SignalingClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<SignalingListener>();
  private signalingKey: CryptoKey | null = null;
  private _secret: Uint8Array | null = null;
  private _sessionId: string | null = null;
  private queuedSignals: string[] = [];

  get sessionId(): string | null {
    return this._sessionId;
  }

  get secret(): Uint8Array | null {
    return this._secret;
  }

  get secretBase64(): string | null {
    return this._secret ? bytesToBase64Url(this._secret) : null;
  }

  // ─── Event System ───────────────────────────────────────────────────────

  on(listener: SignalingListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: SignalingEvent): void {
    if (event.type === 'signal' && this.listeners.size === 0) {
      console.log('[Signaling] Queuing signal because no listeners are attached');
      const payload = (event.data as { payload?: string }).payload;
      if (payload) {
        this.queuedSignals.push(payload);
      }
      return;
    }
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  flushQueuedSignals(): string[] {
    const signals = [...this.queuedSignals];
    this.queuedSignals = [];
    return signals;
  }

  // ─── Host Flow: Create Session ────────────────────────────────────────

  async createSession(
    deviceName: string,
    signalingBaseUrl?: string
  ): Promise<{
    sessionId: string;
    qrUrl: string;
    iceServers: IceServerConfig[];
    secret: Uint8Array;
    hostToken: string;
    selectedInterface?: string;
    lanIp?: string;
    availableInterfaces: Array<{ ip: string; name: string }>;
    hasCaCert: boolean;
    tunnelUrl?: string | null;
    tunnelActive?: boolean;
    tunnelAvailable?: boolean;
  }> {
    // 1. Generate secret
    const secret = generateSecret();
    this._secret = secret;

    // 2. Derive join token and hash it
    const joinToken = await deriveJoinToken(secret);
    const joinTokenHash = await hashJoinToken(joinToken);

    // 3. Derive signaling encryption key
    this.signalingKey = await deriveSignalingKey(secret);

    // 4. POST /api/v1/sessions
    const baseUrl = signalingBaseUrl ?? '';
    const origin = window.location.origin;
    
    diagnostics.recordStage('S0_Environment', { signalingUrlBase: baseUrl });

    const res = await fetch(`${baseUrl}${API_PREFIX}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ joinTokenHash, deviceName }),
    });

    diagnostics.recordStage('S1_Session', { statusCode: res.status, created: res.ok });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { error?: string }).error ?? `Session creation failed: ${res.status}`);
    }

    const data: CreateSessionResponse = await res.json();
    this._sessionId = data.sessionId;

    // 5. Build QR URL using verified tunnel or LAN IP
    let qrOrigin = origin;
    let selectedInterface = 'Local Network';
    let lanIp: string | undefined;
    let availableInterfaces: Array<{ ip: string; name: string }> = [];
    let hasCaCert = false;
    let tunnelUrl: string | null = null;
    let tunnelActive = false;
    let tunnelAvailable = false;

    try {
      console.log(`[Signaling] Fetching network-info from ${baseUrl}${API_PREFIX}/network-info`);
      const netInfoRes = await fetch(`${baseUrl}${API_PREFIX}/network-info`).catch((e) => {
        console.error('[Signaling] Failed to fetch network-info:', e);
        return null;
      });
      if (netInfoRes?.ok) {
        const netInfo = await netInfoRes.json();
        console.log('[Signaling] Received network-info:', netInfo);
        
        if (netInfo.tunnelUrl) {
          tunnelUrl = netInfo.tunnelUrl;
        }
        if (typeof netInfo.tunnelActive === 'boolean') {
          tunnelActive = netInfo.tunnelActive;
        }
        if (typeof netInfo.tunnelAvailable === 'boolean') {
          tunnelAvailable = netInfo.tunnelAvailable;
        }

        if (tunnelUrl && tunnelActive) {
          qrOrigin = tunnelUrl;
          console.log(`[Signaling] Defaulting qrOrigin to verified SSL tunnel: ${qrOrigin}`);
        } else if (netInfo.lanIp && netInfo.lanIp !== '127.0.0.1') {
          lanIp = netInfo.lanIp;
          const port = window.location.port ? `:${window.location.port}` : '';
          qrOrigin = `${window.location.protocol}//${netInfo.lanIp}${port}`;
          console.log(`[Signaling] Constructed qrOrigin: ${qrOrigin}`);
        } else {
          console.warn('[Signaling] lanIp is missing or 127.0.0.1');
        }

        if (netInfo.selectedInterface) {
          selectedInterface = netInfo.selectedInterface;
        }
        if (Array.isArray(netInfo.available)) {
          availableInterfaces = netInfo.available;
        }
        if (typeof netInfo.hasCaCert === 'boolean') {
          hasCaCert = netInfo.hasCaCert;
        }
      } else {
        console.warn(`[Signaling] network-info response not ok: ${netInfoRes?.status}`);
      }
    } catch (e) {
      console.error('[Signaling] Error in network-info fetch:', e);
    }

    const secretB64 = bytesToBase64Url(secret);
    const qrUrl = `${qrOrigin}/j/${data.sessionId}#${secretB64}`;

    try {
      const urlObj = new URL(qrUrl);
      diagnostics.recordStage('S2_QRLink', { scheme: urlObj.protocol, host: urlObj.host });
    } catch (e) {}

    return {
      sessionId: data.sessionId,
      qrUrl,
      iceServers: data.iceServers,
      secret,
      hostToken: data.hostToken,
      selectedInterface,
      lanIp,
      availableInterfaces,
      hasCaCert,
      tunnelUrl,
      tunnelActive,
      tunnelAvailable,
    };
  }

  // ─── Connect WebSocket as Host ────────────────────────────────────────

  connectAsHost(sessionId: string, hostToken: string, wsBaseUrl?: string): void {
    const base = wsBaseUrl ?? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
    this.connectWebSocket(base);

    this.waitForOpen(() => {
      this.send({
        type: 'host_auth',
        ts: Date.now(),
        sessionId,
        hostToken,
      });
    });
  }

  // ─── Connect WebSocket as Guest ───────────────────────────────────────

  async connectAsGuest(
    sessionId: string,
    secretB64: string,
    deviceName: string,
    wsBaseUrl?: string
  ): Promise<void> {
    // Decode secret from URL fragment
    const { base64UrlToBytes } = await import('./crypto');
    let secret: Uint8Array;
    
    diagnostics.recordStage('S3_GuestPage', { fragmentSPresent: !!secretB64 });

    try {
      secret = base64UrlToBytes(secretB64);
      this._secret = secret;
      this._sessionId = sessionId;

      // Derive keys
      const joinToken = await deriveJoinToken(secret);
      this.signalingKey = await deriveSignalingKey(secret);
      diagnostics.recordStage('S3_GuestPage', { decryptDeriveSucceeded: true });
      
      const base = wsBaseUrl ?? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
      this.connectWebSocket(base);

      this.waitForOpen(() => {
        this.send({
          type: 'guest_join',
          ts: Date.now(),
          sessionId,
          joinToken,
          deviceName,
        });
      });
    } catch (err) {
      diagnostics.recordStage('S3_GuestPage', { decryptDeriveSucceeded: false });
      throw err;
    }
  }

  // ─── Host Decision ───────────────────────────────────────────────────

  approve(): void {
    diagnostics.recordStage('S5_Approval', { approveSent: true });
    this.send({ type: 'host_decision', ts: Date.now(), approved: true });
  }

  deny(): void {
    this.send({ type: 'host_decision', ts: Date.now(), approved: false });
  }

  // ─── Send Encrypted Signal (SDP/ICE) ─────────────────────────────────

  async sendSignal(data: object): Promise<void> {
    const plaintext = JSON.stringify(data);
    const encrypted = await encryptSignaling(this.signalingKey, plaintext);

    this.send({
      type: 'signal',
      ts: Date.now(),
      payload: encrypted,
    });
  }

  /** Decrypt a received signal payload */
  async decryptSignal(payload: string): Promise<unknown> {
    const plaintext = await decryptSignaling(this.signalingKey, payload);
    return JSON.parse(plaintext);
  }

  // ─── Internal WebSocket Management ────────────────────────────────────

  private connectWebSocket(baseUrl: string): void {
    if (this.ws) {
      this.ws.close();
    }

    this.ws = new WebSocket(`${baseUrl}/ws`);

    this.ws.onopen = () => {
      diagnostics.recordStage('S4_SignalingWS', { event: 'open' });
      this.emit({ type: 'ws_open', data: {} as SignalingMessage });
    };

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as SignalingMessage;
        
        if (msg.type === 'auth_success' || msg.type === 'join_result' || msg.type === 'guest_request') {
          diagnostics.recordStage('S4_SignalingWS', { event: msg.type });
        }
        if (msg.type === 'guest_request') {
          diagnostics.recordStage('S5_Approval', { peerJoinedReceivedByHost: true });
        }
        if (msg.type === 'join_result') {
          diagnostics.recordStage('S5_Approval', { receivedByGuest: true });
        }
        
        this.emit({ type: msg.type as SignalingEventType, data: msg });
      } catch {
        console.error('[Signaling] Failed to parse message:', event.data);
      }
    };

    this.ws.onclose = (event) => {
      diagnostics.recordStage('S4_SignalingWS', { event: 'close', code: event.code, reason: event.reason });
      this.emit({
        type: 'ws_close',
        data: { code: event.code, reason: event.reason } as unknown as SignalingMessage,
      });
    };

    this.ws.onerror = () => {
      // The close event will fire after this
    };
  }

  private waitForOpen(cb: () => void): void {
    if (!this.ws) return;
    if (this.ws.readyState === WebSocket.OPEN) {
      cb();
      return;
    }
    const handler = () => {
      this.ws?.removeEventListener('open', handler);
      cb();
    };
    this.ws.addEventListener('open', handler);
  }

  private send(data: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  // ─── Cleanup ──────────────────────────────────────────────────────────

  disconnect(): void {
    this.ws?.close();
    this.ws = null;
    this.listeners.clear();
    this.signalingKey = null;
    this._secret = null;
    this._sessionId = null;
    this.queuedSignals = [];
  }
}

// Singleton instance
export const signalingClient = new SignalingClient();
