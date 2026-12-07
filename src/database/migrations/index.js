import { migrateV001 } from './v001_initial.js';
import { migrateV002 } from './v002_billing_foundation.js';

/**
 * Ordered registry of non-destructive IndexedDB schema migrations.
 * Future schema changes must append a new version entry (3, 4, ...) and never reset existing stores.
 */
export const MIGRATIONS = [
  {
    version: 1,
    description: 'Initial Nikhil Transports Version 1 local schema',
    up: migrateV001
  },
  {
    version: 2,
    description: 'Phase 4 Stage 1 — Bill management foundation, bill-trip links, and invoice sequences',
    up: migrateV002
  }
];

/**
 * Run all migrations between `oldVersion` and `newVersion` inside the IDB upgrade transaction.
 * @param {IDBDatabase} db
 * @param {number} oldVersion
 * @param {number} newVersion
 * @param {IDBTransaction} transaction
 */
export async function runMigrations(db, oldVersion, newVersion, transaction) {
  for (const migration of MIGRATIONS) {
    if (migration.version > oldVersion && migration.version <= newVersion) {
      await migration.up(db, transaction);
    }
  }
}
