import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export const DEFAULT_SEQUENCE_ID = 'default';

export class InvoiceSequenceRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.INVOICE_SEQUENCES, options);
  }

  async getDefaultSequence(options = {}) {
    return this.getById(DEFAULT_SEQUENCE_ID, options);
  }
}
