# Rove

Rove is a local-first terminal UI for running many AI coding sessions at once, with git worktrees and local engine processes. A Session is one agent conversation in a Workspace; code and CLI still say Task for Session and repo/project for Workspace ([`docs/CONCEPTS.md`](./docs/CONCEPTS.md)). Bun-workspace monorepo under `packages/`; unqualified `src/…`/`test/…` paths mean `packages/rove/`.

**`bun run pre-pr -- --body-file <body>` is the gate.** Its failures say what to fix: commit, branch, PR-body and changeset form, AI attribution, comments, file size, UI evidence, web UI rules, stale paths in docs, architecture guards. A test run with the wrong runner says which one to use. This file holds only what no check can see.

## How work lands on `main`

- **Every change starts in your own checkout:** `git fetch`, then `rove api add --repo <repo> --worktree-only --base-branch origin/main`. Never `git worktree add`, switch branches or leave edits in a shared checkout. Merged → `rove api delete --task-id <id> --wait`.
- **Default: PR → merge, no fresh approval needed.** Commits → `pre-pr` green → `gh pr create --body-file <body>` → `rove api pr-attach --url <url>` → `gh pr merge --squash --delete-branch` (or `--auto` when `unit-gate` is required on `main`). Run `pre-pr` alone or under `set -o pipefail`. `gh pr merge` failed? Check `gh pr view <N> --json state` before retrying. On owner PRs, only `unit-gate` runs in cloud CI; the rest of `ci.yml` batches on `main`. Merges ship to npm `next` at once; a **stable release is cut only when the owner asks for it in that turn** ([`docs/RELEASING.md`](./docs/RELEASING.md)).
- **Skipping the PR** (local merge into `main`, direct push) needs the owner to say so **in that turn**.
- `git fetch` before pushing. Force-push ONLY your own unmerged PR branch, with `--force-with-lease`.
- **NEVER** use `--no-verify` / `--no-gpg-sign` or skip hooks.
- A bump above `patch` needs the owner's explicit instruction that turn.

## Owner's calls

- **NEVER** delete files, branches, worktrees, or run `rm -rf` unless the user says "delete"/"remove" *in the same turn* (your own merged task excepted). Surface and ask first.
- **Every NEW or MOVED keybinding** ships only as PROPOSED: surface it, record it in `docs/design/keybinding-decisions.md`, update `docs/KEYBINDINGS.md`.
- **Tech stack is locked:** TypeScript + `@opentui/core` + `@opentui/react` + React 19 + Bun.
- Don't touch other agents' worktrees, `/Users/jacksonc/i/CLAUDE.md`, or global git config. `refs/` is read-only.
- No Linear. Backlog: `TODO.md` ([`docs/WORK-TRACKING.md`](./docs/WORK-TRACKING.md)). GitHub Issues are inbound user reports only.

## Running it

- Develop with `dev:sandbox` (throwaway state), never `dev`, which writes the real `~/.rove`.
- After editing daemon/orchestrator/engine code, `rove daemon restart` (no hot reload); debug from `<ROVE_HOME>/.rove/daemon.log` first.
- **One visual ground truth for the TUI:** browser `/harness` → xterm.js → PTY sidecar → real OpenTUI ([`docs/HARNESS.md`](./docs/HARNESS.md)), not screenshots of a terminal, render tests or mocks. rove-web changes are checked in a real browser.
- **The owner's live web is the test build:** a working rove-web change goes onto it at once ([`docs/agents/dev-loop.md`](./docs/agents/dev-loop.md) § Live web preview).

## Judgment

- If docs and implementation disagree, surface the mismatch before widening scope. Changing config keys, CLI or `rove api` verbs, engine support, or session/persistence behavior → update the matching `docs/` page in the same PR.
- Fixing one subcommand/file? Check every similar case before calling it done.
- The engine adapter owns agent identity, capabilities, history and telemetry; a pane needing engine data extends the engine contract first.
- **rove-web: anything that changes when pressed ships with its motion in the first version.** Before building, say what the person has to see: that the press registered, where the thing came from and goes back to, what changed. Build from `packages/rove-web/src/ui`, whose pieces carry it ([`docs/agents/web-motion.md`](./docs/agents/web-motion.md)).
- Tests pin behavior at a boundary users hit, once, at the highest level that sees it. No change detectors, no fixed sleeps.
- A comment says what the code can't, in one line. A rule that a check could enforce becomes the check, not a line here.
- Respond in the user's language. Don't assume their name.
