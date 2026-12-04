# Diff review and PR checks

Review an agent's changes, inspect GitHub pull-request checks, and let Rove feed failing CI logs back to the agent from one place. Use this when a session has uncommitted edits, commits ahead of its base branch, or an open pull request.

## Start a review

In the web client or desktop app, click **Diff** in the top bar of a session to open the whole diff, or click **Files** to browse changed files and PR checks. In the TUI, press `ctrl+a z` to open the Files pane and press `d` on a file (or `shift+D` for the whole worktree).

From a shell inside a Rove session, list or inspect the session's diff directly (pass an ID from `rove api list` outside a session):

```bash
rove api worktree-diff --task-id "$ROVE_TASK_ID"
rove api worktree-diff-file --task-id "$ROVE_TASK_ID" --path src/app.ts --scope working
```

## Review diffs in the web and desktop app

The Diff toolbar sits at the top of a diff tab and controls what is compared and how it is tracked.

| Control | What it does |
|---|---|
| Scope menu (`base → scope ▾`) | Switches between **All changes**, **Uncommitted changes**, and **Committed changes**, or picks another base ref (any local branch, remote branch, tag, or commit) to compare against |
| `[ ws ]` | Hides whitespace-only changes (`git diff -w`); saved in browser storage |
| File count and effort | Shows changed file count, `+added −removed` lines, review effort (`effort 1/5` to `effort 5/5`), and counts by group (source, tests, config, docs, lockfiles, generated) |
| `[ viewed ]` / `[x] viewed` | Marks a file reviewed by hashing its diff lines in browser storage; if the agent edits that file later, the mark clears automatically |
| `fold all` / `unfold all` | Collapses or expands every file in the diff; lockfiles, generated files, and viewed files start folded |
| `[ next file ]` / `[ next comment ]` | Jumps to the next file or the next inline review note |
| `[ file ]` / `[ diff ]` | On a single changed file, switches between the full file view (with added lines highlighted) and its diff |

### Leave notes or ask in chat

Click any line to place the cursor, or Shift-click (or drag) across lines to select a range. Use the floating buttons under the selection or the keyboard:

- **comment** (`c`): attach a review note to the line or range. Unsent notes stay queued in `state.json` under `diffComments.<taskId>` and show inline on the diff.
- **ask in chat** (shown on a selected range): drops the selected file path and line range straight into the active engine's prompt without sending.
- **send** (`s`): sends all unsent review notes to the session's engine in one message.

Keyboard navigation in the Diff tab matches the TUI: `j`/`k` or arrows move, `v` anchors a range, `c` adds a note, `x` drops the note under the cursor, `s` sends unsent notes, `z` folds or unfolds the current file, `r` reloads from disk, and `q` or `esc` closes the tab.

## PR checks and action strip

When a session's branch has an open pull request on GitHub, the **Files** view adds a **Checks** section and a bottom action strip.

The **Checks** header summarizes passed, failed, and running checks alongside merge-readiness pills (`draft`, `conflicts`, `behind base`, `checks not passing`, `blocked`, `mergeable`, `approved`, `changes requested`, `review required`). It expands automatically while checks are failing or running:

- Click **`[ log ]`** beside any failed check to load that job's log excerpt inline without leaving Rove.
- Click **`[ refresh ]`** to re-read PR status immediately instead of waiting for the background poll (`pr.refreshSeconds`, 30 seconds by default).

Below the file list, the action strip offers context-aware shortcuts that prefill a prompt into the active engine's input so you can review or edit it before pressing Enter:

| Button | Shown when | What it does |
|---|---|---|
| `[ commit ]` | The worktree has uncommitted changes | Prefills a prompt asking the agent to commit its changes |
| `[ create PR ]` | The session has no PR yet | Prefills the create-PR prompt (honoring `.rove/pr-instructions.md` if present) |
| `[ resolve conflicts ]` | The PR conflicts with its base branch | Prefills a conflict-resolution prompt |
| `[ fix CI ]` | One or more PR checks are failing | Pulls failing check logs and prefills a fix prompt |
| `[ address comments ]` | Reviewers requested changes | Pulls unresolved review threads and prefills a prompt to address them |
| `[ archive ]` | The PR is merged | Opens the archive confirmation for the session |

## Auto-fix CI

**Auto-fix CI sends prompts to your live coding agent without asking you first.** While it is on, the daemon reads failing GitHub check logs and types them into the session's idle engine, which will edit files, run commands, and push commits according to that engine's permission settings. Turn it on only for branches where unattended fixes are acceptable.

Enable it from the **Files** view by clicking **`[ auto-fix CI ]`** under Checks, or from a shell inside the session (pass `--task-id` from `rove api list` to target another session):

```bash
rove api update --auto-fix-ci on
rove api update --auto-fix-ci off
```

How the daemon runs it:

| Rule | Behavior |
|---|---|
| Poll interval | Every 30 seconds while the PR is open and `pr.refreshSeconds` is non-zero |
| Trigger | Checks are `failing` on a head commit SHA that auto-fix has not already tried, and the engine is at rest (`idle` or `turn_complete`) |
| Never interrupts | If the engine is busy, the daemon waits until the current turn finishes; if no live engine tab exists, no attempt is spent |
| Attempt cap | At most once per head commit SHA and **3 attempts total**. After 3 failures, auto-fix stops and raises an Inbox alert |
| Reset | Passing checks reset the attempt counter to 0 automatically; turning auto-fix off clears the counter |

## PR review queue

To review pull requests other people assigned to you, open **Issues → `[ PRs waiting on me ]`** in the web or desktop app (or run **Review queue** from the command palette `ctrl+a /`).

Rove queries open review requests across your known workspaces through your local `gh` CLI (read-only, cached for one minute; press `r` to refresh). Click **`[ review ]`** or press Enter to fetch the PR head into `refs/rove/pr/<number>` and open **New session** with an editable review prompt. Nothing starts until you click **Start**, and nothing is posted to GitHub.

## See also

- [The TUI → Diff review](TUI.md#diff-review) for terminal-side diff review and PR creation (`ctrl+a p`).
- [Keybindings → Diff review](KEYBINDINGS.md#diff-review) for all diff chords and overrides.
- [Configuration → Pull requests](CONFIGURATION.md#pull-requests) for `pr.refreshSeconds`.
- [Web client](WEB.md) and [rove api](API.md) for the underlying RPC verbs (`worktree-diff`, `review-comments`, `update --auto-fix-ci`).
