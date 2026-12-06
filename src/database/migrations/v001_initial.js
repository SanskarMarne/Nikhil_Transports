import { STORES } from '../schema.js';
import { generateUUID } from '../../utils/uuid.js';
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
 * Initial Version 1 schema migration.
 * Creates all stores and indexes idempotently without ever dropping existing data.
 */
export async function migrateV001(db, tx) {
  // 1. business_profile (singleton)
  ensureStore(db, STORES.BUSINESS_PROFILE, { keyPath: 'id' });

  // 2. companies
  const companies =
    ensureStore(db, STORES.COMPANIES, { keyPath: 'id' }) || tx.objectStore(STORES.COMPANIES);
  ensureIndex(companies, 'by_code', 'company_code', { unique: true });
  ensureIndex(companies, 'by_type', 'company_type', { unique: false });
  ensureIndex(companies, 'by_active', 'is_active', { unique: false });
  ensureIndex(companies, 'by_name', 'name', { unique: false });

  // 3. vehicles
  const vehicles =
    ensureStore(db, STORES.VEHICLES, { keyPath: 'id' }) || tx.objectStore(STORES.VEHICLES);
  ensureIndex(vehicles, 'by_number', 'vehicle_number_normalized', { unique: true });
  ensureIndex(vehicles, 'by_type', 'vehicle_type', { unique: false });
  ensureIndex(vehicles, 'by_active', 'is_active', { unique: false });

  // 4. daily_trip_files
  const tripFiles =
    ensureStore(db, STORES.DAILY_TRIP_FILES, { keyPath: 'id' }) ||
    tx.objectStore(STORES.DAILY_TRIP_FILES);
  ensureIndex(tripFiles, 'by_entry_date', 'entry_date', { unique: false });
  ensureIndex(tripFiles, 'by_year_month', ['entry_year', 'entry_month'], { unique: false });
  ensureIndex(tripFiles, 'by_deleted', 'deleted_at', { unique: false });

  // 5. trips
  const trips = ensureStore(db, STORES.TRIPS, { keyPath: 'id' }) || tx.objectStore(STORES.TRIPS);
  ensureIndex(trips, 'by_file_sr', ['daily_trip_file_id', 'serial_number'], { unique: false });
  ensureIndex(trips, 'by_company_date', ['company_id', 'entry_date'], { unique: false });
  ensureIndex(trips, 'by_entry_date', 'entry_date', { unique: false });
  ensureIndex(trips, 'by_payment_state', 'payment_state', { unique: false });
  ensureIndex(trips, 'by_vehicle', 'vehicle_id', { unique: false });

  // 6. trip_payments (append-only payment ledger)
  const tripPayments =
    ensureStore(db, STORES.TRIP_PAYMENTS, { keyPath: 'id' }) ||
    tx.objectStore(STORES.TRIP_PAYMENTS);
  ensureIndex(tripPayments, 'by_trip', 'trip_id', { unique: false });
  ensureIndex(tripPayments, 'by_payment_date', 'payment_date', { unique: false });
  ensureIndex(tripPayments, 'by_method', 'payment_method', { unique: false });

  // 7. bill_folders
  const folders =
    ensureStore(db, STORES.BILL_FOLDERS, { keyPath: 'id' }) || tx.objectStore(STORES.BILL_FOLDERS);
  ensureIndex(folders, 'by_name', 'name', { unique: false });

  // 8. bills
  const bills = ensureStore(db, STORES.BILLS, { keyPath: 'id' }) || tx.objectStore(STORES.BILLS);
  ensureIndex(bills, 'by_invoice_number', 'invoice_number', { unique: true });
  ensureIndex(bills, 'by_invoice_date', 'invoice_date', { unique: false });
  ensureIndex(bills, 'by_folder', 'folder_id', { unique: false });
  ensureIndex(bills, 'by_type', 'bill_type', { unique: false });
  ensureIndex(bills, 'by_company', 'company_id', { unique: false });

  // 9. bill_line_items
  const lineItems =
    ensureStore(db, STORES.BILL_LINE_ITEMS, { keyPath: 'id' }) ||
    tx.objectStore(STORES.BILL_LINE_ITEMS);
  ensureIndex(lineItems, 'by_bill_sr', ['bill_id', 'serial_number'], { unique: false });

  // 10. monthly_bill_trip_snapshots
  const tripSnapshots =
    ensureStore(db, STORES.MONTHLY_BILL_TRIP_SNAPSHOTS, { keyPath: 'id' }) ||
    tx.objectStore(STORES.MONTHLY_BILL_TRIP_SNAPSHOTS);
  ensureIndex(tripSnapshots, 'by_bill_sr', ['bill_id', 'serial_number'], { unique: false });
  ensureIndex(tripSnapshots, 'by_source_trip', 'source_trip_id', { unique: false });

  // 11. assets & 12. asset_blobs
  const assets = ensureStore(db, STORES.ASSETS, { keyPath: 'id' }) || tx.objectStore(STORES.ASSETS);
  ensureIndex(assets, 'by_type', 'asset_type', { unique: false });
  ensureIndex(assets, 'by_checksum', 'checksum_sha256', { unique: false });

  ensureStore(db, STORES.ASSET_BLOBS, { keyPath: 'asset_id' });

  // 13. app_settings
  ensureStore(db, STORES.APP_SETTINGS, { keyPath: 'key' });

  // 14. backup_history & 15. backup_archives
  const backupHistory =
    ensureStore(db, STORES.BACKUP_HISTORY, { keyPath: 'id' }) ||
    tx.objectStore(STORES.BACKUP_HISTORY);
  ensureIndex(backupHistory, 'by_scheduled_date', 'scheduled_backup_date', { unique: false });
  ensureIndex(backupHistory, 'by_created_at', 'created_at', { unique: false });
  ensureIndex(backupHistory, 'by_type', 'backup_type', { unique: false });

  ensureStore(db, STORES.BACKUP_ARCHIVES, { keyPath: 'backup_id' });

  // 16. change_journal
  const journal =
    ensureStore(db, STORES.CHANGE_JOURNAL, { keyPath: 'sequence', autoIncrement: true }) ||
    tx.objectStore(STORES.CHANGE_JOURNAL);
  ensureIndex(journal, 'by_entity', ['entity_type', 'entity_id'], { unique: false });
  ensureIndex(journal, 'by_changed_at_ms', 'changed_at_ms', { unique: false });

  // Seed default device metadata in app_settings if absent (never overwrite existing values).
  const settingsStore = tx.objectStore(STORES.APP_SETTINGS);
  const now = nowIsoString();
  const defaults = [
    {
      key: 'device_id',
      value: generateUUID(),
      updated_at: now,
      version: 1
    },
    {
      key: 'invoice_sequence',
      value: { prefix: 'NT-', nextNumber: 1, padLength: 4 },
      updated_at: now,
      version: 1
    },
    {
      key: 'print_settings',
      value: { paperSize: 'A4', includeStampByDefault: true },
      updated_at: now,
      version: 1
    }
  ];

  for (const entry of defaults) {
    const existing = await settingsStore.get(entry.key);
    if (!existing) {
      await settingsStore.put(entry);
    }
  }
}
