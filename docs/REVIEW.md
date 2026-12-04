# Diff review and PR checks

Read what an agent changed, leave notes on lines, and watch the pull request's checks without leaving the session.

## Open the diff

In the web client or Rove Desktop, click **Diff** in a session's top bar. In the TUI, `ctrl+a` `z` opens the Files pane and `d` on a file opens its diff.

From a shell inside a session:

```bash
rove api worktree-diff --task-id "$ROVE_TASK_ID"
```

## Read the diff

| Control | What it does |
|---|---|
| Scope menu | All, uncommitted, or committed changes; or compare against another branch, tag, or commit |
| `[ ws ]` | Hide whitespace-only changes |
| `[ viewed ]` | Mark a file as read. The mark clears if the file changes again |
| `fold all` / `unfold all` | Collapse or expand every file |
| `[ next file ]` / `[ next comment ]` | Jump ahead |

## Leave notes for the agent

Click a line, or Shift-click to select a range.

- `c` adds a note. Notes queue up on the diff.
- `s` sends every queued note to the agent in one message.
- **ask in chat** puts the file and line range into the prompt, unsent.

The rest of the keys are in [Keybindings](KEYBINDINGS.md#diff-review).

## PR checks

Once the session's branch has an open pull request, **Files** shows a **Checks** section: how many checks passed, failed, or are running, and whether the PR can merge.

- `[ log ]` beside a failed check shows its log.
- `[ refresh ]` re-reads the status now.

The buttons under the file list write a prompt for the agent. Nothing is sent until you press Enter.

| Button | Shown when |
|---|---|
| `[ commit ]` | There are uncommitted changes |
| `[ create PR ]` | There is no PR yet |
| `[ resolve conflicts ]` | The PR conflicts with its base |
| `[ fix CI ]` | Checks are failing. The prompt includes their logs |
| `[ address comments ]` | A reviewer requested changes. The prompt includes the open threads |
| `[ archive ]` | The PR is merged |

## Auto-fix CI

**Auto-fix CI sends prompts to your agent without asking you.** When checks fail, Rove types the failing logs into the session, and the agent edits and pushes under its own permission settings.

Turn it on with `[ auto-fix CI ]` under Checks, or:

```bash
rove api update --auto-fix-ci on
```

It waits for the agent to finish its current turn, tries once per commit, and stops after 3 tries with an Inbox alert. Passing checks reset the count.

## PRs waiting on you

**Issues → `[ PRs waiting on me ]`** lists the pull requests where your review is requested, read through your local `gh`. `[ review ]` fetches the PR and opens **New session** with a review prompt you can edit. Nothing is posted to GitHub.

## See also

- [Side-panel browser and previews](BROWSER.md)
- [Configuration → Pull requests](CONFIGURATION.md#pull-requests)
- [Web client](WEB.md)
