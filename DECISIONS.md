# Decisions

Every decision of the DropVault MVP, as built. The source plan is `docs/plans/dropvault_mvp.plan.md` (section 2); this file is checked against the code, and where the code differs from the plan the difference is written under "Implementation decisions" and marked `(implementation, 2026-12-09)`.

Contents: the design decisions D1 to D49 (D1 to D7 are the seven decisions the brief asks for), then Caching, Latency, Scale, Security, Own KPI and the back-office proposal, Implementation decisions, Rule exceptions and interpretations, and the AI workflow.

## Design decisions

D1 to D49 as built. The decisions marked `(user)` in the plan were approved on 2026-12-08; the others were defaults chosen by the agent and are open for correction. D1 to D7 are the seven decisions the brief asks for (Brief section 4); each has the options considered, the choice and the trade-off.

### D1 Data store (Brief §4.7)

Options considered: PostgreSQL plus Redis for the hot counter; Redis only; PostgreSQL only.

Choice: **PostgreSQL 17 only**. READ COMMITTED + row locks + atomic conditional UPDATEs + CHECK constraints; SERIALIZABLE is not needed

Trade-off: The single store is the first bottleneck at 300k players (see Scale)

### D2 Inventory model (Brief §4.1)

Options considered: Pooled counters only; one row per unit only; both, picked per drop.

Choice: **Mixed**: pooled = one `offer_stock` counter row (`available/reserved/sold`, CHECK sum = total, each ≥ 0) plus a `reservations` ledger; numbered = one `units` row per serial (`free/reserved/sold`) plus the same counter row, updated in the same transaction

Trade-off: Contention on a hot counter row; two code paths

### D3 Concurrency (Brief §4.2)

Options considered: SERIALIZABLE transactions with retries; optimistic version columns; advisory locks per offer; atomic conditional UPDATEs plus row locks.

Choice: **Atomic conditional UPDATEs + row locks**: pooled `UPDATE … WHERE available >= n RETURNING`; specific serials `UPDATE units … WHERE serial = ANY($) AND status='free'` (row count must equal the request, else rollback); "any" `FOR UPDATE SKIP LOCKED LIMIT n`; per-player limit under `SELECT … FOR UPDATE` on a `player_offer_quota (player, offer)` row

Trade-off: Lock waits under extreme contention on one offer

### D4 Expiry (Brief §4.3)

Options considered: A TTL key in a cache; a sweeper only; lazy release only; a ledger column plus a sweeper plus lazy checks.

Choice: **DB ledger + sweeper + lazy**: `reservations.expires_at`; the sweeper (every 5 s) releases expired holds in `SKIP LOCKED` batches; reserve and confirm also treat `expires_at <= clock.now()` as expired. Every time rule reads an injected `Clock`

Trade-off: Display counters can lag ≤ 5 s; never wrong for selling

### D5 Webhook (Brief §4.4)

Options considered: Dedupe by order state alone; dedupe by provider event id with terminal states; a queue between the route and the state machine.

Choice: **Event-id dedupe + terminal states**: `webhook_events` UNIQUE(`provider_event_id`) decides whether an event is new, and the append-only `webhook_deliveries` log records every signature-valid delivery with its outcome (D42); the order row is locked `FOR UPDATE`, then its reservation (lock order D44); `pending → succeeded | failed`. **Money-in always wins:** after `succeeded`, a `failed` is `ignored_terminal`; a `succeeded` arriving after `failed` (captured money) goes through F6, fulfil or refund. Orders already `confirmed`, `refund_pending`, `refunded` or `refund_failed` ignore every further event (`ignored_terminal`). Invalid signatures are rejected before any DB write

Trade-off: Requires stable provider event ids (we own the mock)

Implementation (2026-12-09): a webhook whose amount or currency differs from the order is never applied (see Implementation decisions).

### D6 Late payment (Brief §4.5)

Options considered: Always refund a late payment; always reject the late payment up front; fulfil if stock remains, otherwise refund.

Choice: **Fulfil if stock, else auto-refund**: late `succeeded` → in one transaction release the stale hold, then try to re-reserve (numbered: the same serials if still free, otherwise any free serials; pooled: any units; limit re-checked; never after the drop has ended). On success → `confirmed`; otherwise `refund_pending` → mock refund after commit → `refunded`, and the player sees why: "Payment refunded — sold out", "— drop ended" or "— purchase limit reached"

Trade-off: More state-machine branches to test

### D7 Caching (Brief §4.6)

Options considered: No cache; cache the whole offer response including stock; cache only the static catalog metadata and join fresh stock per request.

Choice: **Cache static catalog only**: in-process LRU keyed by the normalised filter query **without `state`** (never including stock), TTL 30 s, cleared on any back-office write. The cached value is the ordered list of offer metadata matching the non-stock filters; each request then joins fresh `offer_stock`, derives the state from `clock.now()`, applies the `state` filter and paginates, so a drop that sells out or opens is reflected at once. Never cached: stock counters, unit grid, reservations, orders, receipts, sessions, CSRF tokens. Those responses send `Cache-Control: no-store`, and Caddy adds nothing to `/api/*`

Trade-off: A per-instance cache (CDN/Redis described for scale)

### D8 Backend stack

**Fastify 5 + Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) + PostgreSQL 17 + zod 4** (user; adapter approved 2026-12-08). The inventory SQL is raw (`$queryRaw`/`$executeRaw`) inside `$transaction`; `prisma.config.ts` at `backend/`

Trade-off: Prisma hides SQL, so the critical queries are raw and covered by integration tests

### D9 Frontend base library

**Mantine 9** + React 19 + Vite 8 + TanStack Query 5 + react-router 8; our own themed layer in `frontend/src/shared/ds/`. SerialPicker and DateTimeRangeFilter are composed by us

Trade-off: Bundle size

### D10 Live stock

**Short polling every 2 s**, paused while the tab is hidden; back office and players

Trade-off: ≤ 2 s staleness

### D11 Login

**Handle + password, password generated per install**. `secrets-init` writes a random demo password; the seed hashes it with the shared `PasswordHasher` (D40) and re-hashes the demo accounts on every run, so a rotated password takes effect after `seed`; the `urls` subcommand prints the handles, and the password only on an interactive terminal. No password in the repo, README or logs. Rule 41 exception, see §2.2

Trade-off: Not passwordless

### D12 Sessions

Opaque 32-byte token; only its SHA-256 is stored in PostgreSQL; rotated on login; `HttpOnly`, `SameSite=Lax`, `Secure` in production; `POST /api/auth/logout` (this session) and `/api/auth/logout-all`; `GET /api/auth/me` is the source of truth; `requireAuth` and `requireRole('admin')` hooks

Trade-off: A DB lookup per request

### D13 CSRF

**`@fastify/csrf-protection`** (user, approved 2026-12-08) with `@fastify/cookie` signed secret cookie, token bound to the session via `getUserInfo`; `GET /api/auth/csrf` issues it; `ApiClient` sends `X-CSRF-Token` on POST/PUT/PATCH/DELETE; missing or invalid → `403`. Composed with an Origin check in `browserStateChangeHooks`

Trade-off: One dependency; the client fetches the token

### D14 Repo layout

**npm workspaces `backend/`, `frontend/`, `mock-pay/`, `shared/`**, so every path-scoped rule (`backend/**`, `frontend/**`) applies

Trade-off: —

### D15 Run mode

**Docker-first + optional native dev**: Docker needs only Git + Docker and is identical on all OSes; dev mode runs backend, mock-pay and the Vite frontend on the host (Node 24) with Postgres + Mailpit in Docker, on the same ports

Trade-off: Two paths to document and test

### D16 Prerequisites

**Detect, print the exact OS command, run it only after confirmation**. Never silent elevated installs; stops and explains when a reboot or re-login is needed

Trade-off: The user confirms each install

### D17 Scripts

**Twin scripts**: `scripts/dropvault.sh` (bash 3.2+, macOS/Linux) and `scripts/dropvault.ps1` (Windows PowerShell 5.1+ / pwsh 7), same subcommands and exit codes; a parity test keeps them in sync

Trade-off: Two scripts to maintain

### D18 Containers

**postgres, secrets-init, migrate, backend, mock-pay, web (Caddy), mailpit, proof (on demand)**, all host ports bound to `127.0.0.1` (see §4.2)

Trade-off: 7 services + 1 on demand

### D19 Web server

**Caddy** on `caddy:2.11.9-alpine` (digest-pinned, §2.3): static SPA + `reverse_proxy /api/*` to backend, `admin off`, `auto_https off`, non-root user, security headers, body limit

Trade-off: Bigger image than nginx; memory safety and secure defaults preferred

### D20 Gift link delivery

**Email to Mailpit** through an `EmailProvider` port: `mailpit` adapter (Mailpit HTTP send API, plain `fetch`, no SMTP library) for local, `memory` for tests; production refuses both (fail fast). Built as rule 44's `EmailProviderFactory` in `backend/src/infrastructure/email/`, with only the `memory` and `mailpit` branches; the rule-44 exception is in §2.2. A raw token is never stored or logged; an outbox job generates the token at send time

Trade-off: One more container

### D21 Back-office capability (Brief §2.6)

**Pause/resume a live drop, built**: a paused drop rejects new reservations; existing holds can still pay and expire normally

Trade-off: Extra branch in the state derivation

### D22 Own KPI (Brief §3)

**Paid-but-unfulfilled = 0**: every `succeeded` payment ends `confirmed` or `refunded` within 60 s, or is surfaced as `refund_failed` (a visible breach for manual action) when the provider keeps failing; a refund job (5 s ticks, backoff, terminal `refund_failed`, F6), an admin "Retry refund" action for `refund_failed` (F8), and the **KPI query** `PaidUnfulfilledQuery`: orders with `payment_status='succeeded' AND status IN ('refund_pending','refund_failed') AND refund_reason IN ('late_sold_out','late_ended','late_limit') AND paid_at <= now - 60 s` (money taken, no unit delivered, not returned in time; an admin refund of a delivered order is excluded); `refundFailed` separately counts every `refund_failed` order, shown as a back-office tile (`GET /api/admin/kpi`) and printed in the proof report

Trade-off: —

### D23 Manual refund (Brief §5)

**Built; units do NOT return to stock**: order `refunded`, unit stays `sold`, audit row

Trade-off: Refunded stock is lost for the drop

### D24 Work items

**Skipped**; the plan's todos are the tracker

Trade-off: No issue board

### D25 Proof tests

**Hybrid in one runner**: `proof` container runs oversell, serial + limit and webhook as HTTP black-box tests against backend + mock-pay (real signed webhooks), and expiry against the stack's PostgreSQL through the application services with a `FakeClock`. No clock endpoint is ever exposed

Trade-off: Two harnesses in one runner

### D26 Limit semantics

**Active holds + confirmed count; refunds free quota**: `used = Σ quantity of the beneficiary's reservations with status='active' AND expires_at > now` + `Σ quantity of the beneficiary's orders with status='confirmed'` (the recipient for gifts), computed under the quota row lock in one statement (one snapshot, F1 step 4). Reservation status `confirmed` is never summed (the order carries it), and an order in `refund_pending`, `refund_failed` or `refunded` no longer counts, so a refund frees the quota as soon as it starts

Trade-off: A player can churn holds (rate limit noted for production)

### D27 Money

Integer minor units (`bigint`), single currency USD (multi-currency is out of scope, Brief §7); orders keep a copy of the unit price

Trade-off: —

### D28 Offer = drop

One offer row is one drop (stock, window, limit). The back-office "Create a drop" creates an offer

Trade-off: No multi-offer drops (future)

### D29 Drop state

Derived from `clock.now()`: `ended` if now ≥ `ends_at`; `upcoming` if now < `opens_at`; `sold_out` if `available = 0`; else `live`. `paused` is a separate flag shown as a badge. `sold_out` can return to `live` when holds expire

Trade-off: —

### D30 Webhook signature

HMAC-SHA256 over `${t}.${rawBody}`, header `X-MockPay-Signature: t=<unix>,v1=<hex>`, constant-time compare, 300 s tolerance, re-signed at each delivery. Route `POST /internal/webhooks/mockpay` behind a `requireWebhookSignature` hook. **The HMAC check is the only protection.** The route is not proxied by Caddy, but it *is* reachable at `127.0.0.1:8080` like the rest of the backend, so isolation is not claimed

Trade-off: —

Implementation (2026-12-09): the route has no rate limit; the HMAC is the only protection (see Implementation decisions). The plan table in section 8 listed 300/min per IP; the code does not.

### D31 Failed payment

A `failed` webhook while the reservation is active releases its units immediately (status `released`)

Trade-off: —

### D32 Gift claim

32-byte token (base64url), only its SHA-256 is stored, it expires 72 h after the email is sent, and it is consumed by `POST` (never `GET`, because mail scanners prefetch) with an atomic `UPDATE … WHERE claimed_at IS NULL AND revoked_at IS NULL AND expires_at > now`; zero rows → re-read to return the precise `410` code. The claim page requires the recipient to be logged in

Trade-off: —

Implementation (2026-12-09): `expires_at` is set when the email is sent; a retried send rotates the link; the claim rate limit is 20/min per session (see Implementation decisions).

### D33 Receipt id

128-bit random base64url (22 chars), the PK of `receipts`; the QR encodes `dropvault:receipt:<id>`; readable only by the beneficiary, buyer or admin

Trade-off: —

### D34 Testing

Vitest 5 (unit + integration against a real PostgreSQL), RTL + user-event for ds components, no Playwright (manual end-to-end instead); file paths built with `fileURLToPath` (rule 11, Windows)

Trade-off: No automated browser end-to-end

### D35 CI

GitHub Actions, every job with `actions/checkout` `fetch-depth: 0` (gitleaks scans the full history; the commit-count check sees every commit). `ubuntu-latest`: `npm ci` (its `postinstall` runs `prisma generate`; the generated client is gitignored) → `docker compose up -d --wait postgres mailpit` (this also runs `secrets-init`, so the job uses the same random `pg_password` as everyone else; no `services:` container, so nothing else holds port 5432) → `npm run verify` (integration in host mode, D46; the integration `globalSetup` runs `prisma migrate deploy` first; gitleaks and shellcheck as pinned containers) → `scripts/tests/up-urls.test.mjs` brings up the rest of the same compose project. `windows-latest`: `npm ci` → `npm run verify-fast-part` (lint, typecheck and the `unit`, `fe` and `scripts` projects; they need no database and no secret files; typecheck needs the generated Prisma client, which the backend `postinstall` of `npm ci` provides), the parity test (inside the `scripts` project), Pester and PSScriptAnalyzer (pinned, §2.3). `macos-15-intel` (see the implementation decision on the macOS runner): `npm ci` → `npm run verify-fast-part` (which includes the parity test in the `scripts` project), and `/bin/bash` (3.2) `scripts/dropvault.sh doctor --json`, which **must exit 2** with `docker: missing` (hosted macOS runners have no Docker; the step asserts that code and the JSON shape), plus `install-prereqs --dry-run`

Trade-off: GitHub-hosted Windows/macOS runners can't run Linux containers, so the full Docker path is checked by hand on each OS (it-14)

### D36 Image pinning

Every image is pinned by tag + multi-arch index digest, resolved on 2026-12-08 and approved with it-0 (table in §2.3)

Trade-off: Bumps are explicit commits

### D37 Commits

Branch `feature/phase-1-it-<n>-<slug>`; one commit per step; never squash (Brief §6); no `Co-Authored-By` or generated-by trailers (rule 16). AI proof comes from `AI_LOG.md`, `DECISIONS.md` (AI workflow) and `CLAUDE.md`

Trade-off: AI involvement is not visible in commit trailers

### D38 Secrets location

One generator: the `secrets-init` container (`infra/secrets-init/secrets-init.sh`, POSIX sh) runs as root on the **bind mount `./.secrets/`** (gitignored; mount flag `:z` for SELinux hosts, ignored elsewhere). It writes the six master files (mode 0600) only if missing, then copies into one folder per consumer **only the files that consumer needs** (mode 0444): `backend/` (webhook_secret, mockpay_api_key, cookie_secret, pg_password), `migrate/` (pg_password, demo_password), `mock-pay/` (webhook_secret, mockpay_api_key, mockpay_dev_key), `proof/` (mockpay_dev_key, demo_password, pg_password for the expiry test), `postgres/` (pg_password). Finally it `chown -R`s `.secrets/` to the **owner of the cloned repository**: compose also mounts `./scripts` read-only at `/owner-ref`, and the script reads its uid:gid with `stat -c %u:%g /owner-ref` (`DV_UID`/`DV_GID` override it when set). This works on the plain `docker compose up` path and on any uid (the GitHub runner is 1001), so host-side deletes, `urls` and host mode never hit EACCES. On Docker Desktop the bind mount maps ownership to the host user anyway. Each service mounts only its own folder read-only at `/run/dv-secrets`; `web` and `mailpit` mount nothing. Host mode reads the masters. `urls` reads `.secrets/demo_password` directly

Trade-off: Secrets readable by the host user (local demo only); copies regenerate on every start

### D39 Order vs hold state

Expiry and cancel change only the **reservation**. An order stays `pending_payment` until a webhook decides it; the display status is derived (`pending_payment` + reservation `expired`/`released` → shown "Expired"/"Cancelled"). A later `succeeded` always goes through F6. This keeps `inventory` from writing to `payments`

Trade-off: Display status is a join

### D40 Password hashing

`node:crypto` `scrypt` (N=2^15, r=8, p=1, 16-byte salt, 64-byte key, **`maxmem: 64 MiB`**, because the 32 MiB this needs exceeds Node's default limit) + `timingSafeEqual`, stored as `scrypt$N$r$p$salt$key`. Lives in `backend/src/shared/crypto/password-hasher.ts` (built in it-2, used by the seed and by `auth`), tested with the real parameters: a standard-library KDF, not invented crypto (rule 40). Recorded in DECISIONS.md (user, 2026-12-08)

Trade-off: —

### D41 Pre-login CSRF

`@fastify/csrf-protection` `getUserInfo` returns the session id, or before login a short-lived anonymous id from the signed `dv_anon` cookie (30 min). After login rotation, `ApiClient` refetches `/api/auth/csrf` once on `403 CSRF_INVALID` (user, 2026-12-08)

Trade-off: One extra request after login

### D42 Webhook delivery log

`webhook_events` (one row per provider event id, the dedupe key, first outcome) + `webhook_deliveries` (append-only, one row per signature-valid delivery: event id, received_at, outcome). The back-office history and REQ-19/30 read `webhook_deliveries`, so 3 duplicate deliveries show as 3 rows

Trade-off: Two tables

### D43 Refund execution

Only `RefundJob` calls the provider. A claim transaction picks due `refund_pending` rows (`SKIP LOCKED`), sets `next_refund_at = now + REFUND_LEASE_MS` (a lease, 30 s > the 5 s provider timeout) and commits; then it calls `PaymentProviderPort.refund` with `Idempotency-Key: refund:<order_id>`, and writes the result. A second worker cannot pick a leased row, and mock-pay stores a result per key **only when the refund succeeded**: a repeated key after a success returns that success, a repeated key after a failure is a fresh attempt. So a lost response never double-refunds, and a failure can always be retried with the same key. F5, F6 and F8 only set `refund_pending` and `kick()` the job after commit, so the first attempt still runs within milliseconds

Trade-off: One more column semantics (`next_refund_at` doubles as lease)

### D44 Lock order

Every transaction that waits for locks takes them in this order: **order → reservation → `player_offer_quota` → `units` → `offer_stock`**. All unit rows a transaction touches are locked in **one** statement ordered by (`offer_id`, `serial`) before any counter row: F1 step 6, F2 cancel, F3 batch, F5 confirm and F5 failed release (`SELECT … FROM units WHERE reservation_id = $r ORDER BY offer_id, serial FOR UPDATE` before the `UPDATE`), and F6 step 1. So the order holds across the whole transaction, not just per statement. The one exception is F6's candidate statement and F1's "any" path: they lock more units in a second statement, which is safe only because it is `FOR UPDATE SKIP LOCKED` and never waits; do not turn either into a waiting lock. Lazy expiry runs in its own transaction before F1's (step 2a). `SKIP LOCKED` reads never wait. Confirm and release use conditional UPDATEs (`… WHERE status='active'`), so a lost race changes zero rows instead of double-counting

Trade-off: Documented in CLAUDE.md; a deadlock still maps to `500` + log

Implementation (2026-12-09): the jobs run one batch per transaction (see Implementation decisions).

### D45 Order state pairs

Valid `(status, payment_status)` pairs, enforced by `ck_orders_state`: `pending_payment/pending`, `failed/failed`, `confirmed/succeeded`, `refund_pending/succeeded`, `refund_failed/succeeded`, `refunded/refunded`. The F5 table (§6) is keyed by `status` only

Trade-off: —

### D46 Host mode env

No env file: `scripts/host-env.mjs` exports `hostEnv(repoRoot)`, which returns the overrides with **absolute** paths (`*_FILE=<repoRoot>/.secrets/<name>`) and the port from `process.env.DV_PG_PORT ?? '5432'`. `scripts/dev.mjs` and `scripts/with-host-env.mjs <command>` pass it as the child `env`; the Vitest integration project's `setupFiles` apply it in that project's workers only. No `${}` interpolation and no cwd dependence. No dotenv dependency

Trade-off: One small module

### D47 Job single-flight

Each job tick runs inside one transaction that first calls `pg_try_advisory_xact_lock(<job key>)`; if it is not acquired the tick is skipped. The lock ends with the transaction, so a pooled connection never keeps it. An in-process `running` flag stops overlapping ticks in one process. Long work (vendor calls) happens after the claim commits (D43). A `kick()` that arrives while a tick runs sets a `rerun` flag, so the tick repeats immediately instead of dropping the kick

Trade-off: —

Implementation (2026-12-09): the jobs run one batch per transaction, with batch sizes derived from the lease and the provider timeout (see Implementation decisions).

### D48 Dev session

**No session detection, no IPC, no pid files.** `dev` runs `scripts/dev.mjs` in the foreground of the user's own terminal and is stopped with Ctrl+C. The other subcommands never need to know about it: `seed` and `reset` always run in the migrate container against the compose PostgreSQL, which dev mode uses too; `proof` needs the Docker backend and refuses without it; `down` stops only compose. The skill does not run `dev` itself (a long-running foreground process); it prepares everything and asks the user to start it in their own terminal

Trade-off: Dev mode is a manual step in the skill; simplest correct design (review run 12)

### D49 TypeScript build

**No build step for server code.** All workspaces are ESM (`"type": "module"`); server workspaces and `shared` use `module`/`moduleResolution` `nodenext` with `.js` specifiers, the frontend uses `bundler` (it-1 tsconfig bullet). `shared` is consumed **from source**: `shared/package.json` `exports` `{".": "./src/index.ts"}`; Vite and Vitest compile it like app code, and backend and mock-pay run under `tsx` (`tsx@4.23.15`, already approved, moved to `dependencies` of `backend` and `mock-pay`) in dev, tests, migrate and production (`CMD node --import tsx backend/src/server.ts`). Typecheck is `tsc --noEmit -p <pkg>` per workspace (one root `tsconfig.base.json`, no project references, no `dist/` for server code). Only the frontend is built (Vite)

Trade-off: Removes the `shared/dist` staleness and build-order problems at the cost of tsx start-up time (about 0.5 s)

## Caching

What is cached (D7): the ordered list of offer metadata (title, game, category, price, window, limit) that matches the non-stock filters. It is an in-process LRU with a TTL (`CATALOG_CACHE_TTL_MS`, default 30 s, a `Map`, no dependency), keyed by the normalised filter query without `state`. Each request then joins fresh `offer_stock`, derives the state from the injected clock, applies the `state` filter and paginates, so a drop that opens or sells out shows at once.

Never cached: stock counters, the unit grid, reservations, orders, receipts, sessions, CSRF tokens. Those responses send `Cache-Control: no-store`, and Caddy adds no caching to `/api/*`.

Invalidation: every back-office write (create, pause, resume) clears the cache through the catalog's public API. The cost is a per-instance cache; with several instances the TTL bounds the staleness of metadata to 30 s, and the production view is a CDN in front of the catalog (see Scale).

## Latency

Local targets (NFR-2): catalog p95 at most 150 ms; reserve p95 at most 100 ms and p99 at most 300 ms at 100 requests per second on one instance. These are targets: no load test was run in this build, so they are not measured.

Where the time can go, in the order I would look:

- **The hot counter row.** Every reservation of one offer updates the same `offer_stock` row, so concurrent reserves queue on its row lock. The statement is one conditional UPDATE and the lock is held to commit, so the cost is the transaction length, which is why no vendor call and no slow query runs inside it.
- **Lock waits.** The lock order is fixed (D44) so waits never deadlock; a "any serial" reserve takes rows with `FOR UPDATE SKIP LOCKED`, which never waits.
- **Connection pool exhaustion.** The pool is small and fixed; a burst larger than the pool queues in the driver. A transaction or pool timeout (Prisma P2028) answers `503 SERVICE_BUSY` instead of hanging.
- **scrypt during login storms.** Each login costs 32 MiB of memory and real CPU time (D40), so a login burst competes with reserves for the one Node process. The limit is 10 per minute per IP and handle.
- **The sweeper competing with reserves.** It takes `SKIP LOCKED` batches of 500 in short transactions, one batch per transaction, so it never holds locks across batches (D44, D47).

## Scale

The brief's question: 300,000 players in 10 seconds for 10,000 units. One PostgreSQL primary with one hot row per offer will not serve that, and the code does not claim it.

What breaks first, in order:

1. **The connection pool and the single `offer_stock` row.** Thousands of concurrent transactions queue on one lock; the pool saturates before the CPU does.
2. **Catalog reads.** Every client polls the catalog and stock; the database sees the read load of the whole crowd.
3. **Login CPU.** scrypt makes each login expensive, so a login rush saturates the Node processes.

What I would change, in this order:

- **CDN-cached catalog**, with stock served from its own small endpoint, so the crowd reads from the edge and only stock polls reach the origin.
- **A waiting room with admission tokens**, so only as many players as the system can serve enter the reserve path; the rest wait in a queue page.
- **Pooled holds in Redis with Lua scripts and sharded counters**, with PostgreSQL as the asynchronous ledger. The never-oversell guarantee moves to an atomic script per shard, and the database CHECK constraints stay as the audit.
- **Queue-based webhook ingestion**: the route verifies the signature, stores the event and acknowledges; workers apply it.
- **AWS shape:** CloudFront and S3 for the SPA and catalog, WAF with Bot Control in front, an ALB and ECS Fargate for the API, Aurora PostgreSQL with RDS Proxy, ElastiCache Redis for holds, SQS for webhook and email work, EventBridge Scheduler for the sweeper. The code stays hosting-agnostic; this is written only.

## Security

Built (plan section 3, checked against the code):

- The database is the last line of defence: CHECK constraints on `offer_stock` and `UNIQUE(offer_id, serial)`.
- Only the signed webhook changes payment state: HMAC-SHA256 over `timestamp.rawBody`, constant-time compare, 300 s tolerance. An unsigned, tampered or stale delivery gets `401` and writes nothing.
- Every provider event id is processed once; every delivery is logged (D42). A webhook whose amount or currency differs from the order is rejected (Implementation decisions).
- Sessions are opaque 32-byte tokens stored as SHA-256, rotated on login, revocable one or all; CSRF token plus Origin check on every state-changing browser route; two credential domains that never mix (cookie session, webhook signature, mock-pay API key).
- Authorization is on the server: `requireRole('admin')` on `/api/admin/*`; purchases, receipts and orders are filtered by owner in SQL and return `404` otherwise.
- Receipt ids, gift tokens and session tokens are at least 128 bits from the CSPRNG; gift and session tokens are stored only as hashes; a gift is claimed by POST only.
- Secrets are files generated by `secrets-init` into the gitignored `.secrets/`, read through `*_FILE` paths; nothing secret is in the repository, an image or the README. All published ports bind to loopback.
- Logs never carry secrets, tokens or request data: a fixed request shape with the route pattern, redaction, and one error logging function.
- Input validation with zod on every route, with bounds.

What I would add before production:

- Rate limits on reserve per player and per IP, and bot protection at drop open (reserve has no limit here; the per-player limit of D26 can be churned by holding and releasing).
- A login limit per handle as well as per IP (the per-IP limit exists; scrypt makes each attempt cost 32 MiB, so a distributed attack on one handle is cheap to mount and costly to serve).
- Gift-recipient abuse limits: quota griefing (gifting to a player to use up their limit) and handle enumeration through the gift form.
- Trusted-proxy hardening: `TRUST_PROXY` is a boolean here; production needs the exact proxy hops.
- Deeper validation of provider payloads, a real secret manager with rotation and expiry, and alerting on admin actions (the audit log rows exist; no alert reads them).

## Own KPI and the back-office proposal

**Own KPI (D22): paid-but-unfulfilled = 0.** Every `succeeded` payment ends `confirmed` or `refunded` within 60 s. If the provider keeps failing, the order is surfaced as `refund_failed`, a visible breach for manual action. The KPI query `PaidUnfulfilledQuery` counts orders with `payment_status='succeeded'`, `status` in `refund_pending` or `refund_failed`, a late-payment `refund_reason` and `paid_at` more than 60 s ago. `refundFailed` is counted separately. Both are returned by `GET /api/admin/kpi`, shown as back-office tiles and printed in the proof report.

**Back-office proposal (D21): pause and resume a live drop, built.** A paused drop rejects new reservations; existing holds can still pay and expire normally.

**Refund (D23): built; units do not return to stock.** The order becomes `refunded`, the unit stays `sold`, and an audit row is written. Refunded stock is lost for the drop. This is deliberate: a returned unit would let a refund hide an oversell in the counters.

## Implementation decisions

Taken while building, not in the plan; each is verified against the code.

- **Webhook amount or currency mismatch (implementation, 2026-12-09).** A delivery whose amount or currency differs from the order is never applied. `webhook_deliveries` records the outcome `amount_mismatch`; no `webhook_events` row is written, so the event id is not consumed; the server logs an error with the event id only; the route answers `422 WEBHOOK_AMOUNT_MISMATCH`. The order and the stock are unchanged.
- **Rate limit on the catalog list (implementation, 2026-12-10, approved by the user).** `GET /api/offers` allows `OFFERS_RATE_LIMIT_PER_MIN` requests per minute per IP (default 300, 1–10000), above that `429 RATE_LIMITED`. The route is public and every new search misses the 200-key metadata cache and scans the offers table, so distinct `q` values could otherwise load the database at will. A visible catalog tab polls 30 times a minute, so 300 is exactly 10 such tabs behind one address with no budget to spare; searches cost extra, which is why the frontend sends the search text only after 300 ms without typing. The key is `request.ip`, which is the client address behind Caddy only because compose sets `TRUST_PROXY=true`; a local demo is still one bucket, in compose (one browser, one address) as in host mode (`TRUST_PROXY=false`). The value sits on `SecurityConfig` next to `CSRF_RATE_LIMIT_PER_MIN`: that struct holds every per-IP limit, while module tuning such as `CATALOG_CACHE_TTL_MS` stays a top-level `AppDeps` field. `GET /api/games`, `GET /api/offers/:id` and the stock and units routes stay unlimited. The security review of the search on 2026-12-10 that led to this limit also made `q` reject control characters (a NUL byte was a 500, now `400 VALIDATION_FAILED`); the frontend turns them into spaces and cuts `q` to 100 characters before it reaches the API.
- **No rate limit on the internal webhook route (implementation, 2026-12-09).** The HMAC is the only protection (D30). A rate limit would drop signed deliveries, and the proof run sends hundreds in seconds. The plan's route table listed 300/min per IP; the code does not apply it.
- **Prisma P2028 maps to 503 SERVICE_BUSY (implementation, 2026-12-09).** A transaction or pool timeout is answered `503 SERVICE_BUSY` with an error id, in the inventory and payments units of work, instead of a generic 500.
- **Separate database for integration tests (implementation, 2026-12-09).** The integration tests use `dropvault_test`, created by the Vitest global setup when missing, so they never touch the live demo database `dropvault`.
- **Host database address (implementation, 2026-12-09).** `scripts/host-env.mjs` honours `DV_PG_HOST` the same way as `DV_PG_PORT` (default `localhost`). The compose PostgreSQL port binds `127.0.0.1:${DV_PG_PORT:-5432}`.
- **Gift claim tokens (implementation, 2026-12-09).** `expires_at` is set to the send time plus 72 h (`GIFT_CLAIM_TTL_HOURS`) when the email is sent, not when the gift is created. A retried send generates a new token, so only the last mail's link works. The claim rate limit is 20 per minute, keyed per session (the plan said per IP).
- **Jobs run one batch per transaction (implementation, 2026-12-09).** The sweeper, the refund job and the gift email job each run one batch inside one locked transaction and repeat when a batch was full (D44, D47). The sweeper batch is 500 rows (the lazy release batch is 100). The refund and email batch sizes are derived from the lease and the provider timeout: `max(1, floor(lease / timeout) - 1)`, so a batch always finishes before its lease ends.
- **Tracked skill path (implementation, 2026-12-09).** `.cursor/` is gitignored in this repository, so the tracked `verify-dropvault` skill is `.claude/skills/verify-dropvault/SKILL.md`.
- **winget in non-interactive installs (implementation, 2026-12-09).** When there is no terminal, `install-prereqs` appends `--accept-source-agreements --accept-package-agreements` to `winget install` and `winget upgrade` commands, so they do not stop on a prompt. The plan's install table did not list these flags.
- **Maximum per-player limit (implementation, 2026-12-09).** The create-drop schema caps the per-player limit at 100 (`MAX_PER_PLAYER_LIMIT` in `shared/src/backoffice.ts`). The cap is our own, not from the brief.
- **Back-office module boundary (implementation, 2026-12-09).** As written in `backend/src/modules/backoffice/backoffice.module.ts`: the back office composes public APIs for every write: the inventory's `createDrop` and `setPaused` (offers, stock, units), the catalog's cache switch, the payments module's `refunds` and `paidUnfulfilled`. It writes only its own `audit_log` rows. Documented exception: its read models (`PrismaDropRepository` find/list/stock and `PrismaOrderReader`) are read-only SQL joins over `offers`, `offer_stock`, `games`, `orders`, `players` and `webhook_deliveries`, because an admin list spans several modules' tables and a public reader per table would only forward the same join.
- **macOS CI runs on `macos-15-intel` (implementation, 2026-12-09, approved by the user).** Three `macos-latest` (arm64) jobs were cancelled without a runner ("not acquired by Runner of type hosted"; GitHub noted capacity constraints on macOS arm64). The Intel image keeps `/bin/bash` 3.2 and has no Docker, so the job's steps and the `doctor` exit-2 assertion are unchanged. `scripts/tests/verify-steps.test.mjs` pins the label; move back to `macos-latest` when arm64 capacity recovers or the Intel image is retired.
- **`effect` override for GHSA-7589-6fvf-x4pw (implementation, 2026-12-09, approved by the user).** `prisma@7.10.1` pulls in `@prisma/config@7.10.1`, which pins `effect@3.20.0` (ReDoS in `Schema.TemplateLiteral`, affected range `<=3.22.0`, first patched 3.22.1). No stable Prisma release fixes it yet: the 7.11.0 dev builds pin `effect` 3.22.1, and Prisma 8 drops `effect` but has no matching `@prisma/client` or `@prisma/adapter-pg`. The root `package.json` therefore sets `"overrides": { "effect": "3.22.6" }` (exact pin, rule 12; latest 3.x), so `npm audit` reports 0 vulnerabilities. Checked with the full suite, `prisma generate`/`validate`, the migrate container applying every migration, and the four proofs. Remove the override when the project moves to Prisma 7.11.0 or later.
- **Production is refused at config load (implementation, 2026-12-09).** `loadAppConfig` throws for `APP_ENV=production` because no production email provider exists (plan §2.2). So `secureCookies` in `backend/src/server.ts` (true when `APP_ENV=production`) only takes effect once a production provider exists; until then it is never true in a running server.
- **`CATALOG_CACHE_TTL_MS` is wired (implementation, 2026-12-09).** `server.ts` passes it through `AppDeps.catalogCacheTtlMs` and `registerCatalogModule` to `createCatalogModule({ cacheTtlMs })`; the default stays 30 s. `MOCKPAY_PUBLIC_URL` is no longer read by the backend; only mock-pay uses it.
- **Error messages are constants (implementation, 2026-12-09).** `AppError` messages are written in code and never contain request input, so they are returned to clients and logged; this is the rule 13 exception recorded in `backend/src/shared/errors/index.ts`.


## Rule exceptions and interpretations

### ---

Conflict: ---

Resolution: ---

### Rule 41 browser sessions: "Passwordless email-code authentication"

Conflict: The brief wants seeded-account login

Resolution: **Exception (user, 2026-12-08)**: password login, password generated per install (D11). Everything else in rule 41 is kept (hashed tokens, rotation, revoke one/all, `/auth/me`)

### Rule 43 service API: "no HMAC request signing without concrete requirement"; keys with "scopes, expiration, revocation, rotation"

Conflict: The brief requires a "signed webhook" (§2.4); mock-pay is a local stand-in

Resolution: The brief is the concrete requirement for HMAC. mock-pay accepts two keys, each stored as SHA-256 with exactly one scope: `MOCKPAY_API_KEY` (`payments:write`: `/v1/sessions`, `/v1/refunds`; held by the backend) and `MOCKPAY_DEV_KEY` (`dev:deliver`: `/dev/*` only; held by the proof container). A key used outside its scope gets `403 INSUFFICIENT_SCOPE`, and a missing or unknown key gets `401`. Rotation and revocation: delete the master key file in `.secrets/` and run `up` (`secrets-init` regenerates it and refreshes every consumer copy). Compose does not restart running services for that, so `up` hashes the consumer folders before and after `compose up` and recreates `backend` and `mock-pay` with a health wait when they changed (see the `up` row in it-13); with plain compose the README says to run that restart by hand. Rotating `pg_password` or every secret at once: `reset --all` (asks for confirmation, then `down --volumes`, deletes `.secrets/`, `up`), because PostgreSQL applies its password only when the volume is created. Rotating `demo_password`: delete it, `up`, then `seed` re-hashes the demo accounts (D11). **Partial exception:** no expiry, because it is a local mock; a real PSP key would follow rule 43 fully

### Rule 44 email: "`EmailProviderFactory` … `console` … `smtp` … `resend` are branches of `create()`"

Conflict: `console` would log claim tokens (rule 13); no SMTP library is wanted; no real provider is in scope (Brief §7)

Resolution: **Exception:** the factory shape is kept, but the branches are `memory` (tests) and `mailpit` (Mailpit HTTP send API). Production fails fast because neither is allowed there. A `resend`/`smtp` branch is future work

### Brief §6.2 "Setup in two commands or fewer from a clean machine"

Conflict: A truly clean OS has no Git or Docker, and the brief's own example is `docker compose up`

Resolution: Interpretation: "clean" means Git and Docker are installed, and nothing else (no Node, no Postgres, no npm cache). Step 0 in the README and `install-prereqs` cover installing Git and Docker. After that: clone + one command

### Rule 60 README: no emails or passwords in the README

Conflict: Brief §6.2: "The README lists the test logins"

Resolution: The README lists handles (`player1`…`player10`, `admin`); the password comes from `bash scripts/dropvault.sh urls` / `scripts\dropvault.ps1 urls` run in the reader's own terminal, or from `.secrets/demo_password`

### Rule 13 logging: keep an error's status, code and cause (BUGBOT) vs never log PII, tokens or request data

Conflict: Third-party error messages (Prisma, pg, Fastify) can embed query values or the URL

Resolution: **Default (2026-12-08, after review run 20), open for correction.** Interpretation: status, code and the `cause` chain's type and code are always logged; the free-text message is logged only for the app's own `AppError` messages, a constant otherwise; no stack traces in logs, because a stack embeds the message; a 5xx logs `errorId`, type, code, cause chain and the route instead (§3 principle 11)

### Rule 21 HTTP API: consistent error bodies

Conflict: mock-pay imitates an external payment provider

Resolution: **Default (2026-12-08, after review run 22), open for correction.** mock-pay keeps a provider-style body `{error: {code}}` (for example 403 `INSUFFICIENT_SCOPE`); the backend's adapter maps it, and every backend response uses `ApiErrorSchema`

### Rule 13 logging: never log tokens

Conflict: Brief §2.5 allows link delivery "by log"

Resolution: Mailpit email instead (D20); nothing token-bearing is logged

### Rule 01 foundation: "No … separate deployable services without … approval"; production targets Cloudflare Pages / VPS

Conflict: mock-pay, web (Caddy) and mailpit are separate containers; Brief §3.2 asks which AWS services

Resolution: mock-pay stands in for an external provider (brief); web and mailpit are infrastructure, approved by the user. The AWS answer is written only; the code stays hosting-agnostic

### Rule 16 commits: "Use interactive rebase to clean up WIP commits"

Conflict: Brief §6: "Do not squash it"

Resolution: No squashing and no rebase of pushed commits; local WIP fixups only before the first push of a step

### BUGBOT: deploy validator `validate-deploy-env-config.ts`, `vpsVaultSecretKeys`

Conflict: Cloud deployment is out of scope (Brief §7)

Resolution: N/A. Secrets come from files generated by `secrets-init` into `.secrets/`. `Assumption:` no deploy pipeline is built

## AI workflow

- **Instructions the agents read.** `CLAUDE.md` imports `AGENT.md` and has a DropVault section (stack, layout, commands, inventory SQL rules, the plan and its exceptions, AI_LOG discipline). The engineering rules in `.cursor/rules/` generate `.claude/rules/`; skills (`use-case`, `repository`, `fastify-route`, `fastify-security`, `verify`, `verify-dropvault`) are generated the same way and checked by `node scripts/sync-ai-rules.mjs --check`.
- **Plan first.** The work was planned in `docs/plans/dropvault_mvp.plan.md`, the plan was checked and corrected in numbered review runs (`docs/plans/reviews/`), and only then was it implemented iteration by iteration (it-1 to it-14).
- **Per iteration.** A main agent orchestrates subagents: one step has one outcome (a test, an implementation, a fix, a commit), the test is meant to be written and seen failing first (several subagents reported writing a test together with its code instead; those tests were still run before the commit), and the main agent keeps the decision and the final check. One commit per step, never squashed (D37), with no AI trailers in the history.
- **Reviews.** After each step a separate Claude session (named DV-rev) ran `/review-suite:review` against the step. The main agent reached it by direct cross-session messages. Every finding was fixed with a regression test, not only the Critical and Important ones.
- **Prompts** are recorded word for word in `AI_LOG.md`.
- **"Claude was wrong" examples (this run, 2026-12-09).**
  - The first integration-test setup pointed at the live `dropvault` demo database, so every test run overwrote the demo data. Fixed by a separate `dropvault_test` database created by the Vitest globalSetup.
  - A logger test asserted that the log did not contain `abc`, while the log held random hex that can contain those letters, so it failed at random. The marker became `zq-secret`.
  - `useLogout` removed every cached query, which detached the session observers: the user stayed signed in on screen. Found while adding the gift-claim Sign out button and fixed with a test (`c9b5eda`).
  - The first gift-email outbox leased a row for 30 s but sent batches of 50 with a 5 s provider timeout, so a second run could rotate a link that was already emailed. DV-rev found it in review; the batch size is now derived from the lease (`7cf9fe1`).
