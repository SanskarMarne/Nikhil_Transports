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

  async findByType(billType, options = {}) {
    return this.findByIndex('by_type', billType, options);
  }

  async findByStatus(billStatus, options = {}) {
    return this.findByIndex('by_status', billStatus, options);
  }

  async findByDateRange(startDate, endDate, options = {}) {
    const range = IDBKeyRange.bound(startDate, endDate);
    return this.findByIndex('by_invoice_date', range, options);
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

export class BillTripLinkRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.BILL_TRIP_LINKS, options);
  }

  async findByBillId(billId, options = {}) {
    const rows = await this.findByIndex('by_bill_id', billId, options);
    return rows.sort((a, b) => (a.serial_number || 0) - (b.serial_number || 0));
  }

  async findByTripId(tripId, options = {}) {
    return this.findByIndex('by_trip_id', tripId, options);
  }

  async findByBillAndTrip(billId, tripId, options = {}) {
    const matches = await this.findByIndex('by_bill_trip', [billId, tripId], options);
    return matches[0] || null;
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
