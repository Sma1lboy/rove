package mods

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "mods",
		Title: func() string { return i18n.Peek("mods.title") },
		Icon:  "apps",
		View:  View,
	})
}

func View(app *state.App, reg *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	m.mount()
	ui.Watch(func() state.ConnStatus { return app.Conn.Get().Status }, func(v, prev state.ConnStatus) {
		if v == state.Open && prev != state.Open {
			m.refresh()
		}
	})
	watchPaneCursor(app, m)
	modsDialogs(app, m, reg)
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		_ = app.ModPanes.Get()
		_ = m.Plugins.Get()
		_ = m.Builtins.Get()
		_ = m.Market.Get()
		_ = m.Tab.Get()
		_ = m.Featured.Get()
		_ = m.BusyAction.Get()
		_ = m.InstallFormOpen.Get()
		_ = m.FeaturePick.Get()
		focused := app.ModFocus.Get() != ""
		offline := app.Conn.Get().Status != state.Open
		ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0)).Children(func() {
			if offline {
				offlineBanner(app)
			}
			if panes := m.focusPanes(); focused && len(panes) > 0 {
				paneView(app, m, panes)
				return
			}
			managerView(app, m, reg)
		})
		ui.Shortcut(0, ui.KeyEscape, func() { app.Page.Set("") })
		if len(m.focusPanes()) > 0 {
			ui.Shortcut(0, ui.KeyQ, func() { app.Page.Set("") })
			ui.Shortcut(0, ui.KeyDown, func() { m.moveCursor(1) })
			ui.Shortcut(0, ui.KeyUp, func() { m.moveCursor(-1) })
		}
	})
}

// watchPaneCursor keeps the keyboard cursor on a control that still exists.
func watchPaneCursor(app *state.App, m *Model) {
	ui.WatchFunc(func() string {
		if app.ModFocus.Get() == "" {
			return ""
		}
		_ = app.ModPanes.Get()
		var ids []string
		for _, c := range shared.Controls(m.focusPanes()) {
			ids = append(ids, c.ID())
		}
		return strings.Join(ids, "\n")
	}, func(_, _ string) {
		controls := shared.Controls(m.focusPanes())
		if len(controls) == 0 {
			m.Cursor.Set("")
			return
		}
		m.Cursor.Set(shared.ResolveCursor(controls, m.Cursor.Peek()).ID())
	}, func(a, b string) bool { return a == b })
}

func offlineBanner(app *state.App) {
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(8, 24),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		kit.WarningLine(app, i18n.T("mods.offline"))
	})
}

func managerView(app *state.App, m *Model, reg *feature.Registry) {
	active := m.activeTab()
	kit.Page(app, kit.PageProps{
		Title: i18n.T("mods.title"),
		Note:  i18n.T("mods.about"),
		Tools: func() {
			kit.Segmented(app, "mods-tab", active, []kit.Pick{
				{Value: "market", Label: func() string { return i18n.T("mods.tabMarket") }},
				{Value: "installed", Label: func() string { return i18n.T("mods.tabInstalled") }},
			}, m.setTab)
		},
		Body: func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(20), s.Padding(0, 0, 24, 0)).Children(func() {
				if active == "market" {
					marketTab(app, m, reg)
					return
				}
				installedTab(app, m)
			})
		},
	})
}
