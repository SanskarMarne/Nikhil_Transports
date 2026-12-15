import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import {
  compareDateStrings,
  formatDisplayDate,
  getTodayLocalDateString,
  isValidDateString
} from '../../utils/dates.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireValidDate, validateEnum, validateMaxLength } from '../../utils/validators.js';
import { calculateBillTotals } from './billCalculator.js';
import { buildBillSnapshot } from './billSnapshotService.js';

export const BILL_TYPES = Object.freeze(['LOCAL', 'MONTHLY']);
export const BILL_STATUSES = Object.freeze(['DRAFT', 'ISSUED', 'CANCELLED']);

export function createBillFoundationService({
  repos,
  invoiceNumberService,
  businessProfileService,
  companyService,
  getDb = () => getDatabase()
}) {
  async function getBillStatistics() {
    const [bills, folders, seqConfig, nextPreview, monthlyCompanies, designSetting] =
      await Promise.all([
        repos.bills.getAll(),
        repos.billFolders.getAll(),
        invoiceNumberService.getSequenceConfig(),
        invoiceNumberService.previewNextInvoiceNumber(),
        getActiveMonthlyCompanyOptions(),
        repos.settings.getSetting('bill_design_settings', { backgroundColor: '#FFFFFF' })
      ]);

    const localBillsCount = bills.filter((b) => b.bill_type === 'LOCAL').length;
    const monthlyBillsCount = bills.filter((b) => b.bill_type === 'MONTHLY').length;
    const draftBillsCount = bills.filter((b) => b.bill_status === 'DRAFT').length;
    const issuedBillsCount = bills.filter((b) => b.bill_status === 'ISSUED').length;
    const unfiledCount = bills.filter((b) => !b.folder_id).length;

    const sortedByCreated = [...bills].sort((a, b) =>
      a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0
    );
    const latestBill = sortedByCreated[0] || null;

    return {
      totalBills: bills.length,
      localBillsCount,
      monthlyBillsCount,
      draftBillsCount,
      issuedBillsCount,
      latestInvoiceNumber:
        latestBill?.invoice_number || seqConfig.last_issued_invoice_number || null,
      latestInvoiceDate: latestBill?.invoice_date || null,
      nextInvoiceNumberPreview: nextPreview,
      sequenceConfig: seqConfig,
      folderCount: folders.length,
      unfiledCount,
      activeMonthlyCompaniesCount: monthlyCompanies.length,
      defaultBackgroundColor: designSetting?.backgroundColor || '#FFFFFF'
    };
  }

  /**
   * Search and filter bills across folders or within a specific folder.
   */
  async function listBills({
    folderId = 'ALL', // 'ALL' | 'UNFILED' | folder UUID
    billType = 'ALL',
    billStatus = 'ALL',
    companyId = 'ALL',
    search = '',
    startDate = '',
    endDate = ''
  } = {}) {
    const cleanStart = normalizeText(startDate);
    const cleanEnd = normalizeText(endDate);
    if (cleanStart) requireValidDate(cleanStart, 'Start Date');
    if (cleanEnd) requireValidDate(cleanEnd, 'End Date');
    if (cleanStart && cleanEnd && compareDateStrings(cleanEnd, cleanStart) < 0) {
      throw new ValidationError('End Date must not precede Start Date.');
    }

    const [allBills, allFolders] = await Promise.all([
      repos.bills.getAll(),
      repos.billFolders.getAll()
    ]);

    const folderMap = new Map(allFolders.map((f) => [f.id, f.name]));
    const q = normalizeText(search).toLowerCase();

    return allBills
      .map((bill) => ({
        ...bill,
        folder_name: bill.folder_id ? folderMap.get(bill.folder_id) || 'Unknown Folder' : 'Unfiled'
      }))
      .filter((bill) => {
        if (folderId === 'UNFILED' && bill.folder_id) return false;
        if (folderId !== 'ALL' && folderId !== 'UNFILED' && bill.folder_id !== folderId) {
          return false;
        }
        if (billType !== 'ALL' && bill.bill_type !== billType) return false;
        if (billStatus !== 'ALL' && bill.bill_status !== billStatus) return false;
        if (companyId !== 'ALL' && bill.company_id !== companyId) return false;
        if (cleanStart && compareDateStrings(bill.invoice_date, cleanStart) < 0) return false;
        if (cleanEnd && compareDateStrings(bill.invoice_date, cleanEnd) > 0) return false;

        if (!q) return true;
        const displayDate =
          bill.invoice_date && isValidDateString(bill.invoice_date)
            ? formatDisplayDate(bill.invoice_date)
            : '';
        return (
          (bill.invoice_number || '').toLowerCase().includes(q) ||
          (bill.receiver_name || '').toLowerCase().includes(q) ||
          (bill.company_name_snapshot || '').toLowerCase().includes(q) ||
          (bill.company_code_snapshot || '').toLowerCase().includes(q) ||
          (bill.company_gstin_snapshot || '').toLowerCase().includes(q) ||
          (bill.bill_name || '').toLowerCase().includes(q) ||
          (bill.folder_name || '').toLowerCase().includes(q) ||
          (bill.invoice_date || '').toLowerCase().includes(q) ||
          displayDate.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.invoice_date !== b.invoice_date) return a.invoice_date < b.invoice_date ? 1 : -1;
        return a.created_at < b.created_at ? 1 : -1;
      });
  }

  /**
   * Reusable selector helper for Local Bills: active LOCAL companies formatted as "COM-001 | ABC Company".
   */
  async function getActiveLocalCompanyOptions(search = '') {
    const companies = await companyService.listCompanies({
      search,
      type: 'LOCAL',
      status: 'ACTIVE'
    });
    return companies.map((c) => ({
      id: c.id,
      company_code: c.company_code,
      name: c.name,
      address: c.address || '',
      mobile: c.mobile || '',
      contact_person: c.contact_person || '',
      gstin: c.gstin || '',
      label: `${c.company_code} | ${c.name}`
    }));
  }

  /**
   * Reusable selector helper for Monthly Bills: active MONTHLY companies formatted as "COM-001 | Name".
   */
  async function getActiveMonthlyCompanyOptions(search = '') {
    const companies = await companyService.listCompanies({
      search,
      type: 'MONTHLY',
      status: 'ACTIVE'
    });
    return companies.map((c) => ({
      id: c.id,
      company_code: c.company_code,
      name: c.name,
      address: c.address || '',
      mobile: c.mobile || '',
      contact_person: c.contact_person || '',
      gstin: c.gstin || '',
      label: `${c.company_code} | ${c.name}`
    }));
  }

  async function getBillWithDetails(billId) {
    const bill = await repos.bills.getById(billId);
    if (!bill) throw new NotFoundError('Bill not found.');

    const [lineItems, tripLinks] = await Promise.all([
      repos.billLineItems.findByBillId(billId),
      repos.billTripLinks.findByBillId(billId)
    ]);

    return {
      bill,
      lineItems: lineItems.sort((a, b) => a.serial_number - b.serial_number),
      tripLinks
    };
  }

  /**
   * Transactional bill foundation writer: allocates unique invoice number, creates `bills` record
   * with immutable snapshot, writes `bill_line_items` (LOCAL) or `bill_trip_links` (MONTHLY)
   * without mutating any Daily Trip or Payment Ledger records.
   */
  async function createBillFoundation({
    billType,
    billName = '',
    invoiceDate = getTodayLocalDateString(),
    folderId = null,
    companyId = null,
    receiverName = '',
    receiverAddress = '',
    receiverContact = '',
    previousBalancePaise = 0,
    lineItems = [],
    linkedTrips = [],
    periodStart = null,
    periodEnd = null,
    mainRowDate = '',
    mainRowParticulars = '',
    mainRowVehicleType = '',
    mainRowVehicleNumber = '',
    billStatus = 'ISSUED',
    includeProprietorStamp = true,
    backgroundColor = '#FFFFFF'
  }) {
    const validType = validateEnum(billType, BILL_TYPES, 'Bill Type');
    const validStatus = validateEnum(billStatus, BILL_STATUSES, 'Bill Status');
    const validDate = requireValidDate(invoiceDate, 'Invoice Date');
    const cleanBillName = validateMaxLength(normalizeText(billName), 120, 'Bill Name');
    const cleanFolderId = normalizeText(folderId) || null;
    const cleanBg = /^#[0-9A-Fa-f]{6}$/.test(String(backgroundColor || '').trim())
      ? String(backgroundColor).trim().toUpperCase()
      : '#FFFFFF';

    const db = await getDb();
    const tx = db.transaction(
      [
        STORES.BILLS,
        STORES.BILL_LINE_ITEMS,
        STORES.BILL_TRIP_LINKS,
        STORES.BILL_FOLDERS,
        STORES.INVOICE_SEQUENCES,
        STORES.APP_SETTINGS,
        STORES.BUSINESS_PROFILE,
        STORES.COMPANIES,
        STORES.ASSETS,
        STORES.CHANGE_JOURNAL
      ],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => { });

    try {
      if (cleanFolderId) {
        const folder = await repos.billFolders.getById(cleanFolderId, { tx });
        if (!folder) throw new NotFoundError('Selected bill folder not found.');
      }

      const profile = await repos.businessProfile.getProfile({ tx });
      let company = null;
      if (companyId) {
        company = await repos.companies.getById(companyId, { tx });
        if (!company) throw new NotFoundError('Selected company not found.');
      }

      const itemAmounts =
        validType === 'LOCAL'
          ? lineItems.map((item) => item.amount_paise)
          : linkedTrips.map((t) => t.charges_paise);

      const totals = calculateBillTotals({
        previousBalancePaise,
        itemAmountsPaise: itemAmounts
      });

      const { invoiceNumber } = await invoiceNumberService.allocateNextInvoiceNumber({ tx });

      const receiver = {
        name: normalizeText(receiverName) || company?.name || '',
        address: normalizeText(receiverAddress) || company?.address || '',
        contact: normalizeText(receiverContact) || company?.mobile || '',
        contact_person: company?.contact_person || '',
        gstin: company?.gstin || ''
      };

      const snapshotItems =
        validType === 'LOCAL'
          ? lineItems
          : linkedTrips.map((t, i) => ({
              source_trip_id: t.id,
              serial_number: i + 1,
              line_date: t.entry_date,
              trip_date: t.entry_date,
              particulars: t.particulars || '',
              vehicle_type: t.vehicle_type_snapshot || '',
              vehicle_number: t.vehicle_number_snapshot || '',
              amount_paise: t.charges_paise
            }));

      const snapshotJson = await buildBillSnapshot({
        repos,
        profile,
        billType: validType,
        invoiceNumber,
        invoiceDate: validDate,
        receiver,
        company,
        design: {
          backgroundColor: cleanBg,
          includeProprietorStamp
        },
        totals,
        items: snapshotItems,
        billingPeriod:
          validType === 'MONTHLY' && periodStart && periodEnd
            ? { start_date: periodStart, end_date: periodEnd }
            : null,
        mainRow:
          validType === 'MONTHLY'
            ? {
                date: normalizeText(mainRowDate),
                particulars: normalizeText(mainRowParticulars),
                vehicle_type: normalizeText(mainRowVehicleType),
                vehicle_number: normalizeText(mainRowVehicleNumber)
              }
            : null,
        tx
      });

      const deviceId = await repos.settings.getSetting('device_id', '', { tx });

      const createdBill = await repos.bills.create(
        {
          bill_type: validType,
          bill_name: cleanBillName || `${validType === 'LOCAL' ? 'Local' : 'Monthly'} Bill ${invoiceNumber}`,
          invoice_number: invoiceNumber,
          invoice_date: validDate,
          company_id: company?.id || null,
          company_code_snapshot: company?.company_code || null,
          company_name_snapshot: company?.name || null,
          company_contact_person_snapshot: receiver.contact_person,
          company_gstin_snapshot: receiver.gstin,
          receiver_name: receiver.name,
          receiver_address: receiver.address,
          receiver_contact: receiver.contact,
          folder_id: cleanFolderId,
          period_start: validType === 'MONTHLY' ? periodStart : null,
          period_end: validType === 'MONTHLY' ? periodEnd : null,
          main_row_date: validType === 'MONTHLY' ? normalizeText(mainRowDate) : '',
          main_row_particulars: validType === 'MONTHLY' ? normalizeText(mainRowParticulars) : '',
          main_row_vehicle_type: validType === 'MONTHLY' ? normalizeText(mainRowVehicleType) : '',
          main_row_vehicle_number: validType === 'MONTHLY' ? normalizeText(mainRowVehicleNumber) : '',
          trip_count_snapshot: validType === 'MONTHLY' ? linkedTrips.length : 0,
          previous_balance_paise: totals.previous_balance_paise,
          current_bill_amount_paise: totals.current_bill_amount_paise,
          total_amount_paise: totals.total_amount_paise,
          amount_in_words_snapshot: totals.amount_in_words_snapshot,
          bill_status: validStatus,
          include_proprietor_stamp: Boolean(includeProprietorStamp),
          background_color: cleanBg,
          generated_pdf_asset_id: null,
          revision_number: 0,
          revision_history: [],
          issued_snapshot_json: snapshotJson,
          active_snapshot_json: snapshotJson,
          last_modified_device_id: deviceId || null
        },
        { tx }
      );

      if (validType === 'LOCAL') {
        for (let i = 0; i < lineItems.length; i += 1) {
          const item = lineItems[i];
          await repos.billLineItems.create(
            {
              bill_id: createdBill.id,
              serial_number: i + 1,
              line_date: item.line_date || '',
              particulars: item.particulars || '',
              vehicle_type: item.vehicle_type || '',
              vehicle_number: item.vehicle_number || '',
              amount_paise: item.amount_paise
            },
            { tx }
          );
        }
      } else {
        for (let i = 0; i < linkedTrips.length; i += 1) {
          const trip = linkedTrips[i];
          await repos.billTripLinks.create(
            {
              bill_id: createdBill.id,
              trip_id: trip.id,
              daily_trip_file_id: trip.daily_trip_file_id || null,
              serial_number: i + 1,
              trip_entry_date_snapshot: trip.entry_date,
              particulars_snapshot: trip.particulars || '',
              vehicle_type_snapshot: trip.vehicle_type_snapshot || '',
              vehicle_number_snapshot: trip.vehicle_number_snapshot || '',
              charges_paise_snapshot: trip.charges_paise
            },
            { tx }
          );
        }
      }

      await donePromise;
      return createdBill;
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
    getBillStatistics,
    listBills,
    getActiveLocalCompanyOptions,
    getActiveMonthlyCompanyOptions,
    getBillWithDetails,
    createBillFoundation
  };
}
