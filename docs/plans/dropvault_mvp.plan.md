---
name: DropVault MVP — limited-drop store
overview: "Build DropVault, a limited-drop store for in-game offers, from an empty repo in about 6.5 hours of Claude-driven work (above the brief's 4–6 h; accepted by the user, see §1): catalog with combinable filters, pooled and numbered stock that can never oversell, time-boxed all-or-nothing reservations, checkout confirmed only by a signed mock-provider webhook, player purchases with receipt QR and gifting, and a role-protected back office. One PostgreSQL database enforces the inventory invariants (atomic conditional UPDATEs, row locks, CHECK constraints), and four automated proof tests demonstrate them against the running stack. The stack runs Docker-first on Windows, macOS and Linux; twin setup scripts and the verify-dropvault skill check and install prerequisites, start frontend and backend, print the URLs and run the proofs."
todos:
  - id: it-0-approvals
    content: Approve dependencies and images (exact pins), the decisions table, seed values, defaults and rule exceptions (the three @types pins approved 2026-12-08 after review run 18)
    status: completed
  - id: it-1-foundation
    content: npm workspaces (backend, frontend, mock-pay, shared), lint limits, typecheck, vitest, verify scripts + CI matrix, typed config, Clock, docker compose skeleton (postgres, secrets-init, migrate, backend, web/Caddy, mailpit), .gitattributes, CLAUDE.md project section, AI_LOG.md, DECISIONS.md skeleton
    status: completed
  - id: it-2-schema-seed
    content: Prisma 7 schema (pg adapter) + SQL constraints (CHECKs, partial indexes), idempotent seed (3 games, ~150 offers, 2 drops opening during the demo, players + admin with the per-install demo password)
    status: completed
  - id: it-3-auth
    content: Handle + password login with session rotation, logout, logout-all, /api/auth/me, requireAuth / requireRole hooks, CSRF via @fastify/csrf-protection + Origin in browserStateChangeHooks, login rate limit
    status: completed
  - id: it-4-catalog
    content: Catalog search + combinable filters, derived drop state, stock endpoint (no-store), metadata cache with invalidation
    status: completed
  - id: it-5-reservation-core
    content: Reserve pooled / numbered (specific or any), all-or-nothing, per-player limit under a quota lock, cancel, sweeper + lazy expiry with injected Clock
    status: completed
  - id: it-6-payments-webhook
    content: mock-pay service (pay page succeed/fail/slow, signed webhooks, replay controls, refunds), checkout, webhook signature hook, payment state machine, late-payment fulfil-or-refund, refund retry job
    status: completed
  - id: it-7-purchases-gifts
    content: My purchases, receipts (128-bit id) with QR payload, gifting for another player, one-time claim link (hashed token, expiring, single-use) emailed to Mailpit via an outbox job
    status: completed
  - id: it-8-backoffice-api
    content: Admin create drop, live stock, orders list with webhook history, pause/resume, manual refund (units stay sold), audit log
    status: completed
  - id: it-9-design-system
    content: Mantine-based themed shared/ds layer, SerialPicker (4 states, keyboard grid) and DateTimeRangeFilter (date+time in one control) with component tests
    status: completed
  - id: it-10-player-ui
    content: Login, catalog with filters + countdowns + live stock polling, offer page, reservation countdown, checkout result page, My purchases with QR, gift claim page
    status: completed
  - id: it-11-backoffice-ui
    content: Back-office pages (create drop, drops with live stock meter, orders with webhook history, pause/resume, refund), role-guarded routes
    status: completed
  - id: it-12-proof-tests
    content: Four proof tests against the running stack (proof container, tools profile) printing a pass/fail table with stock numbers and a PROOF_REPORT JSON line
    status: completed
  - id: it-13-cross-platform-scripts-verify-skill
    content: Twin scripts scripts/dropvault.sh + scripts/dropvault.ps1 (doctor, install-prereqs, up, dev, seed, reset, urls, proof, logs, down) and the verify-dropvault skill (canonical in .cursor/skills, synced to .claude/skills) for Windows, macOS, Linux. Still open - Windows Pester cases not run (Linux sandbox)
    status: completed
  - id: it-14-docs-release
    content: Detailed README (prerequisites per OS, 3-step quick start, skill path, dev mode, logins, demo script, troubleshooting, cuts), DECISIONS.md, AI_LOG.md, clean-machine timing per OS, full verify, manual end-to-end. Still open - clean-machine timing per OS not measured
    status: in_progress
isProject: false
---

# DropVault MVP — limited-drop store

Source of truth: `docs/plan/AC11_TeamLeader_DropVault_Candidate_Brief.pdf` (the brief, cited as "Brief §x, p.y"). The engineering rules in `.cursor/rules/` (mirrored to `.claude/rules/`) and the review contract `.cursor/BUGBOT.md` apply. Where the brief and a rule conflict, §2.2 records the decision. Status: **draft until `/feature-plan :check` and human review pass.**

## 1. Context

**Problem.** A publisher opens a drop with a fixed number of units (for example 5,000 gem packs or 300 numbered skins) at a set time. Many players rush in at once, so the system must never sell a unit twice or let stock go below zero. Brief §2.2, p.3: *"A unit can never be sold twice, and stock never goes below zero. This is the core of the task."*

**Why now.** This is the AC11 team-leader test task. It has a fixed 4–6 hour budget and a 2-day deadline. Reviewers first run the system from the README, then question you live for 60 minutes (Brief §8, p.7: *"We start your system from the README, then run your tests and our own checks against it. This stage is pass or fail."*). The first stage is pass or fail, so a first run that works the same on Windows, macOS and Linux is critical.

**Outcome.** A full-stack system that a reviewer starts in a few steps on any OS, either by hand from the README or with the `verify-dropvault` skill, with:
- inventory invariants enforced by the database and proven by four automated tests (Brief §3, p.4–5)
- every written decision in `DECISIONS.md`, matching the code (Brief §8: *"They must match your code, and we will question you on them live."*)
- real evidence of AI-driven work: `CLAUDE.md`, `AI_LOG.md`, the AI workflow section and an unsquashed commit history (Brief §1, §6)

**Repo state at planning time** (commit `dca8387`):
- AIRules kit: `.cursor/rules/*.mdc` (canonical) → `.claude/rules/`, `.vibe/rules/`, generated by `scripts/sync-ai-rules.mjs`
- skills in `.cursor/skills/` (canonical) → `.claude/skills/`
- `.cursor/BUGBOT.md` (review contract); `AGENT.md`; `CLAUDE.md` (imports `AGENT.md`)
- a template `README.md` and the brief

There is no application code and no roadmap other than `docs/plans/dropvault_product_roadmap.plan.md`. Reusable pieces: the `verify` skill convention (`npm run verify`, `verify-fast-part`); the rule layouts (`20-backend-architecture`, `30-frontend-architecture`, `80/81` hooks); and the `repository`, `use-case`, `fastify-route` and `fastify-security` skills for implementation steps.

**Time budget (AI-driven, total ≈ 6.5 h).** The estimates below add up to 390 min, slightly above the brief's "4–6 hours". The user accepted this on 2026-12-08 to keep the full scope. The actual time spent is tracked per iteration in `AI_LOG.md` and stated in the README, and the cut list below is the safety valve.

| It | Estimate | It | Estimate |
|---|---|---|---|
| 1 foundation | 30 min | 8 back-office API | 20 min |
| 2 schema + seed | 25 min | 9 design system | 30 min |
| 3 auth + CSRF | 25 min | 10 player UI | 35 min |
| 4 catalog | 20 min | 11 back-office UI | 20 min |
| 5 reservation core | 40 min | 12 proof tests | 20 min |
| 6 payments + webhook | 40 min | 13 scripts + skill | 35 min |
| 7 purchases + gifts | 25 min | 14 docs + release | 25 min |

**Never cut** (user, 2026-12-08): everything in the brief's "Must work" row, pause/resume (REQ-32), the catalog metadata cache (REQ-7), live stock polling for players (REQ-8), the verify skill, the Docker path and the README.

## 2. Agreed decisions

**(user)** = approved by the user on 2026-12-08. Rows without it are defaults I chose; correct them before it-1. The same holds for §2.2: rows marked "Exception (user, …)" are approved, rows marked "Default" are open.

### 2.1 Design decisions

| # | Topic | Decision | Trade-off accepted |
|---|---|---|---|
| D1 | Data store (Brief §4.7) | **PostgreSQL 17 only** (user). READ COMMITTED + row locks + atomic conditional UPDATEs + CHECK constraints; SERIALIZABLE is not needed | The single store is the first bottleneck at 300k players (see Scale) |
| D2 | Inventory model (Brief §4.1) | **Mixed** (user): pooled = one `offer_stock` counter row (`available/reserved/sold`, CHECK sum = total, each ≥ 0) plus a `reservations` ledger; numbered = one `units` row per serial (`free/reserved/sold`) plus the same counter row, updated in the same transaction | Contention on a hot counter row; two code paths |
| D3 | Concurrency (Brief §4.2) | **Atomic conditional UPDATEs + row locks** (user): pooled `UPDATE … WHERE available >= n RETURNING`; specific serials `UPDATE units … WHERE serial = ANY($) AND status='free'` (row count must equal the request, else rollback); "any" `FOR UPDATE SKIP LOCKED LIMIT n`; per-player limit under `SELECT … FOR UPDATE` on a `player_offer_quota (player, offer)` row | Lock waits under extreme contention on one offer |
| D4 | Expiry (Brief §4.3) | **DB ledger + sweeper + lazy** (user): `reservations.expires_at`; the sweeper (every 5 s) releases expired holds in `SKIP LOCKED` batches; reserve and confirm also treat `expires_at <= clock.now()` as expired. Every time rule reads an injected `Clock` | Display counters can lag ≤ 5 s; never wrong for selling |
| D5 | Webhook (Brief §4.4) | **Event-id dedupe + terminal states** (user): `webhook_events` UNIQUE(`provider_event_id`) decides whether an event is new, and the append-only `webhook_deliveries` log records every signature-valid delivery with its outcome (D42); the order row is locked `FOR UPDATE`, then its reservation (lock order D44); `pending → succeeded \| failed`. **Money-in always wins:** after `succeeded`, a `failed` is `ignored_terminal`; a `succeeded` arriving after `failed` (captured money) goes through F6, fulfil or refund. Orders already `confirmed`, `refund_pending`, `refunded` or `refund_failed` ignore every further event (`ignored_terminal`). Invalid signatures are rejected before any DB write | Requires stable provider event ids (we own the mock) |
| D6 | Late payment (Brief §4.5) | **Fulfil if stock, else auto-refund** (user): late `succeeded` → in one transaction release the stale hold, then try to re-reserve (numbered: the same serials if still free, otherwise any free serials; pooled: any units; limit re-checked; never after the drop has ended). On success → `confirmed`; otherwise `refund_pending` → mock refund after commit → `refunded`, and the player sees why: "Payment refunded — sold out", "— drop ended" or "— purchase limit reached" | More state-machine branches to test |
| D7 | Caching (Brief §4.6) | **Cache static catalog only** (user): in-process LRU keyed by the normalised filter query **without `state`** (never including stock), TTL 30 s, cleared on any back-office write. The cached value is the ordered list of offer metadata matching the non-stock filters; each request then joins fresh `offer_stock`, derives the state from `clock.now()`, applies the `state` filter and paginates, so a drop that sells out or opens is reflected at once. Never cached: stock counters, unit grid, reservations, orders, receipts, sessions, CSRF tokens. Those responses send `Cache-Control: no-store`, and Caddy adds nothing to `/api/*` | A per-instance cache (CDN/Redis described for scale) |
| D8 | Backend stack | **Fastify 5 + Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) + PostgreSQL 17 + zod 4** (user; adapter approved 2026-12-08). The inventory SQL is raw (`$queryRaw`/`$executeRaw`) inside `$transaction`; `prisma.config.ts` at `backend/` | Prisma hides SQL, so the critical queries are raw and covered by integration tests |
| D9 | Frontend base library | **Mantine 9** (user) + React 19 + Vite 8 + TanStack Query 5 + react-router 8; our own themed layer in `frontend/src/shared/ds/`. SerialPicker and DateTimeRangeFilter are composed by us | Bundle size |
| D10 | Live stock | **Short polling every 2 s** (user), paused while the tab is hidden; back office and players | ≤ 2 s staleness |
| D11 | Login | **Handle + password, password generated per install** (user). `secrets-init` writes a random demo password; the seed hashes it with the shared `PasswordHasher` (D40) and re-hashes the demo accounts on every run, so a rotated password takes effect after `seed`; the `urls` subcommand prints the handles, and the password only on an interactive terminal. No password in the repo, README or logs. Rule 41 exception, see §2.2 | Not passwordless |
| D12 | Sessions | Opaque 32-byte token; only its SHA-256 is stored in PostgreSQL; rotated on login; `HttpOnly`, `SameSite=Lax`, `Secure` in production; `POST /api/auth/logout` (this session) and `/api/auth/logout-all`; `GET /api/auth/me` is the source of truth; `requireAuth` and `requireRole('admin')` hooks | A DB lookup per request |
| D13 | CSRF | **`@fastify/csrf-protection`** (user, approved 2026-12-08) with `@fastify/cookie` signed secret cookie, token bound to the session via `getUserInfo`; `GET /api/auth/csrf` issues it; `ApiClient` sends `X-CSRF-Token` on POST/PUT/PATCH/DELETE; missing or invalid → `403`. Composed with an Origin check in `browserStateChangeHooks` | One dependency; the client fetches the token |
| D14 | Repo layout | **npm workspaces `backend/`, `frontend/`, `mock-pay/`, `shared/`** (user), so every path-scoped rule (`backend/**`, `frontend/**`) applies | — |
| D15 | Run mode | **Docker-first + optional native dev** (user): Docker needs only Git + Docker and is identical on all OSes; dev mode runs backend, mock-pay and the Vite frontend on the host (Node 24) with Postgres + Mailpit in Docker, on the same ports | Two paths to document and test |
| D16 | Prerequisites | **Detect, print the exact OS command, run it only after confirmation** (user). Never silent elevated installs; stops and explains when a reboot or re-login is needed | The user confirms each install |
| D17 | Scripts | **Twin scripts** (user): `scripts/dropvault.sh` (bash 3.2+, macOS/Linux) and `scripts/dropvault.ps1` (Windows PowerShell 5.1+ / pwsh 7), same subcommands and exit codes; a parity test keeps them in sync | Two scripts to maintain |
| D18 | Containers | (user) **postgres, secrets-init, migrate, backend, mock-pay, web (Caddy), mailpit, proof (on demand)**, all host ports bound to `127.0.0.1` (see §4.2) | 7 services + 1 on demand |
| D19 | Web server | **Caddy** (user) on `caddy:2.11.9-alpine` (digest-pinned, §2.3): static SPA + `reverse_proxy /api/*` to backend, `admin off`, `auto_https off`, non-root user, security headers, body limit | Bigger image than nginx; memory safety and secure defaults preferred |
| D20 | Gift link delivery | **Email to Mailpit** (user) through an `EmailProvider` port: `mailpit` adapter (Mailpit HTTP send API, plain `fetch`, no SMTP library) for local, `memory` for tests; production refuses both (fail fast). Built as rule 44's `EmailProviderFactory` in `backend/src/infrastructure/email/`, with only the `memory` and `mailpit` branches; the rule-44 exception is in §2.2. A raw token is never stored or logged; an outbox job generates the token at send time | One more container |
| D21 | Back-office capability (Brief §2.6) | **Pause/resume a live drop, built** (user): a paused drop rejects new reservations; existing holds can still pay and expire normally | Extra branch in the state derivation |
| D22 | Own KPI (Brief §3) | **Paid-but-unfulfilled = 0** (user): every `succeeded` payment ends `confirmed` or `refunded` within 60 s, or is surfaced as `refund_failed` (a visible breach for manual action) when the provider keeps failing; a refund job (5 s ticks, backoff, terminal `refund_failed`, F6), an admin "Retry refund" action for `refund_failed` (F8), and the **KPI query** `PaidUnfulfilledQuery`: orders with `payment_status='succeeded' AND status IN ('refund_pending','refund_failed') AND refund_reason IN ('late_sold_out','late_ended','late_limit') AND paid_at <= now - 60 s` (money taken, no unit delivered, not returned in time; an admin refund of a delivered order is excluded); `refundFailed` separately counts every `refund_failed` order, shown as a back-office tile (`GET /api/admin/kpi`) and printed in the proof report | — |
| D23 | Manual refund (Brief §5) | **Built; units do NOT return to stock** (user): order `refunded`, unit stays `sold`, audit row | Refunded stock is lost for the drop |
| D24 | Work items | **Skipped** (user); the plan's todos are the tracker | No issue board |
| D25 | Proof tests | **Hybrid in one runner** (user): `proof` container runs oversell, serial + limit and webhook as HTTP black-box tests against backend + mock-pay (real signed webhooks), and expiry against the stack's PostgreSQL through the application services with a `FakeClock`. No clock endpoint is ever exposed | Two harnesses in one runner |
| D26 | Limit semantics | **Active holds + confirmed count; refunds free quota** (user): `used = Σ quantity of the beneficiary's reservations with status='active' AND expires_at > now` + `Σ quantity of the beneficiary's orders with status='confirmed'` (the recipient for gifts), computed under the quota row lock in one statement (one snapshot, F1 step 4). Reservation status `confirmed` is never summed (the order carries it), and an order in `refund_pending`, `refund_failed` or `refunded` no longer counts, so a refund frees the quota as soon as it starts | A player can churn holds (rate limit noted for production) |
| D27 | Money | Integer minor units (`bigint`), single currency USD (multi-currency is out of scope, Brief §7); orders keep a copy of the unit price | — |
| D28 | Offer = drop | One offer row is one drop (stock, window, limit). The back-office "Create a drop" creates an offer | No multi-offer drops (future) |
| D29 | Drop state | Derived from `clock.now()`: `ended` if now ≥ `ends_at`; `upcoming` if now < `opens_at`; `sold_out` if `available = 0`; else `live`. `paused` is a separate flag shown as a badge. `sold_out` can return to `live` when holds expire | — |
| D30 | Webhook signature | HMAC-SHA256 over `${t}.${rawBody}`, header `X-MockPay-Signature: t=<unix>,v1=<hex>`, constant-time compare, 300 s tolerance, re-signed at each delivery. Route `POST /internal/webhooks/mockpay` behind a `requireWebhookSignature` hook. **The HMAC check is the only protection.** The route is not proxied by Caddy, but it *is* reachable at `127.0.0.1:8080` like the rest of the backend, so isolation is not claimed | — |
| D31 | Failed payment | A `failed` webhook while the reservation is active releases its units immediately (status `released`) | — |
| D32 | Gift claim | 32-byte token (base64url), only its SHA-256 is stored, it expires 72 h after the email is sent, and it is consumed by `POST` (never `GET`, because mail scanners prefetch) with an atomic `UPDATE … WHERE claimed_at IS NULL AND revoked_at IS NULL AND expires_at > now`; zero rows → re-read to return the precise `410` code. The claim page requires the recipient to be logged in | — |
| D33 | Receipt id | 128-bit random base64url (22 chars), the PK of `receipts`; the QR encodes `dropvault:receipt:<id>`; readable only by the beneficiary, buyer or admin | — |
| D34 | Testing | Vitest 5 (unit + integration against a real PostgreSQL), RTL + user-event for ds components, no Playwright (manual end-to-end instead); file paths built with `fileURLToPath` (rule 11, Windows) | No automated browser end-to-end |
| D35 | CI | GitHub Actions, every job with `actions/checkout` `fetch-depth: 0` (gitleaks scans the full history; the commit-count check sees every commit). `ubuntu-latest`: `npm ci` (its `postinstall` runs `prisma generate`; the generated client is gitignored) → `docker compose up -d --wait postgres mailpit` (this also runs `secrets-init`, so the job uses the same random `pg_password` as everyone else; no `services:` container, so nothing else holds port 5432) → `npm run verify` (integration in host mode, D46; the integration `globalSetup` runs `prisma migrate deploy` first; gitleaks and shellcheck as pinned containers) → `scripts/tests/up-urls.test.mjs` brings up the rest of the same compose project. `windows-latest`: `npm ci` → `npm run verify-fast-part` (lint, typecheck and the `unit`, `fe` and `scripts` projects; they need no database and no secret files; typecheck needs the generated Prisma client, which the backend `postinstall` of `npm ci` provides), the parity test (inside the `scripts` project), Pester and PSScriptAnalyzer (pinned, §2.3). `macos-latest`: `npm ci` → `npm run verify-fast-part` (which includes the parity test in the `scripts` project), and `/bin/bash` (3.2) `scripts/dropvault.sh doctor --json`, which **must exit 2** with `docker: missing` (hosted macOS runners have no Docker; the step asserts that code and the JSON shape), plus `install-prereqs --dry-run` | GitHub-hosted Windows/macOS runners can't run Linux containers, so the full Docker path is checked by hand on each OS (it-14) |
| D36 | Image pinning | Every image is pinned by tag + multi-arch index digest, resolved on 2026-12-08 and approved with it-0 (table in §2.3) | Bumps are explicit commits |
| D37 | Commits | Branch `feature/phase-1-it-<n>-<slug>`; one commit per step; never squash (Brief §6); no `Co-Authored-By` or generated-by trailers (rule 16). AI proof comes from `AI_LOG.md`, `DECISIONS.md` (AI workflow) and `CLAUDE.md` | AI involvement is not visible in commit trailers |
| D38 | Secrets location | One generator: the `secrets-init` container (`infra/secrets-init/secrets-init.sh`, POSIX sh) runs as root on the **bind mount `./.secrets/`** (gitignored; mount flag `:z` for SELinux hosts, ignored elsewhere). It writes the six master files (mode 0600) only if missing, then copies into one folder per consumer **only the files that consumer needs** (mode 0444): `backend/` (webhook_secret, mockpay_api_key, cookie_secret, pg_password), `migrate/` (pg_password, demo_password), `mock-pay/` (webhook_secret, mockpay_api_key, mockpay_dev_key), `proof/` (mockpay_dev_key, demo_password, pg_password for the expiry test), `postgres/` (pg_password). Finally it `chown -R`s `.secrets/` to the **owner of the cloned repository**: compose also mounts `./scripts` read-only at `/owner-ref`, and the script reads its uid:gid with `stat -c %u:%g /owner-ref` (`DV_UID`/`DV_GID` override it when set). This works on the plain `docker compose up` path and on any uid (the GitHub runner is 1001), so host-side deletes, `urls` and host mode never hit EACCES. On Docker Desktop the bind mount maps ownership to the host user anyway. Each service mounts only its own folder read-only at `/run/dv-secrets`; `web` and `mailpit` mount nothing. Host mode reads the masters. `urls` reads `.secrets/demo_password` directly | Secrets readable by the host user (local demo only); copies regenerate on every start |
| D39 | Order vs hold state | Expiry and cancel change only the **reservation**. An order stays `pending_payment` until a webhook decides it; the display status is derived (`pending_payment` + reservation `expired`/`released` → shown "Expired"/"Cancelled"). A later `succeeded` always goes through F6. This keeps `inventory` from writing to `payments` | Display status is a join |
| D40 | Password hashing | `node:crypto` `scrypt` (N=2^15, r=8, p=1, 16-byte salt, 64-byte key, **`maxmem: 64 MiB`**, because the 32 MiB this needs exceeds Node's default limit) + `timingSafeEqual`, stored as `scrypt$N$r$p$salt$key`. Lives in `backend/src/shared/crypto/password-hasher.ts` (built in it-2, used by the seed and by `auth`), tested with the real parameters: a standard-library KDF, not invented crypto (rule 40). Recorded in DECISIONS.md (user, 2026-12-08) | — |
| D41 | Pre-login CSRF | `@fastify/csrf-protection` `getUserInfo` returns the session id, or before login a short-lived anonymous id from the signed `dv_anon` cookie (30 min). After login rotation, `ApiClient` refetches `/api/auth/csrf` once on `403 CSRF_INVALID` (user, 2026-12-08) | One extra request after login |
| D42 | Webhook delivery log | `webhook_events` (one row per provider event id, the dedupe key, first outcome) + `webhook_deliveries` (append-only, one row per signature-valid delivery: event id, received_at, outcome). The back-office history and REQ-19/30 read `webhook_deliveries`, so 3 duplicate deliveries show as 3 rows | Two tables |
| D43 | Refund execution | Only `RefundJob` calls the provider. A claim transaction picks due `refund_pending` rows (`SKIP LOCKED`), sets `next_refund_at = now + REFUND_LEASE_MS` (a lease, 30 s > the 5 s provider timeout) and commits; then it calls `PaymentProviderPort.refund` with `Idempotency-Key: refund:<order_id>`, and writes the result. A second worker cannot pick a leased row, and mock-pay stores a result per key **only when the refund succeeded**: a repeated key after a success returns that success, a repeated key after a failure is a fresh attempt. So a lost response never double-refunds, and a failure can always be retried with the same key. F5, F6 and F8 only set `refund_pending` and `kick()` the job after commit, so the first attempt still runs within milliseconds | One more column semantics (`next_refund_at` doubles as lease) |
| D44 | Lock order | Every transaction that waits for locks takes them in this order: **order → reservation → `player_offer_quota` → `units` → `offer_stock`**. All unit rows a transaction touches are locked in **one** statement ordered by (`offer_id`, `serial`) before any counter row: F1 step 6, F2 cancel, F3 batch, F5 confirm and F5 failed release (`SELECT … FROM units WHERE reservation_id = $r ORDER BY offer_id, serial FOR UPDATE` before the `UPDATE`), and F6 step 1. So the order holds across the whole transaction, not just per statement. The one exception is F6's candidate statement and F1's "any" path: they lock more units in a second statement, which is safe only because it is `FOR UPDATE SKIP LOCKED` and never waits; do not turn either into a waiting lock. Lazy expiry runs in its own transaction before F1's (step 2a). `SKIP LOCKED` reads never wait. Confirm and release use conditional UPDATEs (`… WHERE status='active'`), so a lost race changes zero rows instead of double-counting | Documented in CLAUDE.md; a deadlock still maps to `500` + log |
| D45 | Order state pairs | Valid `(status, payment_status)` pairs, enforced by `ck_orders_state`: `pending_payment/pending`, `failed/failed`, `confirmed/succeeded`, `refund_pending/succeeded`, `refund_failed/succeeded`, `refunded/refunded`. The F5 table (§6) is keyed by `status` only | — |
| D46 | Host mode env | No env file: `scripts/host-env.mjs` exports `hostEnv(repoRoot)`, which returns the overrides with **absolute** paths (`*_FILE=<repoRoot>/.secrets/<name>`) and the port from `process.env.DV_PG_PORT ?? '5432'`. `scripts/dev.mjs` and `scripts/with-host-env.mjs <command>` pass it as the child `env`; the Vitest integration project's `setupFiles` apply it in that project's workers only. No `${}` interpolation and no cwd dependence. No dotenv dependency | One small module |
| D47 | Job single-flight | Each job tick runs inside one transaction that first calls `pg_try_advisory_xact_lock(<job key>)`; if it is not acquired the tick is skipped. The lock ends with the transaction, so a pooled connection never keeps it. An in-process `running` flag stops overlapping ticks in one process. Long work (vendor calls) happens after the claim commits (D43). A `kick()` that arrives while a tick runs sets a `rerun` flag, so the tick repeats immediately instead of dropping the kick | — |
| D48 | Dev session | **No session detection, no IPC, no pid files.** `dev` runs `scripts/dev.mjs` in the foreground of the user's own terminal and is stopped with Ctrl+C. The other subcommands never need to know about it: `seed` and `reset` always run in the migrate container against the compose PostgreSQL, which dev mode uses too; `proof` needs the Docker backend and refuses without it; `down` stops only compose. The skill does not run `dev` itself (a long-running foreground process); it prepares everything and asks the user to start it in their own terminal | Dev mode is a manual step in the skill; simplest correct design (review run 12) |
| D49 | TypeScript build | **No build step for server code.** All workspaces are ESM (`"type": "module"`); server workspaces and `shared` use `module`/`moduleResolution` `nodenext` with `.js` specifiers, the frontend uses `bundler` (it-1 tsconfig bullet). `shared` is consumed **from source**: `shared/package.json` `exports` `{".": "./src/index.ts"}`; Vite and Vitest compile it like app code, and backend and mock-pay run under `tsx` (`tsx@4.23.15`, already approved, moved to `dependencies` of `backend` and `mock-pay`) in dev, tests, migrate and production (`CMD node --import tsx backend/src/server.ts`). Typecheck is `tsc --noEmit -p <pkg>` per workspace (one root `tsconfig.base.json`, no project references, no `dist/` for server code). Only the frontend is built (Vite) | Removes the `shared/dist` staleness and build-order problems at the cost of tsx start-up time (about 0.5 s) |

### 2.2 Rule exceptions and interpretations (recorded in DECISIONS.md)

| Rule | Conflict | Resolution |
|---|---|---|
| 41 browser sessions: "Passwordless email-code authentication" | The brief wants seeded-account login | **Exception (user, 2026-12-08)**: password login, password generated per install (D11). Everything else in rule 41 is kept (hashed tokens, rotation, revoke one/all, `/auth/me`) |
| 43 service API: "no HMAC request signing without concrete requirement"; keys with "scopes, expiration, revocation, rotation" | The brief requires a "signed webhook" (§2.4); mock-pay is a local stand-in | The brief is the concrete requirement for HMAC. mock-pay accepts two keys, each stored as SHA-256 with exactly one scope: `MOCKPAY_API_KEY` (`payments:write`: `/v1/sessions`, `/v1/refunds`; held by the backend) and `MOCKPAY_DEV_KEY` (`dev:deliver`: `/dev/*` only; held by the proof container). A key used outside its scope gets `403 INSUFFICIENT_SCOPE`, and a missing or unknown key gets `401`. Rotation and revocation: delete the master key file in `.secrets/` and run `up` (`secrets-init` regenerates it and refreshes every consumer copy). Compose does not restart running services for that, so `up` hashes the consumer folders before and after `compose up` and recreates `backend` and `mock-pay` with a health wait when they changed (see the `up` row in it-13); with plain compose the README says to run that restart by hand. Rotating `pg_password` or every secret at once: `reset --all` (asks for confirmation, then `down --volumes`, deletes `.secrets/`, `up`), because PostgreSQL applies its password only when the volume is created. Rotating `demo_password`: delete it, `up`, then `seed` re-hashes the demo accounts (D11). **Partial exception:** no expiry, because it is a local mock; a real PSP key would follow rule 43 fully |
| 44 email: "`EmailProviderFactory` … `console` … `smtp` … `resend` are branches of `create()`" | `console` would log claim tokens (rule 13); no SMTP library is wanted; no real provider is in scope (Brief §7) | **Exception:** the factory shape is kept, but the branches are `memory` (tests) and `mailpit` (Mailpit HTTP send API). Production fails fast because neither is allowed there. A `resend`/`smtp` branch is future work |
| Brief §6.2 "Setup in two commands or fewer from a clean machine" | A truly clean OS has no Git or Docker, and the brief's own example is `docker compose up` | Interpretation: "clean" means Git and Docker are installed, and nothing else (no Node, no Postgres, no npm cache). Step 0 in the README and `install-prereqs` cover installing Git and Docker. After that: clone + one command |
| 60 README: no emails or passwords in the README | Brief §6.2: "The README lists the test logins" | The README lists handles (`player1`…`player10`, `admin`); the password comes from `bash scripts/dropvault.sh urls` / `scripts\dropvault.ps1 urls` run in the reader's own terminal, or from `.secrets/demo_password` |
| 13 logging: keep an error's status, code and cause (BUGBOT) vs never log PII, tokens or request data | Third-party error messages (Prisma, pg, Fastify) can embed query values or the URL | **Default (2026-12-08, after review run 20), open for correction.** Interpretation: status, code and the `cause` chain's type and code are always logged; the free-text message is logged only for the app's own `AppError` messages, a constant otherwise; no stack traces in logs, because a stack embeds the message; a 5xx logs `errorId`, type, code, cause chain and the route instead (§3 principle 11) |
| 21 HTTP API: consistent error bodies | mock-pay imitates an external payment provider | **Default (2026-12-08, after review run 22), open for correction.** mock-pay keeps a provider-style body `{error: {code}}` (for example 403 `INSUFFICIENT_SCOPE`); the backend's adapter maps it, and every backend response uses `ApiErrorSchema` |
| 13 logging: never log tokens | Brief §2.5 allows link delivery "by log" | Mailpit email instead (D20); nothing token-bearing is logged |
| 01 foundation: "No … separate deployable services without … approval"; production targets Cloudflare Pages / VPS | mock-pay, web (Caddy) and mailpit are separate containers; Brief §3.2 asks which AWS services | mock-pay stands in for an external provider (brief); web and mailpit are infrastructure, approved by the user. The AWS answer is written only; the code stays hosting-agnostic |
| 16 commits: "Use interactive rebase to clean up WIP commits" | Brief §6: "Do not squash it" | No squashing and no rebase of pushed commits; local WIP fixups only before the first push of a step |
| BUGBOT: deploy validator `validate-deploy-env-config.ts`, `vpsVaultSecretKeys` | Cloud deployment is out of scope (Brief §7) | N/A. Secrets come from files generated by `secrets-init` into `.secrets/`. `Assumption:` no deploy pipeline is built |

### 2.3 Dependencies and images (it-0, approved 2026-12-08, exact pins)

**Runtime:** `tsx@4.23.15` (backend and mock-pay, D49), `fastify@5.12.8`, `@fastify/cookie@11.1.5`, `@fastify/csrf-protection@8.0.2`, `@fastify/rate-limit@11.3.0`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, `zod@4.6.7`, `pino@10.4.0`, `react@19.3.1`, `react-dom@19.3.1`, `@mantine/core@9.9.0`, `@mantine/hooks@9.9.0`, `@mantine/dates@9.9.0`, `@mantine/notifications@9.9.0`, `dayjs@1.11.23`, `@tanstack/react-query@5.108.7`, `react-router@8.5.3`, `qrcode.react@4.2.0`.

**Dev:**
- `prisma@7.10.1`: not the `8.0.0-rc` that npm currently tags `latest`.
- `typescript@6.0.3`: typescript-eslint supports TypeScript `<6.1`, so not 7.x.
- `typescript-eslint@8.75.0`, `eslint@10.16.0`, `vitest@5.1.2`, `vite@8.4.2`, `@vitejs/plugin-react@6.3.1`, `@testing-library/react@16.3.3`, `@testing-library/user-event@14.6.14`, `jsdom@31.0.1`, `@types/pg@8.23.1`.
- Type-only (approved by the user on 2026-12-08, after review run 18): `@types/node@24.19.4` (matches Node 24; root dev dependency), `@types/react@19.3.3`, `@types/react-dom@19.3.0` (frontend).

**Removed from the first draft:** `@fastify/static`, because the backend no longer serves the SPA.

**Images:** see the pin table below; all are multi-arch (amd64/arm64), pinned per D36.

**Host tools:** Git ≥ 2.40; Docker Engine ≥ 25 (healthcheck `start_interval`) or Docker Desktop ≥ 4.30 with Compose v2 ≥ 2.24 (`--wait`, profiles); WSL2 on Windows; dev mode only: Node 24.x via `fnm` (reads `.nvmrc`).

**Images and verification tools** (resolved from Docker Hub and the PowerShell Gallery on 2026-12-08; approved with it-0; a bump is its own commit):

| Image / tool | Pin |
|---|---|
| PostgreSQL | `postgres:17.12-alpine3.25@sha256:6317944d81b1119052f9ebacec92ed738d545f44a543ab7898d083f9591db5e5` |
| Node | `node:24.23.0-alpine3.25@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54` |
| Caddy | `caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0` |
| Mailpit | `axllent/mailpit:v1.34.1@sha256:1c0beb8db617aa61841cfcbb166529a6c246f606059038e3b0bf08d609fbfb3d` |
| Alpine (secrets-init) | `alpine:3.25.0@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc` |
| gitleaks (verify, via Docker) | `zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f` |
| shellcheck (verify, via Docker) | `koalaman/shellcheck:v0.12.0@sha256:58f379f5dc85dd049c9795f66706745f7cf9c8638f5149f4a5b87c0d42de4149` |
| PSScriptAnalyzer (Windows CI only) | `Install-Module PSScriptAnalyzer -RequiredVersion 1.25.0 -Scope CurrentUser -Force` |
| Pester (Windows CI only) | `Install-Module Pester -RequiredVersion 6.3.0 -Scope CurrentUser -Force -SkipPublisherCheck` |

`Assumption:` the digests are the multi-arch index digests Docker Hub reported on 2026-12-08. it-1 verifies each one with `docker buildx imagetools inspect` and does not change a pin without a new approval.

Any package or tool beyond this list needs approval.

## 3. Security principles (non-negotiable)

1. **The database is the last line of defence.** `offer_stock` CHECKs (`available >= 0`, `reserved >= 0`, `sold >= 0`, `available + reserved + sold = total_units`) and `UNIQUE(offer_id, serial)` turn an oversell into a constraint violation.
2. **Only the signed webhook confirms a purchase.** Redirects, query strings and client calls never change payment state. An unsigned, tampered or stale (> 300 s) webhook returns `401` and writes nothing (Brief §3.1).
3. **Idempotency.** Every provider event has a unique id; processing it twice is a recorded `duplicate` delivery (D42). `confirmed`, `refund_pending`, `refunded` and `refund_failed` never change through a webhook. `failed` is final only for failures: a later `succeeded` (captured money) still goes through F6, because money-in always wins (D5). Provider calls carry idempotency keys (F4, D43).
4. **Authorization is on the server.** `/api/admin/*` uses `requireRole('admin')`. Every purchase, receipt and order read filters in SQL by `beneficiary_id = me OR buyer_id = me` and returns `404` otherwise (Brief §2.5, BUGBOT High: "a resource read … by id without checking that it belongs to the session user").
5. **Unguessable identifiers.** Receipt ids, gift tokens and session tokens are ≥ 128-bit CSPRNG values; gift and session tokens are stored only as SHA-256; public ids are never sequential.
6. **No secrets in the repo, images or README** (Brief §3.1, rules 01/60). Six secrets are generated at first start by `secrets-init` into the gitignored bind mount `.secrets/` (D38) and read through `*_FILE` paths: the webhook secret, the mock-pay API key, the mock-pay dev key, the cookie secret, the demo password, and the Postgres password.
7. **Two credential domains** (rules 41/43). Browser sessions (cookie + CSRF) for `/api/*`. The webhook signature for `/internal/webhooks/*`. The mock-pay API key for backend → mock-pay. No route accepts the other domain's credential.
8. **CSRF** on every state-changing browser route via `browserStateChangeHooks` (Origin = `WEB_ORIGIN` + `X-CSRF-Token`) → `403`.
9. **No vendor call inside a DB transaction.** Mock-pay session creation, refunds and emails run after commit; failures leave a retryable state.
10. **Input validation.** zod on every route (body, params, query) with bounds: quantity 1–10, serials ≤ limit, page size ≤ 100, search ≤ 100 chars.
11. **Logs never carry secrets or tokens.** pino `redact` covers cookies, `authorization`, `x-csrf-token`, `x-mockpay-signature`, passwords and claim tokens in log objects. Because `redact` matches keys, not URL text, the Fastify logger's `req` serializer has a fixed shape `{method, route, reqId}`: `route` is `request.routeOptions.url` (the pattern, e.g. `/api/gifts/claim/:token`), or the constant `<unmatched>` when no route matched (404, the `*` not-found handler, a 400 before routing); the raw URL and query string are never logged, and the `res` serializer logs only `statusCode`. Errors are logged by one function, `logRequestError(log, err, statusCode)`, used by the error handler, the not-found handler and the `frameworkErrors` function (Fastify 5 calls it with `(err, req, reply)`; it calls the shared error mapper and `logRequestError`, and the `req` serializer maps its unrouted request to `<unmatched>`). It logs `{type, code, statusCode, cause}`: `type` is the constructor name (or `typeof` for a non-Error throw, e.g. `object`), `code` is the response code the error mapper chose (e.g. `RATE_LIMITED`, `INTERNAL`), `libCode` is `err.code` when the thrown value has one, `statusCode` is read from any thrown value that has a numeric `statusCode` (an `Error` or a plain object such as the rate limiter's), else 500, and `cause` is the same `{type, code}` pair for each link of the `cause` chain (depth 3). The log message is `err.message` only for the app's own `AppError` subclasses, whose messages are constants written in code and never contain request input; for every other error (Fastify, Prisma, pg, `TypeError`) the message is the constant `request error <code>`, because their messages can embed the URL, query arguments or values (rule-13 exception, §2.2). For a 5xx it adds `errorId` (a random 16-hex id) and `where` (`request.routeOptions.url`, the route pattern, or `<unmatched>` when no route matched, the same value as the `req` serializer's `route`). It never logs `err.stack`: V8 builds the stack's first lines from the message, so no filter can promise to remove every message line; a developer reproduces a 5xx locally from the `errorId`, the route and the code (§2.2). `setNotFoundHandler` answers the 404 with the constant message `route not found`, so Fastify's default "Route GET:/x/abc not found" and `FST_ERR_BAD_URL` texts, which contain the path, never reach a log. Built and tested in it-1 (`logger.test.ts`). Caddy has no `log` directive, so it writes no access log.
12. **Local exposure only.** Every host port is bound to `127.0.0.1`. Caddy runs non-root with its admin API off, `-Server` removed, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, and CSP `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self' http://localhost:8081`. Mantine needs inline styles; the pay page is cross-origin.

## 4. Architecture

### 4.1 Code layout (rules 20, 30, 80, 81)

```
backend/
  prisma/{schema.prisma, migrations/, seed.ts}   prisma.config.ts
  src/
    config/index.ts                     # zod-validated env + *_FILE secrets, fail-fast
    shared/{clock,errors,db,crypto}/    # Clock (SystemClock, FakeClock), AppError types, prisma client + tx helper, PasswordHasher (D40)
    presentation/http/hooks/            # registerAppHooks, requireAuth, optionalSession, requireRole, browserStateChangeHooks (Origin + CSRF)
    presentation/http/errors/           # error-mapper.ts (setErrorHandler, setNotFoundHandler, frameworkErrors), log-request-error.ts, logger.ts (serializers), with logger.test.ts and error-mapper.test.ts beside them
    presentation/http/validation.ts     # parseOrThrow (zod safeParse → ValidationError)
    modules/<module>/{domain,application,infrastructure,presentation/http/{routes,hooks},unit,integration}/  index.ts  <module>.module.ts   # tests sit in unit/ and integration/ beside the code, not in a tests/ folder
      auth        # login, sessions, csrf token route
      catalog     # search, filters, drop state, metadata cache
      inventory   # reserve / cancel / release, quota lock, sweeper — the core
      payments    # checkout, webhook (requireWebhookSignature hook), state machine, late payment, refund retry
      purchases   # my purchases, receipts, gifts, claim, gift email outbox
      backoffice  # create drop, live stock, orders, pause/resume, refund, audit
    infrastructure/email/               # EmailProviderFactory, memory and Mailpit providers (rule 44)
    jobs/{scheduler.ts,integration/}                      # setInterval runner; each tick in a transaction with pg_try_advisory_xact_lock (D47)
    app.ts  server.ts  shutdown.ts  register-<module>-module.ts   # one per module; generated/ holds the Prisma client (gitignored)
  tests/proof/                          # the 4 proof tests (run by the proof container)
mock-pay/src/                           # sessions, pay page, signed webhook dispatcher (delay/repeat/order), refunds, /dev controls
frontend/src/
  app/        # AppProviders (Mantine theme, QueryClient), AppRoutes, AppShell, services (feature service wiring), config
  features/{auth,catalog,offer,checkout,purchases,backoffice}/{components,hooks,services,index.ts}   # gifting (send, claim page) lives in purchases
  shared/ds/  # theme.ts, DsProvider + own components: primitives (Button, Badge, Card ...), inputs, Countdown, StockMeter, SerialPicker, DateTimeRangeFilter, DvMultiSelect, DvRangeSlider
  shared/{components,hooks}/  # ErrorAlert; useDocumentVisible, useRefetchOnVisible
  shared/lib/api-client.ts   # ApiClient: credentials include, CSRF header, error mapping; feature *Api service classes use it
shared/src/   # zod request/response contracts and enums used by backend, frontend and mock-pay: index.ts (re-exports), api-error.ts (+ api-error.test.ts)
web/Caddyfile  web/Dockerfile          # Caddy serving frontend/dist
scripts/{dropvault.sh, dropvault.ps1, dev.mjs, host-env.mjs, with-host-env.mjs, check-cut.mjs, verify.mjs, sync-ai-rules.mjs}
scripts/tests/{*.test.mjs, *.Tests.ps1, helpers/{run-script,dev-stub}.mjs, fixtures/{cut,ports}/}
infra/secrets-init/secrets-init.sh      # the only secret generator (D38)
.claude/skills/verify-dropvault/SKILL.md   # the tracked copy: .cursor/ is gitignored here (DECISIONS.md, "Tracked skill path")
docker-compose.yml  .gitattributes (eol=lf for *.sh, Caddyfile, Dockerfile; crlf for *.ps1)  .nvmrc (24)
```

**Layers:** `presentation` (thin route modules, one use case each) → `application` (classes with constructor-injected ports: repositories, `Clock`, `PaymentProviderPort`, `EmailProvider`) → `domain` (pure rules: drop state, payment state machine, limit math) ← `infrastructure` (Prisma repositories with mappers, `MockPayAdapter` with injected `fetchFn`, timeouts and zod validation, `MailpitEmailProvider`). Modules depend on each other only through `index.ts`.

**Module public API:** `inventory` exports `ReserveService`, `ReleaseReservationService`, `confirmReservation(tx, id)`, `tryReReserve(tx, …)` and `ReleaseExpiredService`. `payments` calls them inside its webhook transaction. `purchases` reads confirmed orders through a `payments` read port. `catalog` exports `invalidateCatalogCache()` for `backoffice`.

**Extension points** (built once; the second implementation is out of scope): `PaymentProviderPort` (real PSP), `EmailProvider` (real email), and `stock_type` as a text CHECK column.

### 4.2 Runtime topology (D18)

| Service | Image | Host port (127.0.0.1) | Role | Lifecycle |
|---|---|---|---|---|
| `postgres` | `postgres:17.12-alpine3.25` (§2.3) | `${DV_PG_PORT:-5432}` | only data store; health check `pg_isready` | always; named volume `pgdata` |
| `secrets-init` | `alpine:3.25.0` | — | runs as root: writes missing master secrets into `./.secrets/`, refreshes the per-consumer folders, `chown`s to the repository owner read from the `/owner-ref` mount (`DV_UID`/`DV_GID` only override, D38) | one-shot; `postgres`, `migrate`, `backend`, `mock-pay` and `proof` all `depends_on: secrets-init: condition: service_completed_successfully` |
| `migrate` | backend image, `migrate` stage | — | `prisma migrate deploy` + idempotent seed | one-shot; depends on `secrets-init` (completed) and `postgres` (healthy); `backend` depends on `migrate` (`service_completed_successfully`) |
| `backend` | `node:24.23.0-alpine3.25`, multi-stage, non-root | `8080` | API, internal webhook, jobs; health `/healthz` | always |
| `mock-pay` | `node:24.23.0-alpine3.25`, multi-stage, non-root | `8081` | fake provider + pay page | always |
| `web` | `caddy:2.11.9-alpine`, non-root | `5173` | SPA + `/api/*` proxy | always |
| `mailpit` | `axllent/mailpit:v1.34.1` | `8025` (UI), SMTP not published | catches gift emails | always |
| `proof` | backend image, `test` stage | — | runs the 4 proof tests, prints the report | `profiles: [tools]`, on demand |

Dev mode (D15) runs only `secrets-init`, `postgres` and `mailpit` in Docker. The host processes read the master files in `.secrets/` through `hostEnv()` (D46). `scripts/dev.mjs` (no dependency, `child_process.spawn`) runs `backend` (tsx watch :8080), `mock-pay` (:8081) and Vite (:5173, proxy `/api` → :8080) on the host, so the URLs are the same in both modes.

## 5. Data model

| Table | Key columns | Constraints (SQL-only ones named) | Growth / retention (rule 22) |
|---|---|---|---|
| `games` | `id`, `slug`, `name` | `slug` UNIQUE | static |
| `players` | `id uuid`, `handle`, `email`, `display_name`, `password_hash`, `role` | `handle` UNIQUE, `email` UNIQUE, `ck_players_role CHECK (role IN ('player','admin'))` | seeded; no deletion feature |
| `sessions` | `token_hash` PK, `player_id` FK ON DELETE CASCADE, `expires_at`, `created_at` | index `expires_at` | 1 row per login; the purge job deletes expired rows in batches of 500 |
| `offers` | `id uuid`, `game_id`, `title`, `category`, `price_minor bigint`, `currency`, `stock_type`, `total_units`, `per_player_limit`, `opens_at`, `ends_at`, `paused_at`, `created_by` | `ck_offers_category CHECK (category IN ('currency_pack','skin','bundle','battle_pass'))`, `ck_offers_stock_type CHECK (stock_type IN ('pooled','numbered'))`, `ck_offers_price CHECK (price_minor > 0)`, `ck_offers_limit CHECK (per_player_limit >= 1)`, `ck_offers_window CHECK (ends_at > opens_at)`, `ck_offers_total CHECK (total_units BETWEEN 1 AND 100000)`, `ck_offers_numbered_total CHECK (stock_type = 'pooled' OR total_units <= 1000)` (the unit grid endpoint returns every serial, so a numbered drop stays at most 1000 cells; the create-drop zod schema in `shared/` enforces the same bound); indexes `game_id`, `opens_at`, `category`, GIN trigram on `title` (pg_trgm) | admin-created |
| `offer_stock` | `offer_id` PK/FK, `total_units`, `available`, `reserved`, `sold` | `ck_stock_nonneg CHECK (available >= 0 AND reserved >= 0 AND sold >= 0)`, `ck_stock_sum CHECK (available + reserved + sold = total_units)` | 1 per offer |
| `units` (numbered) | `id`, `offer_id`, `serial`, `status`, `reservation_id`, `order_id` | `UNIQUE (offer_id, serial)`, `ck_units_status CHECK (status IN ('free','reserved','sold'))`, `ck_units_link CHECK ((status='free' AND reservation_id IS NULL AND order_id IS NULL) OR (status='reserved' AND reservation_id IS NOT NULL AND order_id IS NULL) OR (status='sold' AND order_id IS NOT NULL))`; partial index `ix_units_free (offer_id, serial) WHERE status='free'` | N per numbered offer |
| `player_offer_quota` | `player_id`, `offer_id` | PK (`player_id`, `offer_id`); a lock row only | ≤ players × offers touched |
| `reservations` | `id uuid`, `offer_id`, `buyer_id`, `beneficiary_id`, `quantity`, `status`, `expires_at`, `released_at` | `ck_res_status CHECK (status IN ('active','confirmed','expired','released'))`, `ck_res_qty CHECK (quantity BETWEEN 1 AND 10)`; partial index `ix_res_active_expiry (expires_at) WHERE status='active'`; index (`beneficiary_id`, `offer_id`, `status`) | 1 per reserve; kept (accounting) |
| `orders` | `id uuid`, `reservation_id`, `buyer_id`, `beneficiary_id`, `offer_id`, `quantity`, `unit_price_minor bigint`, `amount_minor bigint`, `currency`, `status`, `payment_status`, `provider_session_id`, `refund_reason` (`late_sold_out` \| `late_ended` \| `late_limit` \| `admin`), `serials int[]` (numbered only: a copy of the reserved serials taken at checkout; the source of F6's preferred serials; F6 overwrites it with the serials actually sold when it fulfils with other ones, so receipts, My purchases and the admin order detail always show the units the player owns), `refund_attempts int`, `next_refund_at` nullable, `paid_at` (set when `payment_status` becomes `succeeded`, never changed afterwards), `confirmed_at`, `refunded_at`, `created_at`, `updated_at` | `reservation_id` UNIQUE, `provider_session_id` UNIQUE, `ck_orders_status CHECK (status IN ('pending_payment','confirmed','failed','refund_pending','refunded','refund_failed'))` (expiry and cancel are derived from the reservation, D39), `ck_orders_pay CHECK (payment_status IN ('pending','succeeded','failed','refunded'))`, `ck_orders_amount CHECK (amount_minor = unit_price_minor * quantity)`, `ck_orders_state CHECK ((status, payment_status) IN (('pending_payment','pending'),('failed','failed'),('confirmed','succeeded'),('refund_pending','succeeded'),('refund_failed','succeeded'),('refunded','refunded')))` (D45), `ck_orders_refund_due CHECK ((status = 'refund_pending') = (next_refund_at IS NOT NULL))` (every transition into `refund_pending` sets it, every transition out clears it), `ck_orders_paid CHECK ((payment_status IN ('succeeded','refunded')) = (paid_at IS NOT NULL))`, `ck_orders_refund_reason_set CHECK ((status IN ('refund_pending','refund_failed','refunded')) = (refund_reason IS NOT NULL))` (both sides are never NULL, so the CHECK is never unknown), `ck_orders_refund_reason_val CHECK (refund_reason IS NULL OR refund_reason IN ('late_sold_out','late_ended','late_limit','admin'))`; partial index `ix_orders_refund_due (next_refund_at) WHERE status='refund_pending'` | kept |
| `receipts` | `id text` PK (22-char base64url), `order_id`, `issued_at` | `order_id` UNIQUE | 1 per confirmed order |
| `webhook_events` | `id`, `provider_event_id`, `order_id`, `type`, `first_received_at`, `outcome`, `payload jsonb` | `provider_event_id` UNIQUE (the dedupe key), `ck_wh_outcome CHECK (outcome IN ('applied','ignored_terminal','late_fulfilled','late_refunded'))`. Only signature-valid events for a known order are stored, so neither a forged nor an early event id can block the real one | 1 per distinct event; kept (audit), 90-day purge in production noted |
| `webhook_deliveries` | `id`, `provider_event_id`, `order_id` null if unknown, `received_at`, `outcome` | append-only; `ck_wd_outcome CHECK (outcome IN ('applied','duplicate','ignored_terminal','unknown_order','amount_mismatch','late_fulfilled','late_refunded'))` (`amount_mismatch`: see DECISIONS.md, Implementation decisions, "Webhook amount or currency mismatch"); index (`order_id`, `received_at`) | 1 per signature-valid delivery; same retention |
| `gift_claims` | `id`, `order_id`, `recipient_id`, `token_hash` null until sent, `expires_at`, `claimed_at`, `email_status`, `email_attempts`, `next_attempt_at`, `revoked_at` | `order_id` UNIQUE, `token_hash` UNIQUE, `ck_gift_email CHECK (email_status IN ('pending','sent','dead'))`; partial index `ix_gift_email_due (next_attempt_at) WHERE email_status='pending'` | 1 per gift |
| `audit_log` | `id`, `actor_id`, `action`, `target_type`, `target_id`, `details jsonb`, `at` | append-only (no update/delete in code) | per admin action |

`Assumption:` no player deletion feature (seeded accounts only); FKs to players are `ON DELETE RESTRICT` (sessions `CASCADE`).

## 6. Key flows

**F1 Reserve** (`POST /api/reservations`):
1. Validate (no write). Resolve the beneficiary: self, or the gift recipient by `handle` (unknown → `404 RECIPIENT_NOT_FOUND`).
2. Read the offer (no write). If it is not open, ended or paused → `422 NOT_OPEN` / `ENDED` / `PAUSED`, and nothing has been written, so a 422-rejected request never touches stock (REQ-6). The conditional UPDATE in step 5 re-checks the same window, so a race at the boundary is still safe.
2a. Lazy expiry: `ReleaseExpiredService.forOfferAll(offerId, now)`, which runs batches of 100 in their own short transactions and repeats while a batch returns 100 rows (the same code as the sweeper, F3, lock order reservation → units → stock). It holds no quota lock, so it can never invert F1's order. A later `409` rejection may therefore have released other players' expired holds, which is correct and intended. Steps 3–7 are one transaction:
3. `INSERT … ON CONFLICT DO NOTHING` into `player_offer_quota (beneficiary, offer)`, then `SELECT … FOR UPDATE`. This serialises one beneficiary per offer. (Lazy expiry ran before this transaction, step 2a.)
4. `used` per D26 (active unexpired reservations + `confirmed` orders) for the beneficiary, computed in **one** SQL statement (`SELECT (SELECT … reservations …) + (SELECT … orders …)`), so both sums read the same snapshot and a confirm that commits between them cannot make a hold count zero times. Confirm flips the reservation and the order in the same transaction, so every snapshot sees the hold in exactly one sum. If `used + qty > per_player_limit` → `409 LIMIT_EXCEEDED`.
5. Pooled: `UPDATE offer_stock s SET available = available - $n, reserved = reserved + $n FROM offers o WHERE o.id = s.offer_id AND s.offer_id = $id AND s.available >= $n AND o.opens_at <= $now AND o.ends_at > $now AND o.paused_at IS NULL RETURNING s.*`. Zero rows → re-read for the precise error (`422 NOT_OPEN` / `ENDED` / `PAUSED`, `409 SOLD_OUT`).
6. Insert the reservation row now (`status='active'`, `expires_at = now + HOLD_MINUTES`), so `units.reservation_id` (a real FK) can reference it; any later failure rolls it back. Numbered, specific serials: first `SELECT … FROM units WHERE offer_id=$id AND serial = ANY($s) ORDER BY serial FOR UPDATE` (a fixed lock order, so overlapping requests wait instead of deadlocking), then `UPDATE units SET status='reserved', reservation_id=$r WHERE offer_id=$id AND serial = ANY($s) AND status='free' RETURNING serial`. Count ≠ requested → rollback → `409 SERIAL_TAKEN` with the taken serials. "Any": `WITH c AS (SELECT id FROM units WHERE offer_id=$id AND status='free' ORDER BY serial LIMIT $n FOR UPDATE SKIP LOCKED) UPDATE …`; fewer than n → rollback → `SOLD_OUT`. Then the counter UPDATE of step 5, including the window and pause checks.
7. Return `{reservationId, expiresAt, serverNow, serials?}`. The countdown uses `expiresAt − serverNow`, so device clock skew doesn't matter.
- *Races:* two buyers on one serial → only one UPDATE matches `status='free'`. 500 pooled buyers → the conditional UPDATE serialises on the counter row and the 51st sees `available < n`. A CHECK violation (never expected) → `500`, a log line, rollback.

**F2 Cancel** (`DELETE /api/reservations/:id`, owner): lock the reservation `FOR UPDATE`; not `active` (already `confirmed`, `expired` or `released`) → `409 RESERVATION_NOT_ACTIVE`, nothing changes; another player's reservation → `404`. Otherwise lock the reservation's units in one ordered statement (D44), release them → reservation `released`. A `pending_payment` order stays as it is (shown "Cancelled", D39). If the player still pays on the open mock-pay page, the `succeeded` webhook goes through F6: fulfil if stock is free, else refund. Money is never kept without a unit. No endpoint changes `expires_at` (Brief §2.3).

**F3 Expire** (sweeper every `SWEEPER_INTERVAL_MS`, single-flight per D47): `SELECT id FROM reservations WHERE status='active' AND expires_at <= $now ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED`; then the units of the **whole batch** in one statement, `SELECT … FROM units WHERE reservation_id = ANY($batch) ORDER BY offer_id, serial FOR UPDATE`, and free them; then one counter UPDATE per offer, in `offer_id` order (`available += Σq, reserved -= Σq`); then status `expired`. So within one transaction units are always locked in one ordered set before any counter row, as D44 requires. Orders are not touched (D39): the order stays `pending_payment` for the late path, so `inventory` never writes to `payments` and it-5 does not depend on it-6. Rule 23 outcomes: released → no longer `active`, so never picked again; a locked row is skipped and retried next tick; an error is logged once, the transaction rolls back and it retries next tick. Lazy expiry uses the same service. Tests drive it with a `FakeClock`.

**F4 Checkout** (`POST /api/reservations/:id/checkout`):
1. Transaction: lock the reservation, require `active` and unexpired, then read the existing order by `reservation_id` with a plain `SELECT` (no `FOR UPDATE`, so the reservation → order step never inverts D44) or insert it `pending_payment` with the price copy and, for numbered, the `serials` copy (`ON CONFLICT (reservation_id) DO NOTHING` makes it idempotent).
2. After commit: `PaymentProviderPort.createSession` with `Idempotency-Key: checkout:<order_id>` and `metadata.order_id`. mock-pay returns the same session for a repeated key, so a lost response followed by a retry never opens a second session. Store `provider_session_id` (a no-op if already set).
3. Return `redirectUrl` (mock-pay page). If the provider fails (timeout, 5xx, invalid response) → throw `ProviderUnavailableError` → `502 PROVIDER_UNAVAILABLE` (§8); retry is allowed while the hold is active and reuses the same key.

**F5 Webhook** (`POST /internal/webhooks/mockpay`):
1. The `requireWebhookSignature` hook checks the raw body signature and timestamp; failure → `401` with an `ApiErrorSchema` body (`WEBHOOK_SIGNATURE_INVALID`, constant message), a log line, no DB writes. Every backend route, including the internal webhook, answers errors in `ApiErrorSchema`; mock-pay stands in for an external provider and keeps its own provider-style body (`{error: {code}}`), outside rule 21's scope, which covers the backend API.
1a. For a `succeeded` event, read the order's `offer_id` without a lock and run `ReleaseExpiredService.forOfferAll(offerId, now)` (exactly as F1 step 2a), so F6 sees every expired-but-unswept hold that is not locked by another transaction. A unit held by a concurrent, still uncommitted reservation counts as taken, the same answer F1 would give at that moment.
2. Transaction: find the order by `metadata.order_id` (every mock-pay event carries it), falling back to `provider_session_id`, and lock it `FOR UPDATE`. Not found → insert a `webhook_deliveries` row `unknown_order`, **do not** touch `webhook_events`, and return `404`, so mock-pay retries with backoff and the event id is not consumed. (The order always exists before a session is created, so this only covers foreign or corrupt events.) Amount or currency differs from the order → insert a `webhook_deliveries` row `amount_mismatch`, **do not** touch `webhook_events` (the event id is not consumed), apply nothing, log an error with the event id only, and return `422 WEBHOOK_AMOUNT_MISMATCH` (DECISIONS.md, Implementation decisions, "Webhook amount or currency mismatch").
3. `INSERT webhook_events … ON CONFLICT (provider_event_id) DO NOTHING` (outcome `NULL` at insert; step 4 sets it in the same transaction, so a committed row always has one); conflict → `webhook_deliveries` row `duplicate`, `200`. Then lock the order's reservation `FOR UPDATE` (lock order D44).
4. State machine (pure domain, keyed by order `status`, D45). Every row below also writes one `webhook_deliveries` row with the outcome:
   - `pending_payment` + `succeeded` + reservation active and unexpired → `confirmReservation` (units locked in one ordered statement (D44), then `sold` with `order_id`; counters `reserved -= q, sold += q`; reservation and order `confirmed`; receipt issued; `gift_claims` row `pending` if it is a gift) → `applied`.
   - `pending_payment` + `succeeded` + reservation not active-and-unexpired (`expired`, `released`, or `active` past `expires_at`) → F6.
   - `pending_payment` + `failed` → order `failed`; release the units (locked in one ordered statement, D44) if the reservation is still `active` (D31), otherwise nothing to release → `applied`.
   - `failed` + `succeeded` (provider captured the money after reporting failure; out-of-order in the reverse direction of REQ-19) → F6 (`late_fulfilled` / `late_refunded`). Money is never kept without a unit.
   - `failed` + `failed` → `ignored_terminal`.
   - `confirmed`, `refund_pending`, `refunded` or `refund_failed` + any event → `ignored_terminal` (a refund already in progress is never interrupted).
5. After commit: if the order became `refund_pending`, `RefundJob.kick()` (D43). Gift emails are picked up by the outbox job (F7).
6. Every signature-valid event for a known order whose amount and currency match gets `200`. The order of arrival never changes the result: `confirmed` and the refund states absorb every event, and `failed` absorbs everything except a captured `succeeded`, which F6 resolves.

`confirmReservation(tx, reservationId, orderId)` runs `UPDATE reservations SET status='confirmed' WHERE id=$r AND status='active' AND expires_at > $now`; zero rows → F6 instead, so a sweeper or cancel that won the race can never be double-counted.

**F6 Late payment** (inside the F5 transaction, order and old reservation already locked). It follows D44, so the quota lock comes before any unit or counter write:
0. `INSERT … ON CONFLICT DO NOTHING` + `SELECT … FOR UPDATE` on `player_offer_quota (beneficiary, offer)`.
1. Lock the old hold's units in one ordered statement (`SELECT … FROM units WHERE reservation_id = $old ORDER BY serial FOR UPDATE`, numbered only). If the old reservation is still `active` (past `expires_at`), expire it exactly as the sweeper does (status `expired`, units freed). A `released` or `expired` one is left as is: reservations are history and never reopen.
2. Checks first, nothing written yet: the drop has ended (`now >= ends_at`, read from the offer row) → step 3 with `late_ended`; the limit re-check under the quota lock from step 0 fails (`used + q > per_player_limit`) → step 3 with `late_limit`. Then `tryReReserve(tx, order)` reserves like F1 steps 5–6 but with no window or pause predicate in its SQL (the ended check was just done above; `paused` is ignored for already-paid money): it inserts a **new** reservation row (`status='active'`, `expires_at = now + HOLD_MINUTES`, same beneficiary and quantity). Pooled: the conditional counter UPDATE (`available -= q, reserved += q … WHERE available >= q`). Numbered: `SELECT id FROM units WHERE offer_id=$id AND status='free' ORDER BY (serial = ANY(orders.serials)) DESC, serial LIMIT q FOR UPDATE SKIP LOCKED` (prefers the order's own serials, copied at checkout, never waits, so it cannot deadlock and never misses a free unit that another transaction is not holding), then the units UPDATE and the counter UPDATE. Fewer than q → step 3 with `late_sold_out` (`tryReReserve` writes nothing when stock cannot cover the quantity, so no savepoint is needed and no counter or unit change leaks). On success the order's `reservation_id` is repointed to the new row (still UNIQUE), `orders.serials` is set to the serials actually reserved, and `confirmReservation` runs on it, the same fulfil path as F5 (units `sold`, counters `reserved -= q, sold += q`, reservation and order `confirmed`, receipt, gift claim) → `late_fulfilled`. The new row is fresh, so the conditional confirm always matches.
3. Otherwise the order becomes `refund_pending` (payment `succeeded`, `paid_at` set, `refund_reason` = `late_sold_out`, `late_ended` or `late_limit` as decided above, `next_refund_at = now`) → `late_refunded`.

**Refunds (D43).** `RefundJob` runs every `REFUND_RETRY_INTERVAL_MS` = 5 s and on `kick()`, single-flight (D47), batch `max(1, floor(REFUND_LEASE_MS / PROVIDER_TIMEOUT_MS) - 1)` = 5 with the defaults (30 s lease, 5 s timeout), repeated while a batch comes back full (DECISIONS.md, Implementation decisions, "Jobs run one batch per transaction"): the claim transaction picks `status='refund_pending' AND next_refund_at <= now` with `SKIP LOCKED` and sets the lease `next_refund_at = now + REFUND_LEASE_MS`; after commit it calls `PaymentProviderPort.refund` with `Idempotency-Key: refund:<order_id>`. Rule 23 outcomes:
- success (including mock-pay answering "already refunded" for the same key) → `refunded`, `payment_status='refunded'`, no longer due
- failure → `refund_attempts += 1`, `next_refund_at = now + min(5·2^(attempts−1), 60) s`, with the provider status and code logged
- after 6 attempts (≈ 2.5 min) → `refund_failed` (`next_refund_at = NULL`, no longer due), an `error` log, a red "Refund failed" badge and filter in the back-office orders list, and a non-zero KPI tile. An admin resolves it with **Retry refund** (F8), which resets `refund_attempts = 0` and sets `refund_pending` again

The 60 s KPI is met when the provider recovers within the first attempts; `refund_failed` makes a breach visible instead of retrying forever.

**F7 Gift email and claim:**
1. The outbox job (every 5 s, single-flight) picks `gift_claims` with `email_status='pending' AND next_attempt_at <= now` (batch derived from the lease and the provider timeout as for refunds, 5 with the defaults; `SKIP LOCKED`).
2. For each: generate a fresh token, store `token_hash`, set `expires_at = now + 72 h`, commit, then `EmailProvider.send` the link `<WEB_ORIGIN>/claim/<token>` to the recipient's seeded email in Mailpit.
3. Send success → `sent`. Failure → `email_attempts += 1`, `next_attempt_at = now + 2^attempts s`, `dead` after 8 attempts, error code logged. The old hash is overwritten on retry, so only a delivered link works.
4. The recipient opens the link, logs in if needed, and the page `POST`s `/api/gifts/claim/:token` → atomic claim (`… AND revoked_at IS NULL …`, D32) → gift + receipt id (QR). The refund sets `revoked_at` on the same row, so claim and refund serialise on it. Second use → `410 ALREADY_CLAIMED`; expired → `410 EXPIRED`; `revoked_at` set → `410 REVOKED`; another logged-in user → `404`.
5. The gift is in the recipient's My purchases from confirmation, labelled "Gift from <buyer handle> — unclaimed/claimed".

**F8 Back office:**
- **Create a drop:** validate the window; one transaction creates `offers` + `offer_stock` + N `units`, writes an audit row and invalidates the catalog cache.
- **Live stock:** `no-store`, polled every 2 s.
- **Pause / resume:** `paused_at`, audit row.
- **Orders:** filter by offer/status, paginated; the detail view shows serials and webhook history.
- **Refund:** order locked; only `confirmed` → `refund_pending` (`refund_reason='admin'`, `next_refund_at = now`, audit row), then `RefundJob.kick()` → `refunded` (D43); units stay `sold`, quota freed (D26).
- **Retry refund:** only `refund_failed` → `refund_pending` with `refund_attempts = 0` and `next_refund_at = now`, audit row, `kick()`. Retry refund is part of REQ-21 and stays even if the manual-refund UI is cut (cut item 1 removes only the Refund button for confirmed orders). Any other status → `409 NOT_REFUNDABLE`.
- **KPI tile:** `GET /api/admin/kpi` returns `paidUnfulfilled` (D22) and the `refund_failed` count; shown on the Drops page. In the same transaction as `refund_pending`, a gift's `gift_claims` row gets `revoked_at = now` and `email_status='dead'` if it was not sent yet: an emailed link then returns `410 REVOKED`, and the receipt is shown as "Refunded" (it stays readable, never valid as proof of ownership).

**F9 Login:** `POST /api/auth/login {handle, password}` (CSRF token from `GET /api/auth/csrf`) → scrypt verify (D40; timing-safe; a dummy hash for unknown handles; pre-login CSRF per D41) → delete the old session cookie's row if present, create a new session (rotation) → cookie. `logout` deletes this session; `logout-all` deletes all of the player's sessions.

## 7. Configuration

Everything goes through `backend/src/config/` (zod, fail-fast), split into subset loaders so each process requires only the secrets it has (D38): `loadDbConfig()` (database settings + `DATABASE_PASSWORD_FILE`; used by `prisma.config.ts`, the Prisma client factory and the migrate service), `loadSeedConfig()` (db + `DEMO_PASSWORD_FILE` + `SEED_ON_START`), `loadProofConfig()` (db + `DEMO_PASSWORD_FILE` + `MOCKPAY_DEV_KEY_FILE` + `WEB_ORIGIN` (the Origin it sends) + `HOLD_MINUTES` (test 4) + `PROOF_BACKEND_URL` and `MOCKPAY_INTERNAL_URL`; used by the proof tests) and `loadAppConfig()` (everything the server needs). Each is one zod schema composed from shared parts. `mock-pay` has its own small config module (`mock-pay/src/config.ts`, zod, fail-fast, tested by `mp:src/config.test.ts` for the unset and invalid case of each variable in the table). `APP_ENV=local|production`. Non-secret values go in `.env.example`; secrets only as `*_FILE` paths. Every new variable gets a failing test for the unset and the invalid value first (rule 01).

| Var | Default | Secret? |
|---|---|---|
| `APP_ENV` | `local` | no |
| `DATABASE_HOST` / `DATABASE_PORT` / `DATABASE_NAME` / `DATABASE_USER` | `postgres` / `5432` / `dropvault` / `dropvault` | no |
| `DATABASE_PASSWORD_FILE` | `/run/dv-secrets/pg_password` | **yes**, generated |
| `PORT` | `8080` | no |
| `WEB_ORIGIN` | `http://localhost:5173` | no |
| `TRUST_PROXY` | `true` in compose (Caddy), `false` in dev | no |
| `HOLD_MINUTES` | `7` (1–30); compose passes `${HOLD_MINUTES:-7}` | no |
| `SWEEPER_INTERVAL_MS` / `REFUND_RETRY_INTERVAL_MS` / `EMAIL_OUTBOX_INTERVAL_MS` / `SESSION_PURGE_INTERVAL_MS` | `5000` / `5000` / `5000` / `3600000` | no |
| `CSRF_RATE_LIMIT_PER_MIN` | `300` (1–10000) | no |
| `OFFERS_RATE_LIMIT_PER_MIN` | `300` (1–10000) | no |
| `REFUND_LEASE_MS` | `30000` (must exceed the 5 s provider timeout) | no |
| `CATALOG_CACHE_TTL_MS` | `30000` | no |
| `GIFT_CLAIM_TTL_HOURS` | `72` | no |
| `SESSION_TTL_HOURS` | `12` | no |
| `WEBHOOK_TOLERANCE_SECONDS` | `300` | no |
| `WEBHOOK_SIGNING_SECRET_FILE` | `/run/dv-secrets/webhook_secret` | **yes** |
| `MOCKPAY_API_KEY_FILE` | `/run/dv-secrets/mockpay_api_key` | **yes** |
| mock-pay / proof `MOCKPAY_DEV_KEY_FILE` | `/run/dv-secrets/mockpay_dev_key` | **yes** |
| `COOKIE_SECRET_FILE` | `/run/dv-secrets/cookie_secret` | **yes** |
| `DEMO_PASSWORD_FILE` (seed only) | `/run/dv-secrets/demo_password` | **yes** |
| `MOCKPAY_INTERNAL_URL` / `MOCKPAY_PUBLIC_URL` | `http://mock-pay:8081` / `http://localhost:8081` | no |
| `EMAIL_PROVIDER` | `mailpit` (`memory` in tests; production refuses both) | no |
| `MAILPIT_API_URL` / `EMAIL_FROM` | `http://mailpit:8025` / `drops@dropvault.local` | no |
| `SEED_ON_START` (migrate service) | `true`; refused when `APP_ENV=production` | no |
| mock-pay `API_WEBHOOK_URL` | `http://backend:8080/internal/webhooks/mockpay` | no |
| mock-pay `PORT` / `WEB_ORIGIN` / `MOCKPAY_PUBLIC_URL` | `8081` / `http://localhost:5173` (redirect target after paying) / `http://localhost:8081` (its pay-page Origin check) | no |
| proof `PROOF_BACKEND_URL` | `http://backend:8080` | no |
| mock-pay `SLOW_DELAY_MS` | `30000`; compose passes `${SLOW_DELAY_MS:-30000}` | no |
| mock-pay `DEV_CONTROLS` | `true` (the replay panel and `/dev/*` exist only in the mock) | no |
| compose `DV_PG_PORT` | `5432` (change if the port is taken) | no |
| compose `DV_UID` / `DV_GID` | unset: `secrets-init` uses the owner of the repository checkout (D38); set only to override | no |

Boot fails if a secret file is missing or shorter than 32 bytes (the demo password: 16 bytes, base32 so it is easy to type). In containers `*_FILE` points at `/run/dv-secrets/<name>` (each service sees only its own folder, D38), and the container-DNS defaults above apply.

**Host mode (dev mode and CI integration, D46).** `hostEnv(repoRoot, {secretsDir})` in `scripts/host-env.mjs` (JSDoc types plus `host-env.d.mts`, so TypeScript callers need no `allowJs`) returns `TRUST_PROXY=false`, `DATABASE_HOST=localhost`, `DATABASE_PORT=<DV_PG_PORT or 5432>`, `MOCKPAY_INTERNAL_URL=http://localhost:8081`, `MAILPIT_API_URL=http://localhost:8025`, `API_WEBHOOK_URL=http://localhost:8080/internal/webhooks/mockpay` and every `*_FILE=<secretsDir, default <absolute repo root>/.secrets>/<name>`. `repoRoot` comes from the module's own location (`fileURLToPath(new URL('..', import.meta.url))`), never from the cwd. `scripts/dev.mjs` and the wrapper `scripts/with-host-env.mjs <command…>` pass the result as the child processes' `env`. In Vitest the `integration` project applies it through its own `setupFiles` (run inside that project's workers only), never in `globalSetup`, so the `unit` config tests in the same run keep their own env. The config loaders take an explicit `env` argument (default `process.env`), and the config tests always pass a fixture object. Host-side package scripts that touch the database (`db:migrate`, `db:seed`, `demo:reset`) are invoked as `node scripts/with-host-env.mjs npm run <script>` by the `dev` subcommand; in Docker mode the `seed` and `reset` subcommands run them in the migrate image: `docker compose run --rm migrate npm run db:seed` (or `demo:reset`), so no host Node is needed. No env file, no interpolation, no dotenv. `.env` and `.secrets/` are gitignored. Tested by `scripts/tests/host-env.test.mjs` (run from `backend/` as cwd and with `DV_PG_PORT=15432`: absolute paths, the port, and `config` parses the result).

## 8. HTTP API

JSON bodies; every route validates its params, query and body with zod through one helper, `parseOrThrow(schema, value)` (`backend/src/presentation/http/validation.ts`), which calls `safeParse` and throws `ValidationError` (an `AppError`: 400, `VALIDATION_FAILED`, `fields` = the issue paths); Fastify's ajv is not used for request schemas, so no type provider is needed; errors as `{error: {code, message, errorId?, fields?}}`, defined once as `ApiErrorSchema` (zod) in `shared/src/api-error.ts`: a 4xx from an `AppError` carries its code and constant message; every other 4xx is mapped by status to a constant code and message, never the library's text: 400 `VALIDATION_FAILED` "Invalid request" (from `ValidationError` with `fields`, the paths of the failing fields only, never their values; Fastify's own 400s for bad JSON (`FST_ERR_CTP_*`) and bad URLs carry no `fields`), 401 `UNAUTHENTICATED`, 403 `FORBIDDEN` (the CSRF plugin's errors, recognised by `err.code` starting with `FST_CSRF_`, map to `CSRF_INVALID`; the Origin check in `browserStateChangeHooks` throws its own `AppError` `ORIGIN_INVALID` (403)), 404 `NOT_FOUND`, 413 `PAYLOAD_TOO_LARGE`, 415 `UNSUPPORTED_MEDIA_TYPE`, 429 `RATE_LIMITED` (no `errorResponseBuilder`: the plugin's default throws an error with `statusCode: 429`, which this status mapping turns into the body), any other 4xx `BAD_REQUEST`; a 5xx from an `AppError` (the only one is `ProviderUnavailableError`: 502 `PROVIDER_UNAVAILABLE`, "The payment provider is unavailable, try again") keeps its code and constant message and adds `errorId`; every other 5xx carries the constant `{code: 'INTERNAL', message: 'Something went wrong', errorId}`; neither ever carries `err.message` (rule 21); `errorId` is the id the server logged. The frontend `ApiClient` parses every error body with `ApiErrorSchema` into an `ApiError` (`code`, `message`, `errorId`), and the generic error view shows "Reference: <errorId>" when present; session cookie `dv_session`. "CSRF" means `browserStateChangeHooks` (Origin + `X-CSRF-Token`). Caddy proxies only `/api/*`.

| Route | Auth | CSRF | Rate limit | Notes |
|---|---|---|---|---|
| `GET /api/auth/csrf` | — | — | `CSRF_RATE_LIMIT_PER_MIN` per IP (default 300: the proof run needs about 80 from one container IP; still bounds abuse) | token bound to the session, or before login to the anonymous `dv_anon` id (D41); `no-store` |
| `POST /api/auth/login` | — | yes | 10/min per IP+handle | F9; generic `401 INVALID_CREDENTIALS` |
| `POST /api/auth/logout`, `POST /api/auth/logout-all` | requireAuth | yes | 30/min per session | rule 41 revoke one/all |
| `GET /api/auth/me` | requireAuth | — | — | frontend auth source of truth |
| `GET /api/games`, `GET /api/offers`, `GET /api/offers/:id` | — | — | `GET /api/offers` only: `OFFERS_RATE_LIMIT_PER_MIN` per IP (default 300; DECISIONS.md, "Rate limit on the catalog list") | `q, gameIds[], category, priceMin, priceMax, state, opensFrom, opensTo, page, pageSize, sort`; metadata cached, stock fresh |
| `GET /api/offers/:id/stock`, `GET /api/offers/:id/units` | optional session | — | — | `no-store`; `serverNow`; units carry a `mine` flag |
| `POST /api/reservations` | requireAuth | yes | — (production: per-player token bucket, see DECISIONS) | F1 |
| `GET /api/reservations/:id`, `DELETE /api/reservations/:id` | owner | yes (DELETE) | — | F2 |
| `POST /api/reservations/:id/checkout` | owner | yes | — | F4 |
| `GET /api/orders/:id`, `GET /api/me/purchases`, `GET /api/receipts/:id` | buyer/beneficiary (admin for receipts) | — | — | `404` otherwise; order and purchase DTOs (zod contracts in `shared/`) carry `status`, `refundReason` (`late_sold_out` \| `late_ended` \| `late_limit` \| `admin` \| `null`) and `serials`; the frontend maps `refundReason` to the player text in one function, `refundMessage()` |
| `POST /api/gifts/claim/:token` | requireAuth (recipient) | yes | 20/min per session (DECISIONS.md, "Gift claim tokens") | F7 |
| `POST /api/admin/drops`, `GET /api/admin/drops`, `GET /api/admin/drops/:id/stock` | requireRole admin | yes (POST) | — | F8 |
| `POST /api/admin/drops/:id/pause` / `resume` | admin | yes | — | D21 |
| `GET /api/admin/orders`, `GET /api/admin/orders/:id`, `POST /api/admin/orders/:id/refund`, `POST /api/admin/orders/:id/refund-retry` | admin | yes (POST) | — | `webhook_deliveries` history; `status=refund_failed` filter; D23, F8 |
| `GET /api/admin/kpi` | admin | — | — | `{paidUnfulfilled, refundFailed}` (D22); `no-store` |
| `POST /internal/webhooks/mockpay` | requireWebhookSignature | n/a (not a browser route) | none: the HMAC is the only protection (D30; DECISIONS.md, "No rate limit on the internal webhook route") | F5; `200` for every known order, `404` for an unknown one (mock-pay retries), `422 WEBHOOK_AMOUNT_MISMATCH` when amount or currency differs |
| `GET /healthz` | — | — | — | DB ping |
| mock-pay `POST /v1/sessions`, `POST /v1/refunds` | Bearer `MOCKPAY_API_KEY` (stored hashed, scope `payments:write`) | — | — | server-to-server; `Idempotency-Key` required, a repeated key returns the first result |
| mock-pay `GET /pay/:id`, `POST /pay/:id/{succeed,fail,slow}` | — | Origin must be `MOCKPAY_PUBLIC_URL` (blocks drive-by posts from other pages) | — | the pay page → 303 to `WEB_ORIGIN/checkout/:orderId/result` |
| mock-pay `POST /dev/refunds/fail-next` | dev controls on + Bearer `MOCKPAY_DEV_KEY` | — | — | `{count}`: the next N refund calls fail with `503` (to show the refund retry and `refund_failed` live) |
| mock-pay `POST /dev/sessions/:id/deliver` | dev controls on + Bearer `MOCKPAY_DEV_KEY` (scope `dev:deliver`; the payments key → 403) | — | — | `{events:[{type, delayMs}], repeat}`: duplicates, late, out of order (Brief §2.4); only the proof container has the dev key |

## 9. Requirements

### 9.1 Functional requirements (EARS / ISO/IEC/IEEE 29148)

Subject: "the system" is the DropVault deliverable, meaning the running stack together with its repository (scripts, skill, docs). Markers: `[never cut]` = protected under time pressure; `[cuttable]` = on the §1 cut list. Unmarked REQs are never cut either: they are the brief's "Must work" items, its required written KPI (REQ-21, D22), and REQ-34, which rule 42 requires.

**Catalog**
- REQ-1: The system shall seed 3 games, 150 ± 10 offers across all four categories and both stock types, and at least 2 drops whose opening time falls 3–15 minutes after the seed's own clock reading (recorded as `seededAt` in the seed output).
- REQ-2: The system shall present, for each offer, its game, category, price, opening time, derived drop state (upcoming, live, sold out, ended) and remaining stock.
- REQ-3: WHEN a player applies any combination of search text, games (multi-select), category, price range, drop state and opening-time range THEN the system shall return only the offers matching all applied criteria.
- REQ-4: The system shall provide the opening-time filter as one control in which both the from and the to date + time are picked inside the same component.
- REQ-5: WHILE a drop is upcoming, the system shall show a countdown to its opening time.
- REQ-6: IF a reservation is requested before the drop opens, after it ends, or while it is paused, THEN the system shall reject it without changing stock.
- REQ-7 [never cut]: The system shall serve offer metadata from a cache keyed by the normalised filter query, invalidated on any back-office write, and shall never cache stock, reservations, orders, receipts or sessions.
- REQ-8 [never cut]: WHILE a player views the catalog or an offer page, the system shall refresh the displayed stock at least every 2 seconds without reloading the page.

**Stock and reservation**
- REQ-9: The system shall never let sold + reserved units exceed the total stock of a pooled drop, under any number of concurrent requests.
- REQ-10: The system shall sell each serial of a numbered drop at most once, letting the player pick a specific serial from a grid or take "any available".
- REQ-11: WHEN a reservation succeeds THEN the system shall hold the units for `HOLD_MINUTES` (default 7) and show the player a countdown to expiry.
- REQ-12: The system shall expose no route or field that changes a reservation's `expires_at` after creation, and a new reservation by the same player shall not alter an existing one.
- REQ-13: WHEN a multi-unit reservation cannot be satisfied in full THEN the system shall reserve no units.
- REQ-14: The system shall enforce the per-player purchase limit stored on the offer (set in the back office) for the beneficiary, counting active holds and confirmed purchases, even under many parallel requests from one player.
- REQ-15: WHEN a reservation reaches its expiry time without a confirmed payment THEN the system shall return its units to stock so that any player can reserve them.

**Checkout and webhook**
- REQ-16: WHEN a player checks out a reservation THEN the system shall redirect to the mock provider's pay page offering succeed, fail and slow.
- REQ-17: The system shall confirm a purchase only on receipt of a validly signed `succeeded` webhook and never on the browser redirect.
- REQ-18: IF a webhook's signature is missing, invalid or outside the tolerance window THEN the system shall reject it and change no payment, order or stock data.
- REQ-19: WHEN the same webhook is delivered several times, late, or out of order THEN the system shall produce exactly one outcome per payment and keep stock correct.
- REQ-20: WHEN a `succeeded` webhook arrives after the reservation expired THEN the system shall fulfil the order if the drop has not ended and units can be re-reserved within the limit, and otherwise refund the payment and show the player that it was refunded and why (sold out, drop ended, or purchase limit reached).
- REQ-21: The system shall bring every succeeded payment to a `confirmed` or `refunded` order within 60 seconds while the provider's refund API is available, and IF refunds keep failing THEN the system shall mark the order `refund_failed` after 6 attempts, flag it in the back office with a retry action, and count it in the back-office KPI tile (own KPI).

**Players**
- REQ-22: The system shall let seeded players and admins log in by handle with the per-install demo password, rotate the session on login, and support logging out of the current session or all sessions.
- REQ-23: The system shall show the logged-in player's purchases with offer, quantity or serials, time, status and a receipt.
- REQ-24: The system shall give every confirmed order a receipt with a 128-bit random identifier and render a QR code encoding it.
- REQ-25: WHEN a player buys for another player ID THEN the system shall count the units toward the recipient's limit, list the purchase in the recipient's My purchases, and email the recipient a claim link via the local mail catcher.
- REQ-26: The system shall make a gift claim link unguessable, expiring after `GIFT_CLAIM_TTL_HOURS`, and usable only once, showing the gift and its receipt QR.
- REQ-27: IF a player requests another player's purchases, orders or receipts THEN the system shall respond as if the resource does not exist.

**Back office**
- REQ-28: WHEN an admin submits offer details, stock type and quantity, price, opening time, end time and per-player limit THEN the system shall create the drop.
- REQ-29: WHILE a drop is live, the system shall show in the back office its available, reserved and sold counts, refreshed every 2 seconds.
- REQ-30: The system shall list in the back office orders with player, quantity or serials, time, payment status and webhook delivery history.
- REQ-31: IF a non-admin calls any back-office endpoint THEN the system shall respond `403` (`401` without a session), regardless of the UI.
- REQ-32 [never cut]: WHEN an admin pauses a live drop THEN the system shall reject new reservations until it is resumed, while existing holds can still be paid.
- REQ-33 [cuttable]: WHEN an admin refunds a confirmed order THEN the system shall mark it refunded via the provider, keep its units sold, free the beneficiary's quota, revoke any gift claim link of that order, and write an audit entry.
- REQ-34: IF a state-changing browser request lacks a valid CSRF token or allowed Origin THEN the system shall reject it with `403` and change nothing.

**Design system**
- REQ-35: The system shall render its UI through its own themed component layer on top of Mantine, with no screen showing Mantine's default theme.
- REQ-36: The system shall provide a serial picker that shows free, reserved-by-others, reserved-by-me and sold states and be fully operable with the keyboard (arrow keys, Home/End, Enter/Space).
- REQ-37: The system shall provide a date-time range filter that lets the user pick start and end date and time inside one popover component.

**Setup, verify skill and delivery**
- REQ-38 [never cut]: The system shall start on a clean Windows, macOS or Linux machine that has Git and Docker in at most two commands (`docker compose up -d --wait`, or the `up` subcommand of the setup script), in under 10 minutes.
- REQ-39 [never cut; its Node clause goes with the `dev` cut]: WHEN the `doctor` subcommand or the verify skill runs THEN the system shall report, per prerequisite (Git, Docker engine ≥ 25 running, Compose v2 ≥ 2.24, WSL2 on Windows, free ports 5173/8080/8081/8025 and `DV_PG_PORT` (default 5432), disk ≥ 4 GB, Node 24 for dev mode), whether it is OK, and for each missing item print the exact install command for the detected OS.
- REQ-40 [never cut]: WHEN the user confirms the installation of a missing prerequisite THEN the system shall run the printed OS-specific command through its setup scripts, and shall never install anything without that confirmation.
- REQ-41 [never cut; the `dev` variant cuttable]: WHEN the stack is started by the scripts or the skill THEN the system shall install dependencies (image build, or `npm ci` in dev mode), migrate, seed, start backend, frontend, mock provider and mail catcher, wait until they are healthy, and print the frontend, backend, mock-pay and Mailpit URLs plus the test login handles and (on an interactive terminal only) the demo password.
- REQ-42 [never cut]: The system shall include in its repository `.claude/skills/verify-dropvault/SKILL.md` (generated from `.cursor/skills/verify-dropvault/`), which performs REQ-39 to REQ-41 and then, in Docker mode, runs the four proof tests against the running stack, printing a pass/fail report with available/reserved/sold numbers (in dev mode it offers to switch to Docker mode for the proof run, because the proof container needs the Docker stack).
- REQ-43 [never cut; the `dev` subcommand cuttable]: The system shall provide setup scripts `scripts/dropvault.sh` and `scripts/dropvault.ps1` with the same subcommands (`doctor, install-prereqs, up, dev, seed, reset [--all [--yes]], urls, proof, logs, down`) with the same exit codes on Windows, macOS and Linux: 0 OK, 1 proof failed, 2 missing prerequisite (`doctor`) or an install command failed (`install-prereqs`), 3 port conflict (including a dev session already holding 5173/8080/8081), 4 user action needed (reboot, re-login, Docker first run), 5 declined, 6 stack start failed (`up`, `dev`) or the Docker backend is not running (`proof`), 7 elevation needed (the command is printed for the user to run in an admin or sudo shell), 8 nothing installable (`install-prereqs --item` named a report-only or unknown item, or without `--item` every missing item is report-only; the advice or the valid ids are printed), 9 usage error (an unknown subcommand or flag, a missing flag value, or a bad test-only `DV_CHECK_PORTS`; the usage text is printed), 10 unexpected script error (a bug or an unforeseen failure in any subcommand; the message and line are printed; the skill stops and shows them). When several apply, doctor returns the lowest non-zero code, so a missing prerequisite (2) wins over a port conflict (3); a usage error (9) is raised at parse time, before any check, so it is never combined with them.
- REQ-44 [never cut]: The system shall provide a README that lets a reader with no prior setup install the prerequisites, dependencies and seed data and start the system in at most 3 steps per OS, either by running the listed commands or by invoking the verify skill, and that documents dev mode (or, if the `dev` cut fired, says so), test logins (handles only), the demo script, troubleshooting and what was cut.
- REQ-45 [never cut]: The system shall include in its repository `DECISIONS.md` (the 7 decisions, the written KPIs, scale, security, rule exceptions, AI workflow with one "Claude was wrong" example), `AI_LOG.md` (prompts word for word, in order) and a DropVault section in `CLAUDE.md`.
- REQ-46 [never cut]: The system shall keep its repository free of secrets and its commit history real and unsquashed.

### 9.2 Acceptance criteria (Gherkin)

```gherkin
Feature: Catalog
  Scenario: REQ-1 seed
    Given a fresh database
    When the migrate service runs with SEED_ON_START=true
    Then there are 3 games and between 140 and 160 offers
    And at least 2 offers have opens_at between seededAt+3min and seededAt+15min
    And a second seed run creates no duplicates

  Scenario: REQ-2 offer fields
    When GET /api/offers is called on the seeded catalog
    Then every item has game, category, priceMinor, opensAt, state and remaining

  Scenario: REQ-3 combined filters
    Given offers in games A,B,C with mixed categories and prices
    When I filter gameIds=[A,B], category=skin, price 100..500, state=live, opens between t1 and t2, q="dragon"
    Then every returned offer matches all six criteria and no matching offer is missing

  Scenario: REQ-4 single date-time range control
    When I open the opening-time filter and pick from date, from time, to date and to time
    Then all four values are chosen inside one popover and no separate time input exists next to it

  Scenario: REQ-5 countdown
    Given an offer opening in 90 seconds
    When I view the catalog
    Then its card shows a countdown that reaches 00:00 and the state turns live

  Scenario: REQ-6 reserve outside the window
    Given an upcoming offer
    When a player POSTs a reservation
    Then the response is 422 NOT_OPEN and offer_stock is unchanged

  Scenario: REQ-7 cache never holds stock
    Given GET /api/offers was served from cache
    When a unit is reserved
    Then the next GET /api/offers shows the new remaining count
    And after an admin creates a drop the next GET /api/offers includes it

  Scenario: REQ-8 live stock for players
    Given an offer page is open
    When another player reserves a unit
    Then the remaining stock decreases within 2 seconds without a page reload

Feature: Inventory
  Scenario: REQ-9 KPI no oversell pooled
    Given a live pooled drop with 50 units and limit 100
    When 500 reserve-and-pay attempts run in parallel from 10 players
    Then exactly 50 orders are confirmed
    And offer_stock is available=0, reserved=0, sold=50

  Scenario: REQ-10 KPI no double serial
    Given a live numbered drop with serial #7 free
    When 20 parallel requests from 10 players reserve serial #7 and pay
    Then exactly 1 reservation succeeds and serial #7 is sold once
    And "any available" returns a free serial

  Scenario: REQ-11 hold and countdown
    Given HOLD_MINUTES=7
    When a reservation succeeds at T
    Then expiresAt equals T+7min and the UI shows a countdown

  Scenario: REQ-12 no extension
    Given an active reservation and the registered route table
    When the route table is inspected and the same player reserves the same offer again
    Then no route accepts expires_at or an extend/renew action
    And the existing reservation's expires_at is unchanged

  Scenario: REQ-13 all-or-nothing
    Given serial #3 is reserved by someone else
    When I reserve serials #2, #3 and #4
    Then the response is 409 SERIAL_TAKEN and #2 and #4 remain free

  Scenario: REQ-14 KPI limit under parallel requests
    Given a live drop with per_player_limit=2 set by the admin
    When one player fires 20 parallel 1-unit reservation requests
    Then at most 2 succeed and the rest get 409 LIMIT_EXCEEDED

  Scenario: REQ-15 KPI reservation expiry with controlled clock
    Given a FakeClock and player A holding the last unit
    When the clock advances HOLD_MINUTES + 1 second and the sweeper runs once
    Then the unit is back in stock and player B reserves it successfully

Feature: Payments
  Scenario: REQ-16 redirect to pay page
    When I check out an active reservation
    Then I am redirected to the mock-pay page with Succeed, Fail and Slow buttons

  Scenario: REQ-17 redirect never confirms
    Given I chose Succeed but the webhook has not been delivered
    When the browser lands on the result page
    Then the order is still pending_payment

  Scenario: REQ-18 tampered webhook
    When a webhook arrives with a wrong signature, no signature, or a timestamp 10 minutes old
    Then the response is 401 and no order, stock or webhook_events row changes

  Scenario: REQ-19 KPI webhook correctness
    Given a pending order for 1 unit
    When "succeeded" is delivered 3 times and then "failed" is delivered
    Then exactly 1 order is confirmed, sold=1
    And the order's delivery history has 4 rows: applied, duplicate, duplicate, ignored_terminal

  Scenario: REQ-20 late payment
    Given an expired reservation whose unit was sold to another player
    When a valid "succeeded" webhook arrives
    Then the order becomes refunded and My purchases shows "Payment refunded - sold out"
    And a late payment on a drop that has ended is refunded with "Payment refunded - drop ended", and one that would exceed the limit with "Payment refunded - purchase limit reached"
    But if a unit is still free the order is confirmed instead
    And a "succeeded" webhook for a reservation the player cancelled goes through the same path

  Scenario: REQ-21 own KPI paid-but-unfulfilled
    Given the provider refund call fails once (mock-pay `/dev/refunds/fail-next`)
    When the refund job runs
    Then the order is refunded within 60 seconds of the webhook
    And when the provider keeps failing the order becomes refund_failed after 6 attempts and is no longer retried
    And the back-office KPI tile shows refundFailed=1 and the order carries a "Refund failed" badge
    And when the admin clicks Retry refund and the provider has recovered, the order becomes refunded and the tile returns to 0

Feature: Players
  Scenario: REQ-22 login and sessions
    Given the handle "player1" and the password printed by the urls subcommand in my own terminal
    When I log in
    Then GET /api/auth/me returns player1 with role player and the session id differs from the pre-login one
    And after logout-all every session of player1 returns 401

  Scenario: REQ-23 my purchases
    Given I have a confirmed numbered order
    When I open My purchases
    Then I see offer, serial, time, status and a receipt

  Scenario: REQ-24 receipt QR
    Given a confirmed order
    Then its receipt id is 22 base64url chars from 16 random bytes
    And the QR decodes to "dropvault:receipt:<id>"

  Scenario: REQ-25 gift counts for the recipient
    Given limit=1 and player2 already owns 1 unit
    When player1 gifts 1 unit to player2
    Then the response is 409 LIMIT_EXCEEDED
    And when player2 owns 0 the gift succeeds, appears in player2's purchases, and the EmailProvider sends one email to player2 with a claim link
    And in the running stack that email is visible in Mailpit

  Scenario: REQ-26 claim link single-use and expiring
    When the recipient claims the link
    Then the gift and receipt QR are shown
    And a second claim returns 410 ALREADY_CLAIMED
    And a claim after 72 hours returns 410 EXPIRED
    And no log line contains the token

  Scenario: REQ-27 isolation
    When player2 requests player1's order id and receipt id
    Then both return 404

Feature: Back office and security
  Scenario: REQ-28 create drop
    Given I am an admin
    When I create a numbered drop of 300 units opening in 5 minutes with limit 2
    Then it appears in the catalog as upcoming with 300 remaining and 300 serials

  Scenario: REQ-29 live stock view
    When players reserve and buy on a live drop
    Then the admin stock view updates available, reserved and sold within 2 seconds

  Scenario: REQ-30 orders with webhook history
    Given an order that received 4 webhook deliveries
    When the admin opens it
    Then player, quantity or serials, time, payment status and all 4 deliveries with outcomes are shown

  Scenario: REQ-31 role protection
    Given I am logged in as a player
    When I call GET /api/admin/orders directly
    Then the response is 403

  Scenario: REQ-32 pause
    Given a live drop and a player with an active hold
    When the admin pauses the drop
    Then new reservations get 422 PAUSED and the existing hold can still be paid

  Scenario: REQ-33 manual refund
    Given a confirmed 1-unit order with limit 1
    When the admin refunds it
    Then the order is refunded, sold is unchanged, an audit row exists, and the player can reserve again
    And if the order was a gift, its claim link returns 410 REVOKED

  Scenario: REQ-34 CSRF
    Given a logged-in player
    When POST /api/reservations is sent without X-CSRF-Token, or with a foreign Origin
    Then the response is 403 and offer_stock is unchanged

Feature: Design system
  Scenario: REQ-35 themed layer
    Given the built frontend
    When the theme test and an import check run
    Then pages import components from src/shared/ds and the theme overrides primary color, radius and font family

  Scenario: REQ-36 serial picker keyboard
    Given cells in all four states
    When I use arrow keys, Home/End and Space
    Then focus moves across cells, only free or mine cells toggle, and each state has a distinct visual and accessible name

  Scenario: REQ-37 date-time range
    When I pick start and end dates and both times in the same popover
    Then the filter emits {from, to} as ISO date-times and rejects to < from

Feature: Setup and delivery
  Scenario Outline: REQ-38 clean machine start
    Given a clean <os> machine with Git and Docker running
    When I clone the repo and run "<command>"
    Then http://localhost:5173 serves the app within 10 minutes
    Examples:
      | os      | command                                      |
      | Windows | powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 up |
      | macOS   | bash scripts/dropvault.sh up                  |
      | Linux   | docker compose up -d --wait                   |

  Scenario: REQ-39 doctor
    Given Docker is installed but not running and port 8080 is taken by another program
    When I run the doctor subcommand
    Then it lists Git OK, Docker FAIL "engine not running" with the OS start command, port 8080 FAIL with the owning process
    And it exits with code 2
    But a port held by this project's own running containers is reported "in use by dropvault (OK)" 

  Scenario: REQ-40 confirmed install only
    Given Git is missing on macOS
    When I run the install-prereqs subcommand and answer "n"
    Then nothing is installed, the printed command is "brew install git", and the exit code is 5
    And when I answer "y" (or the skill passes --item git --yes after asking me) the command runs and doctor reports Git OK
    And on an interactive Linux terminal a sudo step prompts for the password and runs
    But when there is no terminal (the skill) and sudo needs a password, it prints the command and exits 7 without running it

  Scenario: REQ-41 start and print URLs
    When I run the up subcommand
    Then images build, migrate and seed complete, all services are healthy
    And it prints http://localhost:5173, http://localhost:8080, http://localhost:8081, http://localhost:8025, the handles, and on an interactive terminal the demo password

  Scenario: REQ-42 verify skill
    Given a machine with the repo and Claude Code
    When the user runs /verify-dropvault
    Then the skill runs doctor, asks before any install, starts the stack (in dev mode it asks the user to run dev in their own terminal and then checks the three health URLs), prints the URLs
    And in Docker mode prints PASS/FAIL for the 4 proof tests with available/reserved/sold numbers
    And in dev mode it offers to switch to Docker mode and then runs the proof tests

  Scenario: REQ-43 script parity
    When the parity test parses both scripts
    Then they declare the same subcommands, flags and exit codes
    And the exit-code tests show: an unknown subcommand → 9 and an injected unexpected failure → 10, in both scripts
    And the exit-code tests show: proof with the stack down → 6, a failed install command → 2, reset --all declined, or without a terminal and without --yes → 5, install-prereqs --item disk → 8, and install-prereqs with only low disk space missing → 8
    And urls prints the password only on a terminal or with --show-password, and never with --json

  Scenario Outline: REQ-44 README quick start
    Given the README quick-start section for <os>
    When a reader follows its steps in order
    Then the stack is running and logins work after at most 3 steps
    Examples:
      | os      |
      | Windows |
      | macOS   |
      | Linux   |

  Scenario: REQ-45 docs present
    Given the repository at the end of it-14
    When check-docs runs
    Then DECISIONS.md has sections for the 7 decisions, Caching, Latency, Scale, Security, Rule exceptions, Own KPI and AI workflow
    And AI_LOG.md exists and CLAUDE.md has a DropVault section

  Scenario: REQ-46 no secrets
    When gitleaks scans the repo and its history
    Then no secret is found and the history has at least one commit per iteration with no squash
```

### 9.3 Non-functional requirements (ISO/IEC 25010:2023)

| Id | Category | Requirement |
|---|---|---|
| NFR-1 | Functional suitability / correctness | Inventory invariants hold under concurrency, enforced by DB constraints and proven by tests |
| NFR-2 | Performance efficiency / time behaviour | Local targets: catalog p95 ≤ 150 ms; reserve p95 ≤ 100 ms and p99 ≤ 300 ms at 100 req/s on one instance. Production view in DECISIONS |
| NFR-3 | Reliability / fault tolerance | Expiry, refunds and gift emails converge after a restart (DB-driven jobs, single-flight locks); webhook processing is idempotent |
| NFR-4 | Security / integrity, confidentiality, authenticity | §3; HMAC webhooks; server-side RBAC; CSRF; ≥ 128-bit tokens; loopback-only ports |
| NFR-5 | Maintainability / modularity, testability | Rule-20 layering; injected Clock and ports; ≤ 300 lines/file, ≤ 50 lines/function |
| NFR-6 | Interaction capability / accessibility | WCAG 2.2 AA for SerialPicker and DateTimeRangeFilter (EN 301 549 §9): keyboard operable (2.1.1), visible focus (2.4.7), non-colour state cues (1.4.1), contrast ≥ 4.5:1 (1.4.3), `aria-live="polite"` countdowns at minute granularity |
| NFR-7 | Flexibility / installability, portability | Same Docker path and scripts on Windows 10/11 (WSL2), macOS 13+ (Intel and Apple Silicon), Ubuntu 22.04+/Debian 12/Fedora 40; first run < 10 min on 50 Mbit/s; LF line endings forced for container files |
| NFR-8 | Compatibility | Latest Chrome/Firefox/Safari/Edge; desktop and ≥ 375 px mobile layouts (rule 30) |

**NFR proving tests:** NFR-1 the integration race tests (§11); NFR-3 `expiry-sweeper`, `refund-retry`, `gift-email-outbox`, `session-purge.job` (DB-driven, restart-safe); NFR-4 §3 tests (signature, CSRF, authz, isolation, `secrets-init`, `config`, `scripts/tests/dockerignore.test.mjs`, `be:src/presentation/http/errors/logger.test.ts` (no URL or token in logs), `be:src/presentation/http/errors/error-mapper.test.ts` and `shared/src/api-error.test.ts` (error contract, rule 21), `optional-session`, `mp:src/config`); NFR-5 `scripts/tests/vitest-projects.test.mjs`, `scripts/tests/verify-steps.test.mjs`, ESLint limits; NFR-6 `SerialPicker`, `DateTimeRangeFilter`, `Countdown` tests plus the keyboard-only pass (it-14); NFR-7 `scripts/tests/gitattributes.test.mjs`, `host-env.test.mjs`, the CI matrix and the timed runs; NFR-2 and NFR-8 manual (it-14).

### 9.4 Traceability

Brief quotes ground each REQ; for rule-driven REQs the rule is quoted too. Test paths: `be:` = `backend/`, `fe:` = `frontend/`, `mp:` = `mock-pay/`, `m/<x>` = `be:src/modules/<x>` (tests sit in its `unit/` and `integration/` folders).

| REQ | Source (§, quote) | Scenario | Proving test | It |
|---|---|---|---|---|
| REQ-1 | Brief §2.1 p.2 "Seed 3 games, about 150 offers, and at least 2 drops opening during your demo." | REQ-1 seed | `be:prisma/seed.test.ts` | 2 |
| REQ-2 | Brief §2.1 "Each offer has a game, category … price, opening time, drop state … and remaining stock." | REQ-2 | `m/catalog/integration/offers.route.test.ts`, `m/catalog/unit/drop-state.test.ts` | 4 |
| REQ-3 | Brief §2.1 "Search plus combinable filters: game (multi-select), category, price range, drop state and opening time." | REQ-3 | `m/catalog/integration/filters.test.ts`, `fe:src/features/catalog/components/CatalogFilters.test.tsx` | 4, 10 |
| REQ-4 | Brief §2.1 "The opening-time filter is one control: from date + time to date + time" | REQ-4 | `fe:src/shared/ds/DateTimeRangeFilter.test.tsx` | 9, 10 |
| REQ-5 | Brief §2.1 "Upcoming drops show a countdown to opening." | REQ-5 | `fe:src/shared/ds/Countdown.test.tsx`, `m/catalog/unit/drop-state.test.ts` | 4, 9, 10 |
| REQ-6 | Brief §2.1 "A drop cannot be reserved before it opens." | REQ-6 | `m/inventory/integration/reserve-window.test.ts`, `m/catalog/unit/drop-state.test.ts`, `fe:src/features/checkout/components/ReservationPanel.test.tsx` (plain-language errors) | 4, 5, 10 |
| REQ-7 | Brief §4.6 "what must never be cached while a drop is live." | REQ-7 | `m/catalog/integration/cache.test.ts` (it-4: stock freshness + `invalidateCatalogCache()`), `m/backoffice/integration/create-drop.route.test.ts` (it-8: admin write invalidates) | 4, 8 |
| REQ-8 | Brief §5 "Live stock for players: polling, SSE or WebSocket." | REQ-8 | `fe:src/features/offer/hooks/useLiveStock.test.tsx`, `m/inventory/integration/stock-units.route.test.ts`, `be:src/presentation/http/hooks/optional-session.test.ts` | 3, 5, 10 |
| REQ-9 | Brief §3 p.4 "500 parallel reserve-and-pay attempts on a drop with 50 units give exactly 50 confirmed purchases" | REQ-9 | `be:tests/proof/oversell-pooled.proof.test.ts`, `m/inventory/integration/reserve-pooled.test.ts`, `m/payments/integration/late-vs-reserve.test.ts`, `m/payments/integration/webhook-vs-sweeper.test.ts`, `be:prisma/schema-constraints.test.ts` | 2, 5, 6, 12 |
| REQ-10 | Brief §2.2 "The player picks a specific serial from a grid, or takes 'any available'." | REQ-10 | `be:tests/proof/serial-and-limit.proof.test.ts`, `m/inventory/integration/reserve-numbered.test.ts`, `m/inventory/integration/stock-units.route.test.ts`, `be:prisma/schema-constraints.test.ts` | 2, 5, 12 |
| REQ-11 | Brief §2.3 "holds them for X minutes (configurable, default 7) while the player sees a countdown." | REQ-11 | `m/inventory/unit/reserve.service.test.ts`, `fe:src/features/checkout/components/ReservationPanel.test.tsx` | 5, 10 |
| REQ-12 | Brief §2.3 "A reservation cannot be extended or renewed." | REQ-12 | `m/inventory/integration/no-extend.test.ts`, `m/inventory/integration/cancel.route.test.ts` | 5 |
| REQ-13 | Brief §2.3 "A multi-unit reservation is all-or-nothing." | REQ-13 | `m/inventory/integration/reserve-numbered.test.ts`, `m/inventory/integration/cancel.route.test.ts` | 5 |
| REQ-14 | Brief §2.3 "never hard-coded. It must hold even when one player sends many parallel requests." | REQ-14 | `be:tests/proof/serial-and-limit.proof.test.ts`, `m/inventory/integration/reserve-limit.test.ts` | 5, 12 |
| REQ-15 | Brief §3 p.5 "with a controlled clock and no real waiting, an unpaid reservation expires" | REQ-15 | `be:tests/proof/reservation-expiry.proof.test.ts`, `m/inventory/integration/expiry-sweeper.test.ts`, `be:src/shared/clock/clock.test.ts` | 1, 5, 12 |
| REQ-16 | Brief §2.4 "redirects to a fake pay page (succeed / fail / 'slow')" | REQ-16 | `mp:src/pay-page.test.ts`, `m/payments/unit/mockpay.adapter.test.ts` | 6 |
| REQ-17 | Brief §2.4 "confirmed only by the webhook, never by the browser redirect." | REQ-17 | `m/payments/integration/checkout-redirect.test.ts`, `m/payments/unit/mockpay.adapter.test.ts` | 6 |
| REQ-18 | Brief §3.1 "an unsigned or tampered webhook changes nothing." | REQ-18 | `m/payments/integration/webhook-signature.test.ts`, `m/payments/integration/webhook-unknown-order.test.ts`, `m/payments/unit/webhook-signature.test.ts` | 6 |
| REQ-19 | Brief §3 p.5 "the same succeeded webhook delivered 3 times, plus a late failed after it, gives exactly 1 confirmed order" | REQ-19 | `be:tests/proof/webhook-correctness.proof.test.ts`, `m/payments/unit/payment-state-machine.test.ts`, `m/payments/integration/webhook-idempotency.test.ts` (4 delivery rows), `m/payments/integration/webhook-out-of-order.test.ts`, `m/payments/integration/webhook-unknown-order.test.ts`, `m/payments/integration/webhook-vs-sweeper.test.ts` | 6, 12 |
| REQ-20 | Brief §4.5 "What happens to the money and to the player?" | REQ-20 | `m/payments/integration/late-payment.test.ts` (expired and cancelled cases), `m/payments/integration/late-vs-reserve.test.ts`, `fe:src/features/checkout/components/CheckoutResult.test.tsx` | 6, 10 |
| REQ-21 | Brief §3 "One extra KPI you think matters for a live drop" | REQ-21 | `m/payments/integration/refund-retry.test.ts` (each rule-23 outcome incl. `refund_failed`), `m/payments/integration/kpi-query.test.ts`, `m/backoffice/integration/refund-retry.route.test.ts`, `fe:src/features/backoffice/components/OrderDetail.test.tsx`, `m/payments/integration/refund-lease.test.ts`, `fe:src/features/backoffice/components/KpiTile.test.tsx` | 6, 8, 11 |
| REQ-22 | Brief §2.5 "Player login with seeded accounts (no registration needed)."; rule 41 "Successful auth must create/rotate to a new session ID." | REQ-22 | `m/auth/integration/login.route.test.ts`, `m/auth/integration/logout-all.route.test.ts`, `be:src/shared/crypto/password-hasher.test.ts`, `m/auth/integration/session-purge.job.test.ts` | 2, 3 |
| REQ-23 | Brief §2.5 "My purchases: offer, quantity or serial, time, status, and a receipt." | REQ-23 | `m/purchases/integration/my-purchases.route.test.ts` | 7 |
| REQ-24 | Brief §2.5 "unguessable receipt ID and a QR code that encodes it." | REQ-24 | `m/purchases/unit/receipt-id.test.ts`, `fe:src/features/purchases/components/ReceiptQr.test.tsx` | 7, 10 |
| REQ-25 | Brief §2.5 "counts toward the recipient's purchase limit, not the buyer's." / "Link delivery can be mocked (log or local mail catcher)." | REQ-25 | `m/purchases/integration/gift-limit.test.ts`, `m/purchases/integration/gift-email-outbox.test.ts`, `m/purchases/integration/mailpit.adapter.test.ts`; the Mailpit inbox is checked by hand in it-14 | 7, 14 |
| REQ-26 | Brief §3.1 "Gift claim link token: unguessable, expiring and single-use." | REQ-26 | `m/purchases/integration/gift-claim.test.ts` | 7 |
| REQ-27 | Brief §2.5 "A player can never read another player's purchases (enforced on the server)." | REQ-27 | `m/purchases/integration/isolation.test.ts` | 7 |
| REQ-28 | Brief §2.6 "Create a drop: offer details, stock type and quantity, price, opening time, end time, per-player limit." | REQ-28 | `m/backoffice/integration/create-drop.route.test.ts`, `fe:src/features/backoffice/components/CreateDropForm.test.tsx` | 8, 11 |
| REQ-29 | Brief §2.6 "Live stock view per drop: available, reserved and sold, refreshing while a drop is live." | REQ-29 | `m/backoffice/integration/live-stock.route.test.ts`, `fe:src/features/backoffice/components/LiveStock.test.tsx`, `fe:src/shared/ds/StockMeter.test.tsx` | 8, 9, 11 |
| REQ-30 | Brief §2.6 "Orders list with player, quantity or serials, time, payment status and webhook history." | REQ-30 | `m/backoffice/integration/orders.route.test.ts` (delivery rows, `refund_failed` filter), `fe:src/features/backoffice/components/OrderDetail.test.tsx` | 8, 11 |
| REQ-31 | Brief §3.1 "Back-office authorization enforced on the server, not only in the UI." | REQ-31 | `m/backoffice/integration/authz.test.ts`, `fe:src/features/backoffice/components/RequireRole.test.tsx` | 3, 8, 11 |
| REQ-32 | Brief §2.6 "Propose one back-office capability of your own" | REQ-32 | `m/backoffice/integration/pause.route.test.ts` | 8 |
| REQ-33 | Brief §5 "Manual refund of one order from the back office. Decide whether refunded units return to stock" | REQ-33 | `m/backoffice/integration/refund.route.test.ts` | 8 |
| REQ-34 | Rule 42 "Cookie-based browser auth requires CSRF on state-changing requests" / "Reject missing/invalid tokens with HTTP 403." | REQ-34 | `be:src/presentation/http/hooks/browser-state-change.test.ts`, `fe:src/shared/lib/api-client.test.ts` | 3, 10 |
| REQ-35 | Brief §2.7 "Theme it; do not ship the library's defaults." | REQ-35 | `fe:src/shared/ds/theme.test.ts` | 9 |
| REQ-36 | Brief §2.7 "Serial picker … free, reserved-by-others, reserved-by-me and sold, usable with the keyboard." | REQ-36 | `fe:src/shared/ds/SerialPicker.test.tsx`, `m/inventory/integration/stock-units.route.test.ts` (the `mine` flag) | 5, 9 |
| REQ-37 | Brief §2.7 "Date-time range filter … with date and time picked together." | REQ-37 | `fe:src/shared/ds/DateTimeRangeFilter.test.tsx` | 9 |
| REQ-38 | Brief §6.2 "Setup in two commands or fewer from a clean machine"; §3 "Clean machine to running system in under 10 min" | REQ-38 | manual timed run per OS, recorded in README (it-14) | 1, 13, 14 |
| REQ-39 | User request 2026-12-08: the skill "checks prerequisites … for Win and Mac and Linux" | REQ-39 | `scripts/tests/doctor.test.mjs` (fake PATH/ports fixtures), `scripts/tests/doctor.ps1.Tests.ps1` (Pester, CI windows) | 13 |
| REQ-40 | User request: "installs dependencies"; D16 "run it only after confirmation" | REQ-40 | `scripts/tests/install-prereqs.test.mjs` (dry-run output per OS), manual per OS | 13 |
| REQ-41 | User request: "seeds, starts FE and BE and prints the URLs" | REQ-41 | `scripts/tests/up-urls.test.mjs` (Linux CI with Docker), manual per OS, `scripts/tests/host-env.test.mjs` (dev mode) | 13 |
| REQ-42 | Brief §6.3 "runs the four proof tests against the running stack and prints a short pass/fail report with stock numbers." | REQ-42 | running `/verify-dropvault` on each OS; **only the proof table** (never the URLs/password block) is pasted into the README | 12, 13 |
| REQ-43 | User request: "for Win and Mac and Linux"; D17 | REQ-43 | `scripts/tests/parity.test.mjs`, `scripts/tests/exit-codes.test.mjs`, `scripts/tests/reset-all.test.mjs`, `scripts/tests/seed-reset.test.mjs`, `scripts/tests/dev-runner.test.mjs`, `scripts/tests/urls.test.mjs`, `scripts/tests/install-prereqs.test.mjs` (exit 2 and 8), `scripts/tests/check-cut.test.mjs`, `scripts/tests/doctor.ps1.Tests.ps1` (Pester: exit 9 and 10) | 13 |
| REQ-44 | User request: "readme should be detailed and allow to install all prerequisites/dependencies/seeds using few steps"; Brief §6.4 "README.md: what it is, how to run it, what you cut." | REQ-44 | `scripts/tests/check-docs.test.mjs` (required sections per OS) + manual walkthrough | 14 |
| REQ-45 | Brief §6.5–6.7 "DECISIONS.md: the seven decisions … AI_LOG.md … Your CLAUDE.md." | REQ-45 | `scripts/tests/check-docs.test.mjs` (it-1 checks the skeleton headings; it-14 adds README sections and the filled DECISIONS sections) | 1, 14 |
| REQ-46 | Brief §3.1 "No secrets in the repo."; §6 "Do not squash it." | REQ-46 | the gitleaks step in `npm run verify`, `scripts/tests/secrets-init.test.mjs`, `be:src/config/config.test.ts` (secrets only from files), `scripts/tests/dockerignore.test.mjs` (no secrets in images), `be:src/presentation/http/errors/logger.test.ts` (no tokens in logs) | 1, 14 |

## 10. Iterations

Rules for every iteration:
- Branch `feature/phase-1-it-<n>-<slug>`.
- Write the listed tests first and see them fail.
- Implement, then run `npm run verify-fast-part` while iterating and the full `npm run verify` before push (steps: the canonical list in it-1, `scripts/verify.mjs`; server code has no build step, D49).
- One commit per step, never squashed.
- Append the main prompts word for word to `AI_LOG.md`.
- Stay within ≤ 300 lines/file and ≤ 50/function.
- **Vitest projects** in the root `vitest.config.ts` under `test.projects` (Vitest 5 has no `vitest.workspace.ts`). Every planned test file belongs to exactly one project:

  | Project | Globs | Environment | Runs in |
  |---|---|---|---|
  | `unit` | `backend/src/**/*.test.ts`, `mock-pay/src/**/*.test.ts`, `shared/src/**/*.test.ts`, excluding `**/integration/**` | node | `verify-fast-part`, `verify` |
  | `fe` | `frontend/src/**/*.test.{ts,tsx}` | jsdom | `verify-fast-part`, `verify` |
  | `scripts` | `scripts/tests/*.test.mjs` except the `stack` ones; tests that run `bash` skip on Windows (covered there by Pester) | node | `verify-fast-part`, `verify` |
  | `integration` | `backend/src/**/integration/**/*.test.ts`, `backend/prisma/**/*.test.ts` | node, `fileParallelism: false`, `setupFiles` apply `hostEnv()` in this project's workers (D46); `globalSetup` runs `prisma migrate deploy` once with `hostEnv()` passed as the child `env`, and skips it while `backend/prisma/migrations/` does not exist (it-1) (no seed: each file creates its own fixtures; `seed.test.ts` runs the seed itself) | `verify` |
  | `stack` | `scripts/tests/up-urls.test.mjs`, `scripts/tests/secrets-init.test.mjs` | node, needs Docker, `fileParallelism: false` (fixed ports) | Linux CI step after `verify`, from it-1 |
  | `proof` | `backend/tests/proof/**/*.proof.test.ts` | node | **only** `npm run test:proof` inside the `proof` container |

  `scripts/tests/vitest-projects.test.mjs` globs the repo and fails if a `*.test.*` file matches no project or more than one. The proof tests never run in `verify-fast-part` or `verify`, because they need the running stack.
- No `*.slow.test.ts` exists in `unit` or `integration`: every time rule uses `FakeClock`. Only the `proof` project waits on real webhook delivery, with a deadline-bounded API poll and no sleeps.
- **Integration data hygiene** (rule 11): each integration file creates its own game, offers and players with a per-file unique prefix through `tests/helpers/fixtures.ts`, and deletes them in `afterAll` (and per test where a test creates fresh records) before the connection closes, using `tests/helpers/db-cleanup.ts`.

### it-0 Approvals — completed 2026-12-08
- Decisions D1–D49, rule exceptions §2.2 and the dependencies/tools/images in §2.3 are approved. D1–D11, D13–D26, D40 and D41 were chosen by the user; D12, D27–D39, D42–D49 and the §2.2 rule-13 logging and rule-21 mock-pay rows are defaults, open for correction. Time budget ≈ 6.5 h accepted by the user; never-cut list in §1.
- **Seed:**
  - 3 games (`Starfall Arena`, `Mythic Forge`, `Neon Drift`)
  - 150 offers: 50 per game, categories spread evenly, 20 % numbered (50–300 serials), pooled 100–5,000
  - states: 40 ended, 50 live, 10 sold out, 50 upcoming
  - **2 demo drops**: seed time + 3 min (pooled 5,000 gem packs, limit 5) and + 10 min (numbered 300 skins, limit 2)
- **Accounts:** handles `admin`, `player1`…`player10`. Emails `<handle>@dropvault.local` exist only in seed data (for Mailpit). One per-install demo password.
- `Assumption:` 10 seeded players are enough for the proof tests and the demo.

### it-1 Foundation (no business behaviour)
- **Tests first:**
  - `be:src/config/config.test.ts` (every case passes an explicit `env` object, never `process.env`): each loader (`db`, `seed`, `proof`, `app`) parses with exactly its own secret files present and ignores the others; fails fast when one of its secret files is missing or too short; parses defaults; rejects an invalid `HOLD_MINUTES` and `REFUND_LEASE_MS` ≤ the provider timeout; production refuses `EMAIL_PROVIDER=mailpit|memory` and `SEED_ON_START`
  - `scripts/tests/host-env.test.mjs` (D46): from cwd `backend/` and with `DV_PG_PORT=15432`, every `*_FILE` is absolute under the repo root and the port is 15432; with `hostEnv(repoRoot, {secretsDir: <temp dir of fixture secrets>})` the config parses the result (no real `.secrets/` needed, so it runs on every OS)
  - `scripts/tests/vitest-projects.test.mjs`: every test file is in exactly one project
  - `be:src/shared/clock/clock.test.ts`
  - `scripts/tests/check-docs.test.mjs`: the headings of the files created in it-1 (DECISIONS skeleton, AI_LOG, the CLAUDE.md DropVault section); the README cases are added in it-14
  - `scripts/tests/secrets-init.test.mjs` (`stack` project: runs the real script inside the pinned alpine image with `docker run` on a temp dir, as root like in compose; Linux CI only, because the hosted Windows and macOS runners have no Linux containers): six masters with the right lengths and mode 0600; each consumer folder holds exactly its files (D38); idempotent; never overwrites a master; a deleted master is regenerated and its copies refreshed; the files end up owned by the uid of the mounted reference directory
  - `scripts/tests/dockerignore.test.mjs` (see the build-context bullet below): fixtures of a good `.dockerignore` and of Dockerfiles with each forbidden `COPY .` spelling and with a legal `COPY --from=build . /app`
  - `be:src/presentation/http/errors/error-mapper.test.ts`: each row of the status table (§8) maps to its code; an `FST_CSRF_*` error → `CSRF_INVALID`; `ValidationError` → `VALIDATION_FAILED` with `fields`; an unknown 4xx → `BAD_REQUEST`; `parseOrThrow` with an invalid body throws `ValidationError` with the issue paths
  - `shared/src/api-error.test.ts` (`unit` project): `ApiErrorSchema` accepts `{code, message}`, with an optional 16-hex `errorId` and an optional `fields` string array; rejects a non-hex `errorId` and extra keys
  - `be:src/presentation/http/errors/logger.test.ts`: the app's logger, with a test route `/x/:secret` and a captured pino stream: a matched request logs `/x/:secret`; an unmatched `/x/abc/extra` (404), a 400 parse error and a thrown 410 log `<unmatched>` or the pattern, never `abc`; a request to `/x/%zz` (bad URL) logs `<unmatched>` and the constant message; routes that throw `new Error('line1\nsecret-abc')`, `new Error('a\n    at secret-abc (x.ts:1:2)')`, an error whose `message` is changed after construction to contain `secret-abc`, and an `Error` with `cause` = a pg-like error whose message contains `secret-abc`: the log has `errorId`, `where: '/x/:secret'` (and `where: '<unmatched>'` for a 5xx raised in `frameworkErrors`), no `stack` or `frames` key, `cause` `{type, code}` and never `secret-abc`; the 500 response body is exactly `{error: {code: 'INTERNAL', message: 'Something went wrong', errorId}}` with the same `errorId` as the log; a thrown `AppError` (409) logs its own message; a zod validation failure on a body containing `secret-abc` answers `{error: {code: 'VALIDATION_FAILED', message: 'Invalid request', fields: [...]}}` without the value; a 429 from the rate limiter (it throws a plain object `{statusCode: 429, ...}`) answers HTTP 429 with `{error: {code: 'RATE_LIMITED', ...}}` and logs `{type: 'object', code: 'RATE_LIMITED', statusCode: 429}`; every response body in this test parses with `ApiErrorSchema`; a thrown string (non-Error) logs `type: 'string'`; the `request completed` line carries no URL
  - `scripts/tests/verify-steps.test.mjs`: the verify script's steps appear, in the same order, among the CI job's steps at that iteration (an ordered comparison of the common steps; CI-only steps such as Pester, PSScriptAnalyzer and the macOS doctor check are ignored) (it reads the workflow file, so it-13 extends it automatically), and the integration project's `globalSetup` migrates before any test when migrations exist and skips cleanly when they do not
  - `scripts/tests/gitattributes.test.mjs`: `*.sh`, `Caddyfile` and `Dockerfile` are `eol=lf`
- **Implementation:**
  - npm workspaces (`backend`, `frontend`, `mock-pay`, `shared`), `tsconfig.base.json` (`strict`, `noEmit`, `target` ES2023, `module`/`moduleResolution` `nodenext`, `.js` specifiers, `types: ["node"]`, no `include`, because an inherited `include` resolves relative to the base file) extended by `backend`, `mock-pay` and `shared`, each with its own `include` (`backend`: `["src", "tests", "prisma", "prisma.config.ts"]`; `mock-pay` and `shared`: `["src"]`), so test files are typechecked; `frontend/tsconfig.json` overrides to `module` `esnext`, `moduleResolution` `bundler`, `jsx` `react-jsx`, `lib` `["ES2023", "DOM", "DOM.Iterable"]`, `types` `["vite/client"]`, `include` `["src", "vite.config.ts"]` (extensionless imports there; tests import `describe`/`it`/`expect` from `vitest` explicitly, no globals); the root `tsconfig.json` extends the base with `include` `["vitest.config.ts"]` only, and typecheck runs it too; plain `.mjs` files (`scripts/**`, `infra/**`, `eslint.config.mjs`) are not typechecked. ESLint's typed rules (`no-floating-promises`) apply to `**/*.{ts,tsx}` with `parserOptions.projectService: true` (nearest tsconfig per file); `**/*.mjs` get `tseslint.configs.disableTypeChecked`, so no file is linted without a project; `shared` code uses `.js` specifiers, which both resolutions accept, ESLint flat config (`max-lines` 300, `max-lines-per-function` 50, skip blank lines and comments, no-floating-promises), Vitest projects.
  - The `shared` workspace (zod contracts) per D49: `shared/package.json` exports `./src/index.ts`, it-1 ships `shared/src/index.ts` exporting `SHARED_VERSION = 1` (kept) and, from it-1 on, re-exporting `./api-error.js` so typecheck has input, and nothing builds it. A change in `shared/src` is seen at once by `tsx watch`, Vite, Vitest and `tsc --noEmit`, with no rebuild step. `scripts/tests/verify-steps.test.mjs` asserts that no `postinstall` builds `shared` and that typecheck runs `tsc --noEmit -p` for the root, `backend`, `mock-pay`, `shared` and `frontend`, and that `verify.mjs`'s step list matches the canonical list in the `scripts/verify.mjs` bullet below
  - `scripts/verify.mjs` (`verify-fast-part`, `verify`; gitleaks and shellcheck run as pinned containers). Exact Vitest calls, one combined run each, never a bare `vitest run`: `verify-fast-part` = `vitest run --project unit --project fe --project scripts --passWithNoTests`; `verify` = the same plus `--project integration`; the CI `stack` step = `vitest run --project stack --passWithNoTests`; `npm run test:proof` = `vitest run --project proof` (no `passWithNoTests`: an empty proof run must fail). The root `test` script is `verify-fast-part`, so `stack` and `proof` never run by accident. **Canonical steps, in order:** `verify-fast-part` = lint, typecheck, the fast Vitest run (the parity test is in its `scripts` project from it-13; no Docker needed, so it runs on the macOS and Windows CI runners); `verify` = lint, typecheck, shellcheck, `docker compose up -d --wait postgres`, the combined Vitest run with `--project integration`, `npm run build -w frontend` (`frontend/package.json` `build: vite build`), gitleaks, `npm audit --omit=dev`. Before the integration project, `verify` runs `docker compose up -d --wait postgres` (idempotent; this also runs `secrets-init`), so `npm run verify` works on a fresh clone with only Docker; the precondition "Docker running" is stated in the README and in CLAUDE.md.
  - `scripts/with-host-env.mjs` (runs a command with `hostEnv()`, D46).
  - `.github/workflows/verify.yml`, **grown per iteration** so every job is green at every iteration exit: it-1 ships `ubuntu-latest` (`npm ci`, compose postgres + mailpit, `npm run verify`, then `npx vitest run --project stack`, which at that point holds only `secrets-init.test.mjs`, so the D38 guard runs in CI from it-1) and `windows-latest` / `macos-latest` (`npm ci`, `npm run verify-fast-part`). it-13 adds the parity test (inside the `scripts` project), Pester and PSScriptAnalyzer (Windows), the bash 3.2 `doctor --json` exit-2 check (macOS) and `up-urls.test.mjs` joins the existing `stack` step (Linux), completing the D35 matrix.
  - `infra/secrets-init/secrets-init.sh` and the alpine `secrets-init` service (root, `:z` mount, `chown` to the repository owner, per-consumer folders; each service mounts only its own folder, D38). No host-side generator.
  - `backend/Dockerfile` and `mock-pay/Dockerfile` in their it-1 form: deps (`npm ci --ignore-scripts`) → runtime (`--omit=dev -w <pkg> -w shared`, copies `<pkg>/src/` and `shared/src/`, `USER node`, `CMD node --import tsx <pkg>/src/server.ts`), each `server.ts` is the real entry point in its smallest form (the Fastify app factory with only `/healthz`, which imports a `SHARED_VERSION` constant from the placeholder `shared/src/index.ts` and returns it, so the stub already proves that `shared` and `tsx` resolve); later iterations add routes to the same app; no Prisma step yet (the schema and `npx prisma generate` in the build stage arrive in it-2); `web/Dockerfile` builds the placeholder frontend. `dockerignore.test.mjs` scans these three files from it-1
  - `docker-compose.yml` with all §4.2 services and their `depends_on` conditions (`backend` and `mock-pay` as `/healthz` stubs (health checks with busybox `wget -qO- http://127.0.0.1:<port>/healthz`; Mailpit uses its own `/mailpit readyz`; every service's healthcheck sets `interval: 2s`, `timeout: 3s`, `retries: 30`, `start_period: 20s`, `start_interval: 1s`, so `up -d --wait` returns within seconds of a service being ready and gives a cold `tsx` start up to about 80 s), `web` serving a placeholder page, `migrate` running a no-op `node -e "process.exit(0)"` until it-2 replaces it with `db:migrate && db:seed`), health checks, `127.0.0.1` port bindings, the `tools` profile (holding the `proof` service), the fixed project name `dropvault`, pinned images (D36).
  - `web/Caddyfile`: `admin off`, `auto_https off`, `:5173`, `encode zstd gzip`, `handle /api/*` → `reverse_proxy backend:8080`, SPA `try_files {path} /index.html`, `Cache-Control` immutable for `/assets/*` and `no-cache` for `index.html`, §3.12 headers, `request_body max_size 1MB`.
  - Build context: every image builds from the repo root (`build: {context: ., dockerfile: <dir>/Dockerfile}`), with a root `.dockerignore` that excludes `.secrets/`, `**/.env*` (then `!**/.env.example`), `**/node_modules`, `**/dist`, `**/coverage`, `.git` and `backend/src/generated/` (recursive forms, because `.dockerignore` patterns without `**/` match only at the context root); Dockerfiles copy named paths only, never `COPY . .`. `scripts/tests/dockerignore.test.mjs` (`scripts` project, no Docker) parses `.dockerignore` and asserts those exact recursive entries, and scans every `Dockerfile` in the repo: instructions are joined across `\` continuations, `COPY`/`ADD` sources are read in shell and JSON (`[".", "/app"]`) form, flags (`--chown`, `--chmod`, `--link`) are skipped, and a `COPY --from=<stage>` is exempt (it copies from another stage, not the context); any other source fails the test when, after stripping trailing `/` and applying `path.posix.normalize`, it is `.` (`.`, `./`, `./.`, `.//`), when any of `*`, `?`, `[` appears anywhere in it (so `*`, `./*`, `backend/*`, `**` and `[a-z]*` all fail), or when it contains `$`; `COPY --from=<anything>` (a stage name, an index or an external image) is exempt, flag values are skipped before sources are read, `ADD <url>` and `COPY <<EOF` heredocs are forbidden outright (the plan uses neither), and a `RUN --mount=type=bind` without `from=` also fails
  - `web/Dockerfile`: builds the frontend, copies dist into Caddy, non-root `USER`, `XDG_*` dirs writable.
  - `.gitattributes`, `.nvmrc`, `.env.example` (non-secret values only), `.gitignore` (`.secrets/`, `.env`, `node_modules`, `dist`, coverage, `backend/src/generated/`).
  - `scripts/host-env.mjs` (D46).
  - The `CLAUDE.md` DropVault section, appended below the existing `@AGENT.md` import: stack, layout, commands, inventory SQL rules, the plan and rule-exception pointers, AI_LOG discipline.
  - `AI_LOG.md`, starting with the planning prompts word for word.
  - The `DECISIONS.md` skeleton.
  - The Fastify app with `/healthz`, pino redaction and the fixed-shape `req`/`res` serializers (§3 principle 11), `presentation/http/errors/{error-mapper,log-request-error,logger}.ts`, `presentation/http/validation.ts` (`parseOrThrow`, tested in `error-mapper.test.ts` and the routes that use it), the error mapper producing `ApiErrorSchema` bodies (`shared/src/api-error.ts`, the first real export of `shared`), `backend/src/shared/errors/` types.
- **Exit:** `docker compose up -d --wait` brings every service up healthy on Linux, including from a fresh clone where `.secrets/` does not exist yet; `npm run verify` is green.

### it-2 Schema and seed
- **Tests first** (integration, real PostgreSQL):
  - `be:prisma/schema-constraints.test.ts`: each named CHECK and UNIQUE rejects bad rows, including a `refunded` order with a NULL `refund_reason` and a `confirmed` order with a reason
  - `be:prisma/seed.test.ts`: REQ-1 counts, demo drops inside the window, idempotent rerun, the demo password is hashed (never stored in plain text) and re-hashed from the current file on rerun
  - `be:src/shared/crypto/password-hasher.test.ts` (D40): the real parameters (N=2^15) hash and verify without a `maxmem` error; wrong password fails; the stored format round-trips; comparison is `timingSafeEqual`
- **Implementation:**
  - `prisma.config.ts` (builds the datasource URL from `DATABASE_*` and the password file **only when a command needs it**, so `prisma generate` runs without secrets), `schema.prisma` (generator `prisma-client` (`moduleFormat = "esm"`, `importFileExtension = "js"`, so the generated files follow the `nodenext` rules), output in `backend/src/generated/prisma`: gitignored, exempt from lint, produced by the backend `postinstall` on every `npm ci`).
  - `backend/src/shared/crypto/password-hasher.ts` (D40), used by the seed now and by `auth` in it-3.
  - The first migration plus hand-written SQL for CHECKs, partial indexes and `pg_trgm`.
  - `PrismaClient` built with `PrismaPg` from `loadDbConfig()`.
  - `seed.ts` with opening times relative to `clock.now()`; demo account hashes are upserted from `DEMO_PASSWORD_FILE` on every run.
  - Package scripts `db:migrate`, `db:seed`, `demo:reset`, and the backend `postinstall: prisma generate` (added here, not in it-1, because the schema starts here). Image builds never rely on the hook. `backend/Dockerfile` stages: **deps** copies the root `package.json` and `package-lock.json` plus every workspace `package.json` (`backend`, `frontend`, `mock-pay`, `shared`), runs `npm ci --ignore-scripts`, then `npm rebuild prisma @prisma/engines` so the Prisma engines are fetched at build time as root (never at run time by the non-root user); **build** copies `shared/` and `backend/` and runs `npx prisma generate` (client into `backend/src/generated/`); no compile step (D49); **migrate** = build (dev dependencies, the `prisma` CLI, the engines and the generated client are all present; seed scripts run with `tsx`), `USER node`; **test** = build + tests (the proof service); **runtime** starts from `node:24.23.0-alpine3.25`, copies the root manifests plus `backend/package.json` and `shared/package.json`, runs `npm ci --omit=dev --ignore-scripts -w backend -w shared` (no frontend or mock-pay dependencies; `tsx` is a runtime dependency; `node_modules/shared` links to `/app/shared`), copies `COPY --from=build /app/backend/src` (the build stage holds the generated client, which `.dockerignore` keeps out of the context; Prisma 7 with the `pg` driver adapter needs no query engine binary) and `shared/src/`, `USER node`, `CMD node --import tsx backend/src/server.ts`. `mock-pay/Dockerfile` uses the same deps → runtime (`--omit=dev -w mock-pay -w shared`, `mock-pay/src/` + `shared/src/`, `node --import tsx`) shape; `web/Dockerfile` uses deps → the Vite build of `frontend` (which compiles `shared` from source) → Caddy, copying only `frontend/dist`. `up-urls.test.mjs` (the `stack` project, it-13) also asserts that `docker compose exec backend id -un` and the same for `mock-pay` print `node`, that both reach `/healthz` (so `shared` and `tsx` resolved at start), and that `docker compose exec backend test ! -e node_modules/react` passes (no frontend dependencies in the image). `prisma generate` needs no database URL, and `prisma.config.ts` reads `loadDbConfig()` only for commands that connect.
  - The `migrate` service runs `db:migrate && db:seed`.

### it-3 Auth and CSRF
- **Tests first:**
  - `m/auth/integration/login.route.test.ts`: OK against the it-2 seed hash (same `PasswordHasher`); wrong password and unknown handle both get a generic 401; the session rotates; the rate limit returns 429 on the 11th attempt
  - `m/auth/integration/logout-all.route.test.ts`: plus the rate limits (csrf request above `CSRF_RATE_LIMIT_PER_MIN` per IP → 429, tested with a limit of 5; 31st logout per session → 429)
  - `be:src/presentation/http/hooks/browser-state-change.test.ts` (REQ-34): missing or invalid token → 403 `CSRF_INVALID`; foreign Origin → 403 `ORIGIN_INVALID` (the frontend refetches the CSRF token only on `CSRF_INVALID`); valid → passes; an anonymous `dv_anon` token works for login; after login the old anonymous token is rejected and a fresh one is accepted
  - `m/backoffice/integration/authz.test.ts`: a stub admin route; player → 403, anonymous → 401
- **Implementation:**
  - The `auth` module: `LoginService`, `LogoutService`, `LogoutAllService`, `SessionRepository`.
  - Hooks in `backend/src/presentation/http/hooks/`: `registerAppHooks`, `requireAuth`, `optionalSession`, `requireRole`, `browserStateChangeHooks`. `optionalSession` uses the same session lookup as `requireAuth` (the `auth` module's public `SessionReader` port from its `index.ts`): with a valid cookie it sets `request.user`, without a cookie or with an expired or unknown one it leaves `request.user` unset and never answers 401. Test `be:src/presentation/http/hooks/optional-session.test.ts` first: valid cookie → user set; no cookie, expired, tampered → anonymous, request continues.
  - `@fastify/cookie` + `@fastify/csrf-protection` (`getUserInfo` = session id, or before login the anonymous id from the signed 30-min `dv_anon` cookie, D41), `GET /api/auth/csrf`, `@fastify/rate-limit` on login.
  - The session-purge job, with `m/auth/integration/session-purge.job.test.ts` written first: expired sessions are deleted in batches of 500 and the job never touches live ones. Rule 23: after a run nothing expired is left due; a failed batch is logged and retried next interval.

### it-4 Catalog
- **Tests first:**
  - `m/catalog/unit/drop-state.test.ts`: boundaries `now == opens_at`, `now == ends_at`, `available = 0`, paused
  - `m/catalog/integration/filters.test.ts`: each filter alone, all combined, empty result; opening range inclusive of from, exclusive of to
  - `m/catalog/integration/offers.route.test.ts`: fields, pagination; zod rejects `priceMin > priceMax`
  - `m/catalog/integration/cache.test.ts` (REQ-7): a cache hit still shows fresh stock; after a sell-out, `state=live` page 2 and `total` shift accordingly while the metadata list is served from the cache (one metadata query counted); `state=sold_out` and `state=live` reflect a sell-out and an opening time passing at once (FakeClock), with no cache clear
- **Implementation:** two steps per D7. (1) Metadata: one parameterised SQL query over `offers` for the non-stock filters (`q`, `gameIds`, `category`, price range, opening range), ordered by `sort` (`opens_at` asc, the default, `opens_at` desc, `price` asc/desc, `title` asc; every key is metadata, never stock or state; ties broken by `id`), returning every matching row (the full result, no page; the catalog is small, the seed has 30 offers) — this ordered list is what the `Map`-based LRU (no dependency, max 200 keys) stores. (2) Per request: one query reads `offer_stock` for those ids, state is derived from `clock.now()` and stock, the `state` filter is applied, `total` is the length after that filter, and the page is sliced. Then the catalog routes.

### it-5 Reservation core (the heart; split into 5a pooled + limit, 5b numbered, 5c expiry if lint limits require)
- **Tests first** (integration, real PostgreSQL, parallel requests via `Promise.all` over separate pool connections):
  - `reserve-pooled.test.ts`: 500 parallel requests on 50 units → 50 succeed; counters exact
  - `reserve-numbered.test.ts`: 20 parallel requests on serial #7 → 1; [#2,#3,#4] all-or-nothing; "any" gives distinct serials under 30 parallel requests; overlapping sets [#2,#3] and [#3,#2] in parallel → one `SERIAL_TAKEN`, no deadlock
  - `stock-units.route.test.ts` (in `m/inventory/integration/`): `GET /api/offers/:id/units` returns every serial with its state and `mine` true only for the caller's own active reservation (anonymous → always false), `GET /api/offers/:id/stock` returns the counters; both carry `serverNow` and `Cache-Control: no-store` and never come from the catalog cache
  - `cancel.route.test.ts`: cancel an `active` hold → released; cancel a `confirmed` or `expired` one → `409 RESERVATION_NOT_ACTIVE`; another player's → 404
  - `reserve-limit.test.ts`: one player, 20 parallel requests, limit 2 → exactly 2; the gift beneficiary's quota is used; expired/released holds don't count
  - `reserve-window.test.ts`: not open, ended and paused each give 422 with their recorded codes; stock unchanged
  - `no-extend.test.ts`
  - `expiry-sweeper.test.ts`: FakeClock; pooled and numbered; lazy release (`forOfferAll` with 250 expired holds releases all of them in 3 batches); locked rows skipped; single-flight via `pg_try_advisory_xact_lock` (two ticks in parallel → one runs, D47); each rule-23 outcome (no order rows exist or are touched in it-5, D39)
  - unit `reserve.service.test.ts`
- **Implementation:** the `inventory` module (domain limit math, services, the raw-SQL `PrismaInventoryRepository`), the reservation routes, the `GET /api/offers/:id/stock` and `GET /api/offers/:id/units` routes (owned by `inventory`, composing the shared `optionalSession` hook; `mine` is true for units of an `active` reservation whose **buyer** is the caller, so a gift hold shows as mine to the giver who is checking out), and the scheduler with the sweeper.

### it-6 Payments, mock provider, webhook
- **Tests first:**
  - unit `payment-state-machine.test.ts`: every cell of the F5 table: order status (6 values, D45) × event (`succeeded`, `failed`) × reservation state (`active` unexpired, `active` expired, `expired`, `released`)
  - unit `webhook-signature.test.ts`: valid, tampered, wrong secret, stale, missing
  - integration:
    - `webhook-signature.test.ts` (no rows change)
    - `webhook-idempotency.test.ts`: 3× `succeeded` + `failed` → 2 `webhook_events` rows (the `succeeded` event `applied`, the `failed` event `ignored_terminal`) and 4 `webhook_deliveries` rows (applied, duplicate, duplicate, ignored_terminal)
    - `webhook-unknown-order.test.ts`: an event for an unknown order → 404, a `unknown_order` delivery row, no `webhook_events` row; a re-delivery after the order exists is applied
    - `late-vs-reserve.test.ts` (D44): F5 confirm, F5 failed release and F2 cancel of a hold on {3,7} while parallel F1 requests ask for {3,7}; F6 re-reserving "any" while parallel F1 requests take overlapping serials; and the sweeper expiring a batch of holds with interleaved serials while F1 takes {lowest, highest} → no `40P01` deadlock in 50 runs, counters consistent
    - `webhook-vs-sweeper.test.ts`: webhook and sweeper (and webhook and cancel) racing on one reservation → stock counters stay consistent, `ck_stock_nonneg` never fires, the order ends `confirmed` or goes through F6
    - `kpi-query.test.ts` (D22): a `late_*` order (each of the three reasons) in `refund_pending` or `refund_failed` with `paid_at` 61 s before the FakeClock is counted, at 59 s it is not; lease and attempt updates do not move `paid_at`; an `admin` refund of a confirmed order is never counted; `refundFailed` counts both reasons
    - `webhook-out-of-order.test.ts`
    - `late-payment.test.ts`: pooled fulfilled (counter has stock) and pooled refunded (`available = 0`, `late_sold_out`); limit exceeded → `late_limit` with counters unchanged (the limit check runs before any write); ended drop → `late_ended`; an old hold still `active` past `expires_at` → expired in step 1 and fulfilled, counters exact; numbered fulfilled with the same serials when free (a new `confirmed` reservation row, the order repointed, the old row stays `expired`); numbered serial taken but another free → fulfilled with the other, and `orders.serials`, the receipt and the admin order detail show the new serial; numbered with no free unit → `late_sold_out`; numbered "any" while another transaction holds the lowest free serial → fulfilled with the next free one; expired-but-unswept holds of other players are released by step 1a and used; the fulfil path issues a receipt and, for a gift, a `gift_claims` row; cancelled reservation then `succeeded` → fulfil or refund; `failed` then `succeeded` → fulfil or refund
    - `refund-retry.test.ts`: fails once → refunded within 60 s of FakeClock time; backoff schedule; 6 failures → `refund_failed`, no longer picked; each rule-23 outcome
    - `refund-lease.test.ts` (D43): two job runs in parallel → one provider call; a leased row is not picked; a lost response followed by a retry with the same key → `refunded`, not `refund_failed`; a failed attempt then a retry with the same key → the provider is called again and succeeds; admin refund and Retry refund are due at once (`next_refund_at = now`)
    - `checkout-redirect.test.ts`: the return URL never confirms; checkout is idempotent, and a retried `createSession` with the same key returns the same session; a provider timeout (injected `fetchFn`) → 502 `{error: {code: 'PROVIDER_UNAVAILABLE', message, errorId}}`, the hold stays active, and the retry with the same key succeeds
  - `mp:src/config.test.ts`: each mock-pay variable (`PORT`, `WEB_ORIGIN`, `MOCKPAY_PUBLIC_URL`, `API_WEBHOOK_URL`, `SLOW_DELAY_MS`, `DEV_CONTROLS` and the key/secret files) unset where required and invalid → startup fails with the variable named
  - `mp:src/pay-page.test.ts`: buttons; slow delays; `/dev` deliver repeats and orders events and re-signs each delivery; each key is checked against its hash and its scope (payments key on `/dev` → 403, dev key on `/v1` → 403); a repeated `Idempotency-Key` returns the first session or the first *successful* refund (a failed refund is not stored, so the retry runs again); `POST /dev/refunds/fail-next {count}` (dev key) makes the next N refunds fail with `503`; a `404` from the webhook is retried with backoff
  - adapter `mockpay.adapter.test.ts` (in `m/payments/unit/`): injected `fetchFn`, recorded fixtures, timeout, zod-invalid response
- **Implementation:**
  - `mock-pay` (`mock-pay/src/config.ts`, Fastify, in-memory sessions, HTML pay page, dispatcher, refunds, `/dev` controls).
  - The `payments` module: `CheckoutService`, `ProcessWebhookService`, `LatePaymentPolicy`, `RefundOrderService`, `RefundJob` (D43), `PaidUnfulfilledQuery`.
  - `PaymentProviderPort` + `MockPayAdapter`, the `requireWebhookSignature` hook, and the raw-body route under `/internal`.

### it-7 Purchases, receipts, gifts
- **Tests first:**
  - `receipt-id.test.ts`
  - `my-purchases.route.test.ts`: received and sent gifts; a refunded order carries `refundReason` (each of the four values) and the serials actually sold; `GET /api/orders/:id` returns the same fields
  - `isolation.test.ts` (REQ-27)
  - `gift-limit.test.ts` (REQ-25)
  - `gift-email-outbox.test.ts`: `memory` EmailProvider; sent; failure → backoff; dead after 8; the token is rotated per attempt; no log line contains a token
  - `gift-claim.test.ts`: the captured pino stream of a successful claim, a 410 claim and a request to `/api/gifts/claim/<token>/extra` (404) never contains the token; OK; second → 410; expired via FakeClock → 410; revoked → `410 REVOKED`; a claim racing a refund either succeeds before the refund or gets REVOKED, never both; wrong user → 404; GET never consumes
  - `mailpit.adapter.test.ts`: injected `fetchFn`, recorded fixture
- **Implementation:** the `purchases` module, the `EmailProvider` port with `MailpitEmailProvider` and `MemoryEmailProvider`, the `GiftEmailOutboxJob`, and the purchase/receipt/order/claim routes.

### it-8 Back-office API
- **Tests first:**
  - `create-drop.route.test.ts`: validation (a numbered drop of 1001 units → 400, 1000 → 201; pooled up to 100000), N units in one transaction, audit row, cache invalidated
  - `live-stock.route.test.ts`
  - `orders.route.test.ts`: fields; the delivery history rows with outcomes; the `status=refund_failed` filter
  - `refund-retry.route.test.ts`: only `refund_failed` can be retried (else `409 NOT_REFUNDABLE`); attempts reset; audit row; `GET /api/admin/kpi` counts
  - `pause.route.test.ts`
  - `refund.route.test.ts`: the route sets `refund_pending` and the job refunds (D43); units stay sold; quota freed; only confirmed orders refundable; double refund → 409; a gift order's claim link → 410 REVOKED
  - `authz.test.ts` extended to a table of every admin route
- **Implementation:** the `backoffice` module (one route module per use case, rule 80) with `audit_log` writes.

### it-9 Design system (frontend)
- **Tests first** (RTL + user-event):
  - `theme.test.ts`: primary colour, radius and font differ from Mantine defaults
  - `SerialPicker.test.tsx`: 4 states with distinct `aria-label`s ("Serial 7, sold"); roving tabindex; arrows, Home/End, PageUp/PageDown; Space toggles only free or mine cells; `aria-selected`; 300 cells
  - `DateTimeRangeFilter.test.tsx`: one trigger opens one popover with a range calendar plus from/to times; emits ISO values; clear; `to ≥ from`; Esc returns focus
  - `Countdown.test.tsx`: fake timers, server offset, `aria-live`
  - `StockMeter.test.tsx`: fixed segment layout, no jump on update
- **Implementation:** `frontend/src/shared/ds/`:
  - `theme.ts` (own palette, typography, radius, component defaults)
  - wrappers (`DvButton`, `DvBadge`, `DvCard`, `DvMultiSelect`, `DvRangeSlider`)
  - `SerialPicker` (CSS grid, `role="grid"`)
  - `DateTimeRangeFilter` (Mantine `Popover` + `DatePicker type="range"` + our own time inputs in the same popover)
  - `Countdown`, `StockMeter`

  Run the `modern-web-guidance` skill before building the UI (`AGENT.md`).

### it-10 Player UI
- **Tests first:**
  - `useLiveStock.test.tsx`: 2 s polling, paused while hidden
  - `CatalogFilters.test.tsx`: state ↔ URL, combined params
  - `ReservationPanel.test.tsx`: server-time countdown; expiry disables checkout; plain-language errors; a 502 `PROVIDER_UNAVAILABLE` shows "The payment provider is unavailable" with a **Try again** button while the countdown runs, and the button calls checkout again
  - `CheckoutResult.test.tsx`: pending → confirmed / failed / refunded, with the text chosen by `refundReason` (`late_sold_out` → "Payment refunded — sold out", `late_ended` → "Payment refunded — drop ended", `late_limit` → "Payment refunded — purchase limit reached", `admin` → "Refunded by support"); the same mapping in My purchases; `refund_pending` shows "Refund in progress"; `refund_failed` shows "Refund delayed — our team has been alerted"
  - `ReceiptQr.test.tsx`
  - `api-client.test.ts`: CSRF header on mutations; refetches the token after a 403 `CSRF_INVALID` once; a 500 body with `errorId` becomes an `ApiError` carrying it; a body that fails `ApiErrorSchema` becomes `ApiError{code: 'INTERNAL'}`
- **Implementation:**
  - Pages: Login, Catalog, Offer (quantity stepper or SerialPicker + "any available", gift recipient handle), Reservation (countdown, Checkout, Cancel), Checkout result, My purchases (QR modal, gifts), Claim gift.
  - The `ApiClient` plus feature `*Api` services (rule 31).
  - Desktop and ≥ 375 px layouts.

### it-11 Back-office UI
- **Tests first:**
  - `RequireRole.test.tsx`: the UI guard is only a convenience; the server enforces
  - `CreateDropForm.test.tsx`: the zod contract from `shared/`
  - `LiveStock.test.tsx`
  - `OrderDetail.test.tsx`: delivery rows; "Refund failed" badge with a Retry refund button
  - `KpiTile.test.tsx`
- **Implementation:** `/admin` routes: Drops (StockMeter, Pause/Resume, the KPI tile), Create drop, Orders, Order detail (serials, payment status, webhook deliveries, Refund with a confirm dialog, Retry refund for `refund_failed`).

### it-12 Proof tests
- **Tests (the deliverable),** in `backend/tests/proof/`, run by the `proof` service against `http://backend:8080` and `http://mock-pay:8081`. Compose gives the `proof` service the same `DATABASE_*`, `WEB_ORIGIN` and `HOLD_MINUTES` values as `backend`, plus `PROOF_BACKEND_URL` and `MOCKPAY_INTERNAL_URL` and the `demo_password` and `mockpay_dev_key` secret files that `loadProofConfig()` reads. The HTTP client does a CSRF fetch, sends Origin = `WEB_ORIGIN`, and keeps a per-player cookie jar. Logins use the handles plus `DEMO_PASSWORD_FILE` (the proof container mounts only `.secrets/proof/` read-only, D38). Each test creates its own drop via the admin API, so the tests are isolated and repeatable.
  1. `oversell-pooled.proof.test.ts`: a 50-unit pooled drop (limit 100); 10 players fire 500 parallel reserve → checkout → `/dev/.../deliver succeeded`; the test waits until no order is pending (polling the API with a deadline, no sleep loop in a shell), then expects 50 confirmed and stock `0/0/50`.
  2. `serial-and-limit.proof.test.ts`: 10 players × 2 parallel requests on serial #7 → 1 winner, paid, sold once; then one player fires 20 parallel requests on a limit-2 drop → ≤ 2 (expect exactly 2).
  3. `webhook-correctness.proof.test.ts`: `succeeded` ×3 + `failed` → 1 confirmed, stock `total-1/0/1`, history outcomes.
  4. `reservation-expiry.proof.test.ts`: application services + `FakeClock` against the stack DB. A reserves the last unit → the clock advances by hold + 1 s → `ReleaseExpiredService` → B reserves. Asserts the counters at each step.
- A custom Vitest reporter prints a fixed-width table (`KPI | PASS/FAIL | available/reserved/sold | ms`), the `paidUnfulfilled` count from `GET /api/admin/kpi` (D22, expected 0), and one line `PROOF_REPORT {json}` on stdout. No host bind mount is needed, so the Windows path problem never arises. The exit code is non-zero on any failure.

### it-13 Cross-platform scripts and verify-dropvault skill
- **Tests first:**
  - `scripts/tests/parity.test.mjs` (REQ-43): parses both scripts' subcommand tables, flags and exit-code constants (`EXIT_OK=0` … `EXIT_NOTHING_INSTALLABLE=8`, `EXIT_USAGE=9`, `EXIT_UNEXPECTED=10`, named identically in both)
  - `scripts/tests/check-cut.test.mjs`: the fixture trees live under `scripts/tests/fixtures/cut/` and the test passes them as the scan root, so its own literal patterns are never scanned (the test passes `--root scripts/tests/fixtures/cut/<case>`, which applies no exclusions, so the fixture's hit is found); a fixture tree with one `dev mode` line → 1 hit, exit 1; the same line with `<!-- cut-note -->` → 0; without `--root`, a repo copy whose only hits are in `scripts/check-cut.mjs`, `scripts/tests/check-cut.test.mjs` and `scripts/tests/fixtures/` → 0
  - `scripts/tests/helpers/run-script.mjs`: spawns `dropvault.sh`/`.ps1` with a fake `PATH`; sets `DV_TEST=1` unless called with `{testMode: false}`, which deletes any inherited `DV_TEST` from the child env; on Windows it runs `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File scripts\dropvault.ps1` (5.1, the supported minimum)
  - `scripts/tests/doctor.test.mjs` (REQ-39): `DV_CHECK_PORTS=abc` with `DV_TEST=1` → 9; the same value with `{testMode: false}` → ignored, the stub probe log shows the fixed ports; an unknown flag → 9; runs `dropvault.sh doctor --json` with a fake `PATH` of stub binaries and a bound port, and asserts per-item status and exit code 2; a stub `docker` that answers `docker ps --filter label=com.docker.compose.project=dropvault --format '{{.Ports}}'` (the exact call the script makes) with the port → "in use by dropvault (OK)", exit 0; owner naming from recorded `lsof` (macOS) and `ss` (Linux) output fixtures via stub binaries, including an `ss` line with no process field and a PATH without `lsof`/`ss` → FAIL with "owner unknown", exit 3
  - `scripts/tests/install-prereqs.test.mjs` (REQ-40): `--dry-run --os=<windows|macos|linux-debian|linux-fedora>` prints the exact commands; answering `n` runs nothing (exit 5); `--item git --yes` runs only that item; a stub `sudo -n` that fails with no TTY → command printed, exit 7; with a (pseudo-)TTY the stub `sudo` is called; no TTY and no `--yes` → exit 5 without reading stdin; a failing install command → exit 2; `--item disk` and `--item nope` → exit 8, nothing run; `docker-engine` (installed, not running) prints the start command, not an install
  - `scripts/tests/doctor.ps1.Tests.ps1` (Pester, on the Windows CI runner): `Get-NetTCPConnection` and `Get-Process` mocked → the owner is named; an owner whose process is not readable → "owner unknown" and exit 3; a `node` owner → the Ctrl+C hint and exit 3, in both `--mode docker` and `--mode dev`; the same four usage errors as `exit-codes.test.mjs` → 9 from `dropvault.ps1`, an unexpected exception inside a subcommand (a mocked `Get-Process` that throws) → 10, never 1; `DV_TEST_FAIL_IN=urls` → 10; a native command stub that exits 1 inside `Invoke-Native` without `-AllowExit` → 10; a stub that writes to stderr and exits 0 → success; with `-AllowExit` a stub exit 1 is returned and a following call sees `$LASTEXITCODE` reset to 0
  - `scripts/tests/exit-codes.test.mjs`: precedence (missing prerequisite + port conflict → 2); `up` passes doctor codes through and returns 6 on a simulated compose failure; `up` twice in a row → second run exits 0 (own ports are OK) and restarts nothing; `up` after a deleted master → `up -d --wait --force-recreate --no-deps backend mock-pay` is called, a first `up` never calls it; `dev` after `up` stops `web backend mock-pay` first; `dev` with a host port held by another program → 3 from doctor; `proof` with the stack down, or with only `postgres` healthy and `backend` stopped → 6; `proof` relaying a failing proof run (stub `docker compose run` exits 1) → 1; `install-prereqs` for the Docker engine on macOS whose engine does not answer (stub `open`, stub `docker info` failing) → 4, and on Linux after `usermod -aG docker` → 4; `reset --all` relays `up`'s non-zero code unmapped (2, 3, 6, 9, 10); `reset --all --yes` while a test listener holds a `DV_CHECK_PORTS` port → 3 and neither `compose down` nor the `.secrets/` deletion ran; `install-prereqs` without `--item` when only report-only items are missing → 8; usage errors → 9 for `dropvault.sh bogus`, `install-prereqs --item` with no value, `doctor --mode bad`, `up --nope` and `doctor` with `DV_TEST=1 DV_CHECK_PORTS=abc`, each before any stub is called (the stub log is empty); `DV_TEST_FAIL_IN=urls` → 10 with "unexpected error at line" on stderr, and the same for `doctor` and `up`; `up` relaying a doctor 3 still exits 3 (the ERR trap does not fire); `up` with `DV_TEST_FAIL_IN=doctor` → 10 (the failure inside the doctor subprocess is not swallowed); `doctor --mode dev` and `doctor --mode docker` with a `DV_CHECK_PORTS` port held by a test listener and the `ss-node.txt` fixture → 3, the message names `node` and carries the Ctrl+C hint; `up`, `dev` and `reset --all --yes` in the same state each exit 3 and print the hint; `down` runs only `docker compose down`
  - `scripts/tests/dev-runner.test.mjs` (`scripts/dev.mjs` with stub child commands and `DV_DEV_READY_TIMEOUT_MS`): prints `DROPVAULT_DEV_READY` only after all three health checks pass and keeps running; a stub that never becomes healthy → exit 6 after the deadline with every child **and the grandchild a stub spawns** gone (checked by pid); a crashed child → the others are ended, exit 6; `SIGINT` and `SIGTERM` end every child and grandchild and exit 0 (POSIX only, skipped on Windows, where Node cannot deliver a console Ctrl+C to another process); on all OSes a test calls `createRunner(...).shutdown()` directly and asserts every child and grandchild is gone (checked by pid); this covers the process-group path on Linux and macOS and the `taskkill /T /F` path on the Windows runner; importing the module starts nothing, and running `node <symlink to scripts/dev.mjs>` with stub commands (POSIX) still prints `DROPVAULT_DEV_READY`
  - `scripts/tests/seed-reset.test.mjs` (stub `docker`): `seed` and `reset` always call `docker compose run --rm migrate npm run db:seed` / `demo:reset`, in Docker mode and while a dev session runs, and pass a compose failure through as 6
  - `scripts/tests/reset-all.test.mjs` (stub `docker`): answering `n` → exit 5, `.secrets/` and volumes untouched; no TTY and no `--yes` → exit 5 without reading stdin; `--yes` → `compose down --volumes`, `.secrets/` deleted, `up` called, in that order
  - `scripts/tests/urls.test.mjs`: `urls --show-password` prints the password from a fixture `.secrets/`; without the flag and without a TTY it does not; `--json` never contains it
  - `scripts/tests/up-urls.test.mjs` (REQ-41, Linux CI with Docker): `up` then `urls --json`; asserts the output contains no password (no TTY in CI), so the GitHub job log never carries it
- **Implementation:**
  - **Subcommands** (identical in `dropvault.sh` and `dropvault.ps1`):

    Usage errors are checked first, before any other check or action, by one argument parser per script: an unknown subcommand, an unknown flag, a flag without its value (`--item` with nothing after it, checked explicitly), a bad `--mode`, or, when `DV_TEST=1`, a bad `DV_CHECK_PORTS` (the parser validates it too, so it never reaches doctor) → print the usage text and exit 9. So 9 applies to every row below and wins over every other code. Every row can also exit 10 (unexpected error), never 1: **bash** uses `set -Eeo pipefail` (no `set -u`, because bash 3.2 treats an empty `"${arr[@]}"` as unbound and exits 1 without running the trap; unset variables are avoided by defaulting every read with `${VAR:-}`) and `trap 'echo "unexpected error at line $LINENO" >&2; exit 10' ERR`; a command whose non-zero exit is expected is run as `if cmd; then` or `cmd || rc=$?`, so a passed-through code (`up` relaying whatever non-zero code doctor returns, unmapped; `proof` relaying the proof run's 1) never triggers the trap. A subcommand that calls another (`up`, `dev`, `reset --all` call `doctor`) runs it as a subprocess, `bash "$SELF" doctor --mode <mode> || rc=$?` (`SELF` is the script's absolute path, resolved once at startup with `SELF="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"`, and the it-13 test runs `up` through the real doctor subprocess (stub binaries only) so a wrong `SELF` fails, so a later `cd` to the repo root cannot break it; `--json` is not forwarded, the human output is shown; the environment, including `DV_TEST*`, is inherited), never as a function under `||`, because `||` would switch off `set -e` and the ERR trap for the whole function body. **PowerShell** keeps all logic in functions; the last line is `if ($MyInvocation.InvocationName -ne '.') { exit (Invoke-Main $args) }`, so Pester dot-sources the script without running it, calls `Invoke-Main @('doctor','--mode','bad')` and asserts the returned code (no `exit` inside functions). Output rule, because PowerShell joins any uncaptured pipeline output into a function's return value: all human output goes through `Write-Host` (and `--json` output through `[Console]::Out.WriteLine`), every other call's unused result is assigned to `$null`, `Invoke-Main` ends with `return [int]$code`, and `Invoke-Native` returns one `[pscustomobject]@{Output; ExitCode}`; a Pester case asserts that `Invoke-Main` returns a single `[int]` for `urls`, `doctor` and `doctor --json`, and `Mock`s `Get-NetTCPConnection`, `Get-Process` and `Invoke-Native` (a script function) to simulate tools; `Invoke-Native`'s own tests use stub `.cmd` files on a temporary `PATH` (`@exit /b 1`, `@echo progress 1>&2 & exit /b 0`). It reads `$args` by hand (no `param()` block, which in 5.1 cannot bind `--item`-style flags), sets `$ErrorActionPreference = 'Stop'` and `Set-StrictMode -Version 3.0`, runs every native command (`docker`, `git`, `wsl`, `winget`) through `Invoke-Native`, which first checks `Get-Command` (a missing binary throws a clear error), sets `$ErrorActionPreference = 'Continue'` locally and `$global:LASTEXITCODE = 0`, runs `& $exe @args 2>&1 | ForEach-Object { "$_" }` (stderr lines become plain text, so progress output on stderr never throws), returns the output and the exit code, and throws only on a non-zero `$LASTEXITCODE` unless the caller passes `-AllowExit`, and wraps the body of `Invoke-Main` in `try/catch`, which prints the error and its line and returns 10. Test hook: with `DV_TEST=1`, `DV_TEST_FAIL_IN=<subcommand>` makes that subcommand run a failing command first, so both scripts' unexpected-error path is tested.

    | Subcommand | Does | Exit codes |
    |---|---|---|
    | `doctor [--json] [--mode docker\|dev]` | checks Git, Docker CLI, engine running and its version ≥ 25 (`docker version --format '{{.Server.Version}}'`; an older engine is a missing item with the upgrade command; a missing engine is a missing item with its start command), Compose ≥ 2.24, WSL2 (Windows), ports 5173/8080/8081/8025/`DV_PG_PORT` (names the owning process: `lsof -nP -iTCP:<port> -sTCP:LISTEN` on macOS, `ss -ltnpH` on Linux, `Get-NetTCPConnection -State Listen -LocalPort <port>` + `Get-Process` on Windows PowerShell 5.1; the ports checked are 5173, 8080, 8081, 8025 and `DV_PG_PORT`. Test-only override: `DV_CHECK_PORTS` (comma list) is honoured only together with `DV_TEST=1` (so a stale variable in a user's shell changes nothing); each entry must be an integer 1–65535, otherwise the script prints "DV_CHECK_PORTS: bad value <v>" and exits 9 (usage error, test-only; never seen by the skill, because the skill never sets `DV_TEST`). `doctor.test.mjs` covers: a bad value with `DV_TEST=1` → 9; the override ignored without `DV_TEST=1` (the fixed list is probed, asserted via the stub probe log); and the test helper sets `DV_TEST=1` in every spawned script's env. The `scripts` tests that need a busy port open a listener on port 0, read the assigned port and pass it in `DV_CHECK_PORTS`, so they never touch the fixed ports or a running stack and run in parallel; `up-urls.test.mjs` is the exception, it is in the `stack` project (Linux CI, `fileParallelism: false`) and uses the fixed ports. Both `.sh` and `.ps1` honour the override the same way; the Pester tests open a `[Net.Sockets.TcpListener]` on port 0 for the busy case. The owner tool is chosen by `uname -s` (`Darwin` → `lsof`; `Linux` → `ss`, else `lsof`; Windows → `Get-NetTCPConnection`), overridable for tests with `DV_PORT_OWNER_TOOL=lsof\|ss`, so Linux CI runs both the `lsof` and the `ss` fixtures through stub binaries on a fake `PATH`; the owner in every test comes from those fixtures (`*-node.txt` names `node`), never from the real tools. A port counts as busy by a connect probe (bash `exec 3<>/dev/tcp/127.0.0.1/<port>`, PowerShell `[Net.Sockets.TcpClient]::new().ConnectAsync(...).Wait(500)`), independent of the owner lookup. The owner lookup uses formats that need no column parsing and no `jq`: `lsof -nP -iTCP:<port> -sTCP:LISTEN -Fpc` (field lines `p<pid>` and `c<command>`), `ss -ltnpH "sport = :<port>"` (the filter makes IPv4, IPv6 and `*:` addresses irrelevant; the owner is read with `sed -n 's/.*users:(("\([^"]*\)",pid=\([0-9]*\).*/\1 \2/p'`). Fixtures live in `scripts/tests/fixtures/ports/` (`lsof-node.txt`, `lsof-empty.txt`, `ss-node.txt`, `ss-v6.txt`, `ss-noproc.txt`). When the tool is missing (no `lsof`/`ss`), prints nothing (a non-root `lsof` cannot see another user's socket) or prints no owner (another user's or root's process), the item still FAILs and says "owner unknown (run as the owning user or with sudo to see it)"; a port published by this compose project's own containers is OK, see Script rules; in every mode, a port owned by `node` adds "a dev session may already be running: stop it with Ctrl+C in its terminal", so `up` and `reset --all` show it too), free disk ≥ 4 GB, Node 24 + npm (dev mode) | 0 OK, 2 missing prerequisite (wins), 3 port conflict, 9 usage error |
    | `install-prereqs [--item <name>] [--yes] [--dry-run]` | for each missing item (or only `--item`) prints the command and asks `y/N`; if every missing item is report-only it prints the advice and exits 8; `--yes` means the caller already asked the user (the skill). A step that needs elevation runs normally on an interactive terminal (sudo, the macOS installer and UAC prompt the user themselves; on Windows the admin step runs through `Start-Process -Verb RunAs -Wait`). Without a terminal (the skill) it runs only when `sudo -n true` succeeds or PowerShell is already elevated; otherwise it prints the command and exits 7. Without a terminal and without `--yes` it asks nothing and exits 5 | 0 done (rerun `doctor`), 2 an install command failed (its output is shown; the item is still missing), 4 user action needed (reboot, re-login, Docker Desktop first run), 5 declined, 7 elevation needed, 8 nothing installable (report-only or unknown `--item`) |
    | `up` | `doctor` → hash the consumer folders in `.secrets/` (none on a first run) → `docker compose up -d --build --wait` (secrets-init, migrate + seed, backend, mock-pay, web, mailpit) → if a hash existed before and changed: `docker compose up -d --wait --force-recreate --no-deps backend mock-pay` (recreated with the new secrets and waited healthy) → `urls` | 0; doctor's non-zero code relayed unmapped (2, 3, 9 or 10); 6 with the last 50 log lines of the failing service |
    | `dev` [cuttable] | `doctor --mode dev` (engine, tools and Node first; own containers exempt as in Docker mode) → `docker compose stop web backend mock-pay` (the engine is known to answer here; frees 5173/8080/8081 if `up` ran before; non-destructive) (doctor already exited 3, with the owner named and the dev-session hint, if another program holds one of the ports) → `fnm use` → `npm ci` → `docker compose up -d --wait postgres mailpit` (secrets-init runs as their dependency) → `node scripts/with-host-env.mjs npm run db:migrate` and `… db:seed` → `node scripts/dev.mjs` in the foreground (backend, mock-pay, Vite on the host, children per "Dev runner" below). `dev.mjs` polls the host `/healthz` of backend and mock-pay and the Vite root with a `DV_DEV_READY_TIMEOUT_MS` deadline (default 120 s, inside Node, not a shell sleep), then prints `DROPVAULT_DEV_READY` and the URLs (the `urls` output), and **keeps running** until Ctrl+C. On a start failure, a crashed child or a missed deadline it ends its process trees before exiting 6 | 2/3 from doctor (before anything starts); 6 on start failure or a missed deadline; 0 after Ctrl+C |
    | `seed` / `reset` / `reset --all [--yes]` | `docker compose run --rm migrate npm run db:seed` (idempotent, re-hashes demo passwords) / the same with `demo:reset` (re-arm the demo drops); both always run in the migrate container, which uses the compose PostgreSQL that dev mode uses too, so the same command works in either mode / first `doctor --mode docker` (exit 2/3 before anything is touched, so a running dev session, whose host processes hold 5173/8080/8081, stops `reset --all` with the Ctrl+C hint and nothing is wiped), then after a `y/N` confirmation (or `--yes`; with no terminal and no `--yes` it asks nothing and exits 5): `down --volumes`, delete `.secrets/`, `up` (fresh secrets and database; the only way to rotate `pg_password`) | 0; 5 declined; doctor's and `up`'s non-zero code relayed unmapped |
    | `urls [--json] [--show-password]` | prints Frontend `http://localhost:5173`, Backend API `http://localhost:8080` (+ `/healthz`), Mock pay `http://localhost:8081`, Mailpit `http://localhost:8025`, the handles and, **only when stdout is a TTY or with `--show-password`**, the demo password (read from `.secrets/demo_password`, D38); `--json` never includes it | 0 |
    | `proof` | checks that `backend` and `mock-pay` are running and healthy (for each of `backend` and `mock-pay`: `docker ps --filter label=com.docker.compose.project=dropvault --filter label=com.docker.compose.service=<name> --filter health=healthy` must return a row); if not, prints "stack not running, run up" and exits 6. In dev mode the backend containers are stopped, so this check fails with the hint "the proof tests run against the Docker stack: stop dev with Ctrl+C, then run up". Then `docker compose --profile tools run --rm proof`; relays the table; exit = test result | 0 pass, 1 fail, 6 stack not running |
    | `logs [service]` | convenience | 0 |
    | `down [--volumes]` | `docker compose down [--volumes]`; a dev session is stopped with Ctrl+C in its own terminal (the README says to do that first) | 0 |

  - **Item ids** (shared by `doctor --json` and `install-prereqs --item`): `git`, `docker` (install), `docker-engine` (start an installed engine), `wsl` (Windows), `compose` (too old: upgrade command), `node` (dev mode) are **installable**; `disk` (below 4 GB) and `ports` are **report-only**. `doctor --json` marks each item `installable: true|false`; a failing `disk` or `compose` counts as a missing prerequisite (exit 2), a busy port as exit 3. The skill passes only installable items to `install-prereqs`; for report-only ones it shows the advice and stops. `install-prereqs --item` with a report-only or unknown id prints the advice or the valid ids, runs nothing, and exits 8.
  - **Install commands** (always printed, run only after confirmation):

    | Item | Windows (winget) | macOS (Homebrew; prints how to install brew if missing) | Linux (apt / dnf) |
    |---|---|---|---|
    | Git | `winget install -e --id Git.Git` | `brew install git` | `sudo apt-get install -y git` / `sudo dnf install -y git` |
    | WSL2 (Windows only) | `wsl --install` (admin; reboot → exit 4) | — | — |
    | Compose too old | `winget upgrade -e --id Docker.DockerDesktop` | `brew upgrade --cask docker` | `sudo apt-get install -y docker-compose-plugin` / `sudo dnf install -y docker-compose-plugin` |
    | Docker | `wsl` first if missing, then `winget install -e --id Docker.DockerDesktop`, then `Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"` and exit 4 with "accept the Docker Desktop first-run dialog, then rerun" | `brew install --cask docker`, then `open -a Docker` (exit 4 until the engine answers) | Docker's official repository install from docs.docker.com (the script runs the steps for Debian/Ubuntu or Fedora), `sudo systemctl enable --now docker`, `sudo usermod -aG docker $USER` → re-login (exit 4) |
    | Docker engine not running | `Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"` → exit 4 until it answers | `open -a Docker` → exit 4 until it answers | `sudo systemctl start docker` |
    | Node 24 (dev mode) | `winget install -e --id Schniz.fnm`; `fnm install` | `brew install fnm`; `fnm install` | `curl -fsSL https://fnm.vercel.app/install \| bash`; `fnm install` |

  - **Dev runner** (`scripts/dev.mjs`, plain Node, no dependency, D48): exports `createRunner({commands, readyTimeoutMs})`, which returns `{start, shutdown, children}`; the auto-start runs only behind a main guard that compares real paths (`fs.realpathSync(process.argv[1])` against `fs.realpathSync(fileURLToPath(import.meta.url))`, case-insensitively on Windows), so a symlinked checkout or a different drive-letter case still starts it, so tests import it without launching anything and pass stub commands; `shutdown()` ends exactly the children in that runner's own list. The runner starts each child through `node` on the tool's JS entry (`node_modules/tsx/dist/cli.mjs watch …`, `node_modules/vite/bin/vite.js`, the mock-pay entry), never through `npm`/`npm.cmd` wrappers, with `hostEnv()` as `env`. POSIX: `spawn(..., {detached: true})`, so each child leads its own process group; shutdown sends `SIGTERM` to the group (`process.kill(-pid)`), waits 5 s, then `SIGKILL`. Windows: shutdown runs `taskkill /PID <child pid> /T /F` for each child it spawned itself (pids from its own memory, never from a file). Triggers: Ctrl+C (`SIGINT`, delivered on all OSes), `SIGTERM` (POSIX only), a missed readiness deadline and a crashed child.
  - **Script rules:**
    - bash 3.2 compatible (macOS default: no associative arrays), checked in CI on `macos-latest` `/bin/bash` (D35). Docs always call it as `bash scripts/dropvault.sh …`, so a missing exec bit never matters; the file is also committed with mode 100755.
    - PowerShell 5.1 compatible, with `Set-StrictMode -Version 3.0` and `$ErrorActionPreference = 'Stop'` (see the usage-error paragraph above the subcommand table).
    - No `sleep` polling: health waiting is done by `compose --wait`.
    - `up` and `dev` create `.secrets/` as the current user before calling compose; ownership of the files comes from the repository owner (D38), so the scripts and the plain compose path behave the same.
    - Compose project name is fixed (`name: dropvault` in `docker-compose.yml`); doctor recognises its own containers with `docker ps --filter label=com.docker.compose.project=dropvault --format '{{.Ports}}'` (no JSON parsing in bash 3.2).
    - `fnm` in a non-interactive script: `eval "$(fnm env)"` (bash) / `fnm env --use-on-cd | Out-String | Invoke-Expression` (PowerShell) before `fnm use`.
    - Secrets are never echoed, except the demo password in `urls` on an interactive terminal (or `--show-password`), which is the operator's own screen and never a log.
  - **`.cursor/skills/verify-dropvault/SKILL.md`** (canonical; `node scripts/sync-ai-rules.mjs --write` generates `.claude/skills/verify-dropvault/SKILL.md` and the `.vibe` copy; `--check` runs in verify). General rule for every step: a script exit code that the step does not name (for example 9, or 1 outside `proof`) stops the skill, which shows the command, the code and the output:
    1. Detect the OS: `$env:OS -eq 'Windows_NT'` (checked first, so Git Bash on Windows still gets the `.ps1`) → `.ps1`, else `uname` → `.sh`.
    2. Ask for the mode: Docker (default) or dev. If the `dev` cut fired, the skill offers Docker only and the README's dev section is replaced by a "cut" note (both are part of the cut).
    2b. Run `doctor --json --mode <chosen mode>` and show the table. Its exit code is 0, 2 or 3:
       - 0: go to step 5.
       - 2: for each missing item, show the install command and ask the user (AskUserQuestion). On yes, run `install-prereqs --item <name> --yes`; on no, record it as declined and stop at the end of the list.
       - 3: show the busy port and its owning process. Ask the user to stop that process, or (for PostgreSQL only) set `DV_PG_PORT` to a free port. Rerun doctor.
    Doctor runs at most 3 times per skill run (rule 18); after that the skill stops and shows what is still missing.
    3. Act on the `install-prereqs` exit code:
       - 0: rerun doctor (back to step 2b).
       - 2: the install command failed: show its output and stop.
       - 8: the item cannot be installed by the script: show the advice and stop.
       - 4: stop and tell the user to reboot, re-login or finish the Docker Desktop first run, then rerun the skill.
       - 5: stop; the user declined.
       - 7: show the printed command and ask the user to run it in an admin or sudo shell (in Claude Code: type `! <command>` in the prompt), then rerun doctor.
    5. Docker mode: run `up`. It exits 0, relays doctor's code (2 or 3: back to step 2b, same mode; 9 or 10: the general stop rule), or exits 6: show the last log lines of the failing service and stop. Dev mode: `dev` is a long-running foreground process, so the skill does not run it. It shows the exact command (`bash scripts/dropvault.sh dev` or `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 dev`), asks the user (AskUserQuestion) to run it in a separate terminal and to answer once it printed `DROPVAULT_DEV_READY` (or the exit code if it stopped), then checks `http://localhost:8080/healthz`, `http://localhost:8081/healthz` and `http://localhost:5173/` once each. An exit 2 or 3 reported by the user → back to step 2b, same mode; a 6 or a failed check → show what failed and stop. Either path covers dependency install, migrate, seed and starting the frontend and backend.
    6. Run `urls` and print the URLs and handles. The skill's shell is not a TTY, so the password is not printed into the transcript; tell the user to run `bash scripts/dropvault.sh urls` (or `scripts\dropvault.ps1 urls`) in their own terminal, or open `.secrets/demo_password`, to see it.
    7. In dev mode, skip `proof`: say that the proof tests run against the Docker stack and offer (AskUserQuestion) to switch: the user stops `dev` with Ctrl+C, then the skill runs `up` and `proof`. In Docker mode run `proof` (exit 0 pass, 1 fail, 6 if the stack is not running) and print the pass/fail table with stock numbers and the `paidUnfulfilled` count.
    8. Summarise: what passed, what failed with the first error and the last log lines.
    - Never edit code or tests to make a check pass. Never run `down --volumes` unless the user asks.

### it-14 Docs, release and full verification
- **README** (rule 60: no emails or passwords; only loopback URLs):
  1. What DropVault is.
  2. Quick start per OS, in at most 3 steps each:
     - Windows: install prerequisites → `git clone` → `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 up`
     - macOS / Linux: install prerequisites → `git clone` → `bash scripts/dropvault.sh up`
     - the plain alternative `docker compose up -d --wait`
  3. "Or let Claude do it": run `/verify-dropvault`.
  4. The prerequisites table per OS, with exact versions and install commands (the same as the script).
  5. URLs; a prominent **Test logins** table (handles `admin`, `player1`…`player10`), with the one-line command that shows the password: `bash scripts/dropvault.sh urls` / `scripts\dropvault.ps1 urls` in your own terminal, or open `.secrets/demo_password`. `up` run in a terminal also prints it at the end; the skill and the plain `docker compose` path do not.
  6. The demo script: watch a countdown → reserve → pay succeed/fail/slow → My purchases QR → gift → open the email in Mailpit → claim → back office pause/refund.
  7. Demoing a late payment: `HOLD_MINUTES=1 SLOW_DELAY_MS=90000 docker compose up -d --wait backend mock-pay` (PowerShell: set `$env:HOLD_MINUTES=1; $env:SLOW_DELAY_MS=90000` first), so the webhook arrives after the hold ends; pay with Slow. Afterwards run plain `docker compose up -d --wait` to restore the defaults; in PowerShell first `Remove-Item Env:HOLD_MINUTES, Env:SLOW_DELAY_MS`, because `$env:` values stay set for the whole session. Running the proof tests and the skill.
  8. Dev mode (or, if the `dev` cut fired, a one-line "cut" note marked `<!-- cut-note -->`, and `node scripts/check-cut.mjs` must report 0 hits before it-14 is done); package scripts (`verify`, `verify-fast-part`, `test:proof`, `db:*`).
  9. Architecture overview and the services table.
  10. Troubleshooting: ports in use, Docker not running, WSL2, Apple Silicon, corporate proxy, line endings, SELinux, rotating secrets and resetting volumes (`reset --all`), elevation (exit 7).
  11. "What I cut" (each line that names the dev cut carries `<!-- cut-note -->`).
- **DECISIONS.md:**
  - The 7 decisions (options considered / choice / trade-off) from D1–D7.
  - **Caching:** D7.
  - **Latency:** the NFR-2 targets. Threats: the hot counter row, lock waits, pool exhaustion, scrypt during login storms, the sweeper competing with reserves.
  - **Scale** (half a page; 300k players in 10 s for 10k units): what breaks first (the connection pool and the single `offer_stock` row, then catalog reads, then login CPU), and the changes:
    - CDN-cached catalog, with stock in its own small endpoint
    - a waiting room with admission tokens
    - pooled holds in Redis Lua with sharded counters, PostgreSQL as an async ledger
    - queue-based webhook ingestion
    - AWS: CloudFront + S3, WAF + Bot Control, ALB + ECS Fargate, Aurora PostgreSQL + RDS Proxy, ElastiCache Redis, SQS, EventBridge Scheduler
  - **Security:** what is built, plus what I would add before production: reserve rate limits per player and IP, bot protection at drop open, a login limit per handle as well as per IP (scrypt makes each attempt cost 32 MiB), gift-recipient abuse limits (quota griefing, handle enumeration), trusted-proxy hardening, deeper validation, a secret manager, alerting on admin actions.
  - Rule exceptions (§2.2), own KPI (D22), the back-office proposal (D21), the refund decision (D23).
  - **AI workflow:** CLAUDE.md, rules and skills, plan → `:check` → iterations, subagent reviews, with one real "Claude was wrong" example captured during implementation.
- **AI_LOG.md:** completed.
- **Roadmap:** update the todos via a haiku subagent.
- **Timed clean-machine runs** on Windows 11, macOS (Apple Silicon) and Ubuntu, both via the README steps and via `/verify-dropvault`; record the times.
- **Verification:** full `npm run verify`, the manual end-to-end of every scenario not covered end-to-end by automation (REQ-4, 5, 8, 16 have component/route tests but no browser run; REQ-25's Mailpit inbox; REQ-38, 40, 42, 44 on each OS), and a keyboard-only pass through the SerialPicker and the DateTimeRangeFilter.

## 11. Verification summary

| Level | What |
|---|---|
| Unit | Drop state, limit math, payment state machine (full table), signature, receipt id, config, clock, ds components, ApiClient CSRF |
| Integration (real PostgreSQL) | Every inventory race (pooled 500→50, serial 20→1, limit 20→2, "any" distinctness, overlapping serial sets); expiry and lazy release; webhook idempotency (delivery rows), unknown order, out-of-order, late payment, webhook vs sweeper/cancel; refund retry, lease and idempotency key; KPI query; gift outbox; authz on every admin route; isolation; CSRF; gift claim; cache invalidation |
| Adapter fixtures | `MockPayAdapter`, `MailpitEmailProvider` with an injected `fetchFn` and recorded responses; no live calls in CI |
| Scripts | Parity, doctor (stub PATH), install dry-run per OS, Pester on Windows CI, `up`/`urls` on Linux CI, shellcheck, PSScriptAnalyzer |
| Proof (running stack) | The 4 KPI tests via the `proof` container, through `dropvault proof` and `/verify-dropvault` |
| Manual end-to-end | README quick start and the skill on Windows, macOS and Linux (timed); demo script; mobile width; keyboard-only |

## 12. Out of scope / future

- Out of scope per the brief (Brief §7): real payment provider, real email provider, cloud deployment, mobile apps, multi-currency, multi-language UI.
- Not built (written in DECISIONS only): virtual queue or waiting room, Redis hot path, SSE/WebSocket, bot protection, reserve rate limiting, the production deploy validator.
- Optional extras skipped: add stock mid-drop, sales chart per minute, CSV export, fraud flags, wishlist, bundle discounts, receipt email.
- Not tested: Linux distributions other than Debian/Ubuntu/Fedora; Docker alternatives (Podman, Colima, Rancher) are documented as "should work", untested.
- Extension points: `PaymentProviderPort`, `EmailProvider`, the `stock_type` text CHECK.

## 13. Assumptions and open questions

- Assumption: the final deliverable is a public GitHub repo, so CI is GitHub Actions; the current GitLab origin is only a workspace.
- Assumption: GitHub-hosted Windows and macOS runners cannot run the Linux containers, so the full Docker path on those OSes is verified by hand in it-14.
- Assumption: 10 seeded players are enough for the proof tests (500 attempts = 10 players × 50 requests on a limit-100 drop).
- Assumption: no player deletion feature; FKs `ON DELETE RESTRICT`.
- Assumption: the gift claim requires the recipient to be logged in (defence in depth beyond the token).
- Assumption: Mailpit's HTTP send API is used instead of SMTP, to avoid an SMTP library. This is recorded as a rule-44 exception in §2.2.
- Assumption: printing the per-install demo password by the `urls` subcommand on an interactive terminal only is acceptable under rule 13, because it is not a log and is a local demo credential.
- Assumption: Mantine's `DatePicker` (range) is an acceptable base primitive inside our own DateTimeRangeFilter (Brief §2.7 "own extension work"); the time inputs, popover composition, validation and keyboard flow are ours.
- Assumption: a "Claude was wrong" example will happen during implementation and will be recorded verbatim.
- Assumption: no deploy pipeline is built, so the BUGBOT deploy-validator checks are N/A.
- Assumption: `.secrets/` masters (0600, host user) and per-consumer copies (0444, needed because the containers run as other non-root users) are acceptable for a local demo (D38).
- Assumption: Docker on Linux and macOS honours `user`-less root containers writing to a bind mount and the later `chown` (true for Docker Engine and Docker Desktop; rootless Docker maps root to the host user, which is also fine).
- Deferred (Low, by user decision 2026-12-08 to fix only Medium and higher): review run 24 N-230 (Pester usage-error count and the unreachable relayed 9) and N-231 (not-found detection via `request.is404`, the `frameworkErrors` 5xx trigger, a `libCode` test). Settle them during it-1 and it-13.
- Deferred (Low, same decision): review run 25 N-232 (`error-mapper.test.ts` cases for the 502 `AppError` exception and a non-`AppError` 502), N-233 (list the Pester single-`[int]` case in the it-13 tests-first bullet and the REQ-43 row), N-234 (name the 5 s provider timeout as an exported constant of `MockPayAdapter`). Settle them in it-1, it-6 and it-13.
- Open question: none blocking. D12, D27–D39, D42–D49 and the §2.2 rule-13 logging and rule-21 mock-pay rows are defaults, open for correction before it-1.
