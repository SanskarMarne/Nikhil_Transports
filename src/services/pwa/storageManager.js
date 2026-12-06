/**
 * Query browser storage quota and persistence status for offline reliability.
 */
export async function getStorageStatus() {
  const result = {
    supported: false,
    persisted: false,
    usageBytes: 0,
    quotaBytes: 0,
    usagePercent: 0
  };

  if (typeof navigator === 'undefined' || !navigator.storage) {
    return result;
  }

  result.supported = true;

  try {
    if (typeof navigator.storage.persisted === 'function') {
      result.persisted = await navigator.storage.persisted();
    }
    if (typeof navigator.storage.estimate === 'function') {
      const estimate = await navigator.storage.estimate();
      result.usageBytes = estimate.usage || 0;
      result.quotaBytes = estimate.quota || 0;
      result.usagePercent =
        result.quotaBytes > 0 ? Math.round((result.usageBytes / result.quotaBytes) * 1000) / 10 : 0;
    }
  } catch (err) {
    console.warn('Failed to inspect storage status:', err);
  }

  return result;
}

export async function requestPersistentStorage() {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
