import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

const ROUTE_TITLES = {
  '/': 'Overview',
  '/transactions': 'Activity',
  '/accounts': 'Accounts',
  '/plan': 'Plan',
  '/analytics': 'Insights',
  '/investments': 'Investments',
  '/budgets': 'Budgets',
  '/assistant': 'Assistant',
  '/learn': 'Learn',
  '/imports/new': 'Import statement',
  '/settings': 'Settings',
  '/login': 'Cloud account',
  '/more': 'More',
};

export function getRouteTitle(pathname) {
  return ROUTE_TITLES[pathname] || 'Page not found';
}

/**
 * Scroll to top on route change, update document title, and manage SPA focus/announcements.
 */
export default function ScrollToTop() {
  const { pathname, search } = useLocation();
  const lesson = pathname === '/learn' ? search : '';
  const isInitialMount = useRef(true);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const title = getRouteTitle(pathname);
    document.title = `${title} — Folio`;

    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
      } catch {
        /* jsdom fallback */
      }
    }

    const main = document.getElementById('main-content');
    if (main) {
      main.setAttribute('tabindex', '-1');
      if (!isInitialMount.current) {
        main.focus({ preventScroll: true });
      }
    }

    if (!isInitialMount.current) {
      setAnnouncement(`Navigated to ${title}`);
    }
    isInitialMount.current = false;
  }, [pathname, lesson]);

  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {announcement}
    </div>
  );
}
