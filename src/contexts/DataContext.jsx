import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  initStorage,
  readAllData,
  saveSettings,
  switchDemoProfile,
  subscribeToData,
} from '@/services/storage.js';
import {
  formatMoney as baseFormatMoney,
  formatINR as baseFormatINR,
  formatCompact as baseFormatCompact,
  formatChange as baseFormatChange,
  formatPercent,
  setFormatterSettings,
} from '@/utils/formatCurrency.js';

const DataContext = createContext(null);

/**
 * DataProvider — central reactive store over localStorage.
 * Reads all workspace slices in a single parse pass and exposes selector/formatter hooks.
 */
export function DataProvider({ children }) {
  const [data, setData] = useState(() => {
    initStorage();
    return readAllData();
  });

  const refresh = useCallback(() => {
    setData(readAllData());
  }, []);

  const switchProfile = useCallback((profileId) => {
    const success = switchDemoProfile(profileId);
    if (success) {
      setData(readAllData());
    }
    return success;
  }, []);

  const updateSettings = useCallback((patch) => {
    const updated = saveSettings(patch);
    setFormatterSettings(updated);
    setData(readAllData());
    return updated;
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToData(refresh);
    return unsubscribe;
  }, [refresh]);

  const value = useMemo(
    () => ({
      ...data,
      switchProfile,
      updateSettings,
      refresh,
    }),
    [data, switchProfile, updateSettings, refresh]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used within <DataProvider>');
  return ctx;
}

export function useMoney() {
  const ctx = useContext(DataContext);
  const currency = ctx?.settings?.currency || 'INR';
  const hideAmounts = !!ctx?.settings?.hideAmounts;

  return useMemo(() => {
    const withSettings = (opts = {}) => ({
      currency: opts.currency || currency,
      ...opts,
    });
    return {
      currency,
      hideAmounts,
      formatMoney: (amount, opts) =>
        hideAmounts && !opts?.ignorePrivacy ? '••••' : baseFormatMoney(amount, withSettings(opts)),
      formatINR: (amount, opts) =>
        hideAmounts && !opts?.ignorePrivacy ? '••••' : baseFormatINR(amount, withSettings(opts)),
      formatCompact: (amount, opts) =>
        hideAmounts && !opts?.ignorePrivacy ? '••••' : baseFormatCompact(amount, withSettings(opts)),
      formatChange: (amount, opts) =>
        hideAmounts && !opts?.ignorePrivacy ? '••••' : baseFormatChange(amount, withSettings(opts)),
      formatPercent,
    };
  }, [currency, hideAmounts]);
}

export function useTransactions() {
  return useData().transactions;
}

export function useAccounts() {
  return useData().accounts;
}

export function useSettings() {
  const { settings, updateSettings } = useData();
  return { settings, updateSettings };
}

export function usePlanning() {
  return useData().planning;
}

export default DataContext;
