import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openAppDatabase } from '../../src/database/db.js';
import { createRepositories } from '../../src/repositories/index.js';
import { ConflictError } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('Repository layer & atomic change_journal logging', () => {
  async function createTestContext() {
    const dbName = `test_repo_${generateUUID()}`;
    const db = await openAppDatabase({ dbName, version: 1 });
    const repos = createRepositories({ getDb: async () => db });
    return { db, repos };
  }

  it('logs INSERT, UPDATE, and DELETE with before/after images atomically', async () => {
    const { db, repos } = await createTestContext();

    const created = await repos.companies.create({
      company_code: 'COM-001',
      name: 'Alpha Freight',
      company_type: 'MONTHLY',
      is_active: true
    });
    expect(created.version).toBe(1);

    const updated = await repos.companies.update(created.id, { name: 'Alpha Freight Pvt Ltd' });
    expect(updated.version).toBe(2);

    await repos.companies.softDelete(created.id);
    expect(await repos.companies.getById(created.id)).toBeNull();
    expect(await repos.companies.getById(created.id, { includeDeleted: true })).toBeTruthy();

    const journal = await repos.changeJournal.getAllEntries();
    expect(journal).toHaveLength(3);

    expect(journal[0].operation).toBe('INSERT');
    expect(journal[0].before_image).toBeNull();
    expect(journal[0].after_image.name).toBe('Alpha Freight');

    expect(journal[1].operation).toBe('UPDATE');
    expect(journal[1].before_image.name).toBe('Alpha Freight');
    expect(journal[1].after_image.name).toBe('Alpha Freight Pvt Ltd');

    expect(journal[2].operation).toBe('DELETE');
    expect(journal[2].before_image.deleted_at).toBeNull();
    expect(journal[2].after_image.deleted_at).toBeTruthy();

    db.close();
  });

  it('enforces unique company_code constraint cleanly', async () => {
    const { db, repos } = await createTestContext();

    await repos.companies.create({
      company_code: 'COM-001',
      name: 'First Co',
      company_type: 'LOCAL',
      is_active: true
    });

    await expect(
      repos.companies.create({
        company_code: 'COM-001',
        name: 'Duplicate Co',
        company_type: 'LOCAL',
        is_active: true
      })
    ).rejects.toThrow(ConflictError);

    db.close();
  });

  it('stores immutable asset metadata and binary bytes atomically', async () => {
    const { db, repos } = await createTestContext();
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

    const assetMeta = await repos.assets.saveAssetWithBlob({
      assetType: 'LOGO',
      fileName: 'logo.png',
      mimeType: 'image/png',
      dataBytes: bytes,
      checksumSha256: 'abc123'
    });

    const blobRecord = await repos.assets.getAssetBlob(assetMeta.id);
    expect(blobRecord).toBeTruthy();
    expect(Array.from(blobRecord.data)).toEqual(Array.from(bytes));

    const journal = await repos.changeJournal.getAllEntries();
    expect(journal.some((j) => j.entity_type === 'assets' && j.entity_id === assetMeta.id)).toBe(true);

    db.close();
  });
});
