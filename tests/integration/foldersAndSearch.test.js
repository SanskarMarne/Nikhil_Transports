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
import { createMonthlyBillService } from '../../src/services/billing/monthlyBillService.js';
import { createFolderService } from '../../src/services/folders/folderService.js';
import { ConflictError, NotFoundError } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('Phase 5 — Bill Folders, Safe Delete, Organisation & Cross-Folder Search', () => {
  async function setupPhase5() {
    const dbName = `test_phase5_folders_${generateUUID()}`;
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
    const monthlyBillService = createMonthlyBillService({ repos, billFoundationService, getDb });
    const folderService = createFolderService({ repos, getDb });

    await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: 'Pune',
      mobile_number: '9822001122',
      gstin: '27ABCDE1234F1Z5'
    });

    const vehicle = await vehicleService.createVehicle({
      vehicle_type: 'Truck',
      vehicle_number: 'MH-12-AB-1234'
    });

    return {
      repos,
      companyService,
      dailyTripService,
      billFoundationService,
      localBillService,
      monthlyBillService,
      folderService,
      vehicle
    };
  }

  it('creates, renames, prevents duplicates/Unfiled, organises Local & Monthly Bills, and safely moves bills to Unfiled when a folder is deleted', async () => {
    const ctx = await setupPhase5();

    const localCo = await ctx.companyService.createCompany({
      name: 'Alpha Local Traders',
      gstin: '27AAACA1111A1Z1',
      company_type: 'LOCAL'
    });
    const monthlyCo = await ctx.companyService.createCompany({
      name: 'Beta Monthly Logistics',
      gstin: '27AAACB2222B1Z2',
      company_type: 'MONTHLY'
    });

    const tripFile = await ctx.dailyTripService.createDailyFile({ entryDate: '2026-08-10' });
    await ctx.dailyTripService.addTrip({
      dailyTripFileId: tripFile.id,
      companyId: monthlyCo.id,
      vehicleId: ctx.vehicle.id,
      chargesRupees: '4500',
      particulars: 'Monthly Contract Load'
    });

    // Folder creation & duplicate/reserved checks
    const folderDec = await ctx.folderService.createFolder('August Invoices');
    const folderArchive = await ctx.folderService.createFolder('Priority Accounts');
    await expect(ctx.folderService.createFolder('august invoices')).rejects.toThrow(ConflictError);
    await expect(ctx.folderService.createFolder('Unfiled')).rejects.toThrow(ConflictError);

    // Create Local Bill in folderDec, Monthly Bill in folderArchive, and one Unfiled Local Bill
    const localBill1 = await ctx.localBillService.createLocalBill({
      companyId: localCo.id,
      invoiceDate: '2026-08-15',
      folderId: folderDec.id,
      lineItems: [
        {
          line_date: '2026-08-15',
          particulars: 'Freight A',
          vehicle_type: 'Truck',
          vehicle_number: 'MH-12-AB-1234',
          amount_rupees: '2000'
        }
      ],
      billStatus: 'ISSUED'
    });

    const monthlyBill1 = await ctx.monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      invoiceDate: '2026-08-31',
      startDate: '2026-08-01',
      endDate: '2026-08-31',
      folderId: folderArchive.id,
      billStatus: 'ISSUED'
    });

    const unfiledDraft = await ctx.localBillService.createLocalBill({
      companyId: localCo.id,
      invoiceDate: '2026-08-20',
      folderId: null,
      lineItems: [
        {
          line_date: '2026-08-20',
          particulars: 'Draft Freight',
          vehicle_type: 'Truck',
          vehicle_number: 'MH-12-AB-1234',
          amount_rupees: '1000'
        }
      ],
      billStatus: 'DRAFT'
    });

    // Counts reflect folders & Unfiled broken down by Local/Monthly
    let summary = await ctx.folderService.listFoldersWithCounts();
    expect(summary.totalBillsCount).toBe(3);
    expect(summary.totalLocalCount).toBe(2);
    expect(summary.totalMonthlyCount).toBe(1);
    expect(summary.unfiledCount).toBe(1);
    expect(summary.unfiledLocalCount).toBe(1);

    // Rename folder safely & verify bills preserve snapshot/invoice number while showing updated folder name
    const renamed = await ctx.folderService.renameFolder(folderDec.id, 'Aug 2026 Dispatch');
    expect(renamed.name).toBe('Aug 2026 Dispatch');
    await expect(ctx.folderService.renameFolder(folderDec.id, 'Priority Accounts')).rejects.toThrow(
      ConflictError
    );
    await expect(ctx.folderService.renameFolder('missing-id', 'Test')).rejects.toThrow(NotFoundError);

    const billsInRenamed = await ctx.billFoundationService.listBills({ folderId: folderDec.id });
    expect(billsInRenamed).toHaveLength(1);
    expect(billsInRenamed[0].folder_name).toBe('Aug 2026 Dispatch');
    expect(billsInRenamed[0].invoice_number).toBe(localBill1.invoice_number);

    // Bulk move Monthly Bill + Unfiled Draft into renamed folder without modifying snapshots
    const originalMonthlySnap = monthlyBill1.issued_snapshot_json;
    const bulkRes = await ctx.folderService.moveBillsToFolder(
      [monthlyBill1.id, unfiledDraft.id],
      folderDec.id
    );
    expect(bulkRes.movedCount).toBe(2);

    const movedMonthly = await ctx.repos.bills.getById(monthlyBill1.id);
    expect(movedMonthly.folder_id).toBe(folderDec.id);
    expect(movedMonthly.invoice_number).toBe(monthlyBill1.invoice_number);
    expect(movedMonthly.issued_snapshot_json).toEqual(originalMonthlySnap);

    summary = await ctx.folderService.listFoldersWithCounts();
    const renamedStats = summary.folders.find((f) => f.id === folderDec.id);
    expect(renamedStats.bill_count).toBe(3);
    expect(renamedStats.local_count).toBe(2);
    expect(renamedStats.monthly_count).toBe(1);
    expect(summary.unfiledCount).toBe(0);

    // Delete folder safely: all 3 bills relocate to Unfiled, zero bills deleted
    const delRes = await ctx.folderService.deleteFolder(folderDec.id);
    expect(delRes.movedBillsCount).toBe(3);

    const postDeleteSummary = await ctx.folderService.listFoldersWithCounts();
    expect(postDeleteSummary.folders.some((f) => f.id === folderDec.id)).toBe(false);
    expect(postDeleteSummary.totalBillsCount).toBe(3);
    expect(postDeleteSummary.unfiledCount).toBe(3);
    expect(postDeleteSummary.unfiledLocalCount).toBe(2);
    expect(postDeleteSummary.unfiledMonthlyCount).toBe(1);

    const unfiledBills = await ctx.billFoundationService.listBills({ folderId: 'UNFILED' });
    expect(unfiledBills.map((b) => b.id).sort()).toEqual(
      [localBill1.id, monthlyBill1.id, unfiledDraft.id].sort()
    );
  });

  it('searches and filters across all folders by invoice number, company, GSTIN, bill type, status, folder name, and date range', async () => {
    const ctx = await setupPhase5();

    const coA = await ctx.companyService.createCompany({
      name: 'Sunrise Cement Works',
      gstin: '27SUNRS1111A1Z1',
      company_type: 'LOCAL'
    });
    const coB = await ctx.companyService.createCompany({
      name: 'Orion Auto Monthly',
      gstin: '27ORION2222B1Z2',
      company_type: 'MONTHLY'
    });

    const f1 = await ctx.dailyTripService.createDailyFile({ entryDate: '2026-09-05' });
    await ctx.dailyTripService.addTrip({
      dailyTripFileId: f1.id,
      companyId: coB.id,
      vehicleId: ctx.vehicle.id,
      chargesRupees: '8000',
      particulars: 'September Freight'
    });

    const northFolder = await ctx.folderService.createFolder('North Zone');
    const southFolder = await ctx.folderService.createFolder('South Zone');

    const billLocalNorth = await ctx.localBillService.createLocalBill({
      companyId: coA.id,
      invoiceDate: '2026-09-02',
      folderId: northFolder.id,
      lineItems: [
        {
          line_date: '2026-09-02',
          particulars: 'Clinker',
          vehicle_type: 'Truck',
          vehicle_number: 'MH-12-AB-1234',
          amount_rupees: '3000'
        }
      ],
      billStatus: 'ISSUED'
    });

    const billMonthlySouth = await ctx.monthlyBillService.createMonthlyBill({
      companyId: coB.id,
      invoiceDate: '2026-09-30',
      startDate: '2026-09-01',
      endDate: '2026-09-30',
      folderId: southFolder.id,
      billStatus: 'DRAFT'
    });

    // Search across ALL folders by invoice number
    const byInv = await ctx.billFoundationService.listBills({ search: billLocalNorth.invoice_number });
    expect(byInv.map((b) => b.id)).toEqual([billLocalNorth.id]);

    // Search across ALL folders by company name & GSTIN
    const byCompanyName = await ctx.billFoundationService.listBills({ search: 'Orion Auto' });
    expect(byCompanyName.map((b) => b.id)).toEqual([billMonthlySouth.id]);

    const byGstin = await ctx.billFoundationService.listBills({ search: '27SUNRS' });
    expect(byGstin.map((b) => b.id)).toEqual([billLocalNorth.id]);

    // Search by folder name across ALL folders
    const byFolderName = await ctx.billFoundationService.listBills({ search: 'South Zone' });
    expect(byFolderName.map((b) => b.id)).toEqual([billMonthlySouth.id]);

    // Search by Indian display date DD/MM/YYYY
    const byDisplayDate = await ctx.billFoundationService.listBills({ search: '30/09/2026' });
    expect(byDisplayDate.map((b) => b.id)).toEqual([billMonthlySouth.id]);

    // Filter by billType, billStatus, companyId, and date range
    expect(
      (await ctx.billFoundationService.listBills({ billType: 'MONTHLY' })).map((b) => b.id)
    ).toEqual([billMonthlySouth.id]);
    expect(
      (await ctx.billFoundationService.listBills({ billStatus: 'ISSUED' })).map((b) => b.id)
    ).toEqual([billLocalNorth.id]);
    expect(
      (await ctx.billFoundationService.listBills({ companyId: coA.id })).map((b) => b.id)
    ).toEqual([billLocalNorth.id]);
    expect(
      (
        await ctx.billFoundationService.listBills({
          startDate: '2026-09-10',
          endDate: '2026-09-30'
        })
      ).map((b) => b.id)
    ).toEqual([billMonthlySouth.id]);

    // Move bill from South Zone -> Unfiled and verify cross-folder search reflects immediately
    await ctx.folderService.moveBillToFolder(billMonthlySouth.id, null);
    const afterMoveUnfiled = await ctx.billFoundationService.listBills({ folderId: 'UNFILED' });
    expect(afterMoveUnfiled.map((b) => b.id)).toEqual([billMonthlySouth.id]);
    expect(afterMoveUnfiled[0].folder_name).toBe('Unfiled');
  });
});
