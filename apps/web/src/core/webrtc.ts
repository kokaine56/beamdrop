/**
 * BeamDrop WebRTC Manager
 *
 * Manages the RTCPeerConnection lifecycle:
 * - SDP offer/answer exchange (encrypted via signaling)
 * - ICE candidate gathering and relay
 * - Control data channel (hello/hello_ack)
 * - File data channels
 * - Connection state monitoring
 * - ICE restart
 */

import {
  CHANNEL_LABELS,
  PROTOCOL_VERSION,
} from '@beamdrop/protocol';
import type { IceServerConfig, PeerMessage, Hello, HelloAck } from '@beamdrop/protocol';
import { signalingClient } from './signaling';
import { diagnostics } from './diagnostics';

// ─── Types ──────────────────────────────────────────────────────────────────

export type RTCEventType =
  | 'control_open'
  | 'control_message'
  | 'control_close'
  | 'file_channel_open'
  | 'file_channel_message'
  | 'file_channel_close'
  | 'connection_state_change'
  | 'ice_state_change';

export interface RTCEvent {
  type: RTCEventType;
  data?: unknown;
  channel?: RTCDataChannel;
  channelLabel?: string;
}

type RTCListener = (event: RTCEvent) => void;

// ─── WebRTC Manager ────────────────────────────────────────────────────────

export class WebRTCManager {
  private pc: RTCPeerConnection | null = null;
  private controlChannel: RTCDataChannel | null = null;
  private fileChannels = new Map<string, RTCDataChannel>();
  private listeners = new Set<RTCListener>();
  private makingOffer = false;
  private pendingIceCandidates: RTCIceCandidateInit[] = [];

  get peerConnection(): RTCPeerConnection | null {
    return this.pc;
  }

  get connectionState(): RTCPeerConnectionState | null {
    return this.pc?.connectionState ?? null;
  }

  get iceConnectionState(): RTCIceConnectionState | null {
    return this.pc?.iceConnectionState ?? null;
  }

  /** Check if connection is relayed (TURN) */
  async getConnectionType(): Promise<'direct' | 'relayed' | 'unknown'> {
    if (!this.pc) return 'unknown';

    try {
      const stats = await this.pc.getStats();
      for (const [, report] of stats) {
        if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          const localCandidate = stats.get(report.localCandidateId);
          if (localCandidate?.candidateType === 'relay') return 'relayed';
          return 'direct';
        }
      }
    } catch {
      // ignore
    }
    return 'unknown';
  }

  // ─── Event System ───────────────────────────────────────────────────────

  on(listener: RTCListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: RTCEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  // ─── Initialize as Offerer (Host after approval) ─────────────────────

  async createOffer(iceServers: IceServerConfig[], iceTransportPolicy: RTCIceTransportPolicy = 'all'): Promise<void> {
    this.createPeerConnection(iceServers, iceTransportPolicy);

    // Create control data channel
    console.log('[RTC] create control channel');
    this.controlChannel = this.pc!.createDataChannel(CHANNEL_LABELS.CONTROL, {
      ordered: true,
    });
    this.setupControlChannel(this.controlChannel);

    // Create and send offer
    this.makingOffer = true;
    console.log('[RTC] create offer');
    const offer = await this.pc!.createOffer();
    console.log('[RTC] local description set');
    await this.pc!.setLocalDescription(offer);
    this.makingOffer = false;

    console.log('[RTC] sending offer');
    diagnostics.recordStage('S6_SignalExchange', { offersSent: 1 });

    await signalingClient.sendSignal({
      type: 'sdp',
      sdp: this.pc!.localDescription,
    });
  }

  // ─── Handle Incoming Signal ──────────────────────────────────────────

  async handleSignal(
    encrypted: string,
    iceServers: IceServerConfig[],
    iceTransportPolicy: RTCIceTransportPolicy = 'all'
  ): Promise<void> {
    let signal: any;
    try {
      signal = await signalingClient.decryptSignal(encrypted);
    } catch (e) {
      diagnostics.recordStage('S6_SignalExchange', { decryptionFailures: 1 });
      throw e;
    }

    // Lazy-create the peer connection for the answerer (guest)
    if (!this.pc) {
      this.createPeerConnection(iceServers, iceTransportPolicy);
    }

    if (signal.type === 'sdp' && signal.sdp) {
      console.log(`[RTC] received ${signal.sdp.type}`);
      const description = signal.sdp;
      if (description.type === 'offer') {
          diagnostics.recordStage('S6_SignalExchange', { offersReceived: 1 });
      } else if (description.type === 'answer') {
          diagnostics.recordStage('S6_SignalExchange', { answersReceived: 1 });
      }

      const offerCollision =
        description.type === 'offer' &&
        (this.makingOffer || this.pc!.signalingState !== 'stable');

      if (offerCollision) {
        // Polite peer logic — ignore collision
        return;
      }

      console.log('[RTC] remote description set');
      await this.pc!.setRemoteDescription(new RTCSessionDescription(description));

      // Flush pending ICE candidates now that remote description is set
      for (const candidate of this.pendingIceCandidates) {
        try {
          await this.pc!.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.error('[WebRTC] Failed to add pending ICE candidate:', err);
        }
      }
      this.pendingIceCandidates = [];

      if (description.type === 'offer') {
        console.log('[RTC] create answer');
        const answer = await this.pc!.createAnswer();
        console.log('[RTC] local description set');
        await this.pc!.setLocalDescription(answer);
        console.log('[RTC] sending answer');
        diagnostics.recordStage('S6_SignalExchange', { answersSent: 1 });
        await signalingClient.sendSignal({
          type: 'sdp',
          sdp: this.pc!.localDescription,
        });
      }
    } else if (signal.type === 'ice' && signal.candidate) {
      console.log('[RTC] ICE candidate received');
      diagnostics.recordStage('S6_SignalExchange', { iceReceived: 1 });
      if (!this.pc!.remoteDescription) {
        this.pendingIceCandidates.push(signal.candidate);
      } else {
        try {
          await this.pc!.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } catch (err) {
          if (!this.makingOffer) {
            console.error('[WebRTC] Failed to add ICE candidate:', err);
          }
        }
      }
    }
  }

  // ─── Send Control Message ────────────────────────────────────────────

  sendControlMessage(message: PeerMessage): void {
    if (this.controlChannel?.readyState === 'open') {
      this.controlChannel.send(JSON.stringify(message));
    }
  }

  /** Send hello handshake */
  sendHello(deviceName: string, capabilities: string[]): void {
    this.sendControlMessage({
      type: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      deviceName,
      capabilities,
    } as Hello);
  }

  /** Send hello_ack handshake */
  sendHelloAck(deviceName: string, capabilities: string[]): void {
    this.sendControlMessage({
      type: 'hello_ack',
      protocolVersion: PROTOCOL_VERSION,
      deviceName,
      capabilities,
    } as HelloAck);
  }

  // ─── File Data Channels ──────────────────────────────────────────────

  createFileChannel(transferId: string): RTCDataChannel {
    const label = `${CHANNEL_LABELS.FILE_PREFIX}${transferId}`;
    const channel = this.pc!.createDataChannel(label, {
      ordered: true,
    });
    channel.binaryType = 'arraybuffer';
    this.fileChannels.set(transferId, channel);
    this.setupFileChannel(channel, transferId);
    return channel;
  }

  getFileChannel(transferId: string): RTCDataChannel | undefined {
    return this.fileChannels.get(transferId);
  }

  closeFileChannel(transferId: string): void {
    const channel = this.fileChannels.get(transferId);
    if (channel) {
      channel.close();
      this.fileChannels.delete(transferId);
    }
  }

  // ─── Internal Setup ──────────────────────────────────────────────────

  private createPeerConnection(
    iceServers: IceServerConfig[],
    iceTransportPolicy: RTCIceTransportPolicy
  ): void {
    console.log('[RTC] create peer connection');
    diagnostics.recordStage('S7_ICE', { iceServers: iceServers.map((s: any) => s.urls) });
    try {
      this.pc = new RTCPeerConnection({
        iceServers: iceServers as RTCIceServer[],
        iceTransportPolicy,
      });
    } catch (err) {
      console.warn('[RTC] Failed to create RTCPeerConnection with provided ICE servers, falling back to basic STUN:', err);
      this.pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:global.stun.twilio.com:3478' }
        ],
        iceTransportPolicy: 'all',
      });
    }

    // ICE candidate gathering — send to peer via encrypted signaling
    this.pc.onicecandidate = async (event) => {
      if (event.candidate) {
        console.log('[RTC] ICE candidate sent');
        diagnostics.recordStage('S7_ICE', { localCandidateType: event.candidate.candidate?.match(/typ (\w+)/)?.[1] || 'unknown' });
        diagnostics.recordStage('S6_SignalExchange', { iceSent: 1 });
        await signalingClient.sendSignal({
          type: 'ice',
          candidate: event.candidate,
        });
      }
    };
    
    this.pc.onicecandidateerror = (event: any) => {
        diagnostics.recordStage('S7_ICE', { error: `code:${event.errorCode} text:${event.errorText} url:${event.url}` });
    };

    // Connection state monitoring
    this.pc.onconnectionstatechange = () => {
      console.log(`[RTC] connection state: ${this.pc?.connectionState}`);
      diagnostics.recordStage('S7_ICE', { transition: `connection:${this.pc?.connectionState}` });
      if (this.pc?.connectionState === 'connected') {
          this.getConnectionType().then(t => diagnostics.recordStage('S9_SelectedPath', { type: t }));
          diagnostics.recordStage('S8_DataChannel', { maxSctpMessageSize: this.pc?.sctp?.maxMessageSize });
      }
      this.emit({
        type: 'connection_state_change',
        data: this.pc?.connectionState,
      });
    };

    this.pc.oniceconnectionstatechange = () => {
      console.log(`[RTC] ICE connection state: ${this.pc?.iceConnectionState}`);
      diagnostics.recordStage('S7_ICE', { transition: `iceConnection:${this.pc?.iceConnectionState}` });
      this.emit({
        type: 'ice_state_change',
        data: this.pc?.iceConnectionState,
      });
    };

    this.pc.onsignalingstatechange = () => {
      console.log(`[RTC] signaling state: ${this.pc?.signalingState}`);
      diagnostics.recordStage('S7_ICE', { transition: `signaling:${this.pc?.signalingState}` });
    };

    this.pc.onicegatheringstatechange = () => {
      console.log(`[RTC] ICE gathering state: ${this.pc?.iceGatheringState}`);
      diagnostics.recordStage('S7_ICE', { transition: `gathering:${this.pc?.iceGatheringState}` });
    };

    // Incoming data channels (for the answerer / receiver)
    this.pc.ondatachannel = (event) => {
      const channel = event.channel;

      if (channel.label === CHANNEL_LABELS.CONTROL) {
        this.controlChannel = channel;
        this.setupControlChannel(channel);
      } else if (channel.label.startsWith(CHANNEL_LABELS.FILE_PREFIX)) {
        const transferId = channel.label.slice(CHANNEL_LABELS.FILE_PREFIX.length);
        channel.binaryType = 'arraybuffer';
        this.fileChannels.set(transferId, channel);
        this.setupFileChannel(channel, transferId);
        this.emit({
          type: 'file_channel_open',
          channel,
          channelLabel: transferId,
        });
      }
    };
  }

  private setupControlChannel(channel: RTCDataChannel): void {
    const handleOpen = () => {
      console.log('[RTC] data channel state: open');
      diagnostics.recordStage('S8_DataChannel', { ctlOpen: true });
      this.emit({ type: 'control_open' });
    };

    if (channel.readyState === 'open') {
      handleOpen();
    } else {
      channel.onopen = handleOpen;
    }

    channel.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as PeerMessage;
        this.emit({ type: 'control_message', data: msg });
      } catch {
        console.error('[WebRTC] Failed to parse control message');
      }
    };

    channel.onerror = (e) => {
      diagnostics.recordStage('S8_DataChannel', { ctlError: (e as any).error?.message || 'error' });
    };

    channel.onclose = () => {
      diagnostics.recordStage('S8_DataChannel', { ctlClose: true });
      this.emit({ type: 'control_close' });
    };
  }

  private setupFileChannel(channel: RTCDataChannel, transferId: string): void {
    const handleOpen = () => {
      this.emit({
        type: 'file_channel_open',
        channel,
        channelLabel: transferId,
      });
    };

    if (channel.readyState === 'open') {
      handleOpen();
    } else {
      channel.onopen = handleOpen;
    }

    channel.onmessage = (event) => {
      this.emit({
        type: 'file_channel_message',
        data: event.data,
        channelLabel: transferId,
      });
    };

    channel.onclose = () => {
      this.fileChannels.delete(transferId);
      this.emit({
        type: 'file_channel_close',
        channelLabel: transferId,
      });
    };
  }

  // ─── ICE Restart ─────────────────────────────────────────────────────

  async restartIce(): Promise<void> {
    if (!this.pc) return;
    this.pc.restartIce();
    const offer = await this.pc.createOffer({ iceRestart: true });
    await this.pc.setLocalDescription(offer);
    await signalingClient.sendSignal({
      type: 'sdp',
      sdp: this.pc!.localDescription,
    });
  }

  // ─── Cleanup ──────────────────────────────────────────────────────────

  disconnect(): void {
    for (const channel of this.fileChannels.values()) {
      channel.close();
    }
    this.fileChannels.clear();

    this.controlChannel?.close();
    this.controlChannel = null;

    this.pc?.close();
    this.pc = null;
    this.pendingIceCandidates = [];

    this.listeners.clear();
  }
}

// Singleton instance
export const webrtcManager = new WebRTCManager();
