# Rove

Local-first TUI for parallel AI coding sessions with git worktrees and local engine CLIs. A Session is one conversation in a Workspace (code/CLI still say Task and repo/project; [CONCEPTS](docs/CONCEPTS.md)). Bun monorepo under `packages/`; bare `src/…`/`test/…` mean `packages/rove/`.

**`bun run pre-pr -- --body-file <body>` is the gate.** Failures say what to fix; wrong runner says which to use. This file holds only what no check sees.

## How work lands on `main`

- **Own checkout only:** `git fetch`, then `rove api add --repo <repo> --worktree-only --base-branch origin/main`. No `git worktree add`, branch-switching, or edits in shared checkouts. Merged → `rove api delete --task-id <id> --wait`.
- **Default: PR → merge, no fresh approval.** Commits → `pre-pr` (alone or `set -o pipefail`) → `gh pr create --body-file <body>` → `rove api pr-attach --url <url>` → `gh pr merge --squash --delete-branch` (or `--auto` if `unit-gate` is required). Merge failed? Check `gh pr view <N> --json state` first. Owner PRs run only `unit-gate` in CI; `ci.yml` batches on `main`. Merges ship to npm `next` at once; **stable releases only when asked that turn** ([RELEASING](docs/RELEASING.md)).
- **Skip PR** (local merge / direct push) or **bump above `patch`**: only when the owner asks *in that turn*.
- `git fetch` before push; force-push only your unmerged PR branch (`--force-with-lease`). Never `--no-verify` / `--no-gpg-sign` or skip hooks.

## Owner's calls

- No deleting files, branches, worktrees, or `rm -rf` unless asked *in that turn* (your merged task excepted); surface first.
- **New/moved keybindings** ship only as PROPOSED: surface it, log in `docs/design/keybinding-decisions.md`, update `docs/KEYBINDINGS.md`.
- **Locked stack:** TypeScript + `@opentui/core` + `@opentui/react` + React 19 + Bun.
- Don't touch other agents' worktrees, `/Users/jacksonc/i/CLAUDE.md`, or global git config. `refs/` is read-only.
- **No worktree install hook here** (committed or `rove repo set`): run `bun run setup` by hand.
- No Linear. Backlog: `TODO.md` ([WORK-TRACKING](docs/WORK-TRACKING.md)). GitHub Issues are inbound reports only.

## Running it

- Use `dev:sandbox` (throwaway; `dev:sandbox:reset` after), never `dev` (real `~/.rove`).
- After daemon/orchestrator/engine edits, `rove daemon restart` (no hot reload); debug from `<ROVE_HOME>/.rove/daemon.log` first.
- **TUI visual truth:** `/harness` → xterm.js → PTY sidecar → real OpenTUI ([HARNESS](docs/HARNESS.md)), not terminal shots, render tests, or mocks. Check rove-web in a real browser.
- **Owner's live web is the test build:** put working rove-web changes on it at once ([dev-loop](docs/agents/dev-loop.md) § Live web preview).

## Judgment

- Docs vs code mismatch? Surface before widening scope. Changed config, CLI/`rove api`, engines, or persistence → update matching `docs/` in the same PR.
- Fixing one subcommand/file? Check every similar case before finishing.
- Reuse UI primitives first (`packages/rove-web/src/AGENTS.md` lists web/chat ones); extract on second use and name them in the PR body.
- **Code filing & boundaries:** ~500L file cap, directory density (`test/architecture/dir-density.test.ts`), and zero static cycles (`test/architecture/no-static-cycles.test.ts`) keep code filed by domain so new sessions locate files fast by tree/search. Put new or split files in their domain subdir (or a focused subfolder), never flat in a layered root.
- **Opportunistic refactors & PR review:** small-scope refactors in touched areas (filing loose code into domain subdirs, splitting near-cap files into focused siblings, consolidating helpers) are encouraged. Reviewers and self-review check new functions/methods for overlap with existing logic—merge into one source of truth in the right domain subdir instead of parallel copies ([verifying-worker-output](docs/agents/verifying-worker-output.md)).
- Engine adapter owns identity, capabilities, history, telemetry; panes extend the engine contract first.
- **rove-web motion:** press-triggered changes ship with motion in v1—show press, origin/return, and change via `packages/rove-web/src/ui` ([web-motion](docs/agents/web-motion.md)).
- Tests pin user-visible boundary behavior once, at the highest level that sees it. No change detectors or fixed sleeps.
- A comment says what code can't in one line. Checkable rules become checks, not lines here. Match user's language; don't assume their name.
