import React, { Suspense, lazy } from 'react';
import { Routes, Route } from 'react-router-dom';
import AppLayout from '@/components/layout/AppLayout';
import ScrollToTop from '@/components/layout/ScrollToTop';
import PageLoader from '@/components/ui/PageLoader';
import { useCapacitor } from '@/utils/useCapacitor';

const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const TransactionsPage = lazy(() => import('@/pages/TransactionsPage'));
const AccountsPage = lazy(() => import('@/pages/AccountsPage'));
const AnalyticsPage = lazy(() => import('@/pages/AnalyticsPage'));
const BudgetsPage = lazy(() => import('@/pages/BudgetsPage'));
const InvestmentsPage = lazy(() => import('@/pages/InvestmentsPage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));
const PlanPage = lazy(() => import('@/pages/PlanPage'));
const MorePage = lazy(() => import('@/pages/MorePage'));
const LearnPage = lazy(() => import('@/pages/LearnPage'));
const AssistantPage = lazy(() => import('@/pages/AssistantPage'));
const ImportPage = lazy(() => import('@/pages/ImportPage'));
const LoginPage = lazy(() => import('@/pages/LoginPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));

export default function App() {
  useCapacitor();

  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/accounts" element={<AccountsPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/plan" element={<PlanPage />} />
            <Route path="/more" element={<MorePage />} />
            <Route path="/learn" element={<LearnPage />} />
            <Route path="/assistant" element={<AssistantPage />} />
            <Route path="/imports/new" element={<ImportPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/budgets" element={<BudgetsPage />} />
            <Route path="/investments" element={<InvestmentsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}
