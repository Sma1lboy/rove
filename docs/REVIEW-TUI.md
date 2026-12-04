# Review in the TUI

## Diff review

Press `d` on a file in **Files** to open its diff:

1. `j`/`k` move the cursor.
2. `v` starts or cancels a line range.
3. `c` adds a note; `x` deletes the note under the cursor.
4. `s` sends all unsent notes across every file in the session to the engine in one prompt.

Notes persist across restarts and stay anchored to the line numbers displayed when written. Press `r` to reload the diff after the engine edits the file.

## Create a pull request with the active agent

Press `ctrl+a` `p`. **This submits a prompt to your active engine** asking it to review the diff, commit remaining changes, push, and run `gh pr create` (customizable via `.rove/pr-instructions.md`). Unavailable on the target base branch.
