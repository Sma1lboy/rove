package shell

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	wksp "rove-native/internal/feature/workspace"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

func sidebar(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar], width *ui.Signal[float32], quota quotaSignals) {
	root := ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(0, 1, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		sidebarStrip(app, bar, width)
		brandHead(app, reg, bar)
		pageNav(app, reg)
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			for _, slot := range reg.Sidebar() {
				slot.View(app, reg)
			}
		})
		footer(app, reg, quota)
	})
	keys.TrackSurface(app, keys.SurfaceSidebar, root)
}

func activePage(app *state.App, reg *feature.Registry) string {
	if id := app.Page.Get(); id != "" {
		return id
	}
	return reg.DefaultPage()
}

var underPage = map[*state.App]string{}

func shownPage(app *state.App, reg *feature.Registry) string {
	id := activePage(app, reg)
	if floating(app, reg, id) {
		if under := underPage[app]; under != "" {
			return under
		}
		return reg.DefaultPage()
	}
	underPage[app] = id
	return id
}

func floating(app *state.App, reg *feature.Registry, id string) bool {
	p, ok := reg.Page(id)
	return ok && p.Floating != nil && p.Floating(app)
}

func chatPageActive(app *state.App, reg *feature.Registry) bool {
	return shownPage(app, reg) == reg.DefaultPage()
}

func workspace(app *state.App, reg *feature.Registry, panelWidth *ui.Signal[float32], bar *ui.Signal[ui.TitleBar]) {
	panels := reg.Panels()
	expanded := app.PanelExpanded
	panelShown := func() bool {
		_, ok := reg.Panel(app.RightPanel.Get())
		return ok && chatPageActive(app, reg) && !(app.RightPanel.Get() == "browser" && floating(app, reg, activePage(app, reg)))
	}
	ui.Watch(func() bool { return app.RightPanel.Get() == "" }, func(closed, _ bool) {
		if closed {
			expanded.Set(false)
		}
	})
	wide := func() bool {
		p, ok := reg.Panel(app.RightPanel.Get())
		return ok && p.Wide != nil && chatPageActive(app, reg) && p.Wide(app)
	}
	var restore float32
	ui.Watch(func() bool { return expanded.Get() || wide() }, func(on, was bool) {
		if on {
			restore = panelWidth.Peek()
		} else if was && restore > 0 {
			panelWidth.Set(restore)
		}
	})
	root := ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			if len(panels) == 0 {
				mainPane(app, reg, bar)
				return
			}
			split := ui.Split(panelWidth, func() {
				mainPane(app, reg, bar).Hidden(func() bool { return expanded.Get() && panelShown() })
			}, func() {
				panelPane(app, reg, panels, expanded, bar)
			}).Second().Gap(0).
				Collapsed(func() bool { return !panelShown() }).
				Reset(panelDefaultWidth)
			split.Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
			ui.Effect(func() {
				full, half := expanded.Get(), wide()
				split.LimitsFunc(func(room float32) ui.SplitLimits {
					if full {
						// A Split pane keeps 40 DIPs, so the hidden main pane stays as a blank margin.
						return ui.SplitLimits{SecondMin: room - splitMinPane}
					}
					if half {
						return ui.SplitLimits{SecondMin: max(panelMinWidth, room/2), SecondMax: max(panelMaxWidth, room/2)}
					}
					return ui.SplitLimits{SecondMin: panelMinWidth, SecondMax: panelMaxWidth}
				})
			})
		})
		ui.Show(func() bool { return !app.SidebarOpen.Get() }, func() {
			collapsedHeader(app, bar)
			unfoldEdge(app, bar)
		}, func() {})
	})
	keys.TrackSurface(app, keys.SurfaceWorkspace, root)
}

func mainPane(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar]) ui.Element {
	return ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Position(s.Relative),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		// Pages other than the chat draw no header of their own to move the window by. First child, so
		// whatever a page puts over the strip takes the pointer before it.
		ui.Show(func() bool { return !chatPageActive(app, reg) && bar.Get().Height > 0 }, func() {
			ui.Box().Style(s.Position(s.Absolute), s.Top(0), s.Left(0), s.Right(0), s.Height(34)).DragWindow()
		}, func() {})
		floats := func() bool {
			return chatPageActive(app, reg) && !wksp.TabStripVisible(app, reg) &&
				(wksp.TerminalUnderHead(app, reg) || app.ChatTails.Get() > 0 && wksp.LiveUnderHead(app)) &&
				!HasStack(app, app.Selected.Get())
		}
		ui.Show(func() bool { return chatPageActive(app, reg) && !wksp.TabStripVisible(app, reg) && !floats() }, func() {
			sessionHeader(app, reg, bar)
		}, func() {})
		for _, banner := range reg.SessionBanners() {
			b := banner
			ui.Show(func() bool { return chatPageActive(app, reg) }, func() { b.View(app) }, func() {})
		}
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Position(s.Relative),
		).Children(func() {
			defer ui.Show(floats, func() { floatingButtons(app, reg, bar) }, func() {})
			for _, page := range reg.Pages() {
				p := page
				ui.Show(func() bool { return (shownPage(app, reg) == p.ID || activePage(app, reg) == p.ID) && p.VisibleFor(app) }, func() {
					p.View(app, reg)
				}, func() {})
			}
		})
	})
}
