# Folio Documentation Hub

Welcome to the engineering and architectural documentation for **Folio** (`v2.0.0`), a local-first personal finance workspace with optional Cloudflare Worker cloud backup and AI-assisted workflows.

---

## Documentation Index

| Document                                  | Description                                                                                               | Target Audience              |
| :---------------------------------------- | :-------------------------------------------------------------------------------------------------------- | :--------------------------- |
| [V2 Guide & Cloud Setup](v2/README.md)    | Delivered V2 scope, workspace isolation, Supabase/OpenAI setup, and privacy boundaries.                   | All Engineers & Operators    |
| [Architecture](architecture.md)           | High-level system architecture, route splitting, component hierarchy, `DataContext`, and Worker boundary. | All Engineers & Contributors |
| [Data Models & Storage](data-models.md)   | Workspace envelope (`folio_v2_workspace:local`), schema v4, atomic CRUD, and JSON backup specification.   | Feature & Data Engineers     |
| [Technology Stack](techstack.md)          | Rationale for React 18, Vite 5, Tailwind CSS, Recharts, Vitest, Wrangler, and Capacitor.                  | Architecture & DevOps        |
| [Development Guide](development-guide.md) | Local development setup (Node 22), npm scripts, testing conventions, and deployment.                      | Contributors & Maintainers   |
| [Capacitor Android Guide](capacitor.md)   | Native Android wrapper setup, live reload, and APK build instructions.                                    | Mobile Contributors          |
| [Roadmap & Audit](roadmap.md)             | Historical V1 milestones (Phases 0–16) and initial architectural scorecard.                               | Product & Contributors       |

---

## System Overview at a Glance

```text
┌──────────────────────────────────────────────────────────────────────┐
│                              Browser                                 │
│                                                                      │
│  React 18 + Vite SPA (Lazy Routes + Suspense)                        │
│    Pages -> Domain Components -> UI Primitives                       │
│                      │                                               │
│                      ▼                                               │
│    DataContext (Reactive Store + Cross-Tab Sync)                     │
│                      │                                               │
│                      ▼                                               │
│    Services (storage.js, planning.js, statements.js, assistant.js)   │
│                      │                                               │
│                      ▼                                               │
│    Workspace Envelope (workspace.js -> localStorage)                 │
└──────────────────────┬───────────────────────────────────────────────┘
                       │ Optional (Same-Origin /api/*)
                       ▼
┌──────────────────────────────────────────────────────────────────────┐
│         Cloudflare Worker (src/worker.js via wrangler.v2.toml)       │
│           ├── Supabase Auth + Postgres RLS + CAS RPC                 │
│           └── OpenAI Responses API (store: false, JSON Schema)       │
└──────────────────────────────────────────────────────────────────────┘
```

1. **Local-First by Default**: All financial records persist inside a single namespaced `localStorage` envelope (`folio_v2_workspace:local`) with staged/atomic commits. Cloud and AI features are strictly opt-in.
2. **Balance & Transfer Integrity**: Account balances update atomically with transaction creation, updates, and deletions. Transfers move funds between accounts without inflating income or expense totals.
3. **Calm, Accessible Workspace**: Crisp light/dark theming via CSS custom properties, tabular numeric typography, `⌘K` global search, keyboard-accessible modals, and mobile-first navigation.
