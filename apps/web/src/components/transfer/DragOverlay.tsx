import React, { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';

export interface DragOverlayProps {
  peerName?: string;
  onDropFiles: (files: FileList | File[]) => void;
}

export const DragOverlay: React.FC<DragOverlayProps> = ({
  peerName = 'peer',
  onDropFiles,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = React.useRef(0);

  useEffect(() => {
    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragCounter.current++;
      if (e.dataTransfer && e.dataTransfer.types.includes('Files')) {
        setIsDragging(true);
      }
    };

    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounter.current--;
      if (dragCounter.current <= 0) {
        dragCounter.current = 0;
        setIsDragging(false);
      }
    };

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
    };

    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter.current = 0;
      setIsDragging(false);
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        onDropFiles(e.dataTransfer.files);
      }
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [onDropFiles]);

  if (!isDragging) return null;

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center bg-black/60 backdrop-blur-xs select-none animate-in fade-in duration-150">
      <div className="w-full max-w-[420px] mx-4 p-8 bg-[var(--surface)] border-2 border-dashed border-[var(--accent)] rounded-[var(--r-lg)] shadow-2xl flex flex-col items-center justify-center text-center gap-3 animate-pulse">
        <div className="w-14 h-14 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
          <Upload size={28} />
        </div>
        <h3 className="text-[18px] font-semibold text-[var(--text)]">
          Drop to send to {peerName}
        </h3>
        <p className="text-[13px] text-[var(--text-muted)]">
          Files will stream immediately via encrypted direct data channels
        </p>
      </div>
    </div>
  );
};
