---
name: DropVault product roadmap
overview: "DropVault is a limited-drop store for in-game offers, built as the AC11 test task. This roadmap covers Phase 1, the MVP that proves the inventory core (no oversell, time-boxed holds, signed-webhook payments) in about 6.5 h of AI-driven work (above the brief's 4–6 h; accepted by the user 2026-12-08), and Phase 2, the scale work for drop opening that is not planned yet. Phase 1 details live in ./dropvault_mvp.plan.md."
todos:
  - id: phase-1-mvp
    content: "Phase 1 — DropVault MVP, see dropvault_mvp.plan.md"
    status: pending
  - id: phase-2-scale
    content: "Phase 2 — Scale for drop opening (waiting room, Redis hot path, CDN catalog) — not planned yet"
    status: pending
isProject: false
---

# DropVault product roadmap

Detailed Phase 1 plan: [`./dropvault_mvp.plan.md`](./dropvault_mvp.plan.md).

## Overview

DropVault is a limited-drop store for in-game offers. A publisher opens a drop with a fixed number of units (pooled gem packs or numbered skins) at a set time, and many players buy at once. The system must never sell a unit twice or let stock go below zero.

This roadmap is the first version. It was built as the AC11 team-leader test task, based on `docs/plan/AC11_TeamLeader_DropVault_Candidate_Brief.pdf`.

## Principles

- The inventory invariants live in the database: atomic conditional UPDATEs, row locks and CHECK constraints, not application code alone.
- Only the signed webhook confirms a purchase. The browser redirect and the pay page never mark an order as paid.
- Tests first. Every iteration writes its tests and watches them fail before the implementation.
- Every written decision matches the code. `DECISIONS.md` is checked against the running system.
- No secrets in the repo. `secrets-init` generates them at first start (Docker) or into gitignored `.secrets/` (dev mode). The stack runs Docker-first on Windows, macOS and Linux; twin scripts never install prerequisites silently.

## Technology decisions

Each subsection cites the decision rows in section 2 of the detailed plan.

### Data store, backend, frontend

- PostgreSQL 17 only (D1). The system relies on READ COMMITTED, row locks, atomic conditional UPDATEs and CHECK constraints.
- Fastify 5 + Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) + zod 4 (D8). Critical inventory SQL is raw (`$queryRaw` / `$executeRaw`) inside `prisma.$transaction`. The backend serves the API, the internal webhook and the jobs only; it no longer serves the SPA, so `@fastify/static` is removed.
- React 19 + Vite 8 + Mantine 9 + TanStack Query 5 + react-router 8 (D9). Our own `ds/` layer and theme sit on Mantine.
- Live stock: short polling every 2 s via TanStack Query `refetchInterval`, paused while the tab is hidden (D10).

### Auth, sessions, CSRF

- Login by handle + password, generated per install (D11). `secrets-init` writes a random demo password; the seed hashes it with the shared `PasswordHasher` (D40); the password is shown by the urls subcommand in the user's own terminal, or read from `.secrets/demo_password`. Roles `player | admin` are checked by `requireRole('admin')` on every `/api/admin/*` route.
- Rule 41 exception (password login, password generated per install, D11), approved 2026-12-08 (plan §2.2). Hashed tokens, rotation, revoke one and all, and `/auth/me` are kept.
- Sessions (D12): opaque 32-byte token, only its SHA-256 stored, rotated on login, `HttpOnly`, `SameSite=Lax`, `Secure` in production. `POST /api/auth/logout` and `/api/auth/logout-all` end sessions (limited to 30/min per session).
- CSRF (D13): `@fastify/csrf-protection` with a signed cookie secret, token bound to the session. `GET /api/auth/csrf` issues it (a per-IP limit `CSRF_RATE_LIMIT_PER_MIN`, default 300, enough for the proof run from one container IP); `ApiClient` sends `X-CSRF-Token` on state-changing requests. Composed with an Origin check in `browserStateChangeHooks`.

### Job runner

An in-process `setInterval` scheduler with a single-flight `pg_try_advisory_xact_lock` per job tick (D47; plan §4.1). Jobs:

- sweeper: releases expired holds every 5 s (D4)
- refund-retry: every 5 s (REFUND_RETRY_INTERVAL_MS), with backoff up to 60 s and a terminal refund_failed state after 6 attempts, plus the KPI query `PaidUnfulfilledQuery` for paid-but-unfulfilled orders, shown as a back-office tile, and an admin Retry refund action for `refund_failed` (D22)
- gift-email outbox: sends gift claim emails to Mailpit and tracks status on `gift_claims` (D20)
- session purge: deletes expired sessions in batches of 500

### Repo layout (D14)

npm workspaces: `backend/`, `frontend/`, `mock-pay/` (separate service and origin), `shared/` (zod contracts). Path-scoped rules (`backend/**`, `frontend/**`) apply to these paths.

Superseded 2026-12-08 (rule globs expect `backend/` and `frontend/`): `apps/api`, `apps/web`, `apps/mock-pay`, `packages/shared`.

### Run mode (D15, D16, D17)

- Docker-first (D15): needs only Git and Docker, identical on all OSes. Optional native dev mode runs backend, mock-pay and Vite on the host (Node 24) with Postgres and Mailpit in Docker, on the same ports.
- Prerequisites (D16): detect what is missing, print the exact OS command, run it only after the user confirms. Stop and explain when a reboot or re-login is needed.
- Scripts (D17): `scripts/dropvault.sh` (bash 3.2+, macOS and Linux) and `scripts/dropvault.ps1` (Windows PowerShell 5.1+ or pwsh 7), same subcommands and exit codes (0 to 10; 9 usage error (an unknown subcommand or flag, a missing flag value, or a bad test-only DV_CHECK_PORTS), checked first and winning over every other code; 10 unexpected script error (bash ERR trap without set -u, PowerShell try/catch with ErrorActionPreference Stop; never 1)). The port list is fixed (5173, 8080, 8081, 8025, `DV_PG_PORT`); `DV_CHECK_PORTS` is a test-only override honoured only with `DV_TEST=1`. `install-prereqs` runs elevated steps normally on an interactive terminal and exits 7 only without a terminal (the command is printed); it exits 8 when `--item` names a report-only or unknown item, and also without `--item` when every missing item is report-only (for example low disk space). `proof` exits 6 when the stack is not running and needs the Docker backend; the proof tests run against the Docker stack only. The skill asks for the mode before running `doctor --mode`. `dev` runs `scripts/dev.mjs` in the foreground of the user's own terminal, prints the URLs when ready and stops with Ctrl+C; it exits 3 if 5173, 8080 or 8081 is held, naming the process (if it is `node`, the hint says to stop an existing dev session with Ctrl+C in its terminal). Children are ended as process trees (process groups on POSIX, `taskkill /T` on Windows) on Ctrl+C, a crash or a missed readiness deadline. `down` stops only compose. `seed` and `reset` always run in the migrate container via `docker compose run`, which dev mode uses too. Both scripts are kept in sync by a parity test. `dev` runs doctor first, then stops web, backend and mock-pay. `up` recreates backend and mock-pay with a health wait (`docker compose up -d --wait --force-recreate --no-deps`) when secrets were rotated. `reset --all` runs `doctor --mode docker` before anything destructive, so a running dev session stops it with exit 3 and nothing is wiped; doctor names the port owner, a `node` owner adds the Ctrl+C hint in every mode (so `up` and `reset --all` show it), and when the owner cannot be read (no `lsof`/`ss`, another user's process) doctor says "owner unknown".
- Host mode (dev mode and CI) uses `hostEnv()` from `scripts/host-env.mjs` (absolute paths, no env file, no dotenv). `scripts/with-host-env.mjs` wraps host-side db scripts, Vitest integration applies `hostEnv()` through setupFiles in that project only, and `npm run verify` starts docker compose postgres itself. The proof tests run only in the proof container, as a separate Vitest project, never in `verify`.
- CI (D35): `.github/workflows/verify.yml` grows per iteration. it-1 ships the ubuntu-latest verify plus the stack test step (secrets-init test) and the windows-latest and macos-latest verify-fast-part jobs; it-13 adds the parity test (it runs inside the `scripts` Vitest project), Pester, PSScriptAnalyzer, the macOS doctor check and the up-urls stack test. verify runs one combined Vitest call with explicit `--project` flags and `--passWithNoTests`, so stack and proof never run by accident.

### Containers, web server, gift email (D18, D19, D20)

- Containers (D18), host ports bound to `127.0.0.1`: `postgres`, `secrets-init` (one-shot), `migrate` (one-shot, migrate + idempotent seed), `backend` (`:8080`), `mock-pay` (`:8081`), `web` (Caddy, `:5173`), `mailpit` (UI `:8025`, SMTP not published), `proof` (on demand, `profiles: [tools]`).
- Image builds: backend and mock-pay run deps (`npm ci --ignore-scripts`, then `npm rebuild` of the Prisma engines), then build (`prisma generate`, no compile step, D49), then runtime (`npm ci --omit=dev --ignore-scripts -w backend -w shared`, likewise for mock-pay with `-w mock-pay -w shared`, copies `COPY --from=build /app/backend/src` (the build stage holds the generated Prisma client, which `.dockerignore` keeps out of the context) and `shared/src/` (`mock-pay/src/` for mock-pay), `USER node`, `CMD node --import tsx backend/src/server.ts`); migrate and proof build on the build stage; the web image runs the Vite build of `frontend`, which compiles `shared` from source. Every image builds from the repo root with a root `.dockerignore` excluding `.secrets/`, `**/.env*`, `**/node_modules`, `**/dist`, `**/coverage`, `.git`, `backend/src/generated/`; Dockerfiles never `COPY . .`.
- Web server (D19): Caddy on `caddy:2.11.9-alpine` (digest-pinned, plan §2.3) serves the SPA and proxies `/api/*` to the backend. Admin API off, non-root, security headers, body limit.
- Gift link email (D20): `EmailProvider` port. `mailpit` adapter over the Mailpit HTTP send API (plain `fetch`); `memory` for tests. Production refuses both. Raw tokens are never stored or logged. Error bodies follow `ApiErrorSchema` in `shared/src/api-error.ts`: every error gets a constant code: the app's own errors carry theirs (zod validation through `parseOrThrow` throws `ValidationError`, 400 `VALIDATION_FAILED` with field paths only; a foreign Origin gives 403 `ORIGIN_INVALID`), and library 4xx are mapped by status or code (the rate limiter's default 429 → `RATE_LIMITED`, no custom builder; CSRF plugin errors → 403 `CSRF_INVALID`); the webhook 401 uses the same schema; mock-pay keeps its own provider-style body. A 5xx returns a constant message plus an `errorId` that matches the server log, and third-party error messages are never logged, only type, code and the cause chain. The Fastify request logger logs the route pattern (`request.routeOptions.url`, e.g. `/api/gifts/claim/:token`), not the raw URL, so the gift claim token never reaches a log; Caddy writes no access log.

## Phase 1 — DropVault MVP

Phase 1 builds the full system from an empty repo: catalog with combinable filters, pooled and numbered stock, time-boxed all-or-nothing reservations, checkout confirmed only by the signed mock-provider webhook, player purchases with receipt QR and gifting, and a role-protected back office. Four automated proof tests demonstrate the invariants against the running stack.

**Time budget:** about 6.5 h of AI-driven work (390 min of estimates in the detailed plan §1), above the brief's 4–6 h. The user accepted this on 2026-12-08 to keep the full scope.

**Never cut** (user, 2026-12-08): the brief's Must-work items, pause and resume, the catalog metadata cache, live stock polling for players, the verify skill, the Docker path and the README.

**Cuttable, in this order:** refund UI (the API stays), native dev mode (cutting `dev` removes everything that exists only for dev mode; the authoritative list is cut item 2 in dropvault_mvp.plan.md, and `scripts/check-cut.mjs` (built and tested in it-13) must report 0 hits), manual refund API `POST /api/admin/orders/:id/refund`; refund-retry, the Retry refund button and the KPI tile belong to REQ-21 and are never cut. Anything cut is listed under "What I cut" in the README.

Database tables (plan §5): `games`, `players`, `sessions`, `offers`, `offer_stock`, `units`, `player_offer_quota`, `reservations`, `orders`, `receipts`, `webhook_events`, `webhook_deliveries`, `gift_claims`, `audit_log`. There is no `outbox_messages` table; `gift_claims` carries the email status (`pending`, `sent`, `dead`), attempts and next attempt time. Offers: a numbered drop has at most 1000 units (`ck_offers_numbered_total`), a pooled drop up to 100000.

Iterations (plan §10, same as the frontmatter todos):

- it-0-approvals: approve dependencies and images (exact pins), decisions, seed values, defaults and rule exceptions (completed 2026-12-08; the three @types pins approved by the user on 2026-12-08 after review run 18)
  - Approved by the user on 2026-12-08 (added after review run 18, type-only, no runtime code): `@types/node@24.19.4` (matches Node 24; root dev dependency), `@types/react@19.3.3` and `@types/react-dom@19.3.0` (frontend). They are approved and no longer open.
- it-1-foundation: npm workspaces (backend, frontend, mock-pay, shared), lint limits, typecheck, vitest, verify scripts and CI matrix, typed config, Clock, docker compose skeleton, .gitattributes, CLAUDE.md project section, AI_LOG.md, DECISIONS.md skeleton. The `shared` workspace is consumed from source (D49): `shared/package.json` `exports` points at `./src/index.ts`, nothing builds it, and typecheck runs `tsc --noEmit -p <pkg>` per workspace. Backend and mock-pay ship stub images (`/healthz` stubs under tsx).
  - Config is split into `loadDbConfig`, `loadSeedConfig`, `loadProofConfig` and `loadAppConfig`, so migrate and proof need only their own secrets (D38, plan §7).
- it-2-schema-seed: Prisma 7 schema (pg adapter), SQL constraints, idempotent seed (3 games, about 150 offers, 2 drops opening during the demo, players and admin with the per-install demo password); the Prisma generate step joins the backend image
- it-3-auth: handle + password login with session rotation, logout, logout-all, `/api/auth/me`, requireAuth and requireRole hooks, a shared `optionalSession` hook (anonymous when no valid cookie, never 401) used by the stock and unit-grid routes, where `mine` means the caller is the reservation's buyer, CSRF via `@fastify/csrf-protection` plus Origin in `browserStateChangeHooks`, login rate limit
- it-4-catalog: catalog search and combinable filters, derived drop state, stock endpoint (no-store), metadata cache with invalidation
- it-5-reservation-core: reserve pooled and numbered stock (specific or any), all-or-nothing, per-player limit under a quota lock, cancel, sweeper and lazy expiry with injected Clock
- it-6-payments-webhook: mock-pay service (pay page succeed, fail, slow; signed webhooks; replay controls; refunds), checkout, webhook signature hook, payment state machine, late-payment fulfil-or-refund, refund retry job. The late-payment demo passes `HOLD_MINUTES` and `SLOW_DELAY_MS` through compose interpolation (`${HOLD_MINUTES:-7}`, `${SLOW_DELAY_MS:-30000}`). A late payment re-checks the limit first, then reserves like a normal reservation inside a savepoint and confirms through the same path as a normal webhook; a failure rolls back to the savepoint and refunds.
- it-7-purchases-gifts: my purchases, receipts (128-bit id) with QR payload, gifting for another player, one-time claim link (hashed token, expiring, single-use) emailed to Mailpit through an outbox job
- it-8-backoffice-api: admin create drop, live stock, orders with webhook history, pause and resume, manual refund (units stay sold), audit log
- it-9-design-system: Mantine-based themed `shared/ds` layer, SerialPicker (4 states, keyboard grid), DateTimeRangeFilter (date and time in one control), component tests
- it-10-player-ui: login, catalog with filters, countdowns and live stock polling, offer page, reservation countdown, checkout result page, My purchases with QR, gift claim page
- it-11-backoffice-ui: back-office pages (create drop, drops with live stock meter, orders with webhook history, pause and resume, refund) with role-guarded routes
- it-12-proof-tests: four proof tests against the running stack (proof container, tools profile) printing a pass/fail table with stock numbers and a PROOF_REPORT JSON line
- it-13-cross-platform-scripts-verify-skill: twin scripts `scripts/dropvault.sh` and `scripts/dropvault.ps1` (doctor, install-prereqs, up, dev, seed, reset and reset --all, urls, proof, logs, down) and the verify-dropvault skill (canonical in `.cursor/skills`, synced to `.claude/skills`) for Windows, macOS and Linux
- it-14-docs-release: detailed README (prerequisites per OS, 3-step quick start, skill path, dev mode, logins, demo script, troubleshooting, cuts), DECISIONS.md, AI_LOG.md, clean-machine timing per OS, full verify, manual end-to-end

Exit criteria:

- The four proof tests pass via `/verify-dropvault`.
- `docker compose up` reaches a running system in under 10 minutes on a clean machine.
- README quick start and `/verify-dropvault` work on Windows, macOS and Linux (timed, under 10 minutes).
- `DECISIONS.md`, `AI_LOG.md`, `CLAUDE.md` and `README.md` are complete.
- `npm run verify` is green (it builds the frontend with Vite; server code has no build step).

## Phase 2 — Scale (future, not planned)

Not planned. These items are described in `DECISIONS.md` as the scale story and are not built in Phase 1.

- Virtual queue / waiting room with admission tokens, so a drop-open surge is admitted in controlled batches.
- Redis Lua hot path for pooled holds, with sharded counters and PostgreSQL as an async ledger.
- CDN-cached catalog, with stock split into its own small no-store endpoint.
- SQS webhook ingestion, so provider deliveries are queued before processing.
- AWS services: CloudFront + S3, WAF + Bot Control, ALB + ECS Fargate, Aurora PostgreSQL + RDS Proxy, ElastiCache Redis, SQS, EventBridge Scheduler.

## Decision summary

Approved by the user on 2026-12-08: D1–D11, D13–D26, D40 and D41. D12, D27–D39, D42–D49 and the §2.2 rule-13 logging and rule-21 mock-pay rows are defaults, open for correction. The detailed plan's section 2.1 holds the full text of every row, including D27–D37 (money, offer = drop, drop state, webhook signature, and others), which are not repeated here.

| Decision | Choice | Approved |
|---|---|---|
| D1 Data store | PostgreSQL 17 only; READ COMMITTED + row locks + conditional UPDATEs + CHECKs | 2026-12-08 |
| D2 Inventory model | Mixed: pooled counter row plus reservations ledger; numbered unit rows plus counter row | 2026-12-08 |
| D3 Concurrency | Atomic conditional UPDATEs and row locks; SKIP LOCKED for "any" serial; quota row lock | 2026-12-08 |
| D4 Expiry | DB ledger, sweeper every 5 s, lazy expiry on touch, injected Clock | 2026-12-08 |
| D5 Webhook | Event-id dedupe, payment row locked, pending to succeeded or failed as terminal states. Money-in rule: after `succeeded`, a later `failed` is ignored; a `succeeded` arriving after `failed` goes through the late-payment path (fulfil or refund); `confirmed`, `refund_pending`, `refunded` and `refund_failed` ignore further events | 2026-12-08 |
| D6 Late payment | Fulfil if stock, else auto-refund. Numbered late payments prefer the same serials (copied onto the order at checkout) and otherwise take any free serials; never fulfilled after the drop ended; refunds say why: sold out, drop ended or purchase limit reached (`refund_reason` `late_sold_out`, `late_ended`, `late_limit`). On a late fulfil with other serials, `orders.serials` is updated to the serials actually sold; the order and purchase API returns `refundReason` so the player sees why a payment was refunded | 2026-12-08 |
| D7 Caching | Static catalog only, in-process LRU, TTL 30 s, cleared on back-office writes; stock and user endpoints no-store | 2026-12-08 |
| D8 Backend stack | Fastify 5 + Prisma 7 (pg adapter) + PostgreSQL 17 + zod 4; critical SQL raw in transactions | 2026-12-08 |
| D9 Frontend base | Mantine 9 + React 19 + Vite 8 + TanStack Query 5 + react-router 8, own `ds/` layer | 2026-12-08 |
| D10 Live stock | Short polling every 2 s, paused while tab hidden | 2026-12-08 |
| D11 Login | Handle + password, generated per install; rule 41 exception | 2026-12-08 |
| D12 Sessions | Opaque 32-byte token, SHA-256 stored, rotated on login, role hooks | default, open for correction |
| D13 CSRF | `@fastify/csrf-protection`, token bound to session, Origin check in `browserStateChangeHooks` | 2026-12-08 |
| D14 Repo layout | npm workspaces `backend/`, `frontend/`, `mock-pay/`, `shared/` | 2026-12-08 |
| D15 Run mode | Docker-first + optional native dev (Node 24 on host) | 2026-12-08 |
| D16 Prerequisites | Detect, print exact OS command, run only after confirmation | 2026-12-08 |
| D17 Scripts | Twin scripts `dropvault.sh` and `dropvault.ps1`, same subcommands and exit codes | 2026-12-08 |
| D18 Containers | postgres, secrets-init, migrate, backend, mock-pay, web (Caddy), mailpit, proof on demand | 2026-12-08 |
| D19 Web server | Caddy on `caddy:2.11.9-alpine` (digest-pinned, plan §2.3): static SPA, `/api/*` proxy, admin off, non-root | 2026-12-08 |
| D20 Gift link delivery | Email to Mailpit through an `EmailProvider` port; memory adapter for tests; production refuses both | 2026-12-08 |
| D21 Back-office pause | Pause and resume a live drop, built | 2026-12-08 |
| D22 Own KPI | Paid-but-unfulfilled = 0: every `succeeded` payment ends `confirmed` or `refunded` within 60 s, or is surfaced as `refund_failed` (visible breach) when the provider keeps failing; refund-retry job every 5 s (REFUND_RETRY_INTERVAL_MS) with backoff up to 60 s and a terminal `refund_failed` state after 6 attempts; admin "Retry refund" for `refund_failed`; KPI query `PaidUnfulfilledQuery` counts orders with `payment_status` succeeded, status `refund_pending` or `refund_failed`, `refund_reason` in `late_sold_out`, `late_ended`, `late_limit`, and `paid_at` older than 60 s (new `orders.paid_at` column); admin refunds of delivered orders are excluded; `refundFailed` is counted separately, shown as a back-office tile | 2026-12-08 |
| D23 Manual refund | Built; units do not return to stock | 2026-12-08 |
| D24 Work items | Skipped; the plan's todos are the tracker | 2026-12-08 |
| D25 Proof tests | Hybrid in one runner: HTTP black-box tests plus expiry tests with FakeClock | 2026-12-08 |
| D26 Limit semantics | Used quota = active unexpired reservations plus orders in status `confirmed` for the beneficiary; refund states free the quota | 2026-12-08 |
| D38 Secrets location | One generator: the `secrets-init` container runs as root on the `./.secrets/` bind mount (gitignored). It writes the master files if missing, then one folder per consumer with only the files that consumer needs (mode 0444), and chowns everything to the owner of the repository checkout (read with `stat` from a read-only mount of `./scripts`; `DV_UID`/`DV_GID` only override). Each service mounts only its own folder read-only at `/run/dv-secrets`. No host-side secrets script exists | default, open for correction |
| D39 Order vs hold state | Expiry and cancel change only the reservation; the order stays `pending_payment` until a webhook decides it; display status is derived | default, open for correction |
| D40 Password hashing | `node:crypto` scrypt (N=2^15, r=8, p=1, `maxmem: 64 MiB`) with `timingSafeEqual`; one shared `PasswordHasher` (built in it-2, used by the seed and `auth`); standard-library KDF | 2026-12-08 (user) |
| D41 Pre-login CSRF | Anonymous `dv_anon` id (signed cookie, 30 min) before login; `ApiClient` refetches `/api/auth/csrf` once after login rotation | 2026-12-08 (user) |
| D42 Webhook delivery log | `webhook_events` holds one row per provider event id (the dedupe key); append-only `webhook_deliveries` records every signature-valid delivery, so duplicates show as extra rows | 2026-12-08 (default) |
| D43 Refund execution | Only `RefundJob` calls the provider: a claim transaction leases the due row (30 s lease in `next_refund_at`) and commits, then the call sends `Idempotency-Key: refund:<order_id>`; mock-pay stores a result per key only when the refund succeeded, so a failed attempt can be retried with the same key (`/dev/refunds/fail-next` makes refunds fail for demos) | 2026-12-08 (default) |
| D44 Lock order | Waiting transactions lock in this order: order, reservation, `player_offer_quota`, `units` (by serial), `offer_stock`; `SKIP LOCKED` reads are exempt. All unit rows a transaction touches are locked in one statement ordered by offer_id, serial before any counter row; lazy expiry runs in its own transaction before the reserve transaction. The same one-ordered-statement unit locking also applies to F2 cancel, F5 confirm and F5 failed release; pooled late payment re-reserves through the conditional counter UPDATE | 2026-12-08 (default) |
| D45 Order state pairs | Valid `(status, payment_status)` pairs are enforced by `ck_orders_state`; the F5 transition table is keyed by `status` | 2026-12-08 (default) |
| D46 Host mode env | `scripts/host-env.mjs` `hostEnv(repoRoot)` returns absolute `*_FILE` paths and the port; no env file, no dotenv. `scripts/with-host-env.mjs` wraps host-side db scripts; Vitest integration applies `hostEnv()` through setupFiles in that project only; `npm run verify` starts docker compose postgres itself | 2026-12-08 (default) |
| D47 Job single-flight | Each job tick runs in a transaction that first calls `pg_try_advisory_xact_lock`; a tick that does not get the lock is skipped | 2026-12-08 (default) |
| D48 Dev session | No session detection, no IPC, no pid files. `dev` runs `scripts/dev.mjs` in the foreground of the user's own terminal and is stopped with Ctrl+C; `seed` and `reset` always run in the migrate container (dev mode uses the same compose PostgreSQL); `proof` needs the Docker backend; `down` stops only compose; the skill asks the user to run `dev` in a separate terminal and then checks the health URLs | 2026-12-08 (default) |
| D49 TypeScript build | No build step for server code; all workspaces ESM with `nodenext`; `shared` consumed from source (`exports` → `./src/index.ts`); backend and mock-pay run under `tsx` (already approved, moved to runtime dependencies) in dev, tests, migrate and production; typecheck `tsc --noEmit -p <pkg>` per workspace; only the frontend is built by Vite | 2026-12-08 (default) |
| Rule exceptions (plan §2.2) | Rule 41 password login (D11); rule 43 HMAC webhook signature and two single-scope, non-expiring mock-pay keys, `MOCKPAY_API_KEY` (`payments:write`, backend) and `MOCKPAY_DEV_KEY` (`dev:deliver`, proof container only), 403 on wrong scope (secrets count is six); rule 44 `EmailProviderFactory` with only `memory` and `mailpit` branches; rule 60 README lists handles only, password from the `urls` subcommand in the user's own terminal or `.secrets/demo_password`; rule 13 no token logging (Mailpit instead of log delivery); rule 13 logging interpretation (status, code and cause chain always logged; third-party message text never logged; no stack traces, a 5xx logs errorId, type, code, cause chain and the route instead) is a default added 2026-12-08 after review run 20, open for correction, not user-approved; rule 21 mock-pay keeps a provider-style error body (default added 2026-12-08 after review run 22, open for correction); rule 01 separate mock-pay, web and mailpit containers; rule 16 no squash or rebase of pushed commits; clean machine means Git and Docker installed, nothing else (brief §6.2) | 2026-12-08 |
| Dependencies (exact pins) | Runtime: fastify 5.12.8, @fastify/cookie 11.1.5, @fastify/csrf-protection 8.0.2, @fastify/rate-limit 11.3.0, @prisma/client 7.10.1, @prisma/adapter-pg 7.10.1, pg 8.23.1, zod 4.6.7, pino 10.4.0, React 19.3.1, Mantine 9.9.0, @tanstack/react-query 5.108.7, react-router 8.5.3, qrcode.react 4.2.0, dayjs 1.11.23. Dev: prisma 7.10.1, typescript 6.0.3, vitest 5.1.2, vite 8.4.2, @types/pg 8.23.1 and others in plan §2.3. `@fastify/static` removed. Pinned images (approved 2026-12-08, all digest-pinned, see plan §2.3): `postgres:17.12-alpine3.25`, `node:24.23.0-alpine3.25`, `caddy:2.11.9-alpine`, `axllent/mailpit:v1.34.1`, `alpine:3.25.0`, `zricethezav/gitleaks:v8.30.1` and `koalaman/shellcheck:v0.12.0` (verification images run by `scripts/verify.mjs`). Pinned tools: PSScriptAnalyzer 1.25.0 and Pester 6.3.0, pinned with `-RequiredVersion`, Windows CI job only. Any new package or tool needs approval | 2026-12-08 |
