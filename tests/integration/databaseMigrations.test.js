import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openAppDatabase } from '../../src/database/db.js';
import { STORES } from '../../src/database/schema.js';
import { runMigrations } from '../../src/database/migrations/index.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('IndexedDB schema and non-destructive migrations', () => {
  it('creates all Version 1 stores, indexes, and default settings', async () => {
    const dbName = `test_db_${generateUUID()}`;
    const db = await openAppDatabase({ dbName, version: 1 });

    for (const storeName of Object.values(STORES)) {
      expect(db.objectStoreNames.contains(storeName)).toBe(true);
    }

    const deviceIdSetting = await db.get(STORES.APP_SETTINGS, 'device_id');
    expect(deviceIdSetting).toBeTruthy();
    expect(typeof deviceIdSetting.value).toBe('string');

    const invoiceSeqSetting = await db.get(STORES.APP_SETTINGS, 'invoice_sequence');
    expect(invoiceSeqSetting.value).toEqual({ prefix: 'NT-', nextNumber: 1, padLength: 4 });

    db.close();
  });

  it('preserves existing records when running forward migrations', async () => {
    const dbName = `test_upgrade_${generateUUID()}`;
    const dbV1 = await openAppDatabase({ dbName, version: 1 });
    await dbV1.put(STORES.COMPANIES, {
      id: 'c-1',
      company_code: 'COM-001',
      name: 'Test Logistics',
      company_type: 'MONTHLY',
      is_active: true
    });
    dbV1.close();

    // Simulate a future migration v2 that adds an index without touching existing rows.
    const { openDB } = await import('idb');
    const dbV2 = await openDB(dbName, 2, {
      async upgrade(db, oldVersion, newVersion, tx) {
        await runMigrations(db, oldVersion, newVersion, tx);
        if (oldVersion < 2) {
          tx.objectStore(STORES.COMPANIES).createIndex('by_test_v2', 'updated_at');
        }
      }
    });

    const preserved = await dbV2.get(STORES.COMPANIES, 'c-1');
    expect(preserved.name).toBe('Test Logistics');
    expect(dbV2.transaction(STORES.COMPANIES).store.indexNames.contains('by_test_v2')).toBe(true);
    dbV2.close();
  });
});
