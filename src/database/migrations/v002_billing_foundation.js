import { STORES } from '../schema.js';
import { nowIsoString } from '../../utils/dates.js';

function ensureStore(db, name, options) {
  if (!db.objectStoreNames.contains(name)) {
    return db.createObjectStore(name, options);
  }
  return null;
}

function ensureIndex(store, indexName, keyPath, options = {}) {
  if (store && !store.indexNames.contains(indexName)) {
    store.createIndex(indexName, keyPath, options);
  }
}

/**
 * Version 2 schema migration: Phase 4 Stage 1 — Bill Management Foundation.
 * - Adds `bill_trip_links` for many-to-many Monthly Bill <-> Daily Trip relationships without mutating trips.
 * - Adds `invoice_sequences` for persistent, non-resetting device-local invoice numbering.
 * - Adds status/creation/deletion indexes to `bills` and `bill_line_items` non-destructively.
 */
export async function migrateV002(db, tx) {
  // 1. Extend `bills` indexes
  const billsStore = tx.objectStore(STORES.BILLS);
  ensureIndex(billsStore, 'by_status', 'bill_status', { unique: false });
  ensureIndex(billsStore, 'by_created_at', 'created_at', { unique: false });
  ensureIndex(billsStore, 'by_deleted', 'deleted_at', { unique: false });

  // 2. Extend `bill_line_items` index for direct bill_id lookup
  const lineItemsStore = tx.objectStore(STORES.BILL_LINE_ITEMS);
  ensureIndex(lineItemsStore, 'by_bill_id', 'bill_id', { unique: false });

  // 3. Create `bill_trip_links` store (trip can link to multiple bills; unique per bill+trip pair)
  const billTripLinks =
    ensureStore(db, STORES.BILL_TRIP_LINKS, { keyPath: 'id' }) ||
    tx.objectStore(STORES.BILL_TRIP_LINKS);
  ensureIndex(billTripLinks, 'by_bill_id', 'bill_id', { unique: false });
  ensureIndex(billTripLinks, 'by_trip_id', 'trip_id', { unique: false });
  ensureIndex(billTripLinks, 'by_bill_trip', ['bill_id', 'trip_id'], { unique: true });

  // 4. Create `invoice_sequences` store and seed from existing `app_settings`
  ensureStore(db, STORES.INVOICE_SEQUENCES, { keyPath: 'id' });
  const seqStore = tx.objectStore(STORES.INVOICE_SEQUENCES);
  const settingsStore = tx.objectStore(STORES.APP_SETTINGS);

  const [existingSeqRecord, legacySeqSetting, deviceIdSetting, defaultBgSetting] = await Promise.all([
    seqStore.get('default'),
    settingsStore.get('invoice_sequence'),
    settingsStore.get('device_id'),
    settingsStore.get('bill_design_settings')
  ]);

  const now = nowIsoString();
  if (!existingSeqRecord) {
    const seqVal = legacySeqSetting?.value || { prefix: 'NT-', nextNumber: 1, padLength: 4 };
    await seqStore.put({
      id: 'default',
      device_id: deviceIdSetting?.value || '',
      prefix: seqVal.prefix ?? 'NT-',
      next_number: Number.isInteger(seqVal.nextNumber) && seqVal.nextNumber >= 1 ? seqVal.nextNumber : 1,
      pad_length: Number.isInteger(seqVal.padLength) && seqVal.padLength >= 1 ? seqVal.padLength : 4,
      reset_policy: 'NEVER',
      last_issued_invoice_number: null,
      last_issued_at: null,
      version: 1,
      deleted_at: null,
      created_at: now,
      updated_at: now
    });
  }

  if (!defaultBgSetting) {
    await settingsStore.put({
      key: 'bill_design_settings',
      value: { backgroundColor: '#FFFFFF' },
      updated_at: now,
      version: 1
    });
  }
}
