package shell

import (
	"fmt"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/feature"
	"rove-native/internal/feature/continuechat"
	"rove-native/internal/feature/promptdialog"
	"rove-native/internal/feature/sessions"
	"rove-native/internal/feature/update"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/landflow"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var (
	zoomMu    sync.Mutex
	zoomState = map[*state.App]struct {
		ctx   *ui.Context
		value float32
	}{}
)

func Zoom(app *state.App, step int) {
	zoomMu.Lock()
	cur, ok := zoomState[app]
	if !ok || cur.ctx == nil {
		zoomMu.Unlock()
		return
	}
	z := cur.value
	if z == 0 {
		z = 1
	}
	switch step {
	case 0:
		z = 1
	case 1:
		z = min(z*1.1, 2.5)
	default:
		z = max(z/1.1, 0.5)
	}
	cur.value = z
	zoomState[app] = cur
	ctx := cur.ctx
	zoomMu.Unlock()
	app.Post(func() { ctx.SetZoom(z) })
}

func View(app *state.App, reg *feature.Registry) func() {
	return func() {
		c := ui.Current()
		app.Attach(c)
		zoomMu.Lock()
		cur, ok := zoomState[app]
		if !ok {
			cur.value = 1
		}
		cur.ctx = c
		zoomState[app] = cur
		zoomMu.Unlock()
		watchTheme(app, c)
		keyStore := keys.Init(app)
		keyStore.Attach(c)
		initHistory(app)
		lost := watchBridgeLost(app, c)
		st := loadLayout()
		sidebarWidth := ui.NewSignal(st.SidebarWidth)
		panelWidth := ui.NewSignal(st.PanelWidth)
		app.SidebarOpen.Set(!st.SidebarFolded)
		persistLayout(c, app, sidebarWidth, panelWidth, st.SidebarFolded)
		bar := ui.NewSignal(c.TitleBar().Peek())
		ui.WatchFunc(func() ui.TitleBar { return c.TitleBar().Get() }, func(v, _ ui.TitleBar) {
			bar.Set(v)
		}, func(a, b ui.TitleBar) bool { return a == b })
		quota := watchQuota(app, c)
		watchHealth(app, c)
		ui.OnCleanup(func() { keys.Drop(app) })
		root := ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill),
			s.Background(s.Palette.Background),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Grow(1), s.MinHeight(0)).Children(func() {
				ui.Split(sidebarWidth, func() {
					sidebar(app, reg, bar, sidebarWidth, quota)
				}, func() {
					workspace(app, reg, panelWidth, bar)
				}).Gap(0).
					Collapsed(func() bool { return !app.SidebarOpen.Get() }).
					Reset(sidebarDefaultWidth).
					LimitsFunc(func(room float32) ui.SplitLimits {
						return ui.SplitLimits{FirstMin: sidebarMinWidth, FirstMax: max(sidebarMinWidth, room-320)}
					}).
					Style(s.Width(s.Fill), s.Height(s.Fill))
			})
			statusBar(app, c)
			commandPalette(app, reg)
			landflow.Dialogs(app)
			helpOverlay(app, reg, keyStore)
			keyGuideOverlay(app, reg, keyStore)
			ui.Show(func() bool { return lost.Get() }, func() {
				desktop.BridgeLostView(app)
			}, func() {})
			promptdialog.Dialog(app)
			sessions.Dialogs(app)
			continuechat.Dialogs(app)
			update.Dialogs(app)
		})
		ui.DynamicOnFunc(func() string {
			snap := keyStore.SnapSignal().Get()
			if snap == nil {
				return ""
			}
			return fmt.Sprintf("%d:%s:%s", snap.Rev, keyStore.SurfaceSignal().Get(), app.Page.Get())
		}, func(string) {
			surface := keys.CurrentSurface(app, reg)
			page := app.Page.Peek()
			if reg != nil && page != "" && page != reg.DefaultPage() {
				page = ""
			}
			keys.RegisterGlobalShortcuts(app, reg, keyStore, surface, page)
			if reg != nil && app.Page.Peek() != "" && app.Page.Peek() != reg.DefaultPage() && app.Page.Peek() != "new-session" {
				closePage := func() {
					if app.PaletteOpen.Peek() || app.HelpOpen.Peek() {
						return
					}
					app.Page.Set("")
				}
				ui.Shortcut(0, ui.KeyQ, closePage)
				ui.Shortcut(ui.Ctrl, ui.KeyC, closePage)
			}
		}, nil)
		root.ObserveInput(func(ev ui.InputEvent) {
			switch ev.Kind {
			case ui.InputCompose:
				keyStore.SetComposing(ev.Text != "")
			case ui.InputText, ui.InputCommand:
				keyStore.SetComposing(false)
			}
		})
		root.OnKey(func(ev ui.KeyEvent) bool {
			if ev.Key == ui.KeyUnknown {
				keys.HandleModifierKey(app, ev)
				return true
			}
			return keys.HandleKey(app, reg, keys.SurfaceWorkspace, ev)
		}).OnKeyUp(func(ev ui.KeyEvent) bool {
			if ev.Key == ui.KeyUnknown {
				return keys.HandleModifierUp(app, ev)
			}
			return false
		})
		app.Start()
	}
}

func watchBridgeLost(app *state.App, c *ui.Context) *ui.Signal[bool] {
	lost := ui.NewSignal(false)
	var cancel func()
	last := state.ConnStatus(-1)
	arm := func(status state.ConnStatus) {
		if cancel != nil {
			cancel()
			cancel = nil
		}
		if status == state.Open {
			lost.Set(false)
			return
		}
		grace := 20 * time.Second
		if status == state.SignedOut {
			grace = 8 * time.Second
		}
		cancel = c.After(grace, func() {
			if app.Conn.Peek().Status == status && status != state.Open {
				lost.Set(true)
			}
		})
	}
	ui.WatchFunc(func() state.ConnStatus { return app.Conn.Get().Status }, func(status, _ state.ConnStatus) {
		if status == last {
			return
		}
		last = status
		arm(status)
	}, nil)
	ui.OnCleanup(func() {
		if cancel != nil {
			cancel()
		}
	})
	return lost
}

func watchTheme(app *state.App, c *ui.Context) {
	var (
		lastPal  *theme.Palettes
		lastMode string
	)
	apply := func() {
		pals := app.Palettes.Peek()
		mode := app.Prefs.Peek().ThemeMode
		if mode == "" {
			mode = "auto"
		}
		palChanged := lastPal == nil || *lastPal != pals
		modeChanged := mode != lastMode
		active := theme.Active(pals, mode, c.Theme().Dark)
		if mode == "auto" {
			if palChanged || modeChanged {
				c.SetThemes(theme.MyGoTheme(pals.Light), theme.MyGoTheme(pals.Dark))
			}
		} else if palChanged || modeChanged {
			c.SetTheme(theme.MyGoTheme(active))
		}
		stored := pals
		lastPal = &stored
		lastMode = mode
		app.Palette.Set(active)
	}
	ui.WatchFunc(func() struct{} {
		app.Palettes.Get()
		mode := app.Prefs.Get().ThemeMode
		if mode == "" || mode == "auto" {
			_ = c.Theme().Dark
		}
		return struct{}{}
	}, func(struct{}, struct{}) { apply() }, nil)
}

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func Fatal(message string) func() {
	sz := theme.Type(func() float64 { return 14 })
	return func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(10), s.Padding(32),
		).Children(func() {
			ui.Text(func() string { return i18n.T("shell.launchTitle") }).Style(
				s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.TextColor(s.Palette.Text),
			)
			ui.Text(message).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight), s.MaxWidth(640), s.TextAlign(s.Center),
				s.TextColor(s.Palette.TextMuted),
			)
			ui.Text(func() string { return i18n.T("shell.launchHint") }).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.MaxWidth(560), s.TextAlign(s.Center),
				s.TextColor(s.Palette.TextMuted),
			)
		})
	}
}
