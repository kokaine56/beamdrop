/**
 * BeamDrop WebRTC Manager
 *
 * Manages the RTCPeerConnection lifecycle:
 * - SDP offer/answer exchange (encrypted via signaling)
 * - ICE candidate gathering and relay
 * - Control data channel (hello/hello_ack)
 * - Parallel striped file data channels (multi-channel throughput)
 * - Connection state monitoring
 * - ICE restart
 * - mDNS candidate unmasking for offline/USB tethering LAN
 */

import {
  CHANNEL_LABELS,
  PROTOCOL_VERSION,
} from '@beamdrop/protocol';
import type { IceServerConfig, PeerMessage, Hello, HelloAck } from '@beamdrop/protocol';
import { signalingClient } from './signaling';
import { diagnostics } from './diagnostics';

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Unmasks .local mDNS hostnames in WebRTC candidates and SDP descriptions.
 * Modern browsers obfuscate local IP addresses using mDNS UUID.local hostnames.
 * Across Android USB tethering or non-multicast networks, mDNS cannot be resolved,
 * causing ICE connectivity checks to time out.
 */
function unmaskMdns(text: string, ip: string): string {
  if (!ip || !text) return text;
  return text.replace(/([0-9a-fA-F-]+|\w+)\.local/g, ip);
}

// ─── Types ──────────────────────────────────────────────────────────────────

/**
 * SCTP data-channel creation options. The TS DOM lib predates RTCDataChannelInit.priority,
 * though Chromium supports it at runtime (used to keep control/text ahead of file data).
 */
type DataChannelInitWithPriority = RTCDataChannelInit & { priority?: 'very-low' | 'low' | 'medium' | 'high' };

const orderedInit = (init: DataChannelInitWithPriority): RTCDataChannelInit => ({ ...init } as RTCDataChannelInit);

export type RTCEventType =
  | 'control_open'
  | 'control_message'
  | 'control_close'
  | 'file_channel_open'
  | 'file_channel_message'
  | 'file_channel_close'
  | 'bench_channel_open'
  | 'bench_channel_message'
  | 'connection_state_change'
  | 'ice_state_change';

export const BENCH_CHANNEL_PREFIX = 'beamdrop-bench-';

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
  private fileChannels = new Map<string, RTCDataChannel[]>();
  private benchChannels = new Map<string, RTCDataChannel>();
  private listeners = new Set<RTCListener>();
  private makingOffer = false;
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private myIp: string | null = null;
  private peerIp: string | null = null;

  setMyIp(ip: string): void {
    if (ip && ip !== '127.0.0.1' && ip !== 'localhost') {
      console.log(`[RTC] Set local IP for mDNS unmasking: ${ip}`);
      this.myIp = ip;
    }
  }

  setPeerIp(ip: string): void {
    if (ip && ip !== '127.0.0.1' && ip !== 'localhost') {
      console.log(`[RTC] Set peer IP for mDNS unmasking: ${ip}`);
      this.peerIp = ip;
    }
  }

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
    this.controlChannel = this.pc!.createDataChannel(
      CHANNEL_LABELS.CONTROL,
      orderedInit({ ordered: true, priority: 'high' })
    );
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

    const sdpToSend = this.myIp ? unmaskMdns(offer.sdp || '', this.myIp) : offer.sdp;

    await signalingClient.sendSignal({
      type: 'sdp',
      sdp: {
        type: offer.type,
        sdp: sdpToSend,
      },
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
      const description = { ...signal.sdp };
      if (this.peerIp && description.sdp) {
        description.sdp = unmaskMdns(description.sdp, this.peerIp);
      }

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

        const sdpToSend = this.myIp ? unmaskMdns(answer.sdp || '', this.myIp) : answer.sdp;

        await signalingClient.sendSignal({
          type: 'sdp',
          sdp: {
            type: answer.type,
            sdp: sdpToSend,
          },
        });
      }
    } else if (signal.type === 'ice' && signal.candidate) {
      console.log('[RTC] ICE candidate received');
      diagnostics.recordStage('S6_SignalExchange', { iceReceived: 1 });
      let candidateInit: RTCIceCandidateInit = { ...signal.candidate };
      if (this.peerIp && candidateInit.candidate?.includes('.local')) {
        candidateInit.candidate = unmaskMdns(candidateInit.candidate, this.peerIp);
      }

      if (!this.pc!.remoteDescription) {
        this.pendingIceCandidates.push(candidateInit);
      } else {
        try {
          await this.pc!.addIceCandidate(new RTCIceCandidate(candidateInit));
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

  // ─── File Data Channels (Striped Multi-Channel) ──────────────────────

  /**
   * Create parallel striped data channels for maximum throughput.
   * ordered: false prevents SCTP head-of-line blocking over Wi-Fi; low
   * priority keeps latency-critical control/text messages ahead of file data.
   */
  createFileChannels(transferId: string, count: number = 2): RTCDataChannel[] {
    const channels: RTCDataChannel[] = [];
    for (let i = 0; i < count; i++) {
      const label = `${CHANNEL_LABELS.FILE_PREFIX}${transferId}_ch${i}`;
      const channel = this.pc!.createDataChannel(
        label,
        orderedInit({ ordered: false, priority: 'low' })
      );
      channel.binaryType = 'arraybuffer';
      this.setupFileChannel(channel, transferId);
      channels.push(channel);
    }
    this.fileChannels.set(transferId, channels);
    return channels;
  }

  createFileChannel(transferId: string): RTCDataChannel {
    const existing = this.fileChannels.get(transferId);
    if (existing && existing.length > 0) return existing[0];
    return this.createFileChannels(transferId, 2)[0];
  }

  getFileChannels(transferId: string): RTCDataChannel[] | undefined {
    return this.fileChannels.get(transferId);
  }

  getFileChannel(transferId: string): RTCDataChannel | undefined {
    return this.fileChannels.get(transferId)?.[0];
  }

  /** All open file channel lists (for metrics sampling). */
  allFileChannels(): RTCDataChannel[][] {
    return Array.from(this.fileChannels.values());
  }

  // ─── Benchmark Data Channel ─────────────────────────────────────────

  /** Create a benchmark data channel (Settings → Advanced speed tests). */
  createBenchChannel(testId: string): RTCDataChannel {
    const existing = this.benchChannels.get(testId);
    if (existing && existing.readyState !== 'closed') return existing;
    const channel = this.pc!.createDataChannel(BENCH_CHANNEL_PREFIX + testId, {
      ordered: false,
    });
    channel.binaryType = 'arraybuffer';
    this.setupBenchChannel(channel, testId);
    this.benchChannels.set(testId, channel);
    return channel;
  }

  getBenchChannel(testId: string): RTCDataChannel | undefined {
    return this.benchChannels.get(testId);
  }

  private setupBenchChannel(channel: RTCDataChannel, testId: string): void {
    const handleOpen = () => {
      this.emit({ type: 'bench_channel_open', channel, channelLabel: testId });
    };
    if (channel.readyState === 'open') {
      handleOpen();
    } else {
      channel.onopen = handleOpen;
    }
    channel.onmessage = (event) => {
      this.emit({ type: 'bench_channel_message', data: event.data, channelLabel: testId });
    };
    channel.onclose = () => {
      if (this.benchChannels.get(testId) === channel) this.benchChannels.delete(testId);
    };
  }

  closeFileChannels(transferId: string): void {
    const channels = this.fileChannels.get(transferId);
    if (channels) {
      for (const channel of channels) {
        try {
          channel.close();
        } catch {
          // ignore
        }
      }
      this.fileChannels.delete(transferId);
    }
  }

  closeFileChannel(transferId: string): void {
    this.closeFileChannels(transferId);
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
      console.warn('[RTC] Failed to create RTCPeerConnection with provided ICE servers, falling back to local host candidates:', err);
      this.pc = new RTCPeerConnection({
        iceServers: [],
        iceTransportPolicy: 'all',
      });
    }

    // ICE candidate gathering — send to peer via encrypted signaling
    this.pc.onicecandidate = async (event) => {
      if (event.candidate) {
        console.log('[RTC] ICE candidate sent');
        diagnostics.recordStage('S7_ICE', { localCandidateType: event.candidate.candidate?.match(/typ (\w+)/)?.[1] || 'unknown' });
        diagnostics.recordStage('S6_SignalExchange', { iceSent: 1 });

        let candidateStr = event.candidate.candidate;
        if (this.myIp && candidateStr.includes('.local')) {
          candidateStr = unmaskMdns(candidateStr, this.myIp);
        }

        await signalingClient.sendSignal({
          type: 'ice',
          candidate: {
            candidate: candidateStr,
            sdpMid: event.candidate.sdpMid,
            sdpMLineIndex: event.candidate.sdpMLineIndex,
            usernameFragment: event.candidate.usernameFragment,
          },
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
        const rawId = channel.label.slice(CHANNEL_LABELS.FILE_PREFIX.length);
        const transferId = rawId.split('_ch')[0];
        channel.binaryType = 'arraybuffer';
        const list = this.fileChannels.get(transferId) || [];
        list.push(channel);
        this.fileChannels.set(transferId, list);
        this.setupFileChannel(channel, transferId);
        this.emit({
          type: 'file_channel_open',
          channel,
          channelLabel: transferId,
        });
      } else if (channel.label.startsWith(BENCH_CHANNEL_PREFIX)) {
        const testId = channel.label.slice(BENCH_CHANNEL_PREFIX.length);
        channel.binaryType = 'arraybuffer';
        this.benchChannels.set(testId, channel);
        this.setupBenchChannel(channel, testId);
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
      const list = this.fileChannels.get(transferId);
      if (list) {
        const remaining = list.filter((c) => c !== channel);
        if (remaining.length === 0) {
          this.fileChannels.delete(transferId);
        } else {
          this.fileChannels.set(transferId, remaining);
        }
      }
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
    const sdpToSend = this.myIp ? unmaskMdns(offer.sdp || '', this.myIp) : offer.sdp;
    await signalingClient.sendSignal({
      type: 'sdp',
      sdp: {
        type: offer.type,
        sdp: sdpToSend,
      },
    });
  }

  // ─── Cleanup ──────────────────────────────────────────────────────────

  disconnect(): void {
    for (const channels of this.fileChannels.values()) {
      for (const channel of channels) {
        try {
          channel.close();
        } catch {
          // ignore
        }
      }
    }
    this.fileChannels.clear();

    for (const channel of this.benchChannels.values()) {
      try {
        channel.close();
      } catch {
        // ignore
      }
    }
    this.benchChannels.clear();

    this.controlChannel?.close();
    this.controlChannel = null;

    this.pc?.close();
    this.pc = null;
    this.pendingIceCandidates = [];
    this.myIp = null;
    this.peerIp = null;

    this.listeners.clear();
  }
}

// Singleton instance
export const webrtcManager = new WebRTCManager();
