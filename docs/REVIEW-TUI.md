# Review in the TUI

Review diffs, queue line notes, and ask your active agent to open a pull request directly from the TUI.

![Rove TUI showing a file diff beside the Files Changes list with review note shortcuts along the bottom](assets/clients/review-tui.png)

## Diff review

Press `d` on a file in **Files** to open its diff:

1. `j`/`k` move the cursor.
2. `v` starts or cancels a line range.
3. `c` adds a note; `x` deletes the note under the cursor.
4. `s` sends all unsent notes across every file in the session to the engine in one prompt.

Notes persist across restarts and stay anchored to the line numbers displayed when written. Press `r` to reload the diff after the engine edits the file.

## Create a pull request with the active agent

Press `ctrl+a` `p`. **This submits a prompt to your active engine** asking it to review the diff, commit remaining changes, push, and run `gh pr create` (customizable via `.rove/pr-instructions.md`). Unavailable on the target base branch.
