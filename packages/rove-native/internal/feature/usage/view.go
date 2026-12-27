package usage

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

const pageWidth = 1216

func View(app *state.App, reg *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	if app.Page.Peek() == "usage" {
		m.ReloadAll()
		m.StartPoll()
	}
	leave := func() {
		if !app.PaletteOpen.Peek() && !app.HelpOpen.Peek() {
			app.Page.Set("")
		}
	}
	ui.Shortcut(0, ui.KeyEscape, leave)
	ui.Shortcut(0, ui.KeyQ, leave)
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		_ = app.Prefs.Get().UIFontSize
		_ = m.Tab.Get()
		_ = m.Folds.Get()
		_ = m.Engines.Get()
		_ = app.Tasks.Get()
		ui.ScrollView().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.Padding(24, 24, 16, 24)).Children(func() {
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.MaxWidth(pageWidth)).Children(func() {
					usageHeader(app, m)
					ui.Column().Style(
						s.Font(theme.JetBrainsMonoFamily+", Menlo, monospace"), s.FontSize(kit.Type(app).Meta), s.LineHeight(1.5),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					).Children(func() {
						if m.Tab.Get() == "stats" {
							statsSection(app, m)
						} else {
							receiptSection(app, m)
						}
					})
				})
			})
		})
	})
}

func usageHeader(app *state.App, m *Model) {
	tab := m.Tab.Get()
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(16), s.GapY(8), s.Align(s.Start), s.Padding(0, 0, 9.5, 0)).Children(func() {
		ui.Row().Style(s.Height(32), s.Align(s.Center), s.Grow(1)).Children(func() {
			ui.Text(func() string { return i18nT("usage.title") }).Style(
				s.FontSize(kit.Type(app).Display), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		ui.Row().Label(func() string { return i18nT("usage.view") }).Children(func() {
			kit.Segmented(app, "usage-tab", tab, []kit.Pick{
				{Value: "receipt", Label: func() string { return i18nT("usage.tabReceipt") }},
				{Value: "stats", Label: func() string { return i18nT("usage.tabStats") }},
			}, m.SetTab)
		})
	})
}
