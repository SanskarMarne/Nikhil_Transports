import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { compareDateStrings, getTodayLocalDateString, nowIsoString } from '../../utils/dates.js';
import { parseRupeesToPaise, sumPaise } from '../../utils/money.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireValidDate, validateEnum, validateMaxLength } from '../../utils/validators.js';
import { calculateBillTotals } from './billCalculator.js';
import { buildBillSnapshot } from './billSnapshotService.js';
import { BILL_STATUSES } from './billFoundationService.js';

export const DEFAULT_SUPPORTING_ROWS_PER_PAGE = 22;

/**
 * Paginate supporting trip rows across A4 pages (Page 2 onwards).
 * Does not modify any amounts; purely slices the ordered trip array.
 */
export function paginateSupportingTrips(trips = [], rowsPerPage = DEFAULT_SUPPORTING_ROWS_PER_PAGE) {
  const safeRowsPerPage = Math.max(1, Number(rowsPerPage) || DEFAULT_SUPPORTING_ROWS_PER_PAGE);
  const items = Array.isArray(trips) ? trips : [];
  if (items.length === 0) {
    return [];
  }

  const pages = [];
  const totalSupportingPages = Math.ceil(items.length / safeRowsPerPage);
  const totalPages = 1 + totalSupportingPages;

  for (let pageIdx = 0; pageIdx < totalSupportingPages; pageIdx += 1) {
    const start = pageIdx * safeRowsPerPage;
    const slice = items.slice(start, start + safeRowsPerPage).map((item, offset) => ({
      ...item,
      serial_number: item.serial_number || start + offset + 1
    }));
    pages.push({
      pageNumber: pageIdx + 2,
      totalPages,
      rows: slice
    });
  }

  return pages;
}

export function createMonthlyBillService({
  repos,
  billFoundationService,
  getDb = () => getDatabase()
}) {
  /**
   * Retrieve all Daily Trips for an active MONTHLY company within inclusive [startDate, endDate],
   * annotating any trips that already appeared in prior bills via `bill_trip_links`.
   * Never mutates trips or payment ledger records, and never excludes previously billed trips.
   */
  async function retrieveMatchingTrips({
    companyId,
    startDate,
    endDate,
    excludeBillId = null,
    allowInactiveCompany = false
  }) {
    const cleanCompanyId = normalizeText(companyId);
    if (!cleanCompanyId) {
      throw new ValidationError('Please select a MONTHLY Customer Company.');
    }

    const validStart = requireValidDate(startDate, 'Start Date');
    const validEnd = requireValidDate(endDate, 'End Date');
    if (compareDateStrings(validEnd, validStart) < 0) {
      throw new ValidationError('End Date cannot be earlier than Start Date.');
    }

    const company = await repos.companies.getById(cleanCompanyId);
    if (!company || (!allowInactiveCompany && company.is_active === false)) {
      throw new ValidationError('Selected Customer Company was not found or is inactive.');
    }
    if (company.company_type !== 'MONTHLY') {
      throw new ValidationError('Monthly Bills can only be generated for MONTHLY companies.');
    }

    const matchingTrips = await repos.trips.findByCompanyAndDateRange(
      cleanCompanyId,
      validStart,
      validEnd
    );

    const orderedTrips = matchingTrips.sort((a, b) => {
      if (a.entry_date !== b.entry_date) return a.entry_date < b.entry_date ? -1 : 1;
      if ((a.serial_number || 0) !== (b.serial_number || 0)) {
        return (a.serial_number || 0) - (b.serial_number || 0);
      }
      return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
    });

    const billCache = new Map();
    const annotatedTrips = [];
    let previouslyBilledCount = 0;

    for (let i = 0; i < orderedTrips.length; i += 1) {
      const trip = orderedTrips[i];
      const links = await repos.billTripLinks.findByTripId(trip.id);
      const prevInvoiceNumbers = [];

      for (const link of links) {
        if (excludeBillId && link.bill_id === excludeBillId) continue;
        let linkedBill = billCache.get(link.bill_id);
        if (linkedBill === undefined) {
          linkedBill = await repos.bills.getById(link.bill_id);
          billCache.set(link.bill_id, linkedBill || null);
        }
        if (linkedBill && !linkedBill.deleted_at) {
          prevInvoiceNumbers.push(linkedBill.invoice_number);
        }
      }

      const uniquePrevInvoices = Array.from(new Set(prevInvoiceNumbers)).sort();
      const previouslyBilled = uniquePrevInvoices.length > 0;
      if (previouslyBilled) previouslyBilledCount += 1;

      annotatedTrips.push({
        ...trip,
        serial_number: i + 1,
        previously_billed: previouslyBilled,
        previous_invoice_numbers: uniquePrevInvoices
      });
    }

    const totalChargesPaise = sumPaise(annotatedTrips.map((t) => t.charges_paise));

    return {
      company,
      startDate: validStart,
      endDate: validEnd,
      trips: annotatedTrips,
      tripCount: annotatedTrips.length,
      totalChargesPaise,
      previouslyBilledCount
    };
  }

  function deduplicateTripsById(trips) {
    const seen = new Set();
    const unique = [];
    for (const t of trips) {
      if (!t?.id || seen.has(t.id)) continue;
      seen.add(t.id);
      unique.push(t);
    }
    return unique;
  }

  async function createMonthlyBill(input) {
    const validInvoiceDate = requireValidDate(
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

    const retrieval = await retrieveMatchingTrips({
      companyId: input.companyId,
      startDate: input.startDate,
      endDate: input.endDate
    });

    const uniqueTrips = deduplicateTripsById(retrieval.trips);
    if (uniqueTrips.length === 0) {
      throw new ValidationError(
        'No Daily Trips found for the selected company and billing period. Cannot create a Monthly Bill with zero trips.'
      );
    }

    const mainRowDateRaw = normalizeText(input.mainRowDate);
    const mainRowDate = mainRowDateRaw ? requireValidDate(mainRowDateRaw, 'Page 1 Date') : '';
    const mainRowParticulars = validateMaxLength(
      normalizeText(input.mainRowParticulars),
      300,
      'Page 1 Particulars'
    );
    const mainRowVehicleType = validateMaxLength(
      normalizeText(input.mainRowVehicleType),
      80,
      'Page 1 Vehicle Type'
    );
    const mainRowVehicleNumber = validateMaxLength(
      normalizeText(input.mainRowVehicleNumber).toUpperCase(),
      40,
      'Page 1 Vehicle Number'
    );

    return billFoundationService.createBillFoundation({
      billType: 'MONTHLY',
      billName: input.billName || '',
      invoiceDate: validInvoiceDate,
      folderId: input.folderId || null,
      companyId: retrieval.company.id,
      receiverName: retrieval.company.name,
      receiverAddress: retrieval.company.address || '',
      receiverContact: retrieval.company.mobile || '',
      previousBalancePaise,
      linkedTrips: uniqueTrips,
      periodStart: retrieval.startDate,
      periodEnd: retrieval.endDate,
      mainRowDate,
      mainRowParticulars,
      mainRowVehicleType,
      mainRowVehicleNumber,
      billStatus: input.billStatus || 'ISSUED',
      includeProprietorStamp: Boolean(input.includeProprietorStamp),
      backgroundColor: input.backgroundColor || '#FFFFFF'
    });
  }

  /**
   * Update a saved Monthly Bill safely:
   * - Never alters `invoice_number`.
   * - Never modifies original `trips` or `trip_payments` records.
   * - DRAFT bills update in place; ISSUED bills preserve `issued_snapshot_json` untouched and record revisions.
   */
  async function updateMonthlyBill(billId, input) {
    const validInvoiceDate = requireValidDate(
      input.invoiceDate || getTodayLocalDateString(),
      'Invoice Date'
    );
    const validStart = requireValidDate(input.startDate, 'Start Date');
    const validEnd = requireValidDate(input.endDate, 'End Date');
    if (compareDateStrings(validEnd, validStart) < 0) {
      throw new ValidationError('End Date cannot be earlier than Start Date.');
    }

    const previousBalancePaise =
      Number.isSafeInteger(input.previousBalancePaise) && input.previousBalancePaise >= 0
        ? input.previousBalancePaise
        : parseRupeesToPaise(
            input.previousBalanceRupees === '' || input.previousBalanceRupees === undefined
              ? '0'
              : input.previousBalanceRupees,
            { allowZero: true }
          );

    const validStatus = validateEnum(input.billStatus || 'ISSUED', BILL_STATUSES, 'Bill Status');
    const cleanFolderId = normalizeText(input.folderId) || null;
    const cleanBillName = validateMaxLength(normalizeText(input.billName), 120, 'Bill Name');
    const mainRowDateRaw = normalizeText(input.mainRowDate);
    const mainRowDate = mainRowDateRaw ? requireValidDate(mainRowDateRaw, 'Page 1 Date') : '';
    const mainRowParticulars = validateMaxLength(
      normalizeText(input.mainRowParticulars),
      300,
      'Page 1 Particulars'
    );
    const mainRowVehicleType = validateMaxLength(
      normalizeText(input.mainRowVehicleType),
      80,
      'Page 1 Vehicle Type'
    );
    const mainRowVehicleNumber = validateMaxLength(
      normalizeText(input.mainRowVehicleNumber).toUpperCase(),
      40,
      'Page 1 Vehicle Number'
    );
    const correctionReason = validateMaxLength(
      normalizeText(input.correctionReason || 'Revised Monthly Bill details'),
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
        STORES.BILL_TRIP_LINKS,
        STORES.BILL_FOLDERS,
        STORES.BUSINESS_PROFILE,
        STORES.COMPANIES,
        STORES.TRIPS,
        STORES.ASSETS,
        STORES.CHANGE_JOURNAL
      ],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const existingBill = await repos.bills.getById(billId, { tx });
      if (!existingBill || existingBill.bill_type !== 'MONTHLY') {
        throw new NotFoundError('Monthly Bill not found.');
      }

      if (cleanFolderId) {
        const folder = await repos.billFolders.getById(cleanFolderId, { tx });
        if (!folder) throw new NotFoundError('Selected bill folder not found.');
      }

      const wasAlreadyIssued = existingBill.bill_status === 'ISSUED';
      const targetCompanyId = wasAlreadyIssued
        ? existingBill.company_id
        : normalizeText(input.companyId) || existingBill.company_id;

      let companySnapshot;
      if (wasAlreadyIssued) {
        companySnapshot = {
          id: existingBill.company_id,
          company_code: existingBill.company_code_snapshot,
          name: existingBill.company_name_snapshot || existingBill.receiver_name,
          address: existingBill.receiver_address,
          mobile: existingBill.receiver_contact,
          contact_person: existingBill.company_contact_person_snapshot || '',
          gstin: existingBill.company_gstin_snapshot || '',
          company_type: 'MONTHLY'
        };
      } else {
        const loadedCo = await repos.companies.getById(targetCompanyId, { tx });
        if (!loadedCo || loadedCo.company_type !== 'MONTHLY') {
          throw new ValidationError('Selected Customer Company must be a valid MONTHLY company.');
        }
        companySnapshot = loadedCo;
      }

      const matchedTrips = await repos.trips.findByCompanyAndDateRange(
        targetCompanyId,
        validStart,
        validEnd,
        { tx }
      );
      const uniqueTrips = deduplicateTripsById(
        matchedTrips.sort((a, b) => {
          if (a.entry_date !== b.entry_date) return a.entry_date < b.entry_date ? -1 : 1;
          return (a.serial_number || 0) - (b.serial_number || 0);
        })
      );

      if (uniqueTrips.length === 0) {
        throw new ValidationError(
          'No Daily Trips found for the selected company and billing period.'
        );
      }

      const profileForSnapshot = wasAlreadyIssued
        ? existingBill.issued_snapshot_json?.business_profile ||
          (await repos.businessProfile.getProfile({ tx }))
        : await repos.businessProfile.getProfile({ tx });

      const totals = calculateBillTotals({
        previousBalancePaise,
        itemAmountsPaise: uniqueTrips.map((t) => t.charges_paise)
      });

      const snapshotItems = uniqueTrips.map((t, i) => ({
        source_trip_id: t.id,
        serial_number: i + 1,
        line_date: t.entry_date,
        trip_date: t.entry_date,
        particulars: t.particulars || '',
        vehicle_type: t.vehicle_type_snapshot || '',
        vehicle_number: t.vehicle_number_snapshot || '',
        amount_paise: t.charges_paise
      }));

      const newSnapshot = await buildBillSnapshot({
        repos,
        profile: profileForSnapshot,
        billType: 'MONTHLY',
        invoiceNumber: existingBill.invoice_number,
        invoiceDate: validInvoiceDate,
        receiver: {
          name: companySnapshot.name,
          address: companySnapshot.address || '',
          contact: companySnapshot.mobile || '',
          contact_person: companySnapshot.contact_person || '',
          gstin: companySnapshot.gstin || ''
        },
        company: companySnapshot,
        design: {
          backgroundColor: cleanBg,
          includeProprietorStamp: Boolean(input.includeProprietorStamp)
        },
        totals,
        items: snapshotItems,
        billingPeriod: { start_date: validStart, end_date: validEnd },
        mainRow: {
          date: mainRowDate,
          particulars: mainRowParticulars,
          vehicle_type: mainRowVehicleType,
          vehicle_number: mainRowVehicleNumber
        },
        tx
      });

      const allExistingLinks = await repos.billTripLinks.findByBillId(billId, {
        includeDeleted: true,
        tx
      });
      const existingByTripId = new Map(allExistingLinks.map((l) => [l.trip_id, l]));
      const nextTripIdSet = new Set(uniqueTrips.map((t) => t.id));

      for (const oldLink of allExistingLinks) {
        if (!oldLink.deleted_at && !nextTripIdSet.has(oldLink.trip_id)) {
          await repos.billTripLinks.softDelete(oldLink.id, { tx });
        }
      }

      for (let i = 0; i < uniqueTrips.length; i += 1) {
        const trip = uniqueTrips[i];
        const linkPayload = {
          bill_id: billId,
          trip_id: trip.id,
          daily_trip_file_id: trip.daily_trip_file_id || null,
          serial_number: i + 1,
          trip_entry_date_snapshot: trip.entry_date,
          particulars_snapshot: trip.particulars || '',
          vehicle_type_snapshot: trip.vehicle_type_snapshot || '',
          vehicle_number_snapshot: trip.vehicle_number_snapshot || '',
          charges_paise_snapshot: trip.charges_paise,
          deleted_at: null
        };
        const existingLink = existingByTripId.get(trip.id);
        if (existingLink) {
          await repos.billTripLinks.update(existingLink.id, linkPayload, {
            tx,
            allowDeleted: true
          });
        } else {
          await repos.billTripLinks.create(linkPayload, { tx });
        }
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
          invoice_date: validInvoiceDate,
          period_start: validStart,
          period_end: validEnd,
          main_row_date: mainRowDate,
          main_row_particulars: mainRowParticulars,
          main_row_vehicle_type: mainRowVehicleType,
          main_row_vehicle_number: mainRowVehicleNumber,
          trip_count_snapshot: uniqueTrips.length,
          company_id: companySnapshot.id,
          company_code_snapshot: companySnapshot.company_code,
          company_name_snapshot: companySnapshot.name,
          company_contact_person_snapshot: companySnapshot.contact_person || '',
          company_gstin_snapshot: companySnapshot.gstin || '',
          receiver_name: companySnapshot.name,
          receiver_address: companySnapshot.address || '',
          receiver_contact: companySnapshot.mobile || '',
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

  async function deleteMonthlyBill(billId) {
    const db = await getDb();
    const tx = db.transaction(
      [STORES.BILLS, STORES.BILL_TRIP_LINKS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const bill = await repos.bills.getById(billId, { tx });
      if (!bill || bill.bill_type !== 'MONTHLY') {
        throw new NotFoundError('Monthly Bill not found.');
      }

      const links = await repos.billTripLinks.findByBillId(billId, { tx });
      for (const link of links) {
        await repos.billTripLinks.softDelete(link.id, { tx });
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
    retrieveMatchingTrips,
    createMonthlyBill,
    updateMonthlyBill,
    deleteMonthlyBill
  };
}
