import React, { useRef, useState } from 'react';
import { FileText, Folder } from 'lucide-react';
import { Button } from '../../ui';
import { transferEngine } from '../../core/transfer';
import { useToast } from '../../ui/Toast';

export interface MobileSendPanelProps {
  peerName: string;
  className?: string;
}

export const MobileSendPanel: React.FC<MobileSendPanelProps> = ({ peerName, className = '' }) => {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const count = e.target.files.length;
      toast({
        message: `Sending ${count} file${count > 1 ? 's' : ''}`,
        type: 'info',
      });
      await transferEngine.sendFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleSelectFolder = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const count = e.target.files.length;
      toast({
        message: `Sending folder with ${count} files`,
        type: 'info',
      });
      await transferEngine.sendFolder(Array.from(e.target.files));
      e.target.value = '';
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      toast({
        message: `Sending ${e.dataTransfer.files.length} dropped file${e.dataTransfer.files.length > 1 ? 's' : ''}`,
        type: 'info',
      });
      await transferEngine.sendFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={`w-full rounded-[var(--r-md)] border p-3.5 sm:p-6 shadow-xs select-none box-border transition-colors ${
        isDragOver
          ? 'bg-[var(--accent)]/10 border-[var(--accent)] ring-1 ring-[var(--accent)]/30'
          : 'bg-[var(--surface)] border-[var(--border)]'
      } ${className}`}
    >
      {/* Hidden file pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleSelectFiles}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        // @ts-ignore
        webkitdirectory="true"
        onChange={handleSelectFolder}
        className="hidden"
      />

      {/* Desktop & Tablet: Sophisticated Drop Zone */}
      <div className="hidden sm:block text-center space-y-1">
        <p className="text-[14px] font-medium text-[var(--text)]">Drop files to send</p>
        <p className="text-[12px] text-[var(--text-muted)]">or select from your computer</p>
        <div className="flex items-center justify-center gap-3 pt-3">
          <Button
            variant="primary"
            size="md"
            icon={<FileText size={15} />}
            onClick={() => fileInputRef.current?.click()}
            className="px-5 py-2 font-medium"
          >
            Select Files
          </Button>
          <Button
            variant="secondary"
            size="md"
            icon={<Folder size={15} />}
            onClick={() => folderInputRef.current?.click()}
            className="px-4 py-2 font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            Select Folder
          </Button>
        </div>
      </div>

      {/* Mobile: Compact send bar */}
      <div className="sm:hidden space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-medium text-[var(--text)] leading-tight">
            Send to {peerName}
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="primary"
            size="md"
            fullWidth
            icon={<FileText size={15} />}
            onClick={() => fileInputRef.current?.click()}
            className="font-medium text-[13px] py-2"
          >
            Select Files
          </Button>

          <Button
            variant="secondary"
            size="md"
            fullWidth
            icon={<Folder size={15} />}
            onClick={() => folderInputRef.current?.click()}
            className="font-medium text-[13px] py-2 text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            Select Folder
          </Button>
        </div>
      </div>
    </div>
  );
};
