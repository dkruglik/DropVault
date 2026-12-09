---
name: verify-dropvault
description: Checks the prerequisites for DropVault, installs missing ones only after the user confirms, starts the stack, prints the URLs and test logins, and runs the four proof tests with a pass/fail report. Use when the user asks to verify, run, set up, or try DropVault, or invokes /verify-dropvault.
---

# Verify DropVault

Drives `scripts/dropvault.sh` (macOS, Linux) or `scripts/dropvault.ps1` (Windows). Both have the same subcommands and exit codes. Never edit code or tests to make a check pass. Never run `down --volumes` unless the user asks.

General rule: an exit code a step does not name (for example 9, 10, or 1 outside `proof`) stops the skill. Show the command, the code and the output.

## Steps

1. **Detect the OS.** `$env:OS -eq 'Windows_NT'` first (so Git Bash on Windows still gets the `.ps1`): use `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 <subcommand>`. Otherwise `uname`: use `bash scripts/dropvault.sh <subcommand>`. Do not set `DV_TEST`.
2. **Ask the mode** (AskUserQuestion): Docker (default) or dev. If the `dev` cut fired (README has a cut note for dev mode), offer Docker only.
3. **Doctor.** Run `doctor --json --mode <mode>` and show the table. Exit code 0, 2 or 3:
   - 0: go to step 5.
   - 2: for each missing item show its install command and ask the user (AskUserQuestion). On yes run `install-prereqs --item <name> --yes`; on no record it as declined and stop at the end of the list. Pass only items with `installable: true`; for report-only items (`disk`, `ports`) show the advice and stop.
   - 3: show the busy port and its owning process. Ask the user to stop that process, or (PostgreSQL only) to set `DV_PG_PORT` to a free port. Rerun doctor.
   Run doctor at most 3 times per skill run; after that stop and show what is still missing.
4. **Act on the `install-prereqs` exit code:**
   - 0: rerun doctor (step 3).
   - 2: the install command failed: show its output and stop.
   - 8: the script cannot install the item: show the advice and stop.
   - 4: stop; tell the user to reboot, re-login or finish the Docker Desktop first run, then rerun the skill.
   - 5: stop; the user declined.
   - 7: show the printed command and ask the user to run it in an admin or sudo shell (in Claude Code: type `! <command>` in the prompt), then rerun doctor.
5. **Start.**
   - Docker mode: run `up`. Exit 0 continues. Exit 2 or 3 (doctor's code relayed): back to step 3 with the same mode. Exit 9 or 10: the general stop rule. Exit 6: show the last log lines of the failing service and stop.
   - Dev mode: `dev` is a long-running foreground process, so the skill does not run it. Show the exact command (`bash scripts/dropvault.sh dev` or `powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 dev`), ask the user (AskUserQuestion) to run it in a separate terminal and to answer once it printed `DROPVAULT_DEV_READY` (or with the exit code if it stopped). Then check `http://localhost:8080/healthz`, `http://localhost:8081/healthz` and `http://localhost:5173/` once each. An exit 2 or 3 reported by the user: back to step 3, same mode. A 6 or a failed check: show what failed and stop.
6. **URLs.** Run `urls` and print the URLs and handles. The skill's shell is not a terminal, so the password is not printed: tell the user to run `bash scripts/dropvault.sh urls` (or `scripts\dropvault.ps1 urls`) in their own terminal, or to open `.secrets/demo_password`.
7. **Proof.**
   - Dev mode: skip `proof`. Say the proof tests run against the Docker stack and offer (AskUserQuestion) to switch: the user stops `dev` with Ctrl+C, then the skill runs `up` and `proof`.
   - Docker mode: run `proof` (0 pass, 1 fail, 6 stack not running) and print the pass/fail table with the stock numbers (available/reserved/sold) and the `paidUnfulfilled` count.
8. **Summarise:** what passed, what failed with the first error and the last log lines.
