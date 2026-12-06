import { ValidationError } from './errors.js';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

/**
 * Return true if the given Gregorian year is a leap year.
 * @param {number} year
 * @returns {boolean}
 */
export function isLeapYear(year) {
  if (!Number.isInteger(year) || year < 1) {
    throw new ValidationError('Invalid year.');
  }
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Return the last calendar day (28-31) for a 1-indexed month (1=Jan..12=Dec).
 * @param {number} year
 * @param {number} month 1..12
 * @returns {number}
 */
export function getLastDayNumberOfMonth(year, month) {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new ValidationError('Month must be between 1 and 12.');
  }
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

/**
 * Return the last calendar date of a month as YYYY-MM-DD.
 * @param {number} year
 * @param {number} month 1..12
 * @returns {string}
 */
export function getLastDateOfMonthString(year, month) {
  const day = getLastDayNumberOfMonth(year, month);
  return formatDateParts(year, month, day);
}

/**
 * Format year, month (1..12), day into canonical YYYY-MM-DD.
 */
export function formatDateParts(year, month, day) {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parse and validate a canonical YYYY-MM-DD business date string.
 * @param {string} dateStr
 * @returns {{ year: number, month: number, day: number }}
 */
export function parseDateString(dateStr) {
  if (typeof dateStr !== 'string') {
    throw new ValidationError('Date must be a YYYY-MM-DD string.');
  }
  const match = DATE_PATTERN.exec(dateStr.trim());
  if (!match) {
    throw new ValidationError(`Invalid date format "${dateStr}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) {
    throw new ValidationError(`Invalid month in date "${dateStr}".`);
  }
  const maxDay = getLastDayNumberOfMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new ValidationError(`Invalid day in date "${dateStr}".`);
  }
  return { year, month, day };
}

export function isValidDateString(dateStr) {
  try {
    parseDateString(dateStr);
    return true;
  } catch {
    return false;
  }
}

/**
 * Return today's date in the device's local timezone as YYYY-MM-DD.
 * @param {Date} [now]
 * @returns {string}
 */
export function getTodayLocalDateString(now = new Date()) {
  return formatDateParts(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/**
 * Return current UTC ISO-8601 timestamp string for created_at / updated_at.
 * @param {Date} [now]
 * @returns {string}
 */
export function nowIsoString(now = new Date()) {
  return now.toISOString();
}

/**
 * Format YYYY-MM-DD into Indian display format DD/MM/YYYY.
 * @param {string} dateStr
 * @returns {string}
 */
export function formatDisplayDate(dateStr) {
  const { year, month, day } = parseDateString(dateStr);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

/**
 * Get English month name for 1..12.
 * @param {number} month
 * @returns {string}
 */
export function getMonthName(month) {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new ValidationError('Month must be between 1 and 12.');
  }
  return MONTH_NAMES[month - 1];
}

/**
 * Compare two YYYY-MM-DD dates lexicographically (<0, 0, >0).
 */
export function compareDateStrings(a, b) {
  parseDateString(a);
  parseDateString(b);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Check if targetDate is within [startDate, endDate] inclusive.
 */
export function isDateInRangeInclusive(targetDate, startDate, endDate) {
  if (compareDateStrings(endDate, startDate) < 0) {
    throw new ValidationError('End date must not precede start date.');
  }
  return compareDateStrings(targetDate, startDate) >= 0 && compareDateStrings(targetDate, endDate) <= 0;
}

/**
 * Compute device-local end-of-day epoch milliseconds (23:59:59.999) for a YYYY-MM-DD date.
 */
export function getLocalEndOfDayMs(dateStr) {
  const { year, month, day } = parseDateString(dateStr);
  return new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
}
