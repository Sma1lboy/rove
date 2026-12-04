# Diff review and PR checks

Read what an agent changed, leave notes on lines, and watch the pull request's checks without leaving the session.

![Rove web client showing the Diff side panel beside a session with uncommitted changes and a queued line note](assets/clients/diff-review-web.png)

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

The rest of the keys are in [Keybindings](KEYBINDINGS-PANES.md#diff-review).

## In this section

- [PR checks](REVIEW-PR-CHECKS.md)
- [Auto-fix CI](REVIEW-AUTO-FIX-CI.md)
- [PRs waiting on you](REVIEW-QUEUE.md)
- [Review in the TUI](REVIEW-TUI.md)

## See also

- [Side-panel browser and previews](BROWSER.md)
- [Configuration → Pull requests](CONFIGURATION-REFERENCE.md#pull-requests)
- [Web client](WEB.md)
