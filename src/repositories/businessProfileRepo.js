import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export const DEFAULT_PROFILE_ID = 'default';

export class BusinessProfileRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.BUSINESS_PROFILE, options);
  }

  async getProfile(options = {}) {
    return this.getById(DEFAULT_PROFILE_ID, options);
  }

  async saveProfile(profileData, options = {}) {
    return this.upsert({ ...profileData, id: DEFAULT_PROFILE_ID }, options);
  }
}
