import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { ValidationError } from '../../utils/errors.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB safety limit per image asset
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

/**
 * Compute lowercase hex SHA-256 checksum for a Uint8Array/ArrayBuffer.
 * Uses Web Crypto API (standard in secure browser contexts & Node 24).
 * @param {Uint8Array | ArrayBuffer} data
 * @returns {Promise<string>}
 */
export async function computeSha256Hex(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!globalThis.crypto?.subtle?.digest) {
    throw new Error('Web Crypto SHA-256 is unavailable in this browser context.');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createAssetService({ repos, getDb = () => getDatabase() }) {
  async function saveImageAsset({ assetType, fileName, mimeType, bytes, previousAssetId = null }) {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      throw new ValidationError(
        'Unsupported image format. Please upload a PNG (recommended for transparency), JPEG, or WebP file.'
      );
    }
    const dataBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (dataBytes.byteLength === 0) {
      throw new ValidationError('Selected image file is empty.');
    }
    if (dataBytes.byteLength > MAX_IMAGE_BYTES) {
      throw new ValidationError('Image file size must not exceed 5 MB.');
    }

    const checksumSha256 = await computeSha256Hex(dataBytes);
    const db = await getDb();
    const tx = db.transaction(
      [STORES.ASSETS, STORES.ASSET_BLOBS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const savedMeta = await repos.assets.saveAssetWithBlob(
        {
          assetType,
          fileName: String(fileName || `${assetType.toLowerCase()}.png`).trim(),
          mimeType,
          dataBytes,
          checksumSha256
        },
        { tx }
      );

      // Soft-delete previous metadata reference only (blob stays intact for historical backups/bills).
      if (previousAssetId) {
        const prev = await repos.assets.getById(previousAssetId, { tx });
        if (prev) {
          await repos.assets.softDelete(previousAssetId, { tx });
        }
      }

      await donePromise;
      return savedMeta;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  async function removeImageAsset(assetId) {
    if (!assetId) return null;
    const existing = await repos.assets.getById(assetId);
    if (!existing) return null;
    return repos.assets.softDelete(assetId);
  }

  async function getAssetDataUrl(assetId) {
    if (!assetId) return null;
    try {
      // Include historical soft-deleted assets so previously issued bills preserve replaced logos/stamps.
      const [meta, blobRecord] = await Promise.all([
        repos.assets.getById(assetId, { includeDeleted: true }),
        repos.assets.getAssetBlob(assetId)
      ]);
      if (!meta || !blobRecord?.data) return null;

      const bytes =
        blobRecord.data instanceof Uint8Array
          ? blobRecord.data
          : blobRecord.data instanceof Blob
            ? null
            : new Uint8Array(blobRecord.data);

      if (bytes) {
        if (bytes.byteLength === 0) return null;
        if (meta.checksum_sha256 && globalThis.crypto?.subtle?.digest) {
          const actualHash = await computeSha256Hex(bytes);
          if (actualHash !== meta.checksum_sha256) {
            return null;
          }
        }
      }

      const blob =
        blobRecord.data instanceof Blob
          ? blobRecord.data
          : new Blob([blobRecord.data], { type: meta.mime_type || 'image/png' });
      return blob.size > 0 ? URL.createObjectURL(blob) : null;
    } catch {
      return null;
    }
  }

  async function getAssetMetadata(assetId, options = {}) {
    if (!assetId) return null;
    return repos.assets.getById(assetId, options);
  }

  return {
    saveImageAsset,
    removeImageAsset,
    getAssetDataUrl,
    getAssetMetadata
  };
}
