# packages/rove-native

Go + MyGo native desktop client trial: one Go module, no cgo. It talks to
`rove --web` over the bridge WebSocket (same protocol as rove-web and the
Electron app); it never touches the daemon socket or another repo package.

## Layout

- `main.go`: env, bridge bootstrap (fixed URL or finds and launches `rove --web`), window, MyGo automation plugin.
- `internal/bridge/`: WebSocket client and protocol structs; `launch.go` is the only place that finds or starts `rove`. Tokens stay out of logs and printed URLs.
- `internal/state/`: shared UI-thread state and signals: `Conn`, `Tasks`, `Selected`, `Prefs`, `Palettes`, `Palette`, `Page`, `RightPanel`, `SidebarOpen`, `PaletteOpen`. Bridge callbacks post through `app.Post`; only `Post` writes signals. `resync` runs prefs and tasks independently, each with retry.
- `internal/theme/`: rove palettes -> `ui.Theme` and `markdown.Theme`.
- `internal/i18n/`: `T("ns.key")` / `Peek`; each feature registers its own zh/en catalog with `i18n.Register("ns", zh, en)` in its own `i18n.go`. Keys must start with `ns.`. `shell` owns `app.*` and `conn.*`.
- `internal/icons/`: shared Tabler SVG icons named like rove-web's `ICONS` (`icons.Icon("settings")`).
- `internal/meter/`: context-window reading (`context.usage` types, the 70/90 warning tone, percent ring), shared by the composer ring, the context popover, the panel and its header button.
- `internal/avatar/`: shared bot plush avatar (bloub geometry/faces, MyGo `Draw` + `Painter`, `LICENSE.bloub`). Use it for bot faces in lists, detail pages and the sidebar. Minimal use:
  ```go
  avatar.View(avatar.Props{
      Repo: task.Repo,        // seeds the shape/colour when Look is empty
      Look: m.Look(task.ID),  // from bots.avatar / bots.lookSet; zero uses Repo seed
      Pose: avatar.Working,   // Idle | Working | Waiting | Done | Failed | Asleep
      Size: 32,
      Ring: app.Palette.Peek().Paper,
      Still: true,            // lists: paint once, no frames
  })
  ```
  Idle/asleep/reduced-motion avatars schedule no frames; Working/Done/Failed/Waiting only repaint while animating and stop when out of view. Set `Lively: true` (and `Follow: true` for pointer gaze) only on a single detail-page hero, not in lists. `avatar.FreeLook(worn)` picks an unused shape/colour for a new bot; `avatar.LookPicker(pal, repo, look, onChange)` edits shape and colour.
- `internal/gateask/`: the pieces of an agent's question card (question and skip, context, options, answered, owed answer, step tabs), shared by chat and the inbox.
- `internal/feature/`: the registry (pages, sidebar, panels, tools, composer seams, commands); it imports no feature.
- `internal/feature/<name>/`: one directory per feature; imports shared packages only, never another feature (`features_test.go`). `chat`, `sessions`, `toolcard`, `composer` today.
- `internal/features/features.go`: the one registration point; each feature exports `Register(r *feature.Registry)`.
- `internal/shell/`: window frame, theme watch, sidebar + workspace splits, panel pane, command palette, footer, fatal view.

## Adding a feature

Create `internal/feature/<name>/` with `Register(r *feature.Registry)` and
one line in `internal/features/features.go`: `chat.Register(r)`.
Register what the feature owns (one line of real code each):

- page (main pane; `app.Page` holds the ID, `""` means the first page): `r.AddPage(feature.Page{ID: "settings", Title: func() string { return i18n.T("settings.title") }, Icon: "settings", View: settings.View})`
- right panel (`app.RightPanel` is its ID or `""` when closed; shell owns the draggable width): `r.AddPanel(feature.Panel{ID: "session-info", Title: func() string { return i18n.T("sessions.panelTitle") }, Icon: "layout-sidebar-right", View: sessions.PanelView})`
- a panel may set `Meter` to turn its header button into a percent ring (`contextview`)
- show a task's file from another feature: `r.OpenFile(app, taskID, rel)` (`files` registers the opener)
- a feature never imports another: what `composer` shows but does not own comes in as `composer.Hooks`, wired in `features.go` (`contextview.Chip` is the context ring's reading and popover)
- tool card by tool name (`feature.ToolData` carries full `Input`, `Output`, `Failed`, `Declined`, `Running`; unregistered names use chat's one-line row): `r.AddTool(feature.ToolRenderer{Name: "Bash", View: toolcard.BashView})`
- composer control: `r.AddComposerControl(feature.ComposerControl{ID: "composer.engine", View: engineChip, End: true})`
- area above the composer: `r.AddComposerArea(feature.ComposerArea{ID: "composer.attachments", View: attachmentsArea})`
- composer key hook (`ComposerKey.Key`/`Mods` or `Typed` for a just-typed string): `r.AddComposerKeyHook(feature.ComposerKeyHook{ID: "composer.slash", Handle: slashHook})`
- command (MyGo palette Cmd+K, shortcut bound by shell): `r.AddCommand(feature.Command{ID: "session.next", Title: func() string { return i18n.T("sessions.cmdNext") }, Shortcut: ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyBracketRight}, Run: func(app *state.App) { sessions.Step(app, 1) }})`
- sidebar slot: `r.AddSidebar("sessions", sessions.View)`

The composer handle passed to composer seams: `TaskID()`, `TabID()`, `Draft()`,
`DraftFor(taskID)`, `SetDraft(s)` (current session), `SetDraftFor(taskID, s)`,
`Insert(s)` (at the caret), `InsertFor(taskID, s)` / `InsertForTab(taskID, tabID, s)` (appends to that session's draft even when another is shown), `Caret()`, `Select(start, end)`, `Focus()`,
`Composing()`, `Send(queued bool)` (true forces the hold/queue path),
`Sending()`, `AddAttachment(feature.Attachment)`,
`AddAttachmentFor(taskID, a)` / `AddAttachmentForTab(taskID, tabID, a)`, `Attachments() []feature.Attachment`,
`RemoveAttachment(id)`, `RemoveAttachmentsFor(taskID, ids)` and
`ClearAttachments()`. Attachments and drafts are per session; the chat model's
unified `Send(queued bool)` appends `files[i]: path` lines and clears the
composer as the turn launches; failed and uncertain sends stay in the
transcript's failure bubble, not back in the composer. The composer kicks
`queue.list` shortly after a queued send (`refreshQueueSoon`) so the queue tray
does not wait for its 4-second poll.
Queue edit restores text and refs (`images|pdf|files[i]: path`) to the origin
session through `DraftFor`/`SetDraftFor` and `AddAttachmentFor`. The composer
installs its own toast viewport (`ui.ToastViewportBase`) while mounted so toasts
sit bottom-right above the measured composer card.
Give interactive elements stable `.Key("...")` values for automation. Add strings to the feature's own map in `internal/feature/<name>/i18n.go` (zh and en); render with `i18n.T` inside a binding, or `i18n.Peek` for strings set once at view creation.

## Requests and pushes

- `app.Client.Request(ctx, "op", args, &out)`; run it on a goroutine and return to the UI with `app.Post`. `internal/state/app.go`: `hello`, `tasks.subscribe`, `prefs.get`, `ui.viewing`; `internal/feature/chat/model.go`: `output.read`, `transcript.subscribe`/`unsubscribe`, `tab.send`.
- `app.Client.On("event", func(raw json.RawMessage))` runs on the read goroutine; never touch signals there.
- `app.Client.OnOpen` runs after every `hello`: state resyncs; chat re-subscribes the selected session with its cursor and keeps loaded messages/scroll. Only a bridge `reset` update replaces the transcript.
- Per-session chat state (transcript, cursor, older, pending bubbles, sending, draft, attachments) lives in `chat.session` keyed by task ID; `Model` only projects the selected one to `Entries`/`Draft`/`Sending`/... Send results resolve their own session, even after switching away.

## Shared pieces (`internal/kit/`)

Use these; if one falls short, extend it there instead of copying it.

| Old local copy | Use |
|---|---|
| `errorText` / `errorMessage` / `requestError` | `kit.ErrorText(err)` |
| `apiCode`, `NOT_CONNECTED` checks, "may have been sent" checks | `kit.ErrorCode(err)`, `kit.Offline(err)`, `kit.Uncertain(err)` |
| `toast`, `toastNow`, `notify`, `AddToast` | `kit.Toast(ctx, kind, msg)`, `kit.ToastError(ctx, err)`, `kit.ToastAction(ctx, kind, msg, label, run)` (UI thread; `app.Post` from a goroutine) |
| goroutine + `context.WithTimeout` + `Client.Request` + `app.Post` | `kit.Go(app, timeout, op, args, func(out T, err error) {…})`, or `kit.Call` off the UI thread |
| `iconButton*`, `closeButton` | `kit.IconButton(app, kit.IconButtonProps{…})`, `kit.CloseButton(app, key, onClick)` |
| `pill`, `primaryButton`, `secondaryButton`, `dangerButton`, `linkButton` | `kit.Button(app, kit.ButtonProps{…, Tone: kit.Primary})`, `kit.Link` |
| `confirmDialog`, `deleteDialog`, dialog panel styles | `kit.Confirm(app, kit.ConfirmProps{…})`, `kit.Panel(app, width)` |
| `moreMenu`, `moreMenuButton` | `kit.MoreMenu(app, key, label, items)` |
| `segButton`, `tabButton` groups | `kit.Segmented(app, key, value, picks, onPick)` |
| `emptyState` | `kit.Empty(app, kit.EmptyProps{Message, Error, Retry, Key})` |
| engine icon with initial fallback | `icons.ParseEngineIcon` + `kit.EngineMark(app, icon, name, id, size)` |
| `compactAge`, `formatDuration`, `compactTokens`, byte sizes, thousands separators | `kit.Age`, `kit.Duration`, `kit.Tokens`, `kit.Bytes` (`kit.FileSize` for artifact sizes), `kit.Grouped` |
| context-window counts and shares (`tokensText`, `percentText`) | `kit.ContextTokens`, `kit.Percent` |
| `typeScale(app)` | `kit.Type(app)` |

## Colors and text

- MyGo controls and Markdown use `s.Palette.*`; rove slots use `app.Palette.Get().*` in a binding. Never write a hex value in a feature.
- Read `app.Palette.Get()` inside the page's outer `ui.Dynamic` (or a binding) so a theme switch repaints static colours; never cache it in a package variable.
- Page `Title` closures are called by the sidebar outside a binding: use `i18n.Peek`, not `i18n.T`, in `feature.Page.Title`. Other view-creation strings are `i18n.Peek` too, unless read inside a `ui.Text(func() string { ... })` or other binding.

## Type sizes

Do not write `s.FontSize(12)`, `13`, `14`, `16` (or any other size literal) in a feature. Use the shared scale from `theme.Type`, which mirrors rove-web's `--fs-shift` (`prefs.uiFontSize - 13`; default 14 gives a +1 shift):

| field | rove-web token | default (uiFontSize 14) |
|---|---|---|
| `Meta` | `--fs-meta` (12 + shift) | 13 |
| `Body` | `--fs-body` (13 + shift) | 14 |
| `Title` | `--fs-title` (14 + shift) | 15 |
| `Display` | `--fs-display` (16 + shift) | 17 |
| `Mono` | same as `Meta` (`.mono`, `MD_CODE`, `MD_PRE` all use `--fs-meta`) | 13 |

Build one per view and pass its fields to `style.FontSize`; the fields are reactive (`func() float32`), reading `app.Prefs.Get().UIFontSize` inside the binding so a settings change repaints immediately:

```go
sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
ui.Text(label).Style(s.FontSize(sz.Body), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
ui.Text(code).Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono))
```

Fonts come from the theme, never a literal: omit `s.Font` for UI text (`theme.MyGoTheme` sets `theme.SansFont = ".SF NS, system-ui, .PingFang SC"`: `.SF NS` keeps the system Latin metrics, and the hidden `.PingFang SC` fallback matches rove-web's CJK advances, 14.28px per char at 14px; plain `PingFang SC` gives 14.0 and `system-ui`'s own fallback gives 13.89 under zh-Hans shaping) and use `s.Font(theme.MonoFont)` (`JetBrains Mono, Maple Mono, Menlo, monospace`: `main()` calls `theme.RegisterFonts()` to register JetBrains Mono 400/500/600/700 under `theme.JetBrainsMonoFamily` (0.6em advance) and Maple Mono CJK 400/700 under `theme.MapleMonoFamily`; Maple regular serves 500, bold serves 600, and its CJK advance is exactly two JetBrains Mono cells; Menlo is the last resort). rove-web's body line-height is 1.4 and `text-meta/title/display` resolve to about 1.4 too: pair text with `s.LineHeight(theme.BodyLineHeight)`; the wordmark uses `s.LetterSpacing(func() float32 { return sz.Title() * 0.02 })` and a `0.62 * Title` gap for rove-web's `tracking-[0.02em]` and mono spaces.

`main()` calls `theme.DisableFontSmoothing()` before anything is drawn. It sets `AppleFontSmoothing=0` in this process's volatile `NSArgumentDomain` (nothing on disk, other apps untouched) so MyGo reads 0 in `fontSmoothing()` and renders without Core Text's font smoothing, matching rove-web's `-webkit-font-smoothing: antialiased`; do not try to re-enable smoothing per feature. `theme.MyGoTheme` keeps `FontSize: 13` only as the fallback for code that does not pass a size; shell text passes the `TypeScale` fields. The mono font assets and their SIL OFL licenses live in `internal/theme/fonts/`: JetBrains Mono from `@fontsource/jetbrains-mono@5.2.8` (400/500/600/700, all unicode subsets merged per weight) and raw TTF decompressed from `packages/rove-web/src/fonts/maple-mono-cn-{regular,bold}.woff2` (CJK subset from `@fontsource/maple-mono@5.3.0`, regular for 400/500, bold for 600/700). The raw Maple TTFs add about 5.38 MB to the binary; do not gzip them without measuring startup. The registered font names are `theme.JetBrainsMonoFamily` and `theme.MapleMonoFamily`.

## Checks

`gofmt -l .`, `go vet -p 4 ./...`, `go test -race -count=1 -p 4 ./...`, `CGO_ENABLED=0 go build -p 4 ./...`.
Tests pin protocol decode, launcher, transcript/tools, reconnect, per-session drafts/pending, scroll docking, panel/page/command/composer seams, scroll and i18n keys; no sleeps.
