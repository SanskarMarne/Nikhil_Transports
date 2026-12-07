import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openAppDatabase } from '../../src/database/db.js';
import { DB_VERSION } from '../../src/database/schema.js';
import { createRepositories } from '../../src/repositories/index.js';
import { createAssetService } from '../../src/services/assets/assetService.js';
import { createBusinessProfileService } from '../../src/services/master/businessProfileService.js';
import { createCompanyService } from '../../src/services/master/companyService.js';
import { createVehicleService } from '../../src/services/master/vehicleService.js';
import { createDailyTripService } from '../../src/services/trips/dailyTripService.js';
import { createInvoiceNumberService } from '../../src/services/billing/invoiceNumberService.js';
import { createBillFoundationService } from '../../src/services/billing/billFoundationService.js';
import { createLocalBillService } from '../../src/services/billing/localBillService.js';
import { createFolderService } from '../../src/services/folders/folderService.js';
import { ValidationError } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('Phase 4 Stage 2 — Customer Companies & Local Bill Creation', () => {
  async function setupStage2() {
    const dbName = `test_stage2_local_bill_${generateUUID()}`;
    const db = await openAppDatabase({ dbName, version: DB_VERSION });
    const getDb = async () => db;
    const repos = createRepositories({ getDb });
    const assetService = createAssetService({ repos, getDb });
    const businessProfileService = createBusinessProfileService({ repos, assetService, getDb });
    const companyService = createCompanyService({ repos });
    const vehicleService = createVehicleService({ repos });
    const dailyTripService = createDailyTripService({ repos, getDb });
    const invoiceNumberService = createInvoiceNumberService({ repos, getDb });
    const billFoundationService = createBillFoundationService({
      repos,
      invoiceNumberService,
      businessProfileService,
      companyService,
      getDb
    });
    const localBillService = createLocalBillService({ repos, billFoundationService, getDb });
    const folderService = createFolderService({ repos, getDb });

    await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: '[Old Business Address]',
      mobile_number: '9000000000',
      gstin: '27ABCDE1234F1Z5',
      bank_name: '[Old Bank]',
      account_number: '111122223333',
      ifsc_code: 'SBIN0001234'
    });

    return {
      db,
      repos,
      businessProfileService,
      companyService,
      vehicleService,
      dailyTripService,
      invoiceNumberService,
      billFoundationService,
      localBillService,
      folderService
    };
  }

  it('integrates shared Customer Companies: filters active LOCAL vs MONTHLY, searches by ID/Name, and rejects MONTHLY/inactive companies in Local Bills', async () => {
    const { db, companyService, billFoundationService, localBillService } = await setupStage2();

    const local1 = await companyService.createCompany({
      name: 'Shree Ganesh Traders',
      company_type: 'LOCAL',
      contact_person: 'Suresh',
      mobile: '9876543210',
      gstin: '27AAAAA0000A1Z5',
      address: 'Plot 5, Bhiwandi'
    });
    const localInactive = await companyService.createCompany({
      name: 'Inactive Local Co',
      company_type: 'LOCAL'
    });
    await companyService.setCompanyActive(localInactive.id, false);

    const monthlyCo = await companyService.createCompany({
      name: 'Monthly Logistics Ltd',
      company_type: 'MONTHLY'
    });

    const localOptions = await billFoundationService.getActiveLocalCompanyOptions();
    expect(localOptions).toHaveLength(1);
    expect(localOptions[0].label).toBe('COM-001 | Shree Ganesh Traders');
    expect(localOptions[0].gstin).toBe('27AAAAA0000A1Z5');

    // Search by ID and by Name
    expect((await billFoundationService.getActiveLocalCompanyOptions('COM-001')).length).toBe(1);
    expect((await billFoundationService.getActiveLocalCompanyOptions('Ganesh')).length).toBe(1);
    expect((await billFoundationService.getActiveLocalCompanyOptions('Monthly')).length).toBe(0);

    // Monthly companies remain unaffected in Monthly selector
    const monthlyOptions = await billFoundationService.getActiveMonthlyCompanyOptions();
    expect(monthlyOptions.map((m) => m.id)).toEqual([monthlyCo.id]);

    // Reject missing, inactive, or MONTHLY company on Local Bill creation
    await expect(
      localBillService.createLocalBill({
        companyId: '',
        lineItems: [{ particulars: 'Trip', amount_rupees: '1000' }]
      })
    ).rejects.toThrow(ValidationError);

    await expect(
      localBillService.createLocalBill({
        companyId: localInactive.id,
        lineItems: [{ particulars: 'Trip', amount_rupees: '1000' }]
      })
    ).rejects.toThrow(ValidationError);

    await expect(
      localBillService.createLocalBill({
        companyId: monthlyCo.id,
        lineItems: [{ particulars: 'Trip', amount_rupees: '1000' }]
      })
    ).rejects.toThrow(ValidationError);

    // Newly added LOCAL company appears immediately and creates Local Bill
    const local2 = await companyService.createCompany({
      name: 'Navkar Enterprises',
      company_type: 'LOCAL',
      address: 'Thane'
    });
    expect(
      (await billFoundationService.getActiveLocalCompanyOptions('COM-004')).map((c) => c.id)
    ).toEqual([local2.id]);

    const bill = await localBillService.createLocalBill({
      companyId: local1.id,
      lineItems: [{ particulars: 'Delivery', amount_rupees: '1500' }]
    });
    expect(bill.company_code_snapshot).toBe('COM-001');
    expect(bill.company_gstin_snapshot).toBe('27AAAAA0000A1Z5');

    db.close();
  });

  it('calculates paise totals accurately, supports folders/stamp/background, and preserves Company & Business Profile snapshots', async () => {
    const {
      db,
      businessProfileService,
      companyService,
      billFoundationService,
      localBillService,
      folderService
    } = await setupStage2();

    const localCo = await companyService.createCompany({
      name: 'Apex Builders',
      company_type: 'LOCAL',
      contact_person: 'Mahesh',
      mobile: '9111111111',
      gstin: '27BBBBB1111B1Z2',
      address: 'Old Co Address'
    });
    const folder = await folderService.createFolder('December Local Bills');

    const bill = await localBillService.createLocalBill({
      companyId: localCo.id,
      invoiceDate: '2026-12-07',
      folderId: folder.id,
      previousBalanceRupees: '2000.00',
      includeProprietorStamp: true,
      backgroundColor: '#FFFDF5',
      lineItems: [
        {
          line_date: '2026-12-01',
          particulars: 'Material Transportation',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '3000.00'
        },
        {
          line_date: '2026-12-02',
          particulars: 'Goods Delivery',
          vehicle_type: 'Pickup',
          vehicle_number: 'MH14CD5678',
          amount_rupees: '2000.00'
        },
        {
          line_date: '2026-12-03',
          particulars: 'Material Delivery',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12EF9012',
          amount_rupees: '4000.00'
        }
      ]
    });

    expect(bill.invoice_number).toBe('NT-0001');
    expect(bill.current_bill_amount_paise).toBe(900000);
    expect(bill.previous_balance_paise).toBe(200000);
    expect(bill.total_amount_paise).toBe(1100000);
    expect(bill.amount_in_words_snapshot).toBe('Rupees Eleven Thousand Only');
    expect(bill.include_proprietor_stamp).toBe(true);
    expect(bill.background_color).toBe('#FFFDF5');

    // Edit Master Data AFTER bill is issued
    await companyService.updateCompany(localCo.id, {
      name: 'Apex Builders Revised',
      company_type: 'LOCAL',
      address: 'New Co Address',
      gstin: '27CCCCC2222C1Z9'
    });
    await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: '[New Business Address]',
      bank_name: '[New Bank]'
    });

    // Existing issued bill snapshot must retain original Company & Business Profile values
    const loaded = await billFoundationService.getBillWithDetails(bill.id);
    expect(loaded.lineItems).toHaveLength(3);
    expect(loaded.lineItems.map((i) => i.serial_number)).toEqual([1, 2, 3]);
    expect(loaded.bill.issued_snapshot_json.receiver.name).toBe('Apex Builders');
    expect(loaded.bill.issued_snapshot_json.receiver.address).toBe('Old Co Address');
    expect(loaded.bill.issued_snapshot_json.receiver.gstin).toBe('27BBBBB1111B1Z2');
    expect(loaded.bill.issued_snapshot_json.business_profile.address).toBe(
      '[Old Business Address]'
    );
    expect(loaded.bill.issued_snapshot_json.business_profile.bank_name).toBe('[Old Bank]');

    db.close();
  });

  it('edits DRAFT in place, records safe revisions on ISSUED bills without overwriting original snapshot, and deletes without reusing invoice numbers or touching Master/Trip data', async () => {
    const {
      db,
      companyService,
      vehicleService,
      dailyTripService,
      billFoundationService,
      localBillService
    } = await setupStage2();

    const localCo = await companyService.createCompany({
      name: 'Safe Revision Co',
      company_type: 'LOCAL',
      address: 'Mumbai'
    });
    const veh = await vehicleService.createVehicle({
      vehicle_type: '14ft',
      vehicle_number: 'MH-04-XX-1111'
    });
    const tripFile = await dailyTripService.createDailyFile({ entryDate: '2026-12-07' });
    const trip = await dailyTripService.addTrip({
      dailyTripFileId: tripFile.id,
      vehicleId: veh.id,
      companyId: localCo.id,
      chargesRupees: '1000',
      initialPaymentMode: 'PENDING'
    });

    // 1. Draft bill updates in place
    const draft = await localBillService.createLocalBill({
      companyId: localCo.id,
      billStatus: 'DRAFT',
      lineItems: [{ particulars: 'Initial Draft Row', amount_rupees: '1000' }]
    });
    expect(draft.invoice_number).toBe('NT-0001');
    expect(draft.bill_status).toBe('DRAFT');

    const issued = await localBillService.updateLocalBill(draft.id, {
      companyId: localCo.id,
      billStatus: 'ISSUED',
      lineItems: [{ particulars: 'Final Issued Row', amount_rupees: '3000' }]
    });
    expect(issued.invoice_number).toBe('NT-0001');
    expect(issued.bill_status).toBe('ISSUED');
    expect(issued.revision_number).toBe(0);
    expect(issued.issued_snapshot_json.totals.total_amount_paise).toBe(300000);

    // 2. Editing an already ISSUED bill records Revision #1 and preserves original issued_snapshot_json
    const revised = await localBillService.updateLocalBill(issued.id, {
      companyId: localCo.id,
      correctionReason: 'Added waiting charges row',
      previousBalanceRupees: '500',
      lineItems: [
        { particulars: 'Final Issued Row', amount_rupees: '3000' },
        { particulars: 'Waiting Charges', amount_rupees: '1000' }
      ]
    });

    expect(revised.invoice_number).toBe('NT-0001');
    expect(revised.revision_number).toBe(1);
    expect(revised.revision_history).toHaveLength(1);
    expect(revised.revision_history[0].correction_reason).toBe('Added waiting charges row');
    expect(revised.total_amount_paise).toBe(450000);
    // Original snapshot preserved untouched!
    expect(revised.issued_snapshot_json.totals.total_amount_paise).toBe(300000);
    expect(revised.issued_snapshot_json.items).toHaveLength(1);
    // Latest active snapshot reflects Revision #1
    expect(revised.active_snapshot_json.totals.total_amount_paise).toBe(450000);
    expect(revised.active_snapshot_json.items).toHaveLength(2);

    // 3. Delete Local Bill -> Company and Daily Trips remain intact, and NT-0001 is never reused
    await localBillService.deleteLocalBill(revised.id);
    expect(await billFoundationService.listBills()).toHaveLength(0);
    expect((await companyService.listCompanies({ status: 'ACTIVE' })).map((c) => c.id)).toContain(
      localCo.id
    );
    expect((await dailyTripService.getDailyFileDetails(tripFile.id)).trips.map((t) => t.id)).toEqual(
      [trip.id]
    );

    const nextBill = await localBillService.createLocalBill({
      companyId: localCo.id,
      lineItems: [{ particulars: 'Next Bill', amount_rupees: '2000' }]
    });
    expect(nextBill.invoice_number).toBe('NT-0002');

    db.close();
  });
});
