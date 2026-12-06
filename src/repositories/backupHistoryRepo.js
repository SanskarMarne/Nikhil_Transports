import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';
import { getDatabase } from '../database/db.js';

export class BackupHistoryRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.BACKUP_HISTORY, options);
    this.getDb = options.getDb || (() => getDatabase());
  }

  async listChronological(options = {}) {
    const all = await this.getAll(options);
    return all.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  }

  async saveArchiveBlob(backupId, archiveBlob) {
    const db = await this.getDb();
    await db.put(STORES.BACKUP_ARCHIVES, {
      backup_id: backupId,
      archive_blob: archiveBlob,
      created_at: new Date().toISOString()
    });
  }

  async getArchiveBlob(backupId) {
    const db = await this.getDb();
    return db.get(STORES.BACKUP_ARCHIVES, backupId);
  }
}

export class ChangeJournalRepository {
  constructor(options = {}) {
    this.getDb = options.getDb || (() => getDatabase());
  }

  async getAllEntries() {
    const db = await this.getDb();
    return db.getAll(STORES.CHANGE_JOURNAL);
  }

  async getLatestSequence() {
    const db = await this.getDb();
    const tx = db.transaction(STORES.CHANGE_JOURNAL, 'readonly');
    const cursor = await tx.store.openCursor(null, 'prev');
    const seq = cursor ? cursor.value.sequence : 0;
    await tx.done;
    return seq;
  }

  async getEntriesAfterTimestampMs(cutoffMs) {
    const db = await this.getDb();
    const index = db.transaction(STORES.CHANGE_JOURNAL, 'readonly').store.index('by_changed_at_ms');
    const range = IDBKeyRange.lowerBound(cutoffMs, true);
    return index.getAll(range);
  }

  async getEntriesInSequenceRange(fromSeqInclusive, toSeqInclusive) {
    const db = await this.getDb();
    const range = IDBKeyRange.bound(fromSeqInclusive, toSeqInclusive);
    return db.getAll(STORES.CHANGE_JOURNAL, range);
  }
}
