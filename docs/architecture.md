# Folio System Architecture

> Architectural design and patterns for the Folio V2 local-first personal finance workspace.

---

## 1. High-Level Overview

Folio is a **local-first** React 18 + Vite single-page application. All user ledgers, budgets, investments, plans, and import histories live in `localStorage` inside a single namespaced workspace envelope (`folio_v2_workspace:local`).

An optional same-origin Cloudflare Worker (`src/worker.js`) provides authenticated cloud snapshot backups (Supabase Postgres + RLS) and consented AI intent/PDF extraction (OpenAI Responses API with `store: false`). The frontend works completely standalone without any backend configured.

```text
┌────────────────────────────────────────────────────────────────────────┐
│                               Browser                                  │
│                                                                        │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │                  React 18 + Vite SPA (`src/App.jsx`)           │   │
│   │                                                                │   │
│   │   ┌──────────────┐      ┌──────────────┐      ┌────────────┐   │   │
│   │   │ Lazy Pages   │ ───▶ │ Components   │ ───▶ │ UI / Tokens│   │   │
│   │   └──────┬───────┘      └──────┬───────┘      └────────────┘   │   │
│   │          │                     │                               │   │
│   │          ▼                     ▼                               │   │
│   │   ┌────────────────────────────────────────────────────────┐   │   │
│   │   │           DataContext (Reactive Store & Sync)          │   │   │
│   │   │    - Cross-tab sync (`storage` events)                 │   │   │
│   │   │    - Shared event constants (`DATA_UPDATED_EVENT`)     │   │   │
│   │   └───────────────────────────┬────────────────────────────┘   │   │
│   │                               │                                │   │
│   │                               ▼                                │   │
│   │   ┌────────────────────────────────────────────────────────┐   │   │
│   │   │   Services (`storage.js`, `planning.js`, `statements`) │   │   │
│   │   │    - Atomic workspace staging (`workspace.js`)         │   │   │
│   │   │    - Balance integrity & guarded account deletion      │   │   │
│   │   │    - JSON backup & CSV statement parsing               │   │   │
│   │   └───────────────────────────┬────────────────────────────┘   │   │
│   │                               │                                │   │
│   │                               ▼                                │   │
│   │                 ┌───────────────────────────┐                  │   │
│   │                 │  localStorage Envelope    │                  │   │
│   │                 │ `folio_v2_workspace:local`│                  │   │
│   │                 └───────────────────────────┘                  │   │
│   └───────────────────────────────┬────────────────────────────────┘   │
└───────────────────────────────────┼────────────────────────────────────┘
                                    │ Optional /api/* (same-origin)
                                    ▼
                    ┌───────────────────────────────┐
                    │ Cloudflare Worker (`worker.js`)│
                    │  - Supabase Auth & CAS DB      │
                    │  - OpenAI Structured Outputs   │
                    └───────────────────────────────┘
```

---

## 2. Component Hierarchy

```mermaid
graph TD
    App["App.jsx (React.lazy + Suspense)"] --> Router["React Router v6"]
    Router --> Layout["AppLayout.jsx"]
    Layout --> GlobalSearch["GlobalSearch.jsx (⌘K)"]
    Layout --> ScrollToTop["ScrollToTop.jsx"]
    Layout --> ErrorBoundary["ErrorBoundary.jsx"]
    Layout --> Outlet["Outlet (Suspense + PageLoader)"]

    subgraph Pages
        Outlet --> Dashboard["DashboardPage.jsx"]
        Outlet --> Transactions["TransactionsPage.jsx"]
        Outlet --> Accounts["AccountsPage.jsx"]
        Outlet --> Plan["PlanPage.jsx"]
        Outlet --> Budgets["BudgetsPage.jsx"]
        Outlet --> Analytics["AnalyticsPage.jsx"]
        Outlet --> Investments["InvestmentsPage.jsx"]
        Outlet --> Assistant["AssistantPage.jsx"]
        Outlet --> Import["ImportPage.jsx"]
        Outlet --> Learn["LearnPage.jsx"]
        Outlet --> More["MorePage.jsx"]
        Outlet --> Settings["SettingsPage.jsx"]
        Outlet --> Login["LoginPage.jsx"]
        Outlet --> NotFound["NotFoundPage.jsx"]
    end
```

---

## 3. State Management & Reactivity

| Concern                    | Implementation                                                | Characteristics                                                                                                                                                                                                          |
| :------------------------- | :------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Persisted Data**         | `DataContext.jsx` over `services/storage.js` & `workspace.js` | Single-key `localStorage` envelope (`folio_v2_workspace:local`) with staged/atomic commits (`atomic()`), custom event notifications (`DATA_UPDATED_EVENT`, `SETTINGS_UPDATED_EVENT`), and cross-tab `storage` listeners. |
| **Active Theme**           | `ThemeProvider.jsx`                                           | Supports `light`, `dark`, and `system` modes. Toggles `.dark` on `<html>` and syncs via `SETTINGS_UPDATED_EVENT`.                                                                                                        |
| **Route State**            | React Router v6 + `React.lazy`                                | All 14 route pages are lazy-loaded behind `<Suspense fallback={<PageLoader />}>` inside `AppLayout` to keep initial bundle size small.                                                                                   |
| **Derived Financial Data** | `utils/calculations.js` & `utils/financeV2.js`                | Pure functions compute net worth, liquidity, cash flow, category breakdowns, and savings rates on the fly.                                                                                                               |
| **Path Aliases**           | `vite.config.js` & `jsconfig.json`                            | `@/*` maps cleanly to `src/*` across pages, components, contexts, services, and tests (`src/worker.js` keeps relative imports for Wrangler bundling).                                                                    |

---

## 4. Routing Architecture

| Path            | Component              | Purpose                                                                                                       |
| :-------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------ |
| `/`             | `DashboardPage.jsx`    | Overview: bank/cash liquidity, period totals, 6-month cash flow, category breakdown, recent activity, horizon |
| `/transactions` | `TransactionsPage.jsx` | Searchable, filterable, sortable transaction ledger with transfer support                                     |
| `/accounts`     | `AccountsPage.jsx`     | Asset and liability accounts, credit-card statement metadata, guarded deletion                                |
| `/plan`         | `PlanPage.jsx`         | Savings goals, embedded budgets tab, and upcoming recurring commitments                                       |
| `/budgets`      | `BudgetsPage.jsx`      | Monthly category limits and progress meters                                                                   |
| `/analytics`    | `AnalyticsPage.jsx`    | Multi-month spending, income, category comparison, savings rate, and net worth charts                         |
| `/investments`  | `InvestmentsPage.jsx`  | Portfolio valuation summary, allocation chart, and holdings CRUD                                              |
| `/assistant`    | `AssistantPage.jsx`    | Local financial question helper + optional consented AI intent parser                                         |
| `/imports/new`  | `ImportPage.jsx`       | Reviewed CSV statement import + optional consented AI PDF beta                                                |
| `/learn`        | `LearnPage.jsx`        | Six financial literacy lessons with quizzes and completion tracking                                           |
| `/more`         | `MorePage.jsx`         | Secondary tools directory                                                                                     |
| `/settings`     | `SettingsPage.jsx`     | Profile settings, currency display, theme, JSON export/import, reset/erase                                    |
| `/login`        | `LoginPage.jsx`        | Optional cloud sign-in and explicit snapshot backup/restore/delete                                            |
| `*`             | `NotFoundPage.jsx`     | Graceful 404 fallback                                                                                         |

---

## 5. Design System & Theming

Folio V2 uses semantic CSS custom properties in `src/index.css` paired with Tailwind utility classes (`tailwind.config.js`):

- **Light Mode (`:root`)**: Soft sage-ivory surface (`#f5f7f6`), white cards (`#fff`), deep forest-ink text (`#172d23`), emerald accent (`#226143`).
- **Dark Mode (`.dark`)**: Deep pine-charcoal surface (`#101714`), elevated card (`#18221d`), soft mint accent (`#b9e6ca`).
- **Typography**: `Inter` for interface copy, `JetBrains Mono` / `tabular-nums` for aligned financial figures.
- **Reduced Motion**: Honors `@media (prefers-reduced-motion: reduce)`.
