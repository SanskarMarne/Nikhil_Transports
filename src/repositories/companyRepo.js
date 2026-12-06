import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export class CompanyRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.COMPANIES, options);
  }

  async findByCode(companyCode, options = {}) {
    const normalized = String(companyCode || '').trim().toUpperCase();
    const matches = await this.findByIndex('by_code', normalized, options);
    return matches[0] || null;
  }

  async listActive(options = {}) {
    const all = await this.getAll(options);
    return all.filter((c) => c.is_active !== false);
  }
}
