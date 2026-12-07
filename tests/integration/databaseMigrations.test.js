import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openAppDatabase } from '../../src/database/db.js';
import { DB_VERSION, STORES } from '../../src/database/schema.js';
import { runMigrations } from '../../src/database/migrations/index.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('IndexedDB schema and non-destructive migrations', () => {
  it('creates all Version 2 stores, indexes, and default settings on fresh install', async () => {
    const dbName = `test_db_${generateUUID()}`;
    const db = await openAppDatabase({ dbName, version: DB_VERSION });

    for (const storeName of Object.values(STORES)) {
      expect(db.objectStoreNames.contains(storeName)).toBe(true);
    }

    const deviceIdSetting = await db.get(STORES.APP_SETTINGS, 'device_id');
    expect(deviceIdSetting).toBeTruthy();
    expect(typeof deviceIdSetting.value).toBe('string');

    const invoiceSeqSetting = await db.get(STORES.APP_SETTINGS, 'invoice_sequence');
    expect(invoiceSeqSetting.value).toEqual({ prefix: 'NT-', nextNumber: 1, padLength: 4 });

    const seqRecord = await db.get(STORES.INVOICE_SEQUENCES, 'default');
    expect(seqRecord).toBeTruthy();
    expect(seqRecord.prefix).toBe('NT-');
    expect(seqRecord.next_number).toBe(1);
    expect(seqRecord.reset_policy).toBe('NEVER');

    const designSetting = await db.get(STORES.APP_SETTINGS, 'bill_design_settings');
    expect(designSetting.value).toEqual({ backgroundColor: '#FFFFFF' });

    const linkStore = db.transaction(STORES.BILL_TRIP_LINKS).store;
    expect(linkStore.indexNames.contains('by_bill_id')).toBe(true);
    expect(linkStore.indexNames.contains('by_trip_id')).toBe(true);
    expect(linkStore.indexNames.contains('by_bill_trip')).toBe(true);

    db.close();
  });

  it('preserves existing records and upgrades cleanly from v1 to v2', async () => {
    const dbName = `test_upgrade_${generateUUID()}`;
    const dbV1 = await openAppDatabase({ dbName, version: 1 });
    await dbV1.put(STORES.COMPANIES, {
      id: 'c-1',
      company_code: 'COM-001',
      name: 'Test Logistics',
      company_type: 'MONTHLY',
      is_active: true
    });
    await dbV1.put(STORES.APP_SETTINGS, {
      key: 'invoice_sequence',
      value: { prefix: 'NT-PC-', nextNumber: 25, padLength: 3 },
      updated_at: new Date().toISOString(),
      version: 2
    });
    dbV1.close();

    // Upgrade v1 -> v2 using the application migration runner
    const dbV2 = await openAppDatabase({ dbName, version: 2 });

    const preserved = await dbV2.get(STORES.COMPANIES, 'c-1');
    expect(preserved.name).toBe('Test Logistics');

    const seqRecord = await dbV2.get(STORES.INVOICE_SEQUENCES, 'default');
    expect(seqRecord.prefix).toBe('NT-PC-');
    expect(seqRecord.next_number).toBe(25);
    expect(seqRecord.pad_length).toBe(3);
    expect(seqRecord.reset_policy).toBe('NEVER');

    expect(dbV2.objectStoreNames.contains(STORES.BILL_TRIP_LINKS)).toBe(true);
    expect(dbV2.transaction(STORES.BILLS).store.indexNames.contains('by_status')).toBe(true);
    expect(dbV2.transaction(STORES.BILL_LINE_ITEMS).store.indexNames.contains('by_bill_id')).toBe(
      true
    );

    // Also verify forward extension to v3 keeps v2 data intact
    dbV2.close();
    const { openDB } = await import('idb');
    const dbV3 = await openDB(dbName, 3, {
      async upgrade(db, oldVersion, newVersion, tx) {
        await runMigrations(db, oldVersion, newVersion, tx);
        if (oldVersion < 3) {
          tx.objectStore(STORES.COMPANIES).createIndex('by_test_v3', 'updated_at');
        }
      }
    });
    expect((await dbV3.get(STORES.COMPANIES, 'c-1')).name).toBe('Test Logistics');
    expect(dbV3.transaction(STORES.COMPANIES).store.indexNames.contains('by_test_v3')).toBe(true);
    dbV3.close();
  });
});
