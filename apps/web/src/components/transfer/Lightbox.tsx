import React, { useEffect } from 'react';
import { X, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton, Button } from '../../ui';
import type { FileTransferEntry } from '../../stores/timeline-store';
import { getFileCategory } from '../../ui/file-utils';

export interface LightboxProps {
  entry: FileTransferEntry | null;
  items?: FileTransferEntry[];
  onClose: () => void;
  onNavigate?: (entry: FileTransferEntry) => void;
}

export const Lightbox: React.FC<LightboxProps> = ({
  entry,
  items = [],
  onClose,
  onNavigate,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!entry) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') handlePrev();
      if (e.key === 'ArrowRight') handleNext();
    };

    if (entry) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [entry, items]);

  if (!entry || !entry.blobUrl) return null;

  const mediaItems = items.filter(
    (i) => i.blobUrl && (getFileCategory(i.fileName, i.mimeType) === 'image' || getFileCategory(i.fileName, i.mimeType) === 'video')
  );
  const currentIndex = mediaItems.findIndex((i) => i.transferId === entry.transferId);

  const handlePrev = () => {
    if (currentIndex > 0 && onNavigate) {
      onNavigate(mediaItems[currentIndex - 1]);
    }
  };

  const handleNext = () => {
    if (currentIndex < mediaItems.length - 1 && onNavigate) {
      onNavigate(mediaItems[currentIndex + 1]);
    }
  };

  const category = getFileCategory(entry.fileName, entry.mimeType);

  const handleSave = () => {
    if (entry.blobUrl) {
      const a = document.createElement('a');
      a.href = entry.blobUrl;
      a.download = entry.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-md select-none animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Media preview lightbox"
    >
      {/* Top Bar: Name + Save + Close */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-white/10 shrink-0 bg-black/40">
        <span className="text-[14px] font-medium text-white truncate max-w-sm sm:max-w-md">
          {entry.fileName}
        </span>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<Download size={14} />}
            onClick={handleSave}
            className="text-white bg-white/10 border-white/20 hover:bg-white/20"
          >
            Save
          </Button>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Close preview"
            onClick={onClose}
            className="text-white hover:bg-white/10"
          >
            <X size={20} />
          </IconButton>
        </div>
      </div>

      {/* Main Preview Center Container */}
      <div className="relative flex-1 flex items-center justify-center p-4 min-h-0 overflow-hidden">
        {category === 'image' ? (
          <img
            src={entry.blobUrl}
            alt={entry.fileName}
            className="max-h-full max-w-full object-contain rounded-[var(--r-md)] shadow-2xl"
          />
        ) : category === 'video' ? (
          <video
            src={entry.blobUrl}
            controls
            autoPlay
            className="max-h-full max-w-full object-contain rounded-[var(--r-md)] shadow-2xl"
          />
        ) : null}

        {/* Previous Button */}
        {currentIndex > 0 && (
          <button
            type="button"
            aria-label="Previous media"
            onClick={handlePrev}
            className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70 cursor-pointer border border-white/10"
          >
            <ChevronLeft size={22} />
          </button>
        )}

        {/* Next Button */}
        {currentIndex < mediaItems.length - 1 && currentIndex !== -1 && (
          <button
            type="button"
            aria-label="Next media"
            onClick={handleNext}
            className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70 cursor-pointer border border-white/10"
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>
    </div>
  );
};
