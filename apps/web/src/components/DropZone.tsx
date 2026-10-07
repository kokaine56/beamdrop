import { useCallback, useState, useRef } from 'react';
import { motion } from 'framer-motion';

interface DropZoneProps {
  onFiles: (files: FileList | File[]) => void;
  compact?: boolean;
}

export function DropZone({ onFiles, compact = false }: DropZoneProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      if (e.dataTransfer.files.length > 0) {
        onFiles(e.dataTransfer.files);
      }
    },
    [onFiles]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (e.clipboardData.files.length > 0) {
        onFiles(e.clipboardData.files);
      }
    },
    [onFiles]
  );

  const handleFileSelect = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        onFiles(e.target.files);
        e.target.value = '';
      }
    },
    [onFiles]
  );

  if (compact) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className={`drop-zone ${isDragOver ? 'active' : ''} p-6 text-center`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onPaste={handlePaste}
        onClick={handleFileSelect}
      >
        <div className="flex items-center justify-center gap-3">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 16V4" stroke="#5C5F6A" strokeWidth="1.5" strokeLinecap="round"/>
            <path d="M8 8L12 4L16 8" stroke="#5C5F6A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="M20 16V18a2 2 0 01-2 2H6a2 2 0 01-2-2v-2" stroke="#5C5F6A" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
          <span className="text-sm" style={{ color: '#5C5F6A' }}>
            Drop more files or click to browse
          </span>
        </div>
        <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileChange} />
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center h-full"
    >
      <div
        className={`drop-zone ${isDragOver ? 'active' : ''} w-full max-w-lg p-12 text-center`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onPaste={handlePaste}
        onClick={handleFileSelect}
      >
        {/* Upload Icon */}
        <motion.div
          animate={isDragOver ? { scale: 1.1, y: -5 } : { scale: 1, y: 0 }}
          className="mx-auto mb-6"
        >
          <div
            className="w-20 h-20 rounded-2xl mx-auto flex shrink-0 items-center justify-center"
            style={{
              background: isDragOver
                ? 'rgba(99, 102, 241, 0.15)'
                : 'rgba(255, 255, 255, 0.03)',
              border: `1px solid ${isDragOver ? 'rgba(99, 102, 241, 0.3)' : 'rgba(255, 255, 255, 0.06)'}`,
              transition: 'all 0.3s ease',
            }}
          >
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 16V4" stroke={isDragOver ? '#818CF8' : '#5C5F6A'} strokeWidth="1.5" strokeLinecap="round" />
              <path d="M8 8L12 4L16 8" stroke={isDragOver ? '#818CF8' : '#5C5F6A'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M20 16V18a2 2 0 01-2 2H6a2 2 0 01-2-2v-2" stroke={isDragOver ? '#818CF8' : '#5C5F6A'} strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>
        </motion.div>

        <h3 className="text-lg font-semibold mb-2" style={{ color: isDragOver ? '#818CF8' : '#F1F2F4' }}>
          {isDragOver ? 'Drop to send' : 'Drop files here'}
        </h3>
        <p className="text-sm mb-4" style={{ color: '#8B8F9A' }}>
          or click to browse · paste from clipboard
        </p>

        {/* Action buttons */}
        <div className="flex items-center justify-center gap-3 mt-4">
          <button
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
            className="btn-secondary text-xs px-4 py-2"
          >
            Files
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              folderInputRef.current?.click();
            }}
            className="btn-secondary text-xs px-4 py-2"
          >
            Folder
          </button>
        </div>

        <p className="text-xs mt-4" style={{ color: '#5C5F6A' }}>
          Any file type · No size limits
        </p>
      </div>

      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileChange} />
      <input
        ref={folderInputRef}
        type="file"
        // @ts-expect-error webkitdirectory is not in types
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={handleFileChange}
      />
    </motion.div>
  );
}
