import React, { useState, useRef, useEffect } from 'react';
import { Plus, Send, Smile } from 'lucide-react';
import { IconButton, TextArea, Tooltip, Popover } from '../../ui';
import { AttachSheet } from './AttachSheet';
import { sessionOrchestrator } from '../../core/session';
import { transferEngine } from '../../core/transfer';
import { useToast } from '../../ui/Toast';
import { useNavigate } from 'react-router-dom';

export interface ComposerDockProps {
  peerName?: string;
  isConnected: boolean;
}

const COMMON_EMOJIS = ['👍', '❤️', '🔥', '🎉', '🚀', '⚡', '✨', '👋', '📁', '💻'];

export const ComposerDock: React.FC<ComposerDockProps> = ({
  peerName = 'peer',
  isConnected,
}) => {
  const [message, setMessage] = useState('');
  const [showAttach, setShowAttach] = useState(false);
  const { toast } = useToast();
  const navigate = useNavigate();
  const dockRef = useRef<HTMLDivElement>(null);

  // Clipboard paste listener for immediate file transfer
  useEffect(() => {
    const handlePaste = async (e: ClipboardEvent) => {
      if (!isConnected) return;
      if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length > 0) {
        const files = e.clipboardData.files;
        toast({
          message: `Sending ${files.length} file${files.length > 1 ? 's' : ''} from clipboard`,
          type: 'info',
        });
        await transferEngine.sendFiles(files);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isConnected, toast]);

  const handleSendText = () => {
    const trimmed = message.trim();
    if (!trimmed || !isConnected) return;
    sessionOrchestrator.sendText(trimmed);
    setMessage('');
  };

  const handleSendSticker = (emoji: string) => {
    if (!isConnected) return;
    sessionOrchestrator.sendSticker(emoji);
  };

  const handleSelectFiles = async (files: FileList | File[]) => {
    toast({
      message: `Sending ${files.length} file${files.length > 1 ? 's' : ''}`,
      type: 'info',
    });
    await transferEngine.sendFiles(files);
  };

  const handleSelectFolder = async (files: File[]) => {
    toast({
      message: `Sending folder with ${files.length} files`,
      type: 'info',
    });
    await transferEngine.sendFolder(files);
  };

  const hasText = message.trim().length > 0;

  return (
    <>
      <div
        ref={dockRef}
        className="sticky bottom-0 z-30 w-full bg-[var(--surface)] border-t border-[var(--border)] shrink-0 select-none"
        style={{
          paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
        }}
      >
        <div className="max-w-[760px] mx-auto px-3 sm:px-4 pt-2.5 flex items-end gap-2">
          {/* [+] Attach Button */}
          {isConnected ? (
            <IconButton
              variant="secondary"
              size="md"
              aria-label="Attach files or media"
              onClick={() => setShowAttach(true)}
              className="rounded-full shrink-0 mb-0.5"
            >
              <Plus size={20} />
            </IconButton>
          ) : (
            <Tooltip content="Connect a device first" position="top">
              <div>
                <IconButton
                  variant="secondary"
                  size="md"
                  disabled
                  aria-label="Attach files"
                  className="rounded-full shrink-0 mb-0.5 opacity-50 cursor-not-allowed"
                >
                  <Plus size={20} />
                </IconButton>
              </div>
            </Tooltip>
          )}

          {/* Auto-growing Text Input */}
          <div className="flex-1 min-w-0">
            <TextArea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onEnterSubmit={handleSendText}
              disabled={!isConnected}
              placeholder={isConnected ? `Message ${peerName}` : 'Connect a device first'}
              minLines={1}
              maxLines={6}
              className="py-2.5 px-3.5 text-[14px] rounded-[var(--r-md)] bg-[var(--surface-2)]"
            />
          </div>

          {/* Right Action: Send Button if text exists, else Sticker / Quick Emoji Popover */}
          {hasText ? (
            <IconButton
              variant="primary"
              size="md"
              aria-label="Send message"
              onClick={handleSendText}
              disabled={!isConnected}
              className="rounded-full shrink-0 mb-0.5"
            >
              <Send size={18} />
            </IconButton>
          ) : (
            <Popover
              align="right"
              trigger={
                <IconButton
                  variant="ghost"
                  size="md"
                  aria-label="Send reaction or sticker"
                  disabled={!isConnected}
                  className="rounded-full shrink-0 mb-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  <Smile size={20} />
                </IconButton>
              }
            >
              {(close) => (
                <div className="p-2 space-y-2">
                  <div className="text-[11px] font-medium text-[var(--text-muted)] px-1">
                    Quick Reactions
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {COMMON_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          handleSendSticker(emoji);
                          close();
                        }}
                        className="text-[20px] p-2 hover:bg-[var(--surface-2)] rounded-[var(--r-sm)] transition-transform active:scale-125 cursor-pointer flex items-center justify-center"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Popover>
          )}
        </div>
      </div>

      {/* Attach Sheet */}
      <AttachSheet
        open={showAttach}
        onClose={() => setShowAttach(false)}
        onSelectFiles={handleSelectFiles}
        onSelectFolder={handleSelectFolder}
        onOpenCamera={() => navigate('/scan')}
      />
    </>
  );
};
