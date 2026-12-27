package shell

import (
	"fmt"
	"math"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/archiveflow"
	"rove-native/internal/desktop"
	"rove-native/internal/feature"
	"rove-native/internal/feature/bots"
	"rove-native/internal/feature/inbox"
	"rove-native/internal/feature/promptdialog"
	wksp "rove-native/internal/feature/workspace"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/landflow"
	"rove-native/internal/meter"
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
		persistLayout(c, sidebarWidth, panelWidth)
		bar := ui.NewSignal(c.TitleBar().Peek())
		ui.WatchFunc(func() ui.TitleBar { return c.TitleBar().Get() }, func(v, _ ui.TitleBar) {
			bar.Set(v)
		}, func(a, b ui.TitleBar) bool { return a == b })
		usage := watchUsage(app, c)
		ui.OnCleanup(func() { keys.Drop(app) })
		root := ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill),
			s.Background(s.Palette.Background),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Grow(1), s.MinHeight(0)).Children(func() {
				ui.Split(sidebarWidth, func() {
					sidebar(app, reg, bar, usage)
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
			inbox.Overlay(app, reg)
			landflow.Dialogs(app)
			archiveflow.Dialogs(app)
			helpOverlay(app, reg, keyStore)
			keyGuideOverlay(app, reg, keyStore)
			ui.Show(func() bool { return lost.Get() }, func() {
				desktop.BridgeLostView(app)
			}, func() {})
			promptdialog.Dialog(app)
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

func headerHeight(bar ui.TitleBar) float32 { return max(float32(44), bar.Height) }

func sidebarStripLeft(bar ui.TitleBar) float32 { return railBarLeft(bar) }

func sidebar(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar], usage *ui.Signal[[]usageRow]) {
	root := ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(0, 1, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Show(func() bool { return bar.Get().Height > 0 }, func() {
			ui.Row().Style(
				s.Width(s.Fill), s.Align(s.Start), s.PaddingTop(8), s.Gap(2),
				s.Height(func() float32 { return sidebarStripHeight(bar.Get()) }),
				s.PaddingLeft(func() float32 { return sidebarStripLeft(bar.Get()) }),
			).DragWindow().Children(func() {
				kit.IconButton(app, kit.IconButtonProps{Key: "sidebar-collapse", Icon: "layout-sidebar", Label: func() string { return i18n.T("shell.sidebarCollapse") }, OnClick: func() { app.SidebarOpen.Set(false) }})
				historyButton(app, "nav-back", "chevron-left", "shell.navBack", -1)
				historyButton(app, "nav-forward", "chevron-right", "shell.navForward", 1)
			})
		}, func() {})
		brandHead(app, reg, bar)
		pageNav(app, reg, bar)
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			for _, slot := range reg.Sidebar() {
				slot.View(app, reg)
			}
		})
		footer(app, reg, usage)
	})
	keys.TrackSurface(app, keys.SurfaceSidebar, root)
}

func activePage(app *state.App, reg *feature.Registry) string {
	if id := app.Page.Get(); id != "" {
		return id
	}
	return reg.DefaultPage()
}

func chatPageActive(app *state.App, reg *feature.Registry) bool {
	return activePage(app, reg) == reg.DefaultPage()
}

func workspace(app *state.App, reg *feature.Registry, panelWidth *ui.Signal[float32], bar *ui.Signal[ui.TitleBar]) {
	panels := reg.Panels()
	root := ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			if len(panels) == 0 {
				mainPane(app, reg, panels, bar)
				return
			}
			ui.Split(panelWidth, func() {
				mainPane(app, reg, panels, bar)
			}, func() {
				panelPane(app, reg, panels, panelWidth)
			}).Second().
				Collapsed(func() bool {
					_, ok := reg.Panel(app.RightPanel.Get())
					return !ok || !chatPageActive(app, reg)
				}).
				Reset(panelDefaultWidth).
				Limits(ui.SplitLimits{SecondMin: panelMinWidth, SecondMax: panelMaxWidth}).
				Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
		})
		ui.Show(func() bool { return !app.SidebarOpen.Get() }, func() {
			collapsedHeader(app, reg, panels, bar)
		}, func() {})
	})
	keys.TrackSurface(app, keys.SurfaceWorkspace, root)
}

func waitingForPerson(app *state.App) bool {
	for _, task := range app.Tasks.Get() {
		status := task.RowStatus
		if status == nil {
			continue
		}
		if status.Kind == "needs-input" {
			return true
		}
		if status.Kind == "attention" && !(status.Reason == "rate_limited" && status.AutoResumes) {
			return true
		}
	}
	return false
}

func collapsedHeader(app *state.App, reg *feature.Registry, panels []feature.Panel, bar *ui.Signal[ui.TitleBar]) {
	ui.Row().Style(
		s.Position(s.Absolute), s.Top(0), s.Left(0), s.Right(0), s.ZIndex(10),
		s.Height(func() float32 { return headerHeight(bar.Get()) }),
		s.PaddingTop(8), s.Gap(2), s.Align(s.Start),
		s.PaddingLeft(func() float32 { return workspaceHeaderLeft(bar.Get()) }),
		s.PaddingRight(func() float32 { return workspaceHeaderRight(bar.Get()) }),
	).DragWindow().Children(func() {
		kit.IconButton(app, kit.IconButtonProps{Key: "sidebar-expand", Icon: "layout-sidebar", Label: func() string { return i18n.T("shell.sidebarExpand") }, Dot: func() bool { return waitingForPerson(app) }, OnClick: func() { app.SidebarOpen.Set(true) }})
		historyButton(app, "nav-back", "chevron-left", "shell.navBack", -1)
		historyButton(app, "nav-forward", "chevron-right", "shell.navForward", 1)
		ui.Box().Style(s.Grow(1))
	})
}

func panelButtons(app *state.App, reg *feature.Registry, panels []feature.Panel) {
	panelButtonsFor(app, reg, panels, false)
}

func panelButtonsFor(app *state.App, reg *feature.Registry, panels []feature.Panel, bot bool) {
	ui.Row().Style(s.Gap(2), s.Align(s.Center)).Children(func() {
		if !bot {
			shown, on, toggle := wksp.ChatToggle(app)
			ui.Show(shown, func() {
				kit.IconButton(app, kit.IconButtonProps{Key: "panel:chat", Icon: "message-circle", Label: func() string { return i18n.T("shell.panelChat") }, Active: on, OnClick: toggle})
			}, func() {})
		}
		if bot {
			kit.IconButton(app, kit.IconButtonProps{Key: "panel:new-conversation", Icon: "message-plus", Label: func() string { return i18n.T("bots.newConversation") }, OnClick: func() {
				if id := app.Selected.Peek(); id != "" {
					bots.OpenNewConversation(app, id)
				}
			}})
			kit.IconButton(app, kit.IconButtonProps{Key: "panel:bot", Icon: "mood-smile", Label: func() string { return i18n.T("bots.group") }, Active: func() bool { return app.RightPanel.Get() == "bot" }, OnClick: func() {
				if id := app.Selected.Peek(); id != "" {
					bots.OpenBot(app, id)
				}
			}})
		}
		order := []string{"context", "files", "changes", "browser"}
		if bot {
			order = []string{"files", "browser"}
		}
		seen := map[string]bool{}
		render := func(p feature.Panel) {
			label := func() string {
				if p.Title != nil {
					return p.Title()
				}
				return p.ID
			}
			iconName := p.Icon
			switch p.ID {
			case "files":
				iconName = "folder"
			case "changes":
				iconName = "file-diff"
			case "browser":
				iconName = "world"
			}
			if iconName == "" {
				iconName = "layout-sidebar-right"
			}
			button := kit.IconButtonProps{Key: "panel:" + p.ID, Icon: iconName, Label: label, Active: func() bool { return app.RightPanel.Get() == p.ID }, OnClick: func() {
				if app.RightPanel.Peek() == p.ID {
					app.RightPanel.Set("")
				} else {
					app.RightPanel.Set(p.ID)
				}
			}}
			if p.Meter != nil {
				meterRing(app, p.Meter(app, reg), &button)
			}
			kit.IconButton(app, button)
		}
		for _, id := range order {
			for _, panel := range panels {
				if panel.ID == id {
					seen[id] = true
					render(panel)
				}
			}
		}
		for _, panel := range panels {
			if panel.ID == "session-info" || panel.ID == "chat" || panel.ID == "bot" || seen[panel.ID] {
				continue
			}
			if bot && (panel.ID == "changes" || panel.ID == "context") {
				continue
			}
			render(panel)
		}
		if bot {
			kit.IconButton(app, kit.IconButtonProps{Key: "panel:add-group", Icon: "users-plus", Label: func() string { return i18n.T("bots.addToGroup") }, OnClick: func() { bots.OpenNewGroup(app) }})
		}
	})
}

// meterRing makes a panel button show its icon until it has a reading, then the ring.
func meterRing(app *state.App, read func() (float64, string, bool), button *kit.IconButtonProps) {
	title, iconName := button.Label, button.Icon
	button.Label = func() string {
		if _, text, ok := read(); ok {
			return text
		}
		return title()
	}
	button.Content = func(color func() s.Color) {
		ui.DynamicOn(func() float64 {
			if percent, _, ok := read(); ok {
				return percent
			}
			return -1
		}, func(percent float64) {
			if percent < 0 {
				icons.Icon(iconName).Style(s.Width(16), s.Height(16), s.TextColor(color))
				return
			}
			tone := func() s.Color { return meter.Tone(app.Palette.Get(), percent, color()) }
			ui.Box().Style(s.Width(16), s.Height(16), s.TextColor(tone)).Draw(func(painter *ui.Painter, r ui.Rect) {
				meter.DrawRing(painter, r, percent, tone())
			})
		})
	}
}

func historyButton(app *state.App, key, iconName, labelKey string, dir int) ui.Element {
	hovered := ui.NewSignal(false)
	enabled := func() bool { return historyCan(app, dir) }
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(999),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if enabled() && hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(func(on bool) {
		if enabled() {
			hovered.Set(on)
		}
	}).OnClick(func() {
		if enabled() {
			historyGo(app, dir)
		}
	}).Key(key).Role(ui.RoleButton).
		Label(func() string { return i18n.T(labelKey) }).Tooltip(func() string { return i18n.T(labelKey) }).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if !enabled() {
					return p.Subtle
				}
				if hovered.Get() {
					return p.Ink
				}
				return p.Muted
			}),
			s.Opacity(func() float32 {
				if !enabled() {
					return 0.35
				}
				return 1
			}),
		)
	})
}

const (
	workingBorderWidth   float32 = 1.5
	workingBorderCycleMs int64   = 3000
	workingBorderFrame           = 50 * time.Millisecond
)

func selectedTaskRunningPeek(app *state.App) bool {
	id := app.Selected.Peek()
	for _, task := range app.Tasks.Peek() {
		if task.ID == id {
			return task.RowStatus != nil && task.RowStatus.Kind == "running"
		}
	}
	return false
}

func workingBorderActive(app *state.App, reg *feature.Registry) bool {
	if !chatPageActive(app, reg) {
		return false
	}
	id := app.Selected.Get()
	for _, task := range app.Tasks.Get() {
		if task.ID == id {
			return task.RowStatus != nil && task.RowStatus.Kind == "running"
		}
	}
	return false
}

func workingBorderBox(app *state.App, ctx *ui.Context) ui.Element {
	return ui.Box().PassThrough(true).Style(
		s.Position(s.Absolute), s.Top(0), s.Left(0), s.Right(0), s.Bottom(0), s.ZIndex(5),
	).Draw(func(p *ui.Painter, r ui.Rect) {
		workingBorderDraw(p, r, app, ctx)
	})
}

func workingBorderColor(accent, partner s.Color, pos, phase float32) s.Color {
	wave := 0.5 - 0.5*float32(math.Cos(2*math.Pi*float64(pos*3-phase)))
	return accent.Mix(partner, wave*0.85)
}

func colorGap(a, b s.Color) int {
	d := int(a.R) - int(b.R)
	if d < 0 {
		d = -d
	}
	g := int(a.G) - int(b.G)
	if g < 0 {
		g = -g
	}
	bl := int(a.B) - int(b.B)
	if bl < 0 {
		bl = -bl
	}
	return d + g + bl
}

func workingBorderDraw(p *ui.Painter, r ui.Rect, app *state.App, ctx *ui.Context) {
	if r.W < 4 || r.H < 4 || !selectedTaskRunningPeek(app) {
		return
	}
	pref := app.Prefs.Peek()
	pal := app.Palette.Peek()
	accent := pal.Accent
	partner := pal.Info
	if !partner.IsSet() || colorGap(accent, partner) < 24 {
		partner = pal.Success
	}
	if !partner.IsSet() || colorGap(accent, partner) < 24 {
		partner = pal.Warning
	}
	hidden := ctx != nil && ctx.WindowHidden().Peek()
	visible := !r.Intersect(p.Visible()).Empty()
	animated := pref.WorkingBorder != "still" && !p.ReduceMotion()
	var phase float32
	if animated {
		phase = float32(float64(p.Now().UnixMilli()%workingBorderCycleMs) / float64(workingBorderCycleMs))
	}
	const stopCount = 12
	var stops [stopCount]ui.GradientStop
	fillSide := func(rect ui.Rect, angle, from, to float32) {
		for i := range stops {
			t := float32(i) / float32(stopCount-1)
			pos := from + (to-from)*t
			stops[i] = ui.GradientStop{
				Color: workingBorderColor(accent, partner, pos, phase),
				At:    t,
			}
		}
		p.FillGradient(rect, ui.LinearGradient{Stops: stops[:]}, 0)
	}
	w := workingBorderWidth
	x, y := r.X, r.Y
	right := r.X + r.W - w
	bottom := r.Y + r.H - w
	fillSide(ui.Rect{X: x, Y: y, W: r.W, H: w}, 90, 0, 0.25)
	fillSide(ui.Rect{X: right, Y: y + w, W: w, H: r.H - 2*w}, 180, 0.25, 0.5)
	fillSide(ui.Rect{X: x, Y: bottom, W: r.W, H: w}, 270, 0.5, 0.75)
	fillSide(ui.Rect{X: x, Y: y + w, W: w, H: r.H - 2*w}, 0, 0.75, 1)
	if animated && visible && !hidden {
		p.RepaintAfter(workingBorderFrame)
	}
}

func mainPane(app *state.App, reg *feature.Registry, panels []feature.Panel, bar *ui.Signal[ui.TitleBar]) {
	ctx := ui.Current()
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Position(s.Relative),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Show(func() bool { return chatPageActive(app, reg) && !wksp.TabStripVisible(app, reg) }, func() {
			SessionHeaderRow(app, reg, bar)
		}, func() {})
		for _, banner := range reg.SessionBanners() {
			b := banner
			ui.Show(func() bool { return chatPageActive(app, reg) }, func() {
				b.View(app)
			}, func() {})
		}
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		).Children(func() {
			for _, page := range reg.Pages() {
				p := page
				ui.Show(func() bool { return activePage(app, reg) == p.ID && p.VisibleFor(app) }, func() {
					p.View(app, reg)
				}, func() {})
			}
		})
		ui.Show(func() bool { return workingBorderActive(app, reg) }, func() {
			workingBorderBox(app, ctx)
		}, func() {})
	})
}

func panelPane(app *state.App, reg *feature.Registry, panels []feature.Panel, panelWidth *ui.Signal[float32]) {
	sz := typeScale(app)
	expanded := ui.NewSignal(false)
	restore := ui.NewSignal(float32(0))
	toggleExpand := func() {
		if !expanded.Peek() {
			restore.Set(panelWidth.Peek())
			expanded.Set(true)
			panelWidth.Set(panelMaxWidth)
		} else {
			expanded.Set(false)
			if restore.Peek() > 0 {
				panelWidth.Set(restore.Peek())
			}
		}
	}
	root := ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.BorderWidth(0, 0, 0, 1),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		for _, panel := range panels {
			p := panel
			title := func() string {
				if p.Title != nil {
					return p.Title()
				}
				return p.ID
			}
			ui.Show(func() bool { return app.RightPanel.Get() == p.ID }, func() {
				ui.Row().Style(
					s.Height(40), s.Width(s.Fill), s.Padding(8, 4, 4, 8), s.Gap(2), s.Align(s.Center),
				).Children(func() {
					ui.Text(title).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					kit.IconButton(app, kit.IconButtonProps{Key: "panel-expand:" + p.ID, IconName: func() string {
						if expanded.Get() {
							return "collapse"
						}
						return "expand"
					}, Label: func() string {
						if expanded.Get() {
							return i18n.T("shell.panelCollapse")
						}
						return i18n.T("shell.panelExpand")
					}, Active: expanded.Get, IconSize: 14, OnClick: toggleExpand})
					kit.IconButton(app, kit.IconButtonProps{Key: "panel-close:" + p.ID, Icon: "close", Label: func() string { return i18n.T("shell.panelClose") }, IconSize: 14, OnClick: func() { app.RightPanel.Set("") }})
				})
				ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
					p.View(app, reg)
				})
			}, func() {})
		}
	})
	keys.TrackSurface(app, keys.SurfaceFiles, root)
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
