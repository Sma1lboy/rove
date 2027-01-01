# Configuration

Change most settings from the Settings dialog (`ctrl+a` `,`). Use this page when you want to edit `~/.config/rove/state.json` directly or check a key's default.

![The Settings dialog on the General section showing language, keyboard hints, tab strip, worktree location, and default shell options](assets/reference/settings-general.png)

```bash
rove config          # open state.json in your editor
rove config --path   # print the path to state.json
```

## Where things live

| Path | Purpose | Edited by |
|---|---|---|
| `~/.config/rove/state.json` | Flat JSON preferences | Rove or you |
| `~/.rove/secrets.json` | Stored API keys (never printed) | Settings → Engines → Claude bots |
| `~/.rove/themes/` | User themes and [theme packages](./THEME-PACKAGES.md) | `rove theme add` or you |
| `~/.rove/profiles/<vendor>/<name>/` | Isolated per-profile engine config directories ([Engine profiles](./ENGINES-PROFILES.md)) | Rove |
| `~/.rove/attachments/` | Prompt and transcript attachments | Rove |
| `~/.rove/sending/` | Temporary copies of large recordings being saved from another machine; removed by themselves | Rove |
| `~/.rove/settings/keybindings.yaml` | Keybinding overrides | You or Settings → Keybindings |
| `<repo>/.rove/init.sh` | Per-workspace worktree setup script | Committed in repo |
| `<repo>/.rove/init-prompt.md` | Per-workspace initial prompt | Committed in repo |
| `<repo>/.rove/teardown.sh` | Cleanup before worktree removal | Committed in repo |
| `<repo>/.rove/pr-instructions.md` | Prompt template for **Ask the engine for a PR** in the iPhone app | Committed in repo |
| `<repo>/.rove/clone-dirs` | Ignored dirs cloned into worktrees | Committed in repo |
| `<repo>/.rove/branch-prefix` | Prefix for derived branch names | Committed in repo |

Set `ROVE_HOME_DIR` to move the base directory under these paths. See [CLI → Where state lives](./CLI.md#where-state-lives).

### What an agent may edit

Ask a coding agent to edit themes or keybindings in plain language. Rove reloads both without a restart and ignores bad entries with a warning.

| File | Format | Verification |
|---|---|---|
| `~/.rove/themes/<name>.json` | [Themes](./themes.md#json-shape) | `rove theme list`, `rove theme use <name>` |
| `~/.rove/settings/keybindings.yaml` | [Keybindings](./KEYBINDINGS-CUSTOM.md) | Settings → Keybindings lists overrides and warnings |

In the web and desktop apps, **Make one with an agent** (Appearance) and **Change them with an agent** (Keybindings) open an Ungrouped session pre-briefed on the format. Edit `state.json` yourself or through Settings rather than through an agent.

### Runtime path overrides

**Set all four variables together with `ROVE_HOME_DIR`.** Changing only `ROVE_HOME_DIR` leaves a second Rove talking to your main daemon or PTY host.

A Rove with its own `ROVE_HOME_DIR` does not touch your engines' folders by itself. To set an engine up from there, open it in Settings → Engines.

| Variable | Moves |
|---|---|
| `ROVE_DAEMON_SOCKET_PATH` | Daemon socket |
| `ROVE_DAEMON_PID_PATH` | Daemon pidfile |
| `ROVE_PTY_SOCKET_PATH` | PTY host socket (named pipe on Windows) |
| `ROVE_PTY_PID_PATH` | PTY host pidfile |

```bash
env ROVE_HOME_DIR=/tmp/scratch-home \
    ROVE_DAEMON_SOCKET_PATH=/tmp/scratch-home/daemon.sock \
    ROVE_DAEMON_PID_PATH=/tmp/scratch-home/daemon.pid \
    ROVE_PTY_SOCKET_PATH=/tmp/scratch-home/pty.sock \
    ROVE_PTY_PID_PATH=/tmp/scratch-home/pty.pid \
    rove daemon restart
```

See [Troubleshooting](TROUBLESHOOTING-DAEMON.md#rove-says-the-daemon-serves-a-different-home) if two instances collide.

## Editing settings

Saved edits to `state.json` apply live across running windows without a restart. Per-window layout (rail fold, width, Files pane) stays independent per window, and a few startup-only settings still need a restart.

To force an immediate reload in the TUI, open **Settings → Dev → Reload settings**. Rove ignores unknown keys, falls back to defaults on invalid values, and backs up invalid JSON to `state.json.corrupt-<timestamp>` instead of overwriting it.

## Themes

Rove bundles five themes (`claude`, `conductor`, `flexoki`, `skylight`, `tokyonight`) with eleven more hosted at [rove.run/themes](https://rove.run/themes). Pick light and dark themes in **Settings → Appearance** or switch from the CLI:

```bash
rove theme list
rove theme add https://rove.run/themes/gruvbox.json --use
rove theme use claude
rove theme remove gruvbox
```

All running TUI and web windows redraw live without a reload. See [Themes](./themes.md).

## Keybindings

Edit `~/.rove/settings/keybindings.yaml` (or record bindings in **Settings → Keybindings**). Changes reload live with warnings shown in Settings. Direct overrides replace a binding's chord list (`null` or `[]` unbinds it); platform blocks (`darwin:`, etc.) override per chord; `mods:` binds chords to mod actions and panes. Full reference: [Keybindings](./KEYBINDINGS.md).

## In this section

- [Settings reference](CONFIGURATION-REFERENCE.md)
- [Notifications and sound](CONFIGURATION-NOTIFICATIONS.md)
- [Custom engines, Claude plugin and per-repo init](CONFIGURATION-INTEGRATIONS.md)
