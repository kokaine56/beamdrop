import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAppStore } from '../stores/app-store';
import { useTimelineStore } from '../stores/timeline-store';
import { sessionOrchestrator } from '../core/session';
import { transferEngine } from '../core/transfer';
import { DropZone } from '../components/DropZone';
import { TimelineView } from '../components/TimelineView';
import { TextInput } from '../components/TextInput';
import { ConnectionStatus } from '../components/ConnectionStatus';

export function SessionPage() {
  const navigate = useNavigate();
  const store = useAppStore();
  const timeline = useTimelineStore();

  const handleSendFiles = useCallback(async (files: FileList | File[]) => {
    await transferEngine.sendFiles(files);
  }, []);

  const handleSendText = useCallback((text: string) => {
    sessionOrchestrator.sendText(text);
  }, []);

  const handleSendSticker = useCallback((stickerId: string) => {
    sessionOrchestrator.sendSticker(stickerId);
  }, []);

  const handleDisconnect = useCallback(() => {
    sessionOrchestrator.disconnect();
    navigate('/');
  }, [navigate]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className="flex flex-col h-full"
      style={{ height: 'calc(100vh - 80px)' }}
    >
      {/* Connection Header */}
      <div className="px-6 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <ConnectionStatus
          isConnected={store.isConnected}
          connectionType={store.connectionType}
          remoteName={store.remoteDevice?.name ?? null}
          webRTCState={store.webRTCState}
          sessionState={store.sessionState}
          error={store.error}
          isLoading={store.isLoading}
        />
        {store.isConnected ? (
          <button
            onClick={handleDisconnect}
            className="text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
            style={{
              color: '#F87171',
              background: 'rgba(248, 113, 113, 0.08)',
              border: '1px solid rgba(248, 113, 113, 0.15)',
            }}
            id="btn-disconnect"
          >
            Disconnect
          </button>
        ) : (
          <button
            onClick={() => navigate('/')}
            className="text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
            style={{
              color: '#F1F2F4',
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
            }}
          >
            Go Home
          </button>
        )}
      </div>

      {/* Main Content: Timeline + Drop Zone */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Timeline */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {timeline.entries.length === 0 ? (
            <DropZone onFiles={handleSendFiles} />
          ) : (
            <div className="space-y-2">
              <TimelineView entries={timeline.entries} />
              {/* Inline drop zone when timeline has items */}
              <DropZone onFiles={handleSendFiles} compact />
            </div>
          )}
        </div>

        {/* Bottom Input Bar */}
        <div className="px-6 py-4" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <TextInput
            onSendText={handleSendText}
            onSendFiles={handleSendFiles}
            onSendSticker={handleSendSticker}
          />
        </div>
      </div>
    </motion.div>
  );
}
