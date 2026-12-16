import { workspace, atomic } from './workspace';
import {
  getActiveProfileId,
  getTransactions,
  getAccounts,
  getImportRules,
  saveTransaction,
  deleteTransaction,
  generateId,
  notifyDataUpdated,
} from './storage';
import { ValidationError, validateImportJob } from './validation';
import { DEFAULT_CATEGORIES } from '../constants/finance';
import { localDate } from '../utils/financeV2';
import { roundMoney, toMinor } from '../utils/money';

export function parseCSV(text) {
  const rows = [];
  let row = [],
    cell = '',
    quote = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') {
      if (quote && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (quote || cell === '') quote = !quote;
      else throw new Error('Unexpected quote in CSV.');
    } else if (c === ',' && !quote) {
      row.push(cell);
      cell = '';
    } else if ((c === '\n' || c === '\r') && !quote) {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (quote) throw new Error('Unclosed quoted CSV field.');
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(date + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

function numeric(value) {
  let clean = String(value ?? '').trim();
  if (!clean) return 0;
  // Support parentheses negative format e.g. "(250.50)" and leading currency symbols ₹, $, €
  const isParenNegative = /^\(.*\)$/.test(clean);
  if (isParenNegative) clean = clean.slice(1, -1).trim();
  clean = clean.replace(/[₹$€,\s]/g, '');
  if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(clean)) return NaN;
  const parsed = Number(clean);
  return isParenNegative ? -Math.abs(parsed) : parsed;
}

export function parseStatement(text, dateOrder = 'DMY', customRules = null) {
  const matrix = parseCSV(text);
  if (matrix.length < 2) throw new Error('The CSV needs a header and at least one transaction.');
  if (matrix.length > 1001) throw new Error('Import at most 1,000 transactions at a time.');
  const headers = matrix.shift().map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
  const col = (...names) => headers.findIndex((h) => names.includes(h));
  const d = col('date', 'transactiondate', 'valuedate', 'postingdate'),
    description = col('description', 'merchant', 'narration', 'particulars'),
    amount = col('amount'),
    debit = col('debit', 'withdrawal', 'withdrawalamount'),
    credit = col('credit', 'deposit', 'depositamount'),
    type = col('type'),
    category = col('category');
  if (d < 0 || description < 0 || (amount < 0 && debit < 0 && credit < 0))
    throw new Error(
      'Required columns: Date, Description, and either signed Amount or Debit/Credit. Download the template for an example.'
    );
  const rules = customRules ?? getImportRules();
  return matrix.map((r, i) => {
    let date = (r[d] || '').trim();
    const m = date.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (m)
      date = `${m[3]}-${String(dateOrder === 'DMY' ? m[2] : m[1]).padStart(2, '0')}-${String(dateOrder === 'DMY' ? m[1] : m[2]).padStart(2, '0')}`;
    let value = amount >= 0 ? numeric(r[amount]) : 0,
      kind = type >= 0 ? (r[type] || '').trim().toLowerCase() : '';
    let error = '';
    if (amount < 0) {
      const dr = debit >= 0 ? numeric(r[debit]) : 0,
        cr = credit >= 0 ? numeric(r[credit]) : 0;
      if (!Number.isFinite(dr) || !Number.isFinite(cr) || dr < 0 || cr < 0 || (dr > 0 && cr > 0))
        error = 'Invalid debit/credit values';
      value = roundMoney(cr - dr);
    }
    if (!kind) kind = value < 0 ? 'expense' : 'income';
    if (!['income', 'expense', 'transfer'].includes(kind)) error = 'Type must be income, expense or transfer';
    const name = (r[description] || '').trim();
    if (!validDate(date) || date > localDate()) error = 'Use a valid posting date, no later than today';
    if (!name) error = 'Missing description';
    if (!Number.isFinite(value) || value === 0 || Math.abs(value) > 100000000)
      error = 'Check the amount (up to two decimal places)';
    const originalCategory = category >= 0 ? (r[category] || '').trim() : '';
    const guess = DEFAULT_CATEGORIES.includes(originalCategory)
      ? originalCategory
      : suggestCategory(name, kind, rules);
    return {
      id: `row-${i}`,
      date,
      merchant: name.slice(0, 200),
      amount: roundMoney(Math.abs(value)),
      type: kind,
      category: guess,
      toAccountId: '',
      error,
      selected: !error,
      sourceRow: i + 2,
    };
  });
}

export function suggestCategory(name, type, customRules = []) {
  const lower = String(name || '').toLowerCase();
  if (Array.isArray(customRules) && customRules.length) {
    const matched = customRules.find(
      (r) => r.pattern && lower.includes(r.pattern.toLowerCase()) && DEFAULT_CATEGORIES.includes(r.category)
    );
    if (matched) return matched.category;
  }
  if (type === 'income') return /salary/i.test(name) ? 'Salary' : 'Other';
  const rules = [
    [/zomato|swiggy|cafe|restaurant|grocery|dining/i, 'Food & Dining'],
    [/uber|metro|rapido|fuel/i, 'Transport'],
    [/rent|electric|recharge|subscription|bill/i, 'Bills & Utilities'],
    [/amazon|flipkart|shopping/i, 'Shopping'],
    [/sip|mutual fund/i, 'Investment'],
  ];
  return rules.find(([re]) => re.test(name))?.[1] || '';
}

export function signature(t) {
  return JSON.stringify([
    t.date,
    t.merchant || t.description || '',
    toMinor(t.amount),
    t.type,
    t.accountId,
    t.toAccountId || '',
    t.category || '',
    t.balanceImpact || 'apply',
    t.notes || '',
    t.person || '',
  ]);
}

export function duplicateCandidate(row, accountId, transactions = getTransactions()) {
  return transactions.some(
    (t) =>
      t.accountId === accountId &&
      t.date === row.date &&
      toMinor(t.amount) === toMinor(row.amount) &&
      t.type === row.type &&
      (t.merchant || t.description || '').trim().toLowerCase() === row.merchant.trim().toLowerCase()
  );
}

const historyKey = () => `imports_${getActiveProfileId()}`;

export const getImports = () => {
  const raw = workspace.getItem(historyKey());
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
};

export function commitStatement({ rows, accountId, mode, id = generateId('import'), name }) {
  const selected = rows.filter((r) => r.selected),
    accounts = getAccounts();
  if (!accounts.some((a) => a.id === accountId)) throw new ValidationError('Choose a valid account.');
  if (!selected.length) throw new ValidationError('Select at least one row.');
  if (!['history', 'apply'].includes(mode))
    throw new ValidationError('Choose how this import affects balances.');
  if (getImports().some((j) => j.id === id)) throw new ValidationError('This import was already committed.');
  for (const row of selected) {
    if (
      row.error ||
      !validDate(row.date) ||
      row.date > localDate() ||
      !Number.isFinite(row.amount) ||
      row.amount <= 0 ||
      !['expense', 'income', 'transfer'].includes(row.type) ||
      !DEFAULT_CATEGORIES.includes(row.category)
    )
      throw new ValidationError('Resolve all selected rows before importing.');
    if (
      row.type === 'transfer' &&
      (!accounts.some((a) => a.id === row.toAccountId) || row.toAccountId === accountId)
    )
      throw new ValidationError('Transfers need a different destination account.');
  }
  const result = atomic(() => {
    const items = selected.map((row) => {
      const tx = saveTransaction({
        date: row.date,
        merchant: row.merchant,
        description: row.merchant,
        amount: row.amount,
        type: row.type,
        category: row.category,
        accountId,
        toAccountId: row.type === 'transfer' ? row.toAccountId : undefined,
        balanceImpact: mode,
        importId: id,
      });
      return { id: tx.id, signature: signature(tx) };
    });
    const job = {
      id,
      name: name || 'Statement',
      createdAt: new Date().toISOString(),
      accountId,
      mode,
      items,
      status: 'imported',
    };
    const jobErrors = validateImportJob(job);
    if (jobErrors.length) {
      throw new ValidationError(jobErrors[0], jobErrors);
    }
    workspace.setItem(historyKey(), JSON.stringify([job, ...getImports()]));
    return job;
  });
  notifyDataUpdated();
  return result;
}

export function undoStatement(id) {
  const history = getImports(),
    job = history.find((j) => j.id === id);
  if (!job || job.status !== 'imported') throw new ValidationError('This import is not available to undo.');
  const txs = getTransactions();
  if (
    job.items.some((item) => {
      const tx = txs.find((t) => t.id === item.id);
      return !tx || signature(tx) !== item.signature;
    })
  )
    throw new ValidationError(
      'Some imported transactions were edited or deleted. Review them individually before undoing; no changes were made.'
    );
  atomic(() => {
    job.items.forEach((item) => deleteTransaction(item.id));
    workspace.setItem(
      historyKey(),
      JSON.stringify(history.map((j) => (j.id === id ? { ...j, status: 'undone' } : j)))
    );
  });
  notifyDataUpdated();
}

/**
 * Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) and quote CSV cells safely.
 */
function csvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Export filtered transactions as formula-injection-safe CSV.
 */
export function exportTransactionsCSV(transactions = [], accounts = [], { shareSafe = false } = {}) {
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const headers = shareSafe
    ? ['Date', 'Merchant', 'Type', 'Category', 'Account', 'Amount']
    : ['Date', 'Merchant', 'Type', 'Category', 'Account', 'Amount', 'Person', 'Notes'];

  const lines = [headers.join(',')];
  for (const tx of transactions) {
    const signed = tx.type === 'expense' ? -Math.abs(tx.amount) : Math.abs(tx.amount);
    const cols = [
      tx.date,
      tx.merchant || tx.description || '',
      tx.type,
      tx.category || '',
      accMap.get(tx.accountId) || tx.accountId || '',
      signed,
    ];
    if (!shareSafe) {
      cols.push(tx.person || '', tx.notes || '');
    }
    lines.push(cols.map(csvCell).join(','));
  }
  return lines.join('\n');
}
