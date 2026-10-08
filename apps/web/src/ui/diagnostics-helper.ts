import { diagnostics } from '../core/diagnostics';
import { useAppStore } from '../stores/app-store';

export function generateDiagnosticsText(): string {
  const store = useAppStore.getState();
  const stages = diagnostics.getStages();

  const info = {
    timestamp: new Date().toISOString(),
    userAgent: navigator.userAgent,
    url: window.location.href,
    appState: {
      role: store.role,
      sessionState: store.sessionState,
      connectionType: store.connectionType,
      webRTCState: store.webRTCState,
      isConnected: store.isConnected,
      deviceName: store.localDevice.name,
      peerName: store.remoteDevice?.name || null,
      error: store.error,
    },
    stages,
  };

  return JSON.stringify(info, null, 2);
}
