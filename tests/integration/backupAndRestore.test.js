import fs from 'node:fs';
import path from 'node:path';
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
import {
  BACKUP_TYPES,
  buildBackupFilename,
  getScheduleRuleForMonth
} from '../../src/services/backup/backupScheduleService.js';
import { createBackupService } from '../../src/services/backup/backupService.js';
import { ValidationError } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

const SAMPLE_PNG = new Uint8Array(
  fs.readFileSync(path.resolve(process.cwd(), 'assets/icons/icon-192.png'))
);

describe('Phase 7 — Offline Backup, Schedule Rules, Password Protection & Atomic Restore', () => {
  async function setupEnv(dbName = `test_phase7_backup_${generateUUID()}`) {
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
    const backupService = createBackupService({ repos, getDb });

    return {
      db,
      repos,
      assetService,
      businessProfileService,
      companyService,
      vehicleService,
      dailyTripService,
      invoiceNumberService,
      billFoundationService,
      localBillService,
      folderService,
      backupService
    };
  }

  it('enforces exact Jan, Mar/Jun/Sep Full and other-month Incremental schedule rules, missed catchup, and duplicate prevention', async () => {
    expect(getScheduleRuleForMonth(2026, 1).backupType).toBe(BACKUP_TYPES.FULL_ANNUAL_JAN);
    expect(getScheduleRuleForMonth(2026, 1).scopeStart).toBe('2025-01-01');
    expect(getScheduleRuleForMonth(2026, 1).scopeEnd).toBe('2026-01-31');

    for (const m of [3, 6, 9]) {
      const rule = getScheduleRuleForMonth(2026, m);
      expect(rule.backupType).toBe(BACKUP_TYPES.FULL_CONSOLIDATED);
      expect(rule.scopeStart).toBe('2026-01-01');
    }
    for (const m of [2, 4, 5, 7, 8, 10, 11, 12]) {
      expect(getScheduleRuleForMonth(2026, m).backupType).toBe(BACKUP_TYPES.INCREMENTAL);
    }

    expect(buildBackupFilename(BACKUP_TYPES.FULL_ANNUAL_JAN, '2026-01-31')).toContain('2026-01-31');

    const ctx = await setupEnv();
    await ctx.businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      address: 'Pune'
    });
    const co = await ctx.companyService.createCompany({
      name: 'Schedule Test Co',
      company_type: 'LOCAL'
    });

    // Bill created in Dec 2025 -> triggers anchor date in Dec 2025
    await ctx.localBillService.createLocalBill({
      companyId: co.id,
      invoiceDate: '2025-12-10',
      lineItems: [
        {
          line_date: '2025-12-10',
          particulars: 'Prev Year Freight',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '1500'
        }
      ],
      billStatus: 'ISSUED'
    });

    // Manual backup on 2026-03-31 must NOT interfere with automatic month-end schedule
    const manualRes = await ctx.backupService.createManualBackup({ todayDate: '2026-03-31' });
    expect(manualRes.historyEntry.backup_type).toBe(BACKUP_TYPES.MANUAL_FULL);
    expect(manualRes.filename).toContain('2026-03-31');

    // Open app on 2026-03-31 -> auto-runs Dec 2025 (missed), Jan 2026 (Annual Full), Feb 2026 (Incremental), Mar 2026 (Quarterly Full)
    const run1 = await ctx.backupService.checkAndRunScheduledBackups({ todayDate: '2026-03-31' });
    expect(run1.createdCount).toBe(4);
    expect(run1.createdBackups.map((b) => [b.scheduled_backup_date, b.backup_type, b.trigger])).toEqual([
      ['2025-12-31', BACKUP_TYPES.INCREMENTAL, 'AUTO_MISSED'],
      ['2026-01-31', BACKUP_TYPES.FULL_ANNUAL_JAN, 'AUTO_MISSED'],
      ['2026-02-28', BACKUP_TYPES.INCREMENTAL, 'AUTO_MISSED'],
      ['2026-03-31', BACKUP_TYPES.FULL_CONSOLIDATED, 'AUTO_SCHEDULED']
    ]);

    // Verify January Full archive contains previous year 2025 bill
    const janArchive = await ctx.backupService.downloadArchivedBackup(run1.createdBackups[1].id);
    const janPkg = JSON.parse(new TextDecoder().decode(janArchive.bytes));
    expect(janPkg.stores.bills).toHaveLength(1);

    // Duplicate prevention: re-checking on same or concurrent calls creates 0 duplicates
    const [dup1, dup2] = await Promise.all([
      ctx.backupService.checkAndRunScheduledBackups({ todayDate: '2026-03-31' }),
      ctx.backupService.checkAndRunScheduledBackups({ todayDate: '2026-03-31' })
    ]);
    expect(dup1.createdCount).toBe(0);
    expect(dup2.createdCount).toBe(0);

    // Old backups are never auto-deleted
    const summary = await ctx.backupService.getDashboardSummary('2026-03-31');
    expect(summary.history.length).toBe(5); // 1 manual + 4 auto
  });

  it('protects backup operations with PBKDF2 password (no plaintext stored) and rejects wrong/corrupted files cleanly', async () => {
    const ctx = await setupEnv();
    await ctx.businessProfileService.saveProfile({ business_name: 'Nikhil Transports' });
    await ctx.backupService.setBackupPassword('Secret#2026');

    const co = await ctx.companyService.createCompany({
      name: 'Guarded Traders',
      company_type: 'LOCAL'
    });
    const bill = await ctx.localBillService.createLocalBill({
      companyId: co.id,
      invoiceDate: '2026-04-10',
      lineItems: [
        {
          line_date: '2026-04-10',
          particulars: 'Protected Freight',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '3000'
        }
      ],
      billStatus: 'ISSUED'
    });

    // Wrong password rejected for manual backup
    await expect(ctx.backupService.createManualBackup({ password: 'Wrong' })).rejects.toThrow(
      ValidationError
    );

    const okBackup = await ctx.backupService.createManualBackup({
      password: 'Secret#2026',
      todayDate: '2026-04-10'
    });
    const jsonText = new TextDecoder().decode(okBackup.bytes);

    // Contents remain unencrypted JSON and plaintext password is NEVER stored in metadata or settings
    expect(jsonText).toContain('Guarded Traders');
    expect(jsonText).not.toContain('Secret#2026');
    const pwSetting = await ctx.repos.settings.getSetting('backup_password_config');
    expect(JSON.stringify(pwSetting)).not.toContain('Secret#2026');

    // Corrupted / invalid / wrong-password restore validation leaves existing data untouched
    await expect(ctx.backupService.restoreBackup('not-valid-json', { password: 'Secret#2026' })).rejects.toThrow(
      ValidationError
    );
    await expect(ctx.backupService.restoreBackup(jsonText, { password: 'Wrong' })).rejects.toThrow(
      ValidationError
    );

    const tamperedPkg = JSON.parse(jsonText);
    tamperedPkg.stores.bills[0].total_amount_paise = 9999999;
    await expect(
      ctx.backupService.restoreBackup(JSON.stringify(tamperedPkg), { password: 'Secret#2026' })
    ).rejects.toThrow(/integrity check/i);

    const existingBills = await ctx.repos.bills.getAll();
    expect(existingBills).toHaveLength(1);
    expect(existingBills[0].id).toBe(bill.id);
    expect(existingBills[0].total_amount_paise).toBe(300000);
  });

  it('restores full & incremental backups across devices (empty DB and overwrite + safety backup) preserving blobs & data integrity', async () => {
    const source = await setupEnv(`test_phase7_src_${generateUUID()}`);
    const targetEmpty = await setupEnv(`test_phase7_target_${generateUUID()}`);

    const sourceDeviceId = await source.repos.settings.getSetting('device_id');
    const targetDeviceId = await targetEmpty.repos.settings.getSetting('device_id');
    expect(sourceDeviceId).not.toBe(targetDeviceId);

    await source.businessProfileService.saveProfile({
      business_name: 'Nikhil Transports CrossDevice',
      gstin: '27ABCDE1234F1Z5'
    });
    const logo = await source.businessProfileService.uploadLogo({
      fileName: 'logo.png',
      mimeType: 'image/png',
      bytes: SAMPLE_PNG
    });
    const co = await source.companyService.createCompany({
      name: 'CrossDevice Client',
      company_type: 'LOCAL'
    });
    const folder = await source.folderService.createFolder('April 2026');
    const bill1 = await source.localBillService.createLocalBill({
      companyId: co.id,
      invoiceDate: '2026-03-20',
      folderId: folder.id,
      lineItems: [
        {
          line_date: '2026-03-20',
          particulars: 'Quarter Full Freight',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '5000'
        }
      ],
      billStatus: 'ISSUED'
    });

    await source.backupService.setBackupPassword('CrossPass!1');
    const fullExport = await source.backupService.createManualBackup({
      password: 'CrossPass!1',
      todayDate: '2026-03-31'
    });

    // Cross-device restore onto blank target DB (target does not have password configured yet, checks embedded verifier)
    const restoreRes = await targetEmpty.backupService.restoreBackup(fullExport.bytes, {
      password: 'CrossPass!1',
      createSafetyBackup: true,
      todayDate: '2026-04-01'
    });
    expect(restoreRes.restoredRecordsCount).toBeGreaterThanOrEqual(5);
    expect(restoreRes.safetyBackup).toBeTruthy();

    // Verify target device preserved its own device_id while restoring all business records + binary PNG blob
    expect(await targetEmpty.repos.settings.getSetting('device_id')).toBe(targetDeviceId);
    const restoredBill = await targetEmpty.repos.bills.getById(bill1.id);
    expect(restoredBill.invoice_number).toBe(bill1.invoice_number);
    const restoredBlob = await targetEmpty.repos.assets.getAssetBlob(logo.id);
    expect(restoredBlob.data).toEqual(SAMPLE_PNG);

    // Next bill issued on restored target continues invoice sequence cleanly (NT-0002)
    const seqAfter = await targetEmpty.invoiceNumberService.previewNextInvoiceNumber();
    expect(seqAfter).toBe('NT-0002');

    // Incremental backup on source after creating bill2 -> apply incrementally on target
    await source.backupService.checkAndRunScheduledBackups({ todayDate: '2026-03-31' });
    const bill2 = await source.localBillService.createLocalBill({
      companyId: co.id,
      invoiceDate: '2026-04-12',
      folderId: folder.id,
      lineItems: [
        {
          line_date: '2026-04-12',
          particulars: 'April Incremental Freight',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '2500'
        }
      ],
      billStatus: 'ISSUED'
    });
    const incRun = await source.backupService.checkAndRunScheduledBackups({ todayDate: '2026-04-30' });
    expect(incRun.createdCount).toBe(1);
    expect(incRun.createdBackups[0].backup_type).toBe(BACKUP_TYPES.INCREMENTAL);

    const incDownload = await source.backupService.downloadArchivedBackup(
      incRun.createdBackups[0].id,
      { password: 'CrossPass!1' }
    );
    await targetEmpty.backupService.restoreBackup(incDownload.bytes, {
      password: 'CrossPass!1',
      createSafetyBackup: true,
      todayDate: '2026-05-01'
    });

    // Both bill1 and bill2 exist after restoring Full + Incremental chain
    const allRestoredBills = await targetEmpty.repos.bills.getAll();
    expect(allRestoredBills.map((b) => b.id).sort()).toEqual([bill1.id, bill2.id].sort());
  });

  it('chains Full + multiple sequential Incrementals (including soft-deletes & manual backup non-interference), handles password changes for older backups, and rolls back atomically on failure', async () => {
    const src = await setupEnv(`test_phase7_chain_src_${generateUUID()}`);
    const dst = await setupEnv(`test_phase7_chain_dst_${generateUUID()}`);

    await src.businessProfileService.saveProfile({ business_name: 'Chain Transports' });
    await src.backupService.setBackupPassword('OldPass#1');

    const co = await src.companyService.createCompany({ name: 'Chain Co', company_type: 'LOCAL' });
    const fStay = await src.folderService.createFolder('Stay Folder');
    const billKeep = await src.localBillService.createLocalBill({
      companyId: co.id,
      invoiceDate: '2026-06-15',
      folderId: fStay.id,
      lineItems: [{ line_date: '2026-06-15', particulars: 'June Freight', vehicle_type: 'Truck', vehicle_number: 'MH12AB1234', amount_rupees: '1000' }],
      billStatus: 'ISSUED'
    });

    // 1. June Full Backup with OldPass#1
    const junRun = await src.backupService.checkAndRunScheduledBackups({ todayDate: '2026-06-30' });
    const junFull = junRun.createdBackups.find((b) => b.scheduled_backup_date === '2026-06-30');
    const junArchive = await src.backupService.downloadArchivedBackup(junFull.id, { password: 'OldPass#1' });

    // 2. Password changed to NewPass#2 -> older June backup must still restore cleanly with OldPass#1
    await src.backupService.setBackupPassword('NewPass#2', 'OldPass#1');
    await dst.backupService.restoreBackup(junArchive.bytes, {
      password: 'OldPass#1',
      createSafetyBackup: false,
      todayDate: '2026-06-30'
    });
    expect((await dst.repos.bills.getAll()).map((b) => b.id)).toEqual([billKeep.id]);

    // 3. July changes + Manual Backup mid-month (must NOT break Incremental #1 cursor!)
    const billJuly = await src.localBillService.createLocalBill({
      companyId: co.id,
      invoiceDate: '2026-07-05',
      folderId: fStay.id,
      lineItems: [{ line_date: '2026-07-05', particulars: 'July Freight', vehicle_type: 'Truck', vehicle_number: 'MH12AB1234', amount_rupees: '2000' }],
      billStatus: 'ISSUED'
    });
    await src.backupService.createManualBackup({ password: 'NewPass#2', todayDate: '2026-07-15' });
    const billJulyLate = await src.localBillService.createLocalBill({
      companyId: co.id,
      invoiceDate: '2026-07-25',
      folderId: fStay.id,
      lineItems: [{ line_date: '2026-07-25', particulars: 'July Late Freight', vehicle_type: 'Truck', vehicle_number: 'MH12AB1234', amount_rupees: '3000' }],
      billStatus: 'ISSUED'
    });

    const julRun = await src.backupService.checkAndRunScheduledBackups({ todayDate: '2026-07-31' });
    const julInc = await src.backupService.downloadArchivedBackup(julRun.createdBackups[0].id, {
      password: 'NewPass#2'
    });
    // July Incremental must contain BOTH pre-manual billJuly AND post-manual billJulyLate (manual backup never cut off cursor)
    const julPkg = JSON.parse(new TextDecoder().decode(julInc.bytes));
    expect(julPkg.stores.bills.map((b) => b.id)).toEqual(
      expect.arrayContaining([billJuly.id, billJulyLate.id])
    );

    // 4. August deletes billJulyLate -> Aug Incremental #2 propagates tombstone deletion cleanly
    await src.localBillService.deleteLocalBill(billJulyLate.id);
    const augRun = await src.backupService.checkAndRunScheduledBackups({ todayDate: '2026-08-31' });
    const augInc = await src.backupService.downloadArchivedBackup(augRun.createdBackups[0].id, {
      password: 'NewPass#2'
    });

    // Apply Inc #1 (July) + Inc #2 (August) onto dst
    await dst.backupService.restoreBackup(julInc.bytes, { password: 'NewPass#2', createSafetyBackup: false });
    expect((await dst.repos.bills.getAll()).map((b) => b.id).sort()).toEqual(
      [billKeep.id, billJuly.id, billJulyLate.id].sort()
    );
    await dst.backupService.restoreBackup(augInc.bytes, { password: 'NewPass#2', createSafetyBackup: false });
    expect((await dst.repos.bills.getAll()).map((b) => b.id).sort()).toEqual([billKeep.id, billJuly.id].sort());

    // 5. Atomic rollback on mid-transaction IndexedDB error preserves existing dst records completely
    const badPkg = JSON.parse(new TextDecoder().decode(junArchive.bytes));
    // Re-sign a backup with a malformed record missing required primary key `id` to force IndexedDB DataError inside tx
    badPkg.stores.companies.push({ name: 'Missing Primary Key Row' });
    const { computeTextSha256Hex } = await import('../../src/services/backup/backupPasswordService.js');
    badPkg.payload_checksum_sha256 = await computeTextSha256Hex(
      JSON.stringify({
        format: badPkg.format,
        backup_format_version: badPkg.backup_format_version,
        backup_id: badPkg.backup_id,
        backup_type: badPkg.backup_type,
        trigger: badPkg.trigger,
        schema_version: badPkg.schema_version,
        device_id: badPkg.device_id,
        scheduled_backup_date: badPkg.scheduled_backup_date,
        generated_at: badPkg.generated_at,
        scope_start: badPkg.scope_start,
        scope_end: badPkg.scope_end,
        parent_backup_ids: badPkg.parent_backup_ids,
        sequence_from: badPkg.sequence_from,
        sequence_to: badPkg.sequence_to,
        password_protected: badPkg.password_protected,
        password_verifier: badPkg.password_verifier,
        stores: badPkg.stores
      })
    );

    await expect(
      dst.backupService.restoreBackup(JSON.stringify(badPkg), {
        password: 'OldPass#1',
        createSafetyBackup: false
      })
    ).rejects.toThrow();

    // Verify zero partial loss after aborted transaction
    expect((await dst.repos.bills.getAll()).map((b) => b.id).sort()).toEqual([billKeep.id, billJuly.id].sort());
  });

  it('restores UTF-8 BOM/Blob inputs, resolves unique-index collisions during incremental restore, and re-seeds empty invoice_sequences safely', async () => {
    const src = await setupEnv(`test_phase7_reg_src_${generateUUID()}`);
    const dst = await setupEnv(`test_phase7_reg_dst_${generateUUID()}`);

    await src.businessProfileService.saveProfile({ business_name: 'BOM Restore Co' });
    const srcCo = await src.companyService.createCompany({ name: 'Shared Co', company_type: 'LOCAL' });

    // Seed an initial baseline on src and take a June Full Backup
    await src.backupService.checkAndRunScheduledBackups({ todayDate: '2026-06-30' });

    // Now simulate dst having a different-ID company using the same company_code COM-001
    await dst.companyService.createCompany({ name: 'Old Local Name', company_type: 'LOCAL' });

    // Create an updated company/bill in July on src -> triggers July Incremental backup
    await src.companyService.updateCompany(srcCo.id, { name: 'Shared Co Updated', company_type: 'LOCAL' });
    await src.localBillService.createLocalBill({
      companyId: srcCo.id,
      invoiceDate: '2026-07-08',
      lineItems: [{ line_date: '2026-07-08', particulars: 'BOM Freight', vehicle_type: 'Truck', vehicle_number: 'MH12AB1234', amount_rupees: '1200' }],
      billStatus: 'ISSUED'
    });

    const julRun = await src.backupService.checkAndRunScheduledBackups({ todayDate: '2026-07-31' });
    const julInc = await src.backupService.downloadArchivedBackup(julRun.createdBackups[0].id);

    // Prepend UTF-8 BOM & wrap as Blob like browser FileReader/File.text() downloads
    const bomText = `\uFEFF${new TextDecoder().decode(julInc.bytes)}`;
    const fileLikeBlob = new Blob([bomText], { type: 'application/json' });

    const mergeRes = await dst.backupService.restoreBackup(fileLikeBlob, {
      createSafetyBackup: true,
      todayDate: '2026-08-01'
    });
    expect(mergeRes.isIncremental).toBe(true);
    expect(mergeRes.safetyBackup).toBeTruthy();

    const mergedCompanies = await dst.repos.companies.getAll();
    expect(mergedCompanies).toHaveLength(1);
    expect(mergedCompanies[0].name).toBe('Shared Co Updated');
  });
});
