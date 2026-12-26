package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize + 1 })
}

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "settings",
		Title: func() string { return i18n.Peek("settings.title") },
		Icon:  "settings",
		View:  View,
	})
	registerMods(r)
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
			settingsWindow(app, m, topInset)
			return
		}
		ui.Row().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0), s.Align(s.Start),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			rail(app, m, topInset)
			content(app, m)
		})
	})
}

func settingsWindow(app *state.App, m *model, topInset func() float32) {
	open := ui.NewSignal(true)
	ui.Watch(open.Get, func(v, _ bool) {
		if !v && app.Page.Peek() == "settings" {
			m.back(app)
		}
	})
	ui.DialogBase(open, func(backdrop, panel ui.Element) {
		backdrop.Style(s.Background(s.RGBA(0, 0, 0, 0.4)))
		panel.Style(
			s.Width(880), s.MaxWidth(s.Percent(100)), s.Height(640), s.MaxHeight(s.Percent(96)),
			s.MinHeight(0), s.Radius(12), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(s.BoxShadow{Y: 12, Blur: 40, Color: s.RGBA(0, 0, 0, 0.25)}),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0), s.Align(s.Start)).Children(func() {
				rail(app, m, func() float32 { return max(float32(16), topInset()-24) })
				content(app, m)
			})
		})
	})
}

func rail(app *state.App, m *model, topInset func() float32) {
	sz := typeScale(app)
	ui.Column().Style(
		s.Width(224), s.Height(s.Fill), s.MinHeight(0), s.PaddingTop(topInset),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(0, 1, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 8)).Children(func() {
			backRow(app, m)
		})
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 8, 10, 8)).Children(func() {
			search := ui.TextInput(m.query)
			search.Search()
			search.Placeholder(tr("settings.search"))
			search.Label(tr("settings.search"))
			search.Key("settings-search")
			search.OnKey(func(k ui.KeyEvent) bool {
				if k.Key == ui.KeyEscape && k.Mods == 0 && m.query.Peek() != "" {
					m.query.Set("")
					return true
				}
				return false
			})
			search.Style(s.Of(inputStyle(app), s.Width(s.Fill)))
		})
		ui.ScrollView().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
			s.Padding(0, 8, 12, 8),
		).Children(func() {
			for _, g := range sectionGroups {
				group := g
				ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.PaddingBottom(12)).Children(func() {
					var secs []string
					for _, id := range group.sections {
						if registered[id] != nil {
							secs = append(secs, id)
						}
					}
					if len(secs) == 0 {
						return
					}
					ui.Text(tr(group.labelKey)).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Padding(0, 8, 4, 8),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					for _, id := range secs {
						navRow(app, m, id)
					}
				})
			}
		})
	})
}

func backRow(app *state.App, m *model) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	ui.Row().Style(
		s.Width(s.Fill), s.Height(42), s.Padding(0, 12), s.Gap(6), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() { m.back(app) }).
		Key("settings-back").Role(ui.RoleButton).Label(tr("settings.back")).Children(func() {
		navIcon("chevron-left").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(tr("settings.back")).Style(
			s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func navRow(app *state.App, m *model, id string) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	active := func() bool { return !m.searching() && m.section.Get() == id }
	ui.Row().Style(
		s.Height(30), s.Width(s.Fill), s.Radius(6), s.Padding(0, 8), s.Gap(8), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			pal := app.Palette.Get()
			if active() {
				return pal.Menu
			}
			if hovered.Get() {
				return pal.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() {
		m.query.Set("")
		m.section.Set(id)
	}).Key("settings-nav:" + id).Role(ui.RoleButton).Label(tr("settings.section." + id)).Children(func() {
		ui.Text(tr("settings.section."+id)).Style(
			s.FontSize(sz.Body), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color {
				pal := app.Palette.Get()
				if active() || hovered.Get() {
					return pal.Ink
				}
				return pal.Muted
			}),
		)
	})
}

func content(app *state.App, m *model) {
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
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

func sectionPane(app *state.App, m *model) {
	sz := typeScale(app)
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
					ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
						ui.Text(tr("settings.section."+id)).Style(
							s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						ui.Text(tr("settings.desc."+id)).Style(
							s.FontSize(sz.Body), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
					def.view(app, m)
				})
			})
		})
	})
}

func statusPane(app *state.App, m *model) {
	sz := typeScale(app)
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
			settingButton(app, "settings-retry", tr("settings.retry"), false, nil, func() {
				m.err.Set("")
				m.loaded.Set(0)
				go m.reload()
			})
		})
	})
}

func searchResults(app *state.App, m *model) {
	sz := typeScale(app)
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
			ui.Column().Style(
				s.Width(s.Fill), s.MaxWidth(760), s.Gap(0), s.Padding(28, 40, 40, 40),
			).Children(func() {
				hits := func() []searchHit { return m.searchHits() }
				ui.Show(func() bool { return len(hits()) == 0 }, func() {
					ui.Text(tr("settings.searchEmpty")).Style(
						s.FontSize(sz.Body), s.Padding(12, 10),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {
					ui.For(hits, func(h searchHit) string { return h.section + ":" + h.id }, func(h searchHit) {
						searchResultRow(app, m, h)
					})
				})
			})
		})
	})
}

func searchResultRow(app *state.App, m *model, h searchHit) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	label := func() string {
		if h.labelText != "" {
			return h.labelText
		}
		return i18n.T(h.labelKey)
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(8, 10), s.Radius(6), s.Gap(12), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() {
		m.jump(h.section, h.id)
	}).Key("settings-result:" + h.section + ":" + h.id).Role(ui.RoleButton).
		Label(label).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if h.hasHint {
				ui.Text(func() string {
					if h.hintKey != "" {
						return i18n.T(h.hintKey)
					}
					return h.hintText
				}).Style(
					s.FontSize(sz.Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
		ui.Text(tr("settings.section."+h.section)).Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Shrink(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}
