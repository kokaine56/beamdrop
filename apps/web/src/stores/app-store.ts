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
    set({
      sessionId: null,
      hostToken: null,
      secret: null,
      sessionState: 'created',
      role: null,
      qrUrl: null,
      iceServers: [],
      selectedInterface: null,
      connectionType: null,
      isConnected: false,
      webRTCState: 'new',
      remoteDevice: null,
      error: null,
      isLoading: false,
    }),
}));
