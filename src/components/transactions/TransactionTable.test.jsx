import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransactionTable from './TransactionTable';

const accounts = [{ id: 'acc-1', name: 'Bank', type: 'savings' }];
const transactions = [
  {
    id: 'tx-1',
    date: '2026-09-01',
    merchant: 'Alpha Cafe',
    category: 'Food & Dining',
    accountId: 'acc-1',
    amount: 300,
    type: 'expense',
  },
  {
    id: 'tx-2',
    date: '2026-09-05',
    merchant: 'Beta Store',
    category: 'Shopping',
    accountId: 'acc-1',
    amount: 100,
    type: 'expense',
  },
];

describe('TransactionTable keyboard sorting & semantics (P0-3)', () => {
  it('supports keyboard sorting with Enter/Space and updates aria-sort', async () => {
    const user = userEvent.setup();
    render(
      <TransactionTable transactions={transactions} accounts={accounts} onEdit={vi.fn()} onDelete={vi.fn()} />
    );

    const dateHeader = screen.getByRole('columnheader', { name: /date/i });
    const amountHeader = screen.getByRole('columnheader', { name: /amount/i });
    expect(dateHeader).toHaveAttribute('aria-sort', 'descending');
    expect(amountHeader).toHaveAttribute('aria-sort', 'none');

    const dateSortBtn = within(dateHeader).getByRole('button', { name: /sort by date/i });
    dateSortBtn.focus();
    await user.keyboard('{Enter}');
    expect(dateHeader).toHaveAttribute('aria-sort', 'ascending');

    const amountSortBtn = within(amountHeader).getByRole('button', { name: /sort by amount/i });
    amountSortBtn.focus();
    await user.keyboard(' ');
    expect(amountHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(dateHeader).toHaveAttribute('aria-sort', 'none');
  });

  it('renders mobile transaction cards as a semantic list', () => {
    render(
      <TransactionTable transactions={transactions} accounts={accounts} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    const list = screen.getByRole('list', { name: /transactions/i });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });
});
