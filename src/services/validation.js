import {
  TRANSACTION_TYPES,
  ACCOUNT_TYPES,
  DEFAULT_CATEGORIES,
  SUPPORTED_CURRENCIES,
} from '../constants/finance.js';

export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
export const MAX_AMOUNT = 1_000_000_000;
export const MAX_WORKSPACE_KEYS = 40;

export const MAX_ENTITY_COUNTS = Object.freeze({
  transactions: 100_000,
  accounts: 1_000,
  budgets: 1_000,
  investments: 1_000,
  netWorthHistory: 5_000,
  imports: 1_000,
  goals: 500,
  recurring: 500,
  investmentSnapshots: 5_000,
  importRules: 500,
});

const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_SNAPSHOT_PREFIXES = ['folio_', 'ledger_', 'planning_', 'imports_', 'backup_'];

export class ValidationError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
    this.details = details;
  }
}

export class BackupTooLargeError extends Error {
  constructor(message = 'Backup file exceeds the 5 MB size limit.') {
    super(message);
    this.name = 'BackupTooLargeError';
    this.code = 'BACKUP_TOO_LARGE';
  }
}

export class StorageQuotaError extends Error {
  constructor(message = 'Storage is full. Export a backup, then delete old transactions to free space.') {
    super(message);
    this.name = 'StorageQuotaError';
    this.code = 'STORAGE_QUOTA_EXCEEDED';
  }
}

export class StorageCorruptError extends Error {
  constructor(message = 'Stored data could not be read.', key = null) {
    super(message);
    this.name = 'StorageCorruptError';
    this.code = 'STORAGE_CORRUPT';
    this.key = key;
  }
}

export class WorkspaceConflictError extends Error {
  constructor(message = 'Workspace was updated in another tab. Please review and retry.') {
    super(message);
    this.name = 'WorkspaceConflictError';
    this.code = 'WORKSPACE_CONFLICT';
  }
}

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Validate strict YYYY-MM-DD (or ISO timestamp starting with valid YYYY-MM-DD) calendar date.
 * Rejects impossible dates like 2026-02-31.
 */
export function isValidISODate(value) {
  if (typeof value !== 'string') return false;
  const datePart = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return false;
  const d = new Date(`${datePart}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === datePart;
}

export function validateTransaction(tx, { strict = true, accountIds = null } = {}) {
  const errors = [];
  if (!isPlainObject(tx)) return ['Transaction must be an object'];
  if (tx.id != null && typeof tx.id !== 'string') errors.push('Transaction.id must be a string');
  if (!TRANSACTION_TYPES.includes(tx.type)) {
    errors.push(`Transaction.type must be one of ${TRANSACTION_TYPES.join(', ')}`);
  }
  if (
    typeof tx.amount !== 'number' ||
    !Number.isFinite(tx.amount) ||
    (strict ? tx.amount <= 0 : tx.amount < 0) ||
    tx.amount > MAX_AMOUNT
  ) {
    errors.push(`Transaction.amount must be a finite number ${strict ? '> 0' : '>= 0'} and <= ${MAX_AMOUNT}`);
  }
  if (tx.merchant != null && (typeof tx.merchant !== 'string' || tx.merchant.length > 200)) {
    errors.push('Transaction.merchant must be a string up to 200 characters');
  }
  if (tx.description != null && (typeof tx.description !== 'string' || tx.description.length > 200)) {
    errors.push('Transaction.description must be a string up to 200 characters');
  }
  if (tx.notes != null && (typeof tx.notes !== 'string' || tx.notes.length > 1000)) {
    errors.push('Transaction.notes must be a string up to 1000 characters');
  }
  if (tx.person != null && (typeof tx.person !== 'string' || tx.person.length > 80)) {
    errors.push('Transaction.person must be a string up to 80 characters');
  }
  if (tx.balanceImpact != null && !['apply', 'history'].includes(tx.balanceImpact)) {
    errors.push('Transaction.balanceImpact must be apply or history');
  }
  if (strict) {
    if (!tx.date || !isValidISODate(String(tx.date))) {
      errors.push('Transaction.date must be a valid YYYY-MM-DD date');
    }
    if (tx.type !== 'transfer' && tx.category != null && !DEFAULT_CATEGORIES.includes(tx.category)) {
      errors.push('Transaction.category must be a recognized category');
    }
    if (!tx.accountId || typeof tx.accountId !== 'string') {
      errors.push('Transaction.accountId is required');
    } else if (accountIds && !accountIds.has(tx.accountId)) {
      errors.push(`Transaction.accountId (${tx.accountId}) does not exist`);
    }
    if (tx.type === 'transfer') {
      if (!tx.toAccountId || typeof tx.toAccountId !== 'string') {
        errors.push('Transfer requires toAccountId');
      } else if (tx.toAccountId === tx.accountId) {
        errors.push('Transfer destination must differ from source account');
      } else if (accountIds && !accountIds.has(tx.toAccountId)) {
        errors.push(`Transaction.toAccountId (${tx.toAccountId}) does not exist`);
      }
    }
  }
  return errors;
}

export function validateAccount(acc) {
  const errors = [];
  if (!isPlainObject(acc)) return ['Account must be an object'];
  if (acc.id != null && typeof acc.id !== 'string') errors.push('Account.id must be a string');
  if (!acc.name || typeof acc.name !== 'string' || !acc.name.trim() || acc.name.length > 120) {
    errors.push('Account.name is required (max 120 characters)');
  }
  if (!acc.type || !ACCOUNT_TYPES.includes(acc.type)) {
    errors.push(`Account.type must be one of ${ACCOUNT_TYPES.join(', ')}`);
  }
  if (acc.balance != null && (typeof acc.balance !== 'number' || !Number.isFinite(acc.balance))) {
    errors.push('Account.balance must be a finite number');
  }
  if (acc.bank != null && (typeof acc.bank !== 'string' || acc.bank.length > 120)) {
    errors.push('Account.bank must be a string up to 120 characters');
  }
  if (acc.accountNumber != null && (typeof acc.accountNumber !== 'string' || acc.accountNumber.length > 60)) {
    errors.push('Account.accountNumber must be a string up to 60 characters');
  }
  return errors;
}

export function validateBudget(b) {
  const errors = [];
  if (!isPlainObject(b)) return ['Budget must be an object'];
  if (b.id != null && typeof b.id !== 'string') errors.push('Budget.id must be a string');
  if (!b.category || typeof b.category !== 'string' || !DEFAULT_CATEGORIES.includes(b.category)) {
    errors.push('Budget.category must be a recognized category');
  }
  if (typeof b.limit !== 'number' || !Number.isFinite(b.limit) || b.limit < 0 || b.limit > MAX_AMOUNT) {
    errors.push('Budget.limit must be a finite number >= 0');
  }
  return errors;
}

export function validateInvestment(inv) {
  const errors = [];
  if (!isPlainObject(inv)) return ['Investment must be an object'];
  if (inv.id != null && typeof inv.id !== 'string') errors.push('Investment.id must be a string');
  if (!inv.name || typeof inv.name !== 'string' || !inv.name.trim() || inv.name.length > 120) {
    errors.push('Investment.name is required (max 120 characters)');
  }
  for (const k of ['units', 'avgPrice', 'currentPrice']) {
    if (inv[k] != null && (typeof inv[k] !== 'number' || !Number.isFinite(inv[k]) || inv[k] < 0)) {
      errors.push(`Investment.${k} must be a finite number >= 0`);
    }
  }
  if (inv.symbol != null && (typeof inv.symbol !== 'string' || inv.symbol.length > 32)) {
    errors.push('Investment.symbol must be a string up to 32 characters');
  }
  return errors;
}

export function validateGoal(goal, { accountIds = null } = {}) {
  const errors = [];
  if (!isPlainObject(goal)) return ['Goal must be an object'];
  if (goal.id != null && typeof goal.id !== 'string') errors.push('Goal.id must be a string');
  if (!goal.name || typeof goal.name !== 'string' || !goal.name.trim() || goal.name.length > 120) {
    errors.push('Goal.name is required (max 120 characters)');
  }
  if (typeof goal.target !== 'number' || !Number.isFinite(goal.target) || goal.target <= 0) {
    errors.push('Goal.target must be a finite number > 0');
  }
  if (
    typeof goal.allocated !== 'number' ||
    !Number.isFinite(goal.allocated) ||
    goal.allocated < 0 ||
    (Number.isFinite(goal.target) && goal.allocated > goal.target)
  ) {
    errors.push('Goal.allocated must be between 0 and target');
  }
  if (!goal.accountId || typeof goal.accountId !== 'string') {
    errors.push('Goal.accountId is required');
  } else if (accountIds && !accountIds.has(goal.accountId)) {
    errors.push(`Goal.accountId (${goal.accountId}) does not exist`);
  }
  if (goal.targetDate && !isValidISODate(String(goal.targetDate))) {
    errors.push('Goal.targetDate must be a valid YYYY-MM-DD date');
  }
  return errors;
}

export function validateRecurring(item, { accountIds = null } = {}) {
  const errors = [];
  if (!isPlainObject(item)) return ['Recurring commitment must be an object'];
  if (item.id != null && typeof item.id !== 'string') errors.push('Recurring.id must be a string');
  if (!item.name || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 120) {
    errors.push('Recurring.name is required (max 120 characters)');
  }
  if (typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount <= 0) {
    errors.push('Recurring.amount must be a finite number > 0');
  }
  if (!item.nextDue || !isValidISODate(String(item.nextDue))) {
    errors.push('Recurring.nextDue must be a valid YYYY-MM-DD date');
  }
  if (!['weekly', 'monthly', 'yearly'].includes(item.frequency)) {
    errors.push('Recurring.frequency must be weekly, monthly, or yearly');
  }
  if (item.accountId && accountIds && !accountIds.has(item.accountId)) {
    errors.push(`Recurring.accountId (${item.accountId}) does not exist`);
  }
  if (item.category && !DEFAULT_CATEGORIES.includes(item.category)) {
    errors.push('Recurring.category must be a recognized category');
  }
  return errors;
}

export function validatePlanning(p, { accountIds = null } = {}) {
  const errors = [];
  if (
    !isPlainObject(p) ||
    !Array.isArray(p.goals) ||
    !Array.isArray(p.recurring) ||
    !Array.isArray(p.completedLessons)
  ) {
    return ['Invalid planning data'];
  }
  if (p.goals.length > MAX_ENTITY_COUNTS.goals) errors.push('Too many goals');
  if (p.recurring.length > MAX_ENTITY_COUNTS.recurring) errors.push('Too many recurring commitments');
  p.goals.forEach((g, i) => {
    validateGoal(g, { accountIds }).forEach((e) => errors.push(`planning.goals[${i}]: ${e}`));
  });
  p.recurring.forEach((r, i) => {
    validateRecurring(r, { accountIds }).forEach((e) => errors.push(`planning.recurring[${i}]: ${e}`));
  });
  if (p.completedLessons.some((l) => typeof l !== 'string' || l.length > 80)) {
    errors.push('Invalid lesson progress');
  }
  return errors;
}

export function validateImportJob(j) {
  const errors = [];
  if (!isPlainObject(j)) return ['Import job must be an object'];
  if (typeof j.id !== 'string' || !j.id) errors.push('ImportJob.id must be a string');
  if (!Array.isArray(j.items)) errors.push('ImportJob.items must be an array');
  if (typeof j.createdAt !== 'string' || !j.createdAt) errors.push('ImportJob.createdAt must be a string');
  if (j.status != null && !['imported', 'undone'].includes(j.status)) {
    errors.push('ImportJob.status must be imported or undone');
  }
  return errors;
}

export function validateSettings(s) {
  const errors = [];
  if (!isPlainObject(s)) return ['Settings must be an object'];
  if (s.currency != null && !SUPPORTED_CURRENCIES.includes(s.currency)) {
    errors.push('Unsupported currency in settings');
  }
  if (s.theme != null && !['light', 'dark', 'system'].includes(s.theme)) {
    errors.push('Unsupported theme in settings');
  }
  if (s.userName != null && (typeof s.userName !== 'string' || s.userName.length > 80)) {
    errors.push('Settings.userName must be a string up to 80 characters');
  }
  if (s.email != null && (typeof s.email !== 'string' || s.email.length > 120)) {
    errors.push('Settings.email must be a string up to 120 characters');
  }
  return errors;
}

export function validateImportRules(rules) {
  const errors = [];
  if (!Array.isArray(rules)) return ['importRules must be an array'];
  if (rules.length > MAX_ENTITY_COUNTS.importRules) return ['Too many import rules'];
  rules.forEach((rule, i) => {
    if (
      !isPlainObject(rule) ||
      typeof rule.pattern !== 'string' ||
      !rule.pattern.trim() ||
      rule.pattern.length > 120 ||
      !DEFAULT_CATEGORIES.includes(rule.category)
    ) {
      errors.push(`importRules[${i}] is invalid`);
    }
  });
  return errors;
}

export function validateByteLimit(jsonString, maxBytes = MAX_BACKUP_BYTES) {
  if (typeof jsonString !== 'string') return;
  const bytes =
    typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(jsonString).length : jsonString.length * 2;
  if (bytes > maxBytes) {
    throw new BackupTooLargeError(
      `Backup is ${(bytes / (1024 * 1024)).toFixed(1)} MB; maximum allowed is ${(maxBytes / (1024 * 1024)).toFixed(0)} MB.`
    );
  }
}

/**
 * Validate a full backup payload before overwriting anything.
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateBackup(data) {
  const errors = [];
  if (!isPlainObject(data)) return { ok: false, errors: ['Backup must be a JSON object'] };

  const accountIds = Array.isArray(data.accounts)
    ? new Set(data.accounts.filter((a) => isPlainObject(a) && typeof a.id === 'string').map((a) => a.id))
    : null;

  const checkArray = (key, validator, opts = {}) => {
    if (data[key] === undefined) return;
    if (!Array.isArray(data[key])) {
      errors.push(`${key} must be an array`);
      return;
    }
    const maxLen = MAX_ENTITY_COUNTS[key] || 10_000;
    if (data[key].length > maxLen) {
      errors.push(`${key} exceeds maximum allowed count (${maxLen})`);
      return;
    }
    const seenIds = new Set();
    data[key].forEach((item, i) => {
      if (isPlainObject(item) && typeof item.id === 'string') {
        if (seenIds.has(item.id)) errors.push(`${key}[${i}]: duplicate id ${item.id}`);
        seenIds.add(item.id);
      }
      const itemErrors = validator(item, opts);
      itemErrors.forEach((e) => errors.push(`${key}[${i}]: ${e}`));
    });
  };

  checkArray('accounts', validateAccount);
  checkArray('transactions', validateTransaction, { strict: true, accountIds });
  checkArray('budgets', validateBudget);
  checkArray('investments', validateInvestment);

  if (data.netWorthHistory !== undefined) {
    if (!Array.isArray(data.netWorthHistory)) errors.push('netWorthHistory must be an array');
    else if (data.netWorthHistory.length > MAX_ENTITY_COUNTS.netWorthHistory) {
      errors.push('netWorthHistory exceeds maximum count');
    }
  }
  if (data.settings !== undefined) {
    validateSettings(data.settings).forEach((e) => errors.push(e));
  }
  if (data.planning !== undefined) {
    validatePlanning(data.planning, { accountIds }).forEach((e) => errors.push(e));
  }
  if (data.imports !== undefined) {
    if (!Array.isArray(data.imports)) errors.push('imports must be an array');
    else if (data.imports.length > MAX_ENTITY_COUNTS.imports) errors.push('imports exceeds maximum count');
    else {
      data.imports.forEach((j, i) => {
        validateImportJob(j).forEach((e) => errors.push(`imports[${i}]: ${e}`));
      });
    }
  }
  if (data.investmentSnapshots !== undefined) {
    if (!Array.isArray(data.investmentSnapshots)) errors.push('investmentSnapshots must be an array');
  }
  if (data.importRules !== undefined) {
    validateImportRules(data.importRules).forEach((e) => errors.push(e));
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Validate a raw key->string workspace snapshot (from cloud restore or workspace blob).
 * Rejects prototype-pollution keys, disallowed prefixes, excessive keys, or invalid inner JSON.
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateWorkspaceSnapshot(snapshot, { allowProfiles = false } = {}) {
  const errors = [];
  if (!isPlainObject(snapshot)) return { ok: false, errors: ['Workspace snapshot must be an object'] };

  const entries = Object.entries(snapshot);
  if (entries.length > MAX_WORKSPACE_KEYS) {
    return { ok: false, errors: [`Workspace snapshot exceeds ${MAX_WORKSPACE_KEYS} keys`] };
  }

  for (const [key, value] of entries) {
    if (PROTOTYPE_KEYS.has(key)) {
      errors.push(`Disallowed key: ${key}`);
      continue;
    }
    if (key === '__meta') {
      if (!isPlainObject(value)) errors.push('__meta must be an object');
      continue;
    }
    if (!ALLOWED_SNAPSHOT_PREFIXES.some((p) => key.startsWith(p))) {
      errors.push(`Unsupported workspace key: ${key}`);
      continue;
    }
    if (!allowProfiles && /^(ledger|folio)_profile_/.test(key)) {
      errors.push(`Profile snapshot key not allowed: ${key}`);
      continue;
    }
    if (typeof value !== 'string') {
      errors.push(`Workspace value for ${key} must be a string`);
    }
  }
  if (errors.length) return { ok: false, errors };

  const pickParsed = (newKey, oldKey, fallback) => {
    const raw = snapshot[newKey] ?? snapshot[oldKey];
    if (raw == null) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      errors.push(`Invalid JSON in ${newKey}`);
      return fallback;
    }
  };

  const backupShape = {};
  const accounts = pickParsed('folio_accounts', 'ledger_accounts');
  if (accounts !== undefined) backupShape.accounts = accounts;
  const transactions = pickParsed('folio_transactions', 'ledger_transactions');
  if (transactions !== undefined) backupShape.transactions = transactions;
  const budgets = pickParsed('folio_budgets', 'ledger_budgets');
  if (budgets !== undefined) backupShape.budgets = budgets;
  const investments = pickParsed('folio_investments', 'ledger_investments');
  if (investments !== undefined) backupShape.investments = investments;
  const netWorthHistory = pickParsed('folio_networth_history', 'ledger_networth_history');
  if (netWorthHistory !== undefined) backupShape.netWorthHistory = netWorthHistory;
  const settings = pickParsed('folio_settings', 'ledger_settings');
  if (settings !== undefined) backupShape.settings = settings;
  const investmentSnapshots = pickParsed('folio_investment_snapshots', null);
  if (investmentSnapshots !== undefined) backupShape.investmentSnapshots = investmentSnapshots;
  const importRules = pickParsed('folio_import_rules', null);
  if (importRules !== undefined) backupShape.importRules = importRules;

  if (errors.length) return { ok: false, errors };

  const backupCheck = validateBackup(backupShape);
  if (!backupCheck.ok) errors.push(...backupCheck.errors);

  const accountIds = Array.isArray(accounts)
    ? new Set(accounts.filter((a) => isPlainObject(a) && typeof a.id === 'string').map((a) => a.id))
    : null;

  for (const [key, value] of entries) {
    if (key.startsWith('planning_')) {
      try {
        const parsed = JSON.parse(value);
        validatePlanning(parsed, { accountIds }).forEach((e) => errors.push(`${key}: ${e}`));
      } catch {
        errors.push(`Invalid JSON in ${key}`);
      }
    } else if (key.startsWith('imports_')) {
      try {
        const parsed = JSON.parse(value);
        if (!Array.isArray(parsed)) errors.push(`${key} must be an array`);
        else if (parsed.length > MAX_ENTITY_COUNTS.imports) errors.push(`${key} exceeds max count`);
        else parsed.forEach((j, i) => validateImportJob(j).forEach((e) => errors.push(`${key}[${i}]: ${e}`)));
      } catch {
        errors.push(`Invalid JSON in ${key}`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
