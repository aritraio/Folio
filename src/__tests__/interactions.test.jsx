import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import axe from 'axe-core';
import { DataProvider } from '@/contexts/DataContext';
import { ToastProvider } from '@/contexts/ToastContext';
import ThemeProvider from '@/components/ThemeProvider';
import ScrollToTop from '@/components/layout/ScrollToTop';
import GlobalSearch from '@/components/layout/GlobalSearch';
import SettingsPage from '@/pages/SettingsPage';
import DashboardPage from '@/pages/DashboardPage';
import PlanPage from '@/pages/PlanPage';
import BudgetCard from '@/components/budgets/BudgetCard';
import { initStorage, eraseAllData, saveAccount, exportAllData, getAccounts } from '@/services/storage';

vi.mock('@/services/cloud', () => ({
  api: vi.fn(),
  cloudStatus: vi.fn(() => Promise.resolve({ configured: false, ai: false, user: null })),
}));

function renderApp(ui, { initialEntries = ['/'] } = {}) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <DataProvider>
        <ThemeProvider>
          <ToastProvider>{ui}</ToastProvider>
        </ThemeProvider>
      </DataProvider>
    </MemoryRouter>
  );
}

describe('UI interactions, state reactivity, and accessibility (P0-5, P1-15..P1-18, P1-20)', () => {
  beforeEach(() => {
    localStorage.clear();
    eraseAllData();
  });

  it('SettingsPage imports without unsolicited download or reload, rejects >5MB files, and supports Undo import', async () => {
    const user = userEvent.setup();
    saveAccount({ name: 'Original Bank', type: 'savings', balance: 1234 });
    const validBackup = exportAllData();
    eraseAllData();

    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const { container } = renderApp(<SettingsPage />);
    const fileInput = container.querySelector('input[type="file"]');

    // Reject >5MB file without FileReader
    const bigFile = new File(['x'], 'huge.json', { type: 'application/json' });
    Object.defineProperty(bigFile, 'size', { value: 6 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [bigFile] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Maximum backup size is 5 MB/i);

    // Valid import shows confirmation modal, does NOT auto-download
    const goodFile = new File([validBackup], 'backup.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    expect(await screen.findByRole('dialog', { name: /Confirm backup import/i })).toBeInTheDocument();
    expect(createObjectURLSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Import Backup/i }));

    expect(await screen.findByRole('status')).toHaveTextContent(/Imported 0 transactions, 1 accounts/i);
    expect(getAccounts()).toHaveLength(1);
    expect(getAccounts()[0].name).toBe('Original Bank');
    expect(createObjectURLSpy).not.toHaveBeenCalled();

    // Undo import restores previous empty workspace
    await user.click(screen.getByRole('button', { name: /Undo import/i }));
    expect(getAccounts()).toHaveLength(0);

    createObjectURLSpy.mockRestore();
    revokeObjectURLSpy.mockRestore();
  });

  it('GlobalSearch implements combobox ARIA attributes, keyboard navigation, and restores focus on close', async () => {
    const user = userEvent.setup();
    localStorage.clear();
    initStorage();

    function SearchHarness() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Search
          </button>
          <GlobalSearch isOpen={open} onClose={() => setOpen(false)} />
        </div>
      );
    }

    renderApp(<SearchHarness />);
    const trigger = screen.getByRole('button', { name: 'Open Search' });
    trigger.focus();
    await user.click(trigger);

    const combobox = screen.getByRole('combobox');
    expect(combobox).toHaveAttribute('aria-controls', 'global-search-results');
    await user.type(combobox, 'SBI');

    await waitFor(() => {
      expect(combobox).toHaveAttribute('aria-expanded', 'true');
    });

    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(0);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(combobox).toHaveAttribute('aria-activedescendant', options[0].id);

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);
    });
  });

  it('ScrollToTop updates document.title and moves focus to main on route navigation', async () => {
    const user = userEvent.setup();
    initStorage();

    renderApp(
      <>
        <ScrollToTop />
        <nav>
          <Link to="/plan">Go to Plan</Link>
        </nav>
        <main id="main-content">
          <Routes>
            <Route path="/" element={<div>Home</div>} />
            <Route path="/plan" element={<div>Plan</div>} />
          </Routes>
        </main>
      </>
    );

    expect(document.title).toBe('Overview — Folio');
    await user.click(screen.getByRole('link', { name: 'Go to Plan' }));

    await waitFor(() => {
      expect(document.title).toBe('Plan — Folio');
      expect(document.activeElement).toBe(document.getElementById('main-content'));
    });
  });

  it('passes axe accessibility checks with zero critical/serious violations on key pages and BudgetCard', async () => {
    localStorage.clear();
    initStorage();

    const { container: budgetContainer } = renderApp(
      <BudgetCard
        budget={{
          id: 'b-1',
          category: 'Food & Dining',
          limit: 5000,
          spent: 3000,
          remaining: 2000,
          percentage: 60,
          status: 'normal',
        }}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    const budgetAxe = await axe.run(budgetContainer);
    const seriousOrCritical = (res) =>
      res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(seriousOrCritical(budgetAxe)).toEqual([]);

    const { container: dashContainer } = renderApp(<DashboardPage />);
    expect(seriousOrCritical(await axe.run(dashContainer))).toEqual([]);

    const { container: planContainer } = renderApp(<PlanPage />);
    expect(seriousOrCritical(await axe.run(planContainer))).toEqual([]);

    const { container: settingsContainer } = renderApp(<SettingsPage />);
    expect(seriousOrCritical(await axe.run(settingsContainer))).toEqual([]);
  });
});
