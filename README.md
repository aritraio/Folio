# Folio — Personal Wealth & Finance Tracker

> **Your money, in focus.** A local-first personal finance workspace built with React 18, Vite, Tailwind CSS, and Recharts, with optional Cloudflare Worker + Supabase cloud backup and AI-assisted statement/question workflows.

[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=node.js)](.nvmrc)
[![React](https://img.shields.io/badge/React-18.3-61dafb?style=flat-square&logo=react)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-7.3-646cff?style=flat-square&logo=vite)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-3.4-38bdf8?style=flat-square&logo=tailwindcss)](https://tailwindcss.com/)
[![Vitest](https://img.shields.io/badge/Tests-155%20Passed-22c55e?style=flat-square&logo=vitest)](vite.config.js)
[![ESLint](https://img.shields.io/badge/ESLint-0%20Warnings-4b32c3?style=flat-square&logo=eslint)](eslint.config.js)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg?style=flat-square)](LICENSE)

---

## Highlights

- **Local-First by Default**: All financial records live in a single namespaced `localStorage` envelope (`folio_v2_workspace:local`) with revision-checked atomic commits, minor-unit money precision, and strict schema validation. Works completely offline with self-hosted fonts and zero third-party telemetry.
- **Editorial & Accessible UI**: Responsive desktop sidebar and mobile bottom navigation, light/dark/system themes, tabular monetary figures (preserving paise/cents), skip links, `⌘K` / `Ctrl+K` combobox search, keyboard-accessible table sorting, route focus management, and amount-hiding privacy toggle.
- **Balance & Transfer Integrity**: Account balances update atomically with transaction creation, updates, and deletions. Transfers debit the source and credit the destination without inflating income or expense totals; accounts with transactions require reassignment before deletion.
- **Route-Level Code Splitting**: All 14 route pages are lazy-loaded via `React.lazy` + `Suspense`, alongside Rollup manual chunks for `vendor`, `charts` (Recharts), and `dates` (`date-fns`), keeping initial JS under 120 kB gzip.
- **Optional Cloud & AI Boundary**: Supports optional email/password sign-in, compare-and-swap cloud snapshots (with optional AES-256-GCM passphrase encryption), AI intent interpretation, and PDF statement extraction through a hardened Cloudflare Worker (`src/worker.js`) backed by Supabase and OpenAI (`store: false`, strict JSON Schema).
- **Android Wrapper Ready**: Pre-configured with Capacitor 8 (`capacitor.config.json`, `android/`) for local-mode Android builds.

---

## Core Features

- **Overview (`/`)**: Bank & cash liquidity separate from net worth, month-filtered spending and income, 6-month interactive cash-flow chart, category spending breakdown, recent activity, upcoming bills/card due dates, and goal progress.
- **Activity (`/transactions`)**: Full transaction CRUD with search (merchant, category, notes, person tags), multi-field filters, column sorting, pagination, and inter-account transfers.
- **Accounts (`/accounts`)**: Assets vs. liabilities breakdown, credit-card statement metadata (credit limit, statement balance, minimum due, statement/due dates), and guarded deletion with transaction reassignment.
- **Plan (`/plan` & `/budgets`)**: Savings goals allocated against existing bank/cash accounts (preventing over-allocation), monthly category budgets with progress meters, and upcoming recurring commitments (edit, skip, remove).
- **Insights (`/analytics`)**: Period-selectable cash flow, monthly income/expense charts, category comparisons, savings-rate trends, and net-worth history.
- **Investments (`/investments`)**: Portfolio valuation summary, asset-class allocation donut, and holdings tracker.
- **Import Statement (`/imports/new`)**: Local CSV parser (quoted fields, signed or Debit/Credit columns, explicit DMY/MDY date order, duplicate detection, balance-preservation vs. apply modes, atomic commit, guarded undo) plus optional AI PDF extraction beta.
- **Assistant (`/assistant`)**: Private local question helper for spending totals, merchant/person/category lookups, reduction scenarios, and sourced literacy lessons—plus optional consented AI intent parsing.
- **Learn (`/learn`)**: Six short financial literacy lessons (budgeting, tax concepts, tax saving, mutual funds/SIPs, stocks, risk) with knowledge checks and completion tracking.
- **Settings & Cloud (`/settings`, `/login`)**: Multi-currency display (`INR ₹`, `USD $`, `EUR €`), theme preference, demo profile switcher (`Sagnik`, `Sourav`, `Ankita`), JSON backup export/import, demo reset, full erase, and optional cloud snapshot management.

---

## Getting Started

### Prerequisites

- **Node.js**: `v22.0.0` or higher (see [`.nvmrc`](.nvmrc) and `engines` in [`package.json`](package.json))
- **npm**: `v10.0.0` or higher

### Quickstart (Local Mode)

```bash
# Clone the repository
git clone https://github.com/aritraio/Folio.git
cd Folio

# Install dependencies
npm install

# Start the Vite development server
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

---

## Scripts & Quality Gates

```bash
npm run dev            # Start Vite dev server with HMR
npm run build          # Build production bundle to dist/
npm run preview        # Preview production build locally
npm test               # Run Vitest suite (15 files, 155 tests)
npm run test:coverage  # Run Vitest with V8 coverage thresholds
npm run test:watch     # Run Vitest in interactive watch mode
npm run typecheck      # Run TypeScript checkJs verification
npm run check:bundle   # Verify initial JS bundle budget (< 120 kB gz)
npm run lint           # Run ESLint across src/
npm run lint:fix       # Auto-fix ESLint issues
npm run format         # Check Prettier formatting across src/, docs/, and README.md
npm run format:write   # Apply Prettier formatting
npm run clean          # Remove dist/ and coverage/ build artifacts
```

### Optional Cloud & Mobile Scripts

```bash
npm run dev:cloud      # Build frontend & run V2 Cloudflare Worker locally (wrangler.v2.toml)
npm run deploy:v2      # Build & deploy V2 Worker + Assets (requires configured secrets)
npm run cap:sync       # Build & sync web assets into Android Capacitor project
npm run cap:open       # Open Android project in Android Studio
```

---

## Cloud & AI Setup (Optional)

Folio runs fully locally without any environment variables or external accounts. To enable cloud sign-in, remote workspace snapshots, AI intent parsing, and PDF extraction:

1. Provision a Supabase project and run [`server/schema.sql`](server/schema.sql) to create `folio_workspaces`, RLS policies, `folio_save_workspace`, and `folio_take_ai_quota`.
2. Copy [`.dev.vars.example`](.dev.vars.example) to `.dev.vars` and set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `OPENAI_API_KEY`, and `OPENAI_MODEL`.
3. Run `npm run dev:cloud` to test locally behind the Cloudflare Worker origin, or configure Wrangler secrets and deploy via `wrangler.v2.toml` (`npm run deploy:v2`).

See [`docs/v2/README.md`](docs/v2/README.md) for the full cloud security model, privacy boundaries, and deployment checklist.

---

## Repository Structure

```text
Folio/
├── .github/workflows/ci.yml      # GitHub Actions CI (Node 22: format, lint, test, build)
├── android/                      # Capacitor Android native wrapper
├── docs/                         # Engineering & architecture documentation
│   ├── archive/                  # Historical V1 audit notes
│   ├── v2/                       # V2 scope, cloud setup, and implementation plan
│   ├── architecture.md           # System architecture, routing, and data flow
│   ├── capacitor.md              # Android Capacitor setup & build guide
│   ├── data-models.md            # Storage envelope, schemas, and backup spec
│   ├── development-guide.md      # Local workflows, scripts, and conventions
│   ├── README.md                 # Documentation index
│   ├── roadmap.md                # Milestones and audit history
│   └── techstack.md              # Stack rationale and tooling boundaries
├── public/                       # Static assets & hosting headers (_headers, favicon.svg)
├── server/
│   └── schema.sql                # Supabase tables, RLS policies, and RPCs
├── src/
│   ├── __tests__/                # Vitest setup and page smoke tests
│   ├── components/
│   │   ├── accounts/             # Account cards and balance/statement modals
│   │   ├── analytics/            # Analytics summary and Recharts visualizations
│   │   ├── budgets/              # Budget cards, progress bars, and modals
│   │   ├── investments/          # Portfolio summary, allocation chart, holdings CRUD
│   │   ├── layout/               # AppLayout, ErrorBoundary, GlobalSearch, ScrollToTop
│   │   ├── transactions/         # Transaction filters, table, rows, and modal
│   │   ├── ui/                   # Reusable UI primitives and WorkspaceUI components
│   │   └── ThemeProvider.jsx     # Light / dark / system theme management
│   ├── constants/finance.js      # Shared categories, types, currencies, keys, events
│   ├── contexts/DataContext.jsx  # Reactive workspace store & cross-tab sync
│   ├── data/                     # Synthetic student demo profiles & literacy lessons
│   ├── pages/                    # 14 lazy-loaded route pages
│   ├── services/                 # storage, workspace, planning, statements, assistant, cloud
│   ├── utils/                    # calculations, financeV2, formatCurrency, dateUtils, hooks
│   ├── App.jsx                   # Route table with React.lazy + Suspense
│   ├── index.css                 # Tailwind CSS layers, design tokens, and V2 layout CSS
│   ├── main.jsx                  # Application entrypoint
│   └── worker.js                 # Cloudflare Worker API & asset router
├── .dev.vars.example             # Local Wrangler server secrets template
├── .editorconfig                 # Cross-editor formatting defaults
├── .env.example                  # Client environment variable template
├── .nvmrc                        # Pinned Node.js major version (22)
├── capacitor.config.json         # Capacitor app config (com.aritra.folio)
├── eslint.config.js              # ESLint flat configuration
├── improvement.md                # Active V2 engineering improvement backlog
├── jsconfig.json                 # Path alias config (@/* -> src/*)
├── package.json                  # Manifest, dependencies, and lifecycle scripts
├── tailwind.config.js            # Tailwind theme & animation configuration
├── vercel.json                   # Vercel SPA rewrites & security headers
├── vite.config.js                # Vite bundler, Rollup chunks, and Vitest config
├── wrangler.toml                 # Static Cloudflare Pages config
└── wrangler.v2.toml              # V2 Cloudflare Worker + Assets config
```

---

## Documentation

| Guide                                              | Description                                                                             |
| :------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| **[V2 Guide & Cloud Setup](docs/v2/README.md)**    | Delivered V2 scope, local/cloud isolation, AI privacy model, and Worker deployment.     |
| **[Architecture](docs/architecture.md)**           | System architecture, component hierarchy, reactive `DataContext`, and Worker boundary.  |
| **[Data Models & Storage](docs/data-models.md)**   | Workspace envelope (`folio_v2_workspace:local`), entity schemas, and backup validation. |
| **[Technology Stack](docs/techstack.md)**          | Rationale behind React 18, Vite 5, Tailwind CSS, Recharts, Vitest, and Capacitor.       |
| **[Development Guide](docs/development-guide.md)** | Prerequisites, npm scripts, testing conventions, and deployment workflows.              |
| **[Capacitor Android Guide](docs/capacitor.md)**   | Running and building Folio for Android via Capacitor.                                   |
| **[Improvement Backlog](improvement.md)**          | Verified V2 audit findings and prioritized engineering backlog.                         |

---

## License

This project is licensed under the [MIT License](LICENSE).
