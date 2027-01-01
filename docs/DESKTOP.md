# Desktop app

Rove Desktop runs the [web client](WEB.md) in its own window over your installed Rove CLI and daemon. Sessions started here appear in the TUI and mobile apps right away.

![Rove Desktop runs the web UI and native Chromium browser over your installed Rove CLI and shared daemon, keeping the same sessions live in the TUI and mobile apps](assets/clients/desktop-architecture.svg)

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

If Rove is not installed, the app shows an **Install Rove** button that runs the official installer (`curl -fsSL https://rove.run/install.sh | sh`, or `npm install -g bun @sma1lboy/rove` on Windows) and opens Rove when done. Use **Already installed? Choose where it is…** if `rove` lives in a custom path.

With no sessions yet, the first page gets you one coding agent. Pick one from the row of icons (**More** lists the rest and ends with **Custom…** for [your own command](ENGINES-CUSTOM.md)), then click **Install Claude Code**: the page shows what the installer prints and how long it has run, then **Sign in to Claude Code** opens the sign-in. While it installs you can write the first thing you want the agent to do; it is waiting in the new session's message box when the agent is ready, and nothing is sent until you press Send. A computer without git gets it on the same page; on a Mac, Apple opens a window and you press Install in it. An agent that is already signed in shows **Start your first session** instead ([no agent yet?](ENGINES.md#if-you-have-no-agent-yet)).

After the sign-in Rove opens a new session: choose a folder ([Start a session](WEB-NEW-SESSION.md)). After that you can [make a bot](BOTS.md).

## Other computers

Click the computer name beside `[ rove ]` to pair another computer with a code and to open one you paired before. The window then shows that computer through the relay, and **This computer** in the same list brings it back. While another computer is shown, the parts that belong to this machine are off: the native browser panel, the native terminal and the system folder picker. The window can load only this computer's own page and the relay of the computer you opened; every other link goes to your browser.

## Updates

Rove and the desktop shell update separately:

- **Rove CLI and daemon:** use the **Update** page in the app to install the new package and restart the daemon and bridge.
- **Desktop app:** checks the `desktop` GitHub release on launch and every six hours, or on demand via **Check for Updates…** (**Rove** menu on macOS, **Help** elsewhere). Download and install over the old app; running sessions stay alive in the daemon.

On macOS, sessions also keep running when you move or delete the app and then quit it. This needs a Rove newer than 0.9.357. On macOS 27, sessions that were already open when you updated Rove still end in that case.

## If the window crashes

When the page in the window crashes, Rove Desktop reloads it by itself. Your sessions keep running, and unsaved text in an open file usually comes back, except the last two seconds or so of typing. In a very large file it may not. If it crashes again within a minute, a message with a **Reload** button shows instead. Each crash is in the [desktop log](DESKTOP-DIAGNOSTICS.md).

## Native Ghostty terminal (macOS)

On macOS, Rove Desktop includes an opt-in native `libghostty` terminal renderer (off by default). Turn it on under **Settings → General → Terminal → Native Ghostty terminal** (or set `ROVE_DESKTOP_GHOSTTY=1` when launching from source):

- Renders with Metal into an `IOSurface` composited inside Chromium via `sharedTexture`, so floating overlays, selection quotes, dictation controls, and modals stay above the terminal.
- Connects local live sessions directly to `pty-host` with separate control (keystroke/resize) and per-pane stream sockets, falling back to the bridge WebSocket for remote or restored sessions.
- Windows, Linux, and browser tabs continue to use the standard web terminal.

## Side-panel browser

Inside the desktop app, the side-panel **Browser** uses a native Chromium view instead of an iframe:

- Sites that block iframes render normally, with real Back/Forward history and persistent logins across restarts.
- Import existing logins from Chrome, Arc, Brave, Edge, Firefox, Zen, or Safari under **Settings → Browser** (or from the Browser toolbar and blank tab), and clear saved cookies there any time.
- Page markup captures the browser view directly with no screen-share prompt.
- Local agents can drive and hand off live tabs with `rove api web` (override the local socket path with `ROVE_DESKTOP_BROWSER_SOCKET_PATH`).

See [Side-panel browser and previews](BROWSER.md) for the full workflow.

## SnapShot (macOS)

Capture any window on your Mac and drop it into the session you used last. Off by default.

1. Turn on **Settings → General → SnapShot → Capture with a shortcut**.
2. Allow **Screen Recording** for Rove (the row there opens the right System Settings page), then quit and reopen Rove.
3. Switch to any window and press both Shift keys together.

Rove saves a screenshot of that window, and with **Include app text** a `snapshot-<app>.md` file with the app name, window title and the text and controls it can read through Accessibility. It pastes both paths into the session's prompt, unsent, and comes to the front. With no session open, it copies the screenshot to the clipboard instead.

- **Shortcut:** both Shift keys by default; Control, Option or Command pairs in Settings.
- **App text** needs Accessibility too. Password fields and password managers are never read, and an app that answers slowly gets a screenshot only after 3 seconds.
- **Play a sound** turns the capture sound off.

## In this section

- [Desktop shortcuts](DESKTOP-SHORTCUTS.md)
- [Logs and environment](DESKTOP-DIAGNOSTICS.md)
- [Build the desktop app from source](DESKTOP-BUILD.md)

## See also

- [Web client](WEB.md)
- [Side-panel browser and previews](BROWSER.md)
- [Keybindings](KEYBINDINGS-DESKTOP.md)
