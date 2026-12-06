import { compareDateStrings, isDateInRangeInclusive } from '../../utils/dates.js';
import { ValidationError } from '../../utils/errors.js';
import { sumPaise } from '../../utils/money.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireValidDate } from '../../utils/validators.js';

export function createTripReportService({ repos }) {
  async function searchTrips({
    startDate = '',
    endDate = '',
    vehicleId = 'ALL',
    companyQuery = '',
    companyType = 'ALL',
    paymentStatus = 'ALL',
    paymentMethod = 'ALL'
  } = {}) {
    const cleanStart = normalizeText(startDate);
    const cleanEnd = normalizeText(endDate);
    if (cleanStart) requireValidDate(cleanStart, 'Start Date');
    if (cleanEnd) requireValidDate(cleanEnd, 'End Date');
    if (cleanStart && cleanEnd && compareDateStrings(cleanEnd, cleanStart) < 0) {
      throw new ValidationError('End Date must not precede Start Date.');
    }

    const [allTrips, allFiles, allPayments] = await Promise.all([
      repos.trips.getAll(),
      repos.dailyTripFiles.getAll(),
      repos.tripPayments.getAll()
    ]);

    const filesById = new Map(allFiles.map((f) => [f.id, f]));
    const paymentsByTrip = new Map();
    for (const p of allPayments) {
      if (!paymentsByTrip.has(p.trip_id)) paymentsByTrip.set(p.trip_id, []);
      paymentsByTrip.get(p.trip_id).push(p);
    }

    const queryLower = normalizeText(companyQuery).toLowerCase();

    const rows = allTrips
      .map((trip) => {
        const payments = (paymentsByTrip.get(trip.id) || []).sort((a, b) =>
          a.payment_date < b.payment_date ? -1 : a.payment_date > b.payment_date ? 1 : 0
        );
        const paidPaise = sumPaise(payments.map((p) => p.amount_received_paise));
        const remainingPaise =
          trip.company_type_snapshot === 'MONTHLY'
            ? 0
            : Math.max(0, trip.charges_paise - paidPaise);
        const parentFile = filesById.get(trip.daily_trip_file_id);
        return {
          ...trip,
          file_name: parentFile?.file_name || '',
          paid_amount_paise: paidPaise,
          remaining_paise: remainingPaise,
          payments
        };
      })
      .filter((trip) => {
        if (cleanStart && cleanEnd) {
          if (!isDateInRangeInclusive(trip.entry_date, cleanStart, cleanEnd)) return false;
        } else if (cleanStart && compareDateStrings(trip.entry_date, cleanStart) < 0) {
          return false;
        } else if (cleanEnd && compareDateStrings(trip.entry_date, cleanEnd) > 0) {
          return false;
        }

        if (vehicleId !== 'ALL' && trip.vehicle_id !== vehicleId) return false;
        if (companyType !== 'ALL' && trip.company_type_snapshot !== companyType) return false;
        if (paymentStatus !== 'ALL' && trip.payment_state !== paymentStatus) return false;

        if (paymentMethod !== 'ALL') {
          const hasMethod = trip.payments.some((p) => p.payment_method === paymentMethod);
          if (!hasMethod) return false;
        }

        if (queryLower) {
          const codeMatch = (trip.company_code_snapshot || '').toLowerCase().includes(queryLower);
          const nameMatch = (trip.company_name_snapshot || '').toLowerCase().includes(queryLower);
          const partMatch = (trip.particulars || '').toLowerCase().includes(queryLower);
          if (!codeMatch && !nameMatch && !partMatch) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (a.entry_date !== b.entry_date) return a.entry_date < b.entry_date ? 1 : -1;
        return (a.serial_number || 0) - (b.serial_number || 0);
      });

    const totalChargesPaise = sumPaise(rows.map((r) => r.charges_paise));
    const totalPaidPaise = sumPaise(
      rows.filter((r) => r.company_type_snapshot === 'LOCAL').map((r) => r.paid_amount_paise)
    );
    const totalPendingPaise = sumPaise(
      rows.filter((r) => r.company_type_snapshot === 'LOCAL').map((r) => r.remaining_paise)
    );
    const totalMonthlyChargesPaise = sumPaise(
      rows.filter((r) => r.company_type_snapshot === 'MONTHLY').map((r) => r.charges_paise)
    );

    return {
      rows,
      summary: {
        tripCount: rows.length,
        totalChargesPaise,
        totalPaidPaise,
        totalPendingPaise,
        totalMonthlyChargesPaise
      }
    };
  }

  /**
   * Payment receipts grouped/filtered strictly by `payment_date` (independent of trip `entry_date` and `created_at`).
   */
  async function getPaymentReceiptsReport({
    startDate = '',
    endDate = '',
    paymentMethod = 'ALL'
  } = {}) {
    const cleanStart = normalizeText(startDate);
    const cleanEnd = normalizeText(endDate);
    if (cleanStart) requireValidDate(cleanStart, 'Start Date');
    if (cleanEnd) requireValidDate(cleanEnd, 'End Date');
    if (cleanStart && cleanEnd && compareDateStrings(cleanEnd, cleanStart) < 0) {
      throw new ValidationError('End Date must not precede Start Date.');
    }

    const [allPayments, allTrips] = await Promise.all([
      repos.tripPayments.getAll(),
      repos.trips.getAll()
    ]);

    const tripsById = new Map(allTrips.map((t) => [t.id, t]));

    const rows = allPayments
      .filter((p) => {
        if (cleanStart && cleanEnd) {
          if (!isDateInRangeInclusive(p.payment_date, cleanStart, cleanEnd)) return false;
        } else if (cleanStart && compareDateStrings(p.payment_date, cleanStart) < 0) {
          return false;
        } else if (cleanEnd && compareDateStrings(p.payment_date, cleanEnd) > 0) {
          return false;
        }

        if (paymentMethod !== 'ALL' && p.payment_method !== paymentMethod) return false;
        return tripsById.has(p.trip_id);
      })
      .map((p) => {
        const trip = tripsById.get(p.trip_id);
        return {
          ...p,
          trip_entry_date: trip.entry_date,
          trip_created_at: trip.created_at,
          company_code: trip.company_code_snapshot,
          company_name: trip.company_name_snapshot,
          vehicle_number: trip.vehicle_number_snapshot,
          trip_charges_paise: trip.charges_paise
        };
      })
      .sort((a, b) => {
        if (a.payment_date !== b.payment_date) return a.payment_date < b.payment_date ? 1 : -1;
        return a.created_at < b.created_at ? 1 : -1;
      });

    const totalReceivedPaise = sumPaise(rows.map((r) => r.amount_received_paise));
    const cashTotalPaise = sumPaise(
      rows.filter((r) => r.payment_method === 'CASH').map((r) => r.amount_received_paise)
    );
    const upiTotalPaise = sumPaise(
      rows.filter((r) => r.payment_method === 'UPI').map((r) => r.amount_received_paise)
    );

    return {
      rows,
      summary: {
        receiptCount: rows.length,
        totalReceivedPaise,
        cashTotalPaise,
        upiTotalPaise
      }
    };
  }

  /**
   * Calculate historical pending balances for LOCAL trips as of a given calendar date (`asOfDate`):
   * includes trips with `entry_date <= asOfDate`, subtracting only payments with `payment_date <= asOfDate`.
   */
  async function getPendingAsOfDateReport(asOfDate) {
    const validAsOf = requireValidDate(asOfDate, 'As-Of Date');
    const [allTrips, allPayments] = await Promise.all([
      repos.trips.getAll(),
      repos.tripPayments.getAll()
    ]);

    const paymentsUpToDateByTrip = new Map();
    for (const p of allPayments) {
      if (compareDateStrings(p.payment_date, validAsOf) <= 0) {
        if (!paymentsUpToDateByTrip.has(p.trip_id)) {
          paymentsUpToDateByTrip.set(p.trip_id, []);
        }
        paymentsUpToDateByTrip.get(p.trip_id).push(p);
      }
    }

    const rows = allTrips
      .filter(
        (t) =>
          t.company_type_snapshot === 'LOCAL' &&
          compareDateStrings(t.entry_date, validAsOf) <= 0
      )
      .map((t) => {
        const paidAsOf = sumPaise(
          (paymentsUpToDateByTrip.get(t.id) || []).map((p) => p.amount_received_paise)
        );
        const pendingAsOf = Math.max(0, t.charges_paise - paidAsOf);
        return {
          ...t,
          paid_as_of_paise: paidAsOf,
          pending_as_of_paise: pendingAsOf
        };
      })
      .filter((r) => r.pending_as_of_paise > 0)
      .sort((a, b) => (a.entry_date < b.entry_date ? 1 : -1));

    return {
      asOfDate: validAsOf,
      rows,
      totalPendingPaise: sumPaise(rows.map((r) => r.pending_as_of_paise))
    };
  }

  return {
    searchTrips,
    getPaymentReceiptsReport,
    getPendingAsOfDateReport
  };
}
