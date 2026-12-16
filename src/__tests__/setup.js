import React from 'react';
import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// jsdom in Vitest doesn't always expose localStorage on globalThis — polyfill it.
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(String(k)),
    clear: () => store.clear(),
    get length() {
      return store.size;
    },
    key: (i) => [...store.keys()][i] ?? null,
  };
}

if (typeof globalThis.crypto === 'undefined') {
  // Minimal fallback for generateId in tests.
  globalThis.crypto = { randomUUID: () => `test-${Math.random().toString(36).slice(2)}` };
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// Provide non-zero container dimensions for Recharts ResponsiveContainer in jsdom.
vi.mock('recharts', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    ResponsiveContainer: ({ children, width = 800, height = 300 }) =>
      React.createElement(
        'div',
        {
          style: {
            width: typeof width === 'number' ? width : 800,
            height: typeof height === 'number' ? height : 300,
          },
        },
        React.isValidElement(children) ? React.cloneElement(children, { width: 800, height: 300 }) : children
      ),
  };
});
