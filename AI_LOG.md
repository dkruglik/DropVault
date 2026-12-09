# AI log

Prompts that drove the work, in order. One entry per iteration; the main prompt is recorded, later corrections are added under the same entry. Commits carry no AI trailers (D37), so this file and `DECISIONS.md` (AI workflow) are the record of AI involvement.

## it-1 Foundation (2026-12-09)

Prompt: implement docs/plans/dropvault_mvp.plan.md with /am-feature-impl

Tool: Claude Code (Agent Manager unattended run), test first, steps delegated to subagents.

Outcome (part A, no Docker): npm workspaces (backend, frontend, mock-pay, shared), TypeScript, ESLint and Vitest projects, `scripts/host-env.mjs`, `scripts/verify.mjs`, typed config loaders, `Clock`, `AppError` hierarchy, error mapper and logger, `/healthz` for backend and mock-pay, placeholder frontend, docs. Docker parts (secrets-init, Dockerfiles, compose, Caddy, CI) follow in part B.
