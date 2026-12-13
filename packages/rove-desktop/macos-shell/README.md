# Rove Native (trial)

A macOS-only shell for Rove Desktop written in Swift with the system WKWebView instead of Electron. It is a local
trial on the `feat/desktop-native-shell` branch and does not ship. The decision it feeds is in the research report
(PRs 1–4 of its plan).

It installs as `/Applications/Rove Native.app` with bundle id `run.rove.desktop.native`, so it runs next to
`/Applications/Rove.app` with its own window position, web storage, log and macOS permissions.

```sh
bash packages/rove-desktop/scripts/build-native-mac.sh            # release/native/Rove Native.app
bash packages/rove-desktop/scripts/build-native-mac.sh --install  # also copy to /Applications
```

The script signs with the first `Developer ID Application` identity in the keychain (ad hoc when there is none, or
when `ROVE_SIGN_IDENTITY=-`). A stable identity matters: macOS keys Screen Recording, Accessibility and notification
grants to the signature, and an ad hoc build loses them on every rebuild.

## What it does

The shell starts `rove --web` like the Electron app (same `rove` lookup, restart with backoff, setup page when
`rove` is missing) and loads rove-web in one window. rove-web is unchanged: an injected script provides the same
`window.roveDesktop` that `preload.ts` exposes, for the parts that need no Chromium:

- `menu`, `folders` (picker, Dock drop, folder drag with real paths), `computers`, `snapshot`
- `Notification` and service-worker `showNotification` go to the macOS notification center
- `navigator.clipboard` reads and writes go through NSPasteboard, so terminal paste gets no WebKit "Paste" bubble
- the 34px strip at the top drags the window, as `-webkit-app-region` does in Electron

`browser` (the sidebar browser) and `terminal` (native Ghostty) are left out of `window.roveDesktop`, so rove-web
falls back to what it does in a plain browser: the iframe/proxy browser panel and the wasm Ghostty terminal.

Logs: `~/Library/Logs/Rove Native/desktop.log`. State: `~/Library/Application Support/Rove Native/`.

## Not in this shell

Sidebar browser automation (`rove api web`), cookie import, native Ghostty, update checks (Help → Check for Updates
says how to rebuild) and the memory log. These are PRs 5–9 of the report.
