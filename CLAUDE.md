@AGENT.md

## Claude Code

- Engineering rules are in `.claude/rules/`, generated from `.cursor/rules/` by `node scripts/sync-ai-rules.mjs --write`. Edit the `.cursor/` file, never the generated one; `node scripts/sync-ai-rules.mjs --check` fails on drift. Rules without `paths` load every session; path-scoped rules load when matching files are opened.
- Skills are in `.claude/skills/`, generated from `.cursor/skills/` by the same script. The `review-suite` skill is Cursor-only; Claude gets that review from the plugin.
- Review agents for Claude come from the `review-suite` plugin. Install steps are in `README.md`.
- Bugbot's review contract is `.cursor/BUGBOT.md` (unchanged, when the project has one).

## DropVault

Limited-drop store MVP. Plan: `docs/plans/dropvault_mvp.plan.md` (decisions D1-D49 in section 2, recorded in `DECISIONS.md`). Rule exceptions are in plan §2.2 and in `DECISIONS.md`; follow them over the generic rules.

### Stack

Node.js 24 (`.nvmrc`), TypeScript 6, ESM everywhere. Backend: Fastify 5, zod 4, pino, Prisma 7 + PostgreSQL 17 (from it-2). Frontend: React 19 + Vite. Tests: Vitest 5. npm workspaces with exact dependency pins; any package beyond plan section 2.3 needs approval. Server code has no build step: `tsx` runs it, and `shared` is consumed from source (D49).

### Layout

- `backend/`: Fastify API; `src/config` (typed loaders), `src/shared/{clock,errors}`, `src/presentation/http/{errors,routes,hooks}`, `src/modules/<module>/...`.
- `mock-pay/`: fake payment provider. `frontend/`: React app. `shared/`: zod contracts (`ApiErrorSchema`).
- `scripts/`: `host-env.mjs`, `with-host-env.mjs`, `verify.mjs`, `tests/*.test.mjs`. `docs/plans/`: plans.

### Commands

- `npm run lint`, `npm run typecheck`, `npm run build` (frontend only).
- `npm run verify-fast-part` (= `npm test`): lint, typecheck, unit + fe + scripts tests. Use while iterating.
- `npm run verify`: the full suite, adds shellcheck, Postgres, integration tests, build, gitleaks, `npm audit`. Docker must be running for `npm run verify`.
- `npm run test:proof`: proof tests, only inside the `proof` container.
- Host mode: `node scripts/with-host-env.mjs <command>` runs a command with `hostEnv()` (D46). If host port 5432 is taken, set `DV_PG_PORT`.
- Integration tests use their own database `dropvault_test` (created on demand), never the live `dropvault` demo database.

### Inventory SQL rules

- Inventory changes are raw SQL inside one transaction; the database CHECK constraints are the last line of defence against overselling (D1-D3).
- Use atomic conditional `UPDATE ... WHERE available >= n RETURNING`; never read-then-write.
- Lock order in every transaction: order, reservation, `player_offer_quota`, `units`, `offer_stock` (D44); lock all unit rows in one statement ordered by (`offer_id`, `serial`).
- No vendor call (payment provider, email) inside a transaction (principle 9). Every time rule reads the injected `Clock`.

### Plan and rule exceptions

Read the plan section for the iteration before changing code, and the exceptions in §2.2 (password login, mock-pay HMAC and keys, memory/mailpit email providers, log message handling). One commit per step, never squashed, no AI trailers (D37).

### AI_LOG discipline

Append the main prompt of each iteration to `AI_LOG.md` (iteration heading, then `Prompt:`). Record decisions and exceptions in `DECISIONS.md` when they change.
