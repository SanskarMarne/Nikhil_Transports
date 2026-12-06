import { describe, expect, it } from 'vitest';
import {
  amountInWordsINR,
  formatINR,
  formatPaiseNumber,
  parseRupeesToPaise,
  sumPaise
} from '../../src/utils/money.js';
import { ValidationError } from '../../src/utils/errors.js';

describe('money utilities (integer paise)', () => {
  it('parses decimal rupee strings without floating-point drift', () => {
    expect(parseRupeesToPaise('0')).toBe(0);
    expect(parseRupeesToPaise('19.99')).toBe(1999);
    expect(parseRupeesToPaise('3,000.5')).toBe(300050);
    expect(parseRupeesToPaise('15000')).toBe(1500000);
  });

  it('rejects invalid or negative money inputs', () => {
    expect(() => parseRupeesToPaise('')).toThrow(ValidationError);
    expect(() => parseRupeesToPaise('-100')).toThrow(ValidationError);
    expect(() => parseRupeesToPaise('12.345')).toThrow(ValidationError);
    expect(() => parseRupeesToPaise('0', { allowZero: false })).toThrow(ValidationError);
  });

  it('sums integer paise accurately for classic float problem values', () => {
    const a = parseRupeesToPaise('0.10');
    const b = parseRupeesToPaise('0.20');
    expect(sumPaise([a, b])).toBe(30);
    expect(formatINR(sumPaise([300000, 400000, 250000, 350000]))).toBe('₹13,000.00');
  });

  it('formats Indian comma grouping properly', () => {
    expect(formatPaiseNumber(123456789)).toBe('12,34,567.89');
    expect(formatINR(0)).toBe('₹0.00');
    expect(formatINR(1500000)).toBe('₹15,000.00');
  });

  it('converts paise to Indian currency words', () => {
    expect(amountInWordsINR(0)).toBe('Rupees Zero Only');
    expect(amountInWordsINR(1500000)).toBe('Rupees Fifteen Thousand Only');
    expect(amountInWordsINR(12505075)).toBe(
      'Rupees One Lakh Twenty Five Thousand Fifty and Seventy Five Paise Only'
    );
    expect(amountInWordsINR(1000000000)).toBe('Rupees One Crore Only');
  });
});
