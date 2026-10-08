/**
 * Minimal OPFS typings + helpers.
 *
 * The sync-access-handle API and directory iteration are not present (or not
 * complete) in the DOM lib we compile against, so the shapes are declared
 * here and all handles are double-cast at the boundary.
 */

export interface OpfsSyncAccessHandle {
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  write(buffer: BufferSource, options?: { at?: number }): number;
  truncate(size: number): void;
  getSize(): number;
  flush(): void;
  close(): void;
}

export interface OpfsFileHandle {
  createSyncAccessHandle(): Promise<OpfsSyncAccessHandle>;
  getFile(): Promise<File>;
}

export interface OpfsDirHandle {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<unknown>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<unknown>;
  removeEntry(name: string): Promise<void>;
  values(): AsyncIterableIterator<{ kind: string; name: string }>;
}

export const OPFS_DIR = 'beamdrop';

/** Root of the origin-private file system, or null when unsupported. */
export async function getOpfsRoot(): Promise<OpfsDirHandle | null> {
  if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
    return null;
  }
  return (await navigator.storage.getDirectory()) as unknown as OpfsDirHandle;
}

/** BeamDrop's OPFS subdirectory (created on demand). */
export async function getOpfsDir(create = true): Promise<OpfsDirHandle> {
  const root = await getOpfsRoot();
  if (!root) throw new Error('OPFS not available');
  try {
    return (await root.getDirectoryHandle(OPFS_DIR, { create })) as unknown as OpfsDirHandle;
  } catch (err: unknown) {
    // A buggy version may have left a FILE named OPFS_DIR in the root, which
    // makes getDirectoryHandle throw. Remove it and retry once.
    const name = (err as { name?: string })?.name;
    if (create && name === 'TypeError') {
      try {
        await root.removeEntry(OPFS_DIR);
      } catch {
        /* ignore */
      }
      return (await root.getDirectoryHandle(OPFS_DIR, { create: true })) as unknown as OpfsDirHandle;
    }
    throw err;
  }
}

export async function getOpfsFile(dir: OpfsDirHandle, name: string, create = true): Promise<OpfsFileHandle> {
  return (await dir.getFileHandle(name, { create })) as unknown as OpfsFileHandle;
}
