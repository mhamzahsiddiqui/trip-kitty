# Trip Kitty

[![CI](https://github.com/mhamzahsiddiqui/trip-kitty/actions/workflows/ci.yml/badge.svg)](https://github.com/mhamzahsiddiqui/trip-kitty/actions/workflows/ci.yml)

Split trip expenses with friends. There's no limit on how many expenses you can add, and friends don't need an account: each trip has its own secret link.

- **Language:** TypeScript (strict) everywhere, with domain types shared between the app and the API (`shared/types.ts`)
- **Frontend:** React 18 + Vite (`src/`)
- **Backend:** Node.js + Express (`server/`), deployed as a Netlify Function (`netlify/functions/api.ts`)
- **Database:** MongoDB Atlas, free M0 cluster
- **Email:** Resend, free tier, for invites and payment reminders
- **Quality:** Vitest + React Testing Library, fast-check property tests, ESLint (typescript-eslint strict, type-checked) + Prettier, Husky + commitlint (Conventional Commits), GitHub Actions CI on every PR
- **Shared maths:** `shared/money.ts` holds the split, balance and settle-up logic. The browser and the server both use it, and the server always recalculates shares itself.

## Features

- Trips with people. Each person can have a mobile number and email (both optional).
- Expenses split equally, by exact amounts, by percentages or by shares.
- Balances, and a short settle-up plan: at most n−1 payments for n people ([how it works](#how-settle-up-works)).
- What you owe and get back across all your trips on the home page, grouped by person. People are matched by full name, and kept apart when their phone or email differs.
- **Mark as paid** to record settle-up payments.
- **Invite** and **Remind** buttons:
  - An automatic email through Resend, with limits so your free quota isn't burned: one invite per person every 10 minutes, one reminder per person per hour, and 25 emails per trip per day.
  - WhatsApp, SMS and email-app links with the message filled in. These are free, and you tap send.
- "Which one is you?" picker, stored on each device, so you see "You owe ₹X" at a glance.
- Changes to expenses, payments and details show instantly and are saved in the background. If a save fails it is undone, and **Try again** brings back what you typed ([how it works](#how-instant-saving-works)).
- The page refreshes every 20 seconds so everyone sees each other's changes.

## Project layout

```
trip-kitty/
├─ index.html, vite.config.ts      Vite + React setup (also configures Vitest)
├─ src/
│  ├─ pages/                       Home and Trip routes
│  ├─ hooks/                       useTrip (fetch + polling), useMe
│  ├─ components/                  Sheets (forms), trip/ tab sections, shared UI
│  └─ lib/                         Message text, grouping, localStorage, formatting
├─ shared/types.ts                 Domain types used by the app and the API
├─ shared/money.ts                 Split + settle-up maths (with tests)
├─ server/app.ts                   Express API (all routes)
├─ server/db.ts                    MongoDB connection (reused across invocations)
├─ server/email.ts                 Resend emails
├─ server/local.ts                 Runs the API locally on :8787
├─ netlify/functions/api.ts        Express wrapped for Netlify Functions
├─ .github/workflows/ci.yml        Lint, format, type-check, test, build on every PR
└─ netlify.toml                    Build settings + /api and SPA redirects
```

## How settle-up works

Each person's balance is what they paid minus their share. To settle up, the people who owe and the people who are owed are each sorted from largest to smallest. The first person who owes pays the first person who is owed as much as possible, and whoever reaches zero makes way for the next in their list, until everyone is at zero. Every payment settles at least one person completely and the last one settles two, so **n people never need more than n−1 payments**.

That isn't always the fewest possible. For example, A, B and C are owed ₹600, ₹400 and ₹300, while D owes ₹700 and E owes ₹600:

|                 | Payments                               | Count |
| --------------- | -------------------------------------- | ----- |
| Trip Kitty      | D→A ₹600, D→B ₹100, E→B ₹300, E→C ₹300 | 4     |
| Fewest possible | E→A ₹600, D→B ₹400, D→C ₹300           | 3     |

The shorter plan exists because E owes exactly what A is owed. Finding such matches in general is NP-hard: it means searching for groups of people whose balances cancel out. The greedy method is simple and fast, and for a group of friends the occasional extra payment is a fair price.

Property-based tests ([`shared/money.property.test.ts`](shared/money.property.test.ts)) check these rules against randomly generated trips: the plan clears every balance exactly, stays within n−1 payments, never asks anyone to pay themselves, and only uses whole paise.

## How instant saving works

The trip page never edits its copy of the server's data while a save is under way. What you see is the last data from the server **plus** the changes still being saved, applied in order ([`src/lib/changes.ts`](src/lib/changes.ts)). That makes the awkward cases simple:

- **A save fails:** that change stops being applied, so there is no saved "before" state to restore, and other changes made around the same time aren't affected.
- **A refresh arrives during a save:** the pending change is applied on top of the new data, so it is neither lost nor shown twice.
- **Two quick edits:** saves for a trip are sent one at a time, in order.
- **A save works but its reply is lost:** the app chooses each expense's ID, so trying again updates the same expense instead of adding a second one.

Loading, polling and retries are handled by TanStack Query. Creating or deleting a trip, and adding or removing a person, still wait for the server.

## 1. Set up MongoDB Atlas (free)

1. Sign up at <https://www.mongodb.com/cloud/atlas/register>.
2. Create a cluster and pick the **free (M0)** tier. Choose the AWS Mumbai region (ap-south-1) for lower latency in India.
3. Under **Database Access**, add a database user with a password.
4. Under **Network Access**, add `0.0.0.0/0`. Netlify Functions don't have fixed IP addresses, so this is needed. Access is still protected by the user and password.
5. Click **Connect → Drivers** and copy the connection string. Replace `<password>` with your user's password.

## 2. Set up Resend (free)

1. Sign up at <https://resend.com> and create an **API key**.
2. Until you verify a domain, Resend only delivers to **your own** sign-up email, using the sender `onboarding@resend.dev`. That's fine for testing.
3. To email your friends, go to **Domains** in Resend, add a domain you own and add the DNS records it shows. Then set `EMAIL_FROM` to something like `Trip Kitty <hello@yourdomain.com>`.

If you skip Resend, the app still works. The automatic email button is hidden, and WhatsApp, SMS and copy still work.

## 3. Run locally

```bash
npm install
npm run dev               # open http://localhost:8673  (API runs on :8787 behind it)
npm test                  # maths, API and component tests (no database needed)
npm run test:watch        # tests in watch mode
npm run coverage          # tests with a coverage report
npm run lint              # ESLint
npm run typecheck         # tsc -b (app + node projects)
npm run format            # Prettier
```

No setup is needed to try it locally. Without `MONGODB_URI`, trips are saved to `.data/dev-db.json`.
When you're ready for the real database and emails: `cp .env.example .env`, fill in `MONGODB_URI` and `RESEND_API_KEY`, and restart `npm run dev`.

## 4. Deploy to Netlify

1. Push this folder to a GitHub repo.
2. In Netlify, choose **Add new site → Import from Git** and pick the repo. The build settings are read from `netlify.toml`.
3. Under **Site configuration → Environment variables**, add:
   - `MONGODB_URI`
   - `MONGODB_DB` (optional, defaults to `tripkitty`)
   - `RESEND_API_KEY`
   - `EMAIL_FROM`
   - `APP_URL` (optional; Netlify's own site URL is used if it's not set)
4. Deploy. The API is served at `https://<your-site>.netlify.app/api/health`.

You can also deploy from the terminal: `npm i -g netlify-cli`, then `netlify login`, `netlify init` and `netlify deploy --prod`.

## API

All routes are under `/api`. `:key` is the trip's secret link key.

| Method                | Path                        | What it does                                                                                  |
| --------------------- | --------------------------- | --------------------------------------------------------------------------------------------- |
| GET                   | `/health`                   | Status, and whether email is configured                                                       |
| POST                  | `/trips`                    | Create a trip `{ name, currency, members:[{name, phone, email}] }`                            |
| GET                   | `/trips/:key`               | Get a trip with all its expenses and payments                                                 |
| PATCH                 | `/trips/:key`               | Rename the trip or change its currency                                                        |
| DELETE                | `/trips/:key`               | Delete the trip and all its entries                                                           |
| POST / PATCH / DELETE | `/trips/:key/members[/:id]` | Add, edit or remove a person (only if they have no expenses)                                  |
| POST / PUT / DELETE   | `/trips/:key/entries[/:id]` | Expenses (`kind: "expense"`) and payments (`kind: "payment"`). Amounts are integers in paise. |
| POST                  | `/trips/:key/email`         | `{ type: "invite" \| "remind", memberId, fromMemberId }` sends an email through Resend        |

## Security note

Anyone with a trip link can view and edit that trip. The key is 24 random characters, so it can't be guessed, but treat the link like a group password and share it only with the people on the trip.
