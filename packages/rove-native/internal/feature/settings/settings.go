package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "settings",
		Title: func() string { return i18n.Peek("settings.title") },
		Icon:  "settings",
		View:  View,
		Floating: func(app *state.App) bool {
			return modelFor(app, nil).current().str("settingsStyle", "window") != "page"
		},
	})
	registerMachines(r)
}

func View(app *state.App, r *feature.Registry) {
	m := modelFor(app, r)
	topInset := func() float32 { return 44 }
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
		bar := c.TitleBar()
		topInset = func() float32 { return max(float32(44), bar.Get().Height) }
	}
	m.start()
	enginesFor(m).ensure()
	ui.Watch(app.PageArg.Get, func(arg, _ string) {
		if arg == "" || app.Page.Peek() != "settings" {
			return
		}
		if registered[arg] != nil {
			m.section.Set(arg)
		}
		app.PageArg.Set("")
	})
	prevSidebar := app.SidebarOpen.Peek()
	windowed := func() bool {
		return m.current().str("settingsStyle", "window") != "page"
	}
	ui.Watch(func() bool {
		return app.Page.Get() == "settings" && !windowed()
	}, func(hide, _ bool) {
		if hide {
			app.SidebarOpen.Set(false)
		} else if app.Page.Peek() == "settings" && windowed() {
			app.SidebarOpen.Set(prevSidebar)
		}
	})
	ui.OnCleanup(func() {
		if !app.SidebarOpen.Peek() {
			app.SidebarOpen.Set(prevSidebar)
		}
	})
	field := &ui.Element{}
	ui.Shortcut(0, ui.KeySlash, func() {
		if app.Page.Peek() == "settings" {
			field.Focus()
		}
	})
	ui.Shortcut(0, ui.KeyEscape, func() {
		if app.Page.Peek() == "settings" {
			m.back(app)
		}
	})
	ui.DynamicOn(func() string {
		if windowed() {
			return "window"
		}
		return "page"
	}, func(style string) {
		if style == "window" {
			settingsWindow(app, m, field)
			return
		}
		ui.Row().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0), s.Align(s.Start),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			rail(app, m, field, topInset)
			content(app, m)
		})
	})
}

func settingsWindow(app *state.App, m *model, field *ui.Element) {
	open := ui.NewSignal(true)
	ui.Watch(open.Get, func(v, _ bool) {
		if !v && app.Page.Peek() == "settings" {
			m.back(app)
		}
	})
	height := func() float32 {
		if m.ctx == nil {
			return 800
		}
		return m.ctx.Size().Get().Height
	}
	ui.DialogBase(open, func(backdrop, panel ui.Element) {
		backdrop.Style(
			s.Background(s.RGBA(0, 0, 0, 0.4)),
			s.Direction(s.Vertical), s.Justify(s.Start), s.Align(s.Center),
			s.PaddingTop(func() float32 { return height() * 0.12 }),
		)
		panel.Style(
			s.Width(880), s.MaxWidth(s.Percent(100)), s.Padding(14), s.Gap(0),
			s.Height(func() float32 { return min(float32(640), height()*0.8) }),
			s.MinHeight(0), s.Radius(12), s.Overflow(s.Clip), s.Position(s.Relative),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(s.BoxShadow{Y: 12, Blur: 40, Color: s.RGBA(0, 0, 0, 0.25)}),
		).Focusable().AutoFocus().Label(tr("settings.title")).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0), s.Align(s.Start)).Children(func() {
				rail(app, m, field, nil)
				content(app, m)
			})
			ui.Box().Style(s.Position(s.Absolute), s.Top(12), s.Right(12)).Children(func() {
				kit.CloseButton(app, "settings-close", func() { open.Set(false) }).
					Style(s.Width(28), s.Height(28))
			})
		})
	})
}

func content(app *state.App, m *model) {
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill),
	).Children(func() {
		ui.Show(func() bool { return m.searching() }, func() {
			searchResults(app, m)
		}, func() {
			ui.Show(func() bool { return m.loaded.Get() == 1 }, func() {
				sectionPane(app, m)
			}, func() {
				statusPane(app, m)
			})
		})
	})
}

func pageHeader(app *state.App, title, desc func() string) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		ui.Text(title).Style(
			s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(desc).Style(
			s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func sectionPane(app *state.App, m *model) {
	ui.DynamicOn(func() string { return m.section.Get() }, func(id string) {
		def := registered[id]
		if def == nil {
			return
		}
		m.rowRefs = map[string]*ui.Element{}
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(760), s.Gap(28),
					s.Padding(28, 40, 40, 40),
				).Children(func() {
					pageHeader(app, tr("settings.section."+id), tr("settings.desc."+id))
					def.view(app, m)
				})
			})
		})
	})
}

func statusPane(app *state.App, m *model) {
	sz := kit.Type(app)
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center),
		s.Gap(12), s.Padding(32),
	).Children(func() {
		ui.Show(func() bool { return m.loaded.Get() == 0 }, func() {
			ui.Text(tr("settings.loading")).Style(
				s.FontSize(sz.Body),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {
			ui.Text(func() string { return tf("settings.loadFailed", "error", m.err.Get()) }).Style(
				s.FontSize(sz.Body), s.Wrap(true), s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
			kit.Button(app, kit.ButtonProps{Key: "settings-retry", Label: tr("settings.retry"), OnClick: func() {
				m.err.Set("")
				m.loaded.Set(0)
				go m.reload()
			}})
		})
	})
}
