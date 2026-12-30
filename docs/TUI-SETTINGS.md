# Settings, updates and quota

Configure themes, engines, mods, and keybindings inside the TUI, check for updates, and monitor live quota usage.

![TUI Settings open on General showing the grouped section rail, workspace appearance preview, and notification toggles](assets/sessions/tui-settings.png)

## Settings

Press `ctrl+a` `,` (or `s` in the sidebar). Use `j`/`k` and `h`/`l` to navigate, or type in the search box:

- **General:** light/dark themes ([Themes](themes.md)), language, transparency, split style, notifications, hints, editor, worktree location, scrollback, tab strip, and quota snapshots.
- **Engines:** detected binaries and login status (`space` enable/disable, `enter` edit launch command, `r` rename, `d` set default, `x` reset built-in or remove custom). Includes a row to install missing or outdated hooks.
- **Chat apps:** configure WeChat and Lark connectors.
- **Mods:** install/uninstall first-party mods, toggle registered mods live, and edit manifest settings.
- **Marketplace:** browse GitHub `rove-mod` repos. Pressing `enter` previews every declared build command, hook, and action before asking to confirm.
- **Keybindings:** shows active prefix, loaded YAML overrides, and warnings (reloads live on save).
- **Feedback:** files a GitHub issue via `gh` (or prints a prefilled link). Use **Report a problem** in the command palette to draft one with an agent.
- **Dev:** **Reset UI state** (clears state and session index after confirmation; keeps worktrees and engine history), **Restart backend**, **Reload settings**, and **Experimental** switches.

## Updates and What's New

After upgrading, the first launch shows a **What's New** modal with release notes (`q`/`esc` dismisses; stored in `app.whatsNewSeenVersion` in `~/.config/rove/state.json`).

When a newer version is out, press `u` in the sidebar to open the **Update** page (`u` run self-update and exit, `r` open release page, `q`/`esc` close).

An amber **OLDER WINDOW** banner means this window is older than the Rove that runs in the background. Restart the window or press `ctrl+a` `r` to catch up. The other way round nothing shows: a newer window moves the daemon to its own version ([details](CLI-DAEMON.md#two-versions-on-one-computer)).

## Quota in the sidebar footer

For Claude Code and Codex, the sidebar footer shows the tightest quota window (green below 75%, yellow from 75%, red from 95%), refreshed roughly every 15 minutes. Full windows appear in **Settings → General**. When Claude hits a rate limit with a known reset time, Rove schedules an automatic resume once the window resets.
