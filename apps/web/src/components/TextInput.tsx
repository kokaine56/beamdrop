import { useState, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface TextInputProps {
  onSendText: (text: string) => void;
  onSendFiles: (files: FileList | File[]) => void;
  onSendSticker: (stickerId: string) => void;
}

const STICKERS = [
  { id: 'thumbs-up', emoji: '👍' },
  { id: 'heart', emoji: '❤️' },
  { id: 'fire', emoji: '🔥' },
  { id: 'rocket', emoji: '🚀' },
  { id: 'party', emoji: '🎉' },
  { id: 'star', emoji: '⭐' },
  { id: 'laugh', emoji: '😂' },
  { id: 'cool', emoji: '😎' },
  { id: 'wave', emoji: '👋' },
  { id: 'check', emoji: '✅' },
  { id: 'clap', emoji: '👏' },
  { id: 'mind-blown', emoji: '🤯' },
];

export function TextInput({ onSendText, onSendFiles, onSendSticker }: TextInputProps) {
  const [text, setText] = useState('');
  const [showStickers, setShowStickers] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSend = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSendText(trimmed);
    setText('');
    inputRef.current?.focus();
  }, [text, onSendText]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  const handleFileSelect = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        onSendFiles(e.target.files);
        e.target.value = '';
      }
    },
    [onSendFiles]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (e.clipboardData.files.length > 0) {
        e.preventDefault();
        onSendFiles(e.clipboardData.files);
      }
    },
    [onSendFiles]
  );

  return (
    <div className="relative">
      {/* Sticker Picker */}
      <AnimatePresence>
        {showStickers && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="absolute bottom-full mb-2 left-0 right-0 glass-card-static p-3"
          >
            <div className="grid grid-cols-6 gap-2">
              {STICKERS.map((sticker) => (
                <button
                  key={sticker.id}
                  onClick={() => {
                    onSendSticker(sticker.id);
                    setShowStickers(false);
                  }}
                  className="text-2xl p-2 rounded-lg transition-all hover:scale-110"
                  style={{ background: 'rgba(255, 255, 255, 0.03)' }}
                  title={sticker.id}
                >
                  {sticker.emoji}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Input Bar */}
      <div
        className="flex items-center gap-2 px-4 py-2 rounded-xl"
        style={{
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid rgba(255, 255, 255, 0.06)',
        }}
      >
        {/* File attach button */}
        <button
          onClick={handleFileSelect}
          className="p-2 rounded-lg transition-colors flex-shrink-0"
          style={{ color: '#5C5F6A' }}
          title="Attach file"
          id="btn-attach-file"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>

        {/* Sticker button */}
        <button
          onClick={() => setShowStickers(!showStickers)}
          className="p-2 rounded-lg transition-colors flex-shrink-0"
          style={{ color: showStickers ? '#818CF8' : '#5C5F6A' }}
          title="Send sticker"
          id="btn-sticker"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.5"/>
            <path d="M8 14s1.5 2 4 2 4-2 4-2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            <line x1="9" y1="9" x2="9.01" y2="9" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            <line x1="15" y1="9" x2="15.01" y2="9" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
          </svg>
        </button>

        {/* Text input */}
        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder="Type a message or paste files..."
          className="flex-1 bg-transparent border-none outline-none text-sm"
          style={{ color: '#F1F2F4' }}
          id="input-message"
        />

        {/* Send button */}
        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={handleSend}
          disabled={!text.trim()}
          className="p-2 rounded-lg transition-colors flex-shrink-0 disabled:opacity-30"
          style={{
            color: text.trim() ? '#818CF8' : '#5C5F6A',
            background: text.trim() ? 'rgba(99, 102, 241, 0.1)' : 'transparent',
          }}
          id="btn-send-message"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M22 2L11 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="M22 2L15 22L11 13L2 9L22 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </motion.button>
      </div>

      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileChange} />
    </div>
  );
}
