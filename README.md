# MDK OS

Private operations app for the MDK freelance practice: time tracking, the monthly close and copy-ready invoice kits for Lexware Office. One Next.js application with its own Postgres database, in German and English.

The plan in [`docs/mdk-os-plan.md`](docs/mdk-os-plan.md) is the source of truth for what the app does and in which phase.

## Stack

| Part             | Choice                                                                 |
| ---------------- | ---------------------------------------------------------------------- |
| App              | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS v4  |
| Languages        | next-intl, German (default) and English, localized paths (`/de/zeiten`, `/en/time`) |
| Database         | Postgres 16, Drizzle ORM, migrations with drizzle-kit                   |
| Login            | Better Auth: email and password plus TOTP, one account, sessions in Postgres |
| Tests            | Vitest against a real Postgres, Playwright smoke test                   |

## Local development

Requirements: Node 22 (see `.nvmrc`), pnpm 10, Docker.

```bash
docker compose up -d
```

```bash
cp .env.example .env
```

Set `BETTER_AUTH_SECRET` in `.env` (`openssl rand -base64 32`). The other defaults match the Docker database.

```bash
pnpm install
```

```bash
pnpm db:migrate
```

Optionally create the existing clients and projects (4motionsports, Kürschners, MDK intern):

```bash
pnpm db:seed
```

```bash
pnpm dev
```

Open http://localhost:3000. The first visit leads to the setup page: create the account, then set up two-factor login with an authenticator app. Sign-up closes once the account exists.

Docker creates three databases: `mdk_os` for development, `mdk_os_test` for Vitest and `mdk_os_e2e` for Playwright. The test runs reset their database, and they refuse any database whose name does not end in `_test` or `_e2e`.

## Scripts

| Script             | What it does                                                         |
| ------------------ | -------------------------------------------------------------------- |
| `pnpm dev`         | Development server on port 3000                                      |
| `pnpm build`       | Production build                                                     |
| `pnpm start`       | Production server (`PORT`, default 3000)                             |
| `pnpm lint`        | ESLint                                                               |
| `pnpm typecheck`   | Generates Next.js route types, then `tsc --noEmit`                  |
| `pnpm test`        | Vitest; resets and migrates `TEST_DATABASE_URL` first                |
| `pnpm e2e`         | Playwright smoke test against the production build on port 3200      |
| `pnpm db:generate` | Creates a migration in `drizzle/` from the schema files              |
| `pnpm db:migrate`  | Applies pending migrations to `DATABASE_URL` (or `DATABASE_URL_UNPOOLED` when set) |
| `pnpm db:seed`     | Creates the seed clients, contacts and projects in `DATABASE_URL`; skips what exists, so it can run again |
| `pnpm db:studio`   | Drizzle Studio for `DATABASE_URL`                                    |

The smoke test runs the production build, so build first:

```bash
pnpm build && pnpm e2e
```

On a new machine, Playwright needs its browser once:

```bash
pnpm exec playwright install chromium
```

## Environment variables

| Variable             | Required          | Purpose                                                                 |
| -------------------- | ----------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`       | yes               | Postgres connection string                                              |
| `DATABASE_URL_UNPOOLED` | no             | Direct connection for migrations when `DATABASE_URL` goes through a pooler |
| `BETTER_AUTH_SECRET` | yes               | At least 32 characters; signs sessions and encrypts the TOTP secret     |
| `BETTER_AUTH_URL`    | yes               | Public URL of the app, e.g. `https://app.marcelkueck.dev`               |
| `SETUP_TOKEN`        | until setup       | Asked for on the setup page in production; remove it afterwards         |
| `CRON_SECRET`        | for cron          | Bearer token for `/api/cron/morning` and `/api/cron/evening`            |
| `AUTH_IP_HEADER`     | no                | Header with the client IP for login rate limits (Vercel: `x-real-ip`)   |
| `ANTHROPIC_API_KEY`  | for AI texts      | Claude API key for the invoice descriptions                             |
| `AI_MODEL`           | for AI texts      | Claude model ID; the model field on the settings page overrides it      |
| `DATABASE_POOL_MAX`  | no                | Connections per server process, default 5                              |
| `TEST_DATABASE_URL`  | tests             | Database for Vitest, name ends in `_test`                               |
| `E2E_DATABASE_URL`   | tests             | Database for Playwright, name ends in `_e2e`                            |

Keys stay in environment variables, never in the database. The settings page shows only whether each is set. Email and Lexware arrive with phases 3 and 4.

## Time tracking

- **Timer**: the bar at the top of every page. Enter starts it, the description, project and billable flag can change while it runs. On a phone, the round button in the bottom navigation starts and stops it.
- **Keyboard**: `S` starts or stops the timer, `N` opens "Zeit nachtragen", `/` jumps to the description. They do nothing while you type in a field or a dialog is open.
- **Editing**: every value in the list is edited in place and saved on Enter or when the field loses focus; Escape discards. Times take `9:30`, `930` or `21:15`, durations `1:30`, `1,5` or `90m`.
- **Dates**: type `9.12.`, `9.12.26` or `0912`, or pick from the calendar. Its weeks start on Monday (setting `timer.weekStartsOn`), whatever language the browser has. In the calendar, arrow keys move by a day or a week, Page Up and Page Down by a month; in the field, arrow up and down step a day and Alt+arrow down opens the calendar.
- **CSV export**: "CSV-Export" on the Zeiten page downloads the entries of the current filter. German exports use `;` and decimal commas for Excel, English ones `,` and decimal points; both are UTF-8 with a byte order mark.
- **Moving from Clockify**: in Clockify, open Reports → Detailed, choose the whole period and export as CSV. Then use "Clockify-Import" on the Zeiten page: it matches clients and projects by name, offers to create the missing ones, and skips entries that already exist, so importing the same file twice is safe.

## Month-end

- **Month page**: "Monat" lists the months; `/de/monat/2026-12` shows the hours summary, the checks and one invoice kit per client with billable hours. A project row opens its entries.
- **Hours**: "Erfasst" is the exact sum, "Abgerechnet" applies the client's rounding rule once per project and month. Net, VAT and gross per client are computed the way Lexware computes them: each line rounded, VAT on the sum per rate.
- **Checks**: a running timer, entries without project or description, overlaps and projects without a rate. Each links to its fix.
- **Invoice kit**: the bricks follow the Lexware Office invoice form. Every value has its own copy button and a check mark once copied; the progress stays on the device until reset. Numbers copy the way Lexware expects (`21`, `80,00`). The control box shows the totals Lexware must display: if they differ, something was pasted wrong. "Alles als Text kopieren" is the fallback.
- **Editing**: every text is edited in place (Ctrl+Enter saves, Escape discards). An edited brick is locked, so "Neu erzeugen" and the AI leave it alone until the edit is taken back. The language switch per kit starts from the client's invoice language.
- **AI descriptions**: with `ANTHROPIC_API_KEY` and a model, each position's description is written from the month's entries, weighted by time, with the project's scope note and last month's text as style reference. It never mentions hours, amounts or anything not in the entries. Without AI, or when a call fails, the description is the project's scope note and "Mit KI schreiben" tries again. Requests opt into the API's server-side fallback: a request the model declines on policy grounds is retried on a fallback model in the same call.
- **Invoiced**: create the invoice in Lexware, enter its number (for example `RE0006`) and mark the kit as invoiced. The client's entries of that month become billed and locked, the kit is frozen, and new or moved entries in that client-month are refused. "Abrechnung aufheben" undoes it, for a cancelled invoice, and is logged.
- **Stale**: entries changed after the kit was created mark it as stale. Hours and amounts follow the entries on their own; "Neu erzeugen" rewrites the AI descriptions.
- **Texts**: Einstellungen → Rechnungstexte edits the fixed texts per language, with overrides per client or project. Placeholders: `{monat}`, `{jahr}`, `{zeitraum_von}`, `{zeitraum_bis}`, `{faellig_am}`, `{zahlungsziel}`, `{anrede}`, `{rechnungsnummer}`, `{projekt}` and, in the position description, `{schwerpunkte}` for the AI text. The editor shows which placeholders each text takes.

## Deployment

The app is a standard Node server with no platform-specific code, so Vercel and a small VPS work the same way.

1. Create a Postgres 16 database, ideally in an EU region.
2. Set the environment variables above. The server refuses to start without `DATABASE_URL`, `BETTER_AUTH_URL` and a 32-character `BETTER_AUTH_SECRET`.
3. Build with `pnpm install --frozen-lockfile && pnpm build`.
4. Apply migrations with `pnpm db:migrate` before the new version starts. `pnpm build` alone does not run them.
5. Start with `pnpm start`. `GET /api/health` answers 200 once the database is reachable.
6. Open `/de/einrichten`, enter `SETUP_TOKEN`, create the account and set up two-factor login. Then remove `SETUP_TOKEN`.
   Optionally run `pnpm db:seed` once with the production `DATABASE_URL` to create the existing clients and projects.
7. Schedule the two cron routes, each once a day, with `Authorization: Bearer <CRON_SECRET>`:

```bash
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://app.marcelkueck.dev/api/cron/morning
```

### On Vercel

`vercel.json` runs the functions in Frankfurt (`fra1`) and builds with `pnpm db:migrate && pnpm build`, so every production deployment applies its migrations before it goes live (steps 3 and 4). Preview deployments skip the migrations, so an unmerged branch never changes the production schema.

- Database: Neon from the project's Storage tab, region Frankfurt, connected to Production. The integration adds `DATABASE_URL`; when it also adds `DATABASE_URL_UNPOOLED`, migrations use that direct connection.
- Set `AUTH_IP_HEADER=x-real-ip` with the other variables. A changed variable takes effect with the next deployment.
- Open the app on its own domain: login works only on the address in `BETTER_AUTH_URL`, not on the `.vercel.app` one.
- Cron Jobs send the header automatically when the variable is named `CRON_SECRET`. Two entries under `crons` in `vercel.json` (paths `/api/cron/morning` and `/api/cron/evening`) schedule them; Vercel Cron times are in UTC.

## Project structure

```
src/
  app/[locale]/(auth)/   login, setup and two-factor pages
  app/[locale]/(app)/    the logged-in app: one folder per module
  app/api/               Better Auth, cron routes, health check
  modules/<module>/      schema.ts, service.ts, actions.ts, components/, tests
  lib/                   shared pieces: auth, audit log, settings, text templates, module registry
  i18n/, messages/       routing and translations
  components/            UI kit (ui/) and the app shell (shell/)
drizzle/                 SQL migrations
tests/                   Vitest setup and helpers
e2e/                     Playwright smoke test
```

Business rules live in each module's `service.ts` as plain functions that take a context (database, actor, clock) and typed input. Pages and server actions only call them. Every change writes an `audit_log` row in the same transaction.

### Adding a module

1. Create `src/modules/<module>/` with `schema.ts`, `service.ts`, `actions.ts`, `components/` and tests. drizzle-kit picks up the schema automatically.
2. Run `pnpm db:generate` and commit the migration.
3. Add the pages under `src/app/[locale]/(app)/<module>/`.
4. Register the module in `src/lib/modules.ts` (icon, path, localized paths, feature flag) and add its `nav` label to both message files. The sidebar and the mobile navigation are built from that list.
