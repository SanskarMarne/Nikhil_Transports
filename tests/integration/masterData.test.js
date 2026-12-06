import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openAppDatabase } from '../../src/database/db.js';
import { createRepositories } from '../../src/repositories/index.js';
import { createAssetService } from '../../src/services/assets/assetService.js';
import { createBusinessProfileService } from '../../src/services/master/businessProfileService.js';
import { createCompanyService } from '../../src/services/master/companyService.js';
import { createVehicleService } from '../../src/services/master/vehicleService.js';
import { ConflictError, ValidationError } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('Phase 2 — Master Data services, persistence & historical preservation', () => {
  async function setupMasterServices(existingDbName = null) {
    const dbName = existingDbName || `test_master_${generateUUID()}`;
    const db = await openAppDatabase({ dbName, version: 1 });
    const getDb = async () => db;
    const repos = createRepositories({ getDb });
    const assetService = createAssetService({ repos, getDb });
    const businessProfileService = createBusinessProfileService({ repos, assetService, getDb });
    const companyService = createCompanyService({ repos });
    const vehicleService = createVehicleService({ repos });
    return {
      dbName,
      db,
      repos,
      assetService,
      businessProfileService,
      companyService,
      vehicleService
    };
  }

  it('creates, edits, validates, and reports completion for structured business profile & settings', async () => {
    const { db, businessProfileService } = await setupMasterServices();

    const initial = await businessProfileService.getProfile();
    expect(initial.business_name).toBe('');
    expect(businessProfileService.getProfileCompletionStatus(initial).completedCount).toBe(0);

    const saved = await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      mobile_number: '+91 90000 00000',
      contact_details: '[Placeholder Contact]',
      address: '[Placeholder Address]',
      gstin: '27ABCDE1234F1Z5',
      bank_name: '[Placeholder Bank]',
      account_holder_name: 'Nikhil Transports',
      account_number: '123456789012',
      ifsc_code: 'SBIN0001234',
      gpay_upi_number: '[Placeholder UPI]',
      other_payment_details: 'NEFT / IMPS'
    });
    expect(saved.business_name).toBe('Nikhil Transports');
    expect(saved.gstin).toBe('27ABCDE1234F1Z5');
    expect(saved.ifsc_code).toBe('SBIN0001234');
    expect(saved.bank_details).toContain('SBIN0001234');

    // Update profile fields
    const updated = await businessProfileService.saveProfile({
      ...saved,
      bank_name: '[Updated Placeholder Bank]',
      ifsc_code: 'hdfc0000123'
    });
    expect(updated.bank_name).toBe('[Updated Placeholder Bank]');
    expect(updated.ifsc_code).toBe('HDFC0000123');

    // Validation checks: GSTIN, IFSC, mobile, required name
    await expect(
      businessProfileService.saveProfile({ business_name: '', address: 'X' })
    ).rejects.toThrow(ValidationError);

    await expect(
      businessProfileService.saveProfile({ business_name: 'Nikhil Transports', gstin: 'INVALID123' })
    ).rejects.toThrow(ValidationError);

    await expect(
      businessProfileService.saveProfile({ business_name: 'Nikhil Transports', ifsc_code: 'BADIFSC' })
    ).rejects.toThrow(ValidationError);

    await expect(
      businessProfileService.saveProfile({ business_name: 'Nikhil Transports', mobile_number: 'abc' })
    ).rejects.toThrow(ValidationError);

    await businessProfileService.saveOperationalSettings({
      prefix: 'NT-PC-',
      nextNumber: 12,
      padLength: 4,
      includeStampByDefault: false
    });

    const ops = await businessProfileService.getOperationalSettings();
    expect(ops.invoiceSequence).toEqual({ prefix: 'NT-PC-', nextNumber: 12, padLength: 4 });
    expect(ops.printSettings.includeStampByDefault).toBe(false);
    expect(ops.deviceId).toBeTruthy();

    db.close();
  });

  it('uploads, replaces, and removes logo & combined PNG stamp/signature while preserving historical asset blobs', async () => {
    const { db, repos, businessProfileService } = await setupMasterServices();
    const pngHeader = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    const pngV2 = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 8, 7]);

    const logo1 = await businessProfileService.uploadLogo({
      fileName: 'logo-v1.png',
      mimeType: 'image/png',
      bytes: pngHeader
    });
    expect(logo1.checksum_sha256).toMatch(/^[0-9a-f]{64}$/);

    const logo2 = await businessProfileService.uploadLogo({
      fileName: 'logo-v2.png',
      mimeType: 'image/png',
      bytes: pngV2
    });

    const profile = await businessProfileService.getProfile();
    expect(profile.logo_asset_id).toBe(logo2.id);

    // Previous asset metadata is soft-deleted, but its binary blob remains intact for historical cutoff backups/bills.
    expect(await repos.assets.getById(logo1.id)).toBeNull();
    expect(await repos.assets.getAssetBlob(logo1.id)).toBeTruthy();

    await expect(
      businessProfileService.uploadStampSignature({
        fileName: 'stamp.jpg',
        mimeType: 'image/jpeg',
        bytes: pngHeader
      })
    ).rejects.toThrow(ValidationError);

    const stamp = await businessProfileService.uploadStampSignature({
      fileName: 'stamp-sig.png',
      mimeType: 'image/png',
      bytes: pngHeader
    });
    expect(
      businessProfileService.getProfileCompletionStatus(
        await businessProfileService.saveProfile({
          business_name: 'Nikhil Transports',
          mobile_number: '9999999999',
          address: '[Placeholder Address]',
          bank_name: '[Placeholder Bank]',
          account_number: '123456',
          ifsc_code: 'SBIN0001234'
        })
      ).isComplete
    ).toBe(true);
    expect((await businessProfileService.getProfile()).proprietor_stamp_signature_asset_id).toBe(
      stamp.id
    );

    await businessProfileService.removeLogo();
    await businessProfileService.removeStampSignature();
    const afterRemove = await businessProfileService.getProfile();
    expect(afterRemove.logo_asset_id).toBeNull();
    expect(afterRemove.proprietor_stamp_signature_asset_id).toBeNull();

    db.close();
  });

  it('auto-generates unique Company IDs (COM-001, COM-002), prevents duplicates, and preserves historical snapshots', async () => {
    const { db, repos, companyService, businessProfileService } = await setupMasterServices();

    expect(await companyService.generateNextCompanyCode()).toBe('COM-001');
    const co1 = await companyService.createCompany({
      name: 'Apex Traders',
      company_type: 'LOCAL',
      contact_person: 'Ramesh',
      mobile: '0000000000'
    });
    expect(co1.company_code).toBe('COM-001');

    expect(await companyService.generateNextCompanyCode()).toBe('COM-002');
    const co2 = await companyService.createCompany({
      name: 'Bharat Steel',
      company_type: 'MONTHLY'
    });
    expect(co2.company_code).toBe('COM-002');

    await expect(
      companyService.createCompany({
        company_code: 'COM-001',
        name: 'Duplicate',
        company_type: 'LOCAL'
      })
    ).rejects.toThrow(ConflictError);

    await expect(
      companyService.updateCompany(co1.id, {
        company_code: 'COM-999',
        name: 'Apex Traders',
        company_type: 'LOCAL'
      })
    ).rejects.toThrow(ConflictError);

    // Simulate issued bill snapshot and trip snapshot before editing profile/company.
    const savedProfile = await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: '[Old Address]'
    });
    const issuedBill = await repos.bills.create({
      bill_type: 'LOCAL',
      invoice_number: 'NT-0001',
      invoice_date: '2026-12-05',
      previous_balance_paise: 0,
      current_bill_amount_paise: 300000,
      total_amount_paise: 300000,
      issued_snapshot_json: { business_name: savedProfile.business_name, address: savedProfile.address }
    });
    const tripSnapshot = await repos.trips.create({
      daily_trip_file_id: generateUUID(),
      entry_date: '2026-12-05',
      serial_number: 1,
      vehicle_id: generateUUID(),
      vehicle_type_snapshot: 'Tempo',
      vehicle_number_snapshot: 'MH-04-XX-0001',
      company_id: co2.id,
      company_code_snapshot: co2.company_code,
      company_name_snapshot: co2.name,
      company_type_snapshot: co2.company_type,
      charges_paise: 300000,
      payment_state: 'NOT_APPLICABLE'
    });

    await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: '[New Address]'
    });
    await companyService.updateCompany(co2.id, {
      name: 'Bharat Steel Industries',
      company_type: 'MONTHLY'
    });

    expect((await repos.bills.getById(issuedBill.id)).issued_snapshot_json.address).toBe(
      '[Old Address]'
    );
    expect((await repos.trips.getById(tripSnapshot.id)).company_name_snapshot).toBe('Bharat Steel');

    await companyService.setCompanyActive(co1.id, false);
    const activeOnly = await companyService.listCompanies({ status: 'ACTIVE' });
    expect(activeOnly.map((c) => c.company_code)).toEqual(['COM-002']);

    db.close();
  });

  it('creates, edits, searches, deactivates vehicles and persists all master data across simulated app restart', async () => {
    const firstSession = await setupMasterServices();
    const { dbName } = firstSession;

    await firstSession.businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      gstin: '27ABCDE1234F1Z5',
      bank_name: '[Placeholder Bank]'
    });
    await firstSession.companyService.createCompany({
      name: 'Persistent Co',
      company_type: 'LOCAL'
    });
    const veh = await firstSession.vehicleService.createVehicle({
      vehicle_type: '14ft Container',
      vehicle_number: 'mh-04 ab 1234'
    });
    expect(veh.vehicle_number).toBe('MH-04 AB 1234');

    await expect(
      firstSession.vehicleService.createVehicle({
        vehicle_type: 'Tempo',
        vehicle_number: 'MH04AB1234'
      })
    ).rejects.toThrow(ConflictError);

    await firstSession.vehicleService.updateVehicle(veh.id, {
      vehicle_type: '17ft Truck',
      vehicle_number: 'MH-04-AB-1234'
    });
    await firstSession.vehicleService.setVehicleActive(veh.id, false);
    firstSession.db.close();

    // Re-open the exact same IndexedDB database (simulating app relaunch / offline restart).
    const restarted = await setupMasterServices(dbName);
    const reloadedProfile = await restarted.businessProfileService.getProfile();
    const reloadedCompanies = await restarted.companyService.listCompanies({ status: 'ALL' });
    const reloadedVehicles = await restarted.vehicleService.listVehicles({
      search: 'MH04',
      status: 'INACTIVE'
    });

    expect(reloadedProfile.gstin).toBe('27ABCDE1234F1Z5');
    expect(reloadedProfile.bank_name).toBe('[Placeholder Bank]');
    expect(reloadedCompanies).toHaveLength(1);
    expect(reloadedCompanies[0].company_code).toBe('COM-001');
    expect(reloadedVehicles).toHaveLength(1);
    expect(reloadedVehicles[0].vehicle_type).toBe('17ft Truck');

    restarted.db.close();
  });
});
