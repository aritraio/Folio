import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DataProvider } from '@/contexts/DataContext';
import { initStorage, switchDemoProfile } from '@/services/storage';

vi.mock('@/services/cloud', () => ({
  api: vi.fn(),
  cloudStatus: vi.fn(() => new Promise(() => {})),
}));

import TransactionsPage from '@/pages/TransactionsPage';
import AccountsPage from '@/pages/AccountsPage';
import AnalyticsPage from '@/pages/AnalyticsPage';
import BudgetsPage from '@/pages/BudgetsPage';
import InvestmentsPage from '@/pages/InvestmentsPage';
import SettingsPage from '@/pages/SettingsPage';
import DashboardPage from '@/pages/DashboardPage';
import PlanPage from '@/pages/PlanPage';
import MorePage from '@/pages/MorePage';
import LearnPage from '@/pages/LearnPage';
import AssistantPage from '@/pages/AssistantPage';
import ImportPage from '@/pages/ImportPage';
import LoginPage from '@/pages/LoginPage';
import NotFoundPage from '@/pages/NotFoundPage';

function renderWithProviders(ui) {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <DataProvider>{ui}</DataProvider>
    </MemoryRouter>
  );
}

describe('All Pages Render for all demo profiles', () => {
  beforeEach(() => {
    localStorage.clear();
    initStorage();
  });

  const profiles = ['sagnik', 'sourav', 'ankita'];

  profiles.forEach((profileId) => {
    describe(`Profile: ${profileId}`, () => {
      beforeEach(() => {
        switchDemoProfile(profileId);
      });

      it('renders DashboardPage without throwing', () => {
        expect(() => renderWithProviders(<DashboardPage />)).not.toThrow();
      });

      it('renders TransactionsPage without throwing', () => {
        expect(() => renderWithProviders(<TransactionsPage />)).not.toThrow();
      });

      it('renders AccountsPage without throwing', () => {
        expect(() => renderWithProviders(<AccountsPage />)).not.toThrow();
      });

      it('renders AnalyticsPage without throwing', () => {
        expect(() => renderWithProviders(<AnalyticsPage />)).not.toThrow();
      });

      it('renders BudgetsPage without throwing', () => {
        expect(() => renderWithProviders(<BudgetsPage />)).not.toThrow();
      });

      it('renders InvestmentsPage without throwing', () => {
        expect(() => renderWithProviders(<InvestmentsPage />)).not.toThrow();
      });

      it('renders SettingsPage without throwing', () => {
        expect(() => renderWithProviders(<SettingsPage />)).not.toThrow();
      });

      it('renders PlanPage without throwing', () => {
        expect(() => renderWithProviders(<PlanPage />)).not.toThrow();
      });

      it('renders MorePage without throwing', () => {
        expect(() => renderWithProviders(<MorePage />)).not.toThrow();
      });

      it('renders LearnPage without throwing', () => {
        expect(() => renderWithProviders(<LearnPage />)).not.toThrow();
      });

      it('renders AssistantPage without throwing', () => {
        expect(() => renderWithProviders(<AssistantPage />)).not.toThrow();
      });

      it('renders ImportPage without throwing', () => {
        expect(() => renderWithProviders(<ImportPage />)).not.toThrow();
      });

      it('renders LoginPage without throwing', () => {
        expect(() => renderWithProviders(<LoginPage />)).not.toThrow();
      });

      it('renders NotFoundPage without throwing', () => {
        expect(() => renderWithProviders(<NotFoundPage />)).not.toThrow();
      });
    });
  });
});
