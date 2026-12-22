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
| `Fold all` / `Unfold all` | Collapse or expand every file |
| `[ next file ]` / `[ next comment ]` | Jump ahead |
| Search field | Find text in every file, folded ones too. `/` puts the cursor in it; `enter` and `shift+enter` step through matches and open the file each one is in (web) |

In the web client, code is colored by its language, and when a line was edited rather than added or removed, the words that changed are marked. A line longer than 2,000 characters is cut short; click the note at its end to show the rest.

In the web client the scope starts on uncommitted changes. When there are none and the branch has commits, it shows the whole branch instead. A scope you pick yourself stays.

## Spot edits that overlap

**Changes in other sessions** lists sessions of the same repository that touched the same files, twelve at a time. Click one to open that session's file. It shows overlap only and cannot tell whether a merge will conflict.

## Leave notes for the agent

Click a line, or Shift-click to select a range.

- `c` adds a note. Notes queue up on the diff.
- `s` sends every queued note to the agent in one message.
- **Ask in chat** puts the file and line range into the prompt, unsent.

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
