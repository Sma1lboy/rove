# rove-native

A Go + MyGo trial of a native Rove desktop client (GPU-drawn, no Electron,
WebView or React) on the `rove --web` bridge protocol.

## Build and test

```sh
cd packages/rove-native
gofmt -l .
go vet -p 4 ./...
go test -race -count=1 -p 4 ./...
CGO_ENABLED=0 go build -p 4 -o /tmp/rove-native .
```

Go 1.27+, MyGo v1.0.0-beta.16, no cgo.

## Running it

With no `ROVE_NATIVE_URL`, the app finds the `rove` CLI and starts its own
`rove --web --no-qr --port <free>` bridge (as the desktop app does), then
stops it when the window closes. If `rove` is not found or fails to start,
the window shows what failed and how to point at an existing bridge.

`rove` is searched in `ROVE_NATIVE_BIN`, `ROVE_DESKTOP_BIN`, `PATH`,
`~/.bun/bin`, `~/.local/bin`, `~/.npm-global/bin`, `/opt/homebrew/bin`,
`/usr/local/bin`, `~/.volta/bin`, `~/.asdf/shims`, nvm dirs, then the login
shell.

To use an existing sandbox bridge instead (never `~/.rove` or port 7890):

```sh
cd packages/rove
bun run setup                                   # once, from the repo root
bun run scripts/dev-sandbox.ts --name native-mygo run --web --no-qr --port 47812
ROVE_NATIVE_URL=http://127.0.0.1:47812 /tmp/rove-native
```

Environment variables:

- `ROVE_NATIVE_URL` — bridge base URL (`http://host:port`, `ws://...`); a
  `?token=` or `#token=` is accepted and stripped. When set, no bridge is
  launched.
- `ROVE_NATIVE_TOKEN` — bearer token; wins over a token in the URL.
- `ROVE_NATIVE_BIN` / `ROVE_DESKTOP_BIN` — explicit `rove` executable for auto-launch.
- `ROVE_NATIVE_LOCALE` — `zh` (default) or `en`.
- `ROVE_NATIVE_NO_FOCUS=1` — open without taking window focus.
- `MYGO_AUTOMATION=/tmp/rove-native.sock` — enables the MyGo automation plugin.

Reset the sandbox when done:

```sh
cd packages/rove && bun run scripts/dev-sandbox.ts --name native-mygo reset
```

## What works

- Bridge WebSocket at `/ws`, auth by `rove.bearer.<token>` subprotocol (or
  loopback open mode), `hello`, request/reply, push events, reconnect with
  backoff, `4401` stops reconnecting. `prefs.get` and `tasks.subscribe`
  resync independently, each retrying on failure.
- Auto-launched bridge: finds `rove`, spawns `rove --web --no-qr --port N`
  in its own process group, reads the `open: http://...` line, stops the
  child on exit; fatal window with the reason and hint when it cannot start.
- Shared state on the UI thread: sessions, selected session, connection,
  prefs, palettes, current page (`app.Page`), right panel (`app.RightPanel`),
  sidebar open, command palette open. Callbacks posted before the view
  attaches queue and run on the UI thread (race-clean).
- Rove theme colors for light and dark in MyGo controls, Markdown and
  rove-only slots; `themeMode` changes apply live.
- i18n split per feature (`i18n.Register("chat", zh, en)` in each feature
  directory); Chinese default, English via `ROVE_NATIVE_LOCALE=en`.
- Sidebar: sessions grouped by project, status dot, collapsible groups
  (shared Tabler icons), virtualized list, draggable width, toggle via
  command.
- Chat: Markdown streaming, code blocks, tool cards (Bash renders the
  command plus output; other tools keep the one-line row), user bubbles,
  streaming tail updates in place, optimistic send reconciled only with
  user messages newer than the send, older pages, virtualized thread that
  follows the end only while the reader is at the bottom, Chinese input
  methods (Enter commits composition; Shift+Enter inserts a newline, Enter
  sends).
- Per-session chat state: drafts, pending bubbles, sending flag, transcript,
  cursor, older cursor and attachments are keyed by task ID; switching away
  keeps them, and a send that fails or disconnects while another session is
  shown restores that session's draft and toasts with its title.
- Reconnect keeps the loaded transcript, older pages and scroll position:
  the chat re-subscribes with its cursor on every open; only a bridge
  `reset` update replaces the transcript.
- Shell seams for parallel features: pages (explicit current page, first
  page is default), right panels (registry + draggable split, hidden when
  closed), tool cards by tool name, composer toolbar controls / above-input
  areas / key hooks with a small handle, commands through MyGo's command
  palette, shared icons matching rove-web's names. See `AGENTS.md`.
- Wired examples: session info panel (`panel.session-info`), Bash tool card,
  `/` at an empty composer opens the command palette, a Commands button in
  the toolbar, file drops on the composer become attachment chips sent as
  `files[i]: path` lines, commands previous/next session (Cmd+[ / Cmd+]),
  toggle sidebar (Cmd+B), command palette (Cmd+K).
- MyGo automation plugin and stable element keys (`session:<id>`,
  `group:<key>`, `composer-input`, `composer-send`, `composer-commands`,
  `chat-load-older`, `chat-retry`, `tool:<callId>`).

## Known gaps

- Older transcript pages load from a button at the top, not automatically
  on overscroll.
- Terminal-only sessions (no structured history) show a notice instead of
  the screen tail.
- Switching the *theme name* in the bridge while the window is open keeps
  Markdown code colors from the previous palette until the next session
  selection (mode switching is live; chrome colors are live).
- No send-on-reconnect queue: a send while disconnected shows a toast.
- Tool outputs in the Bash card are clipped to 12 lines (full output stays in
  the transcript); only Bash has a custom card; no tool images.
- Attachments are local path chips (drag files onto the composer); no image
  upload, preview or remove; no composer @ mention.
- Settings, bots, new session and inbox are not implemented yet; the page,
  panel, tool, composer and command seams are in place for them.
- No delete/branch management UI; sidebar/panel widths are not persisted;
  window state is only `StateKey`.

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
- `tab.send` has no attachment/image fields, so composer attachments are
  encoded as `files[i]: path` lines in the prompt (the same convention
  rove-web uses for prompt attachment refs).
