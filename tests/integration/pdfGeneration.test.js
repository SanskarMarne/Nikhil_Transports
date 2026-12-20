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
import { createPaymentLedgerService } from '../../src/services/payments/paymentLedgerService.js';
import { createInvoiceNumberService } from '../../src/services/billing/invoiceNumberService.js';
import { createBillFoundationService } from '../../src/services/billing/billFoundationService.js';
import { createLocalBillService } from '../../src/services/billing/localBillService.js';
import { createMonthlyBillService } from '../../src/services/billing/monthlyBillService.js';
import { createFolderService } from '../../src/services/folders/folderService.js';
import {
  buildPdfFilename,
  createBillPdfService
} from '../../src/services/pdf/billPdfService.js';
import { generateUUID } from '../../src/utils/uuid.js';

// Distinct valid PNG assets from workspace for authentic logo & stamp image embedding tests.
const SAMPLE_LOGO_PNG = new Uint8Array(
  fs.readFileSync(path.resolve(process.cwd(), 'assets/icons/icon-192.png'))
);
const SAMPLE_STAMP_PNG = new Uint8Array(
  fs.readFileSync(path.resolve(process.cwd(), 'assets/icons/icon-512.png'))
);

/**
 * Decode Unicode text rendered using jsPDF embedded NotoSans CIDFont ToUnicode CMaps
 * plus plain ASCII PDF strings inside an uncompressed PDF binary.
 */
function extractTextFromUncompressedPdf(pdfBytes) {
  const raw = new TextDecoder('latin1').decode(pdfBytes);
  const glyphMap = new Map();

  // Parse all ToUnicode beginbfchar mappings across embedded font subsets.
  const bfCharBlocks = raw.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
  for (const block of bfCharBlocks) {
    const pairs = block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g);
    for (const pair of pairs) {
      const cid = pair[1].toUpperCase();
      const unicodeHex = pair[2];
      let text = '';
      for (let i = 0; i < unicodeHex.length; i += 4) {
        text += String.fromCharCode(Number.parseInt(unicodeHex.slice(i, i + 4), 16));
      }
      glyphMap.set(cid, text);
    }
  }

  // Decode all hex strings emitted with Tj or TJ.
  const chunks = [];
  const hexMatches = raw.matchAll(/<([0-9A-Fa-f]{4,})>\s*Tj/g);
  for (const m of hexMatches) {
    const hex = m[1].toUpperCase();
    let line = '';
    for (let i = 0; i + 4 <= hex.length; i += 4) {
      const code = hex.slice(i, i + 4);
      line += glyphMap.get(code) ?? '';
    }
    if (line) chunks.push(line);
  }

  // Also capture literal (text) Tj if any standard font fallback ever appears.
  const litMatches = raw.matchAll(/\(([^()]*)\)\s*Tj/g);
  for (const m of litMatches) {
    if (m[1]) chunks.push(m[1]);
  }

  return {
    raw,
    glyphMap,
    text: chunks.join('\n')
  };
}

describe('Phase 4 Stage 4 — Offline Client-Side A4 PDF Generation', () => {
  async function setupStage4() {
    const dbName = `test_stage4_pdf_${generateUUID()}`;
    const db = await openAppDatabase({ dbName, version: DB_VERSION });
    const getDb = async () => db;
    const repos = createRepositories({ getDb });
    const assetService = createAssetService({ repos, getDb });
    const businessProfileService = createBusinessProfileService({ repos, assetService, getDb });
    const companyService = createCompanyService({ repos });
    const vehicleService = createVehicleService({ repos });
    const dailyTripService = createDailyTripService({ repos, getDb });
    const paymentLedgerService = createPaymentLedgerService({ repos, getDb });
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

    await businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      mobile_number: '9822001122',
      contact_details: 'Pune Transport Nagar',
      address: 'Plot 12, Transport Nagar, Pune 411044',
      gstin: '27ABCDE1234F1Z5',
      bank_name: 'State Bank of India',
      account_holder_name: 'Nikhil Transports',
      account_number: '123456789012',
      ifsc_code: 'SBIN0001234',
      gpay_upi_number: '9822001122@sbi'
    });

    await businessProfileService.uploadLogo({
      fileName: 'company-logo.png',
      mimeType: 'image/png',
      bytes: SAMPLE_LOGO_PNG
    });
    await businessProfileService.uploadStampSignature({
      fileName: 'proprietor-stamp.png',
      mimeType: 'image/png',
      bytes: SAMPLE_STAMP_PNG
    });

    const vehicle = await vehicleService.createVehicle({
      vehicle_type: 'Truck',
      vehicle_number: 'MH-12-AB-1234'
    });

    return {
      db,
      repos,
      assetService,
      businessProfileService,
      companyService,
      vehicleService,
      dailyTripService,
      paymentLedgerService,
      invoiceNumberService,
      billFoundationService,
      localBillService,
      monthlyBillService,
      folderService,
      billPdfService,
      vehicle
    };
  }

  it('generates an A4 Local Bill PDF from saved snapshot with ₹ glyph, bank details, stamp toggle, background colour, and canonical filename', async () => {
    const ctx = await setupStage4();

    const localCo = await ctx.companyService.createCompany({
      name: 'Apex Builders Local',
      address: '42 Station Road, Pune',
      mobile: '9811112222',
      contact_person: 'Rajesh Sharma',
      gstin: '27AAACB1234C1Z1',
      company_type: 'LOCAL'
    });

    const createdLocal = await ctx.localBillService.createLocalBill({
      companyId: localCo.id,
      invoiceDate: '2026-05-10',
      previousBalanceRupees: '2000',
      lineItems: [
        {
          line_date: '2026-05-02',
          particulars: 'Cement Bags Delivery',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '3000'
        },
        {
          line_date: '2026-05-04',
          particulars: 'Steel Rods Freight',
          vehicle_type: 'Trailer',
          vehicle_number: 'MH14CD5678',
          amount_rupees: '6000'
        }
      ],
      includeProprietorStamp: true,
      backgroundColor: '#FFFDF5',
      billStatus: 'ISSUED'
    });

    // Mutate master company + business profile AFTER issuing bill to prove PDF reads immutable snapshot
    await ctx.companyService.updateCompany(localCo.id, {
      name: 'MUTATED COMPANY NAME AFTER BILLING',
      address: 'MUTATED ADDRESS AFTER BILLING',
      company_type: 'LOCAL'
    });
    await ctx.businessProfileService.saveProfile({
      business_name: 'Nikhil Transports',
      bank_name: 'MUTATED BANK AFTER BILLING'
    });

    const pdf = await ctx.billPdfService.generateBillPdf(createdLocal.id, { compress: false });

    expect(pdf.filename).toBe(buildPdfFilename('LOCAL', createdLocal.invoice_number));
    expect(pdf.filename).toBe(`Nikhil_Transports_Local_Invoice_${createdLocal.invoice_number}.pdf`);
    expect(pdf.pageCount).toBe(1);
    expect(pdf.blob).toBeInstanceOf(Blob);
    expect(pdf.blob.type).toBe('application/pdf');

    const decoded = extractTextFromUncompressedPdf(pdf.bytes);
    expect(decoded.raw.startsWith('%PDF-1.')).toBe(true);
    expect(decoded.raw.includes('%%EOF')).toBe(true);
    // A4 portrait dimensions in pt: ~595.28 x 841.89
    expect(decoded.raw).toMatch(/\/MediaBox \[0 0 595\.2[78]\d* 841\.8[89]\d*\]/);
    // Soft Cream (#FFFDF5 -> rgb ~ 1. 0.99 0.96 rg) fill colour recorded in stream
    expect(decoded.raw).toContain('1. 0.99 0.96 rg');
    // Embedded Noto Sans font + PNG images (logo & stamp)
    expect(decoded.raw).toContain('NotoSans');
    expect(decoded.raw).toContain('/Subtype /Image');

    // Rendered text checks including ₹ Rupee symbol
    expect(decoded.text).toContain('NIKHIL TRANSPORTS');
    expect(decoded.text).toContain(createdLocal.invoice_number);
    expect(decoded.text).toContain('10/05/2026');
    expect(decoded.text).toContain('Apex Builders Local');
    expect(decoded.text).toContain('27AAACB1234C1Z1');
    expect(decoded.text).toContain('Cement Bags Delivery');
    expect(decoded.text).toContain('Steel Rods Freight');
    expect(decoded.text).toContain('₹ 2,000.00');
    expect(decoded.text).toContain('₹ 9,000.00');
    expect(decoded.text).toContain('₹ 11,000.00');
    expect(decoded.text).toContain('State Bank of India');
    expect(decoded.text).toContain('Proprietor');

    // Must never contain post-issue master mutations
    expect(decoded.text).not.toContain('MUTATED COMPANY NAME');
    expect(decoded.text).not.toContain('MUTATED BANK AFTER BILLING');

    // Also verify stamp exclusion when unchecked
    const noStampBill = await ctx.localBillService.createLocalBill({
      companyId: localCo.id,
      invoiceDate: '2026-05-11',
      previousBalanceRupees: '0',
      lineItems: [
        {
          line_date: '2026-05-11',
          particulars: 'Local Haul',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '1500'
        }
      ],
      includeProprietorStamp: false,
      backgroundColor: '#FFFFFF',
      billStatus: 'ISSUED'
    });
    const noStampPdf = await ctx.billPdfService.generateBillPdf(noStampBill.id, { compress: false });
    const imgCountWithStamp = (decoded.raw.match(/\/Subtype \/Image/g) || []).length;
    const imgCountWithoutStamp = (
      new TextDecoder('latin1').decode(noStampPdf.bytes).match(/\/Subtype \/Image/g) || []
    ).length;
    expect(imgCountWithStamp).toBeGreaterThan(imgCountWithoutStamp);
  });

  it('generates Monthly Bill PDF without Start/End Date, enforces manual Previous Balance (empty=0), and paginates multi-page supporting trips without double counting', async () => {
    const ctx = await setupStage4();

    const monthlyCo = await ctx.companyService.createCompany({
      name: 'Mega Steel Monthly',
      address: 'MIDC Chakan, Pune',
      mobile: '9822223333',
      gstin: '27AAACM9999B1Z2',
      company_type: 'MONTHLY'
    });
    const localCo = await ctx.companyService.createCompany({
      name: 'Cash Local Co',
      company_type: 'LOCAL'
    });

    // Seed an unpaid LOCAL trip & payment balance to verify Previous Balance is NEVER fetched automatically
    const localFile = await ctx.dailyTripService.createDailyFile({ entryDate: '2026-04-02' });
    await ctx.dailyTripService.addTrip({
      dailyTripFileId: localFile.id,
      companyId: localCo.id,
      vehicleId: ctx.vehicle.id,
      chargesRupees: '9999',
      particulars: 'Unpaid local trip'
    });

    // Seed 45 trips for Monthly Co strictly inside 2026-04-02..2026-04-28
    // Billing period Start Date = 2026-04-01 and End Date = 2026-04-30 (must NOT appear on PDF!)
    const dayFiles = new Map([['2026-04-02', localFile]]);
    let expectedTotalPaise = 0;
    for (let i = 1; i <= 45; i += 1) {
      const day = String(((i - 1) % 27) + 2).padStart(2, '0'); // days 02..28
      const dateStr = `2026-04-${day}`;
      let f = dayFiles.get(dateStr);
      if (!f) {
        f = await ctx.dailyTripService.createDailyFile({ entryDate: dateStr });
        dayFiles.set(dateStr, f);
      }
      await ctx.dailyTripService.addTrip({
        dailyTripFileId: f.id,
        companyId: monthlyCo.id,
        vehicleId: ctx.vehicle.id,
        chargesRupees: '1000',
        particulars: `Dispatch Batch #${i} Freight`
      });
      expectedTotalPaise += 100000;
    }

    // 1. Bill with EMPTY Previous Balance -> must treat Previous Balance as 0, never auto-fetch
    const monthlyNoPrev = await ctx.monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      invoiceDate: '2026-05-05',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      mainRowDate: '2026-05-05',
      mainRowParticulars: 'Monthly Freight Consolidation Service',
      previousBalanceRupees: '',
      includeProprietorStamp: false,
      backgroundColor: '#FFFFFF',
      billStatus: 'ISSUED'
    });

    const pdfEmptyPrev = await ctx.billPdfService.generateBillPdf(monthlyNoPrev.id, {
      compress: false
    });
    expect(pdfEmptyPrev.filename).toBe(
      `Nikhil_Transports_Monthly_Invoice_${monthlyNoPrev.invoice_number}.pdf`
    );
    // 45 trips require Page 1 Main Invoice + Supporting Page 2 + Supporting Page 3+
    expect(pdfEmptyPrev.pageCount).toBeGreaterThanOrEqual(3);

    const decodedEmptyPrev = extractTextFromUncompressedPdf(pdfEmptyPrev.bytes);
    // Must NEVER display Start Date (01/04/2026) or End Date (30/04/2026) anywhere!
    expect(decodedEmptyPrev.text).not.toContain('01/04/2026');
    expect(decodedEmptyPrev.text).not.toContain('30/04/2026');
    expect(decodedEmptyPrev.text).not.toContain('2026-04-01');
    expect(decodedEmptyPrev.text).not.toContain('2026-04-30');
    expect(decodedEmptyPrev.text).not.toContain('Period :');

    // Empty Previous Balance = ₹ 0.00; Total = Current Bill Amount = ₹ 45,000.00 (never 90,000!)
    expect(decodedEmptyPrev.text).toContain('₹ 0.00');
    expect(decodedEmptyPrev.text).toContain('₹ 45,000.00');
    expect(decodedEmptyPrev.text).not.toContain('90,000.00');
    expect(decodedEmptyPrev.text).toContain('Monthly Freight Consolidation Service');
    expect(decodedEmptyPrev.text).toContain('Dispatch Batch #1 Freight');
    expect(decodedEmptyPrev.text).toContain('Dispatch Batch #45 Freight');
    expect(decodedEmptyPrev.text).toContain(`Page 1 of ${pdfEmptyPrev.pageCount}`);
    expect(decodedEmptyPrev.text).toContain(`Page 2 of ${pdfEmptyPrev.pageCount}`);
    expect(decodedEmptyPrev.text).toContain(
      `Page ${pdfEmptyPrev.pageCount} of ${pdfEmptyPrev.pageCount}`
    );

    // 2. Bill with MANUAL Previous Balance = ₹ 5,500 -> Total = ₹ 50,500.00
    const monthlyWithPrev = await ctx.monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      invoiceDate: '2026-05-06',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      mainRowDate: '2026-05-06',
      mainRowParticulars: 'Monthly Logistics Charges',
      previousBalanceRupees: '5500',
      includeProprietorStamp: true,
      backgroundColor: '#F0F7FF',
      billStatus: 'ISSUED'
    });

    const seqBeforePdf = await ctx.invoiceNumberService.getSequenceConfig();
    const billsBeforePdf = await ctx.billFoundationService.listBills();

    const pdfWithPrev = await ctx.billPdfService.generateBillPdf(monthlyWithPrev.id, {
      compress: false
    });
    const decodedWithPrev = extractTextFromUncompressedPdf(pdfWithPrev.bytes);

    expect(expectedTotalPaise).toBe(4500000);
    expect(decodedWithPrev.text).toContain('₹ 5,500.00');
    expect(decodedWithPrev.text).toContain('₹ 45,000.00');
    expect(decodedWithPrev.text).toContain('₹ 50,500.00');
    expect(decodedWithPrev.text).not.toContain('01/04/2026');
    expect(decodedWithPrev.text).not.toContain('30/04/2026');

    // Verify zero side effects on invoice sequences or bill count after PDF generation
    const seqAfterPdf = await ctx.invoiceNumberService.getSequenceConfig();
    const billsAfterPdf = await ctx.billFoundationService.listBills();
    expect(seqAfterPdf.next_number).toBe(seqBeforePdf.next_number);
    expect(billsAfterPdf.length).toBe(billsBeforePdf.length);

    // 3. Monthly Bill with optional Page 1 Vehicle auto-filled from Vehicle Master + multi-line bank/words clipping prevention
    const monthlyWithVehicle = await ctx.monthlyBillService.createMonthlyBill({
      companyId: monthlyCo.id,
      invoiceDate: '2026-05-07',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      mainRowDate: '2026-05-07',
      mainRowParticulars: 'Dedicated Contract Truck Operations',
      mainRowVehicleType: ctx.vehicle.vehicle_type,
      mainRowVehicleNumber: ctx.vehicle.vehicle_number,
      previousBalanceRupees: '1250000',
      billStatus: 'ISSUED'
    });
    const pdfWithVehicle = await ctx.billPdfService.generateBillPdf(monthlyWithVehicle.id, {
      compress: false
    });
    const decodedVehicle = extractTextFromUncompressedPdf(pdfWithVehicle.bytes);
    expect(decodedVehicle.text).toContain('Truck');
    expect(decodedVehicle.text).toContain('MH-12-AB-1234');
    expect(decodedVehicle.text).toContain('9822001122@sbi');
    // Verify Monthly Supporting Pages omit removed headers/notices and display official Entry Date (not created_at)
    expect(decodedVehicle.text).not.toContain(`Customer: ${monthlyCo.company_code} | ${monthlyCo.name}`);
    expect(decodedVehicle.text).not.toContain('Monthly Trip Annex (Informational Details)');
    expect(decodedVehicle.text).not.toContain('Total Supporting Trips:');
    expect(decodedVehicle.text).not.toContain('(Details only — included on Page 1)');
    // Verify official Entry Date 02/04/2026 from April trips renders on supporting page rows (even though today/created_at is Dec 2026)
    expect(decodedVehicle.text).toContain('02/04/2026');
    expect(decodedVehicle.text).toContain('28/04/2026');
  });

  it('supports generating compressed offline production PDFs and preserves original vs revised snapshots', async () => {
    const ctx = await setupStage4();
    const localCo = await ctx.companyService.createCompany({
      name: 'Revision Snapshot Traders',
      company_type: 'LOCAL'
    });

    const created = await ctx.localBillService.createLocalBill({
      companyId: localCo.id,
      invoiceDate: '2026-06-01',
      previousBalanceRupees: '100',
      lineItems: [
        {
          line_date: '2026-06-01',
          particulars: 'Original Load',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '1000'
        }
      ],
      billStatus: 'ISSUED'
    });

    await ctx.localBillService.updateLocalBill(created.id, {
      companyId: localCo.id,
      invoiceDate: '2026-06-01',
      previousBalanceRupees: '100',
      lineItems: [
        {
          line_date: '2026-06-01',
          particulars: 'Revised Load Updated',
          vehicle_type: 'Truck',
          vehicle_number: 'MH12AB1234',
          amount_rupees: '2500'
        }
      ],
      correctionReason: 'Rate correction',
      billStatus: 'ISSUED'
    });

    // Compressed default PDF output (standard offline production mode)
    const compressedPdf = await ctx.billPdfService.generateBillPdf(created.id);
    expect(new TextDecoder('latin1').decode(compressedPdf.bytes.slice(0, 8))).toMatch(/^%PDF-1\./);
    expect(compressedPdf.bytes.byteLength).toBeGreaterThan(5000);

    // Uncompressed inspection of Original vs Latest Revision
    const originalPdf = await ctx.billPdfService.generateBillPdf(created.id, {
      snapshotVersion: 'original',
      compress: false
    });
    const latestPdf = await ctx.billPdfService.generateBillPdf(created.id, {
      snapshotVersion: 'latest',
      compress: false
    });

    const originalText = extractTextFromUncompressedPdf(originalPdf.bytes).text;
    const latestText = extractTextFromUncompressedPdf(latestPdf.bytes).text;

    expect(originalText).toContain('Original Load');
    expect(originalText).toContain('₹ 1,100.00');
    expect(originalText).not.toContain('Revised Load Updated');

    expect(latestText).toContain('Revised Load Updated');
    expect(latestText).toContain('₹ 2,600.00');
  });
});
