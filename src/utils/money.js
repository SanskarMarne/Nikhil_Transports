import { ValidationError } from './errors.js';

const MONEY_INPUT_REGEX = /^\d+(?:\.\d{1,2})?$/;

/**
 * Convert a rupee string or finite non-negative numeric input into exact integer paise.
 * Avoids binary floating-point arithmetic by parsing integer & fractional digits as strings.
 *
 * @param {string|number} input
 * @param {{ allowZero?: boolean }} [options]
 * @returns {number} Integer paise
 */
export function parseRupeesToPaise(input, options = {}) {
  const { allowZero = true } = options;

  if (input === null || input === undefined) {
    throw new ValidationError('Amount is required.');
  }

  const raw = String(input).trim().replace(/,/g, '');
  if (!raw) {
    throw new ValidationError('Amount is required.');
  }
  if (!MONEY_INPUT_REGEX.test(raw)) {
    throw new ValidationError('Amount must be a valid non-negative number with at most 2 decimal places.');
  }

  const [wholePart, fracPart = ''] = raw.split('.');
  const whole = Number(wholePart);
  const paiseFraction = Number(fracPart.padEnd(2, '0'));
  const totalPaise = whole * 100 + paiseFraction;

  if (!Number.isSafeInteger(totalPaise)) {
    throw new ValidationError('Amount exceeds supported numeric range.');
  }
  if (!allowZero && totalPaise <= 0) {
    throw new ValidationError('Amount must be greater than zero.');
  }

  return totalPaise;
}

/**
 * Sum an array of integer paise amounts safely.
 * @param {number[]} amountsPaise
 * @returns {number}
 */
export function sumPaise(amountsPaise) {
  let total = 0;
  for (const val of amountsPaise) {
    if (!Number.isSafeInteger(val) || val < 0) {
      throw new ValidationError('All line amounts must be non-negative integer paise.');
    }
    total += val;
    if (!Number.isSafeInteger(total)) {
      throw new ValidationError('Total amount exceeds safe integer range.');
    }
  }
  return total;
}

/**
 * Format integer paise as Indian numbering string with 2 decimals (e.g. "1,23,456.78")
 * without relying on locale quirks or floating-point rounding.
 * @param {number} paise
 * @returns {string}
 */
export function formatPaiseNumber(paise) {
  if (!Number.isSafeInteger(paise)) {
    throw new ValidationError('Money value must be an integer number of paise.');
  }
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, '0');

  const rupeesStr = String(rupees);
  let formattedInt;
  if (rupeesStr.length <= 3) {
    formattedInt = rupeesStr;
  } else {
    const lastThree = rupeesStr.slice(-3);
    const rest = rupeesStr.slice(0, -3);
    const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    formattedInt = `${groupedRest},${lastThree}`;
  }

  return `${negative ? '-' : ''}${formattedInt}.${cents}`;
}

/**
 * Format integer paise with the Indian Rupee symbol (₹).
 * @param {number} paise
 * @returns {string}
 */
export function formatINR(paise) {
  const formatted = formatPaiseNumber(paise);
  if (formatted.startsWith('-')) {
    return `-₹${formatted.slice(1)}`;
  }
  return `₹${formatted}`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen'
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n) {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function integerToIndianWords(n) {
  if (n === 0) return 'Zero';

  const parts = [];
  const crores = Math.floor(n / 10000000);
  const lakhs = Math.floor((n % 10000000) / 100000);
  const thousands = Math.floor((n % 100000) / 1000);
  const hundreds = Math.floor((n % 1000) / 100);
  const remainder = n % 100;

  if (crores > 0) {
    parts.push(`${integerToIndianWords(crores)} Crore`);
  }
  if (lakhs > 0) {
    parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
  }
  if (thousands > 0) {
    parts.push(`${twoDigitsToWords(thousands)} Thousand`);
  }
  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} Hundred`);
  }
  if (remainder > 0) {
    parts.push(twoDigitsToWords(remainder));
  }

  return parts.join(' ').trim();
}

/**
 * Convert non-negative integer paise to Indian currency words.
 * Example: 1500000 -> "Rupees Fifteen Thousand Only"
 * Example: 150050 -> "Rupees One Thousand Five Hundred and Fifty Paise Only"
 * @param {number} paise
 * @returns {string}
 */
export function amountInWordsINR(paise) {
  if (!Number.isSafeInteger(paise) || paise < 0) {
    throw new ValidationError('Amount in words requires a non-negative integer paise value.');
  }

  const rupees = Math.floor(paise / 100);
  const remPaise = paise % 100;

  const rupeeWords = integerToIndianWords(rupees);
  if (remPaise === 0) {
    return `Rupees ${rupeeWords} Only`;
  }
  const paiseWords = twoDigitsToWords(remPaise);
  if (rupees === 0) {
    return `${paiseWords} Paise Only`;
  }
  return `Rupees ${rupeeWords} and ${paiseWords} Paise Only`;
}
