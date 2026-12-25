# Status glyphs

Sidebar marks show worktree changes and live engine activity at a glance.

![The F1 help modal scrolled to the live marks legend for session rows, tab strips, and the Inbox](assets/sessions/tui-status.png)

Session rows show worktree status:

| Mark | Meaning |
|---|---|
| `▴` | Pinned session |
| `+N` / `−N` | Changed and deleted files in the worktree |
| `↑N` / `↓N` | Commits ahead of or behind the base branch |

By default each session row takes two lines, with a blank line between sessions. The second line reads `engine · activity · age`, for example `Claude · working · 12s`: the engine that runs the session, what it is doing now (`working`, `needs you`, `paused`, `error`, `turn done`, `idle`), and how long ago that last changed. Settings → General → Sidebar switches back to one line per session.

Tab rows show live engine state (drawn as one braille cell in the default glyph preset: two dots circling while working, all six blinking when it needs you, `⠭` on error, `⠞` for a finished turn, and nothing when idle; other presets draw a single symbol; remote sessions add a cloud mark). The row under the mouse, the cursor row and the open session get a filled background:

| Glyph | Meaning |
|---|---|
| spinner | Engine working (or worktree creating/deleting) |
| `!` | Needs you: permission prompt, rate limit, error, dead engine, or failed delete |
| `●` | Unseen finished turn (clears the moment you open that tab) |
| `○` | Idle, already seen, shell tab, or engine without activity tracking |

`⚠ <name>` flags a live hosted process recovered outside the saved tab list. Press `F1` and type `/` to search the live glyph legend.

## Context in the footer

The footer shows how full the open session's context window is, for example `ctx 62% 124k/200k`: the percent, then tokens used out of the window. A trailing `~` marks an estimate. Set [`usage.show`](CONFIGURATION-REFERENCE.md) to `left` to show what remains instead. Narrow terminals show only the percent.

## Whose turn is it

Rove groups sessions by derived attention state: **needs you** (permission prompt, quota wall, settled error, dead engine, failed delete), **ready to land** (PR open and approved), **needs review** (report filed or unseen turn), **working**, and quiet. Cycle the sidebar sort with `t` to **attention** (or run `rove api context --repo . --text`) to put what needs you first.
