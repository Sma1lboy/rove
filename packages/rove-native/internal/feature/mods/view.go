package mods

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	shared "rove-native/internal/mods"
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
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		_ = app.Conn.Get()
		_ = app.ModFocus.Get()
		_ = app.Mods.Get()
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
		warningLine(app, i18n.T("mods.offline"))
	})
}

func managerView(app *state.App, m *Model, reg *feature.Registry) {
	sz := typeScale(app)
	active := m.activeTab()
	busy := m.busy()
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
					s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
			choiceButton(app, "mods-tab:installed", i18n.T("mods.tabInstalled"), active == "installed", false, func() {
				m.setTab("installed")
			})
			choiceButton(app, "mods-tab:market", i18n.T("mods.tabMarket"), active == "market", false, func() {
				m.setTab("market")
			})
			iconButton(app, "mods-refresh", "repeat", func() string { return i18n.T("mods.refresh") }, nil, m.refresh)
		})
		offlineBanner(app)
		if owners := m.paneOwners(); len(owners) > 0 {
			ui.Row().Style(
				s.Width(s.Fill), s.Padding(8, 24), s.Gap(8), s.Align(s.Center), s.Wrap(true),
				s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
			).Children(func() {
				noteText(app, i18n.T("mods.pane.pages"))
				for _, owner := range owners {
					o := owner
					secondaryButton(app, "mods-open-page:"+o.Plugin,
						func() string { return tf("mods.pane.open", "name", o.Name) }, nil, func() {
							app.ModFocus.Set(o.Plugin)
						})
				}
			})
		}
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Start), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(980), s.Padding(18, 24, 40, 24), s.Gap(16),
				).Children(func() {
					if errText := m.Err.Get(); errText != "" {
						errorLine(app, tf("mods.error", "message", errText))
					}
					if notice := m.Notice.Get(); notice != "" {
						successLine(app, notice)
					}
					if m.InstallOpen.Get() {
						spec := strings.TrimSpace(m.InstallSpec.Peek())
						title, body, action := shared.InstallCopy(spec)
						confirmBlock(app, "mods-install", title, body, action, busy, func() {
							m.install(spec)
						}, m.cancelInstall)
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
