import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export class BillFolderRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.BILL_FOLDERS, options);
  }

  async findByName(name, options = {}) {
    return this.findByIndex('by_name', String(name || '').trim(), options);
  }
}
