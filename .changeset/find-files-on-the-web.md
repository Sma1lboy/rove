---
"@sma1lboy/rove": patch
---

[web] The Files view now finds files and searches their text. The box at the top searches as you type, with match case, whole word, regex and a choice of folder, and a result opens the file at its line. `ctrl+a` `g` (`cmd+p` in Rove Desktop on macOS), or the button beside the box, opens a file by name: files you opened last and files the session changed come first, `src/db.ts:42` goes to line 42, and `~/` or `/` reaches files outside the session. File links in chat now open files outside every session too, and go to the line they name. `rove api worktree-search` does the same search from a shell, and `worktree-files` and `worktree-search` take `--dir`.
