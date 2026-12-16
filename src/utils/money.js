/**
 * Canonical integer minor-unit (paise/cents) money arithmetic to prevent floating-point drift.
 */

const MINOR_FACTOR = 100;

/**
 * Convert a major-unit monetary value to integer minor units.
 * @param {number|string} value
 * @returns {number}
 */
export function toMinor(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Math.sign(num) * Number.EPSILON) * MINOR_FACTOR);
}

/**
 * Convert integer minor units back to major units.
 * @param {number} minor
 * @returns {number}
 */
export function fromMinor(minor) {
  if (!Number.isFinite(minor)) return 0;
  return Math.round(minor) / MINOR_FACTOR;
}

/**
 * Round a numeric monetary value cleanly to 2 decimal places.
 * @param {number|string} value
 * @returns {number}
 */
export function roundMoney(value) {
  return fromMinor(toMinor(value));
}

/**
 * Add two monetary amounts using minor-unit integer arithmetic.
 * @param {number|string} a
 * @param {number|string} b
 * @returns {number}
 */
export function addMoney(a, b) {
  return fromMinor(toMinor(a) + toMinor(b));
}

/**
 * Subtract monetary amount b from a using minor-unit integer arithmetic.
 * @param {number|string} a
 * @param {number|string} b
 * @returns {number}
 */
export function subMoney(a, b) {
  return fromMinor(toMinor(a) - toMinor(b));
}

/**
 * Sum an iterable of monetary values without floating-point accumulation drift.
 * @param {Array<number|string>} values
 * @returns {number}
 */
export function sumMoney(values = []) {
  let totalMinor = 0;
  for (const v of values) {
    totalMinor += toMinor(v);
  }
  return fromMinor(totalMinor);
}

/**
 * Multiply a unit price by quantity (quantity may be fractional, e.g. mutual fund units).
 * @param {number|string} unitPrice
 * @param {number|string} quantity
 * @returns {number}
 */
export function multiplyMoney(unitPrice, quantity) {
  const p = Number(unitPrice);
  const q = Number(quantity);
  if (!Number.isFinite(p) || !Number.isFinite(q)) return 0;
  return roundMoney(p * q);
}

/**
 * Check whether an amount has non-zero fractional minor units.
 * @param {number|string} value
 * @returns {boolean}
 */
export function hasFractionalMinor(value) {
  const minor = Math.abs(toMinor(value));
  return minor % MINOR_FACTOR !== 0;
}
