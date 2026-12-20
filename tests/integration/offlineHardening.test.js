import fs from 'node:fs';
import path from 'node:path';
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { checkDatabaseHealth, closeAppDatabase, openAppDatabase } from '../../src/database/db.js';
import { DB_VERSION, STORES } from '../../src/database/schema.js';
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
import { createBillPdfService } from '../../src/services/pdf/billPdfService.js';
import { checkForAppUpdate } from '../../src/services/pwa/swRegister.js';
import { getUserFriendlyErrorMessage } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

const REAL_PNG = new Uint8Array(
  fs.readFileSync(path.resolve(process.cwd(), 'assets/icons/icon-192.png'))
);

describe('Phase 6 — Offline Hardening, IndexedDB Persistence & Error Recovery', () => {
  function wireServices(getDb) {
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
    const billPdfService = createBillPdfService({ repos, billFoundationService });

    return {
      repos,
      assetService,
      businessProfileService,
      companyService,
      vehicleService,
      dailyTripService,
      invoiceNumberService,
      billFoundationService,
      localBillService,
      monthlyBillService,
      folderService,
      billPdfService
    };
  }

  it('persists all business records across IndexedDB restart and verifies full end-to-end offline workflow', async () => {
    const dbName = `test_phase6_restart_${generateUUID()}`;

    // Session 1: setup profile, assets, companies, vehicles, trips, folders, Local + Monthly bills
    let db = await openAppDatabase({ dbName, version: DB_VERSION });
    let s = wireServices(async () => db);

    const health1 = await checkDatabaseHealth(db);
    expect(health1.healthy).toBe(true);
    expect(health1.expectedStoreCount).toBe(Object.keys(STORES).length);
    expect(health1.missingStores).toEqual([]);
    expect(health1.unreadableStores).toEqual([]);

    await s.businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      mobile_number: '9822001122',
      address: 'Pune',
      gstin: '27ABCDE1234F1Z5',
      bank_name: 'SBI',
      account_number: '11223344',
      ifsc_code: 'SBIN0001234'
    });
    const oldLogo = await s.businessProfileService.uploadLogo({
      fileName: 'logo-v1.png',
      mimeType: 'image/png',
      bytes: REAL_PNG
    });
    const oldStamp = await s.businessProfileService.uploadStampSignature({
      fileName: 'stamp-v1.png',
      mimeType: 'image/png',
      bytes: REAL_PNG
    });

    const localCo = await s.companyService.createCompany({
      name: 'Offline Local Traders',
      company_type: 'LOCAL'
    });
    const monthlyCo = await s.companyService.createCompany({
      name: 'Offline Monthly Steel',
      company_type: 'MONTHLY'
    });
    const veh = await s.vehicleService.createVehicle({
      vehicle_type: 'Truck',
      vehicle_number: 'MH-12-XY-9999'
    });

    const folder = await s.folderService.createFolder('Offline Archive');
    const localBill = await s.localBillService.createLocalBill({
      companyId: localCo.id,
      invoiceDate: '2026-10-05',
      folderId: folder.id,
      lineItems: [
        {
          line_date: '2026-10-04',
          particulars: 'Offline Freight 1',
          vehicle_type: veh.vehicle_type,
          vehicle_number: veh.vehicle_number,
          amount_rupees: '4200'
        }
      ],
      includeProprietorStamp: true,
      billStatus: 'ISSUED'
    });

    const dayFile = await s.dailyTripService.createDailyFile({ entryDate: '2026-10-12' });
    await s.dailyTripService.addTrip({
      dailyTripFileId: dayFile.id,
      companyId: monthlyCo.id,
      vehicleId: veh.id,
      chargesRupees: '7500',
      particulars: 'Offline Monthly Run'
    });
    const monthlyBill = await s.monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      invoiceDate: '2026-10-31',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      folderId: folder.id,
      includeProprietorStamp: true,
      billStatus: 'ISSUED'
    });

    // Replace logo/stamp so oldLogo & oldStamp become soft-deleted historical assets
    await s.businessProfileService.removeLogo();
    await s.businessProfileService.removeStampSignature();

    // Simulate app close / browser restart
    db.close();
    await closeAppDatabase();

    // Session 2: reopen fresh IndexedDB connection cleanly
    db = await openAppDatabase({ dbName, version: DB_VERSION });
    s = wireServices(async () => db);

    const billsAfterRestart = await s.billFoundationService.listBills({ search: 'Offline' });
    expect(billsAfterRestart).toHaveLength(2);
    expect(billsAfterRestart.map((b) => b.invoice_number).sort()).toEqual(
      [localBill.invoice_number, monthlyBill.invoice_number].sort()
    );

    // Edit Local Bill offline after restart -> creates Rev #1 while preserving original snapshot
    const revised = await s.localBillService.updateLocalBill(localBill.id, {
      companyId: localCo.id,
      invoiceDate: '2026-10-05',
      folderId: folder.id,
      previousBalanceRupees: '500',
      lineItems: [
        {
          line_date: '2026-10-04',
          particulars: 'Offline Freight 1 Updated',
          vehicle_type: veh.vehicle_type,
          vehicle_number: veh.vehicle_number,
          amount_rupees: '4800'
        }
      ],
      correctionReason: 'Weight adjustment offline',
      includeProprietorStamp: true,
      billStatus: 'ISSUED'
    });
    expect(revised.revision_number).toBe(1);
    expect(revised.invoice_number).toBe(localBill.invoice_number);

    // Historical soft-deleted logo & stamp remain readable for issued bill preview & PDF generation
    const historicalLogoMeta = await s.assetService.getAssetMetadata(oldLogo.id, {
      includeDeleted: true
    });
    expect(historicalLogoMeta.id).toBe(oldLogo.id);

    const localPdf = await s.billPdfService.generateBillPdf(localBill.id);
    const monthlyPdf = await s.billPdfService.generateBillPdf(monthlyBill.id);
    expect(localPdf.pageCount).toBe(1);
    expect(monthlyPdf.pageCount).toBeGreaterThanOrEqual(2);
    expect(oldStamp.id).toBeTruthy();

    db.close();
  });

  it('recovers gracefully from missing/corrupted image blobs without crashing PDF generation and preserves all bills', async () => {
    const dbName = `test_phase6_corrupt_asset_${generateUUID()}`;
    const db = await openAppDatabase({ dbName, version: DB_VERSION });
    const s = wireServices(async () => db);

    await s.businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: 'Pune'
    });
    const logo = await s.businessProfileService.uploadLogo({
      fileName: 'corrupt-test.png',
      mimeType: 'image/png',
      bytes: REAL_PNG
    });
    const co = await s.companyService.createCompany({
      name: 'Resilience Test Co',
      company_type: 'LOCAL'
    });
    const bill = await s.localBillService.createLocalBill({
      companyId: co.id,
      invoiceDate: '2026-10-15',
      lineItems: [
        {
          line_date: '2026-10-15',
          particulars: 'Safe Shipment',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '2500'
        }
      ],
      billStatus: 'ISSUED'
    });

    // Simulate corrupted binary bytes inside asset_blobs
    await db.put(STORES.ASSET_BLOBS, {
      asset_id: logo.id,
      data: new Uint8Array([0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]),
      created_at: new Date().toISOString()
    });

    // HTML asset lookup returns null cleanly instead of throwing
    expect(await s.assetService.getAssetDataUrl(logo.id)).toBeNull();

    // PDF generation still succeeds cleanly without crashing on corrupted image bytes
    const pdf = await s.billPdfService.generateBillPdf(bill.id);
    expect(pdf.pageCount).toBe(1);
    expect(pdf.bytes.byteLength).toBeGreaterThan(2000);

    // Simulate completely missing blob record
    await db.delete(STORES.ASSET_BLOBS, logo.id);
    expect(await s.assetService.getAssetDataUrl(logo.id)).toBeNull();
    const pdfWithoutBlob = await s.billPdfService.generateBillPdf(bill.id);
    expect(pdfWithoutBlob.pageCount).toBe(1);

    // Corrupted/closed DB error message handling & offline update check
    expect(getUserFriendlyErrorMessage({ name: 'QuotaExceededError' })).toContain('storage quota');
    expect(getUserFriendlyErrorMessage({ name: 'VersionError' })).toContain('local database');
    expect(getUserFriendlyErrorMessage({ name: 'InvalidStateError' })).toContain('interrupted');
    expect(getUserFriendlyErrorMessage({ name: 'UnknownError' })).toContain('IndexedDB');

    const updateRes = await checkForAppUpdate();
    expect(updateRes.updated).toBe(false);

    db.close();
  });
});
