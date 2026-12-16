import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransactionModal from './TransactionModal';

const accounts = [
  { id: 'acc-1', name: 'Bank Savings', type: 'savings', balance: 5000 },
  { id: 'acc-2', name: 'Credit Card', type: 'credit', balance: 1000 },
];
const categories = ['Food & Dining', 'Shopping', 'Other'];

describe('TransactionModal (P0-1 regression)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('preserves existing person tag when editing another field', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onClose = vi.fn();

    render(
      <TransactionModal
        isOpen={true}
        onClose={onClose}
        onSave={onSave}
        accounts={accounts}
        categories={categories}
        transaction={{
          id: 'tx-1',
          type: 'expense',
          amount: 250,
          merchant: 'Coffee Shop',
          description: 'Coffee Shop',
          category: 'Food & Dining',
          accountId: 'acc-1',
          date: '2026-09-10',
          notes: 'Latte',
          person: 'Riya',
        }}
      />
    );

    const descInput = screen.getByLabelText(/Merchant \/ Description/i);
    await user.clear(descInput);
    await user.type(descInput, 'Updated Coffee Shop');

    await user.click(screen.getByRole('button', { name: /Save Transaction/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        merchant: 'Updated Coffee Shop',
        person: 'Riya',
      })
    );
  });

  it('preserves toAccountId when editing a transfer', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();

    render(
      <TransactionModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={onSave}
        accounts={accounts}
        categories={categories}
        transaction={{
          id: 'tx-2',
          type: 'transfer',
          amount: 1000,
          merchant: 'Card Repayment',
          accountId: 'acc-1',
          toAccountId: 'acc-2',
          date: '2026-09-10',
          person: 'Self',
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: /Save Transaction/i }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'transfer',
        accountId: 'acc-1',
        toAccountId: 'acc-2',
        person: 'Self',
      })
    );
  });

  it('validates destination account when switching from expense to transfer', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();

    render(
      <TransactionModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={onSave}
        accounts={accounts}
        categories={categories}
        transaction={{
          id: 'tx-3',
          type: 'expense',
          amount: 500,
          merchant: 'Dinner',
          category: 'Food & Dining',
          accountId: 'acc-1',
          date: '2026-09-10',
        }}
      />
    );

    await user.click(screen.getByRole('tab', { name: /transfer/i }));
    await user.click(screen.getByRole('button', { name: /Save Transaction/i }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(/Destination account is required/i)).toBeInTheDocument();
  });
});
