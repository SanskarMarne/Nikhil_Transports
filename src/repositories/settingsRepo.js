import { BaseRepository } from './baseRepository.js';
import { STORES } from '../database/schema.js';

export class SettingsRepository extends BaseRepository {
  constructor(options = {}) {
    super(STORES.APP_SETTINGS, { ...options, keyField: 'key' });
  }

  async getSetting(key, defaultValue = null, options = {}) {
    const record = await this.getById(key, options);
    return record ? record.value : defaultValue;
  }

  async setSetting(key, value, options = {}) {
    return this.upsert({ key, value }, options);
  }
}
