import { create } from 'zustand';
import type {
  SessionState,
  ConnectionType,
  PeerRole,
  DeviceInfo,
  UserSettings,
  IceServerConfig,
} from '@beamdrop/protocol';
import { DEFAULT_SETTINGS } from '@beamdrop/protocol';
import type { DeviceCapabilities } from '../core/capabilities';

// ─── App Store ──────────────────────────────────────────────────────────────

interface AppState {
  // Session
  sessionId: string | null;
  hostToken: string | null;
  secret: string | null;
  sessionState: SessionState;
  role: PeerRole | null;
  qrUrl: string | null;
  iceServers: IceServerConfig[];
  selectedInterface: string | null;
  availableInterfaces: Array<{ ip: string; name: string }>;
  hasCaCert: boolean;

  // Verified SSL Tunnel (for zero-warning mobile pairing)
  tunnelUrl: string | null;
  tunnelActive: boolean;
  tunnelAvailable: boolean;
  linkMode: 'tunnel' | 'lan';

  // Capabilities
  capabilities: DeviceCapabilities | null;

  // Connection
  connectionType: ConnectionType | null;
  isConnected: boolean;
  webRTCState: RTCPeerConnectionState | 'new';

  // Peer info
  localDevice: DeviceInfo;
  remoteDevice: DeviceInfo | null;

  // Settings
  settings: UserSettings;

  // UI
  error: string | null;
  isLoading: boolean;

  // Actions
  setSession: (sessionId: string, hostToken: string, secret: string, iceServers: IceServerConfig[]) => void;
  setSessionState: (state: SessionState) => void;
  setRole: (role: PeerRole) => void;
  setQrUrl: (url: string, selectedInterface?: string) => void;
  setNetworkInfo: (info: {
    selectedInterface?: string;
    available?: Array<{ ip: string; name: string }>;
    hasCaCert?: boolean;
    tunnelUrl?: string | null;
    tunnelActive?: boolean;
    tunnelAvailable?: boolean;
  }) => void;
  setTunnelInfo: (info: { tunnelUrl?: string | null; tunnelActive?: boolean; tunnelAvailable?: boolean }) => void;
  setLinkMode: (mode: 'tunnel' | 'lan') => void;
  switchInterfaceIp: (ip: string) => void;
  setCapabilities: (capabilities: DeviceCapabilities) => void;
  setConnected: (connected: boolean, type?: ConnectionType) => void;
  setWebRTCState: (state: RTCPeerConnectionState | 'new') => void;
  setRemoteDevice: (device: DeviceInfo) => void;
  setError: (error: string | null) => void;
  setLoading: (loading: boolean) => void;
  updateSettings: (settings: Partial<UserSettings>) => void;
  reset: () => void;
}

const loadSettings = (): UserSettings => {
  try {
    const stored = localStorage.getItem('beamdrop_settings');
    if (stored) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(stored) };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_SETTINGS };
};

const getDeviceName = (): string => {
  const stored = loadSettings().deviceName;
  if (stored) return stored;

  // Auto-detect a reasonable default
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Device';
};

export const useAppStore = create<AppState>((set) => ({
  // Initial state
  sessionId: null,
  hostToken: null,
  secret: null,
  sessionState: 'created',
  role: null,
  qrUrl: null,
  iceServers: [],
  selectedInterface: null,
  availableInterfaces: [],
  hasCaCert: false,

  tunnelUrl: null,
  tunnelActive: false,
  tunnelAvailable: false,
  linkMode: 'tunnel',

  capabilities: null,

  connectionType: null,
  isConnected: false,
  webRTCState: 'new',

  localDevice: {
    name: getDeviceName(),
    capabilities: ['file', 'text', 'sticker'],
  },
  remoteDevice: null,

  settings: loadSettings(),

  error: null,
  isLoading: false,

  // Actions
  setSession: (sessionId, hostToken, secret, iceServers) =>
    set({ sessionId, hostToken, secret, iceServers }),

  setSessionState: (sessionState) => set({ sessionState }),

  setRole: (role) => set({ role }),

  setQrUrl: (qrUrl, selectedInterface) => set({ qrUrl, selectedInterface: selectedInterface ?? null }),

  setNetworkInfo: (info) =>
    set((state) => {
      const nextTunnelUrl = info.tunnelUrl !== undefined ? info.tunnelUrl : state.tunnelUrl;
      const nextActive = typeof info.tunnelActive === 'boolean' ? info.tunnelActive : state.tunnelActive;
      const nextAvailable = typeof info.tunnelAvailable === 'boolean' ? info.tunnelAvailable : state.tunnelAvailable;

      // Automatically default linkMode to tunnel if active tunnel is present
      const nextLinkMode = nextTunnelUrl && nextActive ? 'tunnel' : (state.linkMode === 'tunnel' && !nextActive ? 'lan' : state.linkMode);

      return {
        selectedInterface: info.selectedInterface ?? state.selectedInterface,
        availableInterfaces: info.available ?? state.availableInterfaces,
        hasCaCert: typeof info.hasCaCert === 'boolean' ? info.hasCaCert : state.hasCaCert,
        tunnelUrl: nextTunnelUrl,
        tunnelActive: nextActive,
        tunnelAvailable: nextAvailable,
        linkMode: nextLinkMode,
      };
    }),

  setTunnelInfo: (info) =>
    set((state) => {
      const nextTunnelUrl = info.tunnelUrl !== undefined ? info.tunnelUrl : state.tunnelUrl;
      const nextActive = typeof info.tunnelActive === 'boolean' ? info.tunnelActive : state.tunnelActive;
      const nextAvailable = typeof info.tunnelAvailable === 'boolean' ? info.tunnelAvailable : state.tunnelAvailable;

      let nextQrUrl = state.qrUrl;
      if (nextTunnelUrl && nextActive && state.linkMode === 'tunnel' && state.qrUrl) {
        try {
          const oldUrl = new URL(state.qrUrl);
          const tunnelObj = new URL(nextTunnelUrl);
          oldUrl.protocol = tunnelObj.protocol;
          oldUrl.host = tunnelObj.host;
          nextQrUrl = oldUrl.toString();
        } catch {
          // ignore
        }
      }

      return {
        tunnelUrl: nextTunnelUrl,
        tunnelActive: nextActive,
        tunnelAvailable: nextAvailable,
        qrUrl: nextQrUrl,
      };
    }),

  setLinkMode: (mode) =>
    set((state) => {
      if (!state.qrUrl) return { linkMode: mode };
      try {
        const url = new URL(state.qrUrl);
        if (mode === 'tunnel' && state.tunnelUrl && state.tunnelActive) {
          const tunnelObj = new URL(state.tunnelUrl);
          url.protocol = tunnelObj.protocol;
          url.host = tunnelObj.host;
        } else if (mode === 'lan') {
          const selected = state.availableInterfaces.find((i) => i.name === state.selectedInterface);
          const ip = selected ? selected.ip : (state.availableInterfaces[0]?.ip || 'localhost');
          url.protocol = window.location.protocol;
          url.hostname = ip;
          url.port = window.location.port || (window.location.protocol === 'https:' ? '443' : '80');
        }
        return {
          linkMode: mode,
          qrUrl: url.toString(),
        };
      } catch {
        return { linkMode: mode };
      }
    }),

  switchInterfaceIp: (ip: string) =>
    set((state) => {
      if (!state.qrUrl) return {};
      try {
        const url = new URL(state.qrUrl);
        url.protocol = window.location.protocol;
        url.hostname = ip;
        url.port = window.location.port || (window.location.protocol === 'https:' ? '443' : '80');
        const matched = state.availableInterfaces.find((i) => i.ip === ip);
        return {
          qrUrl: url.toString(),
          selectedInterface: matched ? matched.name : state.selectedInterface,
          linkMode: 'lan', // switching explicit LAN IP chooses LAN mode
        };
      } catch {
        return {};
      }
    }),

  setCapabilities: (capabilities) => set({ capabilities }),

  setConnected: (isConnected, connectionType) =>
    set({
      isConnected,
      connectionType: connectionType ?? null,
      sessionState: isConnected ? 'connected' : 'disconnected',
    }),

  setWebRTCState: (webRTCState) => set({ webRTCState }),

  setRemoteDevice: (remoteDevice) => set({ remoteDevice }),

  setError: (error) => set({ error }),

  setLoading: (isLoading) => set({ isLoading }),

  updateSettings: (partial) =>
    set((state) => {
      const newSettings = { ...state.settings, ...partial };
      localStorage.setItem('beamdrop_settings', JSON.stringify(newSettings));
      return {
        settings: newSettings,
        localDevice: {
          ...state.localDevice,
          name: newSettings.deviceName || state.localDevice.name,
        },
      };
    }),

  reset: () =>
    set((state) => ({
      sessionId: null,
      hostToken: null,
      secret: null,
      sessionState: 'created',
      role: null,
      qrUrl: null,
      iceServers: [],
      selectedInterface: null,
      availableInterfaces: [],
      hasCaCert: false,
      tunnelUrl: state.tunnelUrl,
      tunnelActive: state.tunnelActive,
      tunnelAvailable: state.tunnelAvailable,
      linkMode: state.linkMode,
      capabilities: null,
      connectionType: null,
      isConnected: false,
      webRTCState: 'new',
      remoteDevice: null,
      error: null,
      isLoading: false,
    })),
}));
