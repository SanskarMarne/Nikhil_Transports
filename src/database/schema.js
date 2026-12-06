export const DB_NAME = 'nikhil_transports_db';
export const DB_VERSION = 1;

export const STORES = Object.freeze({
  BUSINESS_PROFILE: 'business_profile',
  COMPANIES: 'companies',
  VEHICLES: 'vehicles',
  DAILY_TRIP_FILES: 'daily_trip_files',
  TRIPS: 'trips',
  TRIP_PAYMENTS: 'trip_payments',
  BILL_FOLDERS: 'bill_folders',
  BILLS: 'bills',
  BILL_LINE_ITEMS: 'bill_line_items',
  MONTHLY_BILL_TRIP_SNAPSHOTS: 'monthly_bill_trip_snapshots',
  ASSETS: 'assets',
  ASSET_BLOBS: 'asset_blobs',
  APP_SETTINGS: 'app_settings',
  BACKUP_HISTORY: 'backup_history',
  BACKUP_ARCHIVES: 'backup_archives',
  CHANGE_JOURNAL: 'change_journal'
});

/**
 * Stores whose inserts, updates, and deletions are recorded in `change_journal`
 * for historical cutoff reconstruction and incremental backup tracking.
 */
export const JOURNALED_STORES = new Set([
  STORES.BUSINESS_PROFILE,
  STORES.COMPANIES,
  STORES.VEHICLES,
  STORES.DAILY_TRIP_FILES,
  STORES.TRIPS,
  STORES.TRIP_PAYMENTS,
  STORES.BILL_FOLDERS,
  STORES.BILLS,
  STORES.BILL_LINE_ITEMS,
  STORES.MONTHLY_BILL_TRIP_SNAPSHOTS,
  STORES.ASSETS,
  STORES.APP_SETTINGS
]);
