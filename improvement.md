# Folio — Project Improvement Plan

**Review date:** 16 December 2026  
**Scope:** Entire current repository — React 18 + Vite SPA, localStorage V2 workspace, Cloudflare Worker API (`src/worker.js`), Supabase schema/auth, optional OpenAI features, Capacitor Android wrapper, tests, CI/CD, security headers, and documentation.  
**Relationship to `improvements.md`:** The existing `improvements.md` is an older audit (Phases 17–26) written against the pre-V2 architecture. Several of its themes are still valid, but its file references and assumptions are stale (it assumes per-key `ledger_*` localStorage keys and no backend). This document is the current, verified plan for the V2 codebase and replaces it as the working backlog. Keep the old file only for historical context.

---

## 1. Verified Baseline (what I actually ran)

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | ✅ Pass (0 errors/warnings) |
| Tests | `npm test -- --run` | ✅ 8 files, **101 tests passed** (README badge says 45) |
| Production build | `npm run build` | ✅ Passes; `index` 259.36 kB (66.03 kB gz), `charts` 422.01 kB (112.23 kB gz), `vendor` 164.36 kB (53.65 kB gz), `dates` 23.48 kB (6.84 kB gz) |
| Dependency audit | `npm audit` | ❌ **25 vulnerabilities**: 3 critical, 9 high, 13 moderate (mix of direct and transitive; mostly toolchain, but includes direct `react-router-dom`, `vite`, `vitest`, `eslint`, `wrangler`, `@capacitor/cli`) |
| CI parity | `.github/workflows/ci.yml` vs `package.json` | ⚠️ CI uses Node **20**; `package.json` requires `>=22` and `.nvmrc` is `22`; CI does not run `format`, coverage, audit, or bundle budget |

**Test coverage today:** storage/domain unit tests + smoke-render tests for 7 pages across 3 demo profiles. There are no interaction tests, no accessibility tests, no E2E tests, no storage-quota tests, no rollback tests, and no tests for the highest-risk UI flows (modal edits, imports, cloud restore).

---

## 2. How to Use This Document

Tasks are ordered so that **doing them top-to-bottom is safe and incremental**. Each task includes:

- **Where** — verified file and line references.
- **Why** — user impact or risk.
- **Steps** — concrete implementation steps.
- **Acceptance criteria** — how to verify it is done.
- **Effort** — S (< 1 hour), M (half day), L (1–2 days), XL (multi-day).

Priority legend:

- **P0** — data loss, broken accessibility fundamentals, security/CI issues; fix before any release.
- **P1** — important architecture, reliability, performance, or a11y work; schedule in the next 1–2 milestones.
- **P2** — polish, documentation, test depth, developer experience.
- **P3** — longer-term product features.

Suggested workflow: one PR per task or per small group of related tasks, with the listed tests added in the same PR.

---

## 3. Executive Scorecard

| Area | Status | Headline finding |
| --- | --- | --- |
| Correctness / data integrity | 🔴 Needs work | Editing a transaction erases its `person` tag; storage writes accept unvalidated data; atomic writes are last-write-wins across tabs |
| Validation & backup safety | 🔴 Needs work | `validate*` functions exist but only run on backup import, and date/transfer strictness is skipped there too |
| Security & privacy | 🟠 Fair | Worker boundary is thoughtfully designed (Origin check, HttpOnly cookie, size caps, consent, quota, `store:false`); missing CSP/HSTS/Permissions-Policy, plaintext PII, realistic demo emails |
| Performance | 🟠 Fair | Every route + Recharts loads eagerly despite README claim of route splitting; whole-workspace JSON is re-parsed on every getter, refresh, and `formatMoney` call |
| Accessibility | 🟠 Fair | Modal, Input, skip link, drawer trap are solid, but sortable table headers are mouse-only, dialogs have duplicate/unnamed IDs, combobox/menu semantics incomplete |
| Testing & CI | 🟠 Fair | 101 tests pass, but README says 45; CI Node version mismatch; no interaction/a11y/E2E tests, no coverage, no format check, no audit/bundle gate |
| Dependencies | 🔴 Needs upgrade | 25 npm audit findings; direct vulnerable packages include `react-router-dom`, `vite`, `vitest`, `eslint`, `wrangler`, `@capacitor/cli` |
| Documentation | 🟠 Fair | README and `docs/architecture.md` describe pre-V2/outdated behavior; version labels still say `v1.0` |

---

## Phase 0 — Critical Bug Fixes (P0)

### P0-1 · Editing a transaction silently erases its `person` tag (data loss)

**Where:** `src/components/transactions/TransactionModal.jsx:10-19`, `:41-52`, `:127`  
**Problem:** The edit-mode `setFormData` call copies `type`, `amount`, `description`, `category`, `accountId`, `toAccountId`, `date`, and `notes` — but **not** `person`. On submit, the modal always sends `person: formData.person?.trim() || ''`, so saving any edit clears the existing person tag. The new-transaction state includes `person: ''` at line 19, so the field exists but is never populated when editing.

**Steps:**
1. Add `person: transaction.person || '',` to the edit-mode `setFormData` object.
2. In the modal's submit validation, trim and cap length (e.g., ≤ 80 chars) for `person`.
3. Add a regression test in a new `src/components/transactions/TransactionModal.test.jsx` using `@testing-library/react` + `userEvent`: render with an existing transaction that has `person: 'Riya'`, open modal, change description, submit, assert `onSave` was called with `person: 'Riya'`.
4. Also assert that a transfer edit preserves `toAccountId` and that switching type from expense → transfer resets/validates the destination.

**Acceptance criteria:** Editing any field on a transaction with a person tag keeps the tag; test fails before the fix and passes after.  
**Effort:** S

---

### P0-2 · `Modal` tears down and re-runs its focus effect on every parent render; duplicate `modal-title` IDs

**Where:** `src/components/ui/Modal.jsx:60`, `:63-82`, `:113`, `:119`, `:127`; callers pass inline `onClose` (e.g., `TransactionModal`, `AccountModal`, `BudgetModal`, `HoldingModal`, `ConfirmDialog`)  
**Problem:**
1. `handleKeyDown` is recreated whenever `onClose` changes. Inline arrow callbacks (`onClose={() => setOpen(false)}`) change identity every parent render, so the focus effect at `:63-82` tears down and re-runs on every render: it restores focus to the previous element, resets body overflow to `''`, and re-focuses the first input 50 ms later. This causes focus jumps while typing in controlled forms and can unlock body scroll while a modal is still open.
2. `aria-labelledby` hard-codes `id="modal-title"`. Stacked or simultaneously mounted dialogs produce duplicate IDs (invalid HTML and ambiguous screen-reader labelling).
3. Only one `document.body.style.overflow = ''` owner: closing one of two stacked dialogs clears scroll lock for both.
4. `ConfirmDialog` does not pass `title` to `Modal` (see `ConfirmDialog.jsx:26`), so the dialog has no accessible name at all.

**Steps:**
1. Store `onClose` in a ref (`const onCloseRef = useRef(onClose); onCloseRef.current = onClose;`) and read `onCloseRef.current()` inside the key handler and backdrop click. Remove `onClose` from callback/effect dependencies.
2. Make the trap handler stable (`useCallback` only depends on `isOpen` and uses refs/`getFocusable`). Effect should depend only on `[isOpen]`.
3. Replace fixed `modal-title` with `useId()` for each modal instance; pass title to `Modal` from `ConfirmDialog`, and add `role="alertdialog"` + `aria-describedby` pointing at the message for destructive confirms.
4. Implement a simple scroll-lock counter (module-level integer or `overflow` restore value): lock on open, unlock only when the last dialog closes; also restore the previous `overflow` value on unmount cleanup.
5. Focus the first interactive element with `requestAnimationFrame` instead of `setTimeout(50)`; keep a separate initial-focus target option if needed.
6. Add tests: re-render parent while modal open does not move focus/overflow; two dialogs have unique title IDs; `ConfirmDialog` exposes an accessible name and description; Escape/overlay click closes once.

**Acceptance criteria:** Typing in a modal does not lose/reset focus; stacked confirm-over-modal keeps labels unique and scroll locked; `getByRole('alertdialog', { name: ... })` works in tests.  
**Effort:** M

---

### P0-3 · Sortable transaction table headers are mouse-only and lack `aria-sort`

**Where:** `src/components/transactions/TransactionTable.jsx:100-119`  
**Problem:** Sortable `<th>` elements (`Date`, `Amount`) are clickable `<th>` with no `button`/keyboard handler, no `tabIndex`, no `scope="col"`, and no `aria-sort`. Keyboard-only and screen-reader users cannot sort, and assistive tech cannot tell the current sort column/direction.

**Steps:**
1. Add `scope="col"` to all `<th>` elements.
2. Put a `<button type="button">` inside the sortable header cells with a clear accessible label (`Sort by date`, `Sort by amount`) and visible focus ring.
3. Add `aria-sort` on the `<th>`: `"ascending"` / `"descending"` when active, `"none"` otherwise.
4. Mark decorative sort icons `aria-hidden="true"`; keep text labels.
5. Update `SortIcon` styling so focus/hover states remain consistent with the terminal design.
6. Add a keyboard test (`userEvent.tab` → `Enter`/`Space` toggles order) and an `aria-sort` assertion.

**Acceptance criteria:** Header sorting works with mouse, Enter, and Space; `aria-sort` reflects state; tests cover it.  
**Effort:** S

---

### P0-4 · All storage write paths bypass validation and can persist corrupt records

**Where:** `src/services/storage.js:271-326` (`validateTransaction`, `validateAccount`, `validateBudget`, `validateInvestment`), `:328` (`validateBackup`), `:423-435` (`saveTransaction`), `:626` (`saveAccount`), `:732` (`saveBudget`), `:780` (`saveInvestment`), `:942-968` (`importDataInternal`)  
**Problem:** Validation functions exist but are only invoked from `validateBackup`, and even there `validateTransaction` is called with `strict: false`. Consequences:
- Direct writes (`saveTransaction`, `saveAccount`, `saveBudget`, `saveInvestment`) accept invalid dates, missing transfer destinations, non-finite/negative amounts, unknown categories, unknown account IDs, and unbounded strings (`merchant`, `description`, `notes`, `name`).
- Negative amounts pass account-delta logic in unintended ways; zero-amount transactions are allowed.
- Backups with invalid ISO dates and transfers without destinations are accepted because `strict` defaults to false.
- `validateBackup` and `importDataInternal` validate structure but `importData` can receive multi-megabyte files (see P0-6).

**Steps:**
1. Define a single validation module (`src/services/validation.js`) with strict validators for every entity: required fields, finite positive amounts (allow zero only where explicitly valid), ISO `YYYY-MM-DD` dates, valid `type`/`category`/account references, `transfer` requires distinct `toAccountId`, and string length caps (`merchant/description ≤ 200`, `notes ≤ 1000`, `name ≤ 120`).
2. Call these validators at the top of `saveTransaction`, `updateTransaction`, `saveAccount`, `updateAccount`, `saveBudget`, `updateBudget`, `saveInvestment`, `updateInvestment`, and `saveRecurring`/`saveGoal`. Throw typed errors (e.g., `ValidationError`) so UI can show the message.
3. Make `validateBackup` validate with `strict: true` and check cross-references (every transaction's `accountId`/`toAccountId` exists or is explicitly allowed; every plan goal references a valid account; no duplicate IDs).
4. Verify all create/update paths normalize before validation (e.g., `normalizeTransaction`) so default fields are applied first, then validated.
5. Ensure failed validation leaves storage untouched (it throws before `setItem`/before `atomic` writes).
6. Add unit tests: invalid date rejected, transfer without destination rejected, negative/NaN amount rejected on save and import, oversized strings rejected, unknown account reference rejected, valid payload accepted, failed save does not change `getTransactions()`/account balances.

**Acceptance criteria:** Every write path rejects invalid data with a clear error; correspondents empty balances unchanged on failure; tests cover each entity.  
**Effort:** M

---

### P0-5 · Import/erase/reset flows auto-download files and force full-page reloads

**Where:** `src/pages/SettingsPage.jsx:47-66`, `:72-92`; `src/services/storage.js:912-940`  
**Problem:**
- File import calls `createPreImportBackup()` (which immediately triggers a browser file download) **before** validating/importing the file, then calls `importData`, then `window.location.reload()` after 1.5 s. Users get an unexpected download and a jarring reload; if the download is blocked, the safety net silently fails.
- `importData` calls `notifyDataUpdated()` and `notifySettingsUpdated()`, while `importDataInternal` also calls both (`:966-967`), causing duplicate events/re-renders.
- `handleResetDemo` and `handleErase` also auto-download backups and reload.

**Steps:**
1. Remove `window.location.reload()` from import/reset/erase flows. Rely on `refresh()` / `DataContext` notification and theme context updates so the UI updates in place.
2. Remove the doubled `notifyDataUpdated`/`notifySettingsUpdated`: call them once in `importData` after `atomic(...)` succeeds.
3. Change pre-import backup from automatic side effect to an explicit user choice: show a confirmation before overwriting current data that states "Download a backup first" with a button; only download when clicked. If the user proceeds without one, keep an in-memory snapshot to allow Undo until next reload.
4. After successful import, show a persistent success alert with counts of imported entities and an "Undo import" action for the session.
5. Apply the same non-reload pattern to reset/erase; make the backup-before-reset button explicit.
6. Add tests: mock `URL.createObjectURL`/anchor click and assert no download occurs until explicitly requested; assert no reload call; assert notifications fire exactly once per import.

**Acceptance criteria:** Import/reset/erase update UI without reload; no unsolicited downloads; single notification per operation; rollback/undo available.  
**Effort:** M

---

### P0-6 · No client-side size/type guards on backup import or cloud restore

**Where:** `src/pages/SettingsPage.jsx:51-66` (`fileInput`/`FileReader`), `src/services/storage.js:942-968` (`importDataInternal`), `src/pages/LoginPage.jsx:59-85`  
**Problem:** `FileReader.readAsText(file)` reads arbitrary files into memory and `JSON.parse` runs synchronously on the main thread. A large or incorrectly typed file can freeze the tab. `importData` also accepts any JSON string without a byte limit. (Worker endpoints have limits: 4 MB workspace, 20 KB assistant, ~7.1 MB statement PDF — client side has none.)

**Steps:**
1. In `SettingsPage`, reject files larger than a defined limit (e.g., `MAX_BACKUP_BYTES = 5 * 1024 * 1024`) before reading, and show a clear error message. Check extension/type (`.json`, `application/json`) as a UX hint, not a security boundary.
2. Add the same size guard inside `importData` (check `new TextEncoder().encode(jsonString).length`, or `typeof jsonString.length`) and throw a typed `BackupTooLargeError`.
3. Cap array lengths and entity counts in `validateBackup` (e.g., max 100,000 transactions, 1,000 accounts/investments) to prevent pathological memory/CPU use.
4. For larger future datasets, move parsing to a Web Worker (`new Worker(new URL(...))`) or stream; at minimum keep validation off the render path.
5. Add tests for oversized backup rejection (boundary at limit) and malformed JSON error code.

**Acceptance criteria:** Oversized/invalid files show an error without freezing; import of valid file under limit still works; tests cover boundaries.  
**Effort:** S

---

### P0-7 · Cloud restore trusts a partial validation and writes arbitrary workspace keys

**Where:** `src/pages/LoginPage.jsx:59-85`; `src/services/workspace.js:46-52`; `src/worker.js:179-215`  
**Problem:**
- Restore manually parses only `ledger_transactions`, `ledger_accounts`, `ledger_budgets`, `ledger_investments`, and `planning_<activeProfile>`, then calls `validateBackup(backup)` (which is non-strict, see P0-4). `ledger_settings`, `ledger_networth_history`, `imports_*`, and other profile snapshots are **not validated** before `restoreWorkspace(result.data)` writes the entire server payload into localStorage.
- A malformed or older cloud payload can crash the app (corrupt `ledger_settings`, unexpected nested shapes) after local workspace was already overwritten. The only local safety net is `downloadBackup()` — an automatic download that can be blocked, not an in-memory rollback.
- Restore dispatches raw string event `'ledger_settings_updated'` instead of shared constants.
- On the Worker, workspace PUT only checks that top-level values are strings and keys match `^(ledger_|planning_|imports_)` — no schema validation or key-count cap beyond the 4 MB body limit. It also does not prevent key names like `ledger_` prefixes that collide with internal profile keys (`ledger_initialized`, `ledger_schema_version`, etc.).

**Steps:**
1. Create a shared `validateWorkspaceSnapshot(obj)` used by backup import, cloud upload, and cloud restore: allowed key allowlist, schema validation for every store, per-profile planning/imports validation, max key count, max total size, no prototype keys (`__proto__`, `constructor`).
2. In `LoginPage` restore: validate before any write; snapshot current workspace in memory (`snapshotWorkspace()`) and restore it in a `catch` if applying fails; only trigger backup download when user confirms; then `notifyDataUpdated()` + settings event constant.
3. Preserve `imports_*` and other profiles from restored data, or explicitly decide to merge only active profile; document the restore semantics in UI ("replaces all local workspaces").
4. In Worker PUT: enforce key allowlist (reject `ledger_initialized`, `ledger_schema_version`, `ledger_active_profile`, `ledger_profile_*` if those should be local-only), cap key count (e.g., ≤ 32) and per-value length, and keep `Cache-Control: no-store`.
5. Add tests: restore with invalid settings/imports rejected and local workspace unchanged; restore with unsupported key rejected; Worker rejects disallowed key prefix; Worker returns 409 conflict path tested with stubbed response.

**Acceptance criteria:** No cloud payload can partially overwrite localStorage; invalid payloads return clear error; local state is recoverable on failure.  
**Effort:** M

---

### P0-8 · Cross-tab atomic writes can silently overwrite each other

**Where:** `src/services/workspace.js:3-41`, `:46-52`  
**Problem:** Every mutation stages an in-memory copy of the entire workspace blob and writes it back in `atomic()`. Two tabs editing concurrently will each hold stale copies; the last `localStorage.setItem` wins and the other tab's changes disappear. `subscribeToData` refreshes UI on `storage` events but cannot recover lost writes. `scope` is a module-level variable; `restoreWorkspace`/`snapshotWorkspace` also bypass staging checks. There is no per-workspace revision marker.

**Steps:**
1. Add a monotonically increasing revision (or `updatedAt` + source tab ID) inside each workspace blob (e.g., under internal metadata `__meta`), bumped on every write.
2. In `atomic()`, before final write, compare stored revision against the revision read at staging start; if it changed, do not overwrite — re-read, reapply the mutation function against fresh data (the change closures are pure reads/writes, but verify none depend on stale closure data), or throw a `WorkspaceConflictError` and refresh UI. Retry once or twice before surfacing conflict.
3. Use `navigator.locks.request('folio-workspace', ...)` (Web Locks API; fallback to current path on unsupported browsers/Capacitor) to serialize writes across same-origin tabs.
4. Dispatch/observe `BroadcastChannel('folio-workspace')` or keep `storage` listener to refresh open tabs; ensure `DataContext` refreshes and memo caches invalidate on external change.
5. Make `scope` explicit in a workspace client instance or context rather than module globals; ensure `restoreWorkspace` uses atomic semantics and notifies subscribers.
6. Add tests with two simulated clients (two workspace modules/instances or stubbed localStorage) for concurrent updates; verify second write does not lose first.

**Acceptance criteria:** Concurrent tab edits do not silently drop data; conflict surfaces a clear message or retries cleanly; tests simulate stale revision.  
**Effort:** L

---

## Phase 1 — Data Integrity, Storage & State Architecture (P0/P1)

### P1-1 · Whole-workspace JSON is parsed repeatedly on every read, refresh, and money format

**Where:** `src/services/workspace.js:6-13` (`read()` JSON.parse per getItem), `src/services/storage.js:62-78` (`getItem` JSON.parse again per key), `src/contexts/DataContext.jsx:18-30` (`readAll` calls 9 getters), `src/utils/formatCurrency.js:9-31`, `:45` (`readSettingsCurrency`/`amountsHidden` parse settings on every `formatMoney` call)  
**Problem:** `readAll()` triggers up to ~10 full parses of the workspace blob (each getter calls `workspace.getItem` → `read()` JSON.parse → then JSON.parse of the stored string). Every `formatMoney` call parses settings twice. With more transactions/profiles, every state change becomes O(workspace size × number of reads), and `DataContext` re-renders every consumer on any notification.

**Steps:**
1. In `workspace.js`, cache the parsed blob keyed by raw string/version (or revision) and invalidate on write/storage event; return frozen/copy references carefully so consumers don't mutate cached objects.
2. Expose storage getters that accept an already-parsed workspace snapshot or a `readAllData()` single pass that reads keys from one parsed object and `JSON.parse`s each value once (9 value parses instead of 10+ full blob parses).
3. In `DataContext`, expose per-slice subscriptions/selectors or split contexts (e.g., `useTransactions`, `useAccounts`) with `useSyncExternalStore` or memoized slices; avoid recreating/notifying all consumers when unrelated settings change. At minimum keep `readAll` in one pass and memoize derived selectors.
4. Pass currency/locale/hideAmounts from settings context into a pure formatter rather than reading localStorage inside `formatMoney`. Keep synchronous functions for compatibility, but cache `Intl.NumberFormat` instances per locale+options and cache resolved settings; subscribe to settings changes to invalidate.
5. Add performance regression tests/benchmarks (e.g., 10k transactions, measure `readAll` and format loop under a budget) or a Vitest benchmark script.
6. Optional next step if data grows: move to IndexedDB with a small localStorage metadata pointer, async storage service, and keep localStorage export/import compatible.

**Acceptance criteria:** A single refresh parses the workspace blob once (or uses cache); `formatMoney` does not touch `localStorage`; metrics documented before/after.  
**Effort:** L

---

### P1-2 · Money is stored/calculated as floating point and default formatting hides paise

**Where:** `src/utils/calculations.js`, `src/utils/financeV2.js:2` (`roundMoney`), `src/utils/formatCurrency.js:45-63` (`maximumFractionDigits = 0` by default), statement imports preserve decimals (`statements.js`), transaction amounts stored as `Number`  
**Problem:** Adding/subtracting `Number` floats and rounding at display time can drift (e.g., many `250.25` rows), and UI rounds every amount to whole rupees by default, so imported decimals (`-250.25`) appear as `₹250`. Users cannot see or verify paise, and totals may not visually match sum of rows.

**Steps:**
1. Decide canonical money representation: store integer minor units (paise/cents) with a currency minor-unit field, or keep number storage but introduce a single `money` utility using integer minor units internally for all sums/deltas. If changing schema, bump `SCHEMA_VERSION` and add a migration (see P1-4).
2. Centralize arithmetic in `money.js` (`add`, `subtract`, `sum`, `round`, `toMinor`, `fromMinor`) and use everywhere account deltas, budgets, goals, investments, and statement imports compute money. Never compare raw floats.
3. Change display formatting: default to showing minor units when the amount has a fractional part (or always 2 decimals configurable in Settings); keep compact whole-number display for large hero metrics.
4. Add migration tests and property tests (sum of 10,000 random amounts equals expected rounded total; edit/delete transaction restores account balance exactly).
5. Add rounding boundary tests for split/percent calculations (budget utilization, goal allocations, investment returns).

**Acceptance criteria:** Imported paise remain visible; repeated add/delete cycles leave account balances exactly restored; tests prove no drift.  
**Effort:** L

---

### P1-3 · Storage errors, quota limits, and corruption are silently swallowed

**Where:** `src/services/storage.js:66-78` (corrupt JSON returns fallback), `:80-90` (`setItem` logs only), `:259-261` (module-level `initStorage()`), `src/services/workspace.js:6-13` (`read()` throws for damaged blob but callers may not catch)  
**Problem:**
- If a stored value is corrupt JSON, `getItem` logs and returns the fallback (e.g., empty array/seed), risking silent data hiding/reseeding instead of showing a recoverable error.
- If localStorage quota is exceeded, `setItem` catches and logs; callers never know the write failed, so the UI shows a successful add while nothing was persisted.
- `initStorage()` runs at module import time whenever `window`/`localStorage` exist. This is an import side effect (hard to test, risky on SSR) and can seed data during tests before a test sets up localStorage.
- `resetToDemo`/`eraseAllData` call `initStorage()` again and rely on implicit behavior.

**Steps:**
1. Make storage writes return explicit results or throw typed errors (`StorageQuotaError`, `StorageCorruptError`). Update `setItem` to rethrow quota/security errors after logging. Show a global toast/banner ("Storage is full — export a backup and remove data") and keep the in-memory UI consistent on failure.
2. On corrupt inner value, do not silently fall back to empty/seed: flag the key as unreadable, preserve raw value for export, show a recovery banner with "Download raw data" and "Reset this section" options.
3. Remove module-level `initStorage()` call from `storage.js`; export `initializeStorage()` and call it once in `main.jsx` (or inside `DataProvider` lazy initializer) before first render. For tests, call it explicitly in `beforeEach` or setup.
4. Measure approximate workspace size (`Blob`/string length) and warn at 80% of typical 5 MB quota; add a test with a mocked throwing `setItem` to verify error surfaces.
5. Ensure `eraseAllData`/`resetToDemo` write through one atomic transaction and notify once.

**Acceptance criteria:** Failed writes are visibly reported, never silently lost; tests can control initialization; corrupt data offers recovery instead of disappearing.  
**Effort:** M

---

### P1-4 · Schema version 4 has no migrations, and internal key naming still says `ledger_*`

**Where:** `src/constants/finance.js:70-85` (`SCHEMA_VERSION = 4`, `STORAGE_KEYS` use `ledger_*`, events `ledger_*`), `src/services/storage.js:143-261` (`initStorage`), outer key `folio_v2_workspace:local` in `src/services/workspace.js:2`  
**Problem:** `SCHEMA_VERSION` is written, but there is no migration function that upgrades older V2 blobs to a newer shape. Future schema changes (e.g., integer money P1-2, restored planning schema) would silently break. Key names inside the workspace still use legacy `ledger_*` prefixes, event names retain `ledger_*`, and `switchDemoProfile` writes profile snapshots under `ledger_profile_*` directly. The mismatch makes reasoning and safe key allowlisting harder.

**Steps:**
1. Add a versioned migration pipeline (`migrations = { 1: fn, 2: fn, ... }`) in `storage.js`/`workspace.js`: on initialize/read, detect schema version, apply each successive migration inside an atomic write, and back up the pre-migration snapshot under a `backup_pre_migration_vN` slot (or trigger a download).
2. Define version constants for workspace blob schema and canonical entity schemas; write migration tests using real fixtures for each old version.
3. Rename internal keys/events to neutral names (`folio_*`) via a migration that maps old keys to new ones and deletes old ones; keep read compatibility for one version. Update `worker.js` allowlist, `LoginPage` restore mapping, `formatCurrency`, `ThemeProvider`, tests.
4. Stop writing directly to nested JSON strings via `workspace.setItem` in feature services (`planning.js`, `statements.js`, `switchDemoProfile`); route through typed repository functions so validation and schema versioning apply uniformly.
5. Document the workspace blob shape and migrations in `docs/data-models.md`.

**Acceptance criteria:** Any older workspace migrates deterministically; failed migration preserves original data and surfaces an error; keys/events consistent across client/worker/tests.  
**Effort:** L

---

### P1-5 · Planning/imports/cloud writes bypass the main storage service

**Where:** `src/services/planning.js:1-66` (direct `workspace.setItem`/`getPlanning` + `notifyDataUpdated`), `src/services/statements.js:150-235` (calls `saveTransaction` per row inside `atomic`, direct `workspace.setItem` for import jobs), `src/pages/LoginPage.jsx:59-85` (`restoreWorkspace`), `src/services/workspace.js:39-52`  
**Problem:** Only core entities go through `storage.js`. Planning, imports, and restore write strings directly to workspace, each re-parsing JSON and notifying separately. `saveGoal` validates carefully, while `saveRecurring` validates only name/amount/date/frequency (no account/category validation) and `removePlanItem(kind, id)` accepts arbitrary `kind` keys — a typo or external call could write unexpected properties into planning. `commitStatement` calls `saveTransaction` per row inside `atomic`; each `saveTransaction` calls `notifyDataUpdated()` (suppressed by staging check) and returns a tx — logically okay, but it means partial writes rely entirely on staging correctness, and the import job write isn't validated.

**Steps:**
1. Add validated repository APIs for planning (`goals`, `recurring`, `completedLessons`) and `imports`, with strict schemas, allowed `kind` values, and referential checks (recurring account, category, goal account).
2. Route `commitStatement`/`undoStatement` and `restoreWorkspace` through atomic storage helpers; validate import jobs and rollback cleanly on any thrown error.
3. Add a test that fails midway through `commitStatement` (mock validator error on row N) and asserts no transactions, no account balance change, and no import job were saved.
4. Remove duplicated event constant strings; export constants and use them everywhere (also in `ThemeProvider.jsx:86-95` and `LoginPage.jsx`).
5. Add an invariant test: after any operation, every planning/import key in workspace is schema-valid JSON.

**Acceptance criteria:** All writes are validated and atomic; failures leave zero partial state; events use shared constants.  
**Effort:** M

---

### P1-6 · `Goal` allocations are virtual and can drift from real account balances

**Where:** `src/services/planning.js:13-36` (`saveGoal` checks `reserved + goal.allocated <= account.balance`), `src/utils/financeV2.js` / dashboard components  
**Problem:** Goals only store an `allocated` number; transactions can later reduce the account below reserved allocations without updating/flagging goals. Users may see goals "allocated" beyond available balance after spending. (Checked: validation prevents over-allocation at save time, but not later.) `nextOccurrence` exists in `financeV2.js` for recurring, but there is no automatic posting/advance for due recurring items.

**Steps:**
1. Define behavior clearly: either (a) enforce dynamic invariant and show warning badges/caps when account balance drops below reserved sum, or (b) implement actual goal transfers (move funds between a spending account and goal bucket on contribution/withdraw).
2. If keeping virtual allocations: compute reserved dynamically in a selector, show "over-allocated / needs review" state when `account.balance < reserved`, allow one-click rebalance, and test account-spend scenarios.
3. For recurring commitments: add explicit "Post now" action that creates a transaction, advances `nextDue` using `nextOccurrence`, updates totals, and can be undone; optionally show due reminders/notifications (Capacitor local notifications) instead of silently due items. Add tests for month-end and leap-year dates (Jan 31 + 1 month).
4. Add tests for goal validation edge cases (credit/investment accounts rejected, exact balance allocation allowed, negative/NaN rejected).

**Acceptance criteria:** Users cannot be misled by stale goal allocations; due recurring items can be posted with one action and deterministic next-date handling.  
**Effort:** M

---

### P1-7 · Demo/profile snapshots duplicate all data in one blob and are uploaded with backups

**Where:** `src/services/storage.js` profile handling (`switchDemoProfile`, `getDemoProfilesList`, `ledger_profile_*`), `src/services/workspace.js:46-52`, `src/pages/LoginPage.jsx` upload (`snapshotWorkspace()`), `src/data/mockData.js:13+`  
**Problem:** Workspace blob contains active stores plus snapshots for all three demo profiles plus planning/imports per profile. Every upload to cloud sends all of it, including unused demo data. Every write re-serializes all of it. Profile switching mutates active keys by snapshotting/replacing raw strings, bypassing validation. Demo profiles include realistic-looking emails (`sagnik.dev@student.ac.in` etc.) and personal names; shipping them in a "private" app is a privacy smell even if synthetic.

**Steps:**
1. Decide product model: separate "demo profile" data from user workspace. Store demo profiles as static seed fixtures (or lazily seed on switch) rather than persisting snapshots of all profiles in the same blob.
2. Simplify switching: active profile selection key + per-profile data namespace, or keep single active workspace and restore demo seeds on demand (no hidden copies).
3. Cloud upload should include only the active user workspace + settings (and explicitly chosen profiles); add a preview of payload size/content before upload or at least exclude demo snapshots.
4. Replace personal-looking demo emails/names with clearly synthetic values (`demo1@example.test`) and label demo data clearly in UI/docs; add a note in `mockData.js`.
5. Add tests for profile switching isolation (changes in one profile never leak; no data loss on switch), and snapshot size/contents assertions for cloud upload.

**Acceptance criteria:** Switching profiles is deterministic and validated; cloud upload excludes irrelevant demo snapshots; demo data clearly synthetic.  
**Effort:** M–L

---

## Phase 2 — Security, Privacy & Supply Chain (P0/P1)

### P1-8 · Security headers are incomplete (no CSP, HSTS, Permissions-Policy)

**Where:** `vercel.json:1-25`, `public/_headers:1-13`, `index.html:29-37` (Google Fonts loaded from `fonts.googleapis.com`/`fonts.gstatic.com`)  
**Problem:** Both hosting configs set only `X-Content-Type-Options`, `Referrer-Policy`, and `X-Frame-Options`. There is no `Content-Security-Policy`, `Strict-Transport-Security`, `Permissions-Policy`, or cross-origin isolation header. The app also makes a third-party request to Google Fonts, which conflicts with the "private, local-first" positioning and complicates CSP.

**Steps:**
1. Self-host Inter and JetBrains Mono (download WOFF2 into `public/fonts`, add `@font-face` in `src/index.css` or `index.html` preload, remove Google Fonts links/preconnects). This removes third-party requests and improves offline/Capacitor behavior.
2. Add headers in **both** `vercel.json` and `public/_headers` (keep them identical; ideally generate from one template or add a test that parses both files and compares):
   - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'`
     - Note: verify whether any inline styles from Recharts/React style props require `style-src 'unsafe-inline'`; if so keep it initially, then tighten later using hashes/nonces for static shell if feasible.
   - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (only after confirming all subdomains HTTPS).
   - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
   - `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`.
3. Add an automated test or script that validates header files include required keys for both `vercel.json` and `public/_headers`, and run it in CI.
4. Verify Capacitor WebView compatibility after CSP changes (Capacitor serves from `https://localhost` by default via config; ensure `connect-src 'self'` still allows `/api` when deployed or uses configurable server URL; document if Capacitor uses custom scheme).

**Acceptance criteria:** Production responses include CSP/HSTS/Permissions-Policy; zero external font requests; app functions in browser and Android WebView; header parity test passes.  
**Effort:** M

---

### P1-9 · Dependency vulnerabilities: 25 findings need a controlled upgrade plan

**Where:** `package.json`, `package-lock.json`  
**Findings from `npm audit`:**
- Direct vulnerable: `react-router-dom` (moderate; pulls high `react-router`), `vite` (high; semver-major fix), `vitest` (critical; semver-major fix), `eslint` (moderate), `wrangler` (moderate), `@capacitor/cli` (moderate).
- Transitive critical: `cross-spawn`, `tinypool`; high: `brace-expansion`, `miniflare`, `sharp`, `source-map-js`, `tar`, `undici`, `ws`; plus moderate `esbuild`, `glob`, `minimatch`, `postcss-selector-parser`, `semver`, `uuid`, `xcode`.
- Many are dev/build-only, but `react-router` ships to the client bundle.

**Steps (do incrementally, one dependency family per PR):**
1. First run `npm audit fix` (non-breaking) on a branch; run lint, tests, build; inspect results. Do not use `--force` without review.
2. Upgrade runtime router: check `react-router-dom` advisory; upgrade within 6.x latest patch first; if only 7.x fixes it, plan v7 migration (data router APIs may change; test all routes, `NavLink`, `useNavigate`, `MemoryRouter` tests). Verify the specific advisory applies to SPA usage (some are SSR-specific) but still patch.
3. Upgrade dev toolchain with compatibility checks:
   - `vite` 5 → latest (major; check `@vitejs/plugin-react`, Tailwind/PostCSS, Vitest peer deps, `manualChunks` API changes).
   - `vitest` 3 → latest (major; update config `test` field, jsdom version, `@testing-library` integration).
   - `eslint` and plugins to latest.
   - `wrangler`/`miniflare` to latest (verify `wrangler.v2.toml`, `wrangler dev`, worker tests).
   - `@capacitor/*` to latest consistent versions; run `npx cap sync android` after.
4. After upgrades: `npm audit --omit=dev` must be 0 (or documented exceptions); `npm audit` ideally 0 or explicitly allowlisted dev-only advisories via `audit-ci` / `better-npm-audit` config.
5. Add Dependabot or Renovate config with grouped monthly updates and CI checks.
6. Keep lockfile committed; document Node version alignment (see P3-4).

**Acceptance criteria:** `npm audit --omit=dev` clean; full test/build/lint and Capacitor sync pass; remaining dev advisories documented.  
**Effort:** L

---

### P1-10 · Worker hardening and auth/session edge cases

**Where:** `src/worker.js:21-29` (cookie), `:32-61` (auth/db), `:67-95` (`input`), `:123-131` (Origin check/routing), `:155-177` (auth endpoints), `:179-215` (workspace), `:216-260` (AI routes); `server/schema.sql:1-38`  
**Strengths already present:** exact Origin check on non-GET, streamed body size enforcement, JSON content-type check, `HttpOnly; Secure; SameSite=Strict; Path=/api` cookie, `Cache-Control: no-store` on JSON, body validation for auth/AI, server-only secrets, `store:false` for OpenAI, per-day AI quota RPC, `auth.users` RLS + compare-and-swap workspace RPC.

**Gaps / steps:**
1. **Auth brute-force/rate limiting:** `/api/auth/login` and `/api/auth/signup` rely solely on Supabase rate limits. Add a lightweight rate limiter (Cloudflare WAF rule, KV/Durable Object counter, or Supabase Auth settings) and return `429` with `Retry-After`; test with stubbed responses. Avoid leaking whether an email exists (current generic message is good — keep it).
2. **Cookie hardening:** consider `__Host-folio_access` prefix (requires `Secure; Path=/; no Domain`) — but current Path is `/api`, so `__Host-` would require Path=/, which exposes cookie to non-API requests (still HttpOnly). Alternatively use `__Secure-` prefix with Path=/api. Also ensure expired/invalid tokens clear the cookie in responses (currently authenticate errors don't clear cookie; client may loop thinking signed in). Add `Set-Cookie` clear on 401.
3. **Workspace schema validation server-side:** tighten key allowlist and per-value size / key count (see P0-7). Limit `PUT /api/workspace` payload shape deeply enough to avoid storing accidental junk; consider gzip/Content-Encoding check or payload size documented.
4. **Security headers on API responses:** add `X-Content-Type-Options` (exists), `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, and ensure `Vary: Origin` if any origin-dependent responses are cached (already `no-store`).
5. **Input validation consistency:** `input()` accepts JSON arrays/primitives for endpoints; each handler checks fields but e.g. `body` could be null causing TypeError → 500. Guard `if (!body || typeof body !== 'object') error('Invalid request.', 400)` centrally for JSON object endpoints. Ensure unknown routes under `/api/` return JSON 404 (currently after auth, unmatched path may fall through? Verify `fetch` end returns something — inspect bottom of `worker.js`; add explicit 404).
6. **Logging/privacy:** confirm no tokens/passwords/statement contents are `console.log`ged; add structured minimal error logging.
7. **Tests:** add worker tests for malformed JSON body (null/array), oversized streaming body without Content-Length, disallowed workspace keys, conflict 409 mapping, expired token cookie clearing, AI quota insufficient, provider timeout (`AbortSignal`), invalid AI JSON.

**Acceptance criteria:** All new worker tests pass; unexpected inputs return JSON errors (never 500 HTML); 401 clears stale cookie; rate limiter tested/mocked.  
**Effort:** M

---

### P1-11 · Plaintext sensitive data, PII in demo seeds, and backup/cloud privacy

**Where:** `src/services/workspace.js` (localStorage plaintext), `src/services/storage.js:912-925` (`downloadBackup` full JSON), `src/pages/LoginPage.jsx` (upload `snapshotWorkspace()`), `src/data/mockData.js:13-30+` (realistic emails/names), `README.md` privacy claims  
**Problem:** Local storage is unencrypted (login page honestly states this), backups and cloud uploads contain full statement/transaction PII including person tags/notes. Demo seeds contain plausible student names and emails. There is no encryption option or redaction. The AI consent flow sends data to OpenAI for synthesis (except local mode) and guards with consent toggle — verify exactly what slices are sent and document it.

**Steps:**
1. Replace demo PII with clearly synthetic placeholders and add a banner/comment in `mockData.js` and README.
2. Add optional client-side passphrase encryption for backups and cloud upload: WebCrypto AES-GCM with PBKDF2/Argon2-available (WebCrypto PBKDF2 with high iterations or WASM argon2 if justified), random salt/IV, versioned envelope format, and explicit "encrypted backup" header. Decrypt on import/restore; validate plaintext afterward. Never store/transmit the passphrase.
3. Add an export warning/confirmation: backups contain readable personal data; optionally redact `person`/`notes`/account numbers in a "share-safe" export.
4. In cloud upload, exclude demo snapshots (P1-7); show what will be uploaded (entity counts/size) and last backup time. Document OpenAI payload rules (only aggregates/selected transactions with consent, `store:false`) in Settings/Login privacy copy and docs.
5. Clear sensitive data on logout? Logout already leaves local data by design; document. For "Erase all data", ensure all workspace keys including profile snapshots are removed from localStorage (currently inner keys reset but outer blob/scope keys may remain; verify and add test).
6. Add tests: backup roundtrip with encryption, wrong passphrase error without mutating data, share-safe export omits person/notes.

**Acceptance criteria:** Users can encrypt backups/cloud snapshots; demo data contains no realistic-looking PII; privacy copy matches actual behavior; tests cover encryption roundtrip/failure.  
**Effort:** L

---

### P1-12 · AI/statement features: document and bound third-party processing

**Where:** `src/services/assistant.js`, `src/pages/AssistantPage.jsx`, `src/pages/ImportPage.jsx`, `src/worker.js:216-330`  
**Problem:** Assistant/PDF extraction depend on OpenAI; privacy/consent UX exists ("Processing consent is required", `store:false`) but the app should make clear what data is sent, how to use local mode, what happens when AI is unavailable, and surface server errors/quotas clearly. PDF parsing/upload path runs up to 7.1 MB; client should validate file type/size/page count before upload. AI output schema validation exists (`model()` JSON Schema) — good; still ensure AI output is treated as data (React escapes strings; check links/paths built from AI output are validated).

**Steps:**
1. Audit `assistant.js`/`worker.js` for which fields leave the device (selected month transactions? aggregates? PDF base64). Write a short "What is sent to AI" panel in Assistant/Import pages and `docs/architecture.md`.
2. Check client enforcement of consent + disabled state without AI config; ensure quota errors (429), timeout/network errors, and offline mode produce actionable messages and preserve current state.
3. Validate PDF selection client-side (MIME/extension, max 7 MB or lower, reject encrypted/empty); show progress and cancel ability (AbortController).
4. Validate AI-returned evidence paths against internal allowlist before `navigate`/Link rendering; ensure no `javascript:` or external URLs from model output.
5. Consider "local-only assistant" fallback for common questions (already `inferQuestion` local logic likely exists; verify AssistantPage works offline without cloud).
6. Add tests for quota/network error UI, consent gating, and invalid AI JSON.

**Acceptance criteria:** Users understand exactly what third-party processing occurs; AI failures degrade gracefully; client-side upload limits enforced; tests cover error/consent paths.  
**Effort:** M

---

## Phase 3 — Performance & Architecture (P1)

### P1-13 · Route-level code splitting is missing (README claims it exists)

**Where:** `src/App.jsx:2-15`, `:24-38`; `README.md:22`, `:116`; build output (single eager `index` chunk + eagerly imported `charts` chunk)  
**Problem:** Every page (`DashboardPage`, `TransactionsPage`, `AccountsPage`, `AnalyticsPage`, `PlanPage`, `MorePage`, `LearnPage`, `AssistantPage`, `ImportPage`, `LoginPage`, `BudgetsPage`, `InvestmentsPage`, `SettingsPage`, `NotFoundPage`) is statically imported. Recharts is imported by Dashboard/Analytics/Investments/Allocations, so the 422 kB charts chunk loads on initial page load even if the user only visits Settings. Vite's `manualChunks` splits vendor/charts/dates, but that does not defer loading.

**Steps:**
1. Convert non-landing routes to `React.lazy(() => import('@/pages/...'))` and wrap `<Routes>` in `<Suspense fallback={<PageSkeleton />}>`. Consider keeping Dashboard eager (or lazy too with a good shell skeleton).
2. Ensure chart-heavy pages (`AnalyticsPage`, `InvestmentsPage`, `DashboardPage`) are lazy or their chart components are lazy (`React.lazy` on Recharts wrappers) so Recharts only loads on routes that render charts. Keep Suspense boundaries around charts with fixed-height placeholders to avoid layout shift.
3. Add a route-level error boundary per lazy chunk / retry chunk load failure.
4. Verify build output has per-page chunks and charts chunk is not in initial modulepreload. Compare initial JS payload size before/after.
5. Add bundle size budget in CI (`size-limit` or custom script) and enforce e.g., initial JS < 120 kB gz.
6. Update README claims only after implementing; remove inaccurate "all routes split" wording until true.

**Acceptance criteria:** Settings/Plan/Learn routes load without downloading Recharts; initial JS gz reduced materially; build output shows route chunks; budget check in CI.  
**Effort:** M

---

### P1-14 · `formatMoney` and context reads are called in tight render loops

**Where:** `src/utils/formatCurrency.js:9-31`, `:45-63`; `src/components/layout/GlobalSearch.jsx:26-61`; `src/pages/DashboardPage.jsx:23` (`getPlanning()` during render), `src/pages/LearnPage.jsx:13`, `src/pages/PlanPage.jsx:18`  
**Problem:**
- Every rendered amount calls `formatMoney` → parses `ledger_settings` twice from localStorage and constructs a new `Intl.NumberFormat` each call. Tables with hundreds of rows do this hundreds of times per render.
- `GlobalSearch` filters transactions and for each calls `accounts.find`, O(transactions × accounts) per query; it also maps all matches/slices. It already debounces 150 ms (good).
- `DashboardPage`, `LearnPage`, `PlanPage` call `getPlanning()` synchronously during render (engaging JSON parse + storage access), bypassing `DataContext`; changes won't re-render unless something else triggers refresh.
- `DataContext` exposes one object; every data change re-renders all consumers including those that only use settings/accounts.

**Steps:**
1. Move planning/imports reads into `DataContext` (or a dedicated PlanningContext) with subscription/refresh on notifications; remove render-time `getPlanning()` calls.
2. Provide a memoized formatter via settings context: `useMoney()` returns `formatMoney`, `formatINR`, etc. with cached `Intl.NumberFormat` instances; default utility keeps working but caches settings snapshot + formatters internally keyed by currency/hidden/maximumFractionDigits. Use `Intl.NumberFormat` from a small cache Map.
3. In `GlobalSearch`, build `accountNameById = useMemo(() => new Map(accounts.map(...)), [accounts])` and lowercase searchable fields once per data change; limit per-kind results before sorting if dataset large; memoize flatResults already exists.
4. Split `DataContext` or add selector hooks (transactions/accounts/settings/planning) so unrelated updates don't re-render every consumer; or adopt Zustand/useSyncExternalStore if it simplifies. Keep API ergonomic.
5. Memoize expensive derived page computations (`useMemo` keyed on relevant data/filters) and check React DevTools profiler on a 5k-transaction fixture.
6. Add tests that `getPlanning()` is not called during Dashboard render (mock) and formatter cache behavior.

**Acceptance criteria:** Rendering 1,000 rows performs zero localStorage reads during render; settings changes still update formatting; dashboard responds to planning changes reactively.  
**Effort:** M

---

### P1-15 · Event system and theme/settings state are split across raw DOM events

**Where:** `src/components/ThemeProvider.jsx:45-100` (reads `getSettings`, listens to raw `'ledger_settings_updated'`), `src/services/storage.js:34-45`, `src/constants/finance.js:84-85`, `src/components/layout/AppLayout.jsx:21`, `:120` (`saveSettings` directly)  
**Problem:** Theme/settings changes broadcast via stringly-typed DOM events; some components mutate settings directly (`saveSettings` in AppLayout) instead of a settings context; `ThemeProvider` listens only to settings event and can get out of sync when settings are imported/restored (LoginPage dispatches raw string). Hidden amounts toggle triggers full settings save + events.

**Steps:**
1. Use exported constants (`SETTINGS_UPDATED_EVENT`, `DATA_UPDATED_EVENT`) everywhere; add a test that greps for raw literals or simply centralize via `subscribeToData`/`subscribeToSettings`.
2. Move settings read/update into `DataContext` or a `SettingsContext` exposing `settings`, `updateSettings(patch)`, `toggleHideAmounts`, etc.; ThemeProvider consumes that context instead of re-reading storage and listening to DOM events.
3. Use `useSyncExternalStore` for storage subscription or keep current event but ensure cross-tab `storage` events refresh settings too (currently `onStorage` checks prefix and refreshes DataContext; ThemeProvider doesn't subscribe to `storage` — theme won't update across tabs).
4. Add tests: settings change updates theme and hidden amounts without reload; import/restore triggers UI update.

**Acceptance criteria:** One source of truth for settings; cross-tab theme changes propagate; no raw event names.  
**Effort:** M

---

## Phase 4 — Accessibility & UX (P1/P2)

### P1-16 · Complete keyboard/screen-reader semantics for dialogs, combobox, and menus

**Where:**
- `src/components/ui/ConfirmDialog.jsx:9-26`, `Modal.jsx:111-127` (unnamed confirm dialog, fixed ID — see P0-2)
- `src/components/layout/GlobalSearch.jsx:88-110`, `:146-163` (combobox role but no `aria-expanded`, `aria-controls`, `aria-activedescendant`, listbox/option roles/IDs; focus restoration on close missing; body overflow not restored on unmount if unmounted open)
- `src/components/layout/Navbar.jsx:200-365` (user menu has `role="menu"`/`menuitem` but no ArrowUp/Down/Home/End/Escape handling or focus trap/return; `aria-expanded` okay)
- Icon-only/decorative icons: e.g., `aria-label` on `ArrowLeftRight` inside text navigation (`AppLayout.jsx` / Navbar) — mark decorative icons `aria-hidden="true"`.

**Steps:**
1. GlobalSearch: give listbox an `id`, options `id="search-option-<idx>"` + `role="option"` + `aria-selected`; on input set `aria-expanded={isOpen}`, `aria-controls`, `aria-activedescendant`; add `aria-label` to combobox; restore focus to previously focused element on close; clean up body overflow in effect cleanup; handle Home/End/PageUp/PageDown optionally; announce results count via `aria-live="polite"`.
2. Navbar profile menu: implement roving focus with ArrowUp/Down/Home/End, Escape closes and returns focus to trigger, Enter/Space activates, outside click closes (exists), ensure menu items have `tabIndex={-1}` or menu button pattern correctly applied; add `aria-haspopup`/`aria-expanded` (exists) and accesskeys unaffected.
3. ConfirmDialog: pass `title` to Modal, use `role="alertdialog"`, `aria-describedby`, focus cancel/least destructive by default (currently first focusable is cancel — confirm still works after Modal fix), return focus to trigger.
4. Decorative icons: add `aria-hidden="true"` consistently; check icon-only buttons all have accessible names.
5. Add automated axe checks (`vitest-axe` or `@axe-core/react`) for key pages and interactive tests for search/menu keyboard flows.

**Acceptance criteria:** Keyboard-only user can operate global search, menus, dialogs, and tables; axe reports no critical/serious violations on key routes.  
**Effort:** M

---

### P1-17 · Route focus management and document title updates

**Where:** `src/components/layout/ScrollToTop.jsx`, `src/components/layout/AppLayout.jsx` (skip link exists, `<main id="main-content">` exists), `src/App.jsx` (no document title per route)  
**Problem:** SPA navigations do not move focus to main content or announce the new page; screen-reader users may stay focused on the clicked nav link with no announcement. All routes share one `<title>` ("Folio — Your money, in focus"). `aria-current` comes from NavLink (good).

**Steps:**
1. In `ScrollToTop` or a `RouteAnnouncer` component, on pathname change: scroll to top (existing), set `document.title` to `${pageTitle} — Folio`, move focus to `<main tabIndex={-1}>` or an `h1`/announcer only on route changes after initial load (avoid stealing focus on first load), and update an `aria-live="polite"` region with page title.
2. Add a small route-title map or set per page via `PageHeading`/hook.
3. Add tests asserting title/focus updates on navigation in MemoryRouter.

**Acceptance criteria:** Navigating announces page and sets distinct titles; focus lands in main content for keyboard/screen-reader users.  
**Effort:** S

---

### P1-18 · Mobile lists, tables, charts, and motion accessibility

**Where:** `src/components/transactions/TransactionTable.jsx` (mobile cards are divs), `src/components/budgets/BudgetProgress.jsx:17-26` (`role="progressbar"` lacks accessible name/`aria-valuetext`; width math), charts in `src/components/dashboard/*`, `src/components/analytics/*`, `src/components/investments/AllocationChart.jsx`, `src/components/investments/PortfolioValueChart.jsx`, `src/index.css` (transitions/animations), `src/utils/useCountUp.js` (respects reduced motion — good)  
**Problem:** Mobile transaction/holding/budget cards lack list semantics; progress bars lack label text; Recharts SVGs are not accessible (no textual summary/table alternative, keyboard focus); CSS animations/transitions may not honor `prefers-reduced-motion`; color-only signaling in some statuses could be ambiguous for color-vision-deficient users.

**Steps:**
1. Use semantic `<ul>/<li>` (or `<article>`) wrappers for mobile cards and inclusion lists; keep headings hierarchical.
2. Add `aria-label` (e.g., `aria-label="Food & Dining budget usage"`) and `aria-valuetext={`${percentage}% used, ${formatMoney(spent)} of ${formatMoney(limit)}`}` to progress bars; clamp/display overflow honestly (>100% still says 125% used).
3. For each chart, include a visible or screen-reader-only summary/table (or `<details>` "View data table") and mark chart container `role="img"` with descriptive `aria-label`; ensure interactive tooltips have keyboard/focus equivalents or provide table fallback.
4. Add global `@media (prefers-reduced-motion: reduce)` rule disabling transitions/animations; verify drawer and count-up still usable.
5. Ensure financial up/down states include sign/text/icon, not just green/red; check contrast ratios of `--color-text-tertiary` on light/dark backgrounds and `--color-positive`/`--color-negative` (incl. red on dark) with axe or contrast checker.
6. Test chart/tables with axe and keyboard.

**Acceptance criteria:** All interactive/informational elements have names/semantics; charts have non-visual data alternatives; reduced motion honored.  
**Effort:** M

---

### P2-1 · Destructive action UX and feedback

**Where:** deletes across `TransactionsPage`/`TransactionTable`, `AccountsPage` (reassignment exists), `BudgetCard`, `HoldingsTable`, `PlanPage`, `SettingsPage`; `ConfirmDialog`; `SettingsPage` alerts; error handling in modals (`TransactionModal` catches `saveError`, `AccountModal`, etc.)  
**Problem:** Confirm dialogs are consistent, but after deletion there is no undo toast (except transaction reversal is handled via confirm). Import reset/erase use `setTimeout(1200)` reload + transient alert. Forms rely on inline error text; no global toast system for failures/undo. Budget warning status uses neutral styling intentionally, but explain states with text (good to verify status text exists).

**Steps:**
1. Add a lightweight toast/notification system (`aria-live="polite"` for success/info, `role="alert"` for errors) with optional action (Undo) for destructive operations where reversibility is safe (e.g., transaction delete could restore snapshot; if not feasible, at least success toast).
2. Replace modal `alert()`/inline-only errors with shared `FormError` + toast so failures like storage quota are visible even if modal closes.
3. Add loading/skeleton states for lazy routes/charts and empty-state guidance on filtered zero results (clear filters CTA).
4. Verify mobile touch targets ≥44px and safe-area padding in Capacitor; test viewport 320px width.
5. Add "Last saved locally at…" / backup reminder nudge since data is only in browser.

**Acceptance criteria:** Every destructive action gives clear feedback and confirmation; errors from storage/network are visible; no control under 44px touch target on mobile.  
**Effort:** M

---

## Phase 5 — Testing, CI & Developer Workflow (P1/P2)

### P1-19 · Fix CI/runtime mismatch and strengthen quality gates

**Where:** `.github/workflows/ci.yml:9-20` (Node 20; runs lint, test, build only), `package.json` (`engines: node >=22`, `.nvmrc` 22, scripts `format`, no `typecheck`, no coverage), `README.md:10` (badge 45 tests)  
**Problem:** CI uses Node 20 while project requires >=22 and `.nvmrc` is 22 — builds may differ from local/Cloudflare expectations. CI skips `npm run format`, coverage thresholds, dependency audit, bundle-size budgets, and accessibility checks. No test for interactions/E2E.

**Steps:**
1. Update CI to `node-version-file: .nvmrc` (22) and cache npm; align wrangler/capacitor workflows if any (only ci.yml exists now).
2. Add steps: `npm run format` (Prettier check; optionally add docs formatting exclusions if needed), `npm test -- --run --coverage` with thresholds, `npm run build`, bundle-size check, `npm audit --omit=dev` (or allowlisted script), and optionally Playwright E2E after tests stabilize.
3. Configure Vitest coverage (`@vitest/coverage-v8`): thresholds e.g., global 60% lines / 70% services/domain, ratchet upward over time. Add `test:coverage` script.
4. Add `jsconfig` type checking via `tsc --noEmit --checkJs` (install `typescript` devDependency) or migrate incrementally to TypeScript; at minimum add JSDoc types for domain/storage APIs and enable `checkJs` on `src/services`, `src/utils`. Add `typecheck` script to CI.
5. Add Dependabot/Renovate and optionally a PR template checklist (tests, a11y, docs).
6. Update README test badge dynamically/manual to 101 passed and link to coverage; avoid stale hardcoded counts by using CI badge instead.

**Acceptance criteria:** CI green on Node 22 with format + tests/coverage + build + audit gate; coverage thresholds enforced; typecheck script runs.  
**Effort:** M

---

### P1-20 · Fill test gaps with interaction, a11y, and data-integrity coverage

**Where:** `src/__tests__/pages.test.jsx` (only smoke renders), `src/services/storage.test.js`, `src/services/v2.test.js`, `src/worker.test.js`, `src/data/seed.test.js`, `src/utils/*.test.js`; no `TransactionModal`, `Modal`, `TransactionTable`, `GlobalSearch`, `SettingsPage` interaction tests  
**Problem:** 101 tests give good domain baseline, but UI regressions like P0-1 are untested; storage validation and atomic rollback are untested; worker security tests cover origin/config but not all edge cases.

**Steps:**
1. Add unit tests for each P0/P1 bug as described in those tasks (modal edit person, validation, rollback, oversized import, restore validation, concurrent tab conflict, formatting paise, recurring date math).
2. Add component interaction tests with `@testing-library/react` + `@testing-library/user-event`: transaction add/edit/delete updates balances and UI; transfer double-entry; account reassignment/deletion; budget limit warnings; statement import preview/commit/undo; search keyboard navigation.
3. Add accessibility tests using `vitest-axe` / `axe-core` on key pages and dialogs; fail on serious/critical violations.
4. Add storage-corruption/quota tests with mocked `localStorage` (including thrown `QuotaExceededError`), plus migration fixtures for each schema version.
5. Add E2E smoke suite with Playwright: local dev server, add transaction, import CSV, create goal, switch theme, reload persistence, mobile viewport navigation, offline fallback; mock cloud `/api` with route interception for login/upload/restore/assistant/import errors. Run in CI.
6. Optionally add mutation testing or property-based tests (`fast-check`) for money arithmetic and CSV parsing edge cases (quoted commas, CRLF, negative/positive amounts, BOM, currency symbols).
7. Remove/disable noisy Recharts width/height 0 warnings in jsdom by mocking ResizeObserver / chart sizes in tests so real failures stand out.

**Acceptance criteria:** Each fixed bug has a failing-before/passing-after test; E2E covers critical user journeys; a11y suite runs in CI.  
**Effort:** L

---

## Phase 6 — Documentation & Project Hygiene (P2)

### P2-2 · Bring documentation in line with V2 reality

**Where:** `README.md` (claims 45 tests, route splitting, "fully client-side/no backend" highlights, Playfair/ivory editorial design text, feature list missing V2 items like Learn/Plan/Assistant/Import/Cloud, local-first claim vs optional Worker), `docs/architecture.md` (describes no backend, old `ledger_*` keys), `docs/data-models.md` (lists top-level `ledger_*` keys, schema version v2 vs actual schema 4), `docs/roadmap.md` (stale older audit scores), `docs/v2/README.md`/`implementation-plan.md` (branch/assignment context), `src/components/layout/Navbar.jsx:119` and `SidebarDrawer.jsx:138` (`v1.0`), `package.json` `version: 1.0.0`  
**Problem:** New contributors and users get contradictory information; README claims features that do not exist (route splitting) and omits V2 features; architecture doc says "no backend or external server dependency" while `src/worker.js` + Supabase/OpenAI exist; version labels say v1.0 while app is V2.

**Steps:**
1. Update README: accurate feature list (Overview, Activity, Accounts, Plan/goals/recurring, Insights, Investments, Assistant, Learn, Import, Cloud backup), architecture summary (local-first with optional Cloudflare Worker), test count/link to CI badge, remove/qualify outdated highlights, add clear "Local vs Cloud" privacy section, deployment commands (`wrangler.v2.toml`, secrets, schema.sql step), Node 22 requirement.
2. Update `docs/architecture.md`: include Worker/Supabase/OpenAI data flow diagram, auth cookie model, storage single-key workspace blob `folio_v2_workspace:<scope>`, in-memory staging/atomic writes, event flow, security headers, threat model.
3. Update `docs/data-models.md`: document workspace blob shape, `SCHEMA_VERSION = 4`, all keys (`ledger_*`, `planning_*`, `imports_*`, `ledger_profile_*`), validation rules, migration strategy, money format, backup/export schema.
4. Refresh `docs/roadmap.md` / add `docs/v2/status.md`: mark delivered vs pending items; add `CHANGELOG.md` and architecture decision records (ADRs) for storage/money/cloud/encryption choices.
5. Set display version to `v2.0.0` in Navbar/Sidebar/package.json (or read from `import.meta.env`/package version via Vite define) and show in Settings "About".
6. Add docs for Capacitor Android build/run (`capacitor.md` exists? verify content and update: `cap:sync`, signing, WebView CSP, local test on device), plus `.dev.vars.example` / `.env.example` instructions and Wrangler secret setup.
7. Ensure `npm run format` covers docs consistently and docs render correctly (check links relative).

**Acceptance criteria:** No contradictory claims in README/docs; every V2 feature has a brief doc; version labels consistent; deployment guide works from clean clone.  
**Effort:** M

---

### P2-3 · Repository cleanup

**Where:** legacy unused components/files (e.g., old dashboard/analytics components if superseded — verify usage), `src/constants/finance.js` category colors, `.gitignore`, old `improvements.md` (keep history or archive), scripts  
**Problem:** After many iterations, there may be dead code and duplicate style tokens (e.g., `CATEGORY_COLORS` fallback vs monochrome palette), misplaced tests (`src/pages/*.test` under src OK), and confusing naming (`ledger_*`). Dead code slows navigation and can confuse future work.

**Steps:**
1. Run a dead-code check (`eslint` unused vars are likely enabled? check config; use `knip` or `depcheck` one-off) and remove unused files/exports/imports; verify bundle reduction.
2. Consolidate design tokens: confirm mono category palette rules and remove unused Tailwind colors/fonts if not used; keep a single CSS token source documented.
3. Standardize file naming and folder structure (e.g., pages vs features) only if worth churn; at minimum add `src/services/validation.js`, `src/utils/money.js` planned above.
4. Add `.editorconfig`, ensure Prettier config exists and is applied to JSON/MD; add `npm run clean` if helpful.
5. Archive old `improvements.md` content in `docs/archive/` or replace with pointer to this document to avoid two competing backlogs.

**Acceptance criteria:** No unused source files found by knip; lint/build/tests still pass; one active backlog document.  
**Effort:** S–M

---

## Phase 7 — Strategic Product Improvements (P2/P3)

### P2-4 · Automatic, conflict-aware cloud sync (beyond manual snapshot)

**Where:** `src/pages/LoginPage.jsx` (manual Check/Backup/Restore/Delete), `src/worker.js` workspace endpoints, `server/schema.sql:12-38` (CAS revision RPC)  
**Problem:** Cloud backup is manual only; no dirty state, no "auto-backup on change", no pull/merge, no conflict UI beyond 409 error text. Users can forget to back up or accidentally restore over newer local work. Revision compare-and-swap exists server-side — good foundation.

**Steps:**
1. Track local `workspaceRevision`/`lastSyncedHash` metadata (local only); show status indicator ("Local only", "Backed up 5 min ago", "Changes not backed up", "Sync conflict").
2. Add optional auto-sync toggle (per user choice, upload debounced e.g., 2–5 s after changes when signed in and online), using revision CAS; handle 409 by fetching remote revision, showing conflict dialog with "Keep local / Use cloud / Download both".
3. Add pull-on-login/first-load prompt (never silently overwrite); background sync status in header/settings.
4. Add payload diff/summary before upload; cache ETag/revision to avoid redundant uploads.
5. Worker: ensure 409 maps to structured error with current revision; add tests for conflict flow.
6. Consider E2E encryption (P1-11) before auto-sync so cloud never stores plaintext.

**Acceptance criteria:** Signed-in users can opt into automatic backup with clear status and safe conflict resolution; no silent overwrites.  
**Effort:** XL

---

### P3-1 · Richer planning, budgets, and investments

**Where:** `src/services/planning.js`, `BudgetModal.jsx` (only 10 fixed categories vs `DEFAULT_CATEGORIES` elsewhere — check duplication), `InvestmentsPage.jsx`, `PortfolioValueChart.jsx` (explicit "Historical prices are not recorded yet"), `PortfolioSummary.jsx`  
**Problem/Opportunity:**
- BudgetModal defines its own `DEFAULT_CATEGORIES` list (lines 7–18) instead of importing shared categories; risk of drift with transaction categories. Also no rollover/carry-over or per-month history beyond transactions.
- Investment tracking is manual current value with honest placeholder for history; add valuation snapshots (dated entries) so `PortfolioValueChart` can show real growth over time, plus XIRR/simple return metrics.
- Recurring commitments don't auto-create transactions (see P1-6).

**Steps:**
1. Import categories from `src/constants/finance.js` everywhere; add test that modal options match constants.
2. Add budget rollover option, copy-last-month budget, and alerts when category exceeds (in-app, optional Capacitor notification).
3. Add investment valuation snapshots (`investment_snapshots` key with `{date, value}` per holding or portfolio) recorded when user updates current price/value; recompute chart from snapshots; show XIRR/CAGR with clear assumptions.
4. Add recurring due reminders + one-click post (P1-6) and optional auto-post setting.
5. Add tests for derived metrics and snapshot history.

**Acceptance criteria:** Single category source; budgets actionable across months; investment chart uses real recorded history, never fabricated.  
**Effort:** L

---

### P3-2 · Import/reporting enhancements

**Where:** `src/services/statements.js`, `src/pages/ImportPage.jsx`, `src/components/transactions/*`  
**Opportunity:** Enhance statement import with persistent merchant→category rules, OFX/QIF and bank CSV presets, smarter duplicate detection, and an import audit view; add CSV/JSON export of filtered transactions for tax/accounting; add monthly summary report (printable/PDF) and tax-year tagging.

**Steps:**
1. Let users save mapping rules (`merchantPattern → category/type`) during import review and apply automatically on future imports; store rules validated in workspace.
2. Add CSV parser tests for quoted newlines, currency symbols, parentheses negative values, DD/MM vs MM/DD detection, BOM/encoding.
3. Add filtered export (CSV) with optional columns (exclude notes/person for share-safe) and formula-injection protection (prefix cells starting with `=`, `+`, `-`, `@` when exporting to spreadsheet CSV).
4. Add printable monthly report route with summary by category, income/expense, budgets vs actual.
5. Ensure imported rows cap and preview pagination/virtualization for large statements.

**Acceptance criteria:** Rules persist and apply; parser robust to common formats; exports safe and tested; large imports remain responsive.  
**Effort:** L

---

### P3-3 · Generalized currency and locale correctness

**Where:** `src/utils/formatCurrency.js` (currency switch is symbol-only; settings hint now admits no conversion), `src/constants/finance.js` (`CURRENCIES`), `formatMoney` negative sign/absolute value, `amountsHidden` returning `'••••'`  
**Problem/Opportunity:** Switching currency only changes symbol, not value; negative values display `−₹100` while hidden mode shows no sign/amount context; some places call `formatINR` vs `formatMoney` inconsistently (check `HoldingsTable`, `BudgetCard`, `AllocationChart`, `PortfolioSummary` — they use `formatINR` which delegates to settings unless currency override, okay, but naming misleading). For a finance app, multi-currency needs explicit exchange rates or separate wallets per currency.

**Steps:**
1. Rename usages to consistent `formatMoney` and keep `formatINR` only for strict INR contexts (or remove if unused after tests). Add test ensuring all displays respect settings/currency override.
2. If multi-currency is desired: add per-account currency, display currency, and exchange-rate table with manual rates (honest, no network); otherwise keep currency as display-only and label clearly in Settings (already hints, make UI explicit: "Display symbol only — amounts are not converted").
3. Format hidden amounts as `••••` consistently but consider preserving sign/color for income vs expense if desired.
4. Add locale-aware date formatting (currently date-fns formats with default locale; add date setting or use Intl) if targeting international users.

**Acceptance criteria:** No inconsistent symbol-only surprises; currency behavior documented and tested.  
**Effort:** M

---

### P3-4 · PWA, offline, and Capacitor parity

**Where:** `public/` (only `_headers`, `_redirects`? favicon), `capacitor.config.json`, `src/utils/useCapacitor.js`, `package.json` (`cap:*` scripts), `android/`  
**Opportunity:** A local-first app should work offline reliably and install as PWA; Android wrapper exists with basic status bar/back handling. Add service worker precache for app shell (with cache versioning and update prompt), file import/export integration on Android (Capacitor Filesystem/Share), secure storage option (Android Keystore via Capacitor Preferences/SecureStorage) for cloud tokens if ever moved out of Worker cookie (note: Capacitor WebView to remote worker needs cookie handling check), and biometric app lock.

**Steps:**
1. Add PWA manifest (icons, name, theme colors, display standalone) and service worker (e.g., vite-plugin-pwa) that caches app shell and lazy route chunks, with update notification; ensure API requests never cached (`/api/*` network-only) and local data stays localStorage/IndexedDB.
2. Test offline build: load app, navigate routes, add transaction, reload offline.
3. For Capacitor: implement native file save/open for backup export/import via `@capacitor/filesystem` + `@capacitor/share`, handle Android hardware back to close modals before navigating (verify `useCapacitor`), test APK build in CI or documented local steps.
4. Verify remote API cookie behavior in Capacitor (same-origin policy / server URL config) and document cloud features on device.
5. Add optional app lock (biometric/PIN) gating local data view.

**Acceptance criteria:** App installs/loads offline as PWA; Android build imports/exports backups reliably; docs updated.  
**Effort:** L–XL

---

### P3-5 · Onboarding, accessibility preferences, and localization

**Where:** app entry, `SettingsPage.jsx`, `src/pages/LearnPage.jsx`, `src/data/lessons.js` (contents hardcoded likely English/India-focused)  
**Opportunity:** New users land in demo profile data or empty state with little guidance on local-first storage, backup responsibility, and privacy. No language/region/date-format/accessible-motion preferences beyond theme and hide amounts. Learn content is static and India-centric (tax lessons).

**Steps:**
1. Add a short first-run onboarding (3 cards): local-first privacy, backup/cloud choice, import or start fresh; option to start with empty workspace instead of demo data.
2. Add preferences: reduced motion override, larger text/density, date format, locale, week start; apply via context and CSS vars.
3. Extract UI strings to a simple i18n dictionary (even if only English + one locale initially) or prepare structure; avoid hardcoded `₹`/`INR` assumptions where currency setting should drive it.
4. Add contextual "why" help/tooltips for financial terms already in Learn; link from metrics to explanations.
5. Add tests for first-run flow and settings persistence.

**Acceptance criteria:** First-run flow lets users choose demo vs empty and explains storage; preferences persist and apply app-wide.  
**Effort:** L

---

## 4. Recommended Execution Order (PR Plan)

| Milestone | Tasks | Goal |
| --- | --- | --- |
| **Sprint 1 — Stop data loss & broken UX** | P0-1, P0-2, P0-3, P0-4, P0-5, P0-6 | Fix silent data loss, validation, imports, modal focus, accessible sorting |
| **Sprint 2 — Safe storage & cloud boundaries** | P0-7, P0-8, P1-1, P1-3, P1-5, P1-10, P1-12 | Validate all writes/restores, handle quota/corruption, cross-tab safety, worker hardening |
| **Sprint 3 — Security & dependencies** | P1-8, P1-9, P1-11 | Headers/self-hosted fonts, upgrade vulnerable deps, encryption option & demo PII cleanup |
| **Sprint 4 — Performance & a11y fundamentals** | P1-13, P1-14, P1-15, P1-16, P1-17, P1-18 | Route splitting, cached formatting/state, keyboard/screen-reader support |
| **Sprint 5 — Reliability & quality gates** | P1-19, P1-20, P1-2, P1-4, P1-6, P1-7 | Money precision/migrations, CI hardening, full test pyramid, planning correctness |
| **Sprint 6 — Docs & polish** | P2-1, P2-2, P2-3 | Accurate docs, version alignment, toasts/undo, cleanup |
| **Roadmap** | P2-4, P3-1 … P3-5 | Conflict-aware sync, investment history, import rules/reporting, currency, PWA/Android parity, onboarding/i18n |

**Quick wins you can ship in a day:**
- P0-1 (person tag fix) + test
- P0-3 (accessible sortable headers)
- P0-5 (remove auto-download/reload from import/erase — or split into PR)
- P1-8 header parity + self-host fonts (after verifying CSP)
- P1-13 lazy routes (straightforward, big payload win)
- P1-17 route titles/focus
- P2-2 README/doc corrections and version label fix

---

## 5. Verification Checklist After Completing the Plan

Run after each PR and the full list before release:

```bash
npm ci
npm run lint
npm run format
npm test -- --run
npm test -- --run --coverage   # after P1-19
npm run build
npm audit --omit=dev           # after P1-9; full audit tracked via allowlist
```

Manual/automated checks to add:

- [ ] Edit a transaction with `person`, notes, transfer destination — all preserved.
- [ ] Add invalid transaction/account/budget/investment via UI/import — rejected with clear message, no balance changes.
- [ ] Simulate `localStorage.setItem` quota error — user sees actionable error; release notes/export guidance shown.
- [ ] Open two tabs, edit in both — no silent lost update (retry/conflict notice).
- [ ] Import backup: no auto-download/reload; explicit backup option; undo/rollback works; oversized/corrupt files rejected safely.
- [ ] Cloud restore with invalid payload leaves local data untouched; restore valid backup preserves imports/other profiles per documented policy.
- [ ] Keyboard-only: complete add transaction, sort table, navigate routes, open/close global search, profile menu, and all modals; focus returns correctly; no focus jumps while typing.
- [ ] Screen reader spot-check (VoiceOver/NVDA): route announcements, dialogs have names, chart summaries, combobox listbox semantics.
- [ ] Axe checks on Dashboard, Transactions, Accounts, Plan, Analytics, Investments, Settings, Login, Import, Assistant — zero serious/critical.
- [ ] Offline/Capacitor: app shell loads offline; status bar/back button works; backup file import/export works on Android.
- [ ] Initial page load in DevTools Network: no Recharts chunk on non-chart route; no requests to fonts.googleapis.com; CSP header present; no console errors.
- [ ] README/docs statements match actual behavior (test count, chunking, backend).

---

## 6. What Changes vs. the Old `improvements.md`

The old document listed valid themes that are carried forward and updated for V2: validation on write, atomic writes, CSP/security headers, accessibility (sorting, focus, combobox/menu), integer/paise money handling, testing depth, encryption/privacy, CSV import robustness, docs drift. It is superseded because:

- Storage is now a **single workspace blob** (`folio_v2_workspace:<scope>` with inner `ledger_*` JSON-string values), not top-level per-key `ledger_*` localStorage entries.
- `storage.js` is now ~1043 lines with `atomic()` staging; the old per-key atomic write concern is replaced by cross-tab whole-blob last-write-wins and double parsing concerns (P0-8, P1-1).
- V2 added features requiring review: Cloudflare Worker/Supabase/OpenAI cloud endpoints, statement CSV/PDF import, assistant, Learn, planning/goals/recurring, multi-profile demo workspaces, and Capacitor Android — none covered by the old file.
- Some old notes no longer apply (e.g., eager charts due to React.lazy — still true in a different form: no lazy routes at all; storage.js line references changed).
- Current verified findings to act on first: **TransactionModal edit drops `person`**, **validation bypass on saves/imports**, **Modal focus teardown/duplicate title ID**, **sortable table headers inaccessible**, **Settings import auto-download + reload**, **cloud restore partial validation**, **no CSP/HSTS/Permissions-Policy + external Google Fonts**, **25 npm audit findings**, **CI Node 20 vs engines ≥22**, **README/docs stale (45 vs 101 tests, no route splitting)**, and **no route-level code splitting / repeated whole-workspace JSON parsing**.
