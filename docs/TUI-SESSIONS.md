# Create and manage sessions

Create, search, rename, continue, or fork sessions from the TUI sidebar without leaving your terminal.

![The New session page in the TUI with folder picker, engine, model, effort controls, and prompt input](assets/sessions/tui-new-session.png)

## Creating a session

Press `n` in the sidebar, `ctrl+t` in the workspace pane, or `ctrl+a` `n` / `ctrl+a` `t` from any pane to open **New session**. Type your prompt and press `enter` to start with defaults, `tab` to move between fields (and complete paths), `ctrl+e` to cycle engines, and `ctrl+[` / `ctrl+]` to switch modes:

- **For Existing:** pick a saved workspace (or **+ Open folder…** to browse with `↑`/`↓`/`←`/`→`, or paste a path) and base branch. Choose **a new session worktree** for isolation, or **the workspace itself** to work in place.
- **For New Repo:** clone a Git URL into a parent folder and start a session.
- **Adopt Worktree:** import existing git worktrees without copying files or creating branches (`enter` toggle, `ctrl+a` select all).

## Managing sessions in the sidebar

Press `/` in the sidebar to fuzzy-search session titles, workspaces, branches, and live tab titles (`enter` open, `esc` cancel).

| Key | Action |
|---|---|
| `r` | Rename session |
| `b` | Pick or rename branch (managed worktrees only) |
| `v` | Cycle engine (applies next time the tab opens) |
| `o` | Open directory in your GUI editor |
| `shift+p` | Pin or unpin |
| `shift+m` | Reorder mode (`j`/`k` move within the current group) |
| `d` | Delete session (asks before removing dirty worktrees or child sessions) |

Context actions appear in the row right-click menu when relevant:

- **Run again:** re-runs a session's original prompt in a new worktree (shows the prompt to confirm).
- **Fix failing checks / Re-run failed checks:** pastes failing PR logs into the engine, or reruns failed GitHub Actions jobs via `gh run rerun --failed`.
- **Resolve conflicts / Abort paused merge or rebase:** when a git merge, rebase, cherry-pick, or revert stops on conflicts, sends the conflict list to the engine or confirms `git <op> --abort` (**abort discards conflict edits**).

## Messages waiting for a session

When messages are queued for a session, a line under its tabs says how many and what the next one waits for: the end of the turn, your answer, a usage limit, or the session starting again. Click it to read a message, edit it or take it back. A message Rove was cut off while sending is counted apart, as one to check: look in the session, then clear it.

It works the same for a session on another machine. If Rove can't reach that machine, the line says it can't read the queue.

## Continuing and forking a conversation

- `ctrl+a` `c` (**Continue**): pick an engine, model and effort to continue the conversation in a child session sharing the same directory. Same-engine continues fork natively on Claude, Codex, Pi, Droid, Qoder, and CodeBuddy; Copilot, Kimi, OMP, and cross-engine continues pass the transcript to a new session.
- `ctrl+a` `f` (**Fork**): opens the quick composer branching from the session's current branch (committed work only). It opens on the session's own model and effort; change either there. Set **Attempts** (1–5) to fan one prompt out into parallel siblings without leaving your current session.
