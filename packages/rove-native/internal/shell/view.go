package shell

import (
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/archiveflow"
	"rove-native/internal/desktop"
	"rove-native/internal/feature"
	"rove-native/internal/feature/inbox"
	"rove-native/internal/feature/promptdialog"
	"rove-native/internal/feature/sessions"
	"rove-native/internal/feature/update"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/landflow"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func View(app *state.App, reg *feature.Registry) func() {
	st := loadLayout()
	app.SidebarOpen.Set(!st.SidebarFolded)
	app.RightPanel.Set(st.Panel)
	return func() {
		c := ui.Current()
		app.Attach(c)
		watchTheme(app, c)
		keyStore := keys.Init(app)
		keyStore.Attach(c)
		initHistory(app)
		lost := watchBridgeLost(app, c)
		sidebarWidth := ui.NewSignal(st.SidebarWidth)
		panelWidth := ui.NewSignal(st.PanelWidth)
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
			// Drawn anew in another language: some labels are read once, as they are made.
			ui.DynamicOn(i18n.Current, func(string) {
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
				for _, overlay := range reg.Overlays() {
					overlay(app, reg)
				}
				inbox.Overlay(app, reg)
				landflow.Dialogs(app)
				archiveflow.Dialogs(app)
				refreshDialog(app)
				helpOverlay(app, reg, keyStore)
				keyGuideOverlay(app, reg, keyStore)
				ui.Show(func() bool { return lost.Get() }, func() {
					desktop.BridgeLostView(app)
				}, func() {})
				promptdialog.Dialog(app)
				sessions.Dialogs(app)
				update.Dialogs(app)
			})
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
			// With nothing focused no OnKey is reached, so the prefix is also a
			// shortcut; it focuses the root for the stroke that follows.
			if snap := keyStore.Snapshot(); snap != nil {
				for _, stroke := range snap.Prefix.FirstStrokes {
					mods, key, ok := keys.ParseUIChord(stroke)
					if !ok {
						continue
					}
					ui.Shortcut(mods, key, func() {
						keys.HandleKey(app, reg, keys.SurfaceWorkspace, ui.KeyEvent{Mods: mods, Key: key})
						if keyStore.Armed() {
							root.Focus()
						}
					})
				}
			}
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
		root.TabStop(false).FocusRing(false)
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
		lastSans string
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
		prefs := app.Prefs.Peek()
		theme.SetFonts(prefs.MonoFont, prefs.UIFont, active.FontFamily)
		if sans := theme.Sans(); sans != lastSans {
			lastSans, palChanged = sans, true
		}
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
				s.Font(theme.Mono), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight), s.MaxWidth(640), s.TextAlign(s.Center),
				s.TextColor(s.Palette.TextMuted),
			)
			ui.Text(func() string { return i18n.T("shell.launchHint") }).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.MaxWidth(560), s.TextAlign(s.Center),
				s.TextColor(s.Palette.TextMuted),
			)
		})
	}
}
