# CLAUDE.md — Trip Kitty

Context for Claude Code. Read this first. (No secrets in this file; real values live only in `.env` and Netlify.)

## What this is

Trip Kitty is Hamzah Siddiqui's expense-splitting app (a Splitwise alternative) for splitting trip costs with friends.

- Why: Splitwise's free tier limits how many expenses you can add.
- Real users: Hamzah's friends, on actual trips.
- Goal: it will be Hamzah's #1 pinned GitHub project while job hunting, so it must show
  senior-level engineering (Hamzah: Senior Software Engineer II, frontend, React/Next.js/TypeScript, 5+ yrs).

## Live / repo

- Live: https://trip-kitty-app.netlify.app (health: /api/health)
- Repo: github.com/mhamzahsiddiqui/trip-kitty (personal account; remote uses SSH alias
  `git@github-personal:mhamzahsiddiqui/trip-kitty.git` — do not change it to github.com)
- Local folder: ~/Documents/Projects/trip-kitty
- Git identity for this repo is set locally to Hamzah's GitHub noreply email (not his work email).

## Stack (current)

- Language: TypeScript 6 strict everywhere (+ noUncheckedIndexedAccess). Domain types in `shared/types.ts`.
  tsconfig split: `tsconfig.app.json` (src + shared, DOM) and `tsconfig.node.json` (server, shared, netlify, configs).
  Imports are extensionless (moduleResolution "bundler"); local API runs via tsx, Netlify bundles with esbuild.
- Frontend: React 18 + Vite 6 + react-router-dom 6 + TanStack Query 5, hand-written CSS (`src/styles.css`).
- Backend: Node.js + Express 4 (`server/app.ts`), deployed as ONE Netlify Function
  (`netlify/functions/api.ts`, wrapped with serverless-http). `/api/*` is rewritten to the function.
  Request bodies are treated as `unknown` and narrowed/validated at the boundary (no casts).
- Database: MongoDB Atlas (free M0, Cluster0). Collections: `trips`, `entries`.
- Email: Resend (invites + payment reminders). Optional: without `RESEND_API_KEY` the auto-email button is hidden.
- Shared maths: `shared/money.ts` (used by both client and server; server recomputes shares itself).
- Tests: Vitest 5 (decided over Jest) with two projects: `node` (shared/, server/) and `dom` (src/, jsdom +
  React Testing Library + jest-dom). Setup file: `src/test/setup.ts`.
- Quality: ESLint 10 flat config (typescript-eslint strictTypeChecked + stylisticTypeChecked, react-hooks incl.
  React Compiler rules, react-refresh), Prettier (single quotes, printWidth 160; styles.css ignored for now),
  Husky pre-commit (lint-staged) + commit-msg (commitlint, conventional), GitHub Actions CI (`.github/workflows/ci.yml`).

## Key decisions already made (don't revisit without asking)

- React frontend + Node.js backend, deployed on Netlify.
- No accounts: each trip has a secret share key (24 random chars) in its URL `/t/:key`;
  anyone with the link can view and edit. Recent trips + "which one is you" are stored in localStorage per device.
- Resend for emails. Default sender `onboarding@resend.dev` only delivers to the Resend account owner
  until a domain is verified.
- Money is stored as integer paise (smallest unit). Never floats.
- Settle-up: greedy — sort debtors and creditors largest first, pay down both lists in order (`settlePlan` in
  shared/money.ts). At most n−1 transfers; not always the true minimum (that problem is NP-hard). Explained in the
  README with a counterexample; never claim "fewest payments" in the UI or docs.
- Split types: equal, exact, percent, shares. Remainder paise go to largest fractional remainders.

## Project layout

```
index.html, vite.config.ts     Vite (dev server 8673, strictPort; proxies /api → :8787) + Vitest projects
src/main.tsx                   Router: "/" Home, "/t/:tripKey" Trip
src/api.ts                     Typed fetch client for /api; ApiError (has .status); errorMessage()
src/pages/Home.tsx             Recent trips (localStorage), new trip, delete trip (bin icon on cards)
src/pages/Trip.tsx             Orchestration only: tabs, sheet state (discriminated union), write actions
src/hooks/useTrip.ts           useQuery + 20s polling; view = server data + pending changes; derived totals/plan
src/hooks/useTripChanges.ts    useMutation for optimistic edits (one at a time per trip via scope); tracks failed ones for 30 min
src/lib/changes.ts             TripChange as data: applyChange (pure), sendChange, unresolved, isUnsaved. Never snapshot/rollback
                               the query cache: pending changes are overlaid, so failures need no undo code
src/lib/query.ts               QueryClient defaults (networkMode 'always', 2 retries unless 4xx) and query keys (contain secret
                               trip keys: memory only, think before persisting in Phase 4)
src/test/render.tsx            renderApp(): providers + fresh QueryClient without retries
src/hooks/useMe.ts             "Which one is you" per trip, persisted per device
src/hooks/useStanding.ts       Home page balances: cached amounts first, then POST /balances (useQuery)
src/components/StandingSection.tsx  Home page "You get back / You owe", grouped by person
src/components/trip/*          MeBar, TripSummary, ExpensesTab, BalancesTab, PeopleTab
src/components/*               Sheet, ExpenseSheet (+ .test.tsx), PaymentSheet, MemberSheet, NewTripSheet,
                               TripSettingsSheet, MessageSheet + SendOptions (auto-email, wa.me, sms:, mailto:),
                               DeleteTripSheet, ConfirmButton, Toast (+ toast-context.ts for useToast), Layout
src/lib/messages.ts, trip.ts   Pure helpers: invite/reminder/summary text; groupByDate, involvedMemberIds (tested)
src/lib/standing.ts            Combines trip balances per person (tested). Matches by full name; differing phone/email or an
                               ambiguous namesake stays separate; currencies are never added together
src/lib/local.ts, util.ts      localStorage helpers; date/format helpers
shared/types.ts                Trip, Member, Entry (Expense | Payment), Split, Transfer, inputs
shared/money.ts (+ .test.ts)   fmt, parseMoney, splitAmount, computeShares, balances, settlePlan, waNumber
shared/money.property.test.ts  fast-check properties for settle-up and splits (fc.assert is async in v5: always await)
server/app.ts                  All routes, validation, email rate limits, describeDbError() (exported, tested)
server/db.ts                   Mongo client cached across invocations; TripDoc/EntryDoc; falls back to file DB locally
server/devdb.ts                In-memory/JSON-file Mongo stand-in (local dev without MONGODB_URI, and tests)
server/email.ts                Resend send + HTML template; appUrl() from APP_URL or Netlify's URL
server/local.ts                Runs API on :8787
server/api.test.ts             API smoke test (uses devdb, no Mongo needed)
netlify.toml                   build, NODE_VERSION=22, SECRETS_SCAN_OMIT_KEYS, redirects
```

## API (all under /api; :key = trip share key)

GET /health (pings DB; 503 with reason if DB fails) · POST /balances {trips: [{key, me}]} (max 30; keys in the body
so they stay out of logs; deleted trips are omitted) · POST /trips · GET/PATCH/DELETE /trips/:key ·
POST/PATCH/DELETE /trips/:key/members[/:id] (can't delete someone with expenses; min 2 people) ·
POST/PUT/DELETE /trips/:key/entries[/:id] (kind "expense" | "payment"; amounts in paise) ·
POST /trips/:key/email {type: invite|remind, memberId, fromMemberId} (cooldowns: invite 10 min,
remind 1 h per person; 25 emails/trip/day).
Entry IDs: the app sends `id` with POST entries (12-40 chars of A-Za-z0-9_-); the same id again updates that entry (200, not 201),
and an id from another trip is a 409. Without `id` the server makes one. Phase 4's offline queue relies on this.

## Commands

```
npm install
npm run dev     # web http://localhost:8673, API :8787. Without MONGODB_URI → data in .data/dev-db.json
npm test             # vitest run (62 tests: maths + properties, API, ExpenseSheet, Home balances, background saving on Trip, helpers)
npm run test:watch   # vitest
npm run coverage     # vitest run --coverage
npm run lint         # eslint .
npm run typecheck    # tsc -b
npm run format       # prettier --write .   (format:check for CI)
npm run build        # tsc -b && vite build → dist/  (Netlify runs this, so type errors fail deploys)
```

## Environment

`.env` (gitignored) / Netlify env vars: `MONGODB_URI` (required in prod), `MONGODB_DB` (optional, default
`tripkitty`), `RESEND_API_KEY` (optional, currently empty), `EMAIL_FROM`, `APP_URL`.
`.env` and `.data/` are gitignored — never commit them.

## Current status (as of 2026-12-17)

- Netlify deploy works (frontend + function respond).
- RESOLVED 2026-12-08: prod DB connection. /api/health returned 503 with the generic "Can't connect" message
  (Atlas Network Access / Netlify MONGODB_URI). Fixed in Atlas + Netlify settings; /api/health is 200 and a trip
  was created on production. /health now names the IP-rejection case and logs the raw error to function logs (PR #1).
- Phase 1 (PR #2, 2026-12-08) and Phase 2 (PR #3, 2026-12-17) merged and live.
- Home page balances merged and live (PR #4, 2026-12-17).
- Phase 3 is on branch `feat/optimistic-ui`, awaiting PR.
- Atlas DB password rotated (2026-12-08).
- Resend not configured yet (no key, no verified domain).

## Gotchas learned

- Netlify secrets scanning fails the build if any env var's VALUE appears in repo files/build output
  (e.g. MONGODB_DB=tripkitty appears in code). Non-secret keys are listed in SECRETS_SCAN_OMIT_KEYS in netlify.toml.
- Atlas "Network Access" must include 0.0.0.0/0 (Netlify has no fixed IPs), status must be Active.
- Free Atlas clusters can pause when idle → "Resume" in Atlas.
- Netlify env var changes need a new deploy (Deploys → Trigger deploy).

## Roadmap (agreed order) — portfolio goals

0. ✅ git + GitHub + first deploy. ✅ Production DB connection fixed. ⏳ Test a real trip on a phone; tag v0.1.0.
1. ✅ Tooling (merged 2026-12-08, PR #2):
   - TypeScript strict (frontend, server, shared) with shared types (Trip, Member, Entry, Split).
   - ESLint + Prettier; Husky + commitlint (conventional commits).
   - Test runner: Vitest (decided 2026-12-08).
   - React Testing Library tests (start with ExpenseSheet).
   - Split Trip into `useTrip` hook + tab components.
   - GitHub Actions CI on every PR: lint, type-check, tests, build. CI badge in README.
2. ✅ (merged 2026-12-17, PR #3) Settle-up hardening: property-based tests (fast-check) — payments clear all balances, ≤ n−1 transfers,
   no self-payments, integer paise. Document greedy vs optimal with a counterexample.
   ✅ (merged 2026-12-17, PR #4) Home page "you get back / you owe", grouped by person with one row per trip
   (Hamzah chose this layout on 2026-12-17).
3. ✅ (branch `feat/optimistic-ui`, awaiting PR) Optimistic UI with TanStack Query. Instant: entries, a person's details, trip
   name/currency. Waits for the server: create/delete trip, add/remove person, emails. Client-made entry IDs and the
   idempotent upsert were brought forward from Phase 4.
4. PWA + offline (vite-plugin-pwa app-shell cache, persisted query cache in IndexedDB, offline mutation queue,
   last-write-wins on updatedAt; client-generated IDs and idempotent upserts are already done).
5. Cypress E2E for create trip → add expense → settle up; run in CI.
6. Performance: Lighthouse CI with budgets (LCP/CLS/INP), self-host fonts (currently Google Fonts), route
   code-splitting, mobile polish. Record before/after numbers in README.
7. README rewrite: one-line pitch + why, live demo link (use a nightly-reset public demo trip so strangers
   don't edit real trips), screenshots/GIF, tech stack, "Key decisions" (link sharing vs accounts, Resend,
   settle-up algorithm, offline sync), run + test instructions.
8. Optional: AI receipt scanning via a serverless function (vision model), key server-side, rate-limited,
   user confirms items before saving.

## Working conventions

- Conventional commits, one logical change per commit; feature branch per phase; Hamzah pushes and opens PRs.
- No secrets in code or commits; keep `.env.example` current.
- Keep folder structure clear; mobile-first (most people open it on a phone from a shared link).
- Design: teal accent, marigold "stamp", train-ticket trip cards, Bricolage Grotesque / Figtree / IBM Plex Mono,
  light + dark themes via CSS tokens. Keep this look.
