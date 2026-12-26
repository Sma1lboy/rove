package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "settings",
		Title: tr("settings.title"),
		Icon:  "settings",
		View:  View,
	})
	r.AddSidebar("settings", sidebarEntry)
}

func sidebarEntry(app *state.App, r *feature.Registry) {
	m := modelFor(app, r)
	hovered := ui.NewSignal(false)
	active := func() bool { return app.Page.Get() == "settings" }
	ui.Column().Style(s.Width(s.Fill), s.Padding(0, 8, 8, 8)).Children(func() {
		ui.Row().Style(
			s.Height(34), s.Width(s.Fill), s.Radius(8), s.Padding(0, 8), s.Gap(8), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if active() {
					return p.Menu
				}
				if hovered.Get() {
					return p.Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).OnClick(func() { m.openSettings(app) }).
			Key("nav-settings").Role(ui.RoleButton).Label(tr("settings.title")).Children(func() {
			icons.Icon("settings").Style(
				s.Width(16), s.Height(16),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if active() || hovered.Get() {
						return p.Ink
					}
					return p.Muted
				}),
			)
			ui.Text(tr("settings.title")).Style(
				s.FontSize(13), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if active() || hovered.Get() {
						return p.Ink
					}
					return p.Muted
				}),
			)
		})
	})
}

func View(app *state.App, r *feature.Registry) {
	m := modelFor(app, r)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	m.start()
	ui.Watch(func() string { return app.Page.Get() }, func(page, prev string) {
		if prev == "settings" && page != "settings" {
			m.restoreSidebar(app)
		}
	})
	ui.Shortcut(0, ui.KeyEscape, func() {
		if app.Page.Peek() == "settings" {
			m.back(app)
		}
	})
	ui.Row().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		rail(app, m)
		content(app, m)
	})
}

func rail(app *state.App, m *model) {
	ui.Column().Style(
		s.Width(224), s.Height(s.Fill), s.MinHeight(0),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(0, 1, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		backRow(app, m)
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 10, 10, 10)).Children(func() {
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
						s.FontSize(11), s.FontWeight(s.Medium), s.Padding(0, 8, 4, 8),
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
		icons.Icon("chevron-left").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(tr("settings.back")).Style(
			s.FontSize(13), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func navRow(app *state.App, m *model, id string) {
	hovered := ui.NewSignal(false)
	active := func() bool { return !m.searching() && m.section.Get() == id }
	iconName := registered[id].icon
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
		icons.Icon(iconName).Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color {
				pal := app.Palette.Get()
				if active() || hovered.Get() {
					return pal.Ink
				}
				return pal.Muted
			}),
		)
		ui.Text(tr("settings.section."+id)).Style(
			s.FontSize(13), s.Grow(1), s.SingleLine(true),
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
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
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
	ui.DynamicOn(func() string { return m.section.Get() }, func(id string) {
		def := registered[id]
		if def == nil {
			return
		}
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(780), s.Gap(22),
					s.Padding(26, 38, 38, 38),
				).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
						ui.Text(tr("settings.section."+id)).Style(
							s.FontSize(24), s.FontWeight(s.Semibold), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						ui.Text(tr("settings.desc."+id)).Style(
							s.FontSize(13), s.Wrap(true),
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
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center),
		s.Gap(12), s.Padding(32),
	).Children(func() {
		ui.Show(func() bool { return m.loaded.Get() == 0 }, func() {
			ui.Text(tr("settings.loading")).Style(
				s.FontSize(13),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {
			ui.Text(func() string { return tf("settings.loadFailed", "error", m.err.Get()) }).Style(
				s.FontSize(13), s.Wrap(true), s.TextAlign(s.Center),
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
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
			ui.Column().Style(
				s.Width(s.Fill), s.MaxWidth(780), s.Gap(2), s.Padding(20, 24, 32, 24),
			).Children(func() {
				hits := func() []searchHit { return m.searchHits() }
				ui.Show(func() bool { return len(hits()) == 0 }, func() {
					ui.Text(tr("settings.searchEmpty")).Style(
						s.FontSize(13), s.Padding(12, 10),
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
	hovered := ui.NewSignal(false)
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
		m.section.Set(h.section)
		m.query.Set("")
	}).Key("settings-result:" + h.section + ":" + h.id).Role(ui.RoleButton).
		Label(tr(h.labelKey)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(tr(h.labelKey)).Style(
				s.FontSize(13), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if h.hasHint {
				ui.Text(func() string {
					if h.hintKey != "" {
						return i18n.T(h.hintKey)
					}
					return h.hintText
				}).Style(
					s.FontSize(11.5), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
		ui.Text(tr("settings.section."+h.section)).Style(
			s.Font("monospace"), s.FontSize(11), s.Shrink(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}
