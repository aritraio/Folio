import React from 'react';

/**
 * PageLoader — Minimal fallback displayed while lazy-loaded route chunks resolve.
 */
export default function PageLoader() {
  return (
    <div
      className="flex min-h-[40vh] items-center justify-center"
      role="status"
      aria-live="polite"
      aria-label="Loading page"
    >
      <div className="flex items-center gap-3 text-sm text-[var(--color-text-tertiary)]">
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--color-border)] border-t-[var(--color-accent)]"
          aria-hidden="true"
        />
        <span>Loading…</span>
      </div>
    </div>
  );
}
