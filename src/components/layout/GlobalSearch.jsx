import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ArrowRight, X } from 'lucide-react';
import { useData, useMoney } from '@/contexts/DataContext';
import { formatDate } from '@/utils/dateUtils';

function useDebouncedValue(value, delay = 150) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function GlobalSearch({ isOpen, onClose }) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const previousActiveRef = useRef(null);
  const { transactions, accounts, budgets, investments } = useData();
  const { formatMoney } = useMoney();

  const debouncedQuery = useDebouncedValue(query, 150);

  const accountNameById = useMemo(
    () => new Map(accounts.map((a) => [a.id, (a.name || '').toLowerCase()])),
    [accounts]
  );

  const results = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return { transactions: [], accounts: [], budgets: [], investments: [] };

    const txMatches = [];
    for (const t of transactions) {
      const accName = accountNameById.get(t.accountId) || '';
      if (
        t.merchant?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q) ||
        t.category?.toLowerCase().includes(q) ||
        t.person?.toLowerCase().includes(q) ||
        t.notes?.toLowerCase().includes(q) ||
        accName.includes(q)
      ) {
        txMatches.push({ kind: 'transaction', id: t.id, data: t });
        if (txMatches.length >= 6) break;
      }
    }

    const accMatches = accounts
      .filter((a) => a.name?.toLowerCase().includes(q))
      .slice(0, 2)
      .map((a) => ({ kind: 'account', id: a.id, data: a }));

    const budMatches = budgets
      .filter((b) => b.category?.toLowerCase().includes(q))
      .slice(0, 2)
      .map((b) => ({ kind: 'budget', id: b.id, data: b }));

    const invMatches = investments
      .filter((i) => i.name?.toLowerCase().includes(q))
      .slice(0, 2)
      .map((i) => ({ kind: 'investment', id: i.id, data: i }));

    return {
      transactions: txMatches,
      accounts: accMatches,
      budgets: budMatches,
      investments: invMatches,
    };
  }, [debouncedQuery, transactions, accounts, budgets, investments, accountNameById]);

  const flatResults = useMemo(
    () => [...results.transactions, ...results.accounts, ...results.budgets, ...results.investments],
    [results]
  );

  useEffect(() => {
    if (!isOpen) return undefined;
    previousActiveRef.current = document.activeElement;
    setQuery('');
    setSelectedIndex(0);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const rafId = requestAnimationFrame(() => inputRef.current?.focus());

    return () => {
      cancelAnimationFrame(rafId);
      document.body.style.overflow = prevOverflow;
      if (previousActiveRef.current && previousActiveRef.current.focus) {
        previousActiveRef.current.focus();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [debouncedQuery]);

  const handleSelect = (item) => {
    if (item.kind === 'transaction') {
      navigate(
        `/transactions?search=${encodeURIComponent(item.data.merchant || item.data.description || '')}`
      );
    } else if (item.kind === 'account') {
      navigate('/accounts');
    } else if (item.kind === 'budget') {
      navigate('/budgets');
    } else if (item.kind === 'investment') {
      navigate('/investments');
    }
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (flatResults.length ? (prev + 1) % flatResults.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        flatResults.length ? (prev - 1 + flatResults.length) % flatResults.length : 0
      );
    } else if (e.key === 'Home' && flatResults.length) {
      e.preventDefault();
      setSelectedIndex(0);
    } else if (e.key === 'End' && flatResults.length) {
      e.preventDefault();
      setSelectedIndex(flatResults.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flatResults[selectedIndex]) {
        handleSelect(flatResults[selectedIndex]);
      } else if (query.trim()) {
        navigate(`/transactions?search=${encodeURIComponent(query.trim())}`);
        onClose();
      }
    }
  };

  if (!isOpen) return null;

  const hasQuery = query.trim().length > 0;
  const hasResults = flatResults.length > 0;
  const activeOptionId = hasResults ? `search-option-${selectedIndex}` : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] sm:pt-[15vh] px-4 bg-black/60"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
    >
      <div
        className="w-full max-w-2xl bg-[var(--color-bg-secondary)] dark:bg-[var(--color-bg-secondary)] rounded-md overflow-hidden animate-fade-in-scale motion-reduce:animate-none border border-[var(--color-border)] dark:border-[var(--color-border)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center px-4 border-b border-[var(--color-border)] dark:border-[var(--color-border)]">
          <Search className="w-5 h-5 text-[var(--color-text-tertiary)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={hasResults}
            aria-controls="global-search-results"
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            aria-label="Search transactions, accounts, budgets, investments"
            className="w-full bg-transparent border-0 py-4 px-3 text-lg text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)] placeholder-[#8E9192] focus:outline-none focus:ring-0"
            placeholder="Search transactions, accounts, budgets…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              aria-label="Clear search"
              className="p-1.5 rounded text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)] dark:hover:text-[var(--color-text-primary)] dark:hover:bg-[var(--color-bg-tertiary)] transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="sr-only" aria-live="polite">
          {hasQuery
            ? hasResults
              ? `${flatResults.length} search results available.`
              : `No results found for ${query}.`
            : ''}
        </div>

        <div
          className="max-h-[60vh] overflow-y-auto"
          id="global-search-results"
          role="listbox"
          aria-label="Search results"
        >
          {hasQuery && !hasResults ? (
            <div className="px-6 py-12 text-center text-[var(--color-text-tertiary)]">
              <p>No results found for &ldquo;{query}&rdquo;</p>
            </div>
          ) : (
            <ul className="py-2">
              {flatResults.map((item, idx) => (
                <li
                  key={`${item.kind}-${item.id}`}
                  id={`search-option-${idx}`}
                  role="option"
                  aria-selected={idx === selectedIndex}
                >
                  {item.kind === 'transaction' ? (
                    <button
                      type="button"
                      tabIndex={-1}
                      className={`w-full text-left px-4 py-3 flex items-center justify-between group transition-colors ${
                        idx === selectedIndex
                          ? 'bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-tertiary)]'
                          : 'hover:bg-[var(--color-bg-tertiary)]/50 dark:hover:bg-[var(--color-bg-tertiary)]/50'
                      }`}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => handleSelect(item)}
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div
                          className="w-2 h-2 rounded-full shrink-0"
                          aria-hidden="true"
                          style={{
                            background:
                              item.data.type === 'expense'
                                ? '#ff6b6b'
                                : item.data.type === 'income'
                                  ? '#00b894'
                                  : '#8E9192',
                          }}
                        />
                        <div className="truncate">
                          <div className="text-sm font-semibold text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)] truncate">
                            {item.data.merchant || item.data.description}
                          </div>
                          <div className="text-xs text-[var(--color-text-tertiary)] truncate flex items-center gap-2">
                            <span>{item.data.category}</span>
                            <span>•</span>
                            <span>{formatDate(item.data.date)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <span
                          className={`font-mono font-medium tabular-nums ${
                            item.data.type === 'expense'
                              ? 'text-[var(--color-negative)]'
                              : item.data.type === 'income'
                                ? 'text-[var(--color-positive)]'
                                : 'text-[var(--color-text-tertiary)]'
                          }`}
                        >
                          {item.data.type === 'expense' ? '−' : item.data.type === 'income' ? '+' : ''}
                          {formatMoney(item.data.amount)}
                        </span>
                        <ArrowRight
                          aria-hidden="true"
                          className={`w-4 h-4 transition-colors ${
                            idx === selectedIndex
                              ? 'text-[var(--color-text-tertiary)]'
                              : 'text-transparent group-hover:text-[var(--color-text-tertiary)]'
                          }`}
                        />
                      </div>
                    </button>
                  ) : (
                    <button
                      type="button"
                      tabIndex={-1}
                      className={`w-full text-left px-4 py-3 flex items-center justify-between group transition-colors ${
                        idx === selectedIndex
                          ? 'bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-tertiary)]'
                          : 'hover:bg-[var(--color-bg-tertiary)]/50 dark:hover:bg-[var(--color-bg-tertiary)]/50'
                      }`}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => handleSelect(item)}
                    >
                      <div className="truncate">
                        <div className="text-xs uppercase tracking-wider text-[var(--color-text-tertiary)] mb-0.5 font-mono">
                          {item.kind}
                        </div>
                        <div className="text-sm font-semibold text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)] truncate">
                          {item.kind === 'account'
                            ? item.data.name
                            : item.kind === 'budget'
                              ? item.data.category
                              : item.data.name}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
              {hasQuery && hasResults && (
                <li className="px-4 py-2 border-t border-[var(--color-border)] dark:border-[var(--color-border)] mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigate(`/transactions?search=${encodeURIComponent(query.trim())}`);
                      onClose();
                    }}
                    className="w-full py-2 text-sm text-center font-medium text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)] hover:opacity-70 underline underline-offset-2 transition-opacity"
                  >
                    View all results for &ldquo;{query.trim()}&rdquo;
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="px-4 py-3 bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-tertiary)] text-xs text-[var(--color-text-tertiary)] border-t border-[var(--color-border)] dark:border-[var(--color-border)] flex items-center justify-between">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-[var(--color-bg-secondary)] dark:bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] dark:border-[var(--color-border)] rounded text-[var(--color-text-secondary)] dark:text-[var(--color-text-secondary)] font-mono">
                ↑
              </kbd>{' '}
              <kbd className="px-1.5 py-0.5 bg-[var(--color-bg-secondary)] dark:bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] dark:border-[var(--color-border)] rounded text-[var(--color-text-secondary)] dark:text-[var(--color-text-secondary)] font-mono">
                ↓
              </kbd>{' '}
              to navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-[var(--color-bg-secondary)] dark:bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] dark:border-[var(--color-border)] rounded text-[var(--color-text-secondary)] dark:text-[var(--color-text-secondary)] font-mono">
                Enter
              </kbd>{' '}
              to select
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-[var(--color-bg-secondary)] dark:bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] dark:border-[var(--color-border)] rounded text-[var(--color-text-secondary)] dark:text-[var(--color-text-secondary)] font-mono">
                Esc
              </kbd>{' '}
              to close
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
