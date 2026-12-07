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
import {
  createMonthlyBillService,
  paginateSupportingTrips
} from '../../src/services/billing/monthlyBillService.js';
import { createFolderService } from '../../src/services/folders/folderService.js';
import { ValidationError } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('Phase 4 Stage 3 — Monthly Bill Creation, Trip Retrieval & Supporting Pages', () => {
  async function setupStage3() {
    const dbName = `test_stage3_monthly_bill_${generateUUID()}`;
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
    const monthlyBillService = createMonthlyBillService({ repos, billFoundationService, getDb });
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

    const vehicle = await vehicleService.createVehicle({
      vehicle_type: 'Truck',
      vehicle_number: 'MH-12-AB-1234'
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
      monthlyBillService,
      folderService,
      vehicle
    };
  }

  it('filters active MONTHLY companies cleanly and retrieves inclusive date-range trips without cross-company leaks', async () => {
    const {
      db,
      companyService,
      dailyTripService,
      billFoundationService,
      monthlyBillService,
      vehicle
    } = await setupStage3();

    const monthlyA = await companyService.createCompany({
      name: 'ABC Transport',
      company_type: 'MONTHLY',
      contact_person: 'Rajesh',
      mobile: '9888888888',
      gstin: '27AAAAA1111A1Z5',
      address: 'Bhiwandi'
    });
    const monthlyB = await companyService.createCompany({
      name: 'Other Monthly Co',
      company_type: 'MONTHLY'
    });
    const inactiveMonthly = await companyService.createCompany({
      name: 'Inactive Monthly Co',
      company_type: 'MONTHLY'
    });
    await companyService.setCompanyActive(inactiveMonthly.id, false);
    const localCo = await companyService.createCompany({
      name: 'Local Customer',
      company_type: 'LOCAL'
    });

    // Monthly selector excludes LOCAL and inactive companies
    const optionsAll = await billFoundationService.getActiveMonthlyCompanyOptions();
    expect(optionsAll.map((o) => o.company_code)).toEqual(['COM-001', 'COM-002']);
    expect((await billFoundationService.getActiveMonthlyCompanyOptions('COM-001'))[0].label).toBe(
      'COM-001 | ABC Transport'
    );
    expect((await billFoundationService.getActiveMonthlyCompanyOptions('ABC'))[0].gstin).toBe(
      '27AAAAA1111A1Z5'
    );
    expect(await billFoundationService.getActiveMonthlyCompanyOptions('Local')).toHaveLength(0);

    // Create trips across boundaries: Nov 30 (out), Dec 1 (in), Dec 15 (in), Dec 31 (in), Jan 1 (out)
    const fNov = await dailyTripService.createDailyFile({ entryDate: '2026-11-30' });
    const fDec1 = await dailyTripService.createDailyFile({ entryDate: '2026-12-01' });
    const fDec15 = await dailyTripService.createDailyFile({ entryDate: '2026-12-15' });
    const fDec31 = await dailyTripService.createDailyFile({ entryDate: '2026-12-31' });
    const fJan1 = await dailyTripService.createDailyFile({ entryDate: '2027-01-01' });

    await dailyTripService.addTrip({
      dailyTripFileId: fNov.id,
      vehicleId: vehicle.id,
      companyId: monthlyA.id,
      chargesRupees: '999',
      particulars: 'Outside Nov'
    });
    await dailyTripService.addTrip({
      dailyTripFileId: fDec1.id,
      vehicleId: vehicle.id,
      companyId: monthlyA.id,
      chargesRupees: '3000',
      particulars: 'Boundary Start'
    });
    await dailyTripService.addTrip({
      dailyTripFileId: fDec15.id,
      vehicleId: vehicle.id,
      companyId: monthlyA.id,
      chargesRupees: '2000',
      particulars: 'Mid Month'
    });
    await dailyTripService.addTrip({
      dailyTripFileId: fDec31.id,
      vehicleId: vehicle.id,
      companyId: monthlyA.id,
      chargesRupees: '4000',
      particulars: 'Boundary End'
    });
    await dailyTripService.addTrip({
      dailyTripFileId: fJan1.id,
      vehicleId: vehicle.id,
      companyId: monthlyA.id,
      chargesRupees: '888',
      particulars: 'Outside Jan'
    });

    // Add trips for Other Monthly and Local companies in Dec
    await dailyTripService.addTrip({
      dailyTripFileId: fDec15.id,
      vehicleId: vehicle.id,
      companyId: monthlyB.id,
      chargesRupees: '7000'
    });
    await dailyTripService.addTrip({
      dailyTripFileId: fDec15.id,
      vehicleId: vehicle.id,
      companyId: localCo.id,
      chargesRupees: '5000',
      initialPaymentMode: 'PENDING'
    });

    // Inverted or invalid dates rejected
    await expect(
      monthlyBillService.retrieveMatchingTrips({
        companyId: monthlyA.id,
        startDate: '2026-12-31',
        endDate: '2026-12-01'
      })
    ).rejects.toThrow(ValidationError);

    await expect(
      monthlyBillService.retrieveMatchingTrips({
        companyId: monthlyA.id,
        startDate: '2026-02-30',
        endDate: '2026-12-31'
      })
    ).rejects.toThrow(ValidationError);

    // Inclusive Dec retrieval for monthlyA
    const retrieved = await monthlyBillService.retrieveMatchingTrips({
      companyId: monthlyA.id,
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    expect(retrieved.tripCount).toBe(3);
    expect(retrieved.totalChargesPaise).toBe(900000);
    expect(retrieved.trips.map((t) => t.particulars)).toEqual([
      'Boundary Start',
      'Mid Month',
      'Boundary End'
    ]);

    // Empty period rejected on bill creation
    await expect(
      monthlyBillService.createMonthlyBill({
        companyId: monthlyA.id,
        startDate: '2026-10-01',
        endDate: '2026-10-31'
      })
    ).rejects.toThrow(ValidationError);

    db.close();
  });

  it('identifies previously billed trips without blocking reuse, keeps trips/ledger untouched, and calculates totals once', async () => {
    const {
      db,
      repos,
      companyService,
      dailyTripService,
      monthlyBillService,
      vehicle
    } = await setupStage3();

    const monthlyCo = await companyService.createCompany({
      name: 'Repeat Billing Corp',
      company_type: 'MONTHLY'
    });

    const f1 = await dailyTripService.createDailyFile({ entryDate: '2026-12-01' });
    const f2 = await dailyTripService.createDailyFile({ entryDate: '2026-12-05' });

    const t1 = await dailyTripService.addTrip({
      dailyTripFileId: f1.id,
      vehicleId: vehicle.id,
      companyId: monthlyCo.id,
      chargesRupees: '3000',
      particulars: 'Trip 1'
    });
    const t2 = await dailyTripService.addTrip({
      dailyTripFileId: f2.id,
      vehicleId: vehicle.id,
      companyId: monthlyCo.id,
      chargesRupees: '4000',
      particulars: 'Trip 2'
    });

    const t1Original = await repos.trips.getById(t1.id);

    // First Monthly Bill includes t1 & t2
    const mb1 = await monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      invoiceDate: '2026-12-10',
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      previousBalanceRupees: '2000',
      mainRowDate: '2026-12-10',
      mainRowParticulars: 'Monthly Transport Service',
      includeProprietorStamp: false,
      backgroundColor: '#FFFFFF'
    });
    expect(mb1.invoice_number).toBe('NT-0001');
    expect(mb1.current_bill_amount_paise).toBe(700000);
    expect(mb1.previous_balance_paise).toBe(200000);
    expect(mb1.total_amount_paise).toBe(900000);
    expect(mb1.amount_in_words_snapshot).toBe('Rupees Nine Thousand Only');
    expect(mb1.trip_count_snapshot).toBe(2);

    // Add a 3rd trip on Dec 15 and check retrieval for full Dec 1..31
    const f3 = await dailyTripService.createDailyFile({ entryDate: '2026-12-15' });
    await dailyTripService.addTrip({
      dailyTripFileId: f3.id,
      vehicleId: vehicle.id,
      companyId: monthlyCo.id,
      chargesRupees: '8000',
      particulars: 'Trip 3'
    });

    const check = await monthlyBillService.retrieveMatchingTrips({
      companyId: monthlyCo.id,
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    expect(check.previouslyBilledCount).toBe(2);
    expect(check.trips[0].previously_billed).toBe(true);
    expect(check.trips[0].previous_invoice_numbers).toEqual(['NT-0001']);
    expect(check.trips[2].previously_billed).toBe(false);

    // Create second Monthly Bill covering overlapping trips (must succeed without modifying mb1 or trips)
    const mb2 = await monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      invoiceDate: '2026-12-31',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      previousBalanceRupees: '0'
    });
    expect(mb2.invoice_number).toBe('NT-0002');
    expect(mb2.current_bill_amount_paise).toBe(1500000);
    expect(mb2.total_amount_paise).toBe(1500000);

    // Verify t1 remained completely untouched and has links to both bills (1 link per bill)
    expect(await repos.trips.getById(t1.id)).toEqual(t1Original);
    expect((await repos.billTripLinks.findByTripId(t1.id)).map((l) => l.bill_id).sort()).toEqual(
      [mb1.id, mb2.id].sort()
    );
    expect(await repos.billTripLinks.findByBillId(mb1.id)).toHaveLength(2);
    expect(await repos.billTripLinks.findByBillId(mb2.id)).toHaveLength(3);

    db.close();
  });

  it('paginates hundreds of supporting rows cleanly without double-counting totals', async () => {
    const {
      db,
      companyService,
      dailyTripService,
      monthlyBillService,
      vehicle
    } = await setupStage3();

    const monthlyCo = await companyService.createCompany({
      name: 'High Volume Logistics',
      company_type: 'MONTHLY'
    });

    const f1 = await dailyTripService.createDailyFile({ entryDate: '2026-12-05' });
    // Create 50 trips of ₹1,000 each -> ₹50,000 total
    for (let i = 0; i < 50; i += 1) {
      await dailyTripService.addTrip({
        dailyTripFileId: f1.id,
        vehicleId: vehicle.id,
        companyId: monthlyCo.id,
        chargesRupees: '1000',
        particulars: `Trip #${i + 1}`
      });
    }

    const bill = await monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      previousBalanceRupees: '5000'
    });

    expect(bill.current_bill_amount_paise).toBe(5000000);
    expect(bill.total_amount_paise).toBe(5500000);

    const pages = paginateSupportingTrips(bill.issued_snapshot_json.items, 22);
    // 50 trips @ 22/page => 3 supporting pages (Page 2, Page 3, Page 4) -> total 4 pages
    expect(pages).toHaveLength(3);
    expect(pages[0].pageNumber).toBe(2);
    expect(pages[0].totalPages).toBe(4);
    expect(pages[0].rows).toHaveLength(22);
    expect(pages[1].pageNumber).toBe(3);
    expect(pages[1].rows[0].serial_number).toBe(23);
    expect(pages[2].pageNumber).toBe(4);
    expect(pages[2].rows).toHaveLength(6);
    expect(pages[2].rows[5].serial_number).toBe(50);

    db.close();
  });

  it('preserves immutable trip/company/profile snapshots after source edits/deletions, supports safe revisions and safe deletion', async () => {
    const {
      db,
      businessProfileService,
      companyService,
      dailyTripService,
      billFoundationService,
      monthlyBillService,
      folderService,
      vehicle
    } = await setupStage3();

    const monthlyCo = await companyService.createCompany({
      name: 'Snapshot Co',
      company_type: 'MONTHLY',
      address: 'Old Co Address',
      gstin: '27BBBBB2222B1Z2'
    });
    const folder = await folderService.createFolder('Monthly Dec 2026');

    const f1 = await dailyTripService.createDailyFile({ entryDate: '2026-12-05' });
    const trip1 = await dailyTripService.addTrip({
      dailyTripFileId: f1.id,
      vehicleId: vehicle.id,
      companyId: monthlyCo.id,
      chargesRupees: '3500',
      particulars: 'Original Trip Description'
    });

    const issued = await monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      invoiceDate: '2026-12-10',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      folderId: folder.id,
      previousBalanceRupees: '1500',
      mainRowParticulars: 'Dec Billing',
      backgroundColor: '#F0F7FF'
    });
    expect(issued.invoice_number).toBe('NT-0001');
    expect(issued.total_amount_paise).toBe(500000);

    // Mutate Company, Business Profile, and even edit/delete the source Daily Trip
    await companyService.updateCompany(monthlyCo.id, {
      name: 'Snapshot Co Renamed',
      company_type: 'MONTHLY',
      address: 'New Co Address'
    });
    await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: '[New Business Address]',
      bank_name: '[New Bank]'
    });
    await dailyTripService.updateTrip(trip1.id, {
      vehicleId: vehicle.id,
      chargesRupees: '9999',
      particulars: 'Mutated After Billing'
    });

    const loaded = await billFoundationService.getBillWithDetails(issued.id);
    expect(loaded.bill.issued_snapshot_json.receiver.address).toBe('Old Co Address');
    expect(loaded.bill.issued_snapshot_json.business_profile.address).toBe('[Old Business Address]');
    expect(loaded.bill.issued_snapshot_json.items[0].amount_paise).toBe(350000);
    expect(loaded.bill.issued_snapshot_json.items[0].particulars).toBe('Original Trip Description');
    expect(loaded.tripLinks[0].charges_paise_snapshot).toBe(350000);

    // Revise issued Monthly Bill -> original issued_snapshot_json stays intact, revision_history records Revision #1
    const revised = await monthlyBillService.updateMonthlyBill(issued.id, {
      companyId: monthlyCo.id,
      invoiceDate: '2026-12-12',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      folderId: folder.id,
      previousBalanceRupees: '1500',
      correctionReason: 'Updated after trip charge correction'
    });
    expect(revised.invoice_number).toBe('NT-0001');
    expect(revised.revision_number).toBe(1);
    expect(revised.issued_snapshot_json.totals.total_amount_paise).toBe(500000);
    expect(revised.active_snapshot_json.totals.total_amount_paise).toBe(1149900);

    // Delete Monthly Bill -> Daily Trip and Company remain intact, and NT-0001 is never reused
    await monthlyBillService.deleteMonthlyBill(revised.id);
    expect(await billFoundationService.listBills()).toHaveLength(0);
    expect((await dailyTripService.getDailyFileDetails(f1.id)).trips).toHaveLength(1);
    expect((await companyService.listCompanies({ status: 'ACTIVE' })).map((c) => c.id)).toContain(
      monthlyCo.id
    );

    const nextBill = await monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    expect(nextBill.invoice_number).toBe('NT-0002');

    db.close();
  });
});
