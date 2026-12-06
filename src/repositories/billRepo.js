import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export class BillRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.BILLS, options);
  }

  async findByInvoiceNumber(invoiceNumber, options = {}) {
    const matches = await this.findByIndex(
      'by_invoice_number',
      String(invoiceNumber || '').trim(),
      options
    );
    return matches[0] || null;
  }

  async findByFolderId(folderId, options = {}) {
    if (folderId === null || folderId === undefined) {
      const all = await this.getAll(options);
      return all.filter((b) => !b.folder_id);
    }
    return this.findByIndex('by_folder', folderId, options);
  }
}

export class BillLineItemRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.BILL_LINE_ITEMS, options);
  }

  async findByBillId(billId, options = {}) {
    const range = IDBKeyRange.bound([billId, 0], [billId, Number.MAX_SAFE_INTEGER]);
    return this.findByIndex('by_bill_sr', range, options);
  }
}

export class MonthlyBillTripSnapshotRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.MONTHLY_BILL_TRIP_SNAPSHOTS, options);
  }

  async findByBillId(billId, options = {}) {
    const range = IDBKeyRange.bound([billId, 0], [billId, Number.MAX_SAFE_INTEGER]);
    return this.findByIndex('by_bill_sr', range, options);
  }
}
