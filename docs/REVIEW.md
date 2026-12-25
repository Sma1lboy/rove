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
| **Viewed** | Mark a file as read (`[x] viewed` when checked). The mark clears if the file changes again, and the web client then shows **Changed again** on it |
| `Fold all` / `Unfold all` | Collapse or expand every file |
| **Next file** / **Next comment** | Jump ahead. In the web client the next file is the one after the file you are reading, whose name stays at the top |
| Search field | Find text in every file, folded ones too. `/` puts the cursor in it; `enter` and `shift+enter` step through matches and open the file each one is in (web) |

In the web client, code is colored by its language, and when a line was edited rather than added or removed, the words that changed are marked. A line longer than 2,000 characters is cut short; click the note at its end to show the rest.

In the web client the scope starts on uncommitted changes. When there are none and the branch has commits, it shows the whole branch instead. A scope you pick yourself stays.

## Spot edits that overlap

**Files in common** (shown as **Other sessions** while checking) lists sessions of the same repository that touched the same files, scanning four sessions at a time and showing up to twelve file matches per page. Click one to open that session's file. It shows overlap only and cannot tell whether a merge will conflict.

## Leave notes for the agent

Click a line, or Shift-click to select a range.

- `c` adds a note. Notes queue up on the diff.
- `s` sends every queued note to the agent in one message.
- **Ask in chat** puts the file and line range into the prompt, unsent.

In the web client:

- A half-written note stays when you reload, switch sessions or fold the file, and follows its line when the session edits above it. **Unfinished** ones are listed under the diff. **Cancel** offers **Restore**. They last as long as the browser tab, or until you delete the session.
- Sent notes stay in the list under the diff. **Lines changed** means the lines you commented on are different in the worktree now; **Not changed yet** means they are still there. When Rove cannot tell, it says only **Delivered**.
- A session keeps 200 notes. A new one then replaces the oldest sent note.

On a desktop, clicking a finished session in the web Inbox goes straight to its changes when it has work that is not merged and is not waiting for an answer. On a phone, tapping it opens the session, so you see the reply first; **Open for review** in the row's menu goes to the changes.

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
