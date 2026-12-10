# DropVault

## What it is

DropVault is a limited-drop store. A publisher opens a drop with a fixed number of units (for example 5,000 gem packs or 300 numbered skins) at a set time. Players reserve units, pay through a mock payment provider and receive a receipt. A unit is never sold twice and stock never goes below zero: the database enforces it with CHECK constraints and unique serials, and four automated proof tests demonstrate it against the running system.

- Players: browse drops with a live countdown and live stock, reserve a quantity or specific serials from a grid, pay (succeed, fail or slow), see purchases with a receipt QR code, gift a purchase by email and claim a gift.
- Back office: create, pause and resume drops, watch live stock, list orders and webhook deliveries, refund an order and retry a failed refund.
- Stack: Node.js 24, TypeScript, Fastify, Prisma, PostgreSQL 17, React, Vite, Docker Compose. The mock payment provider (`mock-pay`) and the mail catcher (Mailpit) run as containers.

The decisions and their trade-offs are in `DECISIONS.md`. AI evidence is in `CLAUDE.md`, `AI_LOG.md` and the AI workflow section of `DECISIONS.md`.

## Let Claude do it

The easiest way to run DropVault is to let Claude Code drive the setup scripts for you. The skill `/verify-dropvault` (`.claude/skills/verify-dropvault/SKILL.md`) is part of this repository, so there is nothing to install beyond Claude Code itself.

**You need:** Git, to clone the repository, and Claude Code. Docker can be missing: the skill finds it and offers to install it.

1. `git clone <repository-url> DropVault` and `cd DropVault`.
2. Start Claude Code in that folder.
3. Type `/verify-dropvault` (or ask "set up and verify DropVault").

**What it does, step by step:**

- **Detects your OS** and uses `scripts\dropvault.ps1` on Windows or `scripts/dropvault.sh` on macOS and Linux.
- **Asks the mode:** Docker mode (the default: everything runs in containers) or dev mode (backend, mock-pay and Vite run on your machine; needs Node.js 24).
- **Checks the prerequisites** (`doctor`). For each missing item it shows the install command and runs it only after you say yes. A busy port is reported with the program holding it; for PostgreSQL it can suggest a free `DV_PG_PORT`. When an install needs a reboot, a re-login or an administrator shell, it stops and tells you exactly what to run.
- **Starts the stack** (`up`) and waits until every service is healthy. In dev mode it does not run the long-running `dev` command itself: it shows the command, you run it in your own terminal, and it checks the services once you say it is ready.
- **Prints the URLs and the test logins** (`urls`). It does not print the demo password, because its shell is not a terminal: run `bash scripts/dropvault.sh urls` (Windows: `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 urls`) in your own terminal, or open `.secrets/demo_password`.
- **Runs the four proof tests** (`proof`, Docker mode only) and shows a pass/fail table with the stock numbers (available, reserved, sold) and the `paidUnfulfilled` count.
- **Summarises** what passed, and for a failure the first error and the last log lines of the failing service.

It never edits code or tests to make a check pass, and it never deletes your data (`down --volumes`) unless you ask.

**Afterwards**, ask Claude in plain words, for example "run the proof tests again", "show the backend logs", "reseed the demo data", "stop DropVault" or "start over with fresh secrets". These map to the script subcommands `proof`, `logs backend`, `seed`, `down` and `reset --all` (see Script subcommands and exit codes); `reset --all` asks for confirmation first.

## Quick start

Without Claude Code, run the script yourself. You need Git and Docker (see Prerequisites). Nothing else: no Node, no PostgreSQL. The first start builds the images, so it needs the network and takes a few minutes; the time is not measured (see "Not verified").

### Windows

1. Install the prerequisites: `winget install -e --id Git.Git`, then `winget install -e --id Docker.DockerDesktop`, then start Docker Desktop and accept its first-run dialog (Docker Desktop needs WSL2: `wsl --install` in an administrator PowerShell, then reboot).
2. `git clone <repository-url> DropVault` and `cd DropVault`.
3. `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 up`

### macOS / Linux

1. Install the prerequisites: Git, and Docker Desktop (macOS: `brew install git` and `brew install --cask docker`, then `open -a Docker`) or Docker Engine with the Compose plugin (Linux, see Prerequisites).
2. `git clone <repository-url> DropVault` and `cd DropVault`.
3. `bash scripts/dropvault.sh up`

`up` checks the prerequisites first, builds the images, starts the services, waits until they are healthy and prints the URLs; run in a terminal, it also prints the demo password. Running it twice is safe. Then open http://localhost:5173 and sign in with a handle from the Test logins table.

### The plain alternative

On any OS, with Git and Docker installed and running:

```
docker compose up -d --wait
```

This builds and starts everything; the secrets are generated on the way. It skips the prerequisite checks and prints neither the URLs nor the password: run `urls` (see URLs and test logins) or open `.secrets/demo_password`.

## Prerequisites

| Item | Needed version | Windows (winget) | macOS (Homebrew) | Debian / Ubuntu | Fedora |
|---|---|---|---|---|---|
| Git | any | `winget install -e --id Git.Git` | `brew install git` | `sudo apt-get install -y git` | `sudo dnf install -y git` |
| Docker | engine 25 or newer, Compose 2.24 or newer | `winget install -e --id Docker.DockerDesktop` | `brew install --cask docker` | Docker's official repository, then `sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin` | the same repository, then `sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin` |
| WSL2 | Windows only, for Docker Desktop | `wsl --install` (administrator, reboot) | - | - | - |
| Node.js 24 | dev mode only | `winget install -e --id Schniz.fnm`, then `fnm install` | `brew install fnm`, then `fnm install` | `fnm` installer, then `fnm install` | `fnm` installer, then `fnm install` |
| Disk | 4 GB free | | | | |
| Free ports | 5173, 8080, 8081, 8025 and 5432 (PostgreSQL) | | | | |

Homebrew itself must be installed first on macOS. The script prints how when it is missing.

The scripts print exactly these commands and run them only after you confirm. The repository-based Docker install on Linux is several steps, so let the script print it:

```
bash scripts/dropvault.sh doctor
bash scripts/dropvault.sh install-prereqs --dry-run
bash scripts/dropvault.sh install-prereqs
```

On Windows use `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 <subcommand>`. `install-prereqs --item <name>` installs one item (`git`, `docker`, `docker-engine`, `wsl`, `compose`, `node`); `disk` and `ports` can only be reported. Without a terminal it asks nothing and runs only items that need no elevation; add `--yes` only when the user has already agreed. On Linux the Docker install adds your user to the `docker` group, so log out and in once afterwards (exit 4).

Supported: Windows 10/11 with WSL2, macOS 13 or newer (Intel and Apple Silicon), Ubuntu 22.04 or newer, Debian 12, Fedora 40. Other Linux distributions and Docker alternatives (Podman, Colima, Rancher Desktop) should work but are not tested.

### Script subcommands and exit codes

Both scripts have the same subcommands and exit codes (a test keeps them in sync). Run them as `bash scripts/dropvault.sh <subcommand>` or `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 <subcommand>`.

| Subcommand | What it does |
|---|---|
| `doctor [--json] [--mode docker\|dev]` | checks Git, Docker, engine and Compose versions, WSL2 (Windows), disk, ports; names the program that holds a busy port |
| `install-prereqs [--item <name>] [--yes] [--dry-run]` | prints the install command for each missing item and runs it after a y/N |
| `up` | `doctor`, then `docker compose up -d --build --wait`, then recreates `backend` and `mock-pay` if a secret changed, then prints the URLs |
| `dev` | native development, see Dev mode |
| `seed` | re-runs the idempotent seed in the migrate container (re-hashes the demo passwords) |
| `reset [--all [--yes]]` | `reset` re-arms the demo drops (resets the database and re-seeds); `reset --all` also deletes the volumes and `.secrets/` after a confirmation, the way to rotate every secret |
| `urls [--json] [--show-password]` | prints the URLs and handles; the password only on a terminal or with `--show-password` |
| `proof` | runs the four proof tests against the running Docker stack |
| `logs [service]` | the last 200 log lines |
| `down [--volumes]` | stops the stack |

| Exit code | Meaning |
|---|---|
| 0 | done |
| 1 | `proof`: a proof test failed |
| 2 | a prerequisite is missing, or an install command failed |
| 3 | a port is in use (the output names the owner) |
| 4 | action needed from you: reboot, re-login or finish the Docker Desktop first run |
| 5 | declined, or no terminal and no `--yes` |
| 6 | the stack did not start or is not running (the last log lines are printed) |
| 7 | elevation needed: run the printed command in an administrator or sudo shell |
| 8 | nothing installable (report-only item or unknown item) |
| 9 | usage error |
| 10 | unexpected error |

## URLs and test logins

| What | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend API | http://localhost:8080 (health: http://localhost:8080/healthz) |
| Mock pay | http://localhost:8081 |
| Mailpit (gift emails) | http://localhost:8025 |

**Test logins.** Sign in with a handle and the install's demo password.

| Handle | Role |
|---|---|
| `admin` | back office |
| `player1`, `player2`, `player3`, `player4`, `player5`, `player6`, `player7`, `player8`, `player9`, `player10` | players |

There is no password in this repository: it is generated on the first start and is different for every install. To see it, run this in your own terminal:

```
bash scripts/dropvault.sh urls
```

On Windows: `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 urls`. Or open the file `.secrets/demo_password`. `up` run in a terminal also prints it at the end. The skill and the plain `docker compose` path do not print it.

## Demo script

The seed creates two demo drops relative to the time it ran: **Demo Drop: 5,000 Gem Packs** (pooled, limit 5 per player) opens 3 minutes later, and **Demo Drop: Dragon Skin (numbered)** (300 serials, limit 2) opens 10 minutes later; each stays open for 60 minutes. `up` re-times demo drops nobody has reserved from; `reset` re-arms everything. About 150 other drops fill the catalog in every state.

1. Open the frontend and find a demo drop: the card shows a countdown, then switches to live with live stock (polled every 2 s).
2. Sign in as `player1`, open the drop, reserve some units. For the numbered drop pick serials in the grid. The reservation shows a hold countdown (7 minutes).
3. Pay: you are sent to the mock pay page. **Succeed** confirms the order. **Fail** releases the units. **Slow** returns at once and the payment result arrives 30 seconds later; the checkout result page keeps polling.
4. Open **My purchases**: the receipt has a QR code.
5. Gift: reserve again and type another handle (for example `player2`) in "Gift to another player". After paying, open Mailpit (http://localhost:8025): the claim link is in the email.
6. Sign out, sign in as `player2`, open the link and claim the gift. A link works once and expires 72 hours after it was sent. The gift counts toward the recipient's limit.
7. Sign in as `admin`, open **Back office**: live stock and the KPI tiles (paid but unfulfilled, refund failed), **Pause** a live drop (new reservations are refused, existing holds can still pay), **Resume** it, open **Orders**, open an order to see its webhook deliveries and **Refund** it. A refunded unit stays sold.

## Demo a late payment

A payment that arrives after the hold ended is fulfilled if stock remains, otherwise refunded automatically with the reason shown to the player. To see it, make the hold short and the payment slow:

```
HOLD_MINUTES=1 SLOW_DELAY_MS=90000 docker compose up -d --wait backend mock-pay
```

In PowerShell set the values first: `$env:HOLD_MINUTES=1; $env:SLOW_DELAY_MS=90000`, then run `docker compose up -d --wait backend mock-pay`. Reserve, pay with **Slow**, and wait: the webhook arrives after the hold ended.

Afterwards restore the defaults with plain `docker compose up -d --wait`. In PowerShell run `Remove-Item Env:HOLD_MINUTES, Env:SLOW_DELAY_MS` first, because `$env:` values stay set for the whole session.

## Tests and the proof run

The four proof tests are the brief's invariants, run against the running stack by the `proof` container: oversell (500 attempts on 50 units), serial and per-player limit, webhook idempotency and signature, and expiry. They print a report with the stock numbers and the paid-but-unfulfilled count.

```
bash scripts/dropvault.sh proof
```

Package scripts (run from the repository root; `npm ci` first):

| Command | What |
|---|---|
| `npm run verify-fast-part` | lint, typecheck, unit, frontend and script tests; no Docker needed |
| `npm run verify` | the full suite: adds shellcheck, PostgreSQL integration tests, the frontend build, gitleaks and `npm audit`; Docker must be running |
| `npm run test:proof` | the proof tests; only inside the `proof` container, use `proof` above |
| `npm run lint`, `npm run typecheck`, `npm run build` | as named (`build` builds the frontend) |
| `npm run db:migrate -w backend`, `npm run db:seed -w backend`, `npm run demo:reset -w backend` | database scripts; they need the host environment (`node scripts/with-host-env.mjs npm run db:seed -w backend`), or use `seed` and `reset` above |

Integration tests use their own database `dropvault_test`, never the demo database. If port 5432 is taken, set `DV_PG_PORT` to a free port (for example `DV_PG_PORT=15432` in the shell, `$env:DV_PG_PORT=15432` in PowerShell).

## Dev mode

Dev mode runs the backend (`tsx watch`), mock-pay and the Vite frontend on your machine, with PostgreSQL and Mailpit in Docker, on the same ports as Docker mode. It needs Node.js 24 (`install-prereqs --item node`).

```
bash scripts/dropvault.sh dev
```

On Windows: `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 dev`. It checks the prerequisites, stops the Docker `web`, `backend` and `mock-pay` if they run, installs dependencies, migrates and seeds, and starts the three processes in your terminal. When it prints `DROPVAULT_DEV_READY` everything answers. Stop it with Ctrl+C. The `seed` and `reset` subcommands work in either mode. The proof tests need the Docker stack: stop dev with Ctrl+C, then run `up` and `proof`.

## Architecture

A modular monolith: one backend with explicit modules, one PostgreSQL, no queues and no event bus.

| Service | Host port (loopback only) | Role |
|---|---|---|
| `postgres` | 5432 (`DV_PG_PORT`) | the only data store |
| `secrets-init` | - | one-shot: generates the secret files in `.secrets/` and the per-service copies |
| `migrate` | - | one-shot: migrations, then the idempotent demo seed |
| `backend` | 8080 | API, internal webhook, background jobs (expiry sweeper, refunds, gift emails, session purge) |
| `mock-pay` | 8081 | fake payment provider: pay page, signed webhooks, refunds |
| `web` | 5173 | Caddy: the React app and the `/api/*` proxy |
| `mailpit` | 8025 | catches the gift emails |
| `proof` | - | on demand (`proof` subcommand): the four proof tests |

```
backend/    Fastify API: modules auth, catalog, inventory, payments, purchases, backoffice
frontend/   React app and its design layer
mock-pay/   the fake payment provider
shared/     zod contracts used by all three
scripts/    twin setup scripts (dropvault.sh, dropvault.ps1), dev runner, verify, tests
infra/      secrets-init
web/        Caddy image
docs/plans/ the plan and its reviews
```

The load-bearing parts: reserve, confirm and release are conditional UPDATEs inside one transaction, with a fixed lock order; the sweeper and the checks at reserve time both treat an expired hold as free; only the HMAC-signed webhook confirms a purchase, and every provider event id is processed once. Details and trade-offs are in `DECISIONS.md`.

Secrets are files generated by `secrets-init` into `.secrets/` (gitignored) and read through `*_FILE` paths. Non-secret settings are in `.env.example`; Docker mode needs no env file. To rotate one secret, delete its master file in `.secrets/` and run `up` (it recreates `backend` and `mock-pay`; with plain compose run `docker compose up -d --wait --force-recreate --no-deps backend mock-pay` yourself). To rotate the database password or everything, use `reset --all`.

### Review agents for Claude Code

The review agents come from the `review-suite` plugin. In Claude Code, from the repository root: `/plugin marketplace add ./.claude/marketplace`, then `/plugin install review-suite@airules`.

## Troubleshooting

- **A port is in use (exit 3).** The output names the program that holds it. Stop it, or for PostgreSQL set `DV_PG_PORT` to a free port. If the owner is `node`, a dev session is probably running: stop it with Ctrl+C in its terminal. Your own DropVault containers are not a conflict.
- **Docker is not running (exit 2, item `docker-engine`).** Start Docker Desktop (macOS: `open -a Docker`; Windows: start Docker Desktop) or on Linux `sudo systemctl start docker`, wait until it answers, then rerun. After a first install the script exits 4 until the engine answers.
- **WSL2 (Windows).** Docker Desktop needs it. `wsl --install` in an administrator PowerShell, reboot, start Docker Desktop. Keep the repository in your normal user folder; Docker Desktop mounts it for you.
- **Apple Silicon.** The pinned images are multi-architecture, so no emulation is needed. Use the Apple Silicon build of Docker Desktop.
- **Corporate proxy.** The build pulls images and runs `npm ci`. Set the proxy in Docker Desktop (Settings, Resources, Proxies) or in the Docker daemon configuration, then rerun `up`.
- **Line endings.** The repository forces LF for shell, Docker and Caddy files through `.gitattributes`. If you see `\r` errors, set `git config --global core.autocrlf false` and clone again.
- **SELinux (Fedora).** The compose bind mounts use the `:z` flag, so no change is normally needed. If a service cannot read `.secrets/`, check that the clone is under your home folder.
- **Linux, "permission denied" on the Docker socket.** Log out and in after the install added you to the `docker` group (exit 4), or run `newgrp docker`.
- **Elevation needed (exit 7).** Without a terminal the script cannot ask for a password. Run the printed command in an administrator PowerShell or with `sudo` yourself, then rerun `doctor`.
- **Start over.** `reset --all` stops the stack, deletes the database volume and `.secrets/` after a confirmation (it asks nothing and exits 5 without a terminal and without `--yes`) and starts fresh with new secrets and a new password.
- **The password is not shown.** Only a terminal prints it. Run `urls` in your own terminal or read `.secrets/demo_password`.
- **The pay page does not open after checkout (browser blocks the form).** The web server's Content-Security-Policy in `web/Caddyfile` allows form posts only to `http://localhost:8081` (`form-action`). If you serve mock-pay on another URL, set `MOCKPAY_PUBLIC_URL` for mock-pay and change `form-action` in `web/Caddyfile` to the same URL, then rebuild the web image.
- **A service did not start (exit 6).** The last 50 log lines of the failing service are printed. More with `logs <service>`.

## What I cut

- Not built, written up in `DECISIONS.md` (Scale, Security): a virtual queue or waiting room, a Redis hot path, SSE or WebSocket (live stock is polled every 2 s), bot protection, rate limits on reserve, the production deploy validator.
- Out of scope per the brief: a real payment provider, a real email provider, cloud deployment, multi-currency, multi-language.
- Optional extras skipped: add stock mid-drop, a sales chart per minute, CSV export, fraud flags, wishlist, bundle discounts, receipt email.
- No automated browser end-to-end tests (no Playwright): the component and route tests cover the screens and the end-to-end flows are checked by hand.
- Refunded units do not return to stock (D23).
- Nothing in the cut list for the native dev mode: it was built and works as described above.

## Not measured, not verified

- Not measured: the clean-machine time from nothing to a running system on Windows 11, macOS (Apple Silicon) and Ubuntu, by the README steps and by `/verify-dropvault`. The environment the code was written in cannot run Windows or macOS, so no per-OS time is stated.
- Not verified: the full Docker path and `/verify-dropvault` by hand on Windows and macOS (CI runs the script tests on both, and the macOS `doctor` check, but cannot run Linux containers there); the Mailpit inbox and the QR code by hand in a browser on each OS; a keyboard-only pass through the serial picker and the date range filter; mobile width on a real device; the latency targets in `DECISIONS.md` (no load test was run).
- Not verified: the 10-minute clean-machine start (REQ-38) was never timed on a clean machine.
- Dependency override: the root `package.json` pins `effect` to 3.22.6 through `overrides`, because Prisma 7.10.1 (via `@prisma/config`) pins `effect` 3.20.0, which has the high advisory GHSA-7589-6fvf-x4pw. Remove the override when Prisma 7.11.0 (which pins a patched `effect`) is adopted; see `DECISIONS.md`.
