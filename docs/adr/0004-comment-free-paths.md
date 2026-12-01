# ADR 0004 — Listed paths carry no code comments

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-client` was 8471 lines, 1694 of them comments (852 comments). Read one by one they fell into four kinds:

- **Restatement** (about 600): `/** Delete an automation and its history. */` above `deleteAutomationOp`. The name already said it.
- **Stale** (about 15): the settings model header described a Codex section "v0.6 deleted" and a "Solid .tsx" the React port must not import; several pointed at `lib/…` and `src/tui/…` paths that moved long ago.
- **Excuse** (1): `KNOWN BUG` in `keymap-match.ts`, saying Option-key chords never fire. It had sat there instead of being fixed or tracked.
- **Decision record** (about 240): why a chord is `f4` and not `tab`, why an unreadable worktree is `null` and not zero.

Agents read comments as instructions. A stale one sends them to a file that is gone, and an excuse tells the next one that the workaround is accepted, so it copies it.

## Decision

A path listed in `CLEAN` in `scripts/comment-gate.mjs` holds no comments. `node scripts/comment-gate.mjs` fails on any, and runs in `pre-pr` and CI. Tool directives stay (`biome-ignore`, `@ts-expect-error`, `silent-catch-ok:`, `ui-ok:`, `/// <reference`).

What a comment used to carry goes elsewhere:

- what the code does → a better name, or nothing;
- why it is built this way → `docs/adr/` (chord placement → `docs/design/keybinding-decisions.md`);
- a known defect → `TODO.md`, and then a fix.

The list grew one package or directory at a time until it covered everything (see the end of this page). A path joined it in the PR that emptied it, following `.claude/skills/delete-comment/SKILL.md`. Paths not on the list keep the AGENTS.md rule (a one-line invariant or non-obvious why is allowed).

`packages/rove-client` was the first entry. Its decision records are ADR 0005 (keymap dispatch), 0006 (the client's copy of daemon state), 0007 (sidebar, worktree and settings view models), and a section at the end of `docs/design/keybinding-decisions.md`.

## Consequences

- The stripped files compile to the same JavaScript as before (checked per file with `removeComments`); the package went from 8471 to about 6700 lines.
- The whole repo holds about 64,500 comment lines (`node scripts/comment-gate.mjs --count`): `packages/rove` 28,700, `rove-core` 12,400, `rove-daemon` 8,100, `rove-web` 5,000. If the other packages match rove-client, about 70% of those lines are deleted outright and the rest become a few hundred lines of ADR.
- Exported API loses its hover text. `rove-plugin-sdk` is published for outside authors, so its doc comments are its documentation: do not list it without moving them into `docs/PLUGIN-SDK.md` first.

## Listed since

- 2026-12-01: `packages/rove-api` (ADR 0009), `packages/rove-bridge` (0008), `packages/rove-core/src/orchestrator` (0010), `packages/rove-core/src/lib` and `src/state` (0011), `packages/rove/src/tui` (0012), `packages/rove/src/cli`, `src/core` and `src/bundled-plugins` (0013). Six sessions ran in parallel, one path each, with ADR numbers handed out beforehand and this list edited only by the session that merged them.
- 2026-12-01, second run of eight sessions: all of `packages/rove-daemon` (ADR 0014–0017, 0021), `packages/rove-core/src/engine` (0018, 0019), the rest of `packages/rove-core/src` except `theme` (0020), and the small `packages/rove/src` directories (0021c). `theme` and `packages/rove/src/tui-react` had open branches and were left for later. Generated files (`*.generated.*`) are not checked: their generator writes the header.
- 2026-12-01, third run of three sessions: `packages/rove-harness` (ADR 0022), the small packages `rove-weixin`, `rove-lark`, `rove-desktop`, `rove-relay`, `rove-landing`, `rove-docs`, `branding`, `promo-kit` (0023), and `scripts/` plus `packages/rove/scripts` (0024). Declaration files, `*.gen.*`, `*.min.*` and anything under a `vendor/` directory are not checked, and a `/*!` licence header is kept.
- 2026-12-01: `packages/rove/test` (5,609 comments, 17,257 lines), deleted without an ADR on the owner's call. A test comment mostly said which regression the test guards; that belongs in the test's name, and the history is in `git log`.
- 2026-12-01, last run: `packages/rove/src/tui-react` and `packages/rove-core/src/theme` (ADR 0025, 0026), `packages/rove-web` (0027, 0028), and five leftover files (0029). The list is now all of `packages/` and `scripts/`, so a new package is covered from its first commit. The one exception is `packages/rove-plugin-sdk`: its doc comments are what outside plugin authors read in their editor.
