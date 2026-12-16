import { describe, it, expect, beforeEach } from 'vitest';
import {
  eraseAllData,
  initStorage,
  saveAccount,
  saveTransaction,
  saveBudget,
  saveInvestment,
  getTransactions,
  getAccounts,
  getInvestmentSnapshots,
  importData,
  exportAllData,
  getStorageIssues,
  getItem,
  KEYS,
  SCHEMA_VERSION,
  getSchemaVersion,
  saveImportRule,
} from './storage.js';
import {
  ValidationError,
  BackupTooLargeError,
  MAX_BACKUP_BYTES,
  validateWorkspaceSnapshot,
} from './validation.js';
import { createWorkspaceClient, snapshotWorkspaceForCloud } from './workspace.js';
import {
  saveGoal,
  saveRecurring,
  removePlanItem,
  getGoalAllocationStatus,
  rebalanceGoalsForAccount,
  postRecurring,
  getPlanning,
} from './planning.js';
import { parseStatement, exportTransactionsCSV, commitStatement } from './statements.js';
import { encryptBackupText, decryptBackupText, isEncryptedBackup } from './crypto.js';

describe('strict validation, rollback, and storage safety (P0-4, P0-6, P0-7, P0-8, P1-3..P1-6)', () => {
  let accA;

  beforeEach(() => {
    localStorage.clear();
    eraseAllData();
    accA = saveAccount({ name: 'Checking', type: 'savings', balance: 5000 });
    saveAccount({ name: 'Credit', type: 'credit', balance: 0 });
  });

  it('rejects invalid transactions and leaves balances untouched', () => {
    expect(() =>
      saveTransaction({ type: 'expense', amount: -50, accountId: accA.id, date: '2026-09-01' })
    ).toThrow(ValidationError);

    expect(() =>
      saveTransaction({ type: 'expense', amount: 0, accountId: accA.id, date: '2026-09-01' })
    ).toThrow(ValidationError);

    expect(() =>
      saveTransaction({ type: 'expense', amount: 100, accountId: accA.id, date: '2026-02-31' })
    ).toThrow(ValidationError);

    expect(() =>
      saveTransaction({ type: 'transfer', amount: 100, accountId: accA.id, date: '2026-09-01' })
    ).toThrow(ValidationError);

    expect(() =>
      saveTransaction({ type: 'expense', amount: 100, accountId: 'nonexistent', date: '2026-09-01' })
    ).toThrow(ValidationError);

    expect(() =>
      saveTransaction({
        type: 'expense',
        amount: 100,
        accountId: accA.id,
        date: '2026-09-01',
        merchant: 'x'.repeat(201),
      })
    ).toThrow(ValidationError);

    expect(getTransactions()).toHaveLength(0);
    expect(getAccounts().find((a) => a.id === accA.id).balance).toBe(5000);
  });

  it('rejects invalid accounts, budgets, investments, and recurring items', () => {
    expect(() => saveAccount({ name: '', type: 'savings', balance: 100 })).toThrow(ValidationError);
    expect(() => saveBudget({ category: 'Food & Dining', limit: -1 })).toThrow(ValidationError);
    expect(() => saveInvestment({ name: 'Nifty', units: -2, avgPrice: 100 })).toThrow(ValidationError);
    expect(() =>
      saveRecurring({ name: 'Rent', amount: 1000, nextDue: '2026-02-30', frequency: 'monthly' })
    ).toThrow(ValidationError);
    expect(() => removePlanItem('invalid_kind', 'id-1')).toThrow(ValidationError);
  });

  it('rejects backups exceeding MAX_BACKUP_BYTES', () => {
    const huge = '{"transactions":[' + ' '.repeat(MAX_BACKUP_BYTES + 10) + ']}';
    expect(() => importData(huge)).toThrow(BackupTooLargeError);
  });

  it('rejects malformed or prototype-polluted workspace snapshots', () => {
    const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(validateWorkspaceSnapshot(polluted).ok).toBe(false);
    expect(validateWorkspaceSnapshot({ folio_profile_sagnik: '{}' }).ok).toBe(false);
    expect(validateWorkspaceSnapshot({ unknown_key: '{}' }).ok).toBe(false);
    expect(validateWorkspaceSnapshot({ folio_settings: '{bad json' }).ok).toBe(false);
  });

  it('detects concurrent workspace revision changes across clients and retries cleanly', () => {
    const client1 = createWorkspaceClient('concurrent-test');
    const client2 = createWorkspaceClient('concurrent-test');

    client1.setItem(
      'folio_accounts',
      JSON.stringify([{ id: 'a1', name: 'A', type: 'savings', balance: 100 }])
    );
    expect(JSON.parse(client2.getItem('folio_accounts'))).toHaveLength(1);

    // Concurrent atomic write where client2 commits once during client1's first attempt
    let injected = false;
    client1.atomic(() => {
      if (!injected) {
        injected = true;
        client2.setItem('folio_budgets', JSON.stringify([{ id: 'b1', category: 'Other', limit: 500 }]));
      }
      client1.setItem('folio_notes', JSON.stringify(['from-client-1']));
    });

    // Both updates survive!
    expect(JSON.parse(client1.getItem('folio_budgets'))).toHaveLength(1);
    expect(JSON.parse(client1.getItem('folio_notes'))).toEqual(['from-client-1']);

    // Persistent conflict throws WorkspaceConflictError instead of silently overwriting
    expect(() =>
      client1.atomic(() => {
        client2.setItem('folio_budgets', JSON.stringify([{ id: 'b2', category: 'Other', limit: 600 }]));
        client1.setItem('folio_notes', JSON.stringify(['stale']));
      })
    ).toThrow(/another tab/i);
  });

  it('migrates legacy v4 ledger_* workspace blob to v5 folio_* keys with pre-migration backup', () => {
    localStorage.clear();
    const legacyBlob = {
      ledger_initialized: 'true',
      ledger_schema_version: '4',
      ledger_active_profile: 'sagnik',
      ledger_accounts: JSON.stringify([{ id: 'a1', name: 'Old Bank', type: 'savings', balance: 420 }]),
      ledger_transactions: JSON.stringify([]),
      ledger_budgets: JSON.stringify([]),
      ledger_investments: JSON.stringify([]),
      ledger_networth_history: JSON.stringify([]),
      ledger_settings: JSON.stringify({ currency: 'INR', theme: 'dark', userName: 'Tester' }),
    };
    localStorage.setItem('folio_v2_workspace:local', JSON.stringify(legacyBlob));

    initStorage();
    expect(getSchemaVersion()).toBe(SCHEMA_VERSION);
    expect(getAccounts()[0].name).toBe('Old Bank');
    const rawAfter = JSON.parse(localStorage.getItem('folio_v2_workspace:local'));
    expect(rawAfter.ledger_accounts).toBeUndefined();
    expect(rawAfter.backup_pre_migration_v4).toBeDefined();
  });

  it('preserves raw corrupt inner JSON and surfaces storage issue instead of resetting', () => {
    const raw = JSON.parse(localStorage.getItem('folio_v2_workspace:local'));
    raw[KEYS.TRANSACTIONS] = '{corrupt-json';
    localStorage.setItem('folio_v2_workspace:local', JSON.stringify(raw));

    const client = createWorkspaceClient('local');
    expect(client.getItem(KEYS.TRANSACTIONS)).toBe('{corrupt-json');
    expect(getItem(KEYS.TRANSACTIONS, [])).toEqual([]);
    expect(getStorageIssues().some((i) => i.key === KEYS.TRANSACTIONS)).toBe(true);
  });

  it('flags goal over-allocation after spending and rebalances cleanly', () => {
    saveGoal({ name: 'Laptop', target: 10000, allocated: 4500, accountId: accA.id });
    saveTransaction({
      type: 'expense',
      amount: 2000,
      accountId: accA.id,
      date: '2026-09-01',
      category: 'Shopping',
    });

    const status = getGoalAllocationStatus();
    expect(status.hasOverAllocation).toBe(true);
    expect(status.overAllocatedAccounts[0].excess).toBe(1500);

    rebalanceGoalsForAccount(accA.id);
    expect(getPlanning().goals[0].allocated).toBe(3000);
    expect(getGoalAllocationStatus().hasOverAllocation).toBe(false);
  });

  it('posts recurring commitment and advances nextDue deterministically across leap/month-end', () => {
    const rec = saveRecurring({
      name: 'Gym',
      amount: 500,
      nextDue: '2024-01-31',
      frequency: 'monthly',
      accountId: accA.id,
    });
    const res = postRecurring(rec.id);
    expect(res.nextDue).toBe('2024-02-29');
    expect(getTransactions()).toHaveLength(1);
    expect(getAccounts().find((a) => a.id === accA.id).balance).toBe(4500);
  });

  it('rolls back completely when commitStatement fails mid-batch', () => {
    const rows = parseStatement(
      'Date,Description,Amount,Type,Category\n2026-09-01,Cafe,-100,expense,Food & Dining\n2026-09-02,Bad,-200,expense,Food & Dining'
    );
    rows[1].amount = -50; // force validation error in row 2
    expect(() => commitStatement({ rows, accountId: accA.id, mode: 'apply' })).toThrow();
    expect(getTransactions()).toHaveLength(0);
    expect(getAccounts().find((a) => a.id === accA.id).balance).toBe(5000);
  });

  it('records investment snapshots, applies import rules, and neutralizes CSV formula injection', () => {
    saveInvestment({ name: 'Nifty ETF', units: 10, avgPrice: 100, currentPrice: 120 });
    expect(getInvestmentSnapshots()).toHaveLength(1);

    saveImportRule({ pattern: 'Blue Tokai', category: 'Food & Dining' });
    const parsed = parseStatement('Date,Description,Amount,Type\n2026-09-01,Blue Tokai,-250,expense');
    expect(parsed[0].category).toBe('Food & Dining');

    const csv = exportTransactionsCSV(
      [
        {
          date: '2026-09-01',
          merchant: '=CMD|calc',
          type: 'expense',
          category: 'Other',
          accountId: accA.id,
          amount: 100,
          person: 'Riya',
          notes: '+SUM(A1)',
        },
      ],
      getAccounts(),
      { shareSafe: false }
    );
    expect(csv).toContain("'=CMD|calc");
    expect(csv).toContain("'+SUM(A1)");

    const shareCsv = exportTransactionsCSV(
      [
        {
          date: '2026-09-01',
          merchant: 'Cafe',
          type: 'expense',
          category: 'Other',
          accountId: accA.id,
          amount: 100,
          person: 'Riya',
          notes: 'Secret',
        },
      ],
      getAccounts(),
      { shareSafe: true }
    );
    expect(shareCsv).not.toContain('Riya');
    expect(shareCsv).not.toContain('Secret');
  });

  it('excludes demo profile snapshots from cloud payload and supports encrypted backups', async () => {
    const cloudSnap = snapshotWorkspaceForCloud();
    expect(Object.keys(cloudSnap).some((k) => /^(ledger|folio)_profile_/.test(k))).toBe(false);

    const plain = exportAllData();
    const encrypted = await encryptBackupText(plain, 'strong-passphrase-123');
    expect(isEncryptedBackup(encrypted)).toBe(true);
    await expect(decryptBackupText(encrypted, 'wrong-passphrase')).rejects.toThrow(/Incorrect passphrase/);
    const decrypted = await decryptBackupText(encrypted, 'strong-passphrase-123');
    expect(JSON.parse(decrypted).accounts[0].name).toBe('Checking');
  });
});
