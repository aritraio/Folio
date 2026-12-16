import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getSettings, saveSettings, subscribeToSettings } from '@/services/storage';
import DataContext from '@/contexts/DataContext';

/**
 * ThemeContext — Provides the current resolved theme ('light' | 'dark'),
 * the user's preference ('light' | 'dark' | 'system'), and a setter.
 */
const ThemeContext = createContext({
  theme: 'light',
  preference: 'system',
  setPreference: () => {},
});

export const useTheme = () => useContext(ThemeContext);

function resolveTheme(preference) {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

/**
 * ThemeProvider — Syncs with DataContext when mounted inside DataProvider,
 * and falls back to storage subscription if mounted standalone.
 */
export default function ThemeProvider({ children }) {
  const dataCtx = useContext(DataContext);
  const [standalonePref, setStandalonePref] = useState(() => getSettings().theme || 'system');
  const preference = dataCtx?.settings?.theme || standalonePref;

  const [theme, setTheme] = useState(() => resolveTheme(preference));

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    setTheme(resolveTheme(preference));
  }, [preference]);

  useEffect(() => {
    if (preference !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e) => {
      setTheme(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [preference]);

  useEffect(() => {
    if (dataCtx) return undefined;
    return subscribeToSettings(() => {
      setStandalonePref(getSettings().theme || 'system');
    });
  }, [dataCtx]);

  const setPreference = useCallback(
    (newPref) => {
      if (dataCtx?.updateSettings) {
        dataCtx.updateSettings({ theme: newPref });
      } else {
        setStandalonePref(newPref);
        saveSettings({ theme: newPref });
      }
    },
    [dataCtx]
  );

  return (
    <ThemeContext.Provider value={{ theme, preference, setPreference }}>{children}</ThemeContext.Provider>
  );
}
