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
| `pnpm db:migrate`  | Applies pending migrations to `DATABASE_URL`                         |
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
| `BETTER_AUTH_SECRET` | yes               | At least 32 characters; signs sessions and encrypts the TOTP secret     |
| `BETTER_AUTH_URL`    | yes               | Public URL of the app, e.g. `https://app.marcelkueck.dev`               |
| `SETUP_TOKEN`        | until setup       | Asked for on the setup page in production; remove it afterwards         |
| `CRON_SECRET`        | for cron          | Bearer token for `/api/cron/morning` and `/api/cron/evening`            |
| `AUTH_IP_HEADER`     | no                | Header with the client IP for login rate limits (Vercel: `x-real-ip`)   |
| `DATABASE_POOL_MAX`  | no                | Connections per server process, default 5                              |
| `TEST_DATABASE_URL`  | tests             | Database for Vitest, name ends in `_test`                               |
| `E2E_DATABASE_URL`   | tests             | Database for Playwright, name ends in `_e2e`                            |

API keys for Lexware, Claude and email arrive with later phases and stay in environment variables. The settings page shows only whether each is set.

## Deployment

The app is a standard Node server with no platform-specific code, so Vercel and a small VPS work the same way.

1. Create a Postgres 16 database, ideally in an EU region.
2. Set the environment variables above. The server refuses to start without `DATABASE_URL`, `BETTER_AUTH_URL` and a 32-character `BETTER_AUTH_SECRET`.
3. Build with `pnpm install --frozen-lockfile && pnpm build`.
4. Apply migrations with `pnpm db:migrate` before the new version starts. The build does not run them.
5. Start with `pnpm start`. `GET /api/health` answers 200 once the database is reachable.
6. Open `/de/einrichten`, enter `SETUP_TOKEN`, create the account and set up two-factor login. Then remove `SETUP_TOKEN`.
7. Schedule the two cron routes, each once a day, with `Authorization: Bearer <CRON_SECRET>`:

```bash
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://app.marcelkueck.dev/api/cron/morning
```

On Vercel, Cron Jobs send the header automatically when the variable is named `CRON_SECRET`. A `vercel.json` with two entries under `crons` (paths `/api/cron/morning` and `/api/cron/evening`) schedules them; Vercel Cron times are in UTC.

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
