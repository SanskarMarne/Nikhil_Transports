import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export class TripRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.TRIPS, options);
  }

  async findByDailyFile(dailyTripFileId, options = {}) {
    const range = IDBKeyRange.bound([dailyTripFileId, 0], [dailyTripFileId, Number.MAX_SAFE_INTEGER]);
    return this.findByIndex('by_file_sr', range, options);
  }

  async findByCompanyAndDateRange(companyId, startDate, endDate, options = {}) {
    const range = IDBKeyRange.bound([companyId, startDate], [companyId, endDate]);
    return this.findByIndex('by_company_date', range, options);
  }

  async findByEntryDateRange(startDate, endDate, options = {}) {
    const range = IDBKeyRange.bound(startDate, endDate);
    return this.findByIndex('by_entry_date', range, options);
  }
}
