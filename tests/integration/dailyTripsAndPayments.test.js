import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openAppDatabase } from '../../src/database/db.js';
import { createRepositories } from '../../src/repositories/index.js';
import { createCompanyService } from '../../src/services/master/companyService.js';
import { createVehicleService } from '../../src/services/master/vehicleService.js';
import { createDailyTripService } from '../../src/services/trips/dailyTripService.js';
import { createPaymentLedgerService } from '../../src/services/payments/paymentLedgerService.js';
import { createTripReportService } from '../../src/services/trips/tripReportService.js';
import { ConflictError, ValidationError } from '../../src/utils/errors.js';
import { generateUUID } from '../../src/utils/uuid.js';

describe('Phase 3 — Daily Trips, Partial Payments & Date-Separated Reports', () => {
  async function setupPhase3() {
    const dbName = `test_phase3_${generateUUID()}`;
    const db = await openAppDatabase({ dbName, version: 1 });
    const getDb = async () => db;
    const repos = createRepositories({ getDb });
    const companyService = createCompanyService({ repos });
    const vehicleService = createVehicleService({ repos });
    const dailyTripService = createDailyTripService({ repos, getDb });
    const paymentLedgerService = createPaymentLedgerService({ repos, getDb });
    const tripReportService = createTripReportService({ repos });

    const localCo = await companyService.createCompany({
      name: 'Local Traders',
      company_type: 'LOCAL'
    });
    const monthlyCo = await companyService.createCompany({
      name: 'Monthly Steel Corp',
      company_type: 'MONTHLY'
    });
    const vehicle = await vehicleService.createVehicle({
      vehicle_type: '14ft Truck',
      vehicle_number: 'MH-04-AB-1234'
    });

    return {
      db,
      repos,
      companyService,
      vehicleService,
      dailyTripService,
      paymentLedgerService,
      tripReportService,
      localCo,
      monthlyCo,
      vehicle
    };
  }

  it('organizes files by Entry Date, handles late entries, duplicate-date confirmation, rename, and relocation', async () => {
    const { db, dailyTripService, localCo, vehicle } = await setupPhase3();

    // Late entry for a past date (Nov 2025)
    const novFile = await dailyTripService.createDailyFile({
      entryDate: '2025-11-18',
      fileName: 'Late Entry File'
    });
    expect(novFile.entry_year).toBe(2025);
    expect(novFile.entry_month).toBe(11);

    // Duplicate date prevention without confirmation
    await expect(
      dailyTripService.createDailyFile({ entryDate: '2025-11-18' })
    ).rejects.toThrow(ConflictError);

    // Explicit confirmation allows second file on same date
    const secondFile = await dailyTripService.createDailyFile({
      entryDate: '2025-11-18',
      fileName: 'Evening Shift',
      allowDuplicateDate: true
    });
    expect(secondFile.entry_date).toBe('2025-11-18');

    // Rename must not alter Entry Date
    const renamed = await dailyTripService.renameDailyFile(novFile.id, 'Renamed Nov File');
    expect(renamed.file_name).toBe('Renamed Nov File');
    expect(renamed.entry_date).toBe('2025-11-18');

    // Add a trip and then relocate file to Jan 2026
    await dailyTripService.addTrip({
      dailyTripFileId: novFile.id,
      vehicleId: vehicle.id,
      companyId: localCo.id,
      chargesRupees: '2500',
      particulars: 'Bhiwandi to Pune',
      initialPaymentMode: 'PENDING'
    });

    const relocated = await dailyTripService.changeDailyFileEntryDate(novFile.id, '2026-01-10');
    expect(relocated.entry_year).toBe(2026);
    expect(relocated.entry_month).toBe(1);

    const janFiles = await dailyTripService.listDailyFilesInMonth(2026, 1);
    expect(janFiles).toHaveLength(1);
    expect(janFiles[0].trip_count).toBe(1);
    expect(janFiles[0].total_charges_paise).toBe(250000);

    const details = await dailyTripService.getDailyFileDetails(novFile.id);
    expect(details.trips[0].entry_date).toBe('2026-01-10');

    db.close();
  });

  it('enforces LOCAL partial/full payments, MONTHLY no-payment rules, and rejects overpayment or under-paid charge edits', async () => {
    const { db, dailyTripService, paymentLedgerService, localCo, monthlyCo, vehicle } =
      await setupPhase3();

    const file = await dailyTripService.createDailyFile({ entryDate: '2026-12-05' });

    const localTrip = await dailyTripService.addTrip({
      dailyTripFileId: file.id,
      vehicleId: vehicle.id,
      companyId: localCo.id,
      chargesRupees: '3000.00',
      particulars: 'Local delivery',
      initialPaymentMode: 'PARTIAL',
      paymentMethod: 'CASH',
      initialPaidRupees: '1000.00',
      paymentDate: '2026-12-05'
    });
    expect(localTrip.payment_state).toBe('PARTIALLY_PAID');
    expect(localTrip.paid_amount_paise).toBe(100000);

    // Monthly trip ignores daily payment controls
    const monthlyTrip = await dailyTripService.addTrip({
      dailyTripFileId: file.id,
      vehicleId: vehicle.id,
      companyId: monthlyCo.id,
      chargesRupees: '4500.00',
      particulars: 'Contract trip',
      initialPaymentMode: 'PAID',
      paymentMethod: 'CASH'
    });
    expect(monthlyTrip.payment_state).toBe('NOT_APPLICABLE');
    expect(monthlyTrip.paid_amount_paise).toBe(0);

    await expect(
      paymentLedgerService.recordPayment({
        tripId: monthlyTrip.id,
        paymentDate: '2026-12-05',
        paymentMethod: 'CASH',
        amountRupees: '1000'
      })
    ).rejects.toThrow(ValidationError);

    // Overpayment rejected
    await expect(
      paymentLedgerService.recordPayment({
        tripId: localTrip.id,
        paymentDate: '2026-12-06',
        paymentMethod: 'UPI',
        amountRupees: '2500.00'
      })
    ).rejects.toThrow(ValidationError);

    // Cannot reduce charges below already-paid ₹1,000
    await expect(
      dailyTripService.updateTrip(localTrip.id, {
        vehicleId: vehicle.id,
        chargesRupees: '900.00',
        particulars: 'Invalid lower charge'
      })
    ).rejects.toThrow(ValidationError);

    // Settle remaining ₹2,000 via UPI on a later date
    const settled = await paymentLedgerService.recordPayment({
      tripId: localTrip.id,
      paymentDate: '2026-12-07',
      paymentMethod: 'UPI',
      amountRupees: '2000.00',
      notes: 'Final balance via GPay'
    });
    expect(settled.trip.payment_state).toBe('PAID');
    expect(settled.remaining_paise).toBe(0);

    const history = await paymentLedgerService.getPaymentsForTrip(localTrip.id);
    expect(history).toHaveLength(2);
    expect(history.map((h) => h.amount_received_paise)).toEqual([100000, 200000]);

    const summary = (await dailyTripService.getDailyFileDetails(file.id)).summary;
    expect(summary.tripCount).toBe(2);
    expect(summary.totalChargesPaise).toBe(750000);
    expect(summary.totalLocalPaidPaise).toBe(300000);
    expect(summary.totalLocalPendingPaise).toBe(0);
    expect(summary.totalMonthlyChargesPaise).toBe(450000);

    db.close();
  });

  it('separates Trip Date (31 Dec) from Payment Date (1 Jan) across Pending As-Of and Payment Receipts reports', async () => {
    const {
      db,
      dailyTripService,
      paymentLedgerService,
      tripReportService,
      localCo,
      vehicle
    } = await setupPhase3();

    const decFile = await dailyTripService.createDailyFile({ entryDate: '2026-12-31' });
    const decTrip = await dailyTripService.addTrip({
      dailyTripFileId: decFile.id,
      vehicleId: vehicle.id,
      companyId: localCo.id,
      chargesRupees: '3000.00',
      particulars: 'Year-end trip',
      initialPaymentMode: 'PENDING'
    });

    await paymentLedgerService.recordPayment({
      tripId: decTrip.id,
      paymentDate: '2027-01-01',
      paymentMethod: 'UPI',
      amountRupees: '3000.00',
      notes: 'Settled New Year Day'
    });

    // Trip date must remain 2026-12-31
    const decTripsReport = await tripReportService.searchTrips({
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    expect(decTripsReport.rows).toHaveLength(1);
    expect(decTripsReport.rows[0].entry_date).toBe('2026-12-31');

    // December pending-as-of-date report must still show ₹3,000 pending on 31 Dec 2026
    const decPending = await tripReportService.getPendingAsOfDateReport('2026-12-31');
    expect(decPending.totalPendingPaise).toBe(300000);

    // January payment receipts report must show ₹3,000 received on 1 Jan 2027
    const janReceipts = await tripReportService.getPaymentReceiptsReport({
      startDate: '2027-01-01',
      endDate: '2027-01-31'
    });
    expect(janReceipts.summary.totalReceivedPaise).toBe(300000);
    expect(janReceipts.summary.upiTotalPaise).toBe(300000);
    expect(janReceipts.rows[0].trip_entry_date).toBe('2026-12-31');

    // Pending as of 1 Jan 2027 is now ₹0
    const janPending = await tripReportService.getPendingAsOfDateReport('2027-01-01');
    expect(janPending.totalPendingPaise).toBe(0);

    db.close();
  });

  it('preserves company & vehicle snapshots after master edits and resequences serial numbers on trip delete', async () => {
    const {
      db,
      companyService,
      vehicleService,
      dailyTripService,
      localCo,
      monthlyCo,
      vehicle
    } = await setupPhase3();

    const file = await dailyTripService.createDailyFile({ entryDate: '2026-12-05' });
    const t1 = await dailyTripService.addTrip({
      dailyTripFileId: file.id,
      vehicleId: vehicle.id,
      companyId: localCo.id,
      chargesRupees: '1500'
    });
    const t2 = await dailyTripService.addTrip({
      dailyTripFileId: file.id,
      vehicleId: vehicle.id,
      companyId: monthlyCo.id,
      chargesRupees: '2500'
    });

    // Mutate company and vehicle master records afterwards
    await companyService.updateCompany(monthlyCo.id, {
      name: 'Renamed Monthly Corp',
      company_type: 'MONTHLY'
    });
    await vehicleService.updateVehicle(vehicle.id, {
      vehicle_type: '20ft Container',
      vehicle_number: 'MH-04-ZZ-9999'
    });

    await dailyTripService.deleteTrip(t1.id);

    const details = await dailyTripService.getDailyFileDetails(file.id);
    expect(details.trips).toHaveLength(1);
    expect(details.trips[0].id).toBe(t2.id);
    expect(details.trips[0].serial_number).toBe(1);
    expect(details.trips[0].company_name_snapshot).toBe('Monthly Steel Corp');
    expect(details.trips[0].vehicle_number_snapshot).toBe('MH-04-AB-1234');

    db.close();
  });
});
