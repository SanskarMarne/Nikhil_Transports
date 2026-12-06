import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export class TripPaymentRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.TRIP_PAYMENTS, options);
  }

  async findByTripId(tripId, options = {}) {
    return this.findByIndex('by_trip', tripId, options);
  }

  async findByPaymentDateRange(startDate, endDate, options = {}) {
    const range = IDBKeyRange.bound(startDate, endDate);
    return this.findByIndex('by_payment_date', range, options);
  }
}
