/**
 * Device Capabilities & Secure Context Detection
 * 
 * Checks whether the current browser session runs in a Secure Context
 * and has access to Origin Private File System (OPFS) and Web Workers.
 * Chromium requires a Secure Context (HTTPS or localhost) for OPFS.
 */

export interface DeviceCapabilities {
  isSecureContext: boolean;
  hasOpfs: boolean;
  hasWorkers: boolean;
  largeFilesSupported: boolean;
  availableStorageBytes: number | null;
  quotaBytes: number | null;
  warning?: string;
}

let cachedCapabilities: DeviceCapabilities | null = null;

export async function checkDeviceCapabilities(forceRefresh = false): Promise<DeviceCapabilities> {
  if (cachedCapabilities && !forceRefresh) {
    return cachedCapabilities;
  }

  const isSecure = typeof window !== 'undefined' && Boolean(window.isSecureContext);
  const hasOpfs = typeof navigator !== 'undefined' &&
    Boolean(navigator.storage && typeof navigator.storage.getDirectory === 'function');
  const hasWorkers = typeof Worker !== 'undefined';

  let quotaBytes: number | null = null;
  let availableStorageBytes: number | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number') {
        quotaBytes = est.quota;
        const usage = est.usage ?? 0;
        availableStorageBytes = Math.max(0, est.quota - usage);
      }
    } catch {
      // ignore quota estimate errors
    }
  }

  let warning: string | undefined;
  const largeFilesSupported = isSecure && hasOpfs && hasWorkers;

  if (!isSecure) {
    warning = 'Non-secure HTTP context detected. Browser storage (OPFS) is disabled, limiting file transfers to ≤ 256 MB. Use HTTPS for multi-gigabyte transfers.';
  } else if (!hasOpfs) {
    warning = 'Browser storage (OPFS) is unavailable in this environment. Multi-gigabyte file transfers are restricted.';
  } else if (!hasWorkers) {
    warning = 'Web Workers are unavailable. Multi-threaded disk streaming is disabled.';
  }

  cachedCapabilities = {
    isSecureContext: isSecure,
    hasOpfs,
    hasWorkers,
    largeFilesSupported,
    availableStorageBytes,
    quotaBytes,
    warning,
  };

  return cachedCapabilities;
}
