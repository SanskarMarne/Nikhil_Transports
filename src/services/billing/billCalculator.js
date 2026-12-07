import { ValidationError } from '../../utils/errors.js';
import { amountInWordsINR, sumPaise } from '../../utils/money.js';

/**
 * Compute authoritative integer-paise totals and Indian currency words for Local & Monthly Bills.
 * @param {{ previousBalancePaise?: number, itemAmountsPaise: number[] }} params
 */
export function calculateBillTotals({ previousBalancePaise = 0, itemAmountsPaise = [] }) {
  if (!Number.isSafeInteger(previousBalancePaise) || previousBalancePaise < 0) {
    throw new ValidationError('Previous Balance must be a non-negative integer paise amount.');
  }

  const currentBillAmountPaise = sumPaise(itemAmountsPaise);
  const totalAmountPaise = previousBalancePaise + currentBillAmountPaise;
  if (!Number.isSafeInteger(totalAmountPaise)) {
    throw new ValidationError('Total bill amount exceeds safe integer range.');
  }

  return {
    previous_balance_paise: previousBalancePaise,
    current_bill_amount_paise: currentBillAmountPaise,
    total_amount_paise: totalAmountPaise,
    amount_in_words_snapshot: amountInWordsINR(totalAmountPaise)
  };
}
