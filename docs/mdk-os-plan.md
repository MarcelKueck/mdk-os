# MDK Engineering OS: software plan

Dec 9, 2026 · @Marcel Kück

## Summary

MDK OS is one private web app at `app.marcelkueck.dev`: a single Next.js application with its own Postgres database, built from scratch in a new repository. The first release replaces Clockify and prepares every monthly invoice as a copy-ready kit for Lexware Office.

| Decision                       | Choice                                                                              | Reason                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Where it lives                 | Its own app in its own repository, on a subdomain. Not inside the website repo      | The website is a public static site with no database or login, and it is being rebuilt. Private client data should not share its deploys.   |
| Codebase                       | One full-stack Next.js app in TypeScript, started from scratch                      | The earlier `mdk_engineering_bot` is retired and its server deleted. One codebase in one language is the least to build, host and maintain. |
| Design                         | Same stack and design tokens as marcelkueck.dev                                     | The app looks like the logged-in side of the website.                                                                                       |
| Hosting                        | Managed: the app on Vercel, Postgres with a managed provider in the EU              | No server to maintain. The code stays portable to a small VPS.                                                                              |
| First modules                  | Time tracking, light CRM, month-end with invoice kit                                | These three share one data model and deliver the Clockify replacement.                                                                      |
| Invoice texts                  | Fixed templates, computed values and AI-written descriptions, in German and English | Hours and amounts are always computed. AI writes wording only.                                                                              |
| Month-end email                | Summary to marcel@marcelkueck.dev, switchable in settings                           | As requested.                                                                                                                               |
| Next step after copy and paste | One click creates the invoice as a draft in Lexware Office through its API          | The same text bricks map onto the API fields, so the kit is not throwaway work.                                                             |

Growth path: every new tool is one module folder, one route folder and one navigation entry. Nothing else has to change.

## Starting point

The build starts from an empty repository; the website, Lexware Office and the sample invoice shape it. State on 9 December 2026:

| Asset                   | What is there                                                                                                                                                                                                                             | Consequence for the plan                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Website repo `homepage` | Next.js 16, React 19, Tailwind v4 with design tokens in the `@theme` block of `app/globals.css`, next-intl with `de` and `en`, Geist and Instrument Serif fonts. Static pages only: no database, no login, no API beyond the share image. | Source for the stack and the design, not the host.                                           |
| `mdk_engineering_bot`   | Retired. Its Hetzner server and Telegram setup are deleted. The repository still holds a data model for clients, projects and time entries, a read-only Lexware client and finance modules in Python.                                     | Nothing is reused at runtime. The repo is a reference when similar features are built later. |
| Lexware Office XL       | The [Public API](https://developers.lexware.io/docs/) creates invoices as drafts by default, with title, introduction, line items, remark, service period and payment terms.                                                              | The copy-and-paste kit can later become one click.                                           |
| Sample invoice RE0005   | Introduction, one hourly position with a long description, service period, payment term and a closing note.                                                                                                                               | Defines the text bricks in the invoice kit.                                                  |

One thing to fix on the way: RE0005 states two payment terms, "Zahlbar sofort, rein netto" and "innerhalb von 14 Tagen ohne Abzug". The new texts use one term.

## Architecture

One repository, one app, one database: a full-stack Next.js application in TypeScript holds the screens, the business rules and the scheduled jobs.

&#91;embedded content: MDK OS architecture · one app, one database, 3 outside services\]

The website only links to the app. The app is the only thing that talks to the database, Lexware, Claude and email.

### Why not inside the website repo

- The website is public and static. The tool holds client data, rates and invoice texts and needs a database, login, scheduled jobs and email.
- The website is being rebuilt from scratch. A tool living inside it would be rebuilt or broken with it.
- A bug or dependency update in one should never take down the other.

The website gets one thing: a small "Login" link in the footer that points to `app.marcelkueck.dev`. To a visitor it feels like one product; technically they stay separate.

### Stack

| Layer                 | Choice                                                                                                                           | Note                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Framework             | Next.js 16 App Router, React 19, TypeScript strict                                                                               | Same as marcelkueck.dev                                   |
| Styling and languages | Tailwind v4, next-intl with `de` as default and `en`, lucide-react, pnpm                                                         | Same as marcelkueck.dev                                   |
| Database              | Postgres 16                                                                                                                      | One `DATABASE_URL`, no provider-specific features         |
| Data access           | Drizzle ORM with drizzle-kit migrations, Zod for input validation                                                                | The schema is TypeScript, shared by server code and tests |
| Server logic          | Server actions and route handlers that call plain service functions                                                              | No separate API server                                    |
| Login                 | [Better Auth](https://better-auth.com/docs/plugins/2fa) with email and password, its two-factor plugin for TOTP, Drizzle adapter | Sign-up is closed after the first account                 |
| Scheduled jobs        | Two protected routes under `/api/cron/`, called once in the morning and once in the evening                                      | Works with any scheduler                                  |
| AI                    | Anthropic TypeScript SDK behind `src/lib/ai.ts`                                                                                  | Model name in settings                                    |
| Email                 | Nodemailer over SMTP behind `src/lib/mailer.ts`                                                                                  | An HTTPS mail API can replace it                          |
| Tests                 | Vitest for service functions, Playwright for a smoke test                                                                        | Run in CI on every pull request                           |

### Hosting

- Recommended: the app on Vercel next to the website, and Postgres with a managed provider in an EU region. Every push to `main` deploys.
- Vercel's free Hobby plan is restricted to non-commercial use, so a business tool belongs on the Pro plan ([fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines)).
- Hobby cron jobs also run only once per day ([cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)). The plan needs two runs per day.
- Alternative without a platform fee: a small VPS that runs the same app and Postgres with Docker Compose and Caddy. That brings back server maintenance.
- Both stay possible because the code uses nothing platform-specific: a standard Node build, one database URL, and cron as plain HTTP routes.

### How new tools are added

Each tool is a module with the same three parts:

1. Module: `src/modules/<module>/` with `schema.ts` for its tables, `service.ts` for its rules, `actions.ts` for server actions, `components/` and tests.
2. Routes: `src/app/[locale]/(app)/<module>/` with its pages.
3. Registration: one entry in `src/lib/modules.ts` with name, icon, route and feature flag. The sidebar is built from this list.

Business rules live in `service.ts` as plain functions that take the database and typed input. Pages, cron routes and a later API or MCP server all call the same functions.

Shared pieces live outside the modules: settings, text templates, the audit log, the mailer, the AI client and the UI components. A new tool reuses them and adds only its own tables and screens.

### Login and security

- One account with password and TOTP code. Sign-up is closed once it exists.
- Sessions are stored in the database. The cookie is HttpOnly, Secure and SameSite=Lax. Login attempts are rate limited.
- Every page and server action checks the session. Cron routes require a secret header.
- API keys for Lexware, Claude and email stay in environment variables. The settings page shows only whether each is connected.
- Backups: the database provider's point-in-time restore plus a weekly `pg_dump` from a GitHub Action to private storage. Time entries are billing evidence.

### Quality gates

- ESLint and strict type check on every pull request.
- Vitest for the rules that cost money when wrong: rounding, month boundaries, time zones and daylight-saving changes.
- A Playwright smoke test for log in, start timer, stop timer and edit entry.

## Data model

Nine tables carry the first release, all defined in Drizzle and created by the first migration. The login tables come from Better Auth and are not listed.

| Table            | Purpose                                  | Main fields                                                                                                                                                                                                                                                                             |
| ---------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clients`        | Companies Marcel works for               | `name`, `legal_form`, `address`, `vat_id`, `customer_number` (Lexware Kundennr.), `lexware_contact_id`, `invoice_language` (de, en), `tax_case` (domestic, EU reverse charge, third country), `default_hourly_rate`, `payment_term_days`, `rounding_rule`, `color`, `notes`, `archived` |
| `contacts`       | People at a client                       | `client_id`, `name`, `salutation`, `email`, `phone`, `is_billing_contact`                                                                                                                                                                                                               |
| `projects`       | Work for a client                        | `client_id`, `name`, `status`, `hourly_rate` (overrides the client's rate), `color`, `billable_default`, `invoice_title_de`, `invoice_title_en`, `scope_note_de`, `scope_note_en`, `closing_note_de`, `closing_note_en`, `budget_hours`, `archived`                                     |
| `time_entries`   | Tracked time                             | `project_id`, `description`, `started_at`, `ended_at` (empty while running and for duration-only entries), `duration_minutes`, `local_date`, `billable`, `billed`, `locked`, `invoice_kit_id`                                                                                           |
| `month_reports`  | One per month                            | `period` (YYYY-MM), `status` (open, sent, closed), `generated_at`, `emailed_at`, `snapshot` (JSON of the summary as sent)                                                                                                                                                               |
| `invoice_kits`   | One per client and month                 | `client_id`, `period`, `language`, `status` (draft, ready, invoiced), `bricks` (JSON), `totals`, `invoice_number`, `lexware_invoice_id`, `stale`                                                                                                                                        |
| `text_templates` | Fixed invoice texts                      | `key`, `language`, `body` with placeholders, optional `client_id` or `project_id` to override the global text                                                                                                                                                                           |
| `settings`       | Everything editable in the settings page | Typed key and value pairs                                                                                                                                                                                                                                                               |
| `audit_log`      | Who changed what                         | `action`, `entity`, `entity_id`, `payload`, `created_at`                                                                                                                                                                                                                                |

Rules the service functions enforce:

- A running timer is a time entry with `started_at` set and `ended_at` empty. A partial unique index allows only one.
- Durations are whole minutes. Money is a decimal type. Hours are derived for display and never stored as floats.
- Times are stored in UTC and shown in Europe/Berlin. An entry belongs to the month of its local start date.
- Each brick in `invoice_kits.bricks` records its key, text, source (fixed, computed, ai, edited) and whether it is locked against regeneration.
- Marking a kit as invoiced sets `billed` and `locked` on its entries. Unlocking is explicit and is logged.
- Every mutation writes an `audit_log` row.

## Module 1: Time tracking

Tracking works like Clockify: start a timer or enter time by hand, assign a project, describe the work, and edit anything afterwards.

### Timer

- A timer bar sits at the top of every page: description field, project picker grouped by client, start and stop button.
- The timer state lives on the server. It survives reloads and shows the same running time on laptop and phone.
- The browser tab title shows the running time and project.
- "Continue" on any past entry starts a new timer with the same project and description.
- Shortcuts: `S` starts or stops, `N` opens a manual entry, `/` focuses the description.

### Manual entry

- Fields: date, project, description, and either start and end time or a duration.
- Duration accepts `1:30`, `1.5`, `1,5` and `90m`.
- The project picker remembers the last project used.

### Entry list

- Entries are grouped by day with day and week totals, newest first.
- Every field is editable in place: description, project, date, start, end, duration, billable.
- Each entry can be duplicated or deleted. Delete offers undo for ten seconds.
- Filters by client, project, date range and billable. CSV export of the filtered list.

### Guards

- A timer running longer than ten hours triggers an email with a link to fix the end time.
- Overlapping entries are flagged, not blocked.
- Entries without description or project are allowed while tracking and flagged at month-end.
- Entries in an invoiced month are locked.

### Extras in this module

- Non-billable time: an internal client "MDK intern" with projects such as acquisition and admin, so unpaid time is visible too.
- One-time import of the Clockify detailed-report CSV, mapping clients and projects by name.

## Module 2: CRM light

The CRM holds exactly what time tracking and invoicing need: clients, their contacts and their projects.

### Clients

- Master data: name, legal form, address, VAT ID, Lexware customer number, colour.
- Invoicing defaults: language, tax case, hourly rate, payment term, rounding rule.
- Client page: contacts, projects, notes, hours this month and this year, invoices from its kits.
- "Import from Lexware" fills name, address and VAT ID from the contact already stored there. It arrives with the Lexware connection in phase 4.

### Projects

- Fields: client, name, status, hourly rate, colour, billable by default, optional hour budget with a progress bar.
- Invoice texts per project: a short position title and a standing scope note in German and English. Both feed the invoice kit.
- Archived projects disappear from the picker and keep their history.

### Seed data

- 4motionsports GmbH, customer number 10002, contact Herr Lucas Brunner, 80,00 € per hour, taken from RE0005.
- Kürschners Politikdatenbank with the KÜ chatbot pilot as its first project.

### Left out on purpose

Leads, deal pipeline, activity history and email integration are not in the first release. The tables allow adding them without restructuring.

## Module 3: Month-end

Each month has one page, for example `/month/2026-12`, with the hours summary on top and one invoice kit per client below it.

### Hours summary

One row per project, grouped by client, with a subtotal per client and a grand total. Shown here with the figures of RE0005:

| Client             | Project                    | Entries   | Hours tracked | Hours billed | Rate (€) | Net (€)  |
| ------------------ | -------------------------- | --------- | ------------- | ------------ | -------- | -------- |
| 4motionsports GmbH | KI-Chatbot- und RAG-System | per month | exact sum     | 21,00        | 80,00    | 1.680,00 |

- "Hours tracked" is the exact sum. "Hours billed" applies the client's rounding rule once per project and month.
- Clicking a row opens its entries. Non-billable hours are listed separately below the table.
- Footer per client: net, VAT and gross, calculated the way Lexware will calculate them.

### Invoice kit

Each client with billable hours gets a card that follows the order of the Lexware Office invoice form.

- Every text brick has its own copy button. A copied brick shows a check mark, so progress through the form is visible.
- Numbers copy in the format Lexware expects, for example `21` and `80,00`.
- A language switch per kit shows German or English. The default comes from the client.
- Each brick is editable in place. An edited brick is locked, so regenerating AI text does not overwrite it.
- A control box shows the three totals Lexware must display. If they differ, something was pasted wrong.
- "Copy all as text" puts the whole kit on the clipboard as a fallback.

### From tracking to invoiced

1. Checks run first: entries without description or project, a running timer, overlaps, projects without a rate. Each links to its fix.
2. The kit is generated: fixed texts from templates, computed values from the entries, descriptions written by AI.
3. Marcel reviews, edits where needed and copies the bricks into Lexware Office.
4. He enters the invoice number, for example RE0006. The kit is marked invoiced and its entries are billed and locked.
5. Once the Lexware connection exists, the invoice record and its payment status attach to the kit on their own.

If entries change after a kit was generated, the kit is marked stale. Computed bricks update automatically; AI bricks offer "regenerate" unless locked.

## Invoice text bricks

A kit has twelve bricks in the order of the Lexware Office form, plus the email that accompanies the invoice. Example values are those of RE0005 for August 2026; text in braces is filled per month.

| #   | Lexware field                    | Source                                              | German (default)                                                                                                                                                                                                                                | English                                                                                                                                                                                                        |
| --- | -------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Kunde                            | Computed                                            | 4motionsports GmbH, Kundennr. 10002                                                                                                                                                                                                             | same                                                                                                                                                                                                           |
| 2   | Rechnungsdatum                   | Computed                                            | 01.09.2026                                                                                                                                                                                                                                      | 1 September 2026                                                                                                                                                                                               |
| 3   | Leistungszeitraum                | Computed                                            | 01.08.2026 bis 31.08.2026                                                                                                                                                                                                                       | 1 to 31 August 2026                                                                                                                                                                                            |
| 4   | Einleitungstext                  | Fixed template                                      | Vielen Dank für die vertrauensvolle Zusammenarbeit. Für meine im August 2026 erbrachten Leistungen stelle ich Ihnen folgende Positionen in Rechnung:                                                                                            | Thank you for the continued collaboration. For the services I provided in August 2026, I am invoicing the following items:                                                                                     |
| 5   | Position: Bezeichnung            | Fixed per project                                   | Weiterentwicklung KI-Chatbot- und RAG-System                                                                                                                                                                                                    | Further development of the AI chatbot and RAG system                                                                                                                                                           |
| 6   | Position: Beschreibung           | AI                                                  | Leistungen im August 2026: {Schwerpunkt 1}, {Schwerpunkt 2}, {Schwerpunkt 3}. Abrechnung nach Aufwand gemäß Zeiterfassung.                                                                                                                      | Services in August 2026: {focus 1}, {focus 2}, {focus 3}. Billed by time spent according to time records.                                                                                                      |
| 7   | Menge, Einheit, Einzelpreis, USt | Computed                                            | 21 · Stunde · 80,00 · 19 %                                                                                                                                                                                                                      | 21 · hour · 80.00 · 19%                                                                                                                                                                                        |
| 8   | Zahlungsbedingung                | Fixed template                                      | Zahlbar innerhalb von 14 Tagen ohne Abzug.                                                                                                                                                                                                      | Payable within 14 days without deduction.                                                                                                                                                                      |
| 9   | Schlusstext                      | Fixed template, date computed                       | Bitte überweisen Sie den Rechnungsbetrag bis zum 15.09.2026 auf das unten genannte Konto. Bei Rückfragen zur Rechnung melden Sie sich gerne jederzeit.                                                                                          | Please transfer the invoice amount to the account stated below by 15 September 2026. If you have any questions about this invoice, feel free to contact me at any time.                                        |
| 10  | Schlusstext: Projekthinweis      | Fixed per project, optional                         | Die Leistungen betreffen die Erweiterung des mit Rechnung RE0002 abgeschlossenen Projekts und wurden bisher nicht abgerechnet.                                                                                                                  | The services relate to the extension of the project completed with invoice RE0002 and have not been invoiced before.                                                                                           |
| 11  | Schlusstext: Steuerhinweis       | Fixed by tax case, only for clients outside Germany | EU: Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge). Drittland: Nicht steuerbare Leistung gemäß § 3a UStG.                                                                                                                       | EU: Reverse charge, the recipient of the service is liable for VAT. Non-EU: Service not taxable in Germany under Section 3a UStG.                                                                              |
| 12  | Kontrollsummen                   | Computed, not pasted                                | Netto 1.680,00 · USt 319,20 · Brutto 1.999,20                                                                                                                                                                                                   | same                                                                                                                                                                                                           |
| 13  | E-Mail an den Kunden             | Fixed template                                      | Betreff: Rechnung {Nr.} für August 2026. Text: Sehr geehrter Herr Brunner, anbei erhalten Sie meine Rechnung {Nr.} über die im August 2026 erbrachten Leistungen. Vielen Dank für die gute Zusammenarbeit. Mit freundlichen Grüßen, Marcel Kück | Subject: Invoice {no.} for August 2026. Text: Dear Mr Brunner, please find attached my invoice {no.} for the services provided in August 2026. Thank you for the good collaboration. Kind regards, Marcel Kück |

A client with several projects gets bricks 5 to 7 once per project, so each project is its own position.

The tax notes in brick 11 use the wording from the existing invoicing notes. They should be confirmed once with the tax adviser before the first invoice to a client outside Germany.

### What the AI writes

Only brick 6. Everything else is a template or a calculation.

- Input: the month's entry descriptions for one project with their durations, the project's standing scope note, and last month's final text for the same project as a style reference.
- Output: two to four focus areas of the work in formal German, nominal style, at most 300 characters, plus the English version from the same call.
- Hard rules in the prompt: mention nothing that is not in the entries, no hours, no amounts, no dates beyond the month, no marketing language.
- Many short entries are grouped by theme and weighted by time, so the description leads with where most hours went.
- The result is stored with the kit. The entries it was built from are shown beside it for review.

RE0005's own description, "Weiterentwicklung und Erweiterung des integrierten KI-Chatbot- und RAG-Systems für den Shopify-Onlineshop (Konzeption, Entwicklung, Integration)", becomes the first style reference for 4motionsports.

### Template editor

All fixed texts live in `text_templates` and are edited in settings, per language. A client or a project can override any global text. Placeholders: `{monat}`, `{jahr}`, `{zeitraum_von}`, `{zeitraum_bis}`, `{faellig_am}`, `{anrede}`, `{rechnungsnummer}`, `{projekt}`.

## Automation

One scheduled job closes the month; the email, the AI texts and the Lexware draft all hang off it.

### Month-end job

1. Runs on the 1st of each month at 07:00 Europe/Berlin for the month just ended, started by the morning cron route.
2. Builds the hours summary and one invoice kit per client with billable hours, including the AI descriptions.
3. Sends the summary email if the setting is on.
4. Attaches the month's time entries as a CSV file, so the billing evidence also sits in the mailbox.
5. Entries changed after that mark the kit as stale on the month page. No second email is sent.

The page can also be opened and regenerated by hand at any time during the month.

### Summary email

- To: the address from settings, default marcel@marcelkueck.dev.
- Subject: "Monatsabschluss {Monat Jahr}: {Stunden} h, {Netto} € netto".
- Body: the hours table per client and project, totals, open checks, and one button per client that opens its invoice kit.
- The invoice texts are on the linked page, where the copy buttons work. A setting adds them to the email as plain text.
- Sent as HTML with a plain-text part, in the UI language.

Delivery goes through a `Mailer` interface with two implementations: SMTP, which works with the existing Google Workspace account, and an HTTPS mail API as an alternative.

### AI texts

- `src/lib/ai.ts` wraps the Anthropic SDK behind a small interface. The model name is a setting.
- One call per project and month, structured JSON output, validated against a Zod schema before it is stored.
- If the call fails, the kit is still created and brick 6 shows the project's standing scope note with a "generate" button.
- Cost is negligible at a handful of calls per month.

### Lexware draft, after copy and paste works

A "Create draft in Lexware Office" button sends the kit to `POST /v1/invoices`. The invoice is created as a draft and never finalised by the app. Marcel reviews and finalises it in Lexware.

| Kit brick             | API field                                                                                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Kunde                 | `address.contactId`, from `clients.lexware_contact_id`                                                                                 |
| Rechnungsdatum        | `voucherDate`                                                                                                                          |
| Leistungszeitraum     | `shippingConditions` with `shippingType: serviceperiod`, `shippingDate`, `shippingEndDate`                                             |
| Einleitungstext       | `introduction`                                                                                                                         |
| Position              | `lineItems[]` with `type: custom`, `name`, `description`, `quantity`, `unitName`, `unitPrice.netAmount`, `unitPrice.taxRatePercentage` |
| Zahlungsbedingung     | `paymentConditions.paymentTermLabel`, `paymentTermDuration`                                                                            |
| Schlusstext and notes | `remark`                                                                                                                               |
| Sprache               | `language`                                                                                                                             |

- The response id is stored on the kit. A button opens the draft through the documented deep link `/permalink/invoices/edit/{id}`.
- The API allows two requests per second. The client waits and retries when throttled.
- First version: domestic clients with `taxType: net` only. Other tax cases stay on copy and paste until verified.

## Settings

Everything Marcel may want to change lives in a settings page; only secrets stay in the server environment.

| Group           | Setting                                                  | Default                                            |
| --------------- | -------------------------------------------------------- | -------------------------------------------------- |
| Month-end email | Send summary email                                       | On                                                 |
| Month-end email | Recipient                                                | marcel@marcelkueck.dev                             |
| Month-end email | Send time                                                | 1st of the following month, 07:00                  |
| Month-end email | Include invoice texts in the email                       | Off                                                |
| Month-end email | Attach time entries as CSV                               | On                                                 |
| Language        | Interface language                                       | Deutsch                                            |
| Language        | Default invoice language for new clients                 | Deutsch                                            |
| Invoicing       | Invoice date                                             | 1st of the following month                         |
| Invoicing       | Payment term                                             | 14 days                                            |
| Invoicing       | VAT rate for domestic clients                            | 19 %                                               |
| Invoicing       | Rounding of billed hours                                 | Up to the next quarter hour, per project and month |
| Invoicing       | Unit label                                               | Stunde / hour                                      |
| Texts           | Template editor for all fixed bricks, German and English | Texts from this plan                               |
| AI              | Generate descriptions automatically                      | On                                                 |
| AI              | Model and style notes                                    | Set at deploy, editable                            |
| Timer           | Forgotten-timer warning after                            | 10 hours                                           |
| Timer           | Week starts on                                           | Monday                                             |
| Connections     | Lexware, Claude API, email                               | Status only: connected or not                      |
| Account         | Password, two-factor code, active sessions               | Set at first login                                 |

Client-level values for language, rate, payment term, rounding and tax case override these defaults.

## Design and UX

The app looks like the logged-in side of marcelkueck.dev: same colours, fonts and component shapes, tightened for a tool that is used many times a day.

### Taken from the website

| Token          | Value in `homepage/app/globals.css`                                            |
| -------------- | ------------------------------------------------------------------------------ |
| Backgrounds    | `#0a0e1a` primary, `#0e1322` secondary, `#151b2e` tertiary, `#1a2137` elevated |
| Text           | `#f4f5f7` primary, `#a4acbb` secondary, `#7d8597` tertiary                     |
| Accent         | `#ff3b3b`, hover `#ff5a5a`                                                     |
| Borders        | `#1d2436`, strong `#2a3349`                                                    |
| Blueprint blue | `#5b7bd5`                                                                      |
| Fonts          | Geist Sans, Geist Mono, Instrument Serif italic for accent words               |
| Shapes         | Card radius 16 px, pill buttons, uppercase mono labels with wide tracking      |

The tokens are copied into one file, `src/app/theme.css`. When the website's new design is finished, updating that one file restyles the app.

### Adapted for a tool

- Body text 15 px instead of the website's 17 px, and tighter spacing, so a week of entries fits on one screen.
- All durations and amounts in Geist Mono with tabular figures, right-aligned.
- Red is reserved for the running timer and the one primary action per screen.
- The blueprint grid appears only on the login page and in empty states.
- Each client has a colour dot that repeats in pickers, lists and the summary.

### Layout

- Desktop: a slim left sidebar with Zeiten, Monat, Kunden, Projekte and Einstellungen, and the timer bar across the top.
- Phone: bottom navigation and a large start and stop button. The app is installable as a PWA, so the timer is one tap from the home screen.
- Route names are localised like on the website, for example `/de/zeiten` and `/en/time`.

### Screens in the first release

Login, Zeiten (timer and entry list), Monat (summary and invoice kits), Kunden (list and detail), Projekte (list and detail), Einstellungen.

## Build phases

Five phases, each usable on its own. The target is that the invoices for December 2026 are prepared from the kit.

| Phase                 | Ships                                                                                                                                                                                                      | Done when                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 0. Foundation         | New repository `mdk-os`. Next.js app with design tokens, layout and module registry. Postgres with Drizzle and the first migration. Login with password and TOTP. Deployment on `app.marcelkueck.dev`. CI. | Marcel logs in on laptop and phone and sees the empty shell in German and English. |
| 1. Track              | Clients, contacts and projects with full editing. Timer bar, manual entry, entry list with in-place editing, filters, CSV export. Clockify import.                                                         | A full working week is tracked without opening Clockify.                           |
| 2. Month-end          | Hours summary. Invoice kit with all bricks, copy buttons, DE and EN, checks, mark as invoiced. Template editor. AI descriptions.                                                                           | One real invoice is created in Lexware using only the kit, and the totals match.   |
| 3. Automate           | Cron routes for the month-end job, summary email with CSV attachment, settings page complete, forgotten-timer warning, weekly backup.                                                                      | The summary email arrives on its own on the 1st of a month.                        |
| 4. Lexware connection | Lexware API client. Contact import for clients. "Create draft in Lexware Office" button for domestic clients with a deep link to the draft. Invoice number and payment status flow back to the kit.        | An invoice goes from kit to Lexware draft without copy and paste.                  |

Phases 0 to 2 are the part that replaces Clockify and the manual invoice writing. Phases 3 and 4 remove the remaining manual steps.

## Later modules

The structure is prepared for these tools; none is part of the first build.

| Module                | What it adds                                                                                         | Builds on                  |
| --------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------- |
| Dashboard             | Hours this week, unbilled value, revenue per client and month, effective hourly rate                 | Time entries, invoice kits |
| Leistungsnachweis     | A timesheet PDF per client and month to attach to the invoice                                        | Time entries, kit          |
| Offers                | Quote texts and fixed-price positions with the same brick and template system                        | Text templates, CRM        |
| Budgets and retainers | Monthly hour budgets per project with a warning at 80 %                                              | Projects, timer            |
| Finance               | Recurring expenses, runway, UStVA preparation and dunning, rebuilt from the ideas in the retired bot | Lexware connection         |
| Deadline reminders    | Tax and admin deadlines by email, based on the retired bot's obligations calendar                    | Cron routes, mailer        |
| Agent access          | An API token and MCP server so a Claude Code session can log its own time on a project               | Service functions          |
| Pipeline              | Leads, deals and follow-up reminders                                                                 | CRM, mailer                |
| Calendar import       | Suggest time entries from calendar events                                                            | Time entries               |

## Open questions

Seven points are assumed until Marcel confirms them. Each lists the default the plan uses.

- [ ] Where is it hosted? Assumed: Vercel on a plan that allows commercial use, with managed Postgres in an EU region. The alternative is a small VPS with Docker Compose.
- [ ] How are billed hours rounded? Assumed: up to the next quarter hour per project and month. RE0005 shows a whole number, 21.
- [ ] Which payment term applies? Assumed: 14 days, and the Lexware payment condition is changed from "Zahlbar sofort, rein netto" to match.
- [ ] One invoice per client and month, with one position per project? Assumed: yes.
- [ ] Are all current projects billed by the hour, including the Kürschners pilot? Assumed: yes. Fixed-price positions come with the Offers module.
- [ ] Should the Clockify history be imported? Assumed: yes, once, from the detailed-report CSV.
- [ ] Are `app.marcelkueck.dev`, the repository name `mdk-os` and the working name "MDK OS" acceptable? Assumed: yes.

## Kickoff prompt for Claude Code

This prompt starts phases 0 and 1 in a session with the new, empty repository `mdk-os` as the working repo and `homepage` as a read-only reference. Export this plan as Markdown and commit it as `docs/mdk-os-plan.md` first.

```text
You are building "MDK OS", my private freelancer operations app, from scratch in
this empty repository. Read docs/mdk-os-plan.md completely before writing code.
It is the source of truth.

Reference repo (read only): MarcelKueck/homepage. Use the same stack versions as
its package.json, take the design tokens from the @theme block in app/globals.css,
and study components/Button.tsx, SectionLabel.tsx, TagPill.tsx and the next-intl
setup in i18n/ and proxy.ts. Match that look.

Scope of this session: phases 0 and 1 of the plan.

Phase 0, foundation
- Next.js 16 App Router, React 19, TypeScript strict, Tailwind v4, next-intl with
  de (default) and en, lucide-react, pnpm. Tokens in src/app/theme.css.
- Postgres via DATABASE_URL, Drizzle ORM and drizzle-kit. The first migration
  creates every table in the "Data model" section. Add a docker-compose.yml with
  Postgres for local development only.
- Better Auth with email and password plus TOTP two-factor, Drizzle adapter.
  Sign-up is closed once the first account exists. Check the current Better Auth
  documentation before wiring it.
- App shell: sidebar built from src/lib/modules.ts, persistent timer bar, mobile
  bottom navigation, PWA manifest.
- Structure as in "How new tools are added": src/modules/<module>/ with schema.ts,
  service.ts, actions.ts, components/ and tests.
- CI with lint, type check, Vitest and the Playwright smoke test.
- No platform-specific code: standard Node build, cron as protected HTTP routes.

Phase 1, track
- Modules crm (clients, contacts, projects) and time (timer start and stop, manual
  entry, in-place editing, list with day and week totals, filters, CSV export,
  Clockify CSV import).
- Screens: Zeiten, Kunden, Projekte as described in the plan.
- Seed script with 4motionsports GmbH and Kuerschners as described in the plan.

Rules
- Business rules live in service.ts as plain functions. Pages and actions stay thin.
- Durations are integer minutes, money is a decimal type and never a float, times
  are stored in UTC and shown in Europe/Berlin.
- Every mutation writes an audit_log row.
- Tests for the time service: single running timer, month boundary, DST change,
  duration parsing.
- Playwright smoke test: log in, start timer, stop timer, edit the entry.
- Work on feature branches and open one pull request per phase. In each PR
  description, list every judgment call you made where the plan was silent, so I
  can confirm or change it.

Before coding, reply with a short implementation outline and any question that
blocks you. Then start with phase 0.
```
