# The TUI

The terminal UI has three panes: **Tasks** (workspaces, sessions, and tabs), **Workspace** (active engine, shell, mod, or diff tab), and **Files** (optional side pane). Key tables live in [Keybindings](KEYBINDINGS.md); core concepts live in [Concepts](CONCEPTS.md).

## Workspace, focus, and mouse

Click any pane or row to focus it. Press `F4` to cycle focus, `ctrl+a` `h`/`l` to move left/right, `ctrl+q` to return to the sidebar, and `→` from the sidebar to enter the active engine tab.

- **Row menu:** right-click any session row for **New session** (child session in the same directory), **New shell**, **Copy** (ID, branch, or path), **More** (**New session from this branch**, **Rename branch**, **Change engine**, **Open in editor**, **Run again**, **Set status**), land, and delete.
- **Workspace menu:** right-click a workspace header for **New session**, **Field notes** (`↑`/`↓` browse, `d` retire), **Move to top / up / down**, and **Remove workspace**. Right-click **Scratch** for **New session (no folder)** or **New shell**.
- **Tab menu:** right-click a workspace tab for **Rename tab**, **Close tab**, **Copy tab address**, **Copy session ID**, and **Close other tabs**.
- **Sidebar width & fold:** drag the sidebar's right edge to resize (double-click to reset). Folded workspaces show their initial letter plus one numbered cell per tab (`ctrl+1`…`9`).
- **Files pane:** hidden by default. Toggle with `ctrl+a` `z` or the top-right **Files** button.

With no sessions yet, the workspace shows a welcome panel checking installed engines and sign-ins (same check as `rove doctor`).

## Status glyphs in the sidebar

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

### Whose turn is it

Rove groups sessions by derived attention state: **needs you** (permission prompt, quota wall, settled error, dead engine, failed delete), **ready to land** (PR open and approved), **needs review** (report filed or unseen turn), **working**, and quiet. Cycle the sidebar sort with `t` to **attention** (or run `rove api context --repo . --text`) to put what needs you first.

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

## Inbox

Press `ctrl+a` `i` to open the Inbox, or `F7` from anywhere to jump straight to the next pending item.

- **ATTENTION:** blocked items first (permission prompts, rate limits with auto-resume time, errors, dead engines, missing reports, failing routines), then finished turns, oldest first.
- **RECENT:** recently visited tabs for quick jumping.

Press `enter` to open and clear the item, `d` to clear without opening, or `D` to clear all ATTENTION rows. Visiting a tab clears its item automatically.

**Decisions:** sessions waiting on `rove api gate-raise` show as `decision needed` and clear only when answered (`enter` opens the choice/note dialog) or withdrawn (`d` / `rove api gate-withdraw`).

## Diff review

Press `d` on a file in **Files** to open its diff:

1. `j`/`k` move the cursor.
2. `v` starts or cancels a line range.
3. `c` adds a note; `x` deletes the note under the cursor.
4. `s` sends all unsent notes across every file in the session to the engine in one prompt.

Notes persist across restarts and stay anchored to the line numbers displayed when written. Press `r` to reload the diff after the engine edits the file.

## Files pane

- **All** lists tracked and unignored files (press `.` to hide/show dotfiles).
- **Changes** shows uncommitted changes against `HEAD`, switching automatically to branch-vs-base when the tree is clean. Press `b` to pick scope, `t` to toggle tree/flat view, and `[D]` (or `d` on a folder) for a read-only combined diff.
- Press `/` to search filenames and file contents (names only on remote machines).
- Press `enter` to open in your terminal editor, `d` for read-only diff, `a` to paste an `@path` mention into the engine, `o` to open media/PDFs in the system app, and `r` to refresh. Set `ROVE_FILETREE_WATCH=0` to disable live watching.

## Create a pull request with the active agent

Press `ctrl+a` `p`. **This submits a prompt to your active engine** asking it to review the diff, commit remaining changes, push, and run `gh pr create` (customizable via `.rove/pr-instructions.md`). Unavailable on the target base branch.

## Creating a task

Press `n` in the sidebar (or `ctrl+t` from any pane) to open **New session**. Type your prompt and press `enter` to start with defaults, `tab` to move between fields (and complete paths), `ctrl+e` to cycle engines, and `ctrl+[` / `ctrl+]` to switch modes:

- **For Existing:** pick a saved workspace (or **+ Open folder…** to browse with `↑`/`↓`/`←`/`→`, or paste a path) and base branch. Choose **a new task worktree** for isolation, or **the project itself** to work in place.
- **For New Repo:** clone a Git URL into a parent folder and start a session.
- **Adopt Worktree:** import existing git worktrees without copying files or creating branches (`enter` toggle, `ctrl+a` select all).

## Tabs and terminal splits

`ctrl+[` / `ctrl+]` switch tabs, `F2` renames, and `ctrl+w` closes the active split or tab (closing the last tab leaves an empty pane; press `enter` to reopen).

Press `ctrl+\` to split right, `ctrl+=` to split down (opens your login shell in the same worktree), and `F3` to cycle split focus.

Drag to select and copy at a plain shell prompt; inside mouse-aware apps (Claude Code, Codex, `vim`), hold `shift` while dragging to select. On Windows, `ctrl+c` copies an active Rove selection instead of interrupting.

## Worktree audit and cleanup

Press `x` in the sidebar to open the **Worktrees** page: lists all non-main worktrees across saved workspaces with dirty, remote, and PR state. Press `l` to land a branch or `d` to remove a worktree (**dirty deletion requires a second confirmation**). See [Managing worktrees](WORKTREES.md).

## Settings

Press `ctrl+a` `,` (or `s` in the sidebar). Use `j`/`k` and `h`/`l` to navigate, or type in the search box:

- **General:** light/dark themes ([Themes](themes.md)), language, transparency, split style, notifications, hints, editor, worktree location, scrollback, tab strip, and quota snapshots.
- **Engines:** detected binaries and login status (`space` enable/disable, `enter` edit launch command, `r` rename, `d` set default, `x` reset built-in or remove custom). Includes a row to install missing or outdated hooks.
- **Mods:** install/uninstall first-party mods, toggle registered mods live, and edit manifest settings.
- **Marketplace:** browse GitHub `rove-plugin` repos. Pressing `enter` previews every declared build command, hook, and action before asking to confirm.
- **Keybindings:** shows active prefix, loaded YAML overrides, and warnings (reloads live on save).
- **Feedback:** files a GitHub issue via `gh` (or prints a prefilled link). Use **Report a problem** in the command palette to draft one with an agent.
- **Dev:** **Reload settings**, **Reset** (clears state and session index after confirmation; keeps worktrees and engine history), and experimental switches.

## Continuing and forking a conversation

- `ctrl+a` `c` (**Continue**): pick an engine to continue the conversation in a child session sharing the same directory. Same-engine continues fork natively on Claude, Codex, and Pi; Copilot, Kimi, OMP, and cross-engine continues pass the transcript to a new session.
- `ctrl+a` `f` (**Fork**): opens the quick composer branching from the session's current branch (committed work only). Set **Attempts** (1–5) to fan one prompt out into parallel siblings without leaving your current session.

## Pages: `ctrl+a` `1` / `2` / `3`

Pages replace the workspace pane while keeping the sidebar visible (`esc` or `q` closes). **Kanban** (`1`) and **Issues** (`3`) appear once installed via `rove plugin install kanban` / `issues` or **Settings → Mods**.

### Kanban (`ctrl+a` `1`)

![The Kanban board: Backlog, In progress and Done for one project, with the card cursor on an in-progress story](assets/kanban.png)

Local [issue store](CONCEPTS.md#the-issue-store) per workspace (`tab` switches workspace) across four columns: **Backlog** (`open`), **In progress** (`doing` or linked to a session, with attention badges floated to the top), **Parked** (`hold`), and **Done** (`done`).

Press `n` to create a story, `d` to delete the story record (never deletes a linked session), or `enter` to open the detail drawer: edit title/description, change **STATUS** (`←`/`→`), inspect the last 12 engine events, or start a session linked to the card.

![The story detail drawer: editable title and description above the engine, workspace and after-start choices a session would launch with](assets/kanban-story.png)

![Filing a story from the board, then an agent moving its card into In progress](assets/kanban.gif)

<video controls playsInline preload="metadata" poster="assets/kanban.png" style={{ width: "100%" }}>
  <source src="assets/kanban.mp4" type="video/mp4" />
  Your browser cannot play this video. [Download the full-quality MP4](assets/kanban.mp4).
</video>

### Routines (`ctrl+a` `2`)

![The Routines page: three scheduled prompts with their repo, cron expression and next run, and the selected routine's prompt, precheck and run history below](assets/routines.png)

Manage scheduled and event-driven prompts (`n` create, `e` pause/resume, `s` run now, `d` delete, `enter` open latest run). See [Routines](ROUTINES.md).

### GitHub Issues (`ctrl+a` `3`)

Read-only GitHub issues via `gh` (`a` assigned to you, `tab` switch workspace, `r` refresh). Press `enter` to start a session with the issue body marked as untrusted input (or jump to its existing linked session). Nothing writes back to GitHub.

### Search

Press `ctrl+a` `/` to open the command palette: searches commands, session titles, and conversation text (2+ characters, local sessions only; excludes tool output).

### Mods

Enabled mods with open panes appear in the sidebar under their own name. Click to open (`↑`/`↓`/`tab` move, `enter` press or submit, `esc` leave). Actions sync live with the web client ([Plugin authoring](PLUGIN-AUTHORING.md#mods)).

## Updates and What's New

After upgrading, the first launch shows a **What's New** modal with release notes (`q`/`esc` dismisses; stored in `app.whatsNewSeenVersion` in `~/.config/rove/state.json`).

When a newer version is out, press `u` in the sidebar to open the **Update** page (`u` run self-update and exit, `r` open release page, `q`/`esc` close).

An amber **DAEMON OUT OF DATE** banner means the daemon is still running an older build. Press `ctrl+a` `r` to confirm restarting the daemon and relaunching the TUI (live engine tabs survive in the PTY host), or run `rove daemon restart` from a shell.

## Narrow terminals (phone SSH)

Below **70 columns** (configurable via `layout.narrowBelow`; `0` disables), the TUI switches to single-pane mode:

- Sidebar and workspace alternate (`‹ Tasks` or `ctrl+q` returns to the sidebar; `↩ Recent` jumps back to your last session).
- The Files pane is hidden, and the tab strip compresses to the active tab plus a `2/3` counter.

## Attachments: drag and drop, paste

Drop an image (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`) or `.pdf` onto an engine pane to paste its path (unsent), or into New session / Kanban drawers to attach an `images[N]: /path` line. `ctrl+v` attaches clipboard files or saves screenshots under `~/.rove/attachments/`. Multi-line text arrives via bracketed paste without premature submission.

## Quota in the task list's foot

For Claude Code and Codex, the sidebar footer shows the tightest quota window (green below 75%, yellow from 75%, red from 95%), refreshed roughly every 15 minutes. Full windows appear in **Settings → General**. When Claude hits a rate limit with a known reset time, Rove schedules an automatic resume once the window resets.
