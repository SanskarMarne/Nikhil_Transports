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
import { createFolderService } from '../../src/services/folders/folderService.js';
import { ConflictError } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('Phase 4 Stage 1 — Bill Management Foundation', () => {
  async function setupBillingFoundation(existingDbName = null) {
    const dbName = existingDbName || `test_bill_found_${generateUUID()}`;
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
    const folderService = createFolderService({ repos, getDb });

    return {
      dbName,
      db,
      repos,
      businessProfileService,
      companyService,
      vehicleService,
      dailyTripService,
      invoiceNumberService,
      billFoundationService,
      folderService
    };
  }

  it('allocates continuous unique invoice numbers across restarts and skips existing collisions', async () => {
    const session1 = await setupBillingFoundation();
    const { dbName } = session1;

    await session1.invoiceNumberService.updateSequenceConfig({
      prefix: 'NT-',
      nextNumber: 1,
      padLength: 3
    });

    expect(await session1.invoiceNumberService.previewNextInvoiceNumber()).toBe('NT-001');

    const b1 = await session1.billFoundationService.createBillFoundation({
      billType: 'LOCAL',
      invoiceDate: '2026-12-31',
      receiverName: 'Customer One',
      previousBalancePaise: 100000,
      lineItems: [
        {
          line_date: '2026-12-30',
          particulars: 'Trip A',
          vehicle_type: 'Tempo',
          vehicle_number: 'MH-04-AA-1111',
          amount_paise: 250000
        }
      ]
    });
    expect(b1.invoice_number).toBe('NT-001');
    expect(b1.total_amount_paise).toBe(350000);
    expect(b1.amount_in_words_snapshot).toBe('Rupees Three Thousand Five Hundred Only');
    expect(b1.background_color).toBe('#FFFFFF');

    session1.db.close();

    // Reopen database in a new year (no yearly reset!)
    const session2 = await setupBillingFoundation(dbName);
    expect(await session2.invoiceNumberService.previewNextInvoiceNumber()).toBe('NT-002');

    const b2 = await session2.billFoundationService.createBillFoundation({
      billType: 'LOCAL',
      invoiceDate: '2027-01-05',
      receiverName: 'Customer Two',
      lineItems: [
        {
          line_date: '2027-01-05',
          particulars: 'Trip B',
          vehicle_type: 'Truck',
          vehicle_number: 'MH-04-BB-2222',
          amount_paise: 500000
        }
      ]
    });
    expect(b2.invoice_number).toBe('NT-002');

    // Even if sequence number is manually reset to 1, collision check skips NT-001 and NT-002 -> NT-003!
    await session2.invoiceNumberService.updateSequenceConfig({
      prefix: 'NT-',
      nextNumber: 1,
      padLength: 3
    });
    const b3 = await session2.billFoundationService.createBillFoundation({
      billType: 'LOCAL',
      invoiceDate: '2027-01-06',
      receiverName: 'Customer Three',
      lineItems: [{ amount_paise: 100000 }]
    });
    expect(b3.invoice_number).toBe('NT-003');

    session2.db.close();
  });

  it('links Monthly Bills to Daily Trips via bill_trip_links without mutating trips and allows multi-bill trip linking', async () => {
    const {
      db,
      repos,
      companyService,
      vehicleService,
      dailyTripService,
      billFoundationService
    } = await setupBillingFoundation();

    const monthlyCo = await companyService.createCompany({
      name: 'ABC Transport',
      company_type: 'MONTHLY',
      address: 'Mumbai'
    });
    await companyService.createCompany({
      name: 'Local Only Co',
      company_type: 'LOCAL'
    });
    const inactiveMonthly = await companyService.createCompany({
      name: 'Inactive Monthly',
      company_type: 'MONTHLY'
    });
    await companyService.setCompanyActive(inactiveMonthly.id, false);

    // Searchable dropdown options should only include active MONTHLY companies formatted "COM-XXX | Name"
    const options = await billFoundationService.getActiveMonthlyCompanyOptions('ABC');
    expect(options).toHaveLength(1);
    expect(options[0].label).toBe('COM-001 | ABC Transport');
    expect((await billFoundationService.getActiveMonthlyCompanyOptions()).length).toBe(1);

    const vehicle = await vehicleService.createVehicle({
      vehicle_type: '14ft',
      vehicle_number: 'MH-04-CC-3333'
    });
    const file = await dailyTripService.createDailyFile({ entryDate: '2026-12-05' });
    const trip = await dailyTripService.addTrip({
      dailyTripFileId: file.id,
      vehicleId: vehicle.id,
      companyId: monthlyCo.id,
      chargesRupees: '4000',
      particulars: 'Bhiwandi to Vapi'
    });

    const originalTripBefore = await repos.trips.getById(trip.id);

    // Link same trip to two Monthly Bills (allowed by policy)
    const mb1 = await billFoundationService.createBillFoundation({
      billType: 'MONTHLY',
      invoiceDate: '2026-12-10',
      companyId: monthlyCo.id,
      linkedTrips: [trip]
    });
    const mb2 = await billFoundationService.createBillFoundation({
      billType: 'MONTHLY',
      invoiceDate: '2026-12-20',
      companyId: monthlyCo.id,
      linkedTrips: [trip]
    });

    const linksForTrip = await repos.billTripLinks.findByTripId(trip.id);
    expect(linksForTrip).toHaveLength(2);
    expect(linksForTrip.map((l) => l.bill_id).sort()).toEqual([mb1.id, mb2.id].sort());

    // Duplicate link for the exact same bill + trip is prevented
    await expect(
      repos.billTripLinks.create({ bill_id: mb1.id, trip_id: trip.id, serial_number: 2 })
    ).rejects.toThrow(ConflictError);

    // Original trip record must remain completely unchanged
    const tripAfter = await repos.trips.getById(trip.id);
    expect(tripAfter).toEqual(originalTripBefore);

    const stats = await billFoundationService.getBillStatistics();
    expect(stats.totalBills).toBe(2);
    expect(stats.monthlyBillsCount).toBe(2);
    expect(stats.localBillsCount).toBe(0);
    expect(stats.latestInvoiceNumber).toBe('NT-0002');

    db.close();
  });

  it('integrates bill folders safely and preserves issued snapshots after Master Data changes', async () => {
    const {
      db,
      businessProfileService,
      billFoundationService,
      folderService
    } = await setupBillingFoundation();

    await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: '[Old Address]',
      bank_name: '[Old Bank]',
      gstin: '27ABCDE1234F1Z5'
    });

    const folderA = await folderService.createFolder('December 2026');
    const folderB = await folderService.createFolder('Important');

    const bill1 = await billFoundationService.createBillFoundation({
      billType: 'LOCAL',
      invoiceDate: '2026-12-05',
      folderId: folderA.id,
      receiverName: 'Receiver A',
      lineItems: [{ amount_paise: 150000 }]
    });
    const bill2 = await billFoundationService.createBillFoundation({
      billType: 'LOCAL',
      invoiceDate: '2026-12-06',
      folderId: null,
      receiverName: 'Receiver B',
      lineItems: [{ amount_paise: 250000 }]
    });

    // Mutate Master Data after bill issue
    await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: '[New Address]',
      bank_name: '[New Bank]'
    });

    // Issued snapshot on bill1 must retain old address & bank
    const loaded1 = await billFoundationService.getBillWithDetails(bill1.id);
    expect(loaded1.bill.issued_snapshot_json.business_profile.address).toBe('[Old Address]');
    expect(loaded1.bill.issued_snapshot_json.business_profile.bank_name).toBe('[Old Bank]');
    expect(loaded1.lineItems).toHaveLength(1);

    // Search across folders and within folder
    expect((await billFoundationService.listBills({ folderId: 'ALL' })).length).toBe(2);
    expect((await billFoundationService.listBills({ folderId: folderA.id })).length).toBe(1);
    expect((await billFoundationService.listBills({ folderId: 'UNFILED' })).length).toBe(1);
    expect((await billFoundationService.listBills({ search: 'Receiver B' })).length).toBe(1);

    // Move bill2 into folderB, then delete folderA -> bill1 moves to Unfiled, not deleted!
    await folderService.moveBillToFolder(bill2.id, folderB.id);
    const deleteRes = await folderService.deleteFolder(folderA.id);
    expect(deleteRes.movedBillsCount).toBe(1);

    const unfiledAfter = await billFoundationService.listBills({ folderId: 'UNFILED' });
    expect(unfiledAfter.map((b) => b.id)).toEqual([bill1.id]);

    db.close();
  });
});
