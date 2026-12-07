import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireNonEmptyString, validateMaxLength } from '../../utils/validators.js';

/**
 * Reuses the existing `bill_folders` IndexedDB store and `bills.folder_id` relationship.
 * Ensures folder deletion never deletes bills (relocates bills to Unfiled `folder_id: null`).
 */
export function createFolderService({ repos, getDb = () => getDatabase() }) {
  async function listFoldersWithCounts() {
    const [folders, bills] = await Promise.all([
      repos.billFolders.getAll(),
      repos.bills.getAll()
    ]);

    const countByFolder = new Map();
    let unfiledCount = 0;

    for (const bill of bills) {
      if (!bill.folder_id) {
        unfiledCount += 1;
      } else {
        countByFolder.set(bill.folder_id, (countByFolder.get(bill.folder_id) || 0) + 1);
      }
    }

    const sortedFolders = folders
      .map((f) => ({
        ...f,
        bill_count: countByFolder.get(f.id) || 0
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      folders: sortedFolders,
      unfiledCount,
      totalBillsCount: bills.length
    };
  }

  async function createFolder(name) {
    const cleanName = validateMaxLength(
      requireNonEmptyString(name, 'Folder Name'),
      80,
      'Folder Name'
    );
    if (cleanName.toLowerCase() === 'unfiled') {
      throw new ConflictError('"Unfiled" is a reserved system category.');
    }

    const existing = await repos.billFolders.getAll();
    if (existing.some((f) => f.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new ConflictError(`A folder named "${cleanName}" already exists.`);
    }

    return repos.billFolders.create({ name: cleanName });
  }

  async function renameFolder(folderId, newName) {
    const cleanName = validateMaxLength(
      requireNonEmptyString(newName, 'Folder Name'),
      80,
      'Folder Name'
    );
    if (cleanName.toLowerCase() === 'unfiled') {
      throw new ConflictError('"Unfiled" is a reserved system category.');
    }

    const existing = await repos.billFolders.getAll();
    if (existing.some((f) => f.id !== folderId && f.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new ConflictError(`A folder named "${cleanName}" already exists.`);
    }

    return repos.billFolders.update(folderId, { name: cleanName });
  }

  /**
   * Delete a folder without deleting any of its bills (moves bills to Unfiled `folder_id: null`).
   */
  async function deleteFolder(folderId) {
    const db = await getDb();
    const tx = db.transaction(
      [STORES.BILL_FOLDERS, STORES.BILLS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const folder = await repos.billFolders.getById(folderId, { tx });
      if (!folder) {
        throw new NotFoundError('Folder not found.');
      }

      const folderBills = await repos.bills.findByFolderId(folderId, { tx });
      for (const bill of folderBills) {
        await repos.bills.update(bill.id, { folder_id: null }, { tx });
      }

      await repos.billFolders.softDelete(folderId, { tx });
      await donePromise;
      return { movedBillsCount: folderBills.length };
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  async function moveBillToFolder(billId, targetFolderId = null) {
    const cleanFolderId = normalizeText(targetFolderId) || null;
    if (cleanFolderId) {
      const folder = await repos.billFolders.getById(cleanFolderId);
      if (!folder) {
        throw new NotFoundError('Target bill folder not found.');
      }
    }
    return repos.bills.update(billId, { folder_id: cleanFolderId });
  }

  return {
    listFoldersWithCounts,
    createFolder,
    renameFolder,
    deleteFolder,
    moveBillToFolder
  };
}
