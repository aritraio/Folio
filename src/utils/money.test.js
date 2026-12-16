import { describe, it, expect } from 'vitest';
import { addMoney, subMoney, sumMoney, toMinor, fromMinor, roundMoney } from './money.js';
import { formatMoney } from './formatCurrency.js';

describe('money minor-unit arithmetic (P1-2)', () => {
  it('avoids classic floating point drift on 0.1 + 0.2 and repeated sums', () => {
    expect(addMoney(0.1, 0.2)).toBe(0.3);
    expect(subMoney(1000, 250.25)).toBe(749.75);

    const rows = Array.from({ length: 10_000 }, () => 250.25);
    expect(sumMoney(rows)).toBe(2_502_500);
  });

  it('round-trips minor units symmetrically including negatives', () => {
    expect(toMinor(123.45)).toBe(12345);
    expect(toMinor(-123.45)).toBe(-12345);
    expect(fromMinor(toMinor(99.99))).toBe(99.99);
    expect(roundMoney(10.005)).toBe(10.01);
  });

  it('preserves paise in default formatMoney while keeping whole numbers clean', () => {
    expect(formatMoney(250.25, { currency: 'INR', ignorePrivacy: true })).toBe('₹250.25');
    expect(formatMoney(250, { currency: 'INR', ignorePrivacy: true })).toBe('₹250');
    expect(formatMoney(250.25, { currency: 'INR', maximumFractionDigits: 0, ignorePrivacy: true })).toBe(
      '₹250'
    );
  });
});
