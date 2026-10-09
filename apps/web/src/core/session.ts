/**
 * BeamDrop Session Orchestrator
 *
 * Ties together signaling, WebRTC, and transfer engine.
 * This is the main coordination layer that the UI interacts with.
 */

import { signalingClient } from './signaling';
import { webrtcManager } from './webrtc';
import { transferEngine } from './transfer';
import { benchmark } from './benchmark';
import { generateUUID } from './crypto';
import { checkDeviceCapabilities } from './capabilities';
import { useAppStore } from '../stores/app-store';
import { useTimelineStore } from '../stores/timeline-store';
import type { FileOffer, PeerMessage, Hello, HelloAck, IceServerConfig, BenchStart, BenchReady, BenchResult } from '@beamdrop/protocol';

// ─── IP Validation Helpers ──────────────────────────────────────────────────

function isIpAddress(ip?: string | null): boolean {
  if (!ip) return false;
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(ip);
}

function isPrivateIp(ip?: string | null): boolean {
  if (!ip || !isIpAddress(ip)) return false;
  const parts = ip.split('.').map(Number);
  // 10.0.0.0/8
  if (parts[0] === 10) return true;
  // 172.16.0.0/12
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  // 192.168.0.0/16
  if (parts[0] === 192 && parts[1] === 168) return true;
  // 169.254.0.0/16 (Link-local / USB tethering)
  if (parts[0] === 169 && parts[1] === 254) return true;
  return false;
}

// ─── Session Orchestrator ───────────────────────────────────────────────────

class SessionOrchestrator {
  private unsubSignaling: (() => void) | null = null;
  private unsubWebRTC: (() => void) | null = null;
  private webrtcListenersSetup = false;
  private connectionTimeout: ReturnType<typeof setTimeout> | null = null;
  private disconnectGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private isInterrupted = false;

  // ─── Disconnect Grace Period ─────────────────────────────────────────

  private startDisconnectGraceTimer(): void {
    if (this.disconnectGraceTimer) return;
    this.isInterrupted = true;
    const timeline = useTimelineStore.getState();
    timeline.addSystemEvent('Connection interrupted', 'Reconnecting…');

    // 15-second grace period for ICE to reconnect or candidate pair to switch
    this.disconnectGraceTimer = setTimeout(() => {
      this.disconnectGraceTimer = null;
      this.isInterrupted = false;

      const pc = webrtcManager.peerConnection;
      const pcState = pc?.connectionState;
      const iceState = pc?.iceConnectionState;

      if (!pc || pcState === 'failed' || pcState === 'disconnected' || iceState === 'failed' || iceState === 'disconnected') {
        console.warn('[Session] Grace period expired without recovery, marking connection lost');
        const store = useAppStore.getState();
        store.setConnected(false);
        store.setError('Connection lost');
        timeline.addSystemEvent('Connection lost', 'WebRTC link could not recover');

        // Cancel any active in-flight transfers
        const active = timeline.entries.filter(
          (e) => e.type === 'file_transfer' && ['offered', 'accepted', 'transferring', 'verifying'].includes((e as any).state)
        );
        for (const item of active) {
          transferEngine.cancelTransfer((item as any).transferId, 'Connection lost');
        }
      }
    }, 15_000);
  }

  private clearDisconnectGraceTimer(): void {
    if (this.disconnectGraceTimer) {
      clearTimeout(this.disconnectGraceTimer);
      this.disconnectGraceTimer = null;
    }
    if (this.isInterrupted) {
      this.isInterrupted = false;
      useTimelineStore.getState().addSystemEvent('Connected', 'Connection restored');
    }
  }

  // ─── Host: Create Session ───────────────────────────────────────────

  async createSession(): Promise<void> {
    const store = useAppStore.getState();
    store.setLoading(true);
    store.setError(null);

    try {
      const result = await signalingClient.createSession(
        store.localDevice.name
      );

      store.setSession(result.sessionId, '', bytesToBase64Url(result.secret), result.iceServers);
      store.setRole('host');
      store.setQrUrl(result.qrUrl);
      store.setSessionState('created');
      store.setNetworkInfo({
        selectedInterface: result.selectedInterface,
        available: result.availableInterfaces,
        hasCaCert: result.hasCaCert,
        tunnelUrl: result.tunnelUrl,
        tunnelActive: result.tunnelActive,
        tunnelAvailable: result.tunnelAvailable,
      });

      checkDeviceCapabilities().then((caps) => {
        store.setCapabilities(caps);
      });

      // Connect WebSocket as host
      const hostToken = (await fetch(`/api/v1/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          joinTokenHash: await hashJoinTokenFromSecret(result.secret),
          deviceName: store.localDevice.name,
          hostLanIp: result.lanIp,
        }),
      }).then(r => r.json())).hostToken;

      this.setupSignalingListeners();
      signalingClient.connectAsHost(result.sessionId, hostToken);

      store.setLoading(false);
    } catch (err) {
      store.setError((err as Error).message);
      store.setLoading(false);
    }
  }

  /** Simplified host flow — createSession on signaling client does the POST */
  async startAsHost(): Promise<void> {
    const store = useAppStore.getState();
    // Reentrancy guard: a second invocation while creating, or while a
    // session already exists, is a no-op (double-click / double-fire).
    if (store.isLoading || store.sessionId) return;
    store.setLoading(true);
    store.setError(null);

    try {
      const result = await signalingClient.createSession(store.localDevice.name);

      store.setSession(result.sessionId, result.hostToken, signalingClient.secretBase64 ?? '', result.iceServers);
      store.setRole('host');
      store.setQrUrl(result.qrUrl, result.selectedInterface);
      store.setSessionState('created');
      store.setNetworkInfo({
        selectedInterface: result.selectedInterface,
        available: result.availableInterfaces,
        hasCaCert: result.hasCaCert,
        tunnelUrl: result.tunnelUrl,
        tunnelActive: result.tunnelActive,
        tunnelAvailable: result.tunnelAvailable,
      });

      checkDeviceCapabilities().then((caps) => {
        store.setCapabilities(caps);
      });

      if (result.lanIp && isIpAddress(result.lanIp)) {
        webrtcManager.setMyIp(result.lanIp);
      } else if (isIpAddress(window.location.hostname)) {
        webrtcManager.setMyIp(window.location.hostname);
      }

      this.setupSignalingListeners();
      signalingClient.connectAsHost(result.sessionId, result.hostToken);

      store.setLoading(false);
    } catch (err) {
      store.setError((err as Error).message);
      store.setLoading(false);
    }
  }

  // ─── Guest: Join Session ────────────────────────────────────────────

  async joinSession(sessionId: string, secretBase64: string): Promise<void> {
    const store = useAppStore.getState();
    store.setLoading(true);
    store.setError(null);

    try {
      store.setRole('guest');
      store.setSessionState('created');

      checkDeviceCapabilities().then((caps) => {
        store.setCapabilities(caps);
      });

      // Only set peer IP if host is accessed directly via a raw IP address (not a domain or tunnel)
      if (isIpAddress(window.location.hostname)) {
        webrtcManager.setPeerIp(window.location.hostname);
      }

      this.setupSignalingListeners();
      await signalingClient.connectAsGuest(sessionId, secretBase64, store.localDevice.name);

      store.setLoading(false);
    } catch (err) {
      store.setError((err as Error).message);
      store.setLoading(false);
    }
  }

  // ─── Host: Approve/Deny Guest ───────────────────────────────────────

  approveGuest(): void {
    signalingClient.approve();
    useAppStore.getState().setSessionState('approved');
    this.setupWebRTCListeners();
    this.startConnectionTimeout();

    // Start WebRTC offer
    const store = useAppStore.getState();
    const urlParams = new URLSearchParams(window.location.search);
    const forceRelay = urlParams.get('relay') === '1';
    
    webrtcManager.createOffer(
      store.iceServers,
      forceRelay ? 'relay' : store.settings.iceTransportPolicy as RTCIceTransportPolicy
    ).catch(err => {
      console.error('[Session] Failed to create or send offer:', err);
      store.setError('Failed to establish WebRTC connection. ' + err.message);
    });
  }

  denyGuest(): void {
    signalingClient.deny();
    useAppStore.getState().setSessionState('denied');
  }

  // ─── Signaling Event Listeners ──────────────────────────────────────

  private startConnectionTimeout(): void {
    if (this.connectionTimeout) clearTimeout(this.connectionTimeout);
    this.connectionTimeout = setTimeout(() => {
      const store = useAppStore.getState();
      if (!store.isConnected) {
        console.error('[Session] WebRTC connection timeout');
        store.setWebRTCState('failed');
        store.setSessionState('disconnected');
        store.setError('Connection timed out. Please check your network and try again.');
      }
    }, 30000);
  }

  private setupSignalingListeners(): void {
    this.unsubSignaling?.();

    this.unsubSignaling = signalingClient.on((event) => {
      const store = useAppStore.getState();
      const timeline = useTimelineStore.getState();

      switch (event.type) {
        case 'auth_success':
          // Host authenticated
          break;

        case 'guest_request': {
          const data = event.data as { guestDeviceName: string; guestIp?: string };
          store.setSessionState('claimed');
          store.setRemoteDevice({ name: data.guestDeviceName, capabilities: [] });
          // Only set peer IP if it is a genuine private LAN IP address (ignore proxy/WAN IPs)
          if (data.guestIp && isPrivateIp(data.guestIp)) {
            webrtcManager.setPeerIp(data.guestIp);
          }
          break;
        }

        case 'join_result': {
          const data = event.data as {
            approved: boolean;
            iceServers?: IceServerConfig[];
            reason?: string;
            clientIp?: string;
            hostLanIp?: string;
          };
          if (data.approved) {
            if (data.iceServers) {
              store.setSession(
                signalingClient.sessionId || store.sessionId || '',
                store.hostToken || '',
                signalingClient.secretBase64 || store.secret || '',
                data.iceServers
              );
            }
            // Only unmask guest IP if clientIp is an actual private LAN IP
            if (data.clientIp && isPrivateIp(data.clientIp)) {
              webrtcManager.setMyIp(data.clientIp);
            }
            // Unmask host peer IP from host's genuine LAN IP or raw direct IP hostname
            if (data.hostLanIp && isIpAddress(data.hostLanIp)) {
              webrtcManager.setPeerIp(data.hostLanIp);
            } else if (isIpAddress(window.location.hostname)) {
              webrtcManager.setPeerIp(window.location.hostname);
            }
            store.setSessionState('approved');
            // Guest side — setup WebRTC listeners and wait for signals
            this.setupWebRTCListeners();
            this.startConnectionTimeout();
          } else {
            store.setSessionState('denied');
            store.setError(data.reason ?? 'Connection denied by host');
          }
          break;
        }

        case 'signal': {
          const data = event.data as { payload: string };
          // Forward encrypted signal to WebRTC manager
          this.setupWebRTCListeners(); // Ensure listeners are set up
          const urlParams = new URLSearchParams(window.location.search);
          const forceRelay = urlParams.get('relay') === '1';
          webrtcManager.handleSignal(
            data.payload,
            store.iceServers,
            forceRelay ? 'relay' : store.settings.iceTransportPolicy as RTCIceTransportPolicy
          ).catch((err) => {
            console.error('[Session] handleSignal error:', err);
            store.setError('WebRTC negotiation failed');
          });
          break;
        }

        case 'session_event': {
          const data = event.data as { event: string };
          if (data.event === 'peer_disconnected') {
            // Check if WebRTC direct P2P link is still active
            const p2pAlive = webrtcManager.connectionState === 'connected' ||
                             webrtcManager.iceConnectionState === 'connected';
            const hasTransfers = timeline.entries.some(
              (e) => e.type === 'file_transfer' && ['offered', 'accepted', 'transferring', 'verifying'].includes((e as any).state)
            );
            if (p2pAlive || hasTransfers) {
              console.warn('[Session] Signaling reported peer_disconnected, but WebRTC direct P2P link is active — maintaining session.');
              break;
            }
            store.setConnected(false);
            timeline.addSystemEvent('Peer disconnected');
          } else if (data.event === 'session_expired') {
            store.setSessionState('expired');
            timeline.addSystemEvent('Session expired');
          }
          break;
        }

        case 'error': {
          const data = event.data as { message: string };
          store.setError(data.message);
          break;
        }

        case 'ws_close': {
          // Signaling WebSocket disconnected — P2P connection continues uninterrupted
          console.log('[Session] Signaling WebSocket disconnected (P2P data channels remain open)');
          break;
        }
      }
    });
  }

  // ─── WebRTC Event Listeners ─────────────────────────────────────────

  private setupWebRTCListeners(): void {
    if (this.webrtcListenersSetup) return;
    this.webrtcListenersSetup = true;

    this.unsubWebRTC?.();

    this.unsubWebRTC = webrtcManager.on((event) => {
      const store = useAppStore.getState();
      const timeline = useTimelineStore.getState();

      switch (event.type) {
        case 'control_open':
          // Control channel open — send hello
          webrtcManager.sendHello(
            store.localDevice.name,
            store.localDevice.capabilities
          );
          break;

        case 'control_message': {
          const msg = event.data as PeerMessage;
          this.handlePeerMessage(msg);
          break;
        }

        case 'control_close': {
          const hasTransfers = timeline.entries.some(
            (e) => e.type === 'file_transfer' && ['offered', 'accepted', 'transferring', 'verifying'].includes((e as any).state)
          );
          if (!hasTransfers) {
            store.setConnected(false);
            timeline.addSystemEvent('Connection closed');
          }
          break;
        }

        case 'connection_state_change': {
          const state = event.data as RTCPeerConnectionState;
          store.setWebRTCState(state);
          if (state === 'connected') {
            this.clearDisconnectGraceTimer();
            store.setConnected(true);
            webrtcManager.getConnectionType().then((type) => {
              store.setConnected(true, type === 'unknown' ? undefined : type);
            });
            timeline.addSystemEvent('Connected', 'Peer-to-peer link established');
          } else if (state === 'disconnected') {
            // Transient interruption — WebRTC ICE is attempting recovery
            console.warn('[Session] Connection state disconnected (transient), starting grace period');
            this.startDisconnectGraceTimer();
          } else if (state === 'failed') {
            this.clearDisconnectGraceTimer();
            store.setConnected(false);
            store.setError('Connection lost');
            timeline.addSystemEvent('Connection lost', 'WebRTC connection failed');
            const active = timeline.entries.filter(
              (e) => e.type === 'file_transfer' && ['offered', 'accepted', 'transferring', 'verifying'].includes((e as any).state)
            );
            for (const item of active) {
              transferEngine.cancelTransfer((item as any).transferId, 'Connection lost');
            }
          }
          break;
        }

        case 'ice_state_change': {
          const iceState = event.data as RTCIceConnectionState;
          if (iceState === 'connected' || iceState === 'completed') {
            this.clearDisconnectGraceTimer();
            store.setConnected(true);
          } else if (iceState === 'disconnected') {
            console.warn('[Session] ICE connection state disconnected (transient)');
            this.startDisconnectGraceTimer();
          } else if (iceState === 'failed') {
            this.clearDisconnectGraceTimer();
            store.setConnected(false);
            store.setError('Connection lost');
          }
          break;
        }

        case 'file_channel_message': {
          const transferId = event.channelLabel!;
          transferEngine.handleFileChunk(transferId, event.data as ArrayBuffer);
          break;
        }

        case 'bench_channel_open':
          benchmark.onBenchChannelOpen(event.channelLabel!);
          break;

        case 'bench_channel_message':
          benchmark.onBenchMessage(event.channelLabel!, event.data);
          break;
      }
    });
  }

  // ─── Handle Peer Messages (control channel) ────────────────────────

  private handlePeerMessage(msg: PeerMessage): void {
    const store = useAppStore.getState();
    const timeline = useTimelineStore.getState();

    switch (msg.type) {
      case 'hello': {
        const hello = msg as Hello;
        store.setRemoteDevice({
          name: hello.deviceName,
          capabilities: hello.capabilities,
        });
        // Reply with hello_ack
        webrtcManager.sendHelloAck(
          store.localDevice.name,
          store.localDevice.capabilities
        );
        if (this.connectionTimeout) clearTimeout(this.connectionTimeout);
        this.clearDisconnectGraceTimer();
        store.setConnected(true);
        timeline.addSystemEvent('Connected', `${hello.deviceName} joined`);
        break;
      }

      case 'hello_ack': {
        const ack = msg as HelloAck;
        store.setRemoteDevice({
          name: ack.deviceName,
          capabilities: ack.capabilities,
        });
        if (this.connectionTimeout) clearTimeout(this.connectionTimeout);
        this.clearDisconnectGraceTimer();
        store.setConnected(true);
        break;
      }

      case 'file_offer':
        transferEngine.handleFileOffer(msg as unknown as FileOffer);
        break;

      case 'file_accept':
        transferEngine.handleFileAccept((msg as { transferId: string }).transferId);
        break;

      case 'file_complete': {
        const complete = msg as { transferId: string; sha256?: string };
        transferEngine.handleFileComplete(complete.transferId, complete.sha256);
        break;
      }

      case 'file_verified': {
        const verified = msg as { transferId: string; ok: boolean };
        transferEngine.handleFileVerified(verified.transferId, verified.ok);
        break;
      }

      case 'file_cancel': {
        const cancelMsg = msg as { transferId: string; reason?: string };
        transferEngine.cancelTransfer(cancelMsg.transferId, cancelMsg.reason);
        break;
      }

      case 'bench_start':
        benchmark.handleBenchStart(msg as unknown as BenchStart);
        break;

      case 'bench_ready':
        benchmark.handleBenchReady(msg as unknown as BenchReady);
        break;

      case 'bench_result':
        benchmark.handleBenchResult(msg as unknown as BenchResult);
        break;

      case 'text_message': {
        const textMsg = msg as { messageId: string; text: string };
        timeline.addEntry({
          id: textMsg.messageId,
          type: 'text_message',
          timestamp: Date.now(),
          direction: 'received',
          text: textMsg.text,
        });
        break;
      }

      case 'sticker': {
        const stickerMsg = msg as { messageId: string; stickerId: string };
        timeline.addEntry({
          id: stickerMsg.messageId,
          type: 'sticker',
          timestamp: Date.now(),
          direction: 'received',
          stickerId: stickerMsg.stickerId,
        });
        break;
      }

      case 'goodbye':
        this.clearDisconnectGraceTimer();
        store.setConnected(false);
        store.setSessionState('expired');
        timeline.addSystemEvent('Session ended', 'Peer closed the connection');
        break;
    }
  }

  // ─── Send Text Message ──────────────────────────────────────────────

  sendText(text: string): void {
    const messageId = generateUUID();
    webrtcManager.sendControlMessage({
      type: 'text_message',
      messageId,
      text,
    } as unknown as PeerMessage);

    useTimelineStore.getState().addEntry({
      id: messageId,
      type: 'text_message',
      timestamp: Date.now(),
      direction: 'sent',
      text,
    });
  }

  // ─── Send Sticker ──────────────────────────────────────────────────

  sendSticker(stickerId: string): void {
    const messageId = generateUUID();
    webrtcManager.sendControlMessage({
      type: 'sticker',
      messageId,
      stickerId,
    } as unknown as PeerMessage);

    useTimelineStore.getState().addEntry({
      id: messageId,
      type: 'sticker',
      timestamp: Date.now(),
      direction: 'sent',
      stickerId,
    });
  }

  // ─── Disconnect ────────────────────────────────────────────────────

  disconnect(): void {
    this.clearDisconnectGraceTimer();

    if (this.connectionTimeout) {
      clearTimeout(this.connectionTimeout);
      this.connectionTimeout = null;
    }

    // Send goodbye
    webrtcManager.sendControlMessage({
      type: 'goodbye',
      reason: 'user_close',
    } as unknown as PeerMessage);

    this.unsubSignaling?.();
    this.unsubWebRTC?.();
    this.webrtcListenersSetup = false;

    webrtcManager.disconnect();
    signalingClient.disconnect();
    transferEngine.reset();

    useAppStore.getState().reset();
    useTimelineStore.getState().clear();
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

async function hashJoinTokenFromSecret(secret: Uint8Array): Promise<string> {
  const { deriveJoinToken, hashJoinToken } = await import('./crypto');
  const joinToken = await deriveJoinToken(secret);
  return hashJoinToken(joinToken);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes)
    .map((b) => String.fromCharCode(b))
    .join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Singleton
export const sessionOrchestrator = new SessionOrchestrator();
