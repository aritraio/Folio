import { workspace, atomic } from './workspace';
import { getActiveProfileId, generateId, notifyDataUpdated, getAccounts, saveTransaction } from './storage';
import { ValidationError, validateGoal, validateRecurring } from './validation';
import { addMoney, roundMoney } from '../utils/money';
import { nextOccurrence, localDate } from '../utils/financeV2';
import { DEFAULT_CATEGORIES } from '../constants/finance';

const LIQUID_ACCOUNT_TYPES = ['savings', 'current', 'cash'];

export function getPlanning() {
  const raw = workspace.getItem(`planning_${getActiveProfileId()}`);
  if (!raw) return { goals: [], recurring: [], completedLessons: [] };
  const parsed = JSON.parse(raw);
  return {
    goals: Array.isArray(parsed?.goals) ? parsed.goals : [],
    recurring: Array.isArray(parsed?.recurring) ? parsed.recurring : [],
    completedLessons: Array.isArray(parsed?.completedLessons) ? parsed.completedLessons : [],
  };
}

function write(data) {
  workspace.setItem(`planning_${getActiveProfileId()}`, JSON.stringify(data));
  notifyDataUpdated();
}

export function saveGoal(goal) {
  const accounts = getAccounts();
  const account = accounts.find((a) => a.id === goal?.accountId && LIQUID_ACCOUNT_TYPES.includes(a.type));
  if (!account) throw new ValidationError('Choose a bank or cash account.');

  const normalized = {
    ...goal,
    id: goal.id || generateId('goal'),
    name: typeof goal.name === 'string' ? goal.name.trim() : '',
    target: roundMoney(Number(goal.target)),
    allocated: roundMoney(Number(goal.allocated)),
  };

  const errors = validateGoal(normalized, { accountIds: new Set(accounts.map((a) => a.id)) });
  if (errors.length) {
    throw new ValidationError('Check the goal name, target and allocation.', errors);
  }

  let saved;
  atomic(() => {
    const data = getPlanning();
    const reserved = data.goals
      .filter((g) => g.id !== normalized.id && g.accountId === normalized.accountId)
      .reduce((s, g) => addMoney(s, g.allocated), 0);
    if (addMoney(reserved, normalized.allocated) > roundMoney(account.balance)) {
      throw new ValidationError('Your goals would allocate more than this account holds.');
    }
    data.goals = [...data.goals.filter((g) => g.id !== normalized.id), normalized];
    workspace.setItem(`planning_${getActiveProfileId()}`, JSON.stringify(data));
    saved = normalized;
  });
  notifyDataUpdated();
  return saved;
}

export function saveRecurring(item) {
  const accounts = getAccounts();
  const normalized = {
    ...item,
    id: item.id || generateId('rec'),
    name: typeof item.name === 'string' ? item.name.trim() : '',
    amount: roundMoney(Number(item.amount)),
    category:
      item.category && DEFAULT_CATEGORIES.includes(item.category)
        ? item.category
        : item.category || 'Bills & Utilities',
  };
  const errors = validateRecurring(normalized, { accountIds: new Set(accounts.map((a) => a.id)) });
  if (errors.length) {
    throw new ValidationError('Check the commitment details.', errors);
  }
  atomic(() => {
    const data = getPlanning();
    data.recurring = [...data.recurring.filter((r) => r.id !== normalized.id), normalized];
    workspace.setItem(`planning_${getActiveProfileId()}`, JSON.stringify(data));
  });
  notifyDataUpdated();
  return normalized;
}

export function removePlanItem(kind, id) {
  if (!['goals', 'recurring'].includes(kind)) {
    throw new ValidationError('Unsupported plan item type.');
  }
  atomic(() => {
    const data = getPlanning();
    data[kind] = data[kind].filter((x) => x.id !== id);
    workspace.setItem(`planning_${getActiveProfileId()}`, JSON.stringify(data));
  });
  notifyDataUpdated();
}

export function completeLesson(id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new ValidationError('Invalid lesson identifier.');
  }
  atomic(() => {
    const data = getPlanning();
    data.completedLessons = [...new Set([...data.completedLessons, id])];
    workspace.setItem(`planning_${getActiveProfileId()}`, JSON.stringify(data));
  });
  notifyDataUpdated();
}

/**
 * Compute per-account reserved goal totals and identify over-allocated accounts.
 */
export function getGoalAllocationStatus(accounts = getAccounts(), goals = getPlanning().goals) {
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const reservedByAccount = new Map();
  for (const g of goals) {
    reservedByAccount.set(g.accountId, addMoney(reservedByAccount.get(g.accountId) || 0, g.allocated));
  }
  const overAllocatedAccounts = [];
  for (const [accountId, reserved] of reservedByAccount.entries()) {
    const acc = accountMap.get(accountId);
    const balance = acc ? roundMoney(acc.balance) : 0;
    if (!acc || reserved > balance) {
      overAllocatedAccounts.push({
        accountId,
        accountName: acc?.name || 'Removed account',
        balance,
        reserved,
        excess: roundMoney(reserved - Math.max(0, balance)),
      });
    }
  }
  return {
    reservedByAccount,
    overAllocatedAccounts,
    hasOverAllocation: overAllocatedAccounts.length > 0,
  };
}

/**
 * Rebalance goal allocations on an account so their sum never exceeds current positive balance.
 */
export function rebalanceGoalsForAccount(accountId) {
  const accounts = getAccounts();
  const acc = accounts.find((a) => a.id === accountId);
  const available = acc ? Math.max(0, roundMoney(acc.balance)) : 0;
  let updatedCount = 0;

  atomic(() => {
    const data = getPlanning();
    let remaining = available;
    data.goals = data.goals.map((g) => {
      if (g.accountId !== accountId) return g;
      const nextAllocated = Math.min(roundMoney(g.allocated), remaining);
      remaining = roundMoney(remaining - nextAllocated);
      if (nextAllocated !== g.allocated) updatedCount += 1;
      return { ...g, allocated: Math.max(0, nextAllocated) };
    });
    workspace.setItem(`planning_${getActiveProfileId()}`, JSON.stringify(data));
  });

  if (updatedCount > 0) notifyDataUpdated();
  return updatedCount;
}

/**
 * Post a recurring commitment as an expense transaction and advance nextDue deterministically.
 */
export function postRecurring(id, explicitAccountId = null) {
  let result;
  atomic(() => {
    const data = getPlanning();
    const item = data.recurring.find((r) => r.id === id);
    if (!item) throw new ValidationError('Recurring commitment not found.');
    const accounts = getAccounts();
    const targetAccountId =
      explicitAccountId || item.accountId || accounts.find((a) => a.isPrimary)?.id || accounts[0]?.id;
    if (!targetAccountId) {
      throw new ValidationError('Add an account before posting a recurring commitment.');
    }
    const tx = saveTransaction({
      type: 'expense',
      amount: item.amount,
      merchant: item.name,
      description: item.name,
      category:
        item.category && DEFAULT_CATEGORIES.includes(item.category) ? item.category : 'Bills & Utilities',
      accountId: targetAccountId,
      date: localDate(),
      notes: `Posted from recurring commitment (${item.frequency})`,
    });
    const nextDue = nextOccurrence(item.nextDue, item.frequency);
    data.recurring = data.recurring.map((r) => (r.id === id ? { ...r, nextDue } : r));
    workspace.setItem(`planning_${getActiveProfileId()}`, JSON.stringify(data));
    result = { transaction: tx, nextDue };
  });
  notifyDataUpdated();
  return result;
}

export { write as _writePlanningInternal };
