package shell

import (
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	healthEvery = 20 * time.Second
	healthDelay = 1500 * time.Millisecond
)

type daemonHealth struct {
	stale          bool
	daemon, bridge string
}

type healthState struct {
	ctx        *ui.Context
	info       *ui.Signal[daemonHealth]
	ask        *ui.Signal[bool]
	restarting bool
}

var healths sync.Map

func healthFor(app *state.App) *healthState {
	if v, ok := healths.Load(app); ok {
		return v.(*healthState)
	}
	v, _ := healths.LoadOrStore(app, &healthState{info: ui.NewSignal(daemonHealth{}), ask: ui.NewSignal(false)})
	return v.(*healthState)
}

// checkDaemon reads daemon.info off the UI thread. A failed read keeps the last answer.
func checkDaemon(app *state.App, h *healthState) (stale, ok bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply struct {
		Stale         bool    `json:"stale"`
		DaemonVersion *string `json:"daemonVersion"`
		BridgeVersion string  `json:"bridgeVersion"`
	}
	if err := app.Client.Request(ctx, "daemon.info", map[string]any{}, &reply); err != nil {
		log.Printf("[rove-native] daemon.info: %v", err)
		return false, false
	}
	next := daemonHealth{stale: reply.Stale, bridge: reply.BridgeVersion}
	if reply.DaemonVersion != nil {
		next.daemon = *reply.DaemonVersion
	}
	app.Post(func() { h.info.Set(next) })
	return next.stale, true
}

func watchHealth(app *state.App, c *ui.Context) {
	h := healthFor(app)
	h.ctx = c
	check := func() {
		if app.IsOpen() {
			go checkDaemon(app, h)
		}
	}
	app.Client.OnOpen(func() { app.Post(func() { c.After(healthDelay, check) }) })
	everyVisible(c, healthEvery, check)
}

// RefreshRove asks before restarting a stale daemon; it is app.refresh.
func RefreshRove(app *state.App) {
	h := healthFor(app)
	if h.ctx == nil {
		return
	}
	if !h.info.Peek().stale {
		h.ctx.AddToast(ui.Toast{ID: "refresh-rove", Type: "error", Title: i18n.Peek("shell.refreshCurrent")})
		return
	}
	h.ask.Set(true)
}

func restartDaemon(app *state.App, h *healthState) {
	if h.restarting {
		return
	}
	h.restarting = true
	toast := func(kind, key, detail string) {
		title := detail
		if key != "" {
			title = i18n.Peek(key)
		}
		h.ctx.AddToast(ui.Toast{ID: "refresh-rove", Type: kind, Title: title, Timeout: 8 * time.Second})
	}
	go func() {
		defer app.Post(func() { h.restarting = false })
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if err := app.Client.Request(ctx, "update.restart", map[string]any{}, nil); err != nil {
			app.Post(func() { toast("error", "", err.Error()) })
			return
		}
		app.Post(func() { toast("", "shell.refreshing", "") })
		for range 20 {
			time.Sleep(time.Second)
			if stale, ok := checkDaemon(app, h); ok && !stale {
				return
			}
		}
		app.Post(func() { toast("error", "shell.refreshTimeout", "") })
	}()
}

func refreshDialog(app *state.App) {
	h := healthFor(app)
	// Mounted per question so the button labels follow the language.
	ui.Show(func() bool { return h.ask.Get() }, func() {
		ui.AlertDialog(h.ask, i18n.Peek("shell.refreshTitle"), i18n.Peek("shell.refreshBody"),
			ui.AlertButton{Label: i18n.Peek("shell.cancel")},
			ui.AlertButton{Label: i18n.Peek("shell.refreshConfirm"), OnClick: func() { restartDaemon(app, h) }},
		)
	}, func() {})
}

func refreshHint(app *state.App, info daemonHealth) string {
	version := func(v string) string {
		if v == "" {
			return i18n.T("shell.unknownVersion")
		}
		return "v" + v
	}
	hint := fmt.Sprintf(i18n.T("shell.refreshVersions"), version(info.bridge), version(info.daemon))
	if store := keys.For(app); store != nil {
		if snap := store.Snapshot(); snap != nil {
			if row, ok := snap.ByID["app.refresh"]; ok && len(row.PrefixKeys) > 0 && snap.PrefixKey() != "" {
				hint += " · " + snap.PrefixKey() + " " + row.PrefixKeys[0]
			}
		}
	}
	return hint
}

func refreshPill(app *state.App, labelled func() bool) {
	h := healthFor(app)
	sz := typeScale(app)
	ui.Show(func() bool { return h.info.Get().stale }, func() {
		hovered := ui.NewSignal(false)
		ui.Row().Style(
			s.Height(26), s.MinWidth(24), s.Gap(4), s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
			s.Cursor(s.CursorPointer),
		).OnHover(hovered.Set).OnClick(func() { RefreshRove(app) }).
			Key("refresh-rove").Role(ui.RoleButton).
			Label(func() string { return i18n.T("shell.refresh") }).
			Tooltip(func() string { return refreshHint(app, h.info.Get()) }).Children(func() {
			ui.Box().Style(
				s.Width(6), s.Height(6), s.Radius(3), s.NoShrink(true),
				s.Background(func() s.Color { return app.Palette.Get().Warning }),
			)
			ui.Show(labelled, func() {
				ui.Text(func() string { return i18n.T("shell.refresh") }).Style(
					s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
					s.TextColor(func() s.Color {
						if hovered.Get() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Muted
					}),
				)
			}, func() {})
		})
	}, func() {})
}
