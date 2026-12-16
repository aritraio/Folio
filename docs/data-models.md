# Data Models & Storage Specification

> Specification of Folio V2's workspace envelope, entity schemas, schema version, and backup rules.

---

## 1. Workspace Envelope & Logical Keys

Folio V2 isolates all persisted state inside a single namespaced `localStorage` envelope (`folio_v2_workspace:local`) managed by `src/services/workspace.js` with staged/atomic commits (`atomic()`).

| Logical Key (inside envelope) | Constant / Pattern                  | Description                                                                              |
| :---------------------------- | :---------------------------------- | :--------------------------------------------------------------------------------------- |
| `folio_initialized`           | `STORAGE_KEYS.INITIALIZED`          | Boolean string (`"true"`) marking workspace initialization.                              |
| `folio_schema_version`        | `STORAGE_KEYS.SCHEMA_VERSION`       | Schema version integer (`5`, defined by `SCHEMA_VERSION` in `src/constants/finance.js`). |
| `folio_active_profile`        | `STORAGE_KEYS.ACTIVE_PROFILE`       | Active demo profile ID (`sagnik`, `sourav`, or `ankita`).                                |
| `folio_transactions`          | `STORAGE_KEYS.TRANSACTIONS`         | Array of transactions (income, expense, transfer).                                       |
| `folio_accounts`              | `STORAGE_KEYS.ACCOUNTS`             | Array of financial accounts (assets & credit liabilities).                               |
| `folio_budgets`               | `STORAGE_KEYS.BUDGETS`              | Array of monthly category budgets.                                                       |
| `folio_investments`           | `STORAGE_KEYS.INVESTMENTS`          | Array of portfolio holdings.                                                             |
| `folio_settings`              | `STORAGE_KEYS.SETTINGS`             | Object storing user display preferences, currency, and theme.                            |
| `folio_networth_history`      | `STORAGE_KEYS.NETWORTH_HISTORY`     | Array of historical net-worth snapshots.                                                 |
| `folio_investment_snapshots`  | `STORAGE_KEYS.INVESTMENT_SNAPSHOTS` | Daily portfolio valuation snapshots recorded on holding changes.                         |
| `folio_import_rules`          | `STORAGE_KEYS.IMPORT_RULES`         | Saved merchant-pattern to category rules for CSV/PDF statement imports.                  |
| `folio_sync_meta`             | `STORAGE_KEYS.SYNC_META`            | Last cloud backup timestamp and revision marker.                                         |
| `planning_<profileId>`        | `src/services/planning.js`          | Profile-scoped savings goals, recurring commitments, and completed lessons.              |
| `imports_<profileId>`         | `src/services/statements.js`        | Profile-scoped statement import audit log for duplicate checks and undo.                 |
| `folio_profile_<profileId>`   | `src/services/storage.js`           | Saved snapshots when switching between demo profiles (excluded from cloud uploads).      |

---

## 2. Entity Schemas

### 2.1 Transaction

```typescript
interface Transaction {
  id: string;
  type: 'expense' | 'income' | 'transfer';
  merchant: string;
  description: string;
  category: string; // From DEFAULT_CATEGORIES ("Other" for transfers)
  amount: number; // Positive numeric value
  accountId: string; // Source account ID
  toAccountId?: string; // Destination account ID (transfers only)
  date: string; // ISO calendar date (YYYY-MM-DD)
  person?: string; // Optional person/split tag
  notes?: string;
  importId?: string; // Reference to statement import batch if imported
  createdAt: string;
  updatedAt?: string;
}
```

### 2.2 Account

```typescript
interface Account {
  id: string;
  name: string;
  type: 'savings' | 'current' | 'credit' | 'cash' | 'investment';
  balance: number;
  creditLimit?: number;
  statementBalance?: number;
  minimumDue?: number;
  statementDate?: string;
  dueDate?: string;
  icon?: string;
  isPrimary?: boolean;
  createdAt: string;
  updatedAt?: string;
}
```

- **Guarded Deletion**: `deleteAccount(id, { reassignTo })` refuses to delete an account with existing transactions unless `reassignTo` is specified.
- **Credit Cards**: Expenses increase card balance (liability); repayments via transfer decrease liability without counting as a second expense.

### 2.3 Budget & Investment Holding

- **Budget**: `{ id, category, limit, month?, createdAt }` — categories sourced from `EXPENSE_CATEGORIES` in `src/constants/finance.js`.
- **Investment Holding**: `{ id, name, symbol, type, units, avgPrice, currentPrice, investedValue?, currentValue?, notes?, createdAt }`.

### 2.4 Planning & Imports

- **Planning (`planning_<profileId>`)**:
  - `goals`: `{ id, name, accountId, target, allocated, targetDate? }`
  - `recurring`: `{ id, name, amount, nextDue, frequency: 'weekly' | 'monthly' | 'yearly' }`
  - `completedLessons`: `string[]`
- **Imports (`imports_<profileId>`)**: `{ id, name, accountId, mode: 'history' | 'apply', status: 'committed' | 'undone', items: string[], createdAt }`.

---

## 3. Backup, Export & Import

`exportAllData()` serializes `version`, `schemaVersion` (`5`), `exportedAt`, `transactions`, `accounts`, `budgets`, `investments`, `settings`, `netWorthHistory`, `investmentSnapshots`, `importRules`, and active profile `planning` + `imports` into JSON (with optional `shareSafe` redaction or `AES-256-GCM` passphrase encryption via `src/services/crypto.js`).

`validateBackup(data)` and `validateWorkspaceSnapshot(snapshot)` verify payload structure, strict ISO dates, account references, and byte limits (`MAX_BACKUP_BYTES = 5 MB`) before `importData(jsonString)` commits atomically via `atomic()`. Legacy `v1`–`v4` (`ledger_*`) workspaces migrate automatically to `v5` (`folio_*`) with a `backup_pre_migration_v4` snapshot preserved.
