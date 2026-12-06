import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { formatDisplayDate, parseDateString } from '../../utils/dates.js';
import { parseRupeesToPaise, sumPaise } from '../../utils/money.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireNonEmptyString, requireValidDate, validateEnum, validateMaxLength } from '../../utils/validators.js';
import { computeLocalPaymentState, PAYMENT_METHODS } from '../payments/paymentLedgerService.js';

export const INITIAL_PAYMENT_MODES = Object.freeze(['PENDING', 'PAID', 'PARTIAL']);

export function createDailyTripService({ repos, getDb = () => getDatabase() }) {
  /**
   * List distinct calendar years present in daily trip files (plus current year), descending.
   */
  async function listAvailableYears(currentYear = new Date().getFullYear()) {
    const files = await repos.dailyTripFiles.getAll();
    const yearSet = new Set([currentYear]);
    for (const f of files) {
      if (Number.isInteger(f.entry_year)) {
        yearSet.add(f.entry_year);
      }
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }

  /**
   * Build 12-month folder summaries for a given year based on `entry_date` (`entry_year` / `entry_month`).
   */
  async function getYearMonthSummaries(year) {
    const [files, trips] = await Promise.all([
      repos.dailyTripFiles.getAll(),
      repos.trips.getAll()
    ]);

    const filesForYear = files.filter((f) => f.entry_year === Number(year));
    const fileIds = new Set(filesForYear.map((f) => f.id));
    const tripsByFile = new Map();

    for (const trip of trips) {
      if (!fileIds.has(trip.daily_trip_file_id)) continue;
      if (!tripsByFile.has(trip.daily_trip_file_id)) {
        tripsByFile.set(trip.daily_trip_file_id, []);
      }
      tripsByFile.get(trip.daily_trip_file_id).push(trip);
    }

    const months = [];
    for (let month = 1; month <= 12; month += 1) {
      const monthFiles = filesForYear.filter((f) => f.entry_month === month);
      let tripCount = 0;
      let totalChargesPaise = 0;

      for (const file of monthFiles) {
        const fileTrips = tripsByFile.get(file.id) || [];
        tripCount += fileTrips.length;
        totalChargesPaise += sumPaise(fileTrips.map((t) => t.charges_paise));
      }

      months.push({
        year: Number(year),
        month,
        fileCount: monthFiles.length,
        tripCount,
        totalChargesPaise
      });
    }
    return months;
  }

  /**
   * List daily trip files inside a Year/Month folder with computed trip counts & totals.
   */
  async function listDailyFilesInMonth(year, month) {
    const [files, allTrips] = await Promise.all([
      repos.dailyTripFiles.findByYearMonth(year, month),
      repos.trips.getAll()
    ]);

    const tripsByFile = new Map();
    for (const trip of allTrips) {
      if (!tripsByFile.has(trip.daily_trip_file_id)) {
        tripsByFile.set(trip.daily_trip_file_id, []);
      }
      tripsByFile.get(trip.daily_trip_file_id).push(trip);
    }

    return files
      .map((file) => {
        const fileTrips = tripsByFile.get(file.id) || [];
        const totalChargesPaise = sumPaise(fileTrips.map((t) => t.charges_paise));
        const pendingPaise = sumPaise(
          fileTrips
            .filter((t) => t.company_type_snapshot === 'LOCAL')
            .map((t) => Math.max(0, t.charges_paise - (t.paid_amount_paise || 0)))
        );
        return {
          ...file,
          trip_count: fileTrips.length,
          total_charges_paise: totalChargesPaise,
          local_pending_paise: pendingPaise
        };
      })
      .sort((a, b) => {
        if (a.entry_date !== b.entry_date) {
          return a.entry_date < b.entry_date ? 1 : -1;
        }
        return a.created_at < b.created_at ? 1 : -1;
      });
  }

  async function findFilesByEntryDate(entryDate) {
    const validDate = requireValidDate(entryDate, 'Entry Date');
    return repos.dailyTripFiles.findByEntryDate(validDate);
  }

  async function createDailyFile({ entryDate, fileName = '', allowDuplicateDate = false }) {
    const validDate = requireValidDate(entryDate, 'Entry Date');
    const { year, month } = parseDateString(validDate);

    const existingOnDate = await repos.dailyTripFiles.findByEntryDate(validDate);
    if (existingOnDate.length > 0 && !allowDuplicateDate) {
      throw new ConflictError(
        `A daily trip file already exists for ${formatDisplayDate(validDate)}. Confirm if you want to create another file for this date.`,
        { code: 'DUPLICATE_ENTRY_DATE', existingCount: existingOnDate.length }
      );
    }

    const cleanName = validateMaxLength(
      normalizeText(fileName) || `Daily Trips - ${formatDisplayDate(validDate)}`,
      120,
      'File Name'
    );

    return repos.dailyTripFiles.create({
      entry_date: validDate,
      entry_year: year,
      entry_month: month,
      file_name: cleanName
    });
  }

  /**
   * Rename a daily trip file without altering its `entry_date`.
   */
  async function renameDailyFile(fileId, newFileName) {
    const cleanName = validateMaxLength(
      requireNonEmptyString(newFileName, 'File Name'),
      120,
      'File Name'
    );
    return repos.dailyTripFiles.update(fileId, { file_name: cleanName });
  }

  /**
   * Change the Entry Date of a daily trip file and relocate all child trips atomically
   * so monthly billing and trip date reports stay consistent.
   */
  async function changeDailyFileEntryDate(fileId, newEntryDate) {
    const validDate = requireValidDate(newEntryDate, 'Entry Date');
    const { year, month } = parseDateString(validDate);

    const db = await getDb();
    const tx = db.transaction(
      [STORES.DAILY_TRIP_FILES, STORES.TRIPS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const existingFile = await repos.dailyTripFiles.getById(fileId, { tx });
      if (!existingFile) {
        throw new NotFoundError('Daily trip file not found.');
      }

      const updatedFile = await repos.dailyTripFiles.update(
        fileId,
        {
          entry_date: validDate,
          entry_year: year,
          entry_month: month
        },
        { tx }
      );

      const childTrips = await repos.trips.findByDailyFile(fileId, { tx });
      for (const trip of childTrips) {
        await repos.trips.update(trip.id, { entry_date: validDate }, { tx });
      }

      await donePromise;
      return updatedFile;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  /**
   * Soft-delete a daily trip file along with its trips and payment ledger rows atomically.
   */
  async function deleteDailyFile(fileId) {
    const db = await getDb();
    const tx = db.transaction(
      [STORES.DAILY_TRIP_FILES, STORES.TRIPS, STORES.TRIP_PAYMENTS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const file = await repos.dailyTripFiles.getById(fileId, { tx });
      if (!file) {
        throw new NotFoundError('Daily trip file not found.');
      }
      const childTrips = await repos.trips.findByDailyFile(fileId, { tx });
      for (const trip of childTrips) {
        const payments = await repos.tripPayments.findByTripId(trip.id, { tx });
        for (const p of payments) {
          await repos.tripPayments.softDelete(p.id, { tx });
        }
        await repos.trips.softDelete(trip.id, { tx });
      }
      await repos.dailyTripFiles.softDelete(fileId, { tx });
      await donePromise;
      return true;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  /**
   * Retrieve a daily trip file with its ordered trips, payments, and computed totals.
   */
  async function getDailyFileDetails(fileId) {
    const file = await repos.dailyTripFiles.getById(fileId);
    if (!file) {
      throw new NotFoundError('Daily trip file not found.');
    }

    const trips = (await repos.trips.findByDailyFile(fileId)).sort(
      (a, b) => a.serial_number - b.serial_number
    );

    const enrichedTrips = await Promise.all(
      trips.map(async (trip) => {
        const payments = await repos.tripPayments.findByTripId(trip.id);
        const paidFromLedger = sumPaise(payments.map((p) => p.amount_received_paise));
        const remainingPaise =
          trip.company_type_snapshot === 'MONTHLY'
            ? 0
            : Math.max(0, trip.charges_paise - paidFromLedger);
        return {
          ...trip,
          paid_amount_paise: paidFromLedger,
          remaining_paise: remainingPaise,
          payments: payments.sort((a, b) =>
            a.payment_date !== b.payment_date
              ? a.payment_date < b.payment_date
                ? -1
                : 1
              : a.created_at < b.created_at
                ? -1
                : 1
          )
        };
      })
    );

    const totalChargesPaise = sumPaise(enrichedTrips.map((t) => t.charges_paise));
    const totalLocalPaidPaise = sumPaise(
      enrichedTrips
        .filter((t) => t.company_type_snapshot === 'LOCAL')
        .map((t) => t.paid_amount_paise)
    );
    const totalLocalPendingPaise = sumPaise(
      enrichedTrips
        .filter((t) => t.company_type_snapshot === 'LOCAL')
        .map((t) => t.remaining_paise)
    );
    const totalMonthlyChargesPaise = sumPaise(
      enrichedTrips
        .filter((t) => t.company_type_snapshot === 'MONTHLY')
        .map((t) => t.charges_paise)
    );

    return {
      file,
      trips: enrichedTrips,
      summary: {
        tripCount: enrichedTrips.length,
        totalChargesPaise,
        totalLocalPaidPaise,
        totalLocalPendingPaise,
        totalMonthlyChargesPaise
      }
    };
  }

  /**
   * Add a trip row to a daily file, snapshotting company and vehicle attributes,
   * and enforcing LOCAL vs MONTHLY payment rules.
   */
  async function addTrip({
    dailyTripFileId,
    vehicleId,
    companyId,
    chargesRupees,
    particulars = '',
    initialPaymentMode = 'PENDING',
    paymentMethod = null,
    initialPaidRupees = null,
    paymentDate = null
  }) {
    const chargesPaise = parseRupeesToPaise(chargesRupees, { allowZero: false });
    const cleanParticulars = validateMaxLength(normalizeText(particulars), 300, 'Particulars');

    const db = await getDb();
    const tx = db.transaction(
      [
        STORES.DAILY_TRIP_FILES,
        STORES.VEHICLES,
        STORES.COMPANIES,
        STORES.TRIPS,
        STORES.TRIP_PAYMENTS,
        STORES.CHANGE_JOURNAL
      ],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const [file, vehicle, company, existingTrips] = await Promise.all([
        repos.dailyTripFiles.getById(dailyTripFileId, { tx }),
        repos.vehicles.getById(vehicleId, { tx }),
        repos.companies.getById(companyId, { tx }),
        repos.trips.findByDailyFile(dailyTripFileId, { tx })
      ]);

      if (!file) throw new NotFoundError('Daily trip file not found.');
      if (!vehicle || vehicle.is_active === false) {
        throw new ValidationError('Please select an active registered vehicle.');
      }
      if (!company || company.is_active === false) {
        throw new ValidationError('Please select an active registered company.');
      }

      const nextSr =
        existingTrips.reduce((max, t) => Math.max(max, t.serial_number || 0), 0) + 1;

      const isMonthly = company.company_type === 'MONTHLY';
      let paidAmountPaise = 0;
      let lastMethod = null;
      let paymentState = 'NOT_APPLICABLE';
      let initialLedgerPayload = null;

      if (!isMonthly) {
        const mode = validateEnum(initialPaymentMode, INITIAL_PAYMENT_MODES, 'Payment Mode');
        if (mode === 'PENDING') {
          paymentState = 'PENDING';
          paidAmountPaise = 0;
          lastMethod = null;
        } else {
          const validMethod = validateEnum(paymentMethod, PAYMENT_METHODS, 'Payment Method');
          const validPaymentDate = requireValidDate(paymentDate || file.entry_date, 'Payment Date');

          if (mode === 'PAID') {
            paidAmountPaise = chargesPaise;
          } else {
            paidAmountPaise = parseRupeesToPaise(initialPaidRupees, { allowZero: false });
            if (paidAmountPaise >= chargesPaise) {
              throw new ValidationError(
                'Partial payment must be less than total charges. Select Paid for full settlement.'
              );
            }
          }

          lastMethod = validMethod;
          paymentState = computeLocalPaymentState(chargesPaise, paidAmountPaise);
          initialLedgerPayload = {
            payment_date: validPaymentDate,
            payment_method: validMethod,
            amount_received_paise: paidAmountPaise,
            notes: mode === 'PARTIAL' ? 'Initial partial payment' : 'Paid at trip entry'
          };
        }
      }

      const createdTrip = await repos.trips.create(
        {
          daily_trip_file_id: file.id,
          entry_date: file.entry_date,
          serial_number: nextSr,
          vehicle_id: vehicle.id,
          vehicle_type_snapshot: vehicle.vehicle_type,
          vehicle_number_snapshot: vehicle.vehicle_number,
          company_id: company.id,
          company_code_snapshot: company.company_code,
          company_name_snapshot: company.name,
          company_type_snapshot: company.company_type,
          particulars: cleanParticulars,
          charges_paise: chargesPaise,
          paid_amount_paise: paidAmountPaise,
          last_payment_method: lastMethod,
          payment_state: paymentState
        },
        { tx }
      );

      if (initialLedgerPayload) {
        await repos.tripPayments.create(
          {
            trip_id: createdTrip.id,
            ...initialLedgerPayload
          },
          { tx }
        );
      }

      await donePromise;
      return createdTrip;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  /**
   * Update an existing trip's vehicle, particulars, or charges.
   * Rejects reducing charges below already-collected payment amounts so ledger integrity is preserved.
   */
  async function updateTrip(tripId, { vehicleId, chargesRupees, particulars = '' }) {
    const newChargesPaise = parseRupeesToPaise(chargesRupees, { allowZero: false });
    const cleanParticulars = validateMaxLength(normalizeText(particulars), 300, 'Particulars');

    const db = await getDb();
    const tx = db.transaction(
      [STORES.TRIPS, STORES.TRIP_PAYMENTS, STORES.VEHICLES, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const trip = await repos.trips.getById(tripId, { tx });
      if (!trip) throw new NotFoundError('Trip record not found.');

      const vehicle = await repos.vehicles.getById(vehicleId || trip.vehicle_id, { tx });
      if (!vehicle) throw new NotFoundError('Selected vehicle not found.');

      const payments = await repos.tripPayments.findByTripId(tripId, { tx });
      const paidPaise = sumPaise(payments.map((p) => p.amount_received_paise));

      if (trip.company_type_snapshot === 'LOCAL' && newChargesPaise < paidPaise) {
        throw new ValidationError(
          `Charges cannot be less than already received payments (₹${(paidPaise / 100).toFixed(2)}).`
        );
      }

      const nextPaymentState =
        trip.company_type_snapshot === 'MONTHLY'
          ? 'NOT_APPLICABLE'
          : computeLocalPaymentState(newChargesPaise, paidPaise);

      const updated = await repos.trips.update(
        tripId,
        {
          vehicle_id: vehicle.id,
          vehicle_type_snapshot: vehicle.vehicle_type,
          vehicle_number_snapshot: vehicle.vehicle_number,
          particulars: cleanParticulars,
          charges_paise: newChargesPaise,
          paid_amount_paise: paidPaise,
          payment_state: nextPaymentState
        },
        { tx }
      );

      await donePromise;
      return updated;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  /**
   * Soft-delete a trip and its payment rows atomically, then resequence remaining serial numbers in the file.
   */
  async function deleteTrip(tripId) {
    const db = await getDb();
    const tx = db.transaction(
      [STORES.TRIPS, STORES.TRIP_PAYMENTS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const trip = await repos.trips.getById(tripId, { tx });
      if (!trip) throw new NotFoundError('Trip record not found.');

      const payments = await repos.tripPayments.findByTripId(tripId, { tx });
      for (const p of payments) {
        await repos.tripPayments.softDelete(p.id, { tx });
      }
      await repos.trips.softDelete(tripId, { tx });

      const siblings = (await repos.trips.findByDailyFile(trip.daily_trip_file_id, { tx }))
        .filter((t) => t.id !== tripId)
        .sort((a, b) => a.serial_number - b.serial_number);

      for (let i = 0; i < siblings.length; i += 1) {
        const expectedSr = i + 1;
        if (siblings[i].serial_number !== expectedSr) {
          await repos.trips.update(siblings[i].id, { serial_number: expectedSr }, { tx });
        }
      }

      await donePromise;
      return true;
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
    listAvailableYears,
    getYearMonthSummaries,
    listDailyFilesInMonth,
    findFilesByEntryDate,
    createDailyFile,
    renameDailyFile,
    changeDailyFileEntryDate,
    deleteDailyFile,
    getDailyFileDetails,
    addTrip,
    updateTrip,
    deleteTrip
  };
}
