# Files pane and attachments

Browse repository files, inspect working-tree or branch diffs, and attach images or PDFs directly from the TUI.

![The Files pane showing modified files under Changes alongside a syntax-highlighted read-only diff](assets/sessions/tui-files.png)

## Files pane

- **All** lists tracked and unignored files (press `.` to hide/show dotfiles).
- **Changes** shows uncommitted changes against `HEAD`, switching automatically to branch-vs-base when the tree is clean. Press `b` to pick scope, `t` to toggle tree/flat view, and `[D]` (or `d` on a folder) for a read-only combined diff.
- Press `/` to search filenames and file contents (names only on remote machines).
- Press `enter` to open in your terminal editor, `d` for read-only diff, `a` to paste an `@path` mention into the engine, `o` to open media/PDFs in the system app, and `r` to refresh. Set `ROVE_FILETREE_WATCH=0` to disable live watching.

## Attachments: drag and drop, paste

Drop an image (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`) or `.pdf` onto an engine pane to paste its path (unsent), or into New session / Kanban drawers to attach an `images[N]: /path` or `pdf[N]: /path` line. `ctrl+v` attaches clipboard files or saves screenshots under `~/.rove/attachments/`. Multi-line text arrives via bracketed paste without premature submission.
