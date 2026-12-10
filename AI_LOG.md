# AI log

Prompts that drove the work, in order. One entry per iteration; the main prompt is recorded, later corrections are added under the same entry. Commits carry no AI trailers (D37), so this file and `DECISIONS.md` (AI workflow) are the record of AI involvement.

## it-1 Foundation (2026-12-09)

Prompt: implement docs/plans/dropvault_mvp.plan.md with /am-feature-impl

Tool: Claude Code (Agent Manager unattended run), test first, steps delegated to subagents.

Outcome (part A, no Docker): npm workspaces (backend, frontend, mock-pay, shared), TypeScript, ESLint and Vitest projects, `scripts/host-env.mjs`, `scripts/verify.mjs`, typed config loaders, `Clock`, `AppError` hierarchy, error mapper and logger, `/healthz` for backend and mock-pay, placeholder frontend, docs. Docker parts (secrets-init, Dockerfiles, compose, Caddy, CI) follow in part B.

## Whole run, it-1 to it-14 (2026-12-09)

Prompt: Use /am-feature-impl for impl docs\plans\dropvault_mvp.plan.md. use DV-rev agent for /review-suite:review in case connect issue communicate with it directly. During review's fixes, fix all findings. Project is empty, you can start from scaffold

Later instruction (same run): use DV-rev for review

Tool: Claude Code, run unattended through Agent Manager with the `am-feature-impl` skill.

Workflow:

- A main agent orchestrated subagents iteration by iteration (it-1 to it-14 of the plan). Each step had one outcome (a test, an implementation, a fix, a commit); the test was meant to be written and seen failing first (several subagents reported writing test and code together; `DECISIONS.md` says so); the main agent kept the decisions and checked every report against the code and the command output.
- After each step, the review was done by the DV-rev Claude session. Agent Manager's `completion:notify` is not supported from one Claude session to another, so the main agent reached DV-rev through direct cross-session messages and read its findings from the replies.
- Every review finding was fixed, not only the Critical and Important ones, each with a regression test.
- One commit per step, never squashed, no AI trailers in the commit messages (D37).
- it-14 (docs): README, DECISIONS.md, this file and the DropVault section of `CLAUDE.md`, with the README cases added to `scripts/tests/check-docs.test.mjs` first.

Not measured and not verified: the clean-machine timing on Windows 11, macOS (Apple Silicon) and Ubuntu, by the README steps and by `/verify-dropvault`. The sandbox the run used cannot run Windows or macOS, so no per-OS time is recorded here or in the README.

## Follow-ups after the run (2026-12-09)

Prompt: which upgrade of prisma can help ?

Outcome: no stable Prisma release fixed GHSA-7589-6fvf-x4pw (7.10.1 pins `effect` 3.20.0; 7.11.0 dev builds pin 3.22.1; Prisma 8 has no matching client or adapter yet).

Prompt: npm override to effect>=3.22.1 then

Outcome: `overrides.effect` pinned to exactly 3.22.6 (the dependency rule forbids ranges); `npm audit` 0 vulnerabilities; full suite, migrate container and proofs re-run.

Prompt: on github

Prompt: verify failed for linux and mac

Outcome: script tests probed the real host ports that CI's postgres and mailpit hold (exit 3), and one doctor test expected the Linux hint on macOS; both fixed in the test helpers.

Prompt: point 1

Outcome: the macOS job was re-run; GitHub assigned no runner again.

Prompt: Use another macOS runner image and proceed with other points

Outcome: the macOS job runs on `macos-15-intel`, pinned by a workflow test.

Prompt: what's left before local tests?

Prompt: fix it and update Readme with how to use skill instead of running manually scripts

Outcome: README now leads with "Let Claude do it" (`/verify-dropvault`: what you need, each step, what it never does, follow-up requests), then the manual quick start; the misplaced sentence about `up` moved out of the plain compose alternative. Two README tests in `scripts/tests/check-docs.test.mjs` pin both.
