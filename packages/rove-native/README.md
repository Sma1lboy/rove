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
  composer `/` command picker and `@` file picker, attachments from picker,
  drop or clipboard with image thumbs and remove, one engine chip combining
  engine icon, model and effort (`tab.setEngine` pins), context usage ring
  with breakdown popover (`context.usage`, background probe), permission mode
  chip for headless sessions (`live.subscribe`/`live.control`), tap-to-dictate
  microphone when `voice.status` is available (`audiocapture` → WAV →
  `voice.transcribe` into the draft), queue row edit/send-now/remove restoring
  text and attachment refs to the origin session's draft, sending dots and a
  5-second stop hint, bottom-right toasts placed above the composer, commands
  previous/next session (Cmd+[ / Cmd+]), toggle sidebar (Cmd+B), command
  palette (Cmd+K).
- MyGo automation plugin and stable element keys (`session:<id>`,
  `group:<key>`, `composer-input`, `composer-attach`, `composer-mode`,
  `composer-engine`, `composer-model-option:<id>`,
  `composer-effort-option:<level>`, `composer-context`, `composer-voice`,
  `composer-send`, `composer-stop`, `chat-load-older`, `chat-retry`,
  `tool:<callId>`).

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
- System drag-in from Finder, the native open panel (`mygo.Dialog.Open`) and
  system clipboard image/URI-list paste are implemented but cannot be driven
  from automation; they need a person at a real window. WebP thumbnails may
  fall back to file cards if the decoder rejects them.
- Voice uses `plugins/audiocapture` (macOS CoreAudio, no cgo) with tap to
  start/stop, a 60-second cap, 0.3 s minimum and a silence check before
  `voice.transcribe`; the result is inserted into the draft at the caret. It
  does not implement hold-to-talk, streaming partials (`voice.stream`),
  `voice.send`/auto-send or resend of unsent takes, so its tooltip says
  "tap to start and stop" instead of rove-web's hold copy. The button only
  appears when `voice.status` reports `available`/`ready`. The bare `go build`
  executable has no app bundle or `Info.plist`, so a packaged app must add
  `NSMicrophoneUsageDescription`; on macOS first use can prompt or be denied by
  TCC depending on how the binary is launched.
- The permission mode chip only appears when `live.subscribe` returns a
  headless session with a non-null `mode`; ordinary terminal-backed sessions
  have no screen-facts mode in native, so the chip (and Shift-Tab fallback) is
  absent. The engine chip changes model/effort pins only; switching engines
  needs a new-session handoff that native does not have yet.
- The context popover lists the meter and breakdown read-only: no quota panel
  ("Full breakdown"), no `context.openFile` links and no row-item fold. The
  probe loop follows `context.usage` `{probe:true, background:true}` up to 20
  times every 2 s, cancelling on session switch.
- Toasts use a composer-installed viewport styled like rove-web's pill
  (bottom-right, 16 px from the edge, shifted above the measured composer
  card). Pages that mount without the chat composer fall back to MyGo's
  default bottom-center toast; the shell has no global viewport seam yet.
- The composer calls the unified `ComposerHandle.Send(queued bool)` (chat-2):
  composer drafts and attachments clear as the turn launches; ordinary and
  uncertain send failures stay in the transcript's failure bubble and are not
  put back into the composer. On queued sends the composer kicks `queue.list`
  after 120/400/900 ms so the queue tray updates before the 4-second poll.
- The engine-icon SVG parser is duplicated between `sessions` and `composer`
  because `sessions` was out of scope for this change.
- Settings, bots, new session and inbox are not implemented yet; the page,
  panel, tool, composer and command seams are in place for them.
- No delete/branch management UI; sidebar/panel widths are not persisted;
  window state is only `StateKey`.

## Bridge gaps found

- `TaskRow.engine` now decodes `protocol` (bridge protocol has it); the
  composer prefers it for `commands.list` and falls back to the engine ID.
  Everything else used (`context.usage`, `live.subscribe`/`live.update`/
  `live.control`, `voice.status`/`voice.transcribe`, `tab.interrupt`,
  `queue.*`, `attachment.*`) already exists in the bridge.
- `prefs.get` always returns the bridge's default locale (`en`) for an unset
  preference, so a client cannot tell "unset" from "explicitly en". The
  native app therefore defaults to zh and uses `ROVE_NATIVE_LOCALE` to
  switch; `state.Prefs.Locale` still carries the bridge value for a future
  Settings screen.
- `tab.send` has no attachment/image fields, so composer attachments are
  encoded as `files[i]: path` lines in the prompt (the same convention
  rove-web uses for prompt attachment refs).
