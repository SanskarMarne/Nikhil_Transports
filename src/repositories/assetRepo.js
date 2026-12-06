import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';
import { getDatabase } from '../database/db.js';
import { generateUUID } from '../utils/uuid.js';
import { nowIsoString } from '../utils/dates.js';

export class AssetRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.ASSETS, options);
    this.getDb = options.getDb || (() => getDatabase());
  }

  /**
   * Persist immutable asset metadata and binary payload in one transaction.
   * Replacements should create a new asset record and soft-delete the previous one
   * so historical cutoff backups can always resolve prior binary files.
   */
  async saveAssetWithBlob({ assetType, fileName, mimeType, dataBytes, checksumSha256 }, options = {}) {
    const { tx: externalTx = null } = options;
    const id = generateUUID();
    const now = nowIsoString();
    const bytes = dataBytes instanceof Uint8Array ? dataBytes : new Uint8Array(dataBytes);

    const metadata = {
      id,
      asset_type: assetType,
      file_name: fileName,
      mime_type: mimeType,
      size_bytes: bytes.byteLength,
      checksum_sha256: checksumSha256,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      version: 1
    };

    const run = async (tx) => {
      await tx.objectStore(STORES.ASSETS).add(metadata);
      await tx.objectStore(STORES.ASSET_BLOBS).put({
        asset_id: id,
        data: bytes,
        created_at: now
      });
      await this._appendJournal(tx, 'INSERT', id, null, metadata, now);
      return metadata;
    };

    if (externalTx) {
      return run(externalTx);
    }

    const db = await this.getDb();
    const tx = db.transaction([STORES.ASSETS, STORES.ASSET_BLOBS, STORES.CHANGE_JOURNAL], 'readwrite');
    const donePromise = tx.done;
    donePromise.catch(() => {});
    try {
      const result = await run(tx);
      await donePromise;
      return result;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  async getAssetBlob(assetId, options = {}) {
    const { tx: externalTx = null } = options;
    if (externalTx) {
      return externalTx.objectStore(STORES.ASSET_BLOBS).get(assetId);
    }
    const db = await this.getDb();
    return db.get(STORES.ASSET_BLOBS, assetId);
  }
}
