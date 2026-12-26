# packages/rove-native

Go + MyGo native desktop client trial: one Go module, no cgo. It talks to
`rove --web` over the bridge WebSocket (same protocol as rove-web and the
Electron app); it never touches the daemon socket or another repo package.

## Layout

- `main.go`: env, window, MyGo automation plugin (`MYGO_AUTOMATION`).
- `internal/bridge/`: WebSocket client (subprotocol auth, backoff reconnect,
  request/reply, push events) and protocol structs. Only this package knows
  frame shapes. Tokens stay out of URLs we print and out of logs.
- `internal/state/`: shared UI-thread state. `App` owns the client and the
  signals for connection, sessions, selection, prefs and palettes. Bridge
  callbacks post through `app.Post`; only `Post` writes signals.
- `internal/theme/`: rove theme palettes from `prefs.get` -> `ui.Theme` for
  MyGo and `markdown.Theme`. Both light and dark are built; `Palette` is
  the active one.
- `internal/i18n/`: `T("ns.key")`, zh default, en added. `i18n_test.go`
  checks key parity and that every `T()` key used in code exists.
- `internal/feature/`: the registry (`Registry`, `MainView`, sidebar slots).
  It imports no feature.
- `internal/feature/<name>/`: one directory per feature. A feature imports
  shared packages only, never another feature (`features_test.go`).
- `internal/features/`: the one registration point.
- `internal/shell/`: window frame, theme watch, sidebar + main pane, footer.

## Adding a feature

1. Create `internal/feature/<name>/`; export `View(app *state.App)` and,
   for a main-pane screen, `Match(app *state.App) bool`.
2. Register it in `internal/features/features.go`:
   `r.AddSidebar("<name>", pkg.View)` or
   `r.AddMain(feature.MainView{ID: "<name>", Match: pkg.Match, View: pkg.View})`.
   Main views are tried in order and the first `Match` wins; chat matches
   always, so register screens ahead of it.
3. Add strings to `internal/i18n/i18n.go` (zh and en) and render them in a
   binding: `ui.Text(func() string { return i18n.T("ns.key") })`.
4. Give interactive elements stable `.Key("...")` values for automation.

For a new surface (composer tools, side panel, commands) add one slot to
`feature.Registry` and render it in `internal/shell`; never reach into
another feature. Composer controls belong in chat or a feature wired
through such a slot.

## Requests and pushes

- `app.Client.Request(ctx, "op", args, &out)` sends an op
  (`internal/state/app.go` has `hello`, `tasks.subscribe`, `prefs.get`,
  `ui.viewing`; `internal/feature/chat/model.go` has `output.read`,
  `transcript.subscribe`, `tab.send`). Run it on a goroutine and return to
  the UI with `app.Post`.
- `app.Client.On("event", func(raw json.RawMessage) { ... })` subscribes to
  a push. The callback runs on the client read goroutine; never touch
  signals there, call `app.Post(func() { ... })`.
- `app.Client.OnOpen(func() { ... })` runs after every successful `hello`;
  re-read and re-subscribe there (state and chat both do).
- `Request` returns `NOT_CONNECTED` while offline; it never queues.

## Colors and text

- Built-in MyGo controls and Markdown use `s.Palette.*` (from the rove
  palette via `internal/shell`'s theme watch).
- Rove-only slots (sidebar, inset, menu, subtle, info, diff, tool colors)
  come from `app.Palette.Get()` in a binding:
  `s.Background(func() s.Color { return app.Palette.Get().Sidebar })`.
  Never write a hex value in a feature.
- `i18n.T("ns.key")` reads the locale signal; call it inside a binding so
  a language change redraws.

## Checks

`gofmt -l .`, `go vet ./...`, `go test -p 4 ./...`, `CGO_ENABLED=0 go build`.
Tests pin protocol decode, transcript merge, reconnect, scroll docking and
i18n keys, without sleeps.
