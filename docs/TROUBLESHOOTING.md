# Troubleshooting

Symptom, cause, and fix for common Rove issues. Start with `rove doctor` (or `rove doctor --report` to save a diagnostic bundle at `~/.rove/rove-doctor-report.txt`).

## `rove` exits with "no Bun was found" (or `env: bun: No such file or directory`)

Rove runs on [Bun](https://bun.sh) ≥ 1.3.11. First launch offers to install Bun unless running without a TTY, in CI (`CI=true`), or with `ROVE_NO_BUN_BOOTSTRAP=1`.

Install Bun:

```bash
curl -fsSL https://bun.sh/install | bash        # macOS / Linux / WSL
powershell -c "irm bun.sh/install.ps1 | iex"    # Windows
npm install -g bun                              # any platform
```

If Bun lives outside `PATH`, `$BUN_INSTALL/bin`, or `~/.bun/bin`, export `ROVE_BUN=/path/to/bun` in your shell profile. On older installs that print `env: bun: No such file or directory`, run `rove update`.

## `rove` exits with "this machine's Bun is too old"

Rove requires Bun ≥ 1.3.11 for PTY support. Upgrade Bun with your package manager:

```bash
bun upgrade                 # ~/.bun install
brew upgrade bun            # Homebrew
npm install -g bun@latest   # npm global
```

You can also point to a newer binary with `ROVE_BUN=/path/to/bun`. `ROVE_SKIP_BUN_CHECK=1` bypasses the check only to reach `rove doctor` or `rove update` (terminals will remain blank).

## Rove will not start, or the screen is garbled, on an Apple silicon Mac or 64-bit Intel Linux

On macOS arm64 and Linux x64, Rove uses a custom OpenTUI build for lower SSH bandwidth. Test with the stock library:

```bash
ROVE_STOCK_OPENTUI=1 rove
```

If that fixes it, file a bug with your terminal app and version.

## Windows opens Rove, but engine and terminal tabs never start

Windows requires three runtimes: **Bun ≥ 1.3.11** (CLI/TUI), **Node.js** (Windows PTY host), and **Git for Windows** with Git Bash (shell for engines and `rove update`; WSL `bash.exe` is not used).

Verify all three:

```powershell
rove doctor
where.exe node
where.exe git
```

Install missing runtimes. If `SHELL` points to an MSYS path like `/usr/bin/bash`, point it to a real Windows path such as `C:\Program Files\Git\bin\bash.exe`.

Remote-project `--password` auth is macOS-only; on Windows use `--key` or `ssh-agent`.

## Windows: `rove update` fails with `EBUSY` on `opentui.dll`

Windows cannot delete a DLL mapped by a running Rove process (`opentui.dll` or `conpty.node`), which can block npm updates.

Quit the TUI, stop the daemon, and retry (running engine sessions survive in the PTY host):

```powershell
rove daemon stop
rove update
```

## The Windows screen looks scrambled, and stays that way

Press `ctrl+a` `r` to force a full screen repaint after a terminal reflow or external output. No session or tab state is changed.

Rove starts opaque on Windows to avoid acrylic/wallpaper bleed. Enable transparency in **Settings → General** or set `transparentBackground: true` in `state.json` if wanted.

## Windows: `engineAlive` and `liveVendor` come back as `unknown`

Live engine detection on Windows requires **Windows PowerShell** (`powershell.exe`) and `node-pty`'s `conpty_console_list` addon. When either is unavailable, `rove api send` refuses with `ENGINE_PROBE_FAILED` rather than guessing.

Verify both and inspect the session:

```powershell
where.exe powershell
rove api inspect --task-id <id>
```

PowerShell startup takes ~0.5 s per probe, so sidebar badges on Windows may lag by ~1 second.

## The daemon, sidebar, or a terminal session looks wedged

Run read-only diagnostics first:

```bash
rove doctor
rove api inspect --task-id <task-id> --pretty
rove doctor --report    # writes ~/.rove/rove-doctor-report.txt
```

Check raw logs under `~/.rove/`:

| File | Contents |
|---|---|
| `~/.rove/daemon.log` | Daemon startup, RPC errors, deletion audit |
| `~/.rove/pty.log` | PTY host startup and session failures |
| `~/.rove/client.log` | Client reconnects and `[pane-crash]` render errors |

After upgrading, fix a stale daemon with `rove daemon restart` (or `ctrl+a` `r` on the **DAEMON OUT OF DATE** banner to restart and relaunch the TUI). Replace a stale or wedged PTY host with `rove reset` (**ends all live sessions**, keeps worktrees). `rove doctor --fix` walks safe fixes with per-fix confirmation and only prints destructive commands.

## Rove is spawning more processes than it should

Normal background polling runs `ps` every ~2 seconds (`engine.foregroundWalk`) and `git status` only when disconnected from the daemon. To profile unexpected spawns:

```bash
ROVE_SPAWN_PROFILE=/tmp/rove-spawns.log rove
```

After 30 seconds, summarize by call site:

```bash
jq -r .site /tmp/rove-spawns.log | sort | uniq -c | sort -rn
```

Include the counts (and `cwd` fields if one repo dominates) in a bug report. When unset, `ROVE_SPAWN_PROFILE` has no overhead.

## Processes keep running days after their task is gone

If an engine or PTY host is killed externally (`kill -9`, OOM, crash), child processes (dev servers, test runners, browsers) can reparent to init and keep running.

Check for orphans with `rove doctor`:

```bash
rove doctor
```

**Review the list before killing:** backgrounded dev servers or tunnels you started manually from a closed Rove tab look identical to leaked processes. Once verified, stop them with:

```bash
rove doctor --kill-orphans
```

On Linux with `hidepid=2` or restricted permissions, `rove doctor` reports `✗ could not read process environments` instead of pretending none exist.

## Who deleted my task?

Every deletion logs `requested` followed by `removed` or `failed` in `~/.rove/daemon.log`:

```bash
grep task-deletion-audit ~/.rove/daemon.log
```

The `requested` line shows the session, branch, flags, and caller:

- `by=<taskId>::<tabId>`: another Rove session ran `rove api delete`.
- `spawnedBy=<taskId>::<tabId>`: which session originally created the task.
- `client=<n>`: daemon connection ID (for TUI, web bridge, or external CLI).

Web and mobile deletions also log to `rove --web` stderr with the device name and IP:

```text
[rove-bridge] 2026-11-01T02:13:06.414Z task.delete taskId=01M6… device=phone-1 from=203.0.113.7
```

Revoke an unrecognized device with `rove --web --revoke-device <name>`.

- **`salvaged` line:** forced deletion saved uncommitted work to `refs/rove/salvage/<branch>-<stamp>` with exact restore commands ([Recovering work](WORKTREES.md#recovering-work-a-force-delete-destroyed)).
- **Leftover directory:** if git deregistered the worktree but could not unlink the directory, remove the logged path manually ([Worktrees](WORKTREES.md#when-git-removes-the-worktree-but-not-its-directory)).
- **`failed` line:** the session stays in `deletion.phase = "error"`; fix the logged error (e.g., verify with `git -C <path> rev-parse --is-inside-work-tree`) and delete again.

## What terminal output does Rove persist after a crash?

Two bounded recovery stores live under `~/.rove/`:

- **`pty-exits.json`:** newest 50 abnormal PTY or engine exits (last 40 plain-text lines each, shown as `sessionExits` in `rove api inspect`). Signals sent by Rove are logged in `daemon.log` as `[pty-signal]`; no `[pty-signal]` entry means an external signal (code `143` = `SIGTERM`).
- **`pty-sessions/`:** frozen metadata and scrollback rings for reboot/crash restore (deleted on tab close, session delete, or `rove reset`).

Both can contain visible terminal text. Protect `~/.rove/` like shell history and engine transcripts.

## Rove says the daemon serves a different home

A client refuses a daemon serving a different state home (commonly caused by inherited `ROVE_HOME_DIR` or `ROVE_DAEMON_SOCKET_PATH` overrides from a sandbox shell).

Check and clear inherited overrides, then restart:

```bash
env | grep -E '^ROVE_(HOME_DIR|DAEMON_SOCKET_PATH)='
rove daemon stop
unset ROVE_DAEMON_SOCKET_PATH ROVE_HOME_DIR
rove daemon restart
```

For an intentional second instance, export both `ROVE_HOME_DIR` and its full socket/pidfile overrides ([Runtime path overrides](CONFIGURATION.md#runtime-path-overrides)).

## Rove refuses to start a second daemon on one home

Only one daemon may serve a given state home. If `ROVE_DAEMON_SOCKET_PATH` points elsewhere while `ROVE_HOME_DIR` points to a home already served by a live daemon, Rove refuses to start to prevent split state.

Either stop the existing daemon or use a separate home:

```bash
rove daemon stop                       # from the existing daemon's environment
# or:
export ROVE_HOME_DIR=/path/to/other-home
```

## Claude or Codex activity badges do not update

Rove installs global activity hooks on launch (`~/.claude/settings.json` for Claude Code, `~/.codex/hooks.json` for Codex).

1. Relaunch Rove to reinstall hooks.
2. In Codex, open `/hooks` and approve the Rove hook command.
3. Compare hook and PTY state with `rove api inspect --task-id <id>`.

`rove hook …` is read-only, exits 0, and ignores sessions outside tracked worktrees. (`rove hook setup` is deprecated and runs cleanup only.)

## One task's badge never moves, and its title never auto-fills

If all other sessions update but one worktree with spaces, underscores, or non-ASCII characters in its path stays silent, you are running a pre-0.8.198 build whose Claude transcript path encoding did not match Claude's.

Verify and upgrade:

```bash
rove --version    # 0.8.198+ required
rove update
rove daemon restart
```

No transcripts are lost; the updated daemon picks up existing Claude logs automatically.

## `rove api send` refuses with NO_ENGINE_TAB or ENGINE_NOT_RUNNING

`send` refuses rather than spawning a duplicate session or pasting prompts into a bare shell:

- **`NO_ENGINE_TAB`:** no live engine tab was found. Inspect live tabs and target one explicitly, or start a new conversation:

```bash
rove api pty-list
rove api send --task-id <id> --tab tab-N --prompt "..."
rove api add --parent <id> --no-worktree --prompt "..."
```

- **`ENGINE_NOT_RUNNING`:** the engine exited into its fallback shell. Replace it in place with `rove api send --tab tab-N --replace` or start a new conversation with `add --no-worktree`.

## `rove api update --branch` fails, but the branch was renamed anyway

If `git branch -m` fails with `fatal: no branch named '<old>'` while the worktree is already on `<new>`, the rename succeeded earlier (for example on a retried or concurrent call) and only the session record was stale.

Verify and update Rove (0.8.198+ reconciles this automatically):

```bash
git -C <worktree> branch --show-current
rove api get-task --task-id <id>
rove update
```

## Two daemons, or engine tabs split across hosts, after an upgrade

An outdated global binary (`npm`, Homebrew, or Bun) can start a second daemon or PTY host beside your current install.

```bash
rove --version        # verify every PATH entry matches
rove doctor           # check CLI vs daemon versions
rove daemon restart
```

Remove or update any stale `rove` binary on your `PATH`.

## A plugin installs cleanly, but Rove never loads it

If `rove plugin list` shows a plugin enabled but the TUI ignores it, restart the daemon so it re-reads `plugins.json` (fixed in 0.8.198+):

```bash
rove daemon restart
rove plugin list
```

## Copy from the embedded terminal doesn't reach my clipboard (especially over SSH)

Rove captures drag-selection and copies via both the local clipboard tool (`pbcopy`/`wl-copy`/`xclip`/`xsel`) and **OSC52**. Over SSH, only OSC52 reaches your local machine, so your local terminal must allow OSC52 clipboard writes:

| Local terminal | OSC52 setting |
|---|---|
| iTerm2 | Settings → General → Selection → *"Applications in terminal may access clipboard"* |
| Ghostty | Allowed by default (`clipboard-write = allow`) |
| kitty / WezTerm | Allowed or prompt (configurable) |
| Terminal.app (macOS) | Unsupported; use another terminal or bypass below |

Inside remote `tmux`, enable forwarding in `~/.tmux.conf`:

```tmux
set -g set-clipboard on
```

**Bypass anywhere:** hold **Option** (macOS) or **Shift** (Linux) while dragging to use your terminal's native selection.

## Right-click opens my terminal's menu instead of Rove's

Some terminal emulators (such as iTerm2) intercept right-click before apps receive mouse events:

- **iTerm2:** Settings → **Pointer** → enable *"Ctrl-click reported to apps, does not open menu"*, then use **Ctrl+left-click** for Rove's menu (or rebind right-click under *Mouse Button Actions*).
- **Keyboard fallback (every terminal):** use direct row shortcuts (`r` rename, `d` delete, etc.; see [Keybindings](KEYBINDINGS.md)).

## Holding ctrl does not open the direct-shortcut guide

Hold-to-reveal requires kitty keyboard protocol modifier events (supported in iTerm2 3.5+, kitty, Ghostty, and WezTerm; unsupported in Terminal.app, xterm.js, and inside `tmux`).

Run `rove doctor` to check terminal support. All regular shortcuts keep working even when hold-to-reveal is unavailable.

## Mouse wheel in the embedded terminal

Wheel routing follows three rules (TUI and web):

1. Fullscreen app with mouse tracking (`vim`, `less --mouse`, Claude transcript) → forwarded to the app.
2. Fullscreen app without mouse tracking → sends 3 arrow keys per tick.
3. Normal screen → scrolls Rove's scrollback (same as `ctrl+pgup` / `ctrl+pgdn`). Hold `shift` to forward the wheel to an inline mouse-tracking app (such as `fzf`).

If scrolling does nothing in a fullscreen app, check the app's own mouse setting (e.g. `:set mouse=a`). If a fullscreen app lost wheel support after reopening a tab on an old PTY host (pre-0.9.238), run `rove reset` once sessions finish.

## Memory stays high after upgrading from a pre-0.8 build

Pre-0.8 Rove used `tmux -L rove` sessions that survive upgrades. Check with `rove doctor` (look for `legacy tmux:`) and stop them cleanly:

```bash
rove reset
```

`rove reset` terminates legacy process groups cleanly without touching worktrees or the session index (add `--hard` only to wipe session and UI state).

## Next steps inside Rove

Error toasts, inline failures, and the welcome pane suggest exact fixes (such as `rove doctor` or login commands) without executing anything automatically. `rove doctor --fix` asks before running safe fixes and never executes destructive commands.
