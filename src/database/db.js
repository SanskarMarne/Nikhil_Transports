import { openDB } from 'idb';
import { DB_NAME, DB_VERSION, STORES } from './schema.js';
import { runMigrations } from './migrations/index.js';
import { DatabaseError } from '../utils/errors.js';

let activeDbPromise = null;
let activeDbName = DB_NAME;

/**
 * Open an IndexedDB database with sequential schema migrations.
 * Supports passing a custom `dbName` for automated tests and staging restores.
 *
 * @param {{ dbName?: string, version?: number, onBlocked?: () => void }} [options]
 * @returns {Promise<import('idb').IDBPDatabase>}
 */
export async function openAppDatabase(options = {}) {
  const {
    dbName = DB_NAME,
    version = DB_VERSION,
    onBlocked = () => {
      console.warn('Database upgrade is blocked by another open tab.');
    }
  } = options;

  try {
    return await openDB(dbName, version, {
      async upgrade(db, oldVersion, newVersion, transaction) {
        await runMigrations(db, oldVersion, newVersion ?? version, transaction);
      },
      blocked() {
        onBlocked();
      },
      blocking() {
        // Close gracefully if another tab requests a newer version.
        if (activeDbPromise && dbName === activeDbName) {
          closeAppDatabase();
        }
      },
      terminated() {
        if (dbName === activeDbName) {
          activeDbPromise = null;
        }
      }
    });
  } catch (err) {
    throw new DatabaseError(`Failed to open local database "${dbName}": ${err.message}`, err);
  }
}

/**
 * Return the singleton database connection for the active application database.
 * Automatically reopens if the underlying connection closed or terminated.
 * @param {string} [dbName]
 * @returns {Promise<import('idb').IDBPDatabase>}
 */
export async function getDatabase(dbName = DB_NAME) {
  if (activeDbPromise && activeDbName === dbName) {
    try {
      const existing = await activeDbPromise;
      if (existing && existing.objectStoreNames && existing.objectStoreNames.length >= 0) {
        return existing;
      }
    } catch {
      activeDbPromise = null;
    }
  }

  activeDbName = dbName;
  activeDbPromise = openAppDatabase({ dbName })
    .then((db) => {
      if (typeof db.addEventListener === 'function') {
        db.addEventListener('close', () => {
          if (activeDbName === dbName) {
            activeDbPromise = null;
          }
        });
      }
      return db;
    })
    .catch((err) => {
      activeDbPromise = null;
      throw err;
    });
  return activeDbPromise;
}

/**
 * Non-destructive health check verifying all expected IndexedDB stores exist and are readable.
 * Never deletes, drops, or modifies stored business records.
 * @param {import('idb').IDBPDatabase} [dbInstance]
 */
export async function checkDatabaseHealth(dbInstance = null) {
  const expectedStores = Object.values(STORES);
  try {
    const db = dbInstance || (await getDatabase());
    const missingStores = expectedStores.filter((name) => !db.objectStoreNames.contains(name));
    const unreadableStores = [];

    for (const storeName of expectedStores) {
      if (missingStores.includes(storeName)) continue;
      try {
        await db.count(storeName);
      } catch {
        unreadableStores.push(storeName);
      }
    }

    return {
      healthy: missingStores.length === 0 && unreadableStores.length === 0,
      dbName: db.name,
      version: db.version,
      expectedStoreCount: expectedStores.length,
      missingStores,
      unreadableStores,
      error: null
    };
  } catch (err) {
    return {
      healthy: false,
      dbName: DB_NAME,
      version: DB_VERSION,
      expectedStoreCount: expectedStores.length,
      missingStores: [],
      unreadableStores: [],
      error: err?.message || 'Unable to inspect IndexedDB storage.'
    };
  }
}

/**
 * Close the active singleton database connection (primarily for tests or restore swaps).
 */
export async function closeAppDatabase() {
  if (activeDbPromise) {
    try {
      const db = await activeDbPromise;
      db.close();
    } finally {
      activeDbPromise = null;
    }
  }
}

/**
 * Execute a callback inside an IndexedDB transaction spanning one or more stores.
 *
 * @template T
 * @param {string | string[]} storeNames
 * @param {'readonly' | 'readwrite'} mode
 * @param {(tx: import('idb').IDBPTransaction) => Promise<T>} callback
 * @param {import('idb').IDBPDatabase} [dbInstance]
 * @returns {Promise<T>}
 */
export async function runInTransaction(storeNames, mode, callback, dbInstance = null) {
  const db = dbInstance || (await getDatabase());
  const stores = Array.isArray(storeNames) ? storeNames : [storeNames];
  const tx = db.transaction(stores, mode);
  const donePromise = tx.done;
  donePromise.catch(() => {});
  try {
    const result = await callback(tx);
    await donePromise;
    return result;
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // Transaction may already be aborted/finished.
    }
    throw err;
  }
}
