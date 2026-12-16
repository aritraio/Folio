import React, { useState } from 'react';
import { formatMoney } from '@/utils/formatCurrency';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import TransactionRow from './TransactionRow';
import EmptyState from '@/components/ui/EmptyState';

export default function TransactionTable({ transactions, onEdit, onDelete, accounts }) {
  const [pendingDelete, setPendingDelete] = useState(null);
  const [sortConfig, setSortConfig] = useState({ key: 'date', direction: 'desc' });

  // Account lookup helper for row
  const getAccountName = (accountId) => {
    const acc = accounts.find((a) => a.id === accountId);
    return acc ? acc.name : accountId;
  };

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const sortedTransactions = [...transactions].sort((a, b) => {
    if (sortConfig.key === 'date') {
      const dateA = new Date(a.date).getTime();
      const dateB = new Date(b.date).getTime();
      return sortConfig.direction === 'asc' ? dateA - dateB : dateB - dateA;
    }
    if (sortConfig.key === 'amount') {
      const amountA = Math.abs(a.amount);
      const amountB = Math.abs(b.amount);
      return sortConfig.direction === 'asc' ? amountA - amountB : amountB - amountA;
    }
    return 0;
  });

  const SortIcon = ({ columnKey }) => {
    if (sortConfig.key !== columnKey)
      return <ArrowUpDown className="w-3 h-3 text-[var(--color-text-tertiary)]" aria-hidden="true" />;
    return sortConfig.direction === 'asc' ? (
      <ArrowUp
        className="w-3 h-3 text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
        aria-hidden="true"
      />
    ) : (
      <ArrowDown
        className="w-3 h-3 text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
        aria-hidden="true"
      />
    );
  };

  const getAriaSort = (columnKey) => {
    if (sortConfig.key !== columnKey) return 'none';
    return sortConfig.direction === 'asc' ? 'ascending' : 'descending';
  };

  if (transactions.length === 0) {
    return (
      <div className="card p-8 md:p-12">
        <EmptyState
          title="No transactions found"
          description="We couldn't find any transactions matching your filters."
        />
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <ul className="v-mobile-transactions list-none m-0 p-0" aria-label="Transactions">
        {sortedTransactions.map((tx) => (
          <li className="v-transaction-mobile" key={tx.id}>
            <div className="v-row">
              <strong className="text-sm">{tx.merchant || tx.description}</strong>
              <b>
                {tx.type === 'expense' ? '−' : tx.type === 'income' ? '+' : ''}
                {formatMoney(tx.amount)}
              </b>
            </div>
            <p className="v-caption">
              {tx.date} · {tx.type === 'transfer' ? 'Transfer' : tx.category} · {getAccountName(tx.accountId)}
              {tx.person ? ` · ${tx.person}` : ''}
            </p>
            <div className="v-actions mt-3">
              <button type="button" className="v-text-link" onClick={() => onEdit(tx)}>
                Edit
              </button>
              <button type="button" className="v-text-link" onClick={() => setPendingDelete(tx.id)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        isOpen={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          onDelete(pendingDelete);
          setPendingDelete(null);
        }}
        title="Delete transaction?"
        message="This removes the transaction and reverses its balance impact, if any."
      />
      <div className="w-full overflow-x-auto v-desktop-transactions">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-tertiary)] border-b border-[var(--color-border)] dark:border-[var(--color-border)] text-xs font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider font-mono">
              <th scope="col" aria-sort={getAriaSort('date')} className="py-3 pl-4 pr-3">
                <button
                  type="button"
                  onClick={() => handleSort('date')}
                  aria-label="Sort by date"
                  className="flex items-center gap-1.5 uppercase tracking-wider font-semibold hover:text-[var(--color-text-primary)] dark:hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-text-primary)] rounded px-1 -ml-1 transition-colors"
                >
                  Date
                  <SortIcon columnKey="date" />
                </button>
              </th>
              <th scope="col" className="py-3 px-3">
                Description
              </th>
              <th scope="col" className="py-3 px-3">
                Category
              </th>
              <th scope="col" className="py-3 px-3">
                Account
              </th>
              <th scope="col" aria-sort={getAriaSort('amount')} className="py-3 px-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('amount')}
                  aria-label="Sort by amount"
                  className="inline-flex items-center justify-end gap-1.5 uppercase tracking-wider font-semibold hover:text-[var(--color-text-primary)] dark:hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-text-primary)] rounded px-1 -mr-1 transition-colors"
                >
                  Amount
                  <SortIcon columnKey="amount" />
                </button>
              </th>
              <th scope="col" className="py-3 pl-3 pr-4 text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {sortedTransactions.map((tx) => (
              <TransactionRow
                key={tx.id}
                transaction={tx}
                onEdit={onEdit}
                onDelete={onDelete}
                accountName={getAccountName(tx.accountId)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
