import {
  workspace,
  atomic,
  isStaging,
  getWorkspaceReadSnapshot,
  invalidateWorkspaceCache,
  getWorkspaceSizeBytes,
  subscribeWorkspaceChannel,
} from './workspace';
import { DEMO_PROFILES, INITIAL_SETTINGS } from '../data/mockData.js';
import {
  STORAGE_KEYS as KEYS,
  LEGACY_STORAGE_KEYS as LEGACY_KEYS,
  SCHEMA_VERSION,
  DATA_UPDATED_EVENT,
  SETTINGS_UPDATED_EVENT,
  STORAGE_ISSUE_EVENT,
  DEFAULT_CATEGORIES,
} from '../constants/finance.js';
import {
  ValidationError,
  StorageQuotaError,
  isPlainObject,
  validateTransaction,
  validateAccount,
  validateBudget,
  validateInvestment,
  validateSettings,
  validateBackup,
  validateByteLimit,
  validateImportRules,
} from './validation.js';
import { addMoney, subMoney, roundMoney, multiplyMoney } from '../utils/money.js';
import { setFormatterSettings, invalidateFormatterCache } from '../utils/formatCurrency.js';
import { localDate } from '../utils/financeV2.js';

export { KEYS, LEGACY_KEYS, SCHEMA_VERSION };

const TYPICAL_QUOTA_BYTES = 5 * 1024 * 1024;
const QUOTA_WARN_RATIO = 0.8;

/* ── Corruption tracking ─────────────────────────────── */

const storageIssues = new Map();

function recordStorageIssue(key, rawValue, error) {
  storageIssues.set(key, {
    key,
    rawValue,
    message: error?.message || 'Corrupt JSON value',
    detectedAt: new Date().toISOString(),
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STORAGE_ISSUE_EVENT, { detail: { key } }));
  }
}

export function getStorageIssues() {
  return Array.from(storageIssues.values());
}

export function clearStorageIssue(key) {
  if (key) storageIssues.delete(key);
  else storageIssues.clear();
}

export function resetCorruptSection(key) {
  const defaults = {
    [KEYS.TRANSACTIONS]: [],
    [KEYS.ACCOUNTS]: [],
    [KEYS.BUDGETS]: [],
    [KEYS.INVESTMENTS]: [],
    [KEYS.NETWORTH_HISTORY]: [],
    [KEYS.SETTINGS]: INITIAL_SETTINGS,
    [KEYS.INVESTMENT_SNAPSHOTS]: [],
    [KEYS.IMPORT_RULES]: [],
  };
  if (key in defaults) {
    setItem(key, defaults[key]);
  } else if (key.startsWith('planning_')) {
    setItem(key, { goals: [], recurring: [], completedLessons: [] });
  } else if (key.startsWith('imports_')) {
    setItem(key, []);
  }
  storageIssues.delete(key);
  notifyDataUpdated();
}

export function exportRawWorkspace() {
  return JSON.stringify(getWorkspaceReadSnapshot(), null, 2);
}

export function getWorkspaceQuotaStatus() {
  const sizeBytes = getWorkspaceSizeBytes();
  const ratio = sizeBytes / TYPICAL_QUOTA_BYTES;
  return {
    sizeBytes,
    maxBytes: TYPICAL_QUOTA_BYTES,
    ratio,
    isNearLimit: ratio >= QUOTA_WARN_RATIO,
  };
}

/* ── IDs ─────────────────────────────────────────────── */

export function generateId(prefix = 'id') {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    /* fall through */
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ── Events ──────────────────────────────────────────── */

export function notifyDataUpdated() {
  if (isStaging()) return;
  invalidateFormatterCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DATA_UPDATED_EVENT));
  }
}

export function notifySettingsUpdated() {
  if (isStaging()) return;
  invalidateFormatterCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SETTINGS_UPDATED_EVENT));
    window.dispatchEvent(new Event(DATA_UPDATED_EVENT));
  }
}

/**
 * Subscribe to data changes (cross-tab `storage` + BroadcastChannel + in-tab custom events).
 * @param {() => void} listener
 * @returns {() => void} unsubscribe
 */
export function subscribeToData(listener) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e) => {
    if (!e.key || e.key.startsWith('folio_v2_workspace:')) {
      invalidateWorkspaceCache();
      invalidateFormatterCache();
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(DATA_UPDATED_EVENT, listener);
  window.addEventListener(SETTINGS_UPDATED_EVENT, listener);
  const unsubChannel = subscribeWorkspaceChannel(() => {
    invalidateFormatterCache();
    listener();
  });
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(DATA_UPDATED_EVENT, listener);
    window.removeEventListener(SETTINGS_UPDATED_EVENT, listener);
    unsubChannel();
  };
}

export function subscribeToSettings(listener) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e) => {
    if (!e.key || e.key.startsWith('folio_v2_workspace:')) {
      invalidateWorkspaceCache();
      invalidateFormatterCache();
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(SETTINGS_UPDATED_EVENT, listener);
  const unsubChannel = subscribeWorkspaceChannel(() => {
    invalidateFormatterCache();
    listener();
  });
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(SETTINGS_UPDATED_EVENT, listener);
    unsubChannel();
  };
}

/* ── Low-level IO ────────────────────────────────────── */

export function getItem(key, fallback) {
  const data = workspace.getItem(key);
  if (data == null) return fallback;
  try {
    const parsed = JSON.parse(data);
    storageIssues.delete(key);
    return parsed;
  } catch (err) {
    // Preserve raw corrupt data and surface a recoverable issue instead of silently resetting.
    recordStorageIssue(key, data, err);
    console.error(`Error reading ${key} from workspace:`, err);
    return fallback;
  }
}

export function setItem(key, value) {
  try {
    workspace.setItem(key, JSON.stringify(value));
    storageIssues.delete(key);
    return true;
  } catch (err) {
    console.error(`Error writing ${key} to workspace:`, err);
    if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
      throw new StorageQuotaError();
    }
    throw err;
  }
}

/* ── Init + migrations ───────────────────────────────── */

export function getSchemaVersion() {
  try {
    const v = workspace.getItem(KEYS.SCHEMA_VERSION) ?? workspace.getItem(LEGACY_KEYS.SCHEMA_VERSION);
    return v ? Number(v) : 1;
  } catch {
    return 1;
  }
}

const MIGRATIONS = {
  // v1 -> v2: ensure schema version marker and settings defaults exist
  2: (blob) => {
    if (!blob[LEGACY_KEYS.SETTINGS] && !blob[KEYS.SETTINGS]) {
      blob[LEGACY_KEYS.SETTINGS] = JSON.stringify(INITIAL_SETTINGS);
    }
  },
  // v2 -> v3: normalize missing net worth history array
  3: (blob) => {
    if (!blob[LEGACY_KEYS.NETWORTH_HISTORY] && !blob[KEYS.NETWORTH_HISTORY]) {
      blob[LEGACY_KEYS.NETWORTH_HISTORY] = JSON.stringify([]);
    }
  },
  // v3 -> v4: backfill active profile key
  4: (blob) => {
    if (!blob[LEGACY_KEYS.ACTIVE_PROFILE] && !blob[KEYS.ACTIVE_PROFILE]) {
      blob[LEGACY_KEYS.ACTIVE_PROFILE] = 'sagnik';
    }
  },
  // v4 -> v5: migrate legacy ledger_* keys to folio_* keys, keeping pre-migration snapshot
  5: (blob) => {
    const hasLegacy = Object.values(LEGACY_KEYS).some((k) => blob[k] !== undefined);
    if (hasLegacy) {
      const preSnapshot = {};
      for (const [k, v] of Object.entries(blob)) {
        if (k !== '__meta' && !k.startsWith('backup_pre_migration_')) {
          preSnapshot[k] = v;
        }
      }
      if (Object.keys(preSnapshot).length > 0) {
        blob.backup_pre_migration_v4 = JSON.stringify(preSnapshot);
      }
    }
    const keyMap = [
      [LEGACY_KEYS.INITIALIZED, KEYS.INITIALIZED],
      [LEGACY_KEYS.ACTIVE_PROFILE, KEYS.ACTIVE_PROFILE],
      [LEGACY_KEYS.TRANSACTIONS, KEYS.TRANSACTIONS],
      [LEGACY_KEYS.ACCOUNTS, KEYS.ACCOUNTS],
      [LEGACY_KEYS.BUDGETS, KEYS.BUDGETS],
      [LEGACY_KEYS.INVESTMENTS, KEYS.INVESTMENTS],
      [LEGACY_KEYS.SETTINGS, KEYS.SETTINGS],
      [LEGACY_KEYS.NETWORTH_HISTORY, KEYS.NETWORTH_HISTORY],
    ];
    for (const [oldKey, newKey] of keyMap) {
      if (blob[oldKey] !== undefined) {
        if (blob[newKey] === undefined) {
          blob[newKey] = blob[oldKey];
        }
        delete blob[oldKey];
      }
    }
    delete blob[LEGACY_KEYS.SCHEMA_VERSION];
    for (const key of Object.keys(blob)) {
      if (key.startsWith('ledger_profile_')) {
        const suffix = key.slice('ledger_profile_'.length);
        const newProfileKey = `folio_profile_${suffix}`;
        if (blob[newProfileKey] === undefined) {
          blob[newProfileKey] = blob[key];
        }
        delete blob[key];
      }
    }
    blob[KEYS.SCHEMA_VERSION] = String(SCHEMA_VERSION);
  },
};

/**
 * Migrate an arbitrary workspace snapshot object (e.g. from cloud restore) to current schema version.
 */
export function migrateWorkspaceSnapshot(rawSnapshot) {
  const copy = { ...rawSnapshot };
  const rawVer = copy[KEYS.SCHEMA_VERSION] ?? copy[LEGACY_KEYS.SCHEMA_VERSION];
  let version = rawVer ? Number(rawVer) : 4;
  if (!Number.isFinite(version) || version < 1) version = 1;
  while (version < SCHEMA_VERSION) {
    const nextVer = version + 1;
    if (typeof MIGRATIONS[nextVer] === 'function') {
      MIGRATIONS[nextVer](copy);
    }
    version = nextVer;
  }
  delete copy.backup_pre_migration_v4;
  copy[KEYS.SCHEMA_VERSION] = String(SCHEMA_VERSION);
  return copy;
}

function runMigrationsIfNeeded() {
  const snap = getWorkspaceReadSnapshot();
  const hasAny =
    snap[KEYS.INITIALIZED] ||
    snap[LEGACY_KEYS.INITIALIZED] ||
    snap[KEYS.TRANSACTIONS] ||
    snap[LEGACY_KEYS.TRANSACTIONS];
  if (!hasAny) return;

  const currentVersion = getSchemaVersion();
  if (currentVersion >= SCHEMA_VERSION && !Object.values(LEGACY_KEYS).some((k) => snap[k] !== undefined)) {
    return;
  }

  atomic(() => {
    const working = getWorkspaceReadSnapshot();
    const startVer = getSchemaVersion();
    let v = Number.isFinite(startVer) && startVer >= 1 ? startVer : 1;
    while (v < SCHEMA_VERSION) {
      v += 1;
      if (typeof MIGRATIONS[v] === 'function') {
        MIGRATIONS[v](working);
      }
    }
    // Apply migrated keys onto workspace staged state
    const existingKeys = Object.keys(getWorkspaceReadSnapshot());
    for (const k of existingKeys) {
      if (k !== '__meta' && !(k in working)) {
        workspace.removeItem(k);
      }
    }
    for (const [k, val] of Object.entries(working)) {
      if (k !== '__meta') {
        workspace.setItem(k, val);
      }
    }
    workspace.setItem(KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
  });
}

/**
 * Get active demo profile ID ('sagnik' | 'sourav' | 'ankita').
 */
export function getActiveProfileId() {
  try {
    const active = workspace.getItem(KEYS.ACTIVE_PROFILE) ?? workspace.getItem(LEGACY_KEYS.ACTIVE_PROFILE);
    if (active && DEMO_PROFILES[active]) return active;
  } catch {
    /* fall through */
  }
  return 'sagnik';
}

export function getDemoProfilesList() {
  return Object.values(DEMO_PROFILES).map((p) => p.metadata);
}

export function getActiveProfileMetadata() {
  const id = getActiveProfileId();
  return DEMO_PROFILES[id]?.metadata || DEMO_PROFILES.sagnik.metadata;
}

/**
 * Initialize storage with default mock data if not initialized yet.
 * Runs pending schema migrations cleanly inside an atomic write.
 */
export function initStorage() {
  try {
    runMigrationsIfNeeded();
    const isInitialized = workspace.getItem(KEYS.INITIALIZED);
    const activeProfileId = getActiveProfileId();
    if (!isInitialized) {
      atomic(() => {
        const profileData = DEMO_PROFILES[activeProfileId] || DEMO_PROFILES.sagnik;
        setItem(KEYS.ACCOUNTS, profileData.accounts);
        setItem(KEYS.BUDGETS, profileData.budgets);
        setItem(KEYS.INVESTMENTS, profileData.investments);
        setItem(KEYS.NETWORTH_HISTORY, profileData.netWorthHistory);
        setItem(KEYS.SETTINGS, profileData.settings);
        setItem(KEYS.TRANSACTIONS, profileData.transactions);
        workspace.setItem(KEYS.ACTIVE_PROFILE, profileData.metadata.id);
        workspace.setItem(KEYS.INITIALIZED, 'true');
        workspace.setItem(KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
      });
    } else {
      const needsBackfill =
        !workspace.getItem(KEYS.SCHEMA_VERSION) ||
        !workspace.getItem(KEYS.ACTIVE_PROFILE) ||
        workspace.getItem(KEYS.TRANSACTIONS) == null ||
        workspace.getItem(KEYS.ACCOUNTS) == null ||
        workspace.getItem(KEYS.BUDGETS) == null ||
        workspace.getItem(KEYS.INVESTMENTS) == null ||
        workspace.getItem(KEYS.NETWORTH_HISTORY) == null ||
        workspace.getItem(KEYS.SETTINGS) == null;
      if (needsBackfill) {
        atomic(() => {
          if (!workspace.getItem(KEYS.SCHEMA_VERSION)) {
            workspace.setItem(KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
          }
          if (!workspace.getItem(KEYS.ACTIVE_PROFILE)) {
            workspace.setItem(KEYS.ACTIVE_PROFILE, 'sagnik');
          }
          if (workspace.getItem(KEYS.TRANSACTIONS) == null) setItem(KEYS.TRANSACTIONS, []);
          if (workspace.getItem(KEYS.ACCOUNTS) == null) setItem(KEYS.ACCOUNTS, []);
          if (workspace.getItem(KEYS.BUDGETS) == null) setItem(KEYS.BUDGETS, []);
          if (workspace.getItem(KEYS.INVESTMENTS) == null) setItem(KEYS.INVESTMENTS, []);
          if (workspace.getItem(KEYS.NETWORTH_HISTORY) == null) setItem(KEYS.NETWORTH_HISTORY, []);
          if (workspace.getItem(KEYS.SETTINGS) == null) setItem(KEYS.SETTINGS, INITIAL_SETTINGS);
        });
      }
    }
    setFormatterSettings(getSettings());
  } catch (err) {
    console.error('Storage initialization failed:', err);
  }
}

/**
 * Switch active demo profile to target profile ID ('sagnik' | 'sourav' | 'ankita').
 * Snapshots current working dataset under its profile key and validates/restores target dataset.
 */
export function switchDemoProfile(targetId) {
  if (!DEMO_PROFILES[targetId]) {
    console.error(`Invalid profile ID: ${targetId}`);
    return false;
  }
  try {
    atomic(() => {
      const currentId = getActiveProfileId();
      const currentSnapshot = {
        accounts: getItem(KEYS.ACCOUNTS, []),
        budgets: getItem(KEYS.BUDGETS, []),
        investments: getItem(KEYS.INVESTMENTS, []),
        netWorthHistory: getItem(KEYS.NETWORTH_HISTORY, []),
        settings: getItem(KEYS.SETTINGS, null),
        transactions: getItem(KEYS.TRANSACTIONS, []),
      };
      workspace.setItem(`folio_profile_${currentId}`, JSON.stringify(currentSnapshot));

      let targetData = null;
      try {
        const saved =
          workspace.getItem(`folio_profile_${targetId}`) ?? workspace.getItem(`ledger_profile_${targetId}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (validateBackup(parsed).ok) {
            targetData = parsed;
          }
        }
      } catch {
        targetData = null;
      }

      const profileSeed = DEMO_PROFILES[targetId];
      setItem(KEYS.ACCOUNTS, targetData?.accounts || profileSeed.accounts);
      setItem(KEYS.BUDGETS, targetData?.budgets || profileSeed.budgets);
      setItem(KEYS.INVESTMENTS, targetData?.investments || profileSeed.investments);
      setItem(KEYS.NETWORTH_HISTORY, targetData?.netWorthHistory || profileSeed.netWorthHistory);
      setItem(KEYS.SETTINGS, targetData?.settings || profileSeed.settings);
      setItem(KEYS.TRANSACTIONS, targetData?.transactions || profileSeed.transactions);

      workspace.setItem(KEYS.ACTIVE_PROFILE, targetId);
      workspace.setItem(KEYS.INITIALIZED, 'true');
      workspace.setItem(KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
    });

    setFormatterSettings(getSettings());
    notifySettingsUpdated();
    return true;
  } catch (err) {
    console.error('Failed to switch demo profile:', err);
    return false;
  }
}

/**
 * Reset a demo profile back to its clean student seed dataset.
 */
export function resetDemoProfile(profileId) {
  const id = profileId || getActiveProfileId();
  if (!DEMO_PROFILES[id]) return false;
  try {
    atomic(() => {
      workspace.removeItem(`folio_profile_${id}`);
      workspace.removeItem(`ledger_profile_${id}`);
      const target = DEMO_PROFILES[id];
      if (id === getActiveProfileId()) {
        setItem(KEYS.ACCOUNTS, target.accounts);
        setItem(KEYS.BUDGETS, target.budgets);
        setItem(KEYS.INVESTMENTS, target.investments);
        setItem(KEYS.NETWORTH_HISTORY, target.netWorthHistory);
        setItem(KEYS.SETTINGS, target.settings);
        setItem(KEYS.TRANSACTIONS, target.transactions);
      }
    });
    if (id === getActiveProfileId()) {
      setFormatterSettings(getSettings());
      notifySettingsUpdated();
    }
    return true;
  } catch (err) {
    console.error('Failed to reset profile:', err);
    return false;
  }
}

/* ── Single-pass workspace read ──────────────────────── */

function parseFromSnapshot(snap, key, legacyKey, fallback) {
  const raw = snap[key] ?? (legacyKey ? snap[legacyKey] : null);
  if (raw == null) return fallback;
  try {
    const parsed = JSON.parse(raw);
    storageIssues.delete(key);
    return parsed;
  } catch (err) {
    recordStorageIssue(key, raw, err);
    return fallback;
  }
}

/**
 * Read all active workspace slices in a single workspace blob parse.
 */
export function readAllData() {
  const snap = getWorkspaceReadSnapshot();
  const activeRaw = snap[KEYS.ACTIVE_PROFILE] ?? snap[LEGACY_KEYS.ACTIVE_PROFILE];
  const activeProfileId = activeRaw && DEMO_PROFILES[activeRaw] ? activeRaw : 'sagnik';

  const storedSettings = parseFromSnapshot(snap, KEYS.SETTINGS, LEGACY_KEYS.SETTINGS, null);
  const settings = { ...INITIAL_SETTINGS, ...(storedSettings || {}) };
  setFormatterSettings(settings);

  const planning = parseFromSnapshot(snap, `planning_${activeProfileId}`, null, {
    goals: [],
    recurring: [],
    completedLessons: [],
  });

  return {
    transactions: parseFromSnapshot(snap, KEYS.TRANSACTIONS, LEGACY_KEYS.TRANSACTIONS, []),
    accounts: parseFromSnapshot(snap, KEYS.ACCOUNTS, LEGACY_KEYS.ACCOUNTS, []),
    budgets: parseFromSnapshot(snap, KEYS.BUDGETS, LEGACY_KEYS.BUDGETS, []),
    investments: parseFromSnapshot(snap, KEYS.INVESTMENTS, LEGACY_KEYS.INVESTMENTS, []),
    settings,
    netWorthHistory: parseFromSnapshot(snap, KEYS.NETWORTH_HISTORY, LEGACY_KEYS.NETWORTH_HISTORY, []),
    planning: {
      goals: Array.isArray(planning?.goals) ? planning.goals : [],
      recurring: Array.isArray(planning?.recurring) ? planning.recurring : [],
      completedLessons: Array.isArray(planning?.completedLessons) ? planning.completedLessons : [],
    },
    imports: parseFromSnapshot(snap, `imports_${activeProfileId}`, null, []),
    investmentSnapshots: parseFromSnapshot(snap, KEYS.INVESTMENT_SNAPSHOTS, null, []),
    importRules: parseFromSnapshot(snap, KEYS.IMPORT_RULES, null, []),
    syncMeta: parseFromSnapshot(snap, KEYS.SYNC_META, null, null),
    activeProfileId,
    activeProfile: DEMO_PROFILES[activeProfileId]?.metadata || DEMO_PROFILES.sagnik.metadata,
    demoProfiles: getDemoProfilesList(),
    storageIssues: getStorageIssues(),
    quota: getWorkspaceQuotaStatus(),
  };
}

export { validateBackup };

// ==========================================
// TRANSACTIONS
// ==========================================

export function getTransactions() {
  return getItem(KEYS.TRANSACTIONS, []);
}

function normalizeTransaction(input) {
  if (!isPlainObject(input)) {
    throw new ValidationError('Transaction must be an object', ['Transaction must be an object']);
  }
  const type = input.type || 'expense';
  const rawAmount = input.amount === '' || input.amount == null ? NaN : Number(input.amount);
  const amount = Number.isFinite(rawAmount) ? roundMoney(rawAmount) : rawAmount;
  const category =
    type === 'transfer'
      ? 'Other'
      : input.category && DEFAULT_CATEGORIES.includes(input.category)
        ? input.category
        : input.category || 'Other';

  return {
    ...input,
    id: input.id || generateId('tx'),
    type,
    amount,
    category,
    merchant:
      typeof input.merchant === 'string'
        ? input.merchant.trim()
        : input.description
          ? String(input.description).trim()
          : '',
    description:
      typeof input.description === 'string'
        ? input.description.trim()
        : input.merchant
          ? String(input.merchant).trim()
          : '',
    notes: typeof input.notes === 'string' ? input.notes.trim() : '',
    person: typeof input.person === 'string' ? input.person.trim() : '',
    date: input.date || localDate(),
  };
}

export function saveTransaction(transaction) {
  const result = atomic(() => saveTransactionInternal(transaction));
  notifyDataUpdated();
  return result;
}
function saveTransactionInternal(transaction) {
  const newTx = normalizeTransaction(transaction);
  const accounts = getAccounts();
  const accountIds = new Set(accounts.map((a) => a.id));
  const errors = validateTransaction(newTx, { strict: true, accountIds });
  if (errors.length) {
    throw new ValidationError(errors[0], errors);
  }

  const transactions = getTransactions();
  const updated = [newTx, ...transactions];
  setItem(KEYS.TRANSACTIONS, updated);

  applyTransactionToAccounts(newTx, 'add');
  return newTx;
}

/**
 * Update a transaction. Supports both signatures:
 *   updateTransaction(updatedTx)        (current callers)
 *   updateTransaction(id, patch)        (documented API)
 */
export function updateTransaction(idOrTx, patch) {
  const result = atomic(() => updateTransactionInternal(idOrTx, patch));
  notifyDataUpdated();
  return result;
}
function updateTransactionInternal(idOrTx, patch) {
  let updatedTx;
  if (typeof idOrTx === 'string') {
    updatedTx = { ...(patch || {}), id: idOrTx };
  } else {
    updatedTx = idOrTx;
  }
  if (!updatedTx || !updatedTx.id) throw new ValidationError('updateTransaction requires an id');

  const transactions = getTransactions();
  const existingIndex = transactions.findIndex((t) => t.id === updatedTx.id);

  if (existingIndex === -1) {
    return saveTransactionInternal(updatedTx);
  }

  const oldTx = transactions[existingIndex];
  const merged = normalizeTransaction({
    ...oldTx,
    ...updatedTx,
    amount: updatedTx.amount !== undefined ? updatedTx.amount : oldTx.amount,
  });

  const accounts = getAccounts();
  const accountIds = new Set(accounts.map((a) => a.id));
  const errors = validateTransaction(merged, { strict: true, accountIds });
  if (errors.length) {
    throw new ValidationError(errors[0], errors);
  }

  revertAndApplyTransactionBalance(oldTx, merged);

  transactions[existingIndex] = merged;
  setItem(KEYS.TRANSACTIONS, transactions);
  return merged;
}

export function deleteTransaction(id) {
  const result = atomic(() => deleteTransactionInternal(id));
  notifyDataUpdated();
  return result;
}
function deleteTransactionInternal(id) {
  const transactions = getTransactions();
  const txToDelete = transactions.find((t) => t.id === id);

  const updated = transactions.filter((t) => t.id !== id);
  setItem(KEYS.TRANSACTIONS, updated);

  if (txToDelete) {
    applyTransactionToAccounts(txToDelete, 'revert');
  }
  return true;
}

/**
 * Compute the balance delta for a transaction on a given account.
 */
function deltaForAccount(tx, accountId, accountsList = getAccounts()) {
  if (tx.balanceImpact === 'history') return 0;
  const amount = roundMoney(Number(tx.amount) || 0);
  const acc = accountsList.find((a) => a.id === accountId);
  const accType = acc ? acc.type : 'savings';

  if (tx.type === 'expense') {
    return accType === 'credit' ? amount : -amount;
  }
  if (tx.type === 'income') {
    return accType === 'credit' ? -amount : amount;
  }
  if (tx.type === 'transfer') {
    if (tx.accountId === accountId) return accType === 'credit' ? amount : -amount;
    if (tx.toAccountId === accountId) return accType === 'credit' ? -amount : amount;
    return 0;
  }
  return 0;
}

function writeAccounts(accounts) {
  setItem(KEYS.ACCOUNTS, accounts);
}

function applyTransactionToAccounts(tx, mode = 'add') {
  const sign = mode === 'revert' ? -1 : 1;
  const accounts = getAccounts();
  let touched = false;

  const applyDelta = (accountId, delta) => {
    if (!accountId || !delta) return;
    const idx = accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) return;
    const acc = accounts[idx];
    const nextBalance = sign > 0 ? addMoney(acc.balance || 0, delta) : subMoney(acc.balance || 0, delta);
    accounts[idx] = { ...acc, balance: nextBalance };
    touched = true;
  };

  if (tx.type === 'transfer') {
    applyDelta(tx.accountId, deltaForAccount(tx, tx.accountId, accounts));
    applyDelta(tx.toAccountId, deltaForAccount(tx, tx.toAccountId, accounts));
  } else if (tx.accountId) {
    applyDelta(tx.accountId, deltaForAccount(tx, tx.accountId, accounts));
  }

  if (touched) writeAccounts(accounts);
}

function revertAndApplyTransactionBalance(oldTx, newTx) {
  const accounts = getAccounts();
  let touched = false;

  const oldDeltas = [];
  const newDeltas = [];
  const snapshotDelta = (tx, arr) => {
    if (tx.type === 'transfer') {
      if (tx.accountId) arr.push([tx.accountId, deltaForAccount(tx, tx.accountId, accounts)]);
      if (tx.toAccountId) arr.push([tx.toAccountId, deltaForAccount(tx, tx.toAccountId, accounts)]);
    } else if (tx.accountId) {
      arr.push([tx.accountId, deltaForAccount(tx, tx.accountId, accounts)]);
    }
  };
  snapshotDelta(oldTx, oldDeltas);
  snapshotDelta(newTx, newDeltas);

  oldDeltas.forEach(([id, d]) => {
    const idx = accounts.findIndex((a) => a.id === id);
    if (idx !== -1) {
      accounts[idx] = { ...accounts[idx], balance: subMoney(accounts[idx].balance || 0, d) };
      touched = true;
    }
  });
  newDeltas.forEach(([id, d]) => {
    const idx = accounts.findIndex((a) => a.id === id);
    if (idx !== -1) {
      accounts[idx] = { ...accounts[idx], balance: addMoney(accounts[idx].balance || 0, d) };
      touched = true;
    }
  });

  if (touched) writeAccounts(accounts);
}

function updateAccountBalanceForTx(tx, mode = 'add') {
  applyTransactionToAccounts(tx, mode);
}
export { updateAccountBalanceForTx };

// ==========================================
// ACCOUNTS
// ==========================================

export function getAccounts() {
  return getItem(KEYS.ACCOUNTS, []);
}

function normalizeAccount(input) {
  if (!isPlainObject(input)) {
    throw new ValidationError('Account must be an object', ['Account must be an object']);
  }
  const rawBalance = input.balance === undefined || input.balance === null ? 0 : Number(input.balance);
  return {
    ...input,
    id: input.id || generateId('acc'),
    name: typeof input.name === 'string' ? input.name.trim() : '',
    balance: Number.isFinite(rawBalance) ? roundMoney(rawBalance) : rawBalance,
  };
}

export function saveAccount(account) {
  const newAcc = normalizeAccount(account);
  const errors = validateAccount(newAcc);
  if (errors.length) throw new ValidationError(errors[0], errors);

  atomic(() => {
    const accounts = getAccounts();
    setItem(KEYS.ACCOUNTS, [...accounts, newAcc]);
  });
  notifyDataUpdated();
  return newAcc;
}

export function updateAccount(idOrAcc, patch) {
  const updatedAccount = typeof idOrAcc === 'string' ? { ...(patch || {}), id: idOrAcc } : idOrAcc;
  if (!isPlainObject(updatedAccount) || !updatedAccount.id) {
    throw new ValidationError('updateAccount requires an id');
  }

  let saved;
  atomic(() => {
    const accounts = getAccounts();
    const index = accounts.findIndex((a) => a.id === updatedAccount.id);

    if (index === -1) {
      const normalized = normalizeAccount(updatedAccount);
      const errors = validateAccount(normalized);
      if (errors.length) throw new ValidationError(errors[0], errors);
      setItem(KEYS.ACCOUNTS, [...accounts, normalized]);
      saved = normalized;
      return;
    }

    const merged = normalizeAccount({
      ...accounts[index],
      ...updatedAccount,
      balance: updatedAccount.balance !== undefined ? updatedAccount.balance : accounts[index].balance,
    });
    const errors = validateAccount(merged);
    if (errors.length) throw new ValidationError(errors[0], errors);

    accounts[index] = merged;
    setItem(KEYS.ACCOUNTS, accounts);
    saved = merged;
  });
  notifyDataUpdated();
  return saved;
}

export function getAccountUsage(accountId) {
  const txs = getTransactions();
  const count = txs.filter((t) => t.accountId === accountId || t.toAccountId === accountId).length;
  return { count, hasTransactions: count > 0 };
}

export function reassignTransactions(fromAccountId, toAccountId) {
  if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) return 0;
  let moved = 0;
  atomic(() => {
    const accounts = getAccounts();
    if (
      accounts.find((a) => a.id === fromAccountId)?.type !== accounts.find((a) => a.id === toAccountId)?.type
    ) {
      throw new ValidationError('Reassign only to an account of the same type.');
    }
    const txs = getTransactions();
    if (
      txs.some(
        (t) =>
          t.type === 'transfer' &&
          [t.accountId, t.toAccountId].includes(fromAccountId) &&
          [t.accountId, t.toAccountId].includes(toAccountId)
      )
    ) {
      throw new ValidationError('Reassignment would merge both sides of a transfer. Choose another account.');
    }
    const updated = txs.map((t) => {
      let changed = false;
      const next = { ...t };
      if (t.accountId === fromAccountId) {
        next.accountId = toAccountId;
        changed = true;
      }
      if (t.toAccountId === fromAccountId) {
        next.toAccountId = toAccountId;
        changed = true;
      }
      if (changed) moved += 1;
      return next;
    });
    if (moved > 0) {
      setItem(KEYS.TRANSACTIONS, updated);
    }
  });
  if (moved > 0) notifyDataUpdated();
  return moved;
}

export function deleteAccount(id, options = {}) {
  const { reassignTo = null } = options;
  atomic(() => {
    const usage = getAccountUsage(id);
    if (usage.hasTransactions && !reassignTo) {
      const err = new Error(
        `Account is used by ${usage.count} transaction(s). Reassign or delete those transactions first.`
      );
      err.code = 'ACCOUNT_IN_USE';
      err.count = usage.count;
      throw err;
    }
    if (reassignTo) {
      reassignTransactions(id, reassignTo);
    }
    const accounts = getAccounts();
    const updated = accounts.filter((a) => a.id !== id);
    setItem(KEYS.ACCOUNTS, updated);
  });
  notifyDataUpdated();
  return true;
}

// ==========================================
// BUDGETS
// ==========================================

export function getBudgets() {
  return getItem(KEYS.BUDGETS, []);
}

function normalizeBudget(input) {
  if (!isPlainObject(input)) {
    throw new ValidationError('Budget must be an object', ['Budget must be an object']);
  }
  const rawLimit = input.limit === '' || input.limit == null ? NaN : Number(input.limit);
  return {
    ...input,
    id: input.id || generateId('bud'),
    category: typeof input.category === 'string' ? input.category.trim() : '',
    limit: Number.isFinite(rawLimit) ? roundMoney(rawLimit) : rawLimit,
  };
}

export function saveBudget(budget) {
  const newBudget = normalizeBudget(budget);
  const errors = validateBudget(newBudget);
  if (errors.length) throw new ValidationError(errors[0], errors);

  atomic(() => {
    const budgets = getBudgets();
    setItem(KEYS.BUDGETS, [...budgets, newBudget]);
  });
  notifyDataUpdated();
  return newBudget;
}

export function updateBudget(idOrBudget, patch) {
  const updatedBudget = typeof idOrBudget === 'string' ? { ...(patch || {}), id: idOrBudget } : idOrBudget;
  if (!isPlainObject(updatedBudget) || !updatedBudget.id) {
    throw new ValidationError('updateBudget requires an id');
  }

  let saved;
  atomic(() => {
    const budgets = getBudgets();
    const index = budgets.findIndex((b) => b.id === updatedBudget.id);
    if (index === -1) {
      const normalized = normalizeBudget(updatedBudget);
      const errors = validateBudget(normalized);
      if (errors.length) throw new ValidationError(errors[0], errors);
      setItem(KEYS.BUDGETS, [...budgets, normalized]);
      saved = normalized;
      return;
    }
    const merged = normalizeBudget({
      ...budgets[index],
      ...updatedBudget,
      limit: updatedBudget.limit !== undefined ? updatedBudget.limit : budgets[index].limit,
    });
    const errors = validateBudget(merged);
    if (errors.length) throw new ValidationError(errors[0], errors);
    budgets[index] = merged;
    setItem(KEYS.BUDGETS, budgets);
    saved = merged;
  });
  notifyDataUpdated();
  return saved;
}

export function deleteBudget(id) {
  atomic(() => {
    const budgets = getBudgets();
    setItem(
      KEYS.BUDGETS,
      budgets.filter((b) => b.id !== id)
    );
  });
  notifyDataUpdated();
  return true;
}

// ==========================================
// INVESTMENTS & VALUATION SNAPSHOTS
// ==========================================

export function getInvestments() {
  return getItem(KEYS.INVESTMENTS, []);
}

export function getInvestmentSnapshots() {
  return getItem(KEYS.INVESTMENT_SNAPSHOTS, []);
}

function recordInvestmentSnapshotInternal(investments) {
  if (!Array.isArray(investments) || !investments.length) return;
  const today = localDate();
  const totalCurrent = roundMoney(investments.reduce((sum, inv) => addMoney(sum, inv.currentValue || 0), 0));
  const totalInvested = roundMoney(
    investments.reduce((sum, inv) => addMoney(sum, inv.investedValue || 0), 0)
  );
  const snapshots = getInvestmentSnapshots();
  const idx = snapshots.findIndex((s) => s.date === today);
  const entry = { date: today, totalCurrent, totalInvested };
  if (idx === -1) snapshots.push(entry);
  else snapshots[idx] = entry;
  snapshots.sort((a, b) => a.date.localeCompare(b.date));
  setItem(KEYS.INVESTMENT_SNAPSHOTS, snapshots.slice(-365));
}

function normalizeInvestment(input) {
  if (!isPlainObject(input)) {
    throw new ValidationError('Investment must be an object', ['Investment must be an object']);
  }
  const units = input.units === '' || input.units == null ? 0 : Number(input.units);
  const avgPrice = input.avgPrice === '' || input.avgPrice == null ? 0 : Number(input.avgPrice);
  const currentPrice =
    input.currentPrice === undefined || input.currentPrice === null || input.currentPrice === ''
      ? avgPrice
      : Number(input.currentPrice);

  return {
    ...input,
    id: input.id || generateId('inv'),
    name: typeof input.name === 'string' ? input.name.trim() : '',
    units,
    avgPrice,
    currentPrice,
    investedValue: Number.isFinite(units) && Number.isFinite(avgPrice) ? multiplyMoney(avgPrice, units) : 0,
    currentValue:
      Number.isFinite(units) && Number.isFinite(currentPrice) ? multiplyMoney(currentPrice, units) : 0,
  };
}

export function saveInvestment(investment) {
  const newInv = normalizeInvestment(investment);
  const errors = validateInvestment(newInv);
  if (errors.length) throw new ValidationError(errors[0], errors);

  atomic(() => {
    const investments = getInvestments();
    const next = [...investments, newInv];
    setItem(KEYS.INVESTMENTS, next);
    recordInvestmentSnapshotInternal(next);
  });
  notifyDataUpdated();
  return newInv;
}

export function updateInvestment(idOrInv, patch) {
  const updatedInvestment = typeof idOrInv === 'string' ? { ...(patch || {}), id: idOrInv } : idOrInv;
  if (!isPlainObject(updatedInvestment) || !updatedInvestment.id) {
    throw new ValidationError('updateInvestment requires an id');
  }

  let saved;
  atomic(() => {
    const investments = getInvestments();
    const index = investments.findIndex((i) => i.id === updatedInvestment.id);

    if (index === -1) {
      const normalized = normalizeInvestment(updatedInvestment);
      const errors = validateInvestment(normalized);
      if (errors.length) throw new ValidationError(errors[0], errors);
      const next = [...investments, normalized];
      setItem(KEYS.INVESTMENTS, next);
      recordInvestmentSnapshotInternal(next);
      saved = normalized;
      return;
    }

    const merged = normalizeInvestment({ ...investments[index], ...updatedInvestment });
    const errors = validateInvestment(merged);
    if (errors.length) throw new ValidationError(errors[0], errors);

    investments[index] = merged;
    setItem(KEYS.INVESTMENTS, investments);
    recordInvestmentSnapshotInternal(investments);
    saved = merged;
  });
  notifyDataUpdated();
  return saved;
}

export function deleteInvestment(id) {
  atomic(() => {
    const investments = getInvestments();
    const next = investments.filter((i) => i.id !== id);
    setItem(KEYS.INVESTMENTS, next);
    if (next.length) recordInvestmentSnapshotInternal(next);
  });
  notifyDataUpdated();
  return true;
}

// ==========================================
// IMPORT RULES & SYNC METADATA
// ==========================================

export function getImportRules() {
  return getItem(KEYS.IMPORT_RULES, []);
}

export function saveImportRule(rule) {
  const nextRule = {
    id: rule?.id || generateId('rule'),
    pattern: typeof rule?.pattern === 'string' ? rule.pattern.trim() : '',
    category: rule?.category || '',
  };
  const current = getImportRules().filter((r) => r.id !== nextRule.id);
  const next = [nextRule, ...current];
  const errors = validateImportRules(next);
  if (errors.length) throw new ValidationError(errors[0], errors);
  setItem(KEYS.IMPORT_RULES, next);
  notifyDataUpdated();
  return nextRule;
}

export function deleteImportRule(id) {
  const next = getImportRules().filter((r) => r.id !== id);
  setItem(KEYS.IMPORT_RULES, next);
  notifyDataUpdated();
}

export function getSyncMeta() {
  return getItem(KEYS.SYNC_META, null);
}

export function saveSyncMeta(meta) {
  setItem(KEYS.SYNC_META, meta);
  notifyDataUpdated();
}

// ==========================================
// SETTINGS
// ==========================================

export function getSettings() {
  const stored = getItem(KEYS.SETTINGS, null);
  return { ...INITIAL_SETTINGS, ...(stored || {}) };
}

export function saveSettings(newSettings) {
  if (!isPlainObject(newSettings)) throw new ValidationError('Settings must be an object');
  let updated;
  atomic(() => {
    const current = getSettings();
    updated = { ...current, ...newSettings };
    const errors = validateSettings(updated);
    if (errors.length) throw new ValidationError(errors[0], errors);
    setItem(KEYS.SETTINGS, updated);
  });
  setFormatterSettings(updated);
  notifySettingsUpdated();
  return updated;
}

// ==========================================
// NET WORTH HISTORY
// ==========================================

export function getNetWorthHistory() {
  return getItem(KEYS.NETWORTH_HISTORY, []);
}

export function saveNetWorthHistory(historyArray) {
  if (!Array.isArray(historyArray)) throw new ValidationError('Net worth history must be an array');
  setItem(KEYS.NETWORTH_HISTORY, historyArray);
  notifyDataUpdated();
  return historyArray;
}

export function saveNetWorthSnapshot({ monthKey, assets, liabilities, netWorth, label } = {}) {
  if (!monthKey) throw new ValidationError('monthKey is required');
  let entry;
  atomic(() => {
    const history = getNetWorthHistory();
    const idx = history.findIndex((h) => h.monthKey === monthKey);
    entry = {
      monthKey,
      label: label || monthKey,
      shortLabel: (label || monthKey).slice(0, 3),
      assets: roundMoney(Number(assets) || 0),
      liabilities: roundMoney(Number(liabilities) || 0),
      netWorth: roundMoney(Number(netWorth) || 0),
    };
    if (idx === -1) history.push(entry);
    else history[idx] = { ...history[idx], ...entry };
    history.sort((a, b) => String(a.monthKey).localeCompare(String(b.monthKey)));
    setItem(KEYS.NETWORTH_HISTORY, history);
  });
  notifyDataUpdated();
  return entry;
}

// ==========================================
// BACKUP / EXPORT / IMPORT / RESET
// ==========================================

export function exportAllData({ shareSafe = false } = {}) {
  const sanitizeTx = (t) =>
    shareSafe
      ? {
          ...t,
          notes: '',
          person: '',
        }
      : t;
  const sanitizeAcc = (a) =>
    shareSafe
      ? {
          ...a,
          accountNumber: a.accountNumber ? '••••' : '',
        }
      : a;

  const backup = {
    version: String(SCHEMA_VERSION),
    schemaVersion: SCHEMA_VERSION,
    shareSafe: shareSafe || undefined,
    exportedAt: new Date().toISOString(),
    transactions: getTransactions().map(sanitizeTx),
    accounts: getAccounts().map(sanitizeAcc),
    budgets: getBudgets(),
    investments: getInvestments(),
    settings: shareSafe ? { ...getSettings(), userName: 'User', email: '' } : getSettings(),
    netWorthHistory: getNetWorthHistory(),
    planning: getItem(`planning_${getActiveProfileId()}`, { goals: [], recurring: [], completedLessons: [] }),
    imports: getItem(`imports_${getActiveProfileId()}`, []),
    investmentSnapshots: getInvestmentSnapshots(),
    importRules: getImportRules(),
  };
  return JSON.stringify(backup, null, 2);
}

/** Trigger a file download (Blob — safe for large datasets). */
export function downloadTextFile(content, filename, mimeType = 'application/json') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function downloadBackup(filename, options = {}) {
  const dataStr = exportAllData(options);
  const name =
    filename ||
    `folio_backup_${options.shareSafe ? 'redacted_' : ''}${new Date().toISOString().split('T')[0]}.json`;
  return downloadTextFile(dataStr, name, 'application/json');
}

export function createPreImportBackup() {
  try {
    return downloadBackup(`folio_backup_pre_import_${new Date().toISOString().split('T')[0]}.json`);
  } catch {
    return null;
  }
}

export function importData(jsonString) {
  if (typeof jsonString === 'string') {
    validateByteLimit(jsonString);
  }
  const result = atomic(() => importDataInternal(jsonString));
  setFormatterSettings(getSettings());
  notifySettingsUpdated();
  return result;
}

function importDataInternal(jsonString) {
  let data;
  try {
    data = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;
  } catch {
    const err = new Error('Invalid JSON: file could not be parsed');
    err.code = 'INVALID_JSON';
    throw err;
  }
  const { ok, errors } = validateBackup(data);
  if (!ok) {
    const err = new Error(
      `Invalid backup: ${errors.slice(0, 3).join('; ')}${errors.length > 3 ? ` (+${errors.length - 3} more)` : ''}`
    );
    err.code = 'INVALID_BACKUP';
    err.details = errors;
    throw err;
  }

  if (Array.isArray(data.transactions)) setItem(KEYS.TRANSACTIONS, data.transactions);
  if (Array.isArray(data.accounts)) setItem(KEYS.ACCOUNTS, data.accounts);
  if (Array.isArray(data.budgets)) setItem(KEYS.BUDGETS, data.budgets);
  if (Array.isArray(data.investments)) setItem(KEYS.INVESTMENTS, data.investments);
  if (Array.isArray(data.netWorthHistory)) setItem(KEYS.NETWORTH_HISTORY, data.netWorthHistory);
  if (data.settings && typeof data.settings === 'object') {
    setItem(KEYS.SETTINGS, { ...INITIAL_SETTINGS, ...data.settings });
  }
  if (data.planning) setItem(`planning_${getActiveProfileId()}`, data.planning);
  if (data.imports) setItem(`imports_${getActiveProfileId()}`, data.imports);
  if (Array.isArray(data.investmentSnapshots)) setItem(KEYS.INVESTMENT_SNAPSHOTS, data.investmentSnapshots);
  if (Array.isArray(data.importRules)) setItem(KEYS.IMPORT_RULES, data.importRules);
  workspace.setItem(KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
  workspace.setItem(KEYS.INITIALIZED, 'true');
  return true;
}

export function clearAllData() {
  return resetToDemo();
}

export function resetToDemo() {
  try {
    atomic(() => {
      const activeId = getActiveProfileId();
      workspace.removeItem(`folio_profile_${activeId}`);
      workspace.removeItem(`ledger_profile_${activeId}`);
      workspace.removeItem(`planning_${activeId}`);
      workspace.removeItem(`imports_${activeId}`);
      workspace.removeItem(KEYS.TRANSACTIONS);
      workspace.removeItem(KEYS.ACCOUNTS);
      workspace.removeItem(KEYS.BUDGETS);
      workspace.removeItem(KEYS.INVESTMENTS);
      workspace.removeItem(KEYS.SETTINGS);
      workspace.removeItem(KEYS.NETWORTH_HISTORY);
      workspace.removeItem(KEYS.INVESTMENT_SNAPSHOTS);
      workspace.removeItem(KEYS.IMPORT_RULES);
      workspace.removeItem(KEYS.INITIALIZED);
      workspace.setItem(KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));

      const profileData = DEMO_PROFILES[activeId] || DEMO_PROFILES.sagnik;
      setItem(KEYS.ACCOUNTS, profileData.accounts);
      setItem(KEYS.BUDGETS, profileData.budgets);
      setItem(KEYS.INVESTMENTS, profileData.investments);
      setItem(KEYS.NETWORTH_HISTORY, profileData.netWorthHistory);
      setItem(KEYS.SETTINGS, profileData.settings);
      setItem(KEYS.TRANSACTIONS, profileData.transactions);
      workspace.setItem(KEYS.ACTIVE_PROFILE, profileData.metadata.id);
      workspace.setItem(KEYS.INITIALIZED, 'true');
      workspace.setItem(KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
    });
    clearStorageIssue();
    setFormatterSettings(getSettings());
    notifySettingsUpdated();
    return true;
  } catch (err) {
    console.error('Failed to reset data:', err);
    return false;
  }
}

export function eraseAllData() {
  try {
    atomic(() => {
      const activeId = getActiveProfileId();
      workspace.removeItem(`planning_${activeId}`);
      workspace.removeItem(`imports_${activeId}`);
      for (const k of [...Object.values(KEYS), ...Object.values(LEGACY_KEYS)]) {
        workspace.removeItem(k);
      }
      Object.keys(DEMO_PROFILES).forEach((k) => {
        workspace.removeItem(`folio_profile_${k}`);
        workspace.removeItem(`ledger_profile_${k}`);
        workspace.removeItem(`planning_${k}`);
        workspace.removeItem(`imports_${k}`);
      });
      workspace.setItem(KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
      setItem(KEYS.TRANSACTIONS, []);
      setItem(KEYS.ACCOUNTS, []);
      setItem(KEYS.BUDGETS, []);
      setItem(KEYS.INVESTMENTS, []);
      setItem(KEYS.NETWORTH_HISTORY, []);
      setItem(KEYS.INVESTMENT_SNAPSHOTS, []);
      setItem(KEYS.IMPORT_RULES, []);
      setItem(KEYS.SETTINGS, { ...INITIAL_SETTINGS, userName: 'User', email: '' });
      workspace.setItem(KEYS.INITIALIZED, 'true');
    });
    clearStorageIssue();
    setFormatterSettings(getSettings());
    notifySettingsUpdated();
    return true;
  } catch (err) {
    console.error('Failed to erase data:', err);
    return false;
  }
}
