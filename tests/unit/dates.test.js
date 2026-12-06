import { describe, expect, it } from 'vitest';
import {
  compareDateStrings,
  formatDisplayDate,
  getLastDateOfMonthString,
  isDateInRangeInclusive,
  isLeapYear,
  parseDateString
} from '../../src/utils/dates.js';
import { ValidationError } from '../../src/utils/errors.js';

describe('date utilities', () => {
  it('handles leap years and last calendar day of each month', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2027)).toBe(false);
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);

    expect(getLastDateOfMonthString(2027, 1)).toBe('2027-01-31');
    expect(getLastDateOfMonthString(2027, 2)).toBe('2027-02-28');
    expect(getLastDateOfMonthString(2028, 2)).toBe('2028-02-29');
    expect(getLastDateOfMonthString(2026, 4)).toBe('2026-04-30');
  });

  it('validates canonical YYYY-MM-DD dates strictly', () => {
    expect(parseDateString('2026-12-05')).toEqual({ year: 2026, month: 12, day: 5 });
    expect(() => parseDateString('2027-02-29')).toThrow(ValidationError);
    expect(() => parseDateString('05-12-2026')).toThrow(ValidationError);
  });

  it('checks inclusive date ranges and rejects inverted ranges', () => {
    expect(isDateInRangeInclusive('2026-12-01', '2026-12-01', '2026-12-31')).toBe(true);
    expect(isDateInRangeInclusive('2026-12-31', '2026-12-01', '2026-12-31')).toBe(true);
    expect(isDateInRangeInclusive('2026-11-30', '2026-12-01', '2026-12-31')).toBe(false);
    expect(() => isDateInRangeInclusive('2026-12-10', '2026-12-15', '2026-12-01')).toThrow(
      ValidationError
    );
    expect(compareDateStrings('2026-12-04', '2026-12-05')).toBe(-1);
    expect(formatDisplayDate('2026-12-05')).toBe('05/12/2026');
  });
});
