import { workspace } from '@/services/workspace';
import { CURRENCIES, LEGACY_STORAGE_KEYS, STORAGE_KEYS } from '@/constants/finance';
import { hasFractionalMinor } from './money';

/**
 * Currency formatting utilities for Folio.
 * INR-first, currency-aware via settings (INR/USD/EUR).
 * Caches Intl.NumberFormat instances and resolved settings to avoid tight-loop parsing.
 */

const formatterCache = new Map();
let cachedSettingsRaw = undefined;
let cachedSettingsParsed = { currency: 'INR', hideAmounts: false };

function getFormatter(locale, fractionDigits) {
  const key = `${locale}|${fractionDigits}`;
  let fmt = formatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, {
      maximumFractionDigits: fractionDigits,
      minimumFractionDigits: fractionDigits,
    });
    formatterCache.set(key, fmt);
  }
  return fmt;
}

export function setFormatterSettings(settings) {
  if (!settings || typeof settings !== 'object') return;
  cachedSettingsParsed = {
    currency:
      typeof settings.currency === 'string' && CURRENCIES[settings.currency] ? settings.currency : 'INR',
    hideAmounts: !!settings.hideAmounts,
  };
  cachedSettingsRaw = null;
}

export function invalidateFormatterCache() {
  cachedSettingsRaw = undefined;
}

function readCachedSettings() {
  try {
    if (typeof localStorage === 'undefined') return cachedSettingsParsed;
    const raw = workspace.getItem(STORAGE_KEYS.SETTINGS) ?? workspace.getItem(LEGACY_STORAGE_KEYS.SETTINGS);
    if (raw === cachedSettingsRaw) return cachedSettingsParsed;
    if (!raw) {
      cachedSettingsRaw = raw;
      cachedSettingsParsed = { currency: 'INR', hideAmounts: false };
      return cachedSettingsParsed;
    }
    const s = JSON.parse(raw);
    cachedSettingsRaw = raw;
    cachedSettingsParsed = {
      currency: s && typeof s.currency === 'string' && CURRENCIES[s.currency] ? s.currency : 'INR',
      hideAmounts: !!(s && s.hideAmounts),
    };
    return cachedSettingsParsed;
  } catch {
    return cachedSettingsParsed;
  }
}

export function resolveCurrency(explicit) {
  if (explicit && CURRENCIES[explicit]) return explicit;
  return readCachedSettings().currency;
}

export function getCurrencySymbol(currency) {
  const code = resolveCurrency(currency);
  return CURRENCIES[code].symbol;
}

export function getCurrencyLocale(currency) {
  const code = resolveCurrency(currency);
  return CURRENCIES[code].locale;
}

/**
 * Format a number as standard currency.
 * Preserves paise/cents (2 decimals) automatically when amount has a fractional part,
 * unless maximumFractionDigits is explicitly specified.
 */
export function formatMoney(amount, options = {}) {
  if (!options.ignorePrivacy && readCachedSettings().hideAmounts) return '••••';
  const currency = resolveCurrency(options.currency);
  const { showSymbol = true } = options;

  if (amount === undefined || amount === null || Number.isNaN(Number(amount))) {
    return showSymbol ? `${CURRENCIES[currency].symbol}0` : '0';
  }

  const num = Number(amount);
  const fractionDigits =
    options.maximumFractionDigits !== undefined
      ? options.maximumFractionDigits
      : hasFractionalMinor(num)
        ? 2
        : 0;

  const locale = CURRENCIES[currency].locale;
  const formatted = getFormatter(locale, fractionDigits).format(Math.abs(num));

  const sign = num < 0 ? '−' : '';
  const symbol = showSymbol ? CURRENCIES[currency].symbol : '';

  return `${sign}${symbol}${formatted}`;
}

/**
 * Format a number as standard currency (delegates to formatMoney for settings awareness).
 */
export function formatINR(amount, options = {}) {
  if (options.currency) return formatMoney(amount, options);
  return formatMoney(amount, { ...options, currency: resolveCurrency() });
}

/**
 * Format large numbers compactly.
 * INR: 842350 -> "₹8.42L", 12500000 -> "₹1.25Cr", 45000 -> "₹45K"
 * USD/EUR: uses K/M compact notation.
 */
export function formatCompact(amount, options = {}) {
  if (!options.ignorePrivacy && readCachedSettings().hideAmounts) return '••••';
  const currency = resolveCurrency(options.currency);
  if (amount === undefined || amount === null || Number.isNaN(Number(amount))) {
    return `${CURRENCIES[currency].symbol}0`;
  }

  const num = Number(amount);
  const absAmount = Math.abs(num);
  const sign = num < 0 ? '−' : '';
  const symbol = CURRENCIES[currency].symbol;

  if (currency === 'INR') {
    if (absAmount >= 10000000) {
      const inCr = (absAmount / 10000000).toFixed(2);
      return `${sign}${symbol}${parseFloat(inCr)}Cr`;
    }
    if (absAmount >= 100000) {
      const inLakh = (absAmount / 100000).toFixed(2);
      return `${sign}${symbol}${parseFloat(inLakh)}L`;
    }
    if (absAmount >= 1000) {
      const inK = (absAmount / 1000).toFixed(1);
      return `${sign}${symbol}${parseFloat(inK)}K`;
    }
    return formatMoney(amount, { currency, maximumFractionDigits: 0 });
  }

  if (absAmount >= 1000000) {
    return `${sign}${symbol}${parseFloat((absAmount / 1000000).toFixed(2))}M`;
  }
  if (absAmount >= 1000) {
    return `${sign}${symbol}${parseFloat((absAmount / 1000).toFixed(1))}K`;
  }
  return formatMoney(amount, { currency, maximumFractionDigits: 0 });
}

/**
 * Format a number as percentage string with sign.
 */
export function formatPercent(value, decimals = 2) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) {
    return '0.00%';
  }

  const num = Number(value);
  const sign = num > 0 ? '+' : num < 0 ? '' : '';
  return `${sign}${num.toFixed(decimals)}%`;
}

/**
 * Format monetary change with explicit prefix sign (+ or -).
 */
export function formatChange(amount, options = {}) {
  const currency = resolveCurrency(options.currency);
  if (amount === undefined || amount === null || Number.isNaN(Number(amount))) {
    return `${CURRENCIES[currency].symbol}0`;
  }
  if (readCachedSettings().hideAmounts && !options.ignorePrivacy) return '••••';

  if (Number(amount) === 0) return `${CURRENCIES[currency].symbol}0`;

  const sign = Number(amount) > 0 ? '+' : '−';
  const formatted = formatMoney(Math.abs(Number(amount)), { ...options, currency });
  return `${sign}${formatted}`;
}
