import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { getTodayLocalDateString, nowIsoString } from '../../utils/dates.js';
import { parseRupeesToPaise } from '../../utils/money.js';
import { normalizeText } from '../../utils/sanitize.js';
import {
  requireNonEmptyString,
  requireValidDate,
  validateEnum,
  validateMaxLength
} from '../../utils/validators.js';
import { calculateBillTotals } from './billCalculator.js';
import { buildBillSnapshot } from './billSnapshotService.js';
import { BILL_STATUSES } from './billFoundationService.js';

export function validateLocalLineItems(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new ValidationError('Add at least one transportation row to the Local Bill.');
  }

  return rows.map((row, idx) => {
    const rowLabel = `Row ${idx + 1}`;
    const lineDateRaw = normalizeText(row.line_date);
    const lineDate = lineDateRaw ? requireValidDate(lineDateRaw, `${rowLabel} Date`) : '';
    const particulars = validateMaxLength(
      requireNonEmptyString(row.particulars, `${rowLabel} Particulars`),
      300,
      `${rowLabel} Particulars`
    );
    const vehicleType = validateMaxLength(
      normalizeText(row.vehicle_type),
      80,
      `${rowLabel} Vehicle Type`
    );
    const vehicleNumber = validateMaxLength(
      normalizeText(row.vehicle_number).toUpperCase(),
      30,
      `${rowLabel} Vehicle Number`
    );

    const amountPaise =
      Number.isSafeInteger(row.amount_paise) && row.amount_paise >= 0
        ? row.amount_paise
        : parseRupeesToPaise(row.amount_rupees, { allowZero: true });

    return {
      line_date: lineDate,
      particulars,
      vehicle_type: vehicleType,
      vehicle_number: vehicleNumber,
      amount_paise: amountPaise
    };
  });
}

export function createLocalBillService({
  repos,
  billFoundationService,
  getDb = () => getDatabase()
}) {
  async function createLocalBill(input) {
    const companyId = normalizeText(input.companyId);
    if (!companyId) {
      throw new ValidationError('Please select a Customer Company.');
    }

    const company = await repos.companies.getById(companyId);
    if (!company || company.is_active === false) {
      throw new ValidationError('Selected Customer Company was not found or is inactive.');
    }
    if (company.company_type !== 'LOCAL') {
      throw new ValidationError('Only companies marked LOCAL can be used for Local Bills.');
    }

    const invoiceDate = requireValidDate(
      input.invoiceDate || getTodayLocalDateString(),
      'Invoice Date'
    );
    const previousBalancePaise =
      Number.isSafeInteger(input.previousBalancePaise) && input.previousBalancePaise >= 0
        ? input.previousBalancePaise
        : parseRupeesToPaise(
            input.previousBalanceRupees === '' || input.previousBalanceRupees === undefined
              ? '0'
              : input.previousBalanceRupees,
            { allowZero: true }
          );

    const validatedItems = validateLocalLineItems(input.lineItems);

    return billFoundationService.createBillFoundation({
      billType: 'LOCAL',
      billName: input.billName || '',
      invoiceDate,
      folderId: input.folderId || null,
      companyId: company.id,
      receiverName: company.name,
      receiverAddress: company.address || '',
      receiverContact: company.mobile || '',
      previousBalancePaise,
      lineItems: validatedItems,
      billStatus: input.billStatus || 'ISSUED',
      includeProprietorStamp: Boolean(input.includeProprietorStamp),
      backgroundColor: input.backgroundColor || '#FFFFFF'
    });
  }

  /**
   * Update a saved Local Bill safely:
   * - Never alters `invoice_number`.
   * - DRAFT bills update in place.
   * - ISSUED bills NEVER silently overwrite `issued_snapshot_json`: original `issued_snapshot_json`
   *   is preserved intact, and the edit is recorded as an explicit revision in `revision_history`
   *   with `active_snapshot_json` pointing to the latest revision.
   */
  async function updateLocalBill(billId, input) {
    const invoiceDate = requireValidDate(
      input.invoiceDate || getTodayLocalDateString(),
      'Invoice Date'
    );
    const previousBalancePaise =
      Number.isSafeInteger(input.previousBalancePaise) && input.previousBalancePaise >= 0
        ? input.previousBalancePaise
        : parseRupeesToPaise(
            input.previousBalanceRupees === '' || input.previousBalanceRupees === undefined
              ? '0'
              : input.previousBalanceRupees,
            { allowZero: true }
          );
    const validatedItems = validateLocalLineItems(input.lineItems);
    const validStatus = validateEnum(input.billStatus || 'ISSUED', BILL_STATUSES, 'Bill Status');
    const cleanFolderId = normalizeText(input.folderId) || null;
    const cleanBillName = validateMaxLength(normalizeText(input.billName), 120, 'Bill Name');
    const correctionReason = validateMaxLength(
      normalizeText(input.correctionReason || 'Revised Local Bill details'),
      200,
      'Correction Reason'
    );
    const cleanBg = /^#[0-9A-Fa-f]{6}$/.test(String(input.backgroundColor || '').trim())
      ? String(input.backgroundColor).trim().toUpperCase()
      : '#FFFFFF';

    const db = await getDb();
    const tx = db.transaction(
      [
        STORES.BILLS,
        STORES.BILL_LINE_ITEMS,
        STORES.BILL_FOLDERS,
        STORES.BUSINESS_PROFILE,
        STORES.COMPANIES,
        STORES.ASSETS,
        STORES.CHANGE_JOURNAL
      ],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const existingBill = await repos.bills.getById(billId, { tx });
      if (!existingBill || existingBill.bill_type !== 'LOCAL') {
        throw new NotFoundError('Local Bill not found.');
      }

      if (cleanFolderId) {
        const folder = await repos.billFolders.getById(cleanFolderId, { tx });
        if (!folder) throw new NotFoundError('Selected bill folder not found.');
      }

      const wasAlreadyIssued = existingBill.bill_status === 'ISSUED';
      let targetCompany = null;
      const requestedCompanyId = normalizeText(input.companyId) || existingBill.company_id;

      if (wasAlreadyIssued) {
        // Keep historical company snapshot from the issued bill.
        targetCompany = {
          id: existingBill.company_id,
          company_code: existingBill.company_code_snapshot,
          name: existingBill.company_name_snapshot || existingBill.receiver_name,
          address: existingBill.receiver_address,
          mobile: existingBill.receiver_contact,
          contact_person: existingBill.company_contact_person_snapshot || '',
          gstin: existingBill.company_gstin_snapshot || '',
          company_type: 'LOCAL'
        };
      } else if (requestedCompanyId) {
        const loadedCo = await repos.companies.getById(requestedCompanyId, { tx });
        if (!loadedCo || loadedCo.company_type !== 'LOCAL') {
          throw new ValidationError('Selected Customer Company must be a valid LOCAL company.');
        }
        targetCompany = loadedCo;
      }

      const profileForSnapshot = wasAlreadyIssued
        ? existingBill.issued_snapshot_json?.business_profile ||
          (await repos.businessProfile.getProfile({ tx }))
        : await repos.businessProfile.getProfile({ tx });

      const totals = calculateBillTotals({
        previousBalancePaise,
        itemAmountsPaise: validatedItems.map((i) => i.amount_paise)
      });

      const newSnapshot = await buildBillSnapshot({
        repos,
        profile: profileForSnapshot,
        billType: 'LOCAL',
        invoiceNumber: existingBill.invoice_number,
        invoiceDate,
        receiver: {
          name: targetCompany?.name || existingBill.receiver_name,
          address: targetCompany?.address ?? existingBill.receiver_address,
          contact: targetCompany?.mobile ?? existingBill.receiver_contact,
          contact_person: targetCompany?.contact_person || '',
          gstin: targetCompany?.gstin || ''
        },
        company: targetCompany,
        design: {
          backgroundColor: cleanBg,
          includeProprietorStamp: Boolean(input.includeProprietorStamp)
        },
        totals,
        items: validatedItems,
        tx
      });

      const oldItems = await repos.billLineItems.findByBillId(billId, { tx });
      for (const oldItem of oldItems) {
        await repos.billLineItems.softDelete(oldItem.id, { tx });
      }

      for (let i = 0; i < validatedItems.length; i += 1) {
        const item = validatedItems[i];
        await repos.billLineItems.create(
          {
            bill_id: billId,
            serial_number: i + 1,
            line_date: item.line_date,
            particulars: item.particulars,
            vehicle_type: item.vehicle_type,
            vehicle_number: item.vehicle_number,
            amount_paise: item.amount_paise
          },
          { tx }
        );
      }

      const existingHistory = Array.isArray(existingBill.revision_history)
        ? existingBill.revision_history
        : [];
      const nextRevisionNumber = wasAlreadyIssued ? (existingBill.revision_number || 0) + 1 : 0;
      const nextHistory = wasAlreadyIssued
        ? [
            ...existingHistory,
            {
              revision_number: nextRevisionNumber,
              revised_at: nowIsoString(),
              correction_reason: correctionReason,
              snapshot: newSnapshot
            }
          ]
        : existingHistory;

      const updatedBill = await repos.bills.update(
        billId,
        {
          bill_name: cleanBillName || existingBill.bill_name,
          invoice_date: invoiceDate,
          company_id: targetCompany?.id || existingBill.company_id,
          company_code_snapshot: targetCompany?.company_code || existingBill.company_code_snapshot,
          company_name_snapshot: targetCompany?.name || existingBill.company_name_snapshot,
          company_contact_person_snapshot: targetCompany?.contact_person || '',
          company_gstin_snapshot: targetCompany?.gstin || '',
          receiver_name: targetCompany?.name || existingBill.receiver_name,
          receiver_address: targetCompany?.address ?? existingBill.receiver_address,
          receiver_contact: targetCompany?.mobile ?? existingBill.receiver_contact,
          folder_id: cleanFolderId,
          previous_balance_paise: totals.previous_balance_paise,
          current_bill_amount_paise: totals.current_bill_amount_paise,
          total_amount_paise: totals.total_amount_paise,
          amount_in_words_snapshot: totals.amount_in_words_snapshot,
          bill_status: wasAlreadyIssued ? 'ISSUED' : validStatus,
          include_proprietor_stamp: Boolean(input.includeProprietorStamp),
          background_color: cleanBg,
          revision_number: nextRevisionNumber,
          revision_history: nextHistory,
          issued_snapshot_json: wasAlreadyIssued ? existingBill.issued_snapshot_json : newSnapshot,
          active_snapshot_json: newSnapshot
        },
        { tx }
      );

      await donePromise;
      return updatedBill;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  async function deleteLocalBill(billId) {
    const db = await getDb();
    const tx = db.transaction([STORES.BILLS, STORES.BILL_LINE_ITEMS, STORES.CHANGE_JOURNAL], 'readwrite');
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const bill = await repos.bills.getById(billId, { tx });
      if (!bill || bill.bill_type !== 'LOCAL') {
        throw new NotFoundError('Local Bill not found.');
      }

      const items = await repos.billLineItems.findByBillId(billId, { tx });
      for (const item of items) {
        await repos.billLineItems.softDelete(item.id, { tx });
      }
      await repos.bills.softDelete(billId, { tx });

      await donePromise;
      return true;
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
    createLocalBill,
    updateLocalBill,
    deleteLocalBill
  };
}
