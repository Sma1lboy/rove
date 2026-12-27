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
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "mods",
		Title: func() string { return i18n.T("mods.title") },
		Icon:  "apps",
		View:  View,
	})
}

func View(app *state.App, reg *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	m.mount()
	ui.Watch(func() state.ConnStatus { return app.Conn.Get().Status }, func(v, prev state.ConnStatus) {
		if v == state.Open && prev != state.Open {
			m.refresh()
		}
	})
	ui.WatchFunc(func() string {
		focus := app.ModFocus.Get()
		if focus == "" {
			return ""
		}
		panes := m.focusPanes()
		if len(panes) == 0 {
			return focus + ":none"
		}
		controls := shared.Controls(panes)
		if len(controls) == 0 {
			return focus + ":empty"
		}
		return focus + ":" + controls[0].ID()
	}, func(key, _ string) {
		if key == "" || strings.HasSuffix(key, ":none") || strings.HasSuffix(key, ":empty") {
			m.Cursor.Set("")
			return
		}
		controls := shared.Controls(m.focusPanes())
		if len(controls) == 0 {
			m.Cursor.Set("")
			return
		}
		cur := m.Cursor.Peek()
		for _, c := range controls {
			if c.ID() == cur {
				return
			}
		}
		m.Cursor.Set(controls[0].ID())
	}, func(a, b string) bool { return a == b })
	modsDialogs(app, m)
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		_ = app.Conn.Get()
		_ = app.ModFocus.Get()
		_ = app.ModPanes.Get()
		_ = m.Plugins.Get()
		_ = m.Builtins.Get()
		_ = m.Market.Get()
		_ = m.Tab.Get()
		_ = m.Featured.Get()
		_ = m.BusyAction.Get()
		_ = m.Err.Get()
		_ = m.Notice.Get()
		_ = m.InstallOpen.Get()
		_ = m.RemoveOpen.Get()
		_ = m.RemoveID.Get()
		_ = m.RemoveName.Get()
		_ = m.RemoveLinked.Get()
		_ = m.InstallFormOpen.Get()
		_ = m.FeaturePick.Get()
		_ = m.Widgets.Get()
		_ = m.WidgetsOpen.Get()
		_ = m.WidgetsMod.Get()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			if panes := m.focusPanes(); len(panes) > 0 {
				paneView(app, m, reg, panes)
				return
			}
			managerView(app, m, reg)
		})
		if len(m.focusPanes()) > 0 {
			ui.Shortcut(0, ui.KeyDown, func() { m.moveCursor(1) })
			ui.Shortcut(0, ui.KeyUp, func() { m.moveCursor(-1) })
		}
	})
}

func offlineBanner(app *state.App) {
	if app.Conn.Get().Status == state.Open {
		return
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(8, 24), s.Gap(8), s.Align(s.Center),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		kit.WarningLine(app, i18n.T("mods.offline"))
	})
}

func managerView(app *state.App, m *Model, reg *feature.Registry) {
	sz := kit.Type(app)
	active := m.activeTab()
	ui.Column().Style(s.Width(s.Fill), s.MinHeight(0), s.Grow(1)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(62), s.Padding(14, 24), s.Gap(12), s.Align(s.Center),
			s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(func() string { return i18n.T("mods.title") }).Style(
					s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Text(func() string { return i18n.T("mods.about") }).Style(
					s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
			kit.Segmented(app, "mods-tab", active, []kit.Pick{
				{Value: "installed", Label: func() string { return i18n.T("mods.tabInstalled") }},
				{Value: "market", Label: func() string { return i18n.T("mods.tabMarket") }},
			}, m.setTab)
			kit.IconButton(app, kit.IconButtonProps{Key: "mods-refresh", Icon: "repeat", Label: func() string { return i18n.T("mods.refresh") }, OnClick: m.refresh})
		})
		offlineBanner(app)
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Start), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(980), s.Padding(18, 24, 40, 24), s.Gap(16),
				).Children(func() {
					if errText := m.Err.Get(); errText != "" {
						kit.ErrorLine(app, tf("mods.error", "message", errText))
					}
					if notice := m.Notice.Get(); notice != "" {
						kit.SuccessLine(app, notice)
					}
					switch active {
					case "market":
						marketTab(app, m, reg)
					default:
						installedTab(app, m, reg)
					}
				})
			})
		})
	})
}
