import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { getTodayLocalDateString } from '../../utils/dates.js';
import { parseRupeesToPaise, sumPaise } from '../../utils/money.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireValidDate, validateEnum, validateMaxLength } from '../../utils/validators.js';

export const PAYMENT_METHODS = Object.freeze(['CASH', 'UPI']);
export const PAYMENT_STATES = Object.freeze([
  'PENDING',
  'PARTIALLY_PAID',
  'PAID',
  'NOT_APPLICABLE'
]);

/**
 * Derive authoritative LOCAL trip payment state from charges and paid amount.
 * @param {number} chargesPaise
 * @param {number} paidPaise
 * @returns {'PENDING' | 'PARTIALLY_PAID' | 'PAID'}
 */
export function computeLocalPaymentState(chargesPaise, paidPaise) {
  if (paidPaise <= 0) return 'PENDING';
  if (paidPaise >= chargesPaise) return 'PAID';
  return 'PARTIALLY_PAID';
}

export function createPaymentLedgerService({ repos, getDb = () => getDatabase() }) {
  /**
   * Record a full or partial payment against a LOCAL trip using an append-only ledger entry.
   * Preserves `payment_date` separately from the trip's `entry_date`.
   */
  async function recordPayment({
    tripId,
    paymentDate,
    paymentMethod,
    amountRupees = null,
    amountPaise = null,
    notes = ''
  }) {
    const validPaymentDate = requireValidDate(
      paymentDate || getTodayLocalDateString(),
      'Payment Date'
    );
    const method = validateEnum(paymentMethod, PAYMENT_METHODS, 'Payment Method');
    const cleanNotes = validateMaxLength(normalizeText(notes), 250, 'Payment Notes');

    const db = await getDb();
    const tx = db.transaction(
      [STORES.TRIPS, STORES.TRIP_PAYMENTS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const trip = await repos.trips.getById(tripId, { tx });
      if (!trip) {
        throw new NotFoundError('Trip record not found.');
      }
      if (trip.company_type_snapshot === 'MONTHLY' || trip.payment_state === 'NOT_APPLICABLE') {
        throw new ValidationError(
          'Daily payments are not recorded for MONTHLY companies. Use Monthly Bill instead.'
        );
      }

      const existingPayments = await repos.tripPayments.findByTripId(tripId, { tx });
      const alreadyPaidPaise = sumPaise(existingPayments.map((p) => p.amount_received_paise));
      const remainingPaise = trip.charges_paise - alreadyPaidPaise;

      if (remainingPaise <= 0) {
        throw new ConflictError('This trip is already fully paid.');
      }

      const receivedPaise =
        amountPaise !== null && amountPaise !== undefined
          ? amountPaise
          : amountRupees !== null && amountRupees !== undefined && String(amountRupees).trim() !== ''
            ? parseRupeesToPaise(amountRupees, { allowZero: false })
            : remainingPaise;

      if (!Number.isSafeInteger(receivedPaise) || receivedPaise <= 0) {
        throw new ValidationError('Payment amount must be greater than zero.');
      }
      if (receivedPaise > remainingPaise) {
        throw new ValidationError(
          `Payment exceeds remaining balance of ₹${(remainingPaise / 100).toFixed(2)}.`
        );
      }

      const paymentRecord = await repos.tripPayments.create(
        {
          trip_id: tripId,
          payment_date: validPaymentDate,
          payment_method: method,
          amount_received_paise: receivedPaise,
          notes: cleanNotes
        },
        { tx }
      );

      const newPaidPaise = alreadyPaidPaise + receivedPaise;
      const newState = computeLocalPaymentState(trip.charges_paise, newPaidPaise);

      const updatedTrip = await repos.trips.update(
        tripId,
        {
          paid_amount_paise: newPaidPaise,
          last_payment_method: method,
          payment_state: newState
        },
        { tx }
      );

      await donePromise;
      return {
        payment: paymentRecord,
        trip: updatedTrip,
        remaining_paise: updatedTrip.charges_paise - updatedTrip.paid_amount_paise
      };
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  async function getPaymentsForTrip(tripId) {
    const payments = await repos.tripPayments.findByTripId(tripId);
    return payments.sort((a, b) => {
      if (a.payment_date !== b.payment_date) {
        return a.payment_date < b.payment_date ? -1 : 1;
      }
      return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
    });
  }

  return {
    recordPayment,
    getPaymentsForTrip
  };
}
