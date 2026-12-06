import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export class DailyTripFileRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.DAILY_TRIP_FILES, options);
  }

  async findByEntryDate(entryDate, options = {}) {
    return this.findByIndex('by_entry_date', entryDate, options);
  }

  async findByYearMonth(year, month, options = {}) {
    return this.findByIndex('by_year_month', [Number(year), Number(month)], options);
  }
}
