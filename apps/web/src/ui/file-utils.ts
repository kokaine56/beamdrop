export function middleEllipsis(str: string, maxLen = 32): string {
  if (!str || str.length <= maxLen) return str;
  const extIndex = str.lastIndexOf('.');
  const hasExt = extIndex !== -1 && extIndex > str.length - 8 && extIndex > 0;
  const ext = hasExt ? str.slice(extIndex) : '';
  const base = hasExt ? str.slice(0, extIndex) : str;

  const avail = maxLen - ext.length - 1; // 1 for ellipsis
  if (avail <= 4) return str.slice(0, maxLen - 1) + '…';

  const front = Math.ceil(avail / 2);
  const back = Math.floor(avail / 2);
  return `${base.slice(0, front)}…${base.slice(-back)}${ext}`;
}

export type FileCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'archive'
  | 'code'
  | 'other';

export function getFileCategory(fileName: string, mimeType?: string): FileCategory {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (
    mime.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico'].includes(ext)
  ) {
    return 'image';
  }
  if (
    mime.startsWith('video/') ||
    ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'].includes(ext)
  ) {
    return 'video';
  }
  if (
    mime.startsWith('audio/') ||
    ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext)
  ) {
    return 'audio';
  }
  if (
    mime.startsWith('text/') ||
    ['pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'csv', 'tsv', 'xlsx', 'xls', 'pptx', 'ppt'].includes(
      ext
    )
  ) {
    return 'document';
  }
  if (['zip', 'tar', 'gz', '7z', 'rar', 'bz2', 'xz'].includes(ext)) {
    return 'archive';
  }
  if (
    [
      'js',
      'ts',
      'tsx',
      'jsx',
      'html',
      'css',
      'json',
      'py',
      'rs',
      'go',
      'java',
      'c',
      'cpp',
      'h',
      'md',
      'yaml',
      'yml',
    ].includes(ext)
  ) {
    return 'code';
  }

  return 'other';
}

const DANGEROUS_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'msi',
  'sh',
  'apk',
  'vbs',
  'ps1',
  'jar',
  'scr',
  'pif',
  'com',
  'reg',
]);

export function isDangerousExtension(fileName: string): boolean {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  return DANGEROUS_EXTENSIONS.has(ext);
}
