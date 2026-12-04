# Desktop app

Rove Desktop runs the [web client](WEB.md) in its own window over your installed Rove CLI and daemon. Sessions started here appear in the TUI and mobile apps right away.

Compared to a browser tab, the app gives you a dedicated window with no URL bar, native notifications, isolated clipboard focus, and terminals that stay alive when backgrounded. It does not bundle Rove itself; upgrading Rove upgrades the backend.

## Download

| Platform | Installer |
|---|---|
| macOS (Apple silicon) | [Rove-mac-arm64.dmg](https://github.com/Sma1lboy/rove/releases/download/desktop/Rove-mac-arm64.dmg) |
| macOS (Intel) | [Rove-mac-x64.dmg](https://github.com/Sma1lboy/rove/releases/download/desktop/Rove-mac-x64.dmg) |
| Windows | [Rove-win-x64.exe](https://github.com/Sma1lboy/rove/releases/download/desktop/Rove-win-x64.exe) |
| Linux | [Rove-linux-x86_64.AppImage](https://github.com/Sma1lboy/rove/releases/download/desktop/Rove-linux-x86_64.AppImage) |

macOS builds are signed and notarized. The Windows installer is unsigned, so SmartScreen prompts once (**More info › Run anyway**).

## First launch

If Rove is not installed, the app shows an **Install Rove** button that runs the official installer (`curl -fsSL https://rove.run/install.sh | sh`, or `npm install -g bun @sma1lboy/rove` on Windows) and opens Rove when done. Use **choose the rove program…** if `rove` lives in a custom path.

With no sessions yet, an onboarding checklist lets you set up an engine, sign in, and pick a workspace in place.

## Updates

Rove and the desktop shell update separately:

- **Rove CLI and daemon:** use the **Update** page in the app to install the new package and restart the daemon and bridge.
- **Desktop app:** checks the `desktop` GitHub release on launch and every six hours, or on demand via **Check for Updates…** (**Rove** menu on macOS, **Help** elsewhere). Download and install over the old app; running sessions stay alive in the daemon.

## Shortcuts

The desktop app uses the [web keybindings](KEYBINDINGS.md), with one macOS change: single-press `ctrl+<key>` chords become `cmd+<key>`, so `cmd+w` closes a tab or split instead of the window ([macOS desktop shortcuts](KEYBINDINGS.md#rove-desktop-on-macos)).

The menu bar lists Rove actions with their live bindings (**Settings…** `⌘,`, **New Session** `⌘N`, **Close Tab**, **Search Commands…**, **Find Session…**, splits, **Inbox**, **Routines**, tab switches, and **Keyboard Shortcuts**). On macOS, right-click the Dock icon for **New Session**.

Folders work the way they do in other desktop apps. **Open folder…** in New session opens the system's folder panel. Dropping a folder on the window, or on the Dock icon on macOS, opens New session in that folder.

- **macOS:** `cmd+plus`, `cmd+-` and `cmd+0` zoom; `cmd+shift+w` or the red button closes the window and keeps the app and bridge in the Dock; `cmd+q` quits the app and stops its bridge.
- **Windows and Linux:** standard platform shortcuts (including `ctrl+±` for zoom); closing the last window quits the app.

In both cases, the shared daemon keeps running.

## Side-panel browser

Inside the desktop app, the side-panel **Browser** uses a native Chromium view instead of an iframe:

- Sites that block iframes render normally, with real Back/Forward history and persistent logins across restarts.
- Page markup captures the browser view directly with no screen-share prompt.
- Local agents can drive and hand off live tabs with `rove api web` (override the local socket path with `ROVE_DESKTOP_BROWSER_SOCKET_PATH`).

See [Side-panel browser and previews](BROWSER.md) for the full workflow.

## Logs and diagnostics

- **Help › Show log file** opens `desktop.log` (`~/Library/Logs/Rove/` on macOS; the app user-data folder on Linux and Windows; rolls at 5 MB). It logs startup, bridge lifecycle, helper crashes, and per-minute memory usage, and never logs pairing tokens.
- **Help › Export diagnostics…** saves a single file with app/OS/GPU versions, renderer errors, and `desktop.log` for bug reports.

## Finding Rove and environment variables

On launch, the app searches for `rove` in this order: the path set in **Rove › Set Rove program…**, `ROVE_DESKTOP_BIN`, `PATH`, common install directories (Homebrew, `~/.bun/bin`, `~/.local/bin`, nvm, Volta, asdf; `%APPDATA%\npm` on Windows), and `zsh -lc 'command -v rove'`.

| Variable | Effect |
|---|---|
| `ROVE_DESKTOP_BIN` | Override the `rove` binary path |
| `ROVE_DESKTOP_URL` | Load an existing bridge URL instead of starting one |
| `ROVE_DESKTOP_SMOKE` | Render to a PNG path, print summary, and quit |
| `ROVE_DESKTOP_INSTALL_CMD` | Override the first-launch installer command |
| `ROVE_DESKTOP_BROWSER_SOCKET_PATH` | Override the local browser IPC socket path |

Example connecting to an existing bridge:

```sh
ROVE_DESKTOP_URL=http://127.0.0.1:7890/#token=… bun run start
```

## Build from source

Run `bun install` at the repository root first, then:

```sh
cd packages/rove-desktop
bun run build      # bundle the main process
bun run start      # build and launch
bun run dist       # macOS .app + dmg under release/
bun run dist:linux # Linux AppImage
bun run dist:win   # Windows NSIS installer
```

Self-packaged macOS builds are ad-hoc signed. If macOS quarantines one, right-click and choose **Open**, or run:

```sh
xattr -d com.apple.quarantine /Applications/Rove.app
```

### Native terminal preview on macOS

On macOS 14+ with Xcode 26 and Swift 6.2+, preview the WebKit + libghostty shell from a checkout:

```sh
bun run build
bun --filter @sma1lboy/rove-desktop native:preview
```

Set `ROVE_DESKTOP_URL` to attach to an existing local bridge. Packaged downloads remain Electron builds.

## See also

- [Web client](WEB.md)
- [Side-panel browser and previews](BROWSER.md)
- [Keybindings](KEYBINDINGS.md#rove-desktop-on-macos)
