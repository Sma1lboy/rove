# Review in the TUI

Review diffs and queue line notes for your active agent directly from the TUI.

![Rove TUI showing a file diff beside the Files Changes list with review note shortcuts along the bottom](assets/clients/review-tui.png)

## Diff review

Press `d` on a file in **Files** to open its diff:

1. `j`/`k` move the cursor.
2. `v` starts or cancels a line range.
3. `c` adds a note; `x` deletes the note under the cursor.
4. `s` sends all unsent notes across every file in the session to the engine in one prompt.

Notes persist across restarts and stay anchored to the line numbers displayed when written. Press `r` to reload the diff after the engine edits the file.
