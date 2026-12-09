# Notes for Claude Code

- `docs/mdk-os-plan.md` is the source of truth. `README.md` covers setup, scripts and deployment.
- Pushing straight to `main` is allowed (agreed with Marcel on 2026-12-09). Every push to `main` deploys to production, and production builds apply database migrations first, so run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build && pnpm e2e` before pushing (the smoke test runs against the last build).
- When the plan is silent, decide, and list each judgment call in the PR description or, without a PR, in the final report.
- Business rules live in each module's `service.ts`; pages and server actions stay thin. Every mutation writes an `audit_log` row.
- Durations are whole minutes. Money is decimal, never float. Store UTC, show Europe/Berlin.
- `MarcelKueck/homepage` is read-only: take stack versions and design tokens from it, never change it.
