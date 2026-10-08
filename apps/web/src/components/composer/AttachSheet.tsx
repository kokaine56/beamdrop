import React, { useRef } from 'react';
import { Sheet } from '../../ui';
import { Image, FileText, Folder, Camera } from 'lucide-react';

export interface AttachSheetProps {
  open: boolean;
  onClose: () => void;
  onSelectFiles: (files: FileList | File[]) => void;
  onSelectFolder: (files: File[]) => void;
  onOpenCamera?: () => void;
}

export const AttachSheet: React.FC<AttachSheetProps> = ({
  open,
  onClose,
  onSelectFiles,
  onSelectFolder,
  onOpenCamera,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleMediaChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onSelectFiles(e.target.files);
      onClose();
    }
  };

  const handleFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onSelectFiles(e.target.files);
      onClose();
    }
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onSelectFolder(Array.from(e.target.files));
      onClose();
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Send content" position="bottom">
      {/* Hidden file inputs */}
      <input
        ref={mediaInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        onChange={handleMediaChange}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFilesChange}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        // @ts-ignore - webkitdirectory
        webkitdirectory="true"
        onChange={handleFolderChange}
        className="hidden"
      />

      {/* Grid of Big Action Buttons for Touch Ergonomics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-2">
        {/* Photos & Videos */}
        <button
          type="button"
          onClick={() => mediaInputRef.current?.click()}
          className="flex flex-col items-center justify-center p-4 bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 border border-[var(--border)] rounded-[var(--r-md)] gap-2.5 transition-all cursor-pointer active:translate-y-0.5"
        >
          <div className="w-11 h-11 rounded-full bg-purple-500/15 text-purple-400 flex items-center justify-center">
            <Image size={22} />
          </div>
          <span className="text-[13px] font-medium text-[var(--text)]">Photos & Videos</span>
        </button>

        {/* Files */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center p-4 bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 border border-[var(--border)] rounded-[var(--r-md)] gap-2.5 transition-all cursor-pointer active:translate-y-0.5"
        >
          <div className="w-11 h-11 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center">
            <FileText size={22} />
          </div>
          <span className="text-[13px] font-medium text-[var(--text)]">Files</span>
        </button>

        {/* Folder */}
        <button
          type="button"
          onClick={() => folderInputRef.current?.click()}
          className="flex flex-col items-center justify-center p-4 bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 border border-[var(--border)] rounded-[var(--r-md)] gap-2.5 transition-all cursor-pointer active:translate-y-0.5"
        >
          <div className="w-11 h-11 rounded-full bg-amber-500/15 text-amber-400 flex items-center justify-center">
            <Folder size={22} />
          </div>
          <span className="text-[13px] font-medium text-[var(--text)]">Folder</span>
        </button>

        {/* Camera (Mobile only) */}
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenCamera?.();
          }}
          className="flex flex-col items-center justify-center p-4 bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 border border-[var(--border)] rounded-[var(--r-md)] gap-2.5 transition-all cursor-pointer active:translate-y-0.5 sm:hidden"
        >
          <div className="w-11 h-11 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
            <Camera size={22} />
          </div>
          <span className="text-[13px] font-medium text-[var(--text)]">Scan QR</span>
        </button>
      </div>
    </Sheet>
  );
};
