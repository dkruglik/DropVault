# Decisions

Skeleton created in it-1. Each entry is the plan's one-line summary; later iterations add the rationale, trade-offs and evidence. Source of truth for the full text: `docs/plans/dropvault_mvp.plan.md` §2.

## Design decisions

### D1 Data store (Brief §4.7)

PostgreSQL 17 only. READ COMMITTED + row locks + atomic conditional UPDATEs + CHECK constraints; SERIALIZABLE is not needed

### D2 Inventory model (Brief §4.1)

Mixed: pooled = one offer_stock counter row (available/reserved/sold, CHECK sum = total, each ≥ 0) plus a reservations ledger

### D3 Concurrency (Brief §4.2)

Atomic conditional UPDATEs + row locks: pooled UPDATE … WHERE available >= n RETURNING

### D4 Expiry (Brief §4.3)

DB ledger + sweeper + lazy: reservations.expires_at

### D5 Webhook (Brief §4.4)

Event-id dedupe + terminal states: webhook_events UNIQUE(provider_event_id) decides whether an event is new, and the append-only webhook_deliveries log records every ...

### D6 Late payment (Brief §4.5)

Fulfil if stock, else auto-refund: late succeeded → in one transaction release the stale hold, then try to re-reserve (numbered: the same serials if still free, ...

### D7 Caching (Brief §4.6)

Cache static catalog only: in-process LRU keyed by the normalised filter query without state (never including stock), TTL 30 s, cleared on any back-office write.

### D8 Backend stack

Fastify 5 + Prisma 7 (prisma-client generator + @prisma/adapter-pg) + PostgreSQL 17 + zod 4.

### D9 Frontend base library

Mantine 9 + React 19 + Vite 8 + TanStack Query 5 + react-router 8

### D10 Live stock

Short polling every 2 s, paused while the tab is hidden

### D11 Login

Handle + password, password generated per install.

### D12 Sessions

Opaque 32-byte token

### D13 CSRF

@fastify/csrf-protection with @fastify/cookie signed secret cookie, token bound to the session via getUserInfo

### D14 Repo layout

npm workspaces backend/, frontend/, mock-pay/, shared/, so every path-scoped rule (backend/, frontend/) applies

### D15 Run mode

Docker-first + optional native dev: Docker needs only Git + Docker and is identical on all OSes

### D16 Prerequisites

Detect, print the exact OS command, run it only after confirmation.

### D17 Scripts

Twin scripts: scripts/dropvault.sh (bash 3.2+, macOS/Linux) and scripts/dropvault.ps1 (Windows PowerShell 5.1+ / pwsh 7), same subcommands and exit codes

### D18 Containers

postgres, secrets-init, migrate, backend, mock-pay, web (Caddy), mailpit, proof (on demand), all host ports bound to 127.0.0.1 (see §4.2)

### D19 Web server

Caddy on caddy:2.11.9-alpine (digest-pinned, §2.3): static SPA + reverse_proxy /api/* to backend, admin off, auto_https off, non-root user, security headers, body limit

### D20 Gift link delivery

Email to Mailpit through an EmailProvider port: mailpit adapter (Mailpit HTTP send API, plain fetch, no SMTP library) for local, memory for tests

### D21 Back-office capability (Brief §2.6)

Pause/resume a live drop, built: a paused drop rejects new reservations

### D22 Own KPI (Brief §3)

Paid-but-unfulfilled = 0: every succeeded payment ends confirmed or refunded within 60 s, or is surfaced as refund_failed (a visible breach for manual action) when the ...

### D23 Manual refund (Brief §5)

Built; units do NOT return to stock: order refunded, unit stays sold, audit row

### D24 Work items

Skipped; the plan's todos are the tracker

### D25 Proof tests

Hybrid in one runner: proof container runs oversell, serial + limit and webhook as HTTP black-box tests against backend + mock-pay (real signed webhooks), and expiry ...

### D26 Limit semantics

Active holds + confirmed count

### D27 Money

Integer minor units (bigint), single currency USD (multi-currency is out of scope, Brief §7)

### D28 Offer = drop

One offer row is one drop (stock, window, limit).

### D29 Drop state

Derived from clock.now(): ended if now ≥ ends_at

### D30 Webhook signature

HMAC-SHA256 over ${t}.${rawBody}, header X-MockPay-Signature: t=<unix>,v1=<hex>, constant-time compare, 300 s tolerance, re-signed at each delivery.

### D31 Failed payment

A failed webhook while the reservation is active releases its units immediately (status released)

### D32 Gift claim

32-byte token (base64url), only its SHA-256 is stored, it expires 72 h after the email is sent, and it is consumed by POST (never GET, because mail scanners prefetch) ...

### D33 Receipt id

128-bit random base64url (22 chars), the PK of receipts

### D34 Testing

Vitest 5 (unit + integration against a real PostgreSQL), RTL + user-event for ds components, no Playwright (manual end-to-end instead)

### D35 CI

GitHub Actions, every job with actions/checkout fetch-depth: 0 (gitleaks scans the full history

### D36 Image pinning

Every image is pinned by tag + multi-arch index digest, resolved on 2026-12-08 and approved with it-0 (table in §2.3)

### D37 Commits

Branch feature/phase-1-it-<n>-<slug>

### D38 Secrets location

One generator: the secrets-init container (infra/secrets-init/secrets-init.sh, POSIX sh) runs as root on the bind mount ./.secrets/ (gitignored

### D39 Order vs hold state

Expiry and cancel change only the reservation.

### D40 Password hashing

node:crypto scrypt (N=2^15, r=8, p=1, 16-byte salt, 64-byte key, maxmem: 64 MiB, because the 32 MiB this needs exceeds Node's default limit) + timingSafeEqual, stored as ...

### D41 Pre-login CSRF

@fastify/csrf-protection getUserInfo returns the session id, or before login a short-lived anonymous id from the signed dv_anon cookie (30 min).

### D42 Webhook delivery log

webhook_events (one row per provider event id, the dedupe key, first outcome) + webhook_deliveries (append-only, one row per signature-valid delivery: event id, ...

### D43 Refund execution

Only RefundJob calls the provider.

### D44 Lock order

Every transaction that waits for locks takes them in this order: order → reservation → player_offer_quota → units → offer_stock.

### D45 Order state pairs

Valid (status, payment_status) pairs, enforced by ck_orders_state: pending_payment/pending, failed/failed, confirmed/succeeded, refund_pending/succeeded, ...

### D46 Host mode env

No env file: scripts/host-env.mjs exports hostEnv(repoRoot), which returns the overrides with absolute paths (*_FILE=<repoRoot>/.secrets/<name>) and the port from ...

### D47 Job single-flight

Each job tick runs inside one transaction that first calls pg_try_advisory_xact_lock(<job key>)

### D48 Dev session

No session detection, no IPC, no pid files.

### D49 TypeScript build

No build step for server code.

## Rule exceptions and interpretations

### Rule 41 browser sessions

Conflict: The brief wants seeded-account login

Resolution: Exception: password login, password generated per install (D11).

### Rule 43 service API

Conflict: The brief requires a "signed webhook" (§2.4)

Resolution: The brief is the concrete requirement for HMAC.

### Rule 44 email

Conflict: console would log claim tokens (rule 13)

Resolution: Exception: the factory shape is kept, but the branches are memory (tests) and mailpit (Mailpit HTTP send API).

### Brief §6.2

Conflict: A truly clean OS has no Git or Docker, and the brief's own example is docker compose up

Resolution: Interpretation: "clean" means Git and Docker are installed, and nothing else (no Node, no Postgres, no npm cache).

### Rule 60 README

Conflict: Brief §6.2: "The README lists the test logins"

Resolution: The README lists handles (player1…player10, admin)

### Rule 13 logging (error detail)

Conflict: Third-party error messages (Prisma, pg, Fastify) can embed query values or the URL

Resolution: Default (2026-12-08, after review run 20), open for correction.

### Rule 21 HTTP API

Conflict: mock-pay imitates an external payment provider

Resolution: Default (2026-12-08, after review run 22), open for correction.

### Rule 13 logging (tokens)

Conflict: Brief §2.5 allows link delivery "by log"

Resolution: Mailpit email instead (D20)

### Rule 01 foundation

Conflict: mock-pay, web (Caddy) and mailpit are separate containers

Resolution: mock-pay stands in for an external provider (brief)

### Rule 16 commits

Conflict: Brief §6: "Do not squash it"

Resolution: No squashing and no rebase of pushed commits

### BUGBOT

Conflict: Cloud deployment is out of scope (Brief §7)

Resolution: N/A. Secrets come from files generated by secrets-init into .secrets/. Assumption: no deploy pipeline is built

## AI workflow

Work is planned in `docs/plans/dropvault_mvp.plan.md` and implemented iteration by iteration with AI agents (Claude Code), test first, one commit per step, never squashed (D37). Prompts are recorded in `AI_LOG.md`; commits carry no AI trailers.
