import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireNonEmptyString, validateMaxLength } from '../../utils/validators.js';

/**
 * Reuses the existing `bill_folders` IndexedDB store and `bills.folder_id` relationship.
 * Ensures folder operations only change organizational `folder_id` metadata and never mutate
 * invoice numbers, bill snapshots, daily trips, or payment ledger entries.
 */
export function createFolderService({ repos, getDb = () => getDatabase() }) {
  async function listFoldersWithCounts() {
    const [folders, bills] = await Promise.all([
      repos.billFolders.getAll(),
      repos.bills.getAll()
    ]);

    const countsByFolder = new Map();
    let unfiledCount = 0;
    let unfiledLocalCount = 0;
    let unfiledMonthlyCount = 0;
    let totalLocalCount = 0;
    let totalMonthlyCount = 0;

    for (const bill of bills) {
      const isMonthly = bill.bill_type === 'MONTHLY';
      if (isMonthly) totalMonthlyCount += 1;
      else totalLocalCount += 1;

      if (!bill.folder_id) {
        unfiledCount += 1;
        if (isMonthly) unfiledMonthlyCount += 1;
        else unfiledLocalCount += 1;
      } else {
        const current = countsByFolder.get(bill.folder_id) || {
          total: 0,
          local: 0,
          monthly: 0
        };
        current.total += 1;
        if (isMonthly) current.monthly += 1;
        else current.local += 1;
        countsByFolder.set(bill.folder_id, current);
      }
    }

    const sortedFolders = folders
      .map((f) => {
        const stats = countsByFolder.get(f.id) || { total: 0, local: 0, monthly: 0 };
        return {
          ...f,
          bill_count: stats.total,
          local_count: stats.local,
          monthly_count: stats.monthly
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      folders: sortedFolders,
      unfiledCount,
      unfiledLocalCount,
      unfiledMonthlyCount,
      totalBillsCount: bills.length,
      totalLocalCount,
      totalMonthlyCount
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

    const folder = await repos.billFolders.getById(folderId);
    if (!folder) {
      throw new NotFoundError('Folder not found.');
    }

    const existing = await repos.billFolders.getAll();
    if (existing.some((f) => f.id !== folderId && f.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new ConflictError(`A folder named "${cleanName}" already exists.`);
    }

    return repos.billFolders.update(folderId, { name: cleanName });
  }

  /**
   * Delete a folder without deleting any of its bills (relocates bills to Unfiled `folder_id: null`).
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
    const existingBill = await repos.bills.getById(billId);
    if (!existingBill) {
      throw new NotFoundError('Bill not found.');
    }
    const cleanFolderId = normalizeText(targetFolderId) || null;
    if (cleanFolderId) {
      const folder = await repos.billFolders.getById(cleanFolderId);
      if (!folder) {
        throw new NotFoundError('Target bill folder not found.');
      }
    }
    return repos.bills.update(billId, { folder_id: cleanFolderId });
  }

  async function moveBillsToFolder(billIds = [], targetFolderId = null) {
    const uniqueIds = Array.from(new Set((billIds || []).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throw new ValidationError('Select at least one bill to move.');
    }

    const cleanFolderId = normalizeText(targetFolderId) || null;
    const db = await getDb();
    const tx = db.transaction(
      [STORES.BILL_FOLDERS, STORES.BILLS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      if (cleanFolderId) {
        const folder = await repos.billFolders.getById(cleanFolderId, { tx });
        if (!folder) {
          throw new NotFoundError('Target bill folder not found.');
        }
      }

      let movedCount = 0;
      for (const id of uniqueIds) {
        const bill = await repos.bills.getById(id, { tx });
        if (!bill) {
          throw new NotFoundError('One or more selected bills were not found.');
        }
        await repos.bills.update(id, { folder_id: cleanFolderId }, { tx });
        movedCount += 1;
      }

      await donePromise;
      return { movedCount, targetFolderId: cleanFolderId };
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  return {
    listFoldersWithCounts,
    createFolder,
    renameFolder,
    deleteFolder,
    moveBillToFolder,
    moveBillsToFolder
  };
}
