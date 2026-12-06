import { getDatabase } from '../database/db.js';
import { DB_VERSION, JOURNALED_STORES, STORES } from '../database/schema.js';
import { ConflictError, DatabaseError, NotFoundError } from '../utils/errors.js';
import { nowIsoString } from '../utils/dates.js';
import { generateUUID } from '../utils/uuid.js';

function cloneRecord(record) {
  if (record === null || record === undefined) return null;
  return structuredClone(record);
}

function mapIdbError(err, fallbackMessage) {
  if (err?.name === 'ConstraintError') {
    return new ConflictError('A record with the same unique identifier already exists.', err);
  }
  if (err?.name === 'QuotaExceededError') {
    return new DatabaseError(
      'Local browser storage quota exceeded. Please create/download a backup before freeing space.',
      err
    );
  }
  return new DatabaseError(`${fallbackMessage}: ${err?.message || err}`, err);
}

/**
 * Base IndexedDB repository providing transactional CRUD, optimistic version increments,
 * soft deletion, and atomic `change_journal` logging for historical backup reconstruction.
 */
export class BaseRepository {
  /**
   * @param {string} storeName
   * @param {{ keyField?: string, getDb?: () => Promise<import('idb').IDBPDatabase> }} [options]
   */
  constructor(storeName, options = {}) {
    this.storeName = storeName;
    this.keyField = options.keyField || 'id';
    this.getDb = options.getDb || (() => getDatabase());
    this.isJournaled = JOURNALED_STORES.has(storeName);
  }

  async _withTx(mode, externalTx, fn) {
    if (externalTx) {
      return fn(externalTx);
    }
    const db = await this.getDb();
    const storeNames =
      mode === 'readwrite' && this.isJournaled
        ? [this.storeName, STORES.CHANGE_JOURNAL]
        : [this.storeName];
    const tx = db.transaction(storeNames, mode);
    const donePromise = tx.done;
    donePromise.catch(() => {});
    try {
      const result = await fn(tx);
      await donePromise;
      return result;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore if already aborted.
      }
      if (err?.name === 'AppError' || err instanceof ConflictError || err instanceof NotFoundError || err instanceof DatabaseError) {
        throw err;
      }
      throw mapIdbError(err, `Database operation failed on "${this.storeName}"`);
    }
  }

  async _appendJournal(tx, operation, entityId, beforeImage, afterImage, changedAtIso) {
    if (!this.isJournaled) return;
    const journalStore = tx.objectStore(STORES.CHANGE_JOURNAL);
    await journalStore.add({
      entity_type: this.storeName,
      entity_id: String(entityId),
      operation,
      before_image: cloneRecord(beforeImage),
      after_image: cloneRecord(afterImage),
      changed_at: changedAtIso,
      changed_at_ms: Date.parse(changedAtIso),
      schema_version: DB_VERSION
    });
  }

  async getById(id, options = {}) {
    const { includeDeleted = false, tx: externalTx = null } = options;
    return this._withTx('readonly', externalTx, async (tx) => {
      const record = await tx.objectStore(this.storeName).get(id);
      if (!record) return null;
      if (!includeDeleted && record.deleted_at) return null;
      return record;
    });
  }

  async getAll(options = {}) {
    const { includeDeleted = false, tx: externalTx = null } = options;
    return this._withTx('readonly', externalTx, async (tx) => {
      const all = await tx.objectStore(this.storeName).getAll();
      if (includeDeleted) return all;
      return all.filter((item) => !item.deleted_at);
    });
  }

  async findByIndex(indexName, query, options = {}) {
    const { includeDeleted = false, tx: externalTx = null } = options;
    return this._withTx('readonly', externalTx, async (tx) => {
      const index = tx.objectStore(this.storeName).index(indexName);
      const rows = await index.getAll(query);
      if (includeDeleted) return rows;
      return rows.filter((item) => !item.deleted_at);
    });
  }

  async create(data, options = {}) {
    const { tx: externalTx = null } = options;
    const now = nowIsoString();
    const keyValue = data[this.keyField] || (this.keyField === 'id' ? generateUUID() : undefined);
    if (!keyValue) {
      throw new DatabaseError(`Missing primary key "${this.keyField}" for "${this.storeName}".`);
    }

    const record = {
      ...cloneRecord(data),
      [this.keyField]: keyValue,
      created_at: data.created_at || now,
      updated_at: now,
      deleted_at: data.deleted_at ?? null,
      version: 1
    };

    return this._withTx('readwrite', externalTx, async (tx) => {
      const store = tx.objectStore(this.storeName);
      const existing = await store.get(keyValue);
      if (existing) {
        throw new ConflictError(`Record "${keyValue}" already exists in "${this.storeName}".`);
      }
      await store.add(record);
      await this._appendJournal(tx, 'INSERT', keyValue, null, record, now);
      return record;
    });
  }

  async update(id, updater, options = {}) {
    const { tx: externalTx = null, allowDeleted = false } = options;
    const now = nowIsoString();

    return this._withTx('readwrite', externalTx, async (tx) => {
      const store = tx.objectStore(this.storeName);
      const existing = await store.get(id);
      if (!existing || (!allowDeleted && existing.deleted_at)) {
        throw new NotFoundError(`Record "${id}" not found in "${this.storeName}".`);
      }

      const patch = typeof updater === 'function' ? updater(cloneRecord(existing)) : updater;
      const updated = {
        ...existing,
        ...cloneRecord(patch),
        [this.keyField]: existing[this.keyField],
        created_at: existing.created_at,
        updated_at: now,
        version: (existing.version || 0) + 1
      };

      await store.put(updated);
      await this._appendJournal(tx, 'UPDATE', id, existing, updated, now);
      return updated;
    });
  }

  async upsert(recordData, options = {}) {
    const { tx: externalTx = null } = options;
    const keyValue = recordData[this.keyField];
    if (!keyValue) {
      return this.create(recordData, { tx: externalTx });
    }

    return this._withTx('readwrite', externalTx, async (tx) => {
      const store = tx.objectStore(this.storeName);
      const existing = await store.get(keyValue);
      if (!existing) {
        return this.create(recordData, { tx });
      }
      return this.update(keyValue, recordData, { tx, allowDeleted: true });
    });
  }

  async softDelete(id, options = {}) {
    const { tx: externalTx = null } = options;
    const now = nowIsoString();

    return this._withTx('readwrite', externalTx, async (tx) => {
      const store = tx.objectStore(this.storeName);
      const existing = await store.get(id);
      if (!existing || existing.deleted_at) {
        throw new NotFoundError(`Record "${id}" not found in "${this.storeName}".`);
      }

      const deletedRecord = {
        ...existing,
        deleted_at: now,
        updated_at: now,
        version: (existing.version || 0) + 1
      };

      await store.put(deletedRecord);
      await this._appendJournal(tx, 'DELETE', id, existing, deletedRecord, now);
      return deletedRecord;
    });
  }
}
