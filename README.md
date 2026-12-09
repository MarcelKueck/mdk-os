# MDK OS

Private operations app for the MDK freelance practice: time tracking, the monthly close and invoice kits that go to Lexware Office as drafts or by copy and paste. One Next.js application with its own Postgres database, in German and English.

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
| `SMTP_HOST`          | for email         | SMTP server, e.g. `smtp.gmail.com` for Google Workspace                 |
| `SMTP_PORT`          | no                | Default 465 (TLS from the start); 587 and others must offer STARTTLS    |
| `SMTP_USER`          | for email         | SMTP login, e.g. the Workspace address                                  |
| `SMTP_PASSWORD`      | for email         | For Google Workspace an app password, not the account password          |
| `MAIL_FROM`          | no                | Sender, e.g. `MDK OS <office@example.com>`; default `SMTP_USER`         |
| `RESEND_API_KEY`     | instead of SMTP   | Resend HTTPS API for hosts that block SMTP; needs `MAIL_FROM` on a verified domain |
| `LEXWARE_API_KEY`    | for Lexware       | Lexware Office Public API key for invoice drafts and the client import  |
| `LEXWARE_API_URL`, `LEXWARE_APP_URL` | no | Other API and app hosts, used by the smoke test's mock; default `https://api.lexware.io` and `https://app.lexware.de` |
| `DATABASE_POOL_MAX`  | no                | Connections per server process, default 5                              |
| `TEST_DATABASE_URL`  | tests             | Database for Vitest, name ends in `_test`                               |
| `E2E_DATABASE_URL`   | tests             | Database for Playwright, name ends in `_e2e`                            |

Keys stay in environment variables, never in the database. The settings page shows only whether each is set. When both `SMTP_HOST` and `RESEND_API_KEY` are set, SMTP is used. Without `LEXWARE_API_KEY` the invoice kits work by copy and paste only.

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
- **Invoiced**: create the invoice in Lexware, enter its number (for example `RE0006`) and mark the kit as invoiced, or let the Lexware connection below take the number over. The client's entries of that month become billed and locked, the kit is frozen, and new or moved entries in that client-month are refused. "Abrechnung aufheben" undoes it, for a cancelled invoice, and is logged.
- **Stale**: entries changed after the kit was created mark it as stale. Hours and amounts follow the entries on their own; "Neu erzeugen" rewrites the AI descriptions.
- **Texts**: Einstellungen → Rechnungstexte edits the fixed texts per language, with overrides per client or project. Placeholders: `{monat}`, `{jahr}`, `{zeitraum_von}`, `{zeitraum_bis}`, `{faellig_am}`, `{zahlungsziel}`, `{anrede}`, `{rechnungsnummer}`, `{projekt}` and, in the position description, `{schwerpunkte}` for the AI text. The editor shows which placeholders each text takes.

## Lexware Office

With `LEXWARE_API_KEY` set, kits go to Lexware Office as invoice drafts and the invoice number and payment come back on their own. The app only ever creates drafts: finalising and sending stays in Lexware.

- **Connecting**: the Public API needs Lexware Office XL. In Lexware Office, open Erweiterungen → Weitere Apps → Public API (`https://app.lexware.de/addons/public-api`), create a key and copy it right away: Lexware shows it only once. With individual permissions instead of full access, the app needs to read contacts, read and create invoices, read payments and read the company profile. Set the key as `LEXWARE_API_KEY`. Einstellungen → Verbindungen → "Prüfen" asks Lexware for the company name and shows whether the key works. Requests keep to Lexware's limit of two per second and wait and retry when Lexware asks for a pause.
- **Key renewal**: Lexware deletes a key after at most 24 months. Before the date Lexware shows, copy the key there (the copy gets the same permissions) and replace `LEXWARE_API_KEY`. An expired key shows up as refused under "Prüfen" and in the status checks.
- **Linking clients**: a draft needs the client's Lexware contact. On the client page, "Aus Lexware übernehmen" searches Lexware by customer number (digits only) or by name (three letters or more) and takes over name, billing address, VAT ID and customer number. Fields that are empty in Lexware keep their value here. The client stays linked to the contact, and the change is logged.
- **Draft**: on a ready kit, "Entwurf in Lexware anlegen" creates the invoice with the kit's texts and values, the same ones the copy buttons give: one line per project with title, description, hours, unit and rate, the service period, payment terms, introduction, and the closing text with the project and tax notes. The kit then links to the draft. If Lexware's totals differ from the control box, the kit says so before you finalise. Reverse charge and third-country clients stay with copy and paste for now.
- **Number and payment**: finalise and send the invoice in Lexware. The next status check ("Status abrufen" on the kit, or the morning and evening cron runs) takes over the invoice number and marks the kit as invoiced, exactly like entering the number by hand. Payments come back the same way and show as "Bezahlt" on the kit and in the client's invoice list. A voided invoice shows a warning; "Abrechnung aufheben" releases the kit if the month needs a new invoice.
- **Deleted drafts**: a draft deleted in Lexware is unlinked at the next check, and a new one can be created. "Verknüpfung lösen" does the same by hand while the invoice is still a draft.

## Automation

- **Month-end job**: on the send day (setting, default the 1st) from 07:00 Europe/Berlin, the morning cron run closes the month just ended. It creates the missing invoice kits with their AI descriptions, sends the summary email and stores the summary as sent. After that the month is not touched again: entries changed later mark the kits as stale, and no second email goes out. If a run fails, for example because the mail server refused the login, the next mornings try again, up to six days after the send day; kits are never created twice.
- **Summary email**: to the recipient from the settings, in the interface language (the one last chosen with the DE/EN switch). Subject "Monatsabschluss November 2026: 21,00 h, 1.680,00 € netto"; the hours per client and project, totals, open checks and one button per client that opens its invoice kit. The month's entries are attached as CSV; the invoice texts can be added as plain text. Both are switches in the settings.
- **Test email**: Einstellungen → Monatsabschluss → "Testmail senden" sends last month's summary, marked as a test, without changing anything. The error toast shows the mail server's answer when delivery fails.
- **Forgotten timer**: a timer running longer than the setting (default 10 hours) gets a warning sign in the timer bar, and one email per timer from the morning or evening run.
- **Settings**: every setting from the plan is on the settings page, each change is logged. The connections card shows whether Claude (key and model), email and Lexware are set up.

## Backups

The database provider's point-in-time restore covers mistakes from the last days. On top, `.github/workflows/backup.yml` runs every Sunday at 03:17 UTC (or by hand under Actions → Backup → Run workflow): a `pg_dump` with the server's Postgres version, encrypted with AES-256 under a passphrase and kept as a workflow artifact for 90 days.

Repository secrets (Settings → Secrets and variables → Actions):

- `BACKUP_DATABASE_URL`: the direct (unpooled) production connection string. With Neon, the one without `-pooler` in the host name.
- `BACKUP_PASSPHRASE`: a long random passphrase, e.g. `openssl rand -base64 32`. Keep a copy in the password manager: without it the backups cannot be read.

The run fails with a clear message while a secret is missing. To restore, download the artifact from the run, then decrypt it and load it into an empty database:

```bash
gpg --decrypt --output mdk-os.dump mdk-os-2026-12-13.dump.gpg
```

```bash
pg_restore --no-owner --no-privileges --dbname "$RESTORE_DATABASE_URL" mdk-os.dump
```

## Deployment

The app is a standard Node server with no platform-specific code, so Vercel and a small VPS work the same way.

1. Create a Postgres 16 database, ideally in an EU region.
2. Set the environment variables above. The server refuses to start without `DATABASE_URL`, `BETTER_AUTH_URL` and a 32-character `BETTER_AUTH_SECRET`.
3. Build with `pnpm install --frozen-lockfile && pnpm build`.
4. Apply migrations with `pnpm db:migrate` before the new version starts. `pnpm build` alone does not run them.
5. Start with `pnpm start`. `GET /api/health` answers 200 once the database is reachable.
6. Open `/de/einrichten`, enter `SETUP_TOKEN`, create the account and set up two-factor login. Then remove `SETUP_TOKEN`.
   Optionally run `pnpm db:seed` once with the production `DATABASE_URL` to create the existing clients and projects.
7. Schedule the two cron routes with `Authorization: Bearer <CRON_SECRET>`: the morning route at 07:00 and the evening route at 20:00 Europe/Berlin. A scheduler in UTC calls each route twice, an hour apart, to cover summer and winter time; the jobs check the local time and skip what is already done.

```bash
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://app.marcelkueck.dev/api/cron/morning
```

### On Vercel

`vercel.json` runs the functions in Frankfurt (`fra1`) and builds with `pnpm db:migrate && pnpm build`, so every production deployment applies its migrations before it goes live (steps 3 and 4). Preview deployments skip the migrations, so an unmerged branch never changes the production schema.

- Database: Neon from the project's Storage tab, region Frankfurt, connected to Production. The integration adds `DATABASE_URL`; when it also adds `DATABASE_URL_UNPOOLED`, migrations use that direct connection.
- Set `AUTH_IP_HEADER=x-real-ip` with the other variables. A changed variable takes effect with the next deployment.
- Open the app on its own domain: login works only on the address in `BETTER_AUTH_URL`, not on the `.vercel.app` one.
- Cron Jobs send the header automatically when the variable is named `CRON_SECRET`. `vercel.json` schedules `/api/cron/morning` at 05:00 and 06:00 UTC and `/api/cron/evening` at 18:00 and 19:00 UTC: one call of each pair is 07:00 or 20:00 in Berlin, in summer and in winter. Every plan allows these four daily jobs; on Hobby a job may start up to an hour late. Both routes may run five minutes, for the AI descriptions and the Lexware status checks.

## Project structure

```
src/
  app/[locale]/(auth)/   login, setup and two-factor pages
  app/[locale]/(app)/    the logged-in app: one folder per module
  app/api/               Better Auth, cron routes, health check
  modules/<module>/      schema.ts, service.ts, actions.ts, components/, tests
  lib/                   shared pieces: auth, audit log, settings, text templates, mailer, AI and Lexware clients, cron jobs, module registry
  i18n/, messages/       routing and translations
  components/            UI kit (ui/) and the app shell (shell/)
drizzle/                 SQL migrations
tests/                   Vitest setup and helpers
e2e/                     Playwright smoke test, with a mock Lexware API
```

Business rules live in each module's `service.ts` as plain functions that take a context (database, actor, clock) and typed input. Pages and server actions only call them. Every change writes an `audit_log` row in the same transaction.

### Adding a module

1. Create `src/modules/<module>/` with `schema.ts`, `service.ts`, `actions.ts`, `components/` and tests. drizzle-kit picks up the schema automatically.
2. Run `pnpm db:generate` and commit the migration.
3. Add the pages under `src/app/[locale]/(app)/<module>/`.
4. Register the module in `src/lib/modules.ts` (icon, path, localized paths, feature flag) and add its `nav` label to both message files. The sidebar and the mobile navigation are built from that list.
