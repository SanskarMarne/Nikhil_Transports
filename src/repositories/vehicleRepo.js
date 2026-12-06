import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export class VehicleRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.VEHICLES, options);
  }

  async findByVehicleNumber(vehicleNumber, options = {}) {
    const normalized = String(vehicleNumber || '').trim().toUpperCase().replace(/\s+/g, '');
    const matches = await this.findByIndex('by_number', normalized, options);
    return matches[0] || null;
  }

  async listActive(options = {}) {
    const all = await this.getAll(options);
    return all.filter((v) => v.is_active !== false);
  }
}
