# Development & Contribution Guide

> Guide for running, developing, testing, and deploying the Folio codebase.

---

## 1. Prerequisites

- **Node.js**: `v22.0.0` or higher (see [`.nvmrc`](../.nvmrc) and `package.json` `engines`)
- **npm**: `v10.0.0` or higher
- **OS**: macOS, Linux, or Windows (WSL2 recommended)

---

## 2. Setup & Installation

```bash
git clone https://github.com/aritraio/Folio.git
cd Folio
npm install
```

---

## 3. Available Scripts

| Script                 | Command                                                      | Purpose                                                    |
| :--------------------- | :----------------------------------------------------------- | :--------------------------------------------------------- |
| `npm run dev`          | `vite`                                                       | Start local Vite dev server at `http://localhost:5173`.    |
| `npm run build`        | `vite build`                                                 | Build production bundle with lazy route chunks to `dist/`. |
| `npm run preview`      | `vite preview`                                               | Serve production build locally.                            |
| `npm test`             | `vitest run`                                                 | Run all Vitest suites in JSDOM.                            |
| `npm run test:watch`   | `vitest`                                                     | Run Vitest in interactive watch mode.                      |
| `npm run lint`         | `eslint src`                                                 | Run ESLint flat config checks across `src/`.               |
| `npm run lint:fix`     | `eslint src --fix`                                           | Auto-fix mechanical lint issues.                           |
| `npm run format`       | `prettier --check src docs README.md`                        | Check Prettier formatting across source and documentation. |
| `npm run format:write` | `prettier --write src docs README.md`                        | Format source files and markdown docs.                     |
| `npm run clean`        | `rm -rf dist coverage`                                       | Clean build and coverage artifacts.                        |
| `npm run dev:cloud`    | `npm run build && wrangler dev --config wrangler.v2.toml`    | Run V2 Cloudflare Worker locally.                          |
| `npm run deploy:v2`    | `npm run build && wrangler deploy --config wrangler.v2.toml` | Deploy V2 Worker + Assets.                                 |
| `npm run cap:sync`     | `npm run build && npx cap sync android`                      | Sync web build into Capacitor Android project.             |

---

## 4. Testing Conventions

- **Location**: Unit tests sit adjacent to source modules (`*.test.js`), with shared JSDOM setup and page smoke tests in `src/__tests__/`.
- **Test Suites**:
  - `src/__tests__/pages.test.jsx`: Renders all 14 pages across all 3 demo profiles.
  - `src/services/storage.test.js`: Atomic balance updates, transfers, guarded account deletion, backup validation.
  - `src/services/v2.test.js`: Envelope isolation, rollback on storage quota failure, CSV parsing, statement commit/undo, planning rules, assistant grounding.
  - `src/worker.test.js`: Worker origin checks, auth boundary, quota enforcement, structured AI intent, owner-scoped DB reads.
  - `src/data/seed.test.js`: Demo profile seed integrity and profile switching.
  - `src/utils/*.test.js`: Financial calculations, currency formatting, and date helpers.

---

## 5. Code Conventions

1. **Path Aliases**: Use `@/` for cross-folder imports inside `src/` (e.g., `@/components/ui/Button`, `@/services/storage`). Keep `src/worker.js` using relative imports (`./constants/finance.js`) for Wrangler compatibility.
2. **Shared Constants**: Import categories, event names, currencies, and storage keys from `@/constants/finance`. Never duplicate category arrays or raw event strings.
3. **Storage Abstraction**: Never access `window.localStorage` directly inside UI components; use `DataContext` (`useData()`) and `src/services/*`.
4. **Formatting & Linting**: Run `npm run format`, `npm run lint`, `npm test`, and `npm run build` before committing (enforced by `.github/workflows/ci.yml` on Node 22).

---

## 6. Deployment

- **Static Hosting (Vercel / Cloudflare Pages)**:
  - `vercel.json` handles SPA fallback rewrites, asset cache-control, and security headers.
  - `public/_headers` and `wrangler.toml` handle Cloudflare Pages static asset caching, security headers, and SPA routing (`not_found_handling = "single-page-application"`).
- **V2 Worker + Cloud Features**:
  - Configured via `wrangler.v2.toml` (`name = "folio-v2"`). Requires `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `OPENAI_API_KEY`, and `OPENAI_MODEL` secrets plus [`server/schema.sql`](../server/schema.sql). See [`docs/v2/README.md`](v2/README.md).
