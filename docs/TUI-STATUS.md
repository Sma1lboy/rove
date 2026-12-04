# Status glyphs

Session rows show worktree status:

| Mark | Meaning |
|---|---|
| `▴` | Pinned session |
| `+N` / `−N` | Changed and deleted files in the worktree |
| `↑N` / `↓N` | Commits ahead of or behind the base branch |

Tab rows show live engine state (drawn as a 3×3 dot grid in the default glyph preset, or a single symbol in other presets; remote sessions add a cloud mark):

| Glyph | Meaning |
|---|---|
| spinner | Engine working (or worktree creating/deleting) |
| `!` | Needs you: permission prompt, rate limit, error, dead engine, or failed delete |
| `●` | Unseen finished turn (clears the moment you open that tab) |
| `○` | Idle, already seen, shell tab, or engine without activity tracking |

`⚠ <name>` flags a live hosted process recovered outside the saved tab list. Press `F1` and type `/` to search the live glyph legend.

## Whose turn is it

Rove groups sessions by derived attention state: **needs you** (permission prompt, quota wall, settled error, dead engine, failed delete), **ready to land** (PR open and approved), **needs review** (report filed or unseen turn), **working**, and quiet. Cycle the sidebar sort with `t` to **attention** (or run `rove api context --repo . --text`) to put what needs you first.
