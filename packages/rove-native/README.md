# rove-native

A Go + MyGo trial of a native Rove desktop client (GPU-drawn, no Electron,
WebView or React) on the `rove --web` bridge protocol.

## Build and test

```sh
cd packages/rove-native
gofmt -l .
go vet ./...
go test -p 4 ./...
CGO_ENABLED=0 go build -o /tmp/rove-native .
```

Go 1.27+, MyGo v1.0.0-beta.16, no cgo.

## Connect to a sandbox bridge

Start a throwaway sandbox bridge from the repo (never `~/.rove` or port 7890):

```sh
cd packages/rove
bun run setup                                   # once, from the repo root
bun run scripts/dev-sandbox.ts --name native-mygo run --web --no-qr --port 47812
```

Run the native app against it:

```sh
ROVE_NATIVE_URL=http://127.0.0.1:47812 /tmp/rove-native
```

Environment variables:

- `ROVE_NATIVE_URL` — bridge base URL (`http://host:port`, `ws://...`).
  A `?token=` or `#token=` in the URL is accepted and stripped; default
  `http://127.0.0.1:7878`.
- `ROVE_NATIVE_TOKEN` — bearer token; wins over a token in the URL.
- `ROVE_NATIVE_LOCALE` — `zh` (default) or `en`.
- `ROVE_NATIVE_NO_FOCUS=1` — open without taking window focus.
- `MYGO_AUTOMATION=/tmp/rove-native.sock` — enables the MyGo automation
  plugin for driving and inspecting the window (`mygo-automation` CLI).

Reset the sandbox when done:

```sh
cd packages/rove && bun run scripts/dev-sandbox.ts --name native-mygo reset
```

## What works

- Bridge WebSocket at `/ws`, auth by `rove.bearer.<token>` subprotocol (or
  loopback open mode), `hello`, request/reply, push events, reconnect with
  backoff (500 ms to 15 s), `4401` stops reconnecting.
- Shared state on the UI thread: sessions (`tasks.subscribe`), selected
  session, connection status, prefs (`prefs.get`) and theme palettes.
- Rove theme colors for light and dark (`claude`, etc.) in MyGo controls,
  Markdown and rove-only slots; switching `themeMode` in the bridge updates
  the open window.
- i18n: `T("ns.key")`, Chinese default, English via `ROVE_NATIVE_LOCALE=en`.
- Sidebar: sessions grouped by project, status dot, collapsed groups,
  virtualized list (1500 sessions mount a few dozen rows).
- Chat: Markdown replies via `ui/markdown.Stream`, code blocks, one-line
  tool call placeholders, user bubbles, streaming tail updates in place,
  optimistic send reconciled with transcript pushes, older pages on demand,
  virtualized thread that follows the end only while the reader is at the
  bottom, Chinese input methods (Enter commits composition, does not send).
- MyGo automation plugin and stable element keys (`session:<id>`,
  `group:<key>`, `composer-input`, `composer-send`, `chat-load-older`,
  `chat-retry`).

## Known gaps

- No composer extras (attachments, @, slash commands, model picker), no
  terminal/diff/files/browser/settings/bots/new-session/inbox/command
  palette yet; the registry has sidebar and main-pane slots for them.
- Older transcript pages load from a button at the top, not automatically
  on overscroll.
- Tool calls are one-line placeholders; no expandable output or images.
- Terminal-only sessions (no structured history) show a notice instead of
  the screen tail.
- Switching the *theme name* in the bridge while the window is open keeps
  Markdown code colors from the previous palette until the next session
  selection (mode switching is live; text and chrome colors are live).
- No send-on-reconnect queue: a send while disconnected shows a toast.
- No delete/branch management UI or window state beyond `StateKey`.

## Bridge gaps found

- None required for this skeleton. Everything used (`hello`,
  `tasks.subscribe` + `tasks` push, `prefs.get` + `prefs` push, `prefs.set`,
  `output.read`, `transcript.subscribe`/`unsubscribe` + `transcript.update`
  push, `tab.send`, `ui.viewing`) already exists in the bridge.
- `prefs.get` always returns the bridge's default locale (`en`) for an unset
  preference, so a client cannot tell "unset" from "explicitly en". The
  native app therefore defaults to zh and uses `ROVE_NATIVE_LOCALE` to
  switch; `state.Prefs.Locale` still carries the bridge value for a future
  Settings screen.
